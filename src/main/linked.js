'use strict';
// Private disk index. Only the catalogue and individual search hits cross the IPC boundary.
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const verse=require('./verse');
const {extractPages}=require('./pdf');
const search=require('./search');
const idFor=file=>crypto.createHash('sha1').update(file).digest('hex').slice(0,16);
const compact=s=>s.normalize('NFC').toLowerCase().replace(/\s+/gu,'');
const read=(file,alternate)=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return alternate;}};
function write(file,data){
  const part=file+'.'+process.pid+'.part';
  fs.writeFileSync(part,data);
  fs.renameSync(part,file);
}
function prefix(config,b){
  return path.join(config.cache,'books',b.id+'-'+b.stamp);
}
function list(config){
  const books=[], warnings=[];
  function walk(folder){
    let children;
    try{children=fs.readdirSync(folder,{withFileTypes:true});}
    catch(e){warnings.push(e.code);return;}
    for(const dirent of children){
      const file=path.join(folder,dirent.name);
      if(dirent.isDirectory())walk(file);
      else if(dirent.isFile() && /\.pdf$/i.test(file)){
        try{
          const stat=fs.statSync(file);
          const sub=path.relative(config.root,file).split(path.sep);
          const book={id:idFor(file),path:file,title:path.basename(file,path.extname(file)),
            category:sub.length>1?sub[0]:'기타',size:stat.size,mtime:Math.round(stat.mtimeMs),
            linked:true,status:'pending',numPages:0};
          book.stamp=book.size.toString(36)+'-'+book.mtime.toString(36);
          const base=prefix(config,book);
          if(fs.existsSync(base+'.json')){
            const meta=read(base+'.json',null);
            if(meta && (meta.status==='error'||meta.status==='empty'||(fs.existsSync(base+'.txt')&&fs.existsSync(base+'.refs')&&fs.existsSync(base+'.pages'))))Object.assign(book,meta);
          }
          books.push(book);
        }catch(e){warnings.push(e.code);}
      }
    }
  }
  walk(config.root);
  return {books,warnings};
}
async function index(config,book,onlyLegacy=false){
  const base=prefix(config,book);
  if(!fs.existsSync(path.dirname(base)))fs.mkdirSync(path.dirname(base),{recursive:true});
  const legacy=config.legacy && path.join(config.legacy,book.id+'.json');
  let pages=null;
  if(legacy && fs.existsSync(legacy) && fs.statSync(legacy).mtimeMs+1000>=book.mtime){
    const stored=read(legacy,null);
    if(Array.isArray(stored)&&stored.length&&stored.every((p,i)=>p.page===i+1&&typeof p.text==='string'))pages=stored;
  }
  const reused=!!pages;
  if(!pages && onlyLegacy)return null;
  if(!pages)pages=await extractPages(book.path);
  const after=fs.statSync(book.path);
  if(after.size!==book.size||Math.round(after.mtimeMs)!==book.mtime)throw Error('원본 변경 · 목록 새로고침 필요');
  const lines=[],refs=[];
  let chars=0,withText=0;
  for(const p of pages){
    const clean=compact(p.text);
    lines.push(clean);
    if(!clean)continue;
    chars+=clean.length;withText++;
    for(const r of verse.parseRefs(p.text)){
      refs.push([r.code+'.'+r.chapter,p.page,r.vStart,r.vEnd,r.index].join('|'));
    }
  }
  const meta={numPages:pages.length,chars,withText,refs:refs.length,reused,status:chars?'ready':'empty'};
  if(chars){
    write(base+'.txt',lines.join('\n'));
    write(base+'.refs',refs.join('\n'));
    write(base+'.pages',JSON.stringify(pages));
  }
  write(base+'.json',JSON.stringify(meta));
  return meta;
}
function page(config,book,n){
  if(book.status!=='ready')return null;
  return read(prefix(config,book)+'.pages',[])[n-1]||null;
}
module.exports={list,index,prefix,read,write,page,compact};

