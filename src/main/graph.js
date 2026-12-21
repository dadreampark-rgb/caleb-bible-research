'use strict';
// 지식 그래프: 노트·서재 쪽을 성경 구절(장 단위)로 연결한다.
// 순수 로직(Electron 비의존) — 단위 테스트 가능.
const verse = require('./verse');

function dedupeById(arr) {
  const seen = {};
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    if (seen[arr[i].id]) continue;
    seen[arr[i].id] = 1;
    out.push(arr[i]);
  }
  return out;
}

// items: [{ source:{type:'note'|'page', id, title, bookId?, page?, file?}, refs:[verseRef] }]
// 반환: [{ key, code, chapter, label, notes:[...], pages:[...], pageTotal }]
function buildGraph(items) {
  const map = {};
  (items || []).forEach(function (it) {
    if (!it || !it.source) return;
    const localSeen = {};
    (it.refs || []).forEach(function (ref) {
      const key = ref.code + '.' + ref.chapter;
      if (!map[key]) {
        map[key] = { key: key, code: ref.code, chapter: ref.chapter, label: (verse.DISPLAY[ref.code] || ref.code) + ' ' + ref.chapter + '장', notes: [], pages: [] };
      }
      if (localSeen[key]) return; // 한 소스가 같은 장을 여러 번 참조 → 1회만
      localSeen[key] = 1;
      const entry = { id: it.source.id, title: it.source.title, refDisplay: ref.display, bookId: it.source.bookId, page: it.source.page, file: it.source.file };
      if (it.source.type === 'note') map[key].notes.push(entry);
      else map[key].pages.push(entry);
    });
  });

  let entities = Object.keys(map).map(function (k) { return map[k]; });
  entities.forEach(function (e) { e.notes = dedupeById(e.notes); e.pages = dedupeById(e.pages); });
  // 연결성 필터: 노트가 하나라도 걸렸거나, 소스가 둘 이상
  entities = entities.filter(function (e) { return e.notes.length >= 1 || (e.notes.length + e.pages.length) >= 2; });
  entities.sort(function (a, b) { return (b.notes.length * 100 + b.pages.length) - (a.notes.length * 100 + a.pages.length); });
  entities.forEach(function (e) { e.pageTotal = e.pages.length; e.pages = e.pages.slice(0, 40); });
  return entities;
}

module.exports = { buildGraph };
