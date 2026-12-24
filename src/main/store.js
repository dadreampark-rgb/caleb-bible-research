'use strict';
// 간단한 JSON 저장소 — userData 폴더에 설정/서재/노트를 보관한다.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function dataDir() {
  return app.getPath('userData');
}
function indexDir() {
  const d = path.join(dataDir(), 'index');
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function notesDir() {
  const d = path.join(dataDir(), 'notes');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8');
}

// ---- 설정 ----
const DEFAULT_SETTINGS = {
  // AI CLI 연동(엔진 B). 기본값은 Claude Code CLI(print 모드).
  aiCliCommand: 'claude',
  aiCliArgs: ['-p', '{prompt}'],
  theme: 'auto',
  // 웹 조사에서 우선할 소스 종류
  webSources: ['kci', 'atla', 'scholar', 'original', 'web'],
  // 웹 조사 시 내 서재 검색 결과를 함께 전달할지
  includeLibrary: false
};
function settingsPath() {
  return path.join(dataDir(), 'settings.json');
}
function getSettings() {
  return Object.assign({}, DEFAULT_SETTINGS, readJson(settingsPath(), {}));
}
function setSettings(patch) {
  const next = Object.assign({}, getSettings(), patch || {});
  writeJson(settingsPath(), next);
  return next;
}

// ---- 서재(메타데이터만) ----
function libraryPath() {
  return path.join(dataDir(), 'library.json');
}
function getBooks() {
  return readJson(libraryPath(), []);
}
function saveBooks(books) {
  writeJson(libraryPath(), books);
}

// ---- 책별 색인(쪽 텍스트) ----
function indexPath(bookId) {
  return path.join(indexDir(), bookId + '.json');
}
function savePages(bookId, pages) {
  writeJson(indexPath(bookId), pages);
}
function loadPages(bookId) {
  return readJson(indexPath(bookId), []);
}
function removeIndex(bookId) {
  try { fs.unlinkSync(indexPath(bookId)); } catch (e) { /* 무시 */ }
}

module.exports = {
  dataDir, indexDir, notesDir,
  readJson, writeJson,
  getSettings, setSettings,
  getBooks, saveBooks,
  savePages, loadPages, removeIndex,
  DEFAULT_SETTINGS
};
