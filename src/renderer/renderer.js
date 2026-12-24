'use strict';
/* 갈렙바이블연구 — 렌더러 UI 로직 */

const $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function highlight(text, terms) {
  const esc = escapeHtml(text);
  if (!terms || !terms.length) return esc;
  const low = esc.toLowerCase();
  const mask = new Array(esc.length).fill(false);
  terms.forEach(function (t) {
    const term = escapeHtml(t).toLowerCase();
    if (!term) return;
    let i = low.indexOf(term);
    while (i !== -1) { for (let k = i; k < i + term.length; k++) mask[k] = true; i = low.indexOf(term, i + term.length); }
  });
  let out = ''; let open = false;
  for (let i = 0; i < esc.length; i++) {
    if (mask[i] && !open) { out += '<mark>'; open = true; }
    else if (!mask[i] && open) { out += '</mark>'; open = false; }
    out += esc[i];
  }
  if (open) out += '</mark>';
  return out;
}

const state = { books: [], results: [], selected: null, aiText: '', aiRunning: false, settings: null, webSources: [], lastLibraryQuery: '', agentText: '', agentRunning: false, lastAgentTopic: '', webViewMode: 'text', agentViewMode: 'text', verseText: '', verseViewMode: 'text', lastVerseRef: '', composeText: '', composeTitle: '' };

// 결과 영역 클릭: 외부 링크 열기 + 마인드맵 노드 접기/펼치기
function onOutputClick(e) {
  const a = e.target.closest('a[data-ext]');
  if (a) { e.preventDefault(); window.api.openExternal(a.getAttribute('data-ext')); return; }
  const node = e.target.closest('.mm-node.has-kids');
  if (node) { const item = node.closest('.mm-item'); if (item) item.classList.toggle('collapsed'); }
}

// 연구 결과를 글/마인드맵 두 방식으로 렌더
function renderResultView(outId, text, rootLabel, mode) {
  const out = $(outId);
  out.classList.add('rendered');
  if (mode === 'map' && window.mindmap) {
    out.classList.add('mapmode');
    out.innerHTML = window.mindmap.renderMindmapHTML(window.mindmap.buildTree(text, rootLabel || '연구'));
  } else {
    out.classList.remove('mapmode');
    out.innerHTML = window.md ? window.md.renderMarkdown(text) : escapeHtml(text);
  }
}

const SOURCES = [
  { key: 'kci', label: '국내 학술' },
  { key: 'atla', label: '해외 신학' },
  { key: 'scholar', label: '학술 검색' },
  { key: 'original', label: '원어·성경' },
  { key: 'books', label: '도서' },
  { key: 'web', label: '일반 웹' }
];
function renderSrcChips() {
  const wrap = $('srcChips');
  wrap.innerHTML = '';
  SOURCES.forEach(function (s) {
    const on = state.webSources.indexOf(s.key) !== -1;
    const b = el('button', 'chip' + (on ? ' active' : ''), s.label);
    b.type = 'button';
    b.dataset.key = s.key;
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', function () {
      const i = state.webSources.indexOf(s.key);
      if (i === -1) state.webSources.push(s.key); else state.webSources.splice(i, 1);
      const active = state.webSources.indexOf(s.key) !== -1;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
      window.api.setSettings({ webSources: state.webSources });
    });
    wrap.appendChild(b);
  });
}

/* ---------- 테마 ---------- */
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
  else root.removeAttribute('data-theme');
}

/* ---------- 서재 ---------- */
async function refreshBooks() {
  state.shelf=await window.api.shelfState();
  state.books = await window.api.listBooks();
  renderBooks();
}
// Side-by-side text follows the PDF page number, with a separate source link.
async function showBookPage(bookId,page) {
  openPanel('detail');
  const body=$('detailBody');
  const card=el('div','dcard');
  body.replaceChildren(card);
  const row=await window.api.readPage(bookId,page);
  if(!row){card.textContent='이 쪽의 색인을 찾지 못했습니다. 서재 등록 상태를 확인하세요.';return;}
  const actions=el('div','dbtns');
  function action(label,fn,disabled=false){
    const b=el('button','btn',label);b.disabled=disabled;b.onclick=fn;actions.append(b);
  }
  action('‹ 이전',()=>showBookPage(bookId,page-1),page<=1);
  action('다음 ›',()=>showBookPage(bookId,page+1),page>=row.total);
  action('PDF 열기',()=>openHit({bookId,page}));
  const text=el('div','page-copy',row.text||'텍스트가 없는 쪽입니다. PDF 원본을 확인하세요.');
  action('지도에 담기',()=>{
    const selection=getSelection();
    const selected=text.contains(selection.anchorNode)&&text.contains(selection.focusNode)?selection.toString().trim():'';
    const snippet=selected||row.text;
    const hit={bookId,page,title:row.title,snippet,terms:[]};
    studies.add(studies.target(row.title),'library',row.title+' · '+page+'쪽',snippet,hit);
    flash((selected?'선택한 대목':'현재 쪽')+'을 지도에 담았습니다.');
  },!row.text);
  card.append(el('div','dbook',row.title),el('div','dpage',page+' / '+row.total+'쪽 · 추출 본문'),actions,text);
  body.scrollTop=0;
}

