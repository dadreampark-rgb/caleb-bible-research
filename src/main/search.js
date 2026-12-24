'use strict';
// 순수 검색 로직 (Electron 비의존 — 단위 테스트 가능).
// MVP: 키워드/구문 기반 점수화. 이후 버전에서 의미(벡터)·구절 색인과 결합 예정.

function tokenize(q) {
  return String(q || '')
    .normalize('NFC').toLowerCase()
    .split(/\s+/)
    .map(function (t) { return t.trim(); })
    .filter(Boolean);
}

function countOccurrences(hay, needle) {
  if (!needle) return 0;
  let count = 0;
  let idx = hay.indexOf(needle);
  while (idx !== -1) {
    count++;
    idx = hay.indexOf(needle, idx + needle.length);
  }
  return count;
}

function compact(s) { return String(s || '').replace(/\s+/g, ''); }

function makeSnippet(text, terms, radius) {
  radius = radius || 90;
  const lower = text.toLowerCase();
  let best = -1;
  for (let i = 0; i < terms.length; i++) {
    const at = lower.indexOf(terms[i]);
    if (at !== -1 && (best === -1 || at < best)) best = at;
  }
  if (best === -1) best = 0;
  let start = Math.max(0, best - radius);
  let end = Math.min(text.length, best + radius);
  let snip = text.slice(start, end).trim();
  if (start > 0) snip = '… ' + snip;
  if (end < text.length) snip = snip + ' …';
  return snip;
}

// 특정 위치 주변 스니펫 (구절 검색용)
function snippetAt(text, index, radius) {
  radius = radius || 90;
  const s = Math.max(0, index - radius);
  const e = Math.min(text.length, index + radius);
  let snip = text.slice(s, e).trim();
  if (s > 0) snip = '… ' + snip;
  if (e < text.length) snip = snip + ' …';
  return snip;
}

// chunks: [{ bookId, title, page, text }]
// 반환: [{ bookId, title, page, score, snippet, terms }]
function searchChunks(chunks, query, limit) {
  limit = limit || 60;
  const terms = tokenize(query);
  if (!terms.length) return [];
  const phrase = terms.join(' ');
  const phraseCompact = compact(phrase);
  const results = [];

  for (let c = 0; c < chunks.length; c++) {
    const chunk = chunks[c];
    const lower = (chunk.text || '').normalize('NFC').toLowerCase();
    if (!lower) continue;
    const lowerCompact = compact(lower);

    let score = 0;
    let coverage = 0;
    for (let t = 0; t < terms.length; t++) {
      const term = terms[t];
      const n = countOccurrences(lower, term);
      if (n > 0) {
        coverage++;
        score += n * Math.min(term.length, 6);
      } else {
        // 공백 내성: 띄어진 텍스트("포도 나무")도 "포도나무"로 매칭
        const termCompact = compact(term);
        const nc = termCompact ? countOccurrences(lowerCompact, termCompact) : 0;
        if (nc > 0) {
          coverage++;
          score += nc * Math.min(term.length, 6) * 0.8;
        }
      }
    }
    if (coverage === 0) continue;

    // 더 많은 검색어를 포함할수록 가산
    score += coverage * 10;
    // 구문 전체가 등장하면 큰 가산 (공백 제거 비교 포함)
    if (terms.length > 1 && (lower.indexOf(phrase) !== -1 || lowerCompact.indexOf(phraseCompact) !== -1)) score += 50;

    results.push({
      bookId: chunk.bookId,
      title: chunk.title,
      page: chunk.page,
      score: score,
      snippet: makeSnippet(chunk.text.normalize('NFC'), terms),
      terms: terms
    });
  }

  results.sort(function (a, b) { return b.score - a.score; });
  return results.slice(0, limit);
}

module.exports = { tokenize, countOccurrences, makeSnippet, snippetAt, searchChunks };
