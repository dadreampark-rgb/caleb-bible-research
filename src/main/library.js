'use strict';
// 서재(엔진 A) 관리: PDF 등록·색인·검색·삭제.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { extractPages } = require('./pdf');
const { searchChunks } = require('./search');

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
      if (p.text) chunks.push({ bookId: b.id, title: b.title, page: p.page, text: p.text });
    }
  }
  pageCache = chunks;
  return chunks;
}

function search(query, limit) {
  const chunks = buildCache();
  return searchChunks(chunks, query, limit);
}

function invalidateCache() { pageCache = null; }

module.exports = {
  listPdfsInFolder, addPdfs, reindexAll, removeBook, getBooks, search, invalidateCache, bookIdFor
};