let bookPage=0, lastCatalog, lastRows;
const category=b=>b.linked?b.category:'개별 등록';
const normalized=s=>s.normalize('NFC').toLowerCase().replace(/\s/g,'');
async function shelfAction(action,id){
  try{
    const result=await window.api.shelfControl(action,id);
    if(result.error)return flash(result.error);
    await refreshBooks();
  }catch(e){flash('서재 작업 실패 · '+e.message);}
}
function bindShelf(){
  window.api.onShelfChange(change=>{
    state.shelf=change.state;
    if(change.reload){refreshBooks();return;}
    if(change.book){
      const b=state.books.find(x=>x.linked&&x.id===change.book.id);
      if(b)Object.assign(b,change.book);
    }
    renderBooks();
  });
  $('linkShelf').onclick=()=>shelfAction('set');
  $('linkPause').onclick=()=>shelfAction('pause');
  $('linkOff').onclick=()=>{
    if(confirm('이 폴더를 서재에서 연결 해제할까요? 원본 PDF와 기존 색인은 유지됩니다.'))shelfAction('off');
  };
  $('linkRefresh').onclick=()=>shelfAction('refresh');
  $('bookFilter').oninput=$('bookCategory').onchange=()=>{bookPage=0; renderBooks();};
  $('bookPrev').onclick=()=>{bookPage--;renderBooks();};
  $('bookNext').onclick=()=>{bookPage++;renderBooks();};
}
function renderBooks() {
  const list=$('bookList'),select=$('bookCategory'),s=state.shelf||{};
  const n=x=>x.toLocaleString('ko-KR');
  const linked=state.books.filter(b=>b.linked);
  const count=status=>linked.filter(b=>b.status===status).length;
  const ready=count('ready'),empty=count('empty'),failed=count('error');
  const total=n(state.books.length);
  $('toggleShelf').textContent='☰ 서재 '+total;
  $('stLib').textContent='서재 '+total+'권 · 본문 검색 '+n(state.books.length-linked.length+ready)+'권';
  $('shelfBox').hidden=!s.root;
  $('linkShelf').textContent=s.root?'연결 폴더 변경':'PDF 폴더 연결';
  $('shelfRoot').textContent=s.root||'';
  $('shelfRoot').title=s.root||'';
  $('linkPause').textContent=s.paused?'색인 계속':'일시 정지';
  $('linkPause').disabled=!!s.scanning;
  $('shelfStats').textContent=s.scanning?'도서 목록 확인 중…':[
    '검색 '+n(ready)+'권 · 대기 '+n(count('pending'))+'권',
    empty||failed?'텍스트 없음 '+n(empty)+'권 · 오류 '+n(failed)+'권':'',
    s.msg|| (s.active?(s.paused?'현재 책 완료 후 정지':'색인 중'):(s.paused?'색인 일시 정지':'300MB 초과 도서는 수동 색인'))
  ].filter(Boolean).join('\n');
  $('shelfStats').title=s.active||s.msg||'';
  if(lastCatalog!==state.books){
    const key=select.value;
    const groups=new Map();
    for(const b of state.books)groups.set(category(b),(groups.get(category(b))||0)+1);
    select.replaceChildren(new Option('전체 분류 ('+total+')',''));
    for(const [name,num] of groups)select.add(new Option(name+' ('+n(num)+')',name));
    if(groups.has(key))select.value=key;
    lastCatalog=state.books;
    lastRows=null;
  }
  const filter=normalized($('bookFilter').value);
  const books=state.books.filter(b=>(!select.value||category(b)===select.value)&&(!filter||normalized(b.path||b.title).includes(filter)));
  const size=40;
  bookPage=Math.max(0,Math.min(bookPage,Math.ceil(books.length/size)-1));
  const start=bookPage*size, shown=books.slice(start,start+size);
  $('bookPrev').disabled=!bookPage;
  $('bookNext').disabled=start+size>=books.length;
  $('bookRange').textContent=books.length?n(start+1)+'–'+n(start+shown.length)+' / '+n(books.length)+'권':'0권';
  $('bookEmpty').hidden=!!shown.length;
  $('bookEmpty').textContent=s.scanning?'도서 목록을 불러오는 중입니다.':state.books.length?'조건에 맞는 책이 없습니다.':s.root?'PDF 폴더의 경로와 파일을 확인하세요.':'PDF 폴더 연결로 원본 도서를 불러오세요.';
  const key=shown.map(b=>b.id+b.status).join();
  if(lastRows===key)return;
  lastRows=key;
  list.replaceChildren();
  list.scrollTop=0;
  for(const b of shown){
    const row=el('div','book'),info=el('div','bi');
    const readable=!b.linked||b.status==='ready';
    const label=readable?b.numPages+'쪽 · 본문 읽기':b.status==='error'?'색인 실패':b.status==='empty'?'텍스트 없음 · OCR 필요':b.size>300*1024**2?'대용량 · 수동 색인':'색인 대기';
    info.append(el('div','bt',b.title),el('div','bm',label));
    info.tabIndex=0;info.role='button';info.title=b.error||b.path||b.title;
    const open=()=>openHit({bookId:b.id,page:1});
    info.onclick=readable?()=>showBookPage(b.id,1):open;
    info.onkeydown=e=>{if(e.key==='Enter')info.click();};
    const actions=el('div','book-buttons');
    function button(label,title,fn){
      const btn=el('button','',label);btn.title=title;btn.onclick=fn;actions.append(btn);
    }
    button('PDF','원본 열기',open);
    if(b.linked&&['pending','error'].includes(b.status))button('색인','이 책 먼저 색인',()=>shelfAction('index',b.id));
    if(!b.linked)button('×','서재에서 제거',async()=>{
      if(confirm('"'+b.title+'" 도서를 서재에서 제거할까요? 원본은 유지됩니다.')){
        await window.api.removeBook(b.id);await refreshBooks();
      }
    });
    row.append(info,actions);list.append(row);
  }
}

function showProgress(on) { $('indexProgress').hidden = !on; }
function setProgress(p) {
  const bar = $('indexBar'); const txt = $('indexText');
  if (p.phase === 'index' && p.total) {
    const pct = Math.round((p.current / p.total) * 100);
    bar.style.width = pct + '%';
    txt.textContent = '색인 중 (' + (p.bookDone + 1) + '/' + p.booksTotal + '): ' + fileName(p.file) + ' — ' + p.current + '/' + p.total + '쪽';
  } else if (p.phase === 'done') {
    txt.textContent = '완료: ' + fileName(p.file);
  } else if (p.phase === 'skip') {
    txt.textContent = '이미 등록됨: ' + fileName(p.file);
  } else if (p.phase === 'error') {
    txt.textContent = '오류: ' + fileName(p.file) + ' — ' + (p.message || '');
  }
}
function fileName(p) { return String(p || '').split(/[\\/]/).pop(); }

