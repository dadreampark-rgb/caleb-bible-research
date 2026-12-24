'use strict';
const shelf=require('./linked');
const fs=require('fs');

process.once('message',async ({task,cfg,book,books,query,limit})=>{
  function send(reply){process.send(reply,()=>process.disconnect());}
  try{
    if(task==='scan')return send({data:shelf.list(cfg)});
    if(task==='find')return send({data:shelf.find(cfg,books,query,limit)});
    if(task==='index'){
      const stat=fs.statfsSync(cfg.cache);
      if(stat.bavail*stat.bsize<3*1024**3)throw Error('색인 저장 공간 부족');
      return send({data:await shelf.index(cfg,book)});
    }
    throw Error('invalid task');
  }catch(e){send({error:String(e.message||e).slice(0,220)});}
});
