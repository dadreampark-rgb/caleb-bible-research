'use strict';
const fs=require('fs');
const path=require('path');
const {fork}=require('child_process');
const {app}=require('electron');
const store=require('./store');
const shelf=require('./linked');

const local=path.join(process.resourcesPath,'library-link.json');
let cfg,books=[],byId=new Map(),paused=false,job=null,scan=null,msg='',notify=()=>{},closed=false;
const workers=new Set();
function startWorker(task,details={}){
  const proc=fork(path.join(__dirname,'link-worker.js'),[],{
    execPath:process.execPath,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},
    stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,execArgv:[]
  });
  workers.add(proc);
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>proc.kill(),task==='index'?300000:180000);
    proc.once('message',r=>r.error?reject(Error(r.error)):resolve(r.data));
    proc.once('error',reject);
    proc.once('exit',()=>{workers.delete(proc);clearTimeout(timer);reject(Error('작업 종료 또는 시간 초과'));});
    proc.send({task,cfg,...details});
  });
}
function settings(){
  const prefs=store.getSettings();
  if(prefs.pdfFolder===false)return null;
  const seed=shelf.read(local,null);
  const root=prefs.pdfFolder||seed?.root;
  if(!root||!path.isAbsolute(root))return null;
  const preset=seed?.root===root?seed.cache:null;
  const existing=prefs.linkedRoot===root?prefs.linkedCache:null;
  const cache=preset||existing||path.join(store.dataDir(),'linked-index');
  // Keep the private index location when an updater replaces the local preset.
  if(preset && prefs.pdfFolder!==false && (prefs.pdfFolder!==root||existing!==cache)){
    try{store.setSettings({pdfFolder:root,linkedRoot:root,linkedCache:cache});}catch(e){console.warn(e.code);}
  }
  return {root,cache,legacy:path.join(app.getPath('appData'),'caleb-bible-research','index')};
}
function status(){
  return {root:cfg?.root,paused,active:job?.title||'',msg,scanning:!!scan};
}
function refresh(){
  if(scan)return scan;
  cfg=settings();
  if(!cfg){books=[];byId.clear();msg='';paused=false;return Promise.resolve();}
  paused=store.getSettings().pauseLibrary===true;
  scan=(async()=>{
    msg='';
    try{
      if(!fs.existsSync(cfg.root))throw Error('도서 폴더를 찾을 수 없습니다.');
      fs.mkdirSync(cfg.cache,{recursive:true});
      const data=await startWorker('scan');
      books=data.books;
      byId=new Map(books.map(b=>[b.id,b]));
      if(data.warnings.length)msg='접근 실패 '+data.warnings.length+'건';
    }catch(e){books=[];byId.clear();msg=e.message;}
  })().finally(()=>{scan=null;notify({reload:true});schedule();});
  return scan;
}
function schedule(){
  if(paused||scan||job||!cfg||closed)return;
  const next=books.filter(b=>b.status==='pending'&&b.size<=300*1024**2)
    .sort((a,b)=>a.size-b.size)[0];
  if(!next)return;
  processBook(next).catch(e=>{msg=e.message;});
}
async function processBook(b){
  if(!b||job||scan||!cfg||closed)return false;
  job=b;
  notify({id:b.id});
  try{
    const meta=await startWorker('index',{book:b});
    Object.assign(b,meta);
  }catch(e){
    if(closed)return false;
    if(/ENOSPC|공간 부족/.test(e.message)){paused=true;msg=e.message;}
    else {b.status='error';b.error=e.message;}
  }finally{
    job=null;notify({book:b});
    if(!closed)setTimeout(schedule,300);
  }
  return true;
}
async function control(action,data){
  if(action==='pause'){
    paused=!paused;store.setSettings({pauseLibrary:paused});schedule();
  }
  if(action==='index'){
    const b=byId.get(data);
    if(!b||job||scan)return {error:'현재 작업을 마친 뒤 다시 시도하세요.'};
    processBook(b);
  }
  if(['refresh','set','off'].includes(action)){
    if(job||scan)return {error:'색인을 일시 정지하고 현재 책이 끝나면 다시 시도하세요.'};
    if(action!=='refresh')store.setSettings({pdfFolder:action==='off'?false:data,pauseLibrary:false});
    await refresh();
  }
  return status();
}
function init(fn){
  notify=fn;
  app.on('before-quit',()=>{closed=true;for(const p of workers)p.kill();});
  return refresh();
}
function all(){
  const normal=store.getBooks();
  return normal.filter(b=>!byId.has(b.id)).concat(books);
}
function get(id){return byId.get(id);}
function readPage(b,n){return shelf.page(cfg,b,n);}
async function find(q,limit){
  if(scan)await scan;
  if(!cfg||!books.length||!q.trim())return [];
  return startWorker('find',{books:books.filter(b=>b.status==='ready').map(({id,title,status,stamp})=>({id,title,status,stamp})),query:q,limit});
}
module.exports={init,all,get,readPage,find,status,control,refresh};