async function doAdd(which) {
  showProgress(true);
  $('indexBar').style.width = '0%';
  $('indexText').textContent = '파일을 읽는 중…';
  let res;
  try {
    res = which === 'folder' ? await window.api.addFolder() : await window.api.addFiles();
  } catch (e) {
    $('indexText').textContent = '오류: ' + (e && e.message || e);
    return;
  }
  if (res && res.canceled) { showProgress(false); return; }
  await refreshBooks();
  setTimeout(function () { showProgress(false); }, 1200);
  if (res && res.empty) alert('선택한 폴더에서 PDF를 찾지 못했습니다.');
  else if (res) $('indexText').textContent = '추가 ' + res.added + '권 · 서재 총 ' + res.total + '권';
}

async function doReindex() {
  const total=state.books.filter(b=>!b.linked).length;
  if(!total)return flash('연결된 폴더는 새로고침을 사용하세요.');
  if(!confirm('개별 등록 도서 '+total+'권을 다시 색인할까요?'))return;
  showProgress(true);
  $('indexBar').style.width = '0%';
  $('indexText').textContent = '다시 색인 준비…';
  const r = await window.api.reindex();
  await refreshBooks();
  $('indexText').textContent = '다시 색인 완료: ' + r.reindexed + '권' + (r.failed ? (' · 실패 ' + r.failed) : '');
  setTimeout(function () { showProgress(false); }, 1500);
}

/* ---------- 검색(서재) ---------- */
async function runLibrarySearch(q) {
  const project=studies.target(q);
  state.lastLibraryQuery = q;
  $('searchPlaceholder').hidden = true;
  const head = $('resultsHead'); const list = $('resultsList');
  head.textContent = '서재 본문 검색 중…  ·  제목 검색은 왼쪽 서재에서 할 수 있습니다.'; list.innerHTML = '';
  const r = await window.api.search(q);
  if (!r.ok) { head.textContent = '검색 오류: ' + r.message; return; }
  if(state.lastLibraryQuery!==q)return;
  state.resultProject=project;
  state.results = r.results;
  const vr = r.verseRef ? ('구절 ' + r.verseRef + ' · ') : '';

  head.textContent = vr + '"' + q + '" — ' + r.results.length + '개 결과' + (state.books.length ? ' · 검색 가능 '+state.books.filter(b=>!b.linked||b.status==='ready').length+'권 기준' : ' (등록된 책 없음)');
  renderHits();
}
function renderHits() {
  const list = $('resultsList');
  list.innerHTML = '';
  if (!state.results.length) {
    const ph = el('div', 'empty-hint', '일치하는 내용을 찾지 못했습니다. 다른 키워드를 시도해 보세요.');
    list.appendChild(ph);
    return;
  }
  state.results.forEach(function (hit, idx) {
    const card = el('div', 'hit');
    card.dataset.idx = String(idx);
    const top = el('div', 'ht');
    top.appendChild(el('div', 'hbook', hit.title));
    const right = el('div', 'hright');
    if (hit.verse) right.appendChild(el('span', 'vbadge', '구절'));
    right.appendChild(el('span', 'hpage', hit.page + '쪽'));
    top.appendChild(right);
    card.appendChild(top);
    const snip = el('div', 'hsnip');
    snip.innerHTML = highlight(hit.snippet, hit.terms);
    card.appendChild(snip);
    card.addEventListener('click', function () { selectHit(idx); });
    card.addEventListener('dblclick', function () { openHit(hit); });
    list.appendChild(card);
  });
}
function selectHit(idx) {
  state.selected = idx;
  const cards = document.querySelectorAll('.hit');
  cards.forEach(function (c) { c.classList.toggle('sel', c.dataset.idx === String(idx)); });
  openPanel('detail');
  const hit=state.results[idx];
  studies.add(state.resultProject,'library',hit.title+' · '+hit.page+'쪽',hit.snippet,hit);
  renderDetail(hit);
}
function renderDetail(hit) {
  const body = $('detailBody');
  body.innerHTML = '';
  if (!hit) { body.appendChild(el('div', 'empty-hint', '결과를 선택하면 여기에 원문 맥락과 출처가 표시됩니다.')); return; }
  const card = el('div', 'dcard');
  card.appendChild(el('div', 'dbook', hit.title));
  card.appendChild(el('div', 'dpage', (hit.verse && hit.matched ? (hit.matched + ' · ') : '') + hit.page + '쪽 · 내 서재'));
  const ctx = el('div', 'dctx');
  ctx.innerHTML = highlight(hit.snippet, hit.terms);
  card.appendChild(ctx);
  const btns = el('div', 'dbtns');
  const openBtn = el('button', 'btn primary', '원문 열기 (' + hit.page + '쪽)');
  openBtn.addEventListener('click', function () { openHit(hit); });
  const noteBtn = el('button', 'btn ghost', '노트에 담기');
  noteBtn.addEventListener('click', function () { saveHitToNote(hit); });
  const webBtn = el('button', 'btn ghost', '웹으로 더 조사');
  webBtn.addEventListener('click', function () { researchFromLibrary(hit); });
  const read=el('button','btn','옆에서 읽기');
  read.onclick=()=>showBookPage(hit.bookId,hit.page);
  btns.appendChild(read);
  btns.appendChild(openBtn); btns.appendChild(noteBtn); btns.appendChild(webBtn);
  card.appendChild(btns);
  body.appendChild(card);
}
function researchFromLibrary(hit) {
  const q = state.lastLibraryQuery || hit.title;
  openPanel('web');
  $('webInput').value = q;
  runWebResearch(q,hit);
}
async function openHit(hit) {
  const r = await window.api.openPdf(hit.bookId, hit.page);
  if (!r.ok) alert(r.message || '열 수 없습니다.');
}
async function saveHitToNote(hit) {
  const title = hit.title + ' ' + hit.page + '쪽';
  const content = '> 출처: ' + hit.title + ' (' + hit.page + '쪽) · 내 서재\n\n' + hit.snippet + '\n';
  await window.api.saveNote(title, content);
  flash('노트에 저장했습니다.');
  if (currentTab === 'notes') refreshNotes();
}

