'use strict';
// 서재(엔진 A) 관리: PDF 등록·색인·검색·삭제.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { extractPages } = require('./pdf');
const searchMod = require('./search');
const verse = require('./verse');

// 검색 속도를 위한 메모리 캐시: bookId -> pages[]
let pageCache = null;

function bookIdFor(filePath) {
  return crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16);
}
function titleFromPath(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

function listPdfsInFolder(folder) {
  const out = [];
  function walk(dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && /\.pdf$/i.test(ent.name)) out.push(full);
    }
  }
  walk(folder);
  return out;
}

function getBooks() {
  return store.getBooks();
}

// 여러 PDF를 등록·색인. onProgress({ phase, file, current, total, bookDone, booksTotal })
async function addPdfs(filePaths, onProgress) {
  const books = store.getBooks();
  const byId = new Map(books.map(function (b) { return [b.id, b]; }));
  const booksTotal = filePaths.length;
  let added = 0;

  for (let i = 0; i < filePaths.length; i++) {
    const filePath = filePaths[i];
    const id = bookIdFor(filePath);
    if (byId.has(id)) { // 이미 등록됨 → 건너뜀
      if (onProgress) onProgress({ phase: 'skip', file: filePath, bookDone: i + 1, booksTotal: booksTotal });
      continue;
    }
    try {
      const pages = await extractPages(filePath, function (cur, tot) {
        if (onProgress) onProgress({ phase: 'index', file: filePath, current: cur, total: tot, bookDone: i, booksTotal: booksTotal });
      });
      store.savePages(id, pages);
      const book = {
        id: id,
        title: titleFromPath(filePath),
        path: filePath,
        numPages: pages.length,
        addedAt: new Date().toISOString()
      };
      books.push(book);
      byId.set(id, book);
      added++;
      pageCache = null; // 캐시 무효화
      if (onProgress) onProgress({ phase: 'done', file: filePath, bookDone: i + 1, booksTotal: booksTotal });
    } catch (e) {
      if (onProgress) onProgress({ phase: 'error', file: filePath, message: String(e && e.message || e), bookDone: i + 1, booksTotal: booksTotal });
    }
  }
  store.saveBooks(books);
  return { added: added, total: books.length };
}

// 등록된 모든 책을 원본 경로에서 다시 색인한다 (추출 로직이 바뀐 뒤 사용).
async function reindexAll(onProgress) {
  const books = store.getBooks();
  let done = 0, failed = 0;
  for (let i = 0; i < books.length; i++) {
    const b = books[i];
    if (!fs.existsSync(b.path)) {
      failed++;
      if (onProgress) onProgress({ phase: 'error', file: b.path, message: '원본 파일 없음', bookDone: i + 1, booksTotal: books.length });
      continue;
    }
    try {
      const pages = await extractPages(b.path, function (cur, tot) {
        if (onProgress) onProgress({ phase: 'index', file: b.path, current: cur, total: tot, bookDone: i, booksTotal: books.length });
      });
      store.savePages(b.id, pages);
      b.numPages = pages.length;
      done++;
      if (onProgress) onProgress({ phase: 'done', file: b.path, bookDone: i + 1, booksTotal: books.length });
    } catch (e) {
      failed++;
      if (onProgress) onProgress({ phase: 'error', file: b.path, message: String(e && e.message || e), bookDone: i + 1, booksTotal: books.length });
    }
  }
  store.saveBooks(books);
  pageCache = null;
  return { reindexed: done, failed: failed, total: books.length };
}

function removeBook(bookId) {
  const books = store.getBooks().filter(function (b) { return b.id !== bookId; });
  store.saveBooks(books);
  store.removeIndex(bookId);
  pageCache = null;
  return books;
}

function buildCache() {
  if (pageCache) return pageCache;
  const chunks = [];
  const books = store.getBooks();
  for (const b of books) {
    const pages = store.loadPages(b.id);
    for (const p of pages) {
      if (p.text) chunks.push({ bookId: b.id, title: b.title, page: p.page, text: p.text, refs: verse.parseRefs(p.text) });
    }
  }
  pageCache = chunks;
  return chunks;
}

