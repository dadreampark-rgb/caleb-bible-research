'use strict';
/* 성경 구절 참조 정규화·탐지 (Electron 비의존 — 단위 테스트 가능).
   "요 15:1", "요한복음 15:1-8", "John 15:1", "요15:1", "시편 23" 등을
   표준형 {code, chapter, vStart, vEnd} 로 바꾸고, 본문에서 참조를 찾는다. */

// [코드, 한글전체, 한글약어, 영어전체, 영어약어]
const BASE = [
  ['GEN', '창세기', '창', 'Genesis', 'Gen'], ['EXO', '출애굽기', '출', 'Exodus', 'Exod'],
  ['LEV', '레위기', '레', 'Leviticus', 'Lev'], ['NUM', '민수기', '민', 'Numbers', 'Num'],
  ['DEU', '신명기', '신', 'Deuteronomy', 'Deut'], ['JOS', '여호수아', '수', 'Joshua', 'Josh'],
  ['JDG', '사사기', '삿', 'Judges', 'Judg'], ['RUT', '룻기', '룻', 'Ruth', 'Ruth'],
  ['1SA', '사무엘상', '삼상', '1 Samuel', '1Sam'], ['2SA', '사무엘하', '삼하', '2 Samuel', '2Sam'],
  ['1KI', '열왕기상', '왕상', '1 Kings', '1Kgs'], ['2KI', '열왕기하', '왕하', '2 Kings', '2Kgs'],
  ['1CH', '역대상', '대상', '1 Chronicles', '1Chr'], ['2CH', '역대하', '대하', '2 Chronicles', '2Chr'],
  ['EZR', '에스라', '스', 'Ezra', 'Ezra'], ['NEH', '느헤미야', '느', 'Nehemiah', 'Neh'],
  ['EST', '에스더', '에', 'Esther', 'Esth'], ['JOB', '욥기', '욥', 'Job', 'Job'],
  ['PSA', '시편', '시', 'Psalms', 'Ps'], ['PRO', '잠언', '잠', 'Proverbs', 'Prov'],
  ['ECC', '전도서', '전', 'Ecclesiastes', 'Eccl'], ['SNG', '아가', '아', 'Song of Solomon', 'Song'],
  ['ISA', '이사야', '사', 'Isaiah', 'Isa'], ['JER', '예레미야', '렘', 'Jeremiah', 'Jer'],
  ['LAM', '예레미야애가', '애', 'Lamentations', 'Lam'], ['EZK', '에스겔', '겔', 'Ezekiel', 'Ezek'],
  ['DAN', '다니엘', '단', 'Daniel', 'Dan'], ['HOS', '호세아', '호', 'Hosea', 'Hos'],
  ['JOL', '요엘', '욜', 'Joel', 'Joel'], ['AMO', '아모스', '암', 'Amos', 'Amos'],
  ['OBA', '오바댜', '옵', 'Obadiah', 'Obad'], ['JON', '요나', '욘', 'Jonah', 'Jonah'],
  ['MIC', '미가', '미', 'Micah', 'Mic'], ['NAM', '나훔', '나', 'Nahum', 'Nah'],
  ['HAB', '하박국', '합', 'Habakkuk', 'Hab'], ['ZEP', '스바냐', '습', 'Zephaniah', 'Zeph'],
  ['HAG', '학개', '학', 'Haggai', 'Hag'], ['ZEC', '스가랴', '슥', 'Zechariah', 'Zech'],
  ['MAL', '말라기', '말', 'Malachi', 'Mal'], ['MAT', '마태복음', '마', 'Matthew', 'Matt'],
  ['MRK', '마가복음', '막', 'Mark', 'Mark'], ['LUK', '누가복음', '눅', 'Luke', 'Luke'],
  ['JHN', '요한복음', '요', 'John', 'John'], ['ACT', '사도행전', '행', 'Acts', 'Acts'],
  ['ROM', '로마서', '롬', 'Romans', 'Rom'], ['1CO', '고린도전서', '고전', '1 Corinthians', '1Cor'],
  ['2CO', '고린도후서', '고후', '2 Corinthians', '2Cor'], ['GAL', '갈라디아서', '갈', 'Galatians', 'Gal'],
  ['EPH', '에베소서', '엡', 'Ephesians', 'Eph'], ['PHP', '빌립보서', '빌', 'Philippians', 'Phil'],
  ['COL', '골로새서', '골', 'Colossians', 'Col'], ['1TH', '데살로니가전서', '살전', '1 Thessalonians', '1Thess'],
  ['2TH', '데살로니가후서', '살후', '2 Thessalonians', '2Thess'], ['1TI', '디모데전서', '딤전', '1 Timothy', '1Tim'],
  ['2TI', '디모데후서', '딤후', '2 Timothy', '2Tim'], ['TIT', '디도서', '딛', 'Titus', 'Titus'],
  ['PHM', '빌레몬서', '몬', 'Philemon', 'Phlm'], ['HEB', '히브리서', '히', 'Hebrews', 'Heb'],
  ['JAS', '야고보서', '약', 'James', 'Jas'], ['1PE', '베드로전서', '벧전', '1 Peter', '1Pet'],
  ['2PE', '베드로후서', '벧후', '2 Peter', '2Pet'], ['1JN', '요한일서', '요일', '1 John', '1John'],
  ['2JN', '요한이서', '요이', '2 John', '2John'], ['3JN', '요한삼서', '요삼', '3 John', '3John'],
  ['JUD', '유다서', '유', 'Jude', 'Jude'], ['REV', '요한계시록', '계', 'Revelation', 'Rev']
];
// 추가 이형
const EXTRA = {
  PSA: ['Psalm', '시'], SNG: ['Song of Songs', '아가서'], MAT: ['마태'], MRK: ['마가'], LUK: ['누가'], JHN: ['요한'],
  '1CO': ['1 Cor', '고린도전'], '2CO': ['2 Cor', '고린도후'], LAM: ['애가'], EXO: ['Ex'], DEU: ['Dt'], PHP: ['Philip']
};