/* ---------- AI 웹 조사 ---------- */
async function buildLibraryContext(q) {
  try {
    const r = await window.api.search(q);
    if (!r.ok || !r.results.length) return '';
    return r.results.slice(0, 5).map(function (h, i) {
      return (i + 1) + '. 『' + h.title + '』 ' + h.page + '쪽: ' + h.snippet;
    }).join('\n');
  } catch (e) { return ''; }
}
async function runWebResearch(q,hit) {
  if(state.aiRunning)return;
  state.webProject=studies.target(q);
  $('aiPlaceholder').hidden = true;
  state.aiText = '';
  const out = $('aiOutput');
  out.classList.remove('rendered');
  out.textContent = '';
  state.aiRunning = true;
  state.webViewMode = 'text';
  $('aiStatus').textContent = 'AI CLI 조사 준비 중…';
  $('btnAiCancel').hidden = false;
  $('btnAiSaveNote').hidden = true;
  $('btnAiMap').hidden = true;
  $('btnAiMap').textContent = '마인드맵';
  state.lastQuery = q;

  const options = { sources: state.webSources.slice() };
  if ($('chkIncludeLib').checked) {
    const ctx = hit ? '『'+hit.title+'』 '+hit.page+'쪽 '+hit.snippet : await buildLibraryContext(q);
    if(!state.aiRunning)return;
    if (ctx) options.libraryContext = ctx;
  }
  $('aiStatus').textContent = (options.libraryContext ? '내 서재 근거 포함 · ' : '') + 'AI CLI 조사 중…';
  await window.api.research(q, options);
}
function onAiData(t) {
  if(!state.aiRunning)return;
  state.aiText += t;
  const out = $('aiOutput');
  out.classList.remove('rendered');
  out.textContent = state.aiText;
  out.scrollTop = out.scrollHeight;
}
function onAiDone(code) {
  if(!state.aiRunning)return;
  if(code!==0){onAiError('조사가 중단되었거나 실패했습니다.');return;}
  if(state.aiText.trim())studies.add(state.webProject,'web',state.lastQuery,state.aiText);
  state.aiRunning = false;
  $('aiStatus').textContent = '조사 완료.';
  $('btnAiCancel').hidden = true;
  const has = !!state.aiText.trim();
  $('btnAiSaveNote').hidden = !has;
  $('btnAiMap').hidden = !has;
  if (has) {
    renderResultView('aiOutput', state.aiText, state.lastQuery, state.webViewMode);
    if (!state.panels.map && window.md) renderSourcesPanel(window.md.extractSources(state.aiText));
  }
}
function toggleAiMap() {
  state.webViewMode = state.webViewMode === 'map' ? 'text' : 'map';
  $('btnAiMap').textContent = state.webViewMode === 'map' ? '글로 보기' : '마인드맵';
  renderResultView('aiOutput', state.aiText, state.lastQuery, state.webViewMode);
}
function onAiError(m) {
  state.aiRunning = false;
  $('aiStatus').textContent = '오류';
  $('btnAiCancel').hidden = true;
  const out = $('aiOutput');
  out.classList.remove('rendered');
  out.textContent = (state.aiText ? state.aiText + '\n\n' : '') + '⚠ ' + m;
  $('aiPlaceholder').hidden = true;
}
function renderSourcesPanel(sources) {
  openPanel('detail');
  const body = $('detailBody');
  body.innerHTML = '';
  const card = el('div', 'dcard');
  card.appendChild(el('div', 'dbook', '웹 조사 출처'));
  if (!sources.length) {
    card.appendChild(el('div', 'empty-hint', '추출된 출처 링크가 없습니다. 본문의 (출처: …) 표기를 확인하세요.'));
  } else {
    card.appendChild(el('div', 'dpage', sources.length + '개 출처'));
    const list = el('div', 'srclist');
    sources.forEach(function (s, i) {
      const row = el('button', 'srcrow');
      row.type = 'button';
      row.title = s.url;
      const num = el('span', 'srcnum', String(i + 1));
      const txt = el('span', 'srctext', s.text);
      row.appendChild(num); row.appendChild(txt);
      row.addEventListener('click', function () { window.api.openExternal(s.url); });
      list.appendChild(row);
    });
    card.appendChild(list);
  }
  body.appendChild(card);
}

/* ---------- 연구 에이전트 ---------- */
function resetAgentSteps() {
  ['plan', 'gather', 'synth'].forEach(function (id) {
    const s = document.querySelector('.astep[data-step="' + id + '"]');
    if (s) { s.classList.remove('run', 'done', 'error'); s.querySelector('.adetail').textContent = ''; }
  });
}
function setAgentStep(s) {
  const node = document.querySelector('.astep[data-step="' + s.id + '"]');
  if (!node) return;
  node.classList.remove('run', 'done', 'error');
  node.classList.add(s.status);
  node.querySelector('.adetail').textContent = s.detail || '';
}
async function runAgent(topic) {
  if(state.agentRunning)return;
  state.agentProject=studies.target(topic);
  $('btnAgentSermon').hidden=true; $('btnAgentLesson').hidden=true;
  $('agentPlaceholder').hidden = true;
  resetAgentSteps();
  state.agentText = '';
  state.agentRunning = true;
  state.agentViewMode = 'text';
  state.lastAgentTopic = topic;
  const out = $('agentOutput');
  out.classList.remove('rendered', 'mapmode');
  out.textContent = '';
  $('agentStatus').textContent = '연구 진행 중…';
  $('btnAgentCancel').hidden = false;
  $('btnAgentSaveNote').hidden = true;
  $('btnAgentMap').hidden = true;
  $('btnAgentMap').textContent = '마인드맵';
  await window.api.agentRun(topic, { includeLibrary:$('agentShare').checked, sources: state.webSources.slice() });
}
function onAgentStep(s) { setAgentStep(s); }
function onAgentData(t) {
  if(!state.agentRunning)return;
  state.agentText += t;
  const out = $('agentOutput');
  out.classList.remove('rendered');
  out.textContent = state.agentText;
  out.scrollTop = out.scrollHeight;
}
function onAgentDone(r) {
  if(!state.agentRunning)return;
  if(!r.ok){onAgentError(r.error||'조사 실패');return;}
  if(r.markdown) {
    for(const hit of r.evidence||[])studies.add(state.agentProject,'library',hit.title+' · '+hit.page+'쪽',hit.snippet,hit);
    studies.add(state.agentProject,'agent',state.lastAgentTopic,r.markdown);
  }
  state.agentRunning = false;
  $('btnAgentCancel').hidden = true;
  const mdText = (r && r.markdown) || state.agentText;
  state.agentText = mdText;
  const has = !!(mdText && mdText.trim());
  $('btnAgentSaveNote').hidden = !has;
  $('btnAgentMap').hidden = !has;
  $('btnAgentSermon').hidden = !has;
  $('btnAgentLesson').hidden = !has;
  const n = (r && r.evidence && r.evidence.length) || 0;
  $('agentStatus').textContent = (r && r.ok === false)
    ? ('완료 (일부 오류: ' + (r.error || '') + ')')
    : ('완료 · 내 서재 근거 ' + n + '개 수집');
  if (has) {
    renderResultView('agentOutput', mdText, state.lastAgentTopic, state.agentViewMode);
    if (!state.panels.map && window.md) renderSourcesPanel(window.md.extractSources(mdText));
  }
}
function toggleAgentMap() {
  state.agentViewMode = state.agentViewMode === 'map' ? 'text' : 'map';
  $('btnAgentMap').textContent = state.agentViewMode === 'map' ? '글로 보기' : '마인드맵';
  renderResultView('agentOutput', state.agentText, state.lastAgentTopic, state.agentViewMode);
}
function onAgentError(m) {
  state.agentRunning = false;
  $('btnAgentCancel').hidden = true;
  $('agentStatus').textContent = '오류';
  const out = $('agentOutput');
  out.classList.remove('rendered');
  out.textContent = (state.agentText ? state.agentText + '\n\n' : '') + '⚠ ' + m;
  $('agentPlaceholder').hidden = true;
}

