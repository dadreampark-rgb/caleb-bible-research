'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const agent = require('../src/main/agent');
const verse = require('../src/main/verse');
const search = require('../src/main/search');

test('요 15:1 한영 표기와 절 범위', () => {
  for (const q of ['요15:1','요한복음 15장 1절','John 15:1','john 15:1','Jn 15:1']) {
    assert.equal(verse.parseQuery(q).display,'요한복음 15:1');
  }
  assert.ok(verse.overlap(verse.parseQuery('요 15:1-8'),verse.parseQuery('요 15:7')));
  assert.equal(verse.parseQuery('필요한 자료 요약'),null);
});
test('그리스어 결합 문자 검색', () => {
  assert.equal(search.searchChunks([{text:'ἀγάπη'.normalize('NFD')}], 'ἀγάπη').length,1);
});
test('동명 도서의 동일 쪽을 각각 보존', () => {
  const entries = ['book1','book2'].map(bookId=>({bookId,title:'같은 제목',page:1}));
  assert.equal(agent.gatherLocal(()=>entries,['첫째','둘째']).length,2);
});
test('서재 공유는 명시적으로 선택한 경우에만 허용',async () => {
  for (const includeLibrary of [undefined,false,true]) {
    const prompts=[];
    const r=await agent.runResearch('주제',{includeLibrary},{
      runCli: async p=>{prompts.push(p);return {ok:true,text:'실험'};},
      search:()=>[{bookId:'a',title:'주석',page:4,snippet:'서재 발췌 예시'}]
    });
    assert.equal(prompts[1].includes('서재 발췌 예시'),includeLibrary===true);
    assert.equal(r.evidence.length,includeLibrary?1:0);
  }
});
test('계획이 실패하거나 취소되면 후속 호출 차단',async()=>{
  for(const canceled of [true,false]){
    let runs=0;
    await assert.rejects(agent.runResearch('주제',{},{
      runCli:async()=>{runs++;return {ok:canceled,text:''};}
    },{canceled:()=>canceled}));
    assert.equal(runs,1);
  }
});

test('외부 서재의 구절·본문·원본 쪽 연결 및 파일 변경 감지', async t=>{
  const fs=require('node:fs');
  const path=require('node:path');
  const shelf=require('../src/main/linked');
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'caleb-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const cfg={root:path.join(tmp,'library'),legacy:path.join(tmp,'old'),cache:path.join(tmp,'cache')};
  const category=path.join(cfg.root,'주석');
  fs.mkdirSync(category,{recursive:true});
  fs.mkdirSync(cfg.legacy);
  const source=path.join(category,'연구.PDF');
  fs.writeFileSync(source,'fixture');
  fs.writeFileSync(path.join(category,'제외.txt'),'test');
  const books=shelf.list(cfg).books;
  assert.equal(books.length,1);
  const book=books[0];
  assert.equal(book.category,'주석');
  assert.equal(book.status,'pending');
  const pages=[{page:1,text:''},{page:2,text:'요 15:1 포도 나무 연구'}];
  fs.writeFileSync(path.join(cfg.legacy,book.id+'.json'),JSON.stringify(pages));
  const meta=await shelf.index(cfg,book,true);
  assert.equal(meta.reused,true);
  const done=shelf.list(cfg).books;
  assert.equal(done[0].status,'ready');
  for(const q of ['요 15:1','포도나무']){
    const [hit]=shelf.find(cfg,done,q);
    assert.equal(hit.bookId,book.id);
    assert.equal(hit.page,2);
    assert.deepEqual(shelf.page(cfg,done[0],hit.page),pages[1]);
  }
  assert.equal(fs.readFileSync(source,'utf8'),'fixture');
  fs.appendFileSync(source,'-new');
  assert.equal(shelf.list(cfg).books[0].status,'pending');
  fs.unlinkSync(source);
  assert.equal(shelf.list(cfg).books.length,0);
});