const DISPLAY = {};   // code -> 한글 전체 이름
const NAME2CODE = {}; // 정규화 이름 -> code
const ALL_NAMES = [];

function norm(s) { return String(s).toLowerCase().replace(/\s+/g, '').replace(/\.+$/, ''); }
(function build() {
  BASE.forEach(function (b) {
    const code = b[0];
    DISPLAY[code] = b[1];
    const names = [b[1], b[2], b[3], b[4]].concat(EXTRA[code] || []);
    names.forEach(function (nm) {
      if (!nm) return;
      NAME2CODE[norm(nm)] = code;
      ALL_NAMES.push(nm);
    });
  });
})();

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
// 긴 이름 먼저 (요일 before 요, 고린도전서 before 고전 등)
const NAME_ALT = ALL_NAMES.slice().sort(function (a, b) { return b.length - a.length; }).map(esc).join('|');
// 이름 + 장 + (선택) 절/범위.  영어는 대문자(대소문자 구분)로 오탐 감소, 한글은 자소 경계.
// 두 형태: "15장 1절"(장형, g3/g4) 과 "15:1-8"(콜론형, g5/g6). "15장"(장만)도 인정.
const REF_RE = new RegExp(
  '(?<![가-힣A-Za-z0-9])(' + NAME_ALT + ')\\s*(\\d{1,3})' +
  '(?:\\s*장(?:\\s*(\\d{1,3})(?:\\s*[-–~]\\s*(\\d{1,3}))?\\s*절?)?' +
  '|\\s*[:]\\s*(\\d{1,3})(?:\\s*[-–~]\\s*(\\d{1,3}))?)?',
  'g');

function isSingleKoChar(name) { return /^[가-힣]$/.test(name); }

function display(ref) {
  if (!ref) return '';
  let s = (DISPLAY[ref.code] || ref.code) + ' ' + ref.chapter;
  if (ref.vStart != null) { s += ':' + ref.vStart; if (ref.vEnd != null && ref.vEnd !== ref.vStart) s += '-' + ref.vEnd; }
  return s;
}

// 본문에서 모든 구절 참조를 찾는다.
function parseRefs(text) {
  const out = [];
  if (!text) return out;
  REF_RE.lastIndex = 0;
  let m;
  while ((m = REF_RE.exec(text))) {
    const name = m[1];
    const code = NAME2CODE[norm(name)];
    if (!code) continue;
    const hasSep = /[:장]/.test(m[0]);
    // 1글자 한글 약어는 절 구분자가 있어야 인정(오탐 방지: "그 시 5개" 거르기)
    if (isSingleKoChar(name) && !hasSep) continue;
    const chapter = parseInt(m[2], 10);
    let vStart = null, vEnd = null;
    if (m[3] != null) { vStart = parseInt(m[3], 10); vEnd = m[4] != null ? parseInt(m[4], 10) : null; }
    else if (m[5] != null) { vStart = parseInt(m[5], 10); vEnd = m[6] != null ? parseInt(m[6], 10) : null; }
    out.push({ code: code, chapter: chapter, vStart: vStart, vEnd: vEnd, index: m.index, match: m[0].trim(), display: display({ code: code, chapter: chapter, vStart: vStart, vEnd: vEnd }) });
  }
  return out;
}

// 질의 문자열을 하나의 참조로 파싱(첫 참조).
function parseQuery(q) {
  const refs = parseRefs(q);
  return refs.length ? refs[0] : null;
}

// 두 참조가 겹치는가 (같은 책·장, 절 범위 교집합; 장 단위는 전 절 포함)
function overlap(a, b) {
  if (!a || !b) return false;
  if (a.code !== b.code || a.chapter !== b.chapter) return false;
  const aS = a.vStart == null ? 1 : a.vStart;
  const aE = a.vEnd == null ? (a.vStart == null ? Infinity : a.vStart) : a.vEnd;
  const bS = b.vStart == null ? 1 : b.vStart;
  const bE = b.vEnd == null ? (b.vStart == null ? Infinity : b.vStart) : b.vEnd;
  return aS <= bE && bS <= aE;
}

module.exports = { parseRefs, parseQuery, overlap, display, DISPLAY };