/* ---------- 구절 도구 (원어·역본) ---------- */
async function runVerseTool(q) {
  const info = await window.api.verseInfo(q);
  if (!info) { $('versePlaceholder').hidden = false; $('verseStatus').textContent = '성경 구절 형식으로 입력하세요 (예: 요 15:1, 창 1:1-3)'; return; }
  const project=studies.target(q);
  $('versePlaceholder').hidden = true;
  state.verseText = '';
  state.verseViewMode = 'text';
  state.lastVerseRef = info;
  const out = $('verseOutput');
  out.classList.remove('rendered', 'mapmode');
  out.textContent = '';
  $('verseStatus').textContent = info + ' 조회 중…';
  $('btnVerseCancel').hidden = false;
  $('btnVerseMap').hidden = true;
  $('btnVerseSaveNote').hidden = true;
  $('btnVerseSermon').hidden = true;
  const r = await window.api.verseTool(q);
  $('btnVerseCancel').hidden = true;
  if ((!r.ok && !r.text) || !r.text) {
    $('verseStatus').textContent = '오류';
    out.classList.remove('rendered');
    out.textContent = '⚠ ' + (r.error || '결과가 없습니다. AI CLI 설정을 확인하세요.');
    return;
  }
  studies.add(project,'verse',info,r.text);
  state.verseProject=project;
  state.verseText = r.text;
  $('verseStatus').textContent = info + ' · 완료';
  $('btnVerseSaveNote').hidden = false;
  $('btnVerseMap').hidden = false;
  $('btnVerseSermon').hidden = false;
  renderResultView('verseOutput', r.text, info, state.verseViewMode);
}
function toggleVerseMap() {
  state.verseViewMode = state.verseViewMode === 'map' ? 'text' : 'map';
  $('btnVerseMap').textContent = state.verseViewMode === 'map' ? '글로 보기' : '마인드맵';
  renderResultView('verseOutput', state.verseText, state.lastVerseRef, state.verseViewMode);
}

/* ---------- 설교·교안 작성 ---------- */
async function doCompose(kind, source, topic) {
  if (!source || !source.trim()) { flash('먼저 연구/구절 결과가 있어야 합니다.'); return; }
  const title = kind === 'lesson' ? '소그룹 교안' : '설교 개요';
  $('composeTitle').textContent = title + ' 생성 중…';
  $('composeOutput').innerHTML = '<div class="empty-hint">AI CLI로 ' + title + '을(를) 작성하는 중…</div>';
  $('btnComposeSave').hidden = true;
  $('composeModal').hidden = false;
  const project=source===state.agentText?state.agentProject:state.verseProject;
  const r = await window.api.compose(kind, source, topic || '');
  $('composeTitle').textContent = title;
  if ((!r.ok && !r.text) || !r.text) {
    $('composeOutput').innerHTML = '<div class="empty-hint">오류: ' + escapeHtml(r.error || '결과 없음') + '</div>';
    return;
  }
  studies.add(project,'draft',title+' · '+topic,r.text);
  state.composeText = r.text;
  state.composeTitle = title + ': ' + String(topic || '').slice(0, 30);
  $('composeOutput').innerHTML = window.md ? window.md.renderMarkdown(r.text) : escapeHtml(r.text);
  $('btnComposeSave').hidden = false;
}

/* ---------- 노트 ---------- */
let currentTab = 'library';
async function openNoteDetail(file, title) {
  const content = await window.api.readNote(file);
  openPanel('detail');
  const body = $('detailBody');
  body.innerHTML = '';
  const card = el('div', 'dcard');
  card.appendChild(el('div', 'dbook', title));
  const ctx = el('div', 'dctx md rendered');
  if(content)card.append(buttonForNote());
  function buttonForNote(){
    const b=el('button','btn','지도에 담기');
    b.onclick=()=>{studies.add(studies.target(title),'note',title,content);flash('지도에 담았습니다.');};
    return b;
  }
  if (window.md) ctx.innerHTML = window.md.renderMarkdown(content);
  else ctx.textContent = content;
  card.appendChild(ctx);
  body.appendChild(card);
}
async function refreshNotes() {
  const notes = await window.api.listNotes();
  const list = $('noteList');
  list.innerHTML = '';
  $('noteEmpty').hidden = notes.length > 0;
  notes.forEach(function (n) {
    const row = el('div', 'note');
    row.appendChild(el('div', 'nt', n.title));
    row.appendChild(el('div', 'nm', new Date(n.mtime).toLocaleString('ko-KR')));
    row.addEventListener('click', function () { openNoteDetail(n.file, n.title); });
    list.appendChild(row);
  });
}