// Scan compact page text or short reference lists. Keep the best pages, not all books, in memory.
function find(config,books,query,limit=60){
  const q=verse.parseQuery(query);
  const terms=search.tokenize(q?query.replace(q.match,''):query);
  const phrase=terms.join('');
  const needle=Buffer.from(q?q.code+'.'+q.chapter+'|':terms[0]||'');
  if(!needle.length)return [];
  const best=[];
  function score(text){
    let sum=0;
    for(const term of terms){
      const n=search.countOccurrences(text,term);
      if(n)sum+=10+Math.min(n,25)*Math.min(6,term.length);
    }
    if(terms.length>1&&text.includes(phrase))sum+=50;
    return sum;
  }
  for(const b of books){
    if(b.status!=='ready')continue;
    const base=prefix(config,b);
    try{
      const data=fs.readFileSync(base+(q?'.refs':'.txt'));
      if((q||terms.length===1)&&data.indexOf(needle)<0)continue;
      const lines=data.toString('utf8').split('\n');
      const found=[];
      if(q){
        const byPage=new Map();
        const key=q.code+'.'+q.chapter+'|';
        let text;
        for(const line of lines){
          if(!line.startsWith(key))continue;
          const [,p,a,z,offset]=line.split('|');
          const r={code:q.code,chapter:q.chapter,vStart:a?Number(a):null,vEnd:z?Number(z):null};
          if(!verse.overlap(q,r))continue;
          const priority=r.vStart===q.vStart&&r.vEnd===q.vEnd?3:r.vStart===null?1:2;
          if((byPage.get(p)?.priority||0)>=priority)continue;
          if(terms.length&&!text)text=fs.readFileSync(base+'.txt','utf8').split('\n');
          byPage.set(p,{b,page:+p,priority,score:1000*priority+(text?Math.min(999,score(text[p-1]||'')):0),offset:+offset,matched:verse.display(r)});
        }
        found.push(...byPage.values());
      }else{
        for(let i=0;i<lines.length;i++){
          const n=score(lines[i]);
          if(n)found.push({b,page:i+1,score:n});
        }
      }
      if(found.length){
        found.sort((a,b)=>b.score-a.score);
        // Prevent a single book from occupying the entire first screen on an equal score.
        for(let j=0;j<Math.min(limit,found.length);j++)best.push({...found[j],order:j});
        best.sort((a,b)=>b.score-a.score||a.order-b.order);
        best.length=Math.min(limit,best.length);
      }
    }catch(e){if(e.code!=='ENOENT')throw e;}
  }
  const results=[];
  let prev,rows;
  for(const hit of best.slice().sort((a,b)=>a.b.id.localeCompare(b.b.id))){
    const b=hit.b;
    if(prev!==b){rows=read(prefix(config,b)+'.pages',[]);prev=b;}
    const text=rows[hit.page-1]?.text;
    if(!text)continue;
    let at=hit.offset,highlight=terms;
    if(q){
      const match=verse.parseRefs(text).find(r=>r.index===at);
      highlight=match?[match.match,...terms]:terms;
    }else{
      const term=terms.find(t=>compact(text).includes(t));
      if(!term)continue;
      const pattern=Array.from(term,ch=>ch.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&')).join('\\s*');
      const match=term.length<=96?new RegExp(pattern,'iu').exec(text.normalize('NFC')):null;
      at=match?.index||0;
      if(match)highlight=[match[0],...terms];
    }
    const snippet=search.snippetAt(text,at);
    results.push({bookId:b.id,title:b.title,page:hit.page,score:hit.score,priority:hit.priority,order:hit.order,
      snippet,terms:highlight,verse:!!q,matched:hit.matched});
  }
  return results.sort((a,b)=>b.score-a.score||a.order-b.order);
}
module.exports.find=find;