// 구절 참조로 해당 구절을 다루는 쪽을 찾는다.
function verseSearch(chunks, qref, limit) {
  const out = [];
  for (const chunk of chunks) {
    if (!chunk.refs || !chunk.refs.length) continue;
    let hit = null;
    for (const r of chunk.refs) { if (verse.overlap(qref, r) && (!hit || hit.vStart==null || r.vStart===qref.vStart && r.vEnd===qref.vEnd)) hit = r; }
    if (!hit) continue;
    out.push({
      bookId: chunk.bookId, title: chunk.title, page: chunk.page,
      priority:hit.vStart==null?0:hit.vStart===qref.vStart && hit.vEnd===qref.vEnd?2:1, score: 1000, snippet: searchMod.snippetAt(chunk.text, hit.index),
      terms: [hit.match], verse: true, matched: hit.display
    });
  }
  out.sort(function (a, b) { return (a.title === b.title) ? a.page - b.page : String(a.title).localeCompare(b.title); });
  return out.slice(0, limit || 60);
}

function search(query, limit) {
  limit = limit || 60;
  const chunks = buildCache();
  const qref = verse.parseQuery(query);
  if (!qref) return searchMod.searchChunks(chunks,query,limit);

  // 구절의 약어를 낱말로 재검색하면 '요약' 같은 일반 문장이 섞인다.
  const topic=query.replace(qref.match,'').trim();
  const matches=verseSearch(chunks,qref,Number.MAX_SAFE_INTEGER);
  const scores=new Map();
  if(topic)for(const h of searchMod.searchChunks(chunks,topic,chunks.length))scores.set(h.bookId+'#'+h.page,h.score);
  const rank=h=>h.priority*1000+Math.min(scores.get(h.bookId+'#'+h.page)||0,999);
  return matches.sort((a,b)=>rank(b)-rank(a)).slice(0,limit);
}

// 질의가 구절 참조이면 표시용 문자열, 아니면 null
function verseInfo(query) {
  const qref = verse.parseQuery(query);
  return qref ? verse.display(qref) : null;
}

// 지식 그래프용: 구절 참조가 있는 서재 쪽들을 items 형태로
function versePageItems() {
  const chunks = buildCache();
  const out = [];
  for (const c of chunks) {
    if (c.refs && c.refs.length) {
      out.push({ source: { type: 'page', id: c.bookId + '#' + c.page, title: c.title, bookId: c.bookId, page: c.page }, refs: c.refs });
    }
  }
  return out;
}

// 서재 진단(품질 리포트)
function diag() {
  const chunks = buildCache();
  const books = getBooks();
  const byBook = Object.fromEntries(books.map(b=>[b.id,{title:b.title,pages:b.numPages,textLen:0,refs:0}]));
  let totalRefs = 0;
  const chapters = {};
  for (const c of chunks) {
    const b = byBook[c.bookId] || (byBook[c.bookId] = { title: c.title, pages: 0, textLen: 0, refs: 0 });

    b.textLen += (c.text ? c.text.length : 0);
    const r = c.refs || [];
    totalRefs += r.length;
    b.refs += r.length;
    for (const x of r) chapters[x.code + '.' + x.chapter] = 1;
  }
  const lowText = [];
  Object.keys(byBook).forEach(function (id) {
    const b = byBook[id];
    const avg = b.pages ? Math.round(b.textLen / b.pages) : 0;
    if (b.textLen===0 || (b.pages >= 3 && avg < 120)) lowText.push({ title: b.title, avg: avg, pages: b.pages });
  });
  lowText.sort(function (a, b) { return a.avg - b.avg; });
  return {
    books: books.length,
    pages: chunks.length,
    verseRefs: totalRefs,
    uniqueChapters: Object.keys(chapters).length,
    lowText: lowText.slice(0, 8)
  };
}

function invalidateCache() { pageCache = null; }

module.exports = {
  listPdfsInFolder, addPdfs, reindexAll, removeBook, getBooks, search, verseInfo,
  versePageItems, diag, invalidateCache, bookIdFor
};