/* ---------- 탭/스코프 ---------- */
function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === tab); });
  $('pane-library').hidden = tab !== 'library';
  $('pane-notes').hidden = tab !== 'notes';
  $('pane-graph').hidden = tab !== 'graph';
  if (tab === 'notes') refreshNotes();
  if (tab === 'graph') renderGraph();
}

/* ---------- 지식 그래프 (연결) ---------- */
async function renderGraph() {
  const list = $('graphList');
  list.innerHTML = '<div class="empty-hint">연결을 분석하는 중…</div>';
  const entities = await window.api.graphBuild();
  list.innerHTML = '';
  $('graphEmpty').hidden = entities.length > 0;
  entities.forEach(function (e) {
    const row = el('div', 'gentity');
    const head = el('div', 'ghead');
    head.appendChild(el('span', 'glabel', e.label));
    head.appendChild(el('span', 'gmeta', '노트 ' + e.notes.length + ' · 서재 ' + (e.pageTotal != null ? e.pageTotal : e.pages.length)));
    const sub = el('div', 'gsub');
    sub.hidden = true;
    e.notes.forEach(function (n) {
      const b = el('button', 'gitem'); b.type = 'button';
      b.appendChild(el('span', 'gbadge gnote', '노트'));
      b.appendChild(el('span', 'gitext', n.title + (n.refDisplay ? (' · ' + n.refDisplay) : '')));
      b.addEventListener('click', function () { openNoteDetail(n.file, n.title); });
      sub.appendChild(b);
    });
    e.pages.forEach(function (p) {
      const b = el('button', 'gitem'); b.type = 'button';
      b.appendChild(el('span', 'gbadge gpage', '서재'));
      b.appendChild(el('span', 'gitext', p.title + ' · ' + p.page + '쪽' + (p.refDisplay ? (' · ' + p.refDisplay) : '')));
      b.addEventListener('click', function () { window.api.openPdf(p.bookId, p.page); });
      sub.appendChild(b);
    });
    if (e.pageTotal != null && e.pageTotal > e.pages.length) sub.appendChild(el('div', 'gmore', '… 외 서재 ' + (e.pageTotal - e.pages.length) + '쪽'));
    head.addEventListener('click', function () { sub.hidden = !sub.hidden; row.classList.toggle('open', !sub.hidden); });
    row.appendChild(head);
    row.appendChild(sub);
    list.appendChild(row);
  });
}

/* ---------- 서재 진단 ---------- */
async function openDiag() {
  const d = await window.api.diagRun();
  const body = $('diagBody');
  body.innerHTML = '';
  const stats = el('div', 'diag-stats');
  [['연결 도서',d.connected+'권'],['연결 도서 중 본문 검색 가능',d.searchable+'권'],['연결 도서 중 텍스트 없음',d.scans+'권'],['개별 등록 도서', d.books + '권'], ['개별 색인 쪽(텍스트)', d.pages + '쪽'], ['개별 도서 구절 참조', d.verseRefs + '개'], ['개별 도서 고유 성경 장', d.uniqueChapters + '개'], ['연구 노트', d.notes + '개']]
    .forEach(function (r) { const row = el('div', 'diag-row'); row.appendChild(el('span', 'diag-k', r[0])); row.appendChild(el('span', 'diag-v', r[1])); stats.appendChild(row); });
  body.appendChild(stats);
  body.appendChild(el('div', 'diag-sub', '개별 등록 도서 추출 품질 점검 (OCR 재확인 권장)'));
  if (!d.lowText || !d.lowText.length) {
    body.appendChild(el('div', 'empty-hint', '품질이 의심되는 책이 없습니다.'));
  } else {
    const low = el('div', 'diag-low');
    d.lowText.forEach(function (b) { const row = el('div', 'diag-row'); row.appendChild(el('span', 'diag-k', b.title)); row.appendChild(el('span', 'diag-v', '평균 ' + b.avg + '자 · ' + b.pages + '쪽')); low.appendChild(row); });
    body.appendChild(low);
  }
  $('diagModal').hidden = false;
}
/* ---------- 멀티패널 워크스페이스 ---------- */
const PANEL_KEYS = ['library', 'verse', 'web', 'agent', 'detail', 'map'];
const PANEL_INPUTS = { library: 'libInput', verse: 'verseInput', web: 'webInput', agent: 'agentInput' };
const PANELS_LS_KEY = 'cbr.panels.v1';
state.panels = loadPanels();

