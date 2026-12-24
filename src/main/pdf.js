'use strict';
// PDF에서 쪽별 텍스트를 추출한다 (엔진 A 색인용).
// 글립 좌표로 띄어쓰기/줄바꿈을 재구성해, letter-spacing·글꼴로 인한
// "브 릿 지 랩" 같은 글자 흩어짐을 최소화한다.
const fs = require('fs');

let pdfjsLib = null;
function getPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
  }
  return pdfjsLib;
}

function cleanText(s) {
  return (s || '')
    .replace(/ /g, ' ')
    .replace(/[ \t\f\r]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
function rstrip(s) { return s.replace(/[ \t]+$/, ''); }

// textContent items를 좌표 기반으로 하나의 문자열로 재구성.
function reconstruct(items) {
  let out = '';
  let prevEndX = null;
  let prevY = null;
  let prevFont = 10;

  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (it == null || it.str == null) continue;
    const t = it.transform || [1, 0, 0, 1, 0, 0];
    const x = t[4];
    const y = t[5];
    const fh = it.height || Math.abs(t[3]) || prevFont;
    const w = it.width || 0;

    // 빈 문자열이면서 줄 끝 표시면 줄바꿈만
    if (it.str === '') {
      if (it.hasEOL) { out = rstrip(out) + '\n'; prevEndX = null; prevY = y; }
      continue;
    }

    if (prevY !== null) {
      const dy = Math.abs(y - prevY);
      if (dy > fh * 0.6) {
        // 새 줄
        out = rstrip(out) + '\n';
        prevEndX = null;
      } else if (prevEndX !== null) {
        const gap = x - prevEndX;
        // 글자 간격(작은 gap)은 무시하고, 단어 사이(큰 gap)만 공백 삽입
        if (gap > fh * 0.3) out += ' ';
      }
    }

    out += it.str;
    prevEndX = x + w;
    prevY = y;
    prevFont = fh;

    if (it.hasEOL) { out = rstrip(out) + '\n'; prevEndX = null; }
  }
  return cleanText(out);
}

// filePath의 각 쪽 텍스트를 추출. onProgress(current, total)로 진행률 통지.
async function extractPages(filePath, onProgress) {
  const pdfjs = getPdfjs();
  const raw = fs.readFileSync(filePath);
  const data = new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);
  const task = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true
  });
  const doc = await task.promise;
  const total = doc.numPages;
  const pages = [];
  for (let i = 1; i <= total; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push({ page: i, text: reconstruct(content.items) });
    page.cleanup();
    if (onProgress) onProgress(i, total);
  }
  await doc.destroy();
  return pages;
}

module.exports = { extractPages, reconstruct, cleanText };