function loadPanels() {
  try {
    const raw = localStorage.getItem(PANELS_LS_KEY);
    if (raw) { const p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
  } catch (e) { /* 무시 */ }
  return { library: true, verse: true, web: false, agent: false, detail: true };
}
function savePanels() {
  try { localStorage.setItem(PANELS_LS_KEY, JSON.stringify(state.panels)); } catch (e) { /* 무시 */ }
}
function applyPanels() {
  const visible = [];
  PANEL_KEYS.forEach(function (k) {
    const on = !!state.panels[k];
    const sec = $('panel-' + k);
    if (sec) { sec.hidden = !on; if (on) visible.push(sec); }
  });
  document.querySelectorAll('.ptog').forEach(function (b) {
    const on = !!state.panels[b.dataset.panel];
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  visible.sort((a,b)=>Number(b.id==="panel-map")-Number(a.id==="panel-map"));
  // 마지막 패널은 남은 공간을 채우도록 고정폭 해제
  if (visible.length) visible[visible.length - 1].style.flex = '';
  const empty = $('wsEmpty');
  if (empty) empty.hidden = visible.length > 0;
  rebuildSplitters(visible);
  savePanels();
  studies.sync();
}
function rebuildSplitters(visible) {
  document.querySelectorAll('.wsplit').forEach(function (s) { s.remove(); });
  for (let i = 0; i < visible.length - 1; i++) {
    const sp = el('div', 'wsplit');
    sp.title = '끌어서 패널 너비 조절';
    sp.addEventListener('pointerdown', makeSplitDrag(visible[i], sp));
    visible[i].after(sp);
  }
}
function makeSplitDrag(panel, sp) {
  return function (e) {
    e.preventDefault();
    sp.setPointerCapture && sp.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = panel.getBoundingClientRect().width;
    document.body.classList.add('col-resizing');
    function move(ev) {
      const w = Math.max(280, Math.round(startW + (ev.clientX - startX)));
      panel.style.flex = '0 0 ' + w + 'px';
    }
    function up() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('col-resizing');
      studies.sync();
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
}
function openPanel(key, focus) {
  if(studies.inLab())studies.switchTool(key);
  if (state.panels.map && key!=='map' && !state.panels[key]) {
    state.panels={map:true,[key]:true};
    $('panel-map').style.flex='';
    applyPanels();
  }
  if (!state.panels[key]) { state.panels[key] = true; applyPanels(); }
  if (focus && PANEL_INPUTS[key]) { const inp = $(PANEL_INPUTS[key]); if (inp) { inp.focus(); inp.select(); } }
}
function closePanel(key) {
  state.panels[key] = false;
  applyPanels();
}
function togglePanel(key) {
  if(studies.inLab() && key!=='map'){
    openPanel(key,true);
    $('panel-'+key).scrollIntoView({block:'nearest',inline:'nearest'});return;
  }
  if(key==='map'&&!state.panels.map){studies.view('map');return;}
  if (state.panels[key]) closePanel(key); else openPanel(key, true);
}

/* 통합 검색: 서재를 즉시 검색하고, 모든 패널 입력창에 같은 질의를 채운다 */
function runCommand(q) {
  studies.start(q,true);
  if(!state.books.length && state.panels.map){studies.overview();flash('자료 메뉴에서 PDF를 추가할 수 있습니다.');return;}
  Object.keys(PANEL_INPUTS).forEach(function (k) { const inp = $(PANEL_INPUTS[k]); if (inp) inp.value = q; });
  openPanel('library');
  runLibrarySearch(q);
}

/* ---------- 설정 ---------- */
function openSettings() {
  const s = state.settings || {};
  $('setCliCmd').value = s.aiCliCommand || 'claude';
  $('setCliArgs').value = (s.aiCliArgs || ['-p', '{prompt}']).join(', ');
  $('setTheme').value = s.theme || 'auto';
  $('settingsModal').hidden = false;
}
async function saveSettings() {
  const args = $('setCliArgs').value.split(',').map(function (a) { return a.trim(); }).filter(Boolean);
  const patch = {
    aiCliCommand: $('setCliCmd').value.trim() || 'claude',
    aiCliArgs: args.length ? args : ['-p', '{prompt}'],
    theme: $('setTheme').value
  };
  state.settings = await window.api.setSettings(patch);
  applyTheme(state.settings.theme);
  $('settingsModal').hidden = true;
  flash('설정을 저장했습니다.');
}

/* ---------- 업데이트 ---------- */
function onUpdateStatus(s) {
  const pill = $('updatePill');
  pill.classList.remove('clickable');
  pill.onclick = null;
  const map = {
    checking: '업데이트 확인 중…',
    available: '새 버전 ' + (s.info && s.info.version || '') + ' 다운로드 중…',
    downloading: '다운로드 중 ' + (s.info && s.info.percent != null ? s.info.percent + '%' : ''),
    none: '',
    error: '업데이트 오류'
  };
  if (s.status === 'downloaded') {
    pill.hidden = false;
    pill.textContent = '새 버전 ' + (s.info && s.info.version || '') + ' 설치 준비됨 — 지금 재시작';
    pill.classList.add('clickable');
    pill.onclick = function () { window.api.installUpdate(); };
    return;
  }
  const text = map[s.status];
  if (text) { pill.hidden = false; pill.textContent = text; }
  else { pill.hidden = true; }
}

/* ---------- 알림 ---------- */
let flashTimer = null;
function flash(msg) {
  const pill = $('updatePill');
  pill.hidden = false; pill.textContent = msg; pill.classList.remove('clickable'); pill.onclick = null;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(function () { pill.hidden = true; }, 2600);
}

/* ---------- 초기화 ---------- */
async function init() {
  bindShelf();
  // 정보/설정
  try {
    const info = await window.api.appInfo();
    $('verTag').textContent = 'v' + info.version;
    $('aboutBox').innerHTML = '버전 v' + escapeHtml(info.version) + ' · ' + escapeHtml(info.platform) +
      (info.isPackaged ? '' : ' · dev') + '<br/>데이터 폴더: ' + escapeHtml(info.userData);
  } catch (e) { /* 무시 */ }
  state.settings = await window.api.getSettings();
  applyTheme(state.settings.theme);
  state.webSources = (state.settings.webSources || ['kci', 'atla', 'scholar', 'original', 'web']).slice();
  renderSrcChips();
  $('chkIncludeLib').checked = false;
  await refreshBooks();

  // 이벤트
  $('btnAddFolder').addEventListener('click', function () { doAdd('folder'); });
  $('btnAddFiles').addEventListener('click', function () { doAdd('files'); });
  $('btnReindex').addEventListener('click', doReindex);
  $('btnRefreshNotes').addEventListener('click', refreshNotes);
  $('btnRefreshGraph').addEventListener('click', renderGraph);
  $('btnDiag').addEventListener('click', openDiag);
  $('btnCloseDiag').addEventListener('click', function () { $('diagModal').hidden = true; });
  document.querySelectorAll('.tab').forEach(function (t) { t.addEventListener('click', function () { switchTab(t.dataset.tab); }); });

  // 패널 토글(상단 도구 버튼) · 패널 닫기(×)
  document.querySelectorAll('.ptog').forEach(function (b) { b.addEventListener('click', function () { togglePanel(b.dataset.panel); }); });
  document.querySelectorAll('.pclose').forEach(function (b) { b.addEventListener('click', function () { closePanel(b.dataset.panel); }); });

  // 모든 패널이 닫혔을 때 안내
  const wsEmpty = el('div', 'ws-empty', '모든 패널이 닫혀 있습니다. 상단 도구 버튼(서재·구절·웹 조사·연구·상세)으로 패널을 여세요.');
  wsEmpty.id = 'wsEmpty';
  wsEmpty.hidden = true;
  $('workspace').appendChild(wsEmpty);
  await studies.init();
  if(state.shelf?.root&&innerWidth>=1250&&!localStorage.getItem('linked.intro')){
    if(document.querySelector('.sidebar').hidden)$('toggleShelf').click();
    switchTab('library');
    localStorage.setItem('linked.intro','1');
  }

  // 통합 검색(명령 상자)
  $('cmdForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const q = $('cmdInput').value.trim();
    if (q) runCommand(q);
  });

  // 패널별 검색 폼
  $('libForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const q = $('libInput').value.trim();
    if (q) runLibrarySearch(q);
  });
  $('verseForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const q = $('verseInput').value.trim();
    if (q) runVerseTool(q);
  });
  $('webForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const q = $('webInput').value.trim();
    if (q) runWebResearch(q);
  });
  $('agentForm').addEventListener('submit', function (e) {
    e.preventDefault();
    const q = $('agentInput').value.trim();
    if (q) runAgent(q);
  });

  // 예시 질의 칩: 해당 패널 입력에 채우고 바로 실행
  $('workspace').addEventListener('click', function (e) {
    const ex = e.target.closest('.ex');
    if (!ex) return;
    const sec = ex.closest('.panel');
    if (!sec) return;
    const key = sec.dataset.panel;
    const runners = { library: runLibrarySearch, verse: runVerseTool, web: runWebResearch, agent: runAgent };
    const inp = PANEL_INPUTS[key] ? $(PANEL_INPUTS[key]) : null;
    if (inp) inp.value = ex.dataset.ex;
    if (runners[key]) runners[key](ex.dataset.ex);
  });

  // 단축키: Ctrl+K 통합 검색, Ctrl+1~5 패널 토글
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'k') { e.preventDefault(); const c = $('cmdInput'); c.focus(); c.select(); return; }
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= PANEL_KEYS.length) { e.preventDefault(); togglePanel(PANEL_KEYS[n - 1]); }
  });

  // Sharing is opt-in for each session.
  $('aiOutput').addEventListener('click', onOutputClick);
  $('btnAiMap').addEventListener('click', toggleAiMap);
  $('btnAiCancel').addEventListener('click', function () { window.api.cancelResearch(); state.aiRunning=false; $('btnAiCancel').hidden=true; $('aiStatus').textContent='중지됨'; });
  $('btnAiSaveNote').addEventListener('click', async function () {
    const title = '웹 조사: ' + (state.lastQuery || '').slice(0, 40);
    const content = '> 질문: ' + (state.lastQuery || '') + '\n> 도구: AI CLI (엔진 B)\n\n' + state.aiText;
    await window.api.saveNote(title, content);
    flash('노트에 저장했습니다.');
    if (currentTab === 'notes') refreshNotes();
  });

  $('btnAgentCancel').addEventListener('click', function () {
    window.api.agentCancel();
    state.agentRunning = false;
    $('btnAgentCancel').hidden = true;
    $('agentStatus').textContent = '중지됨';
  });
  $('btnAgentSaveNote').addEventListener('click', async function () {
    const title = '연구: ' + (state.lastAgentTopic || '').slice(0, 40);
    const content = '> 주제: ' + (state.lastAgentTopic || '') + '\n> 연구 에이전트 (엔진 A + B 종합)\n\n' + state.agentText;
    await window.api.saveNote(title, content);
    flash('노트에 저장했습니다.');
    if (currentTab === 'notes') refreshNotes();
  });
  $('agentOutput').addEventListener('click', onOutputClick);
  $('btnAgentMap').addEventListener('click', toggleAgentMap);
  $('btnAgentSermon').addEventListener('click', function () { doCompose('sermon', state.agentText, state.lastAgentTopic); });
  $('btnAgentLesson').addEventListener('click', function () { doCompose('lesson', state.agentText, state.lastAgentTopic); });

  $('verseOutput').addEventListener('click', onOutputClick);
  $('btnVerseMap').addEventListener('click', toggleVerseMap);
  $('btnVerseCancel').addEventListener('click', function () { window.api.cliCancel(); $('btnVerseCancel').hidden = true; $('verseStatus').textContent = '중지됨'; });
  $('btnVerseSermon').addEventListener('click', function () { doCompose('sermon', state.verseText, state.lastVerseRef); });
  $('btnVerseSaveNote').addEventListener('click', async function () {
    await window.api.saveNote('구절: ' + state.lastVerseRef, '> 구절: ' + state.lastVerseRef + '\n> 구절 도구 (원어·역본)\n\n' + state.verseText);
    flash('노트에 저장했습니다.');
    if (currentTab === 'notes') refreshNotes();
  });

  $('composeOutput').addEventListener('click', onOutputClick);
  $('btnCloseCompose').addEventListener('click', function () { $('composeModal').hidden = true; });
  $('btnComposeSave').addEventListener('click', async function () {
    await window.api.saveNote(state.composeTitle, state.composeText);
    flash('노트에 저장했습니다.');
    $('composeModal').hidden = true;
    if (currentTab === 'notes') refreshNotes();
  });

  $('btnSettings').addEventListener('click', openSettings);
  $('btnCloseSettings').addEventListener('click', function () { $('settingsModal').hidden = true; });
  $('btnSaveSettings').addEventListener('click', saveSettings);
  $('btnOpenData').addEventListener('click', function () { window.api.openUserData(); });
  $('btnCheckUpdate').addEventListener('click', async function () {
    const r = await window.api.checkUpdate();
    if (!r.ok) flash(r.message || '업데이트를 확인할 수 없습니다.');
  });

  // 구독
  window.api.onIndexProgress(setProgress);
  window.api.onAiData(onAiData);
  window.api.onAiDone(onAiDone);
  window.api.onAiError(onAiError);
  window.api.onAgentStep(onAgentStep);
  window.api.onAgentData(onAgentData);
  window.api.onAgentDone(onAgentDone);
  window.api.onAgentError(onAgentError);
  window.api.onUpdateStatus(onUpdateStatus);
}

document.addEventListener('DOMContentLoaded', init);
