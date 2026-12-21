'use strict';
// 엔진 B: AI CLI 연동.
// 사용자가 이미 쓰는 AI CLI(기본: Claude Code `claude -p`)를 자식 프로세스로 실행해
// 웹 조사·요약 결과를 스트리밍으로 받는다. CLI 종류가 바뀌어도 설정만 교체하면 된다.
const { spawn } = require('child_process');

// 소스 종류 → 조사 대상 설명
const SOURCE_LABELS = {
  kci: '국내 학술지·논문 (KCI, RISS, DBpia)',
  atla: '해외 신학·학술 데이터베이스 (ATLA Religion, JSTOR, de Gruyter, Brill)',
  scholar: '학술 검색 (Google Scholar, Semantic Scholar)',
  original: '성경 원어·본문 도구 (STEP Bible, Bible Hub, Blue Letter Bible)',
  books: '국내외 도서 (교보문고, 알라딘, 국립중앙도서관)',
  web: '일반 웹 (배경·역사·예화 등 신뢰할 수 있는 자료)'
};

// 목회 연구용 조사 프롬프트를 구성한다. (출처 중심·구조화 출력)
// options: { sources: string[], libraryContext: string }
function buildPrompt(userQuery, options) {
  options = options || {};
  const sources = (options.sources && options.sources.length) ? options.sources : Object.keys(SOURCE_LABELS);
  const sourceLines = sources
    .filter(function (s) { return SOURCE_LABELS[s]; })
    .map(function (s) { return '  - ' + SOURCE_LABELS[s]; });

  const lines = [
    '당신은 목회자의 설교·성경 연구를 돕는 조사 조력자입니다.',
    '아래 주제/질문을 조사하여, 목회 현장에서 바로 활용할 수 있도록 한국어로 정리하세요.',
    '',
    '[우선 조사할 자료]',
    sourceLines.join('\n'),
    ''
  ];

  if (options.libraryContext && options.libraryContext.trim()) {
    lines.push('[사용자 서재에서 찾은 관련 대목 — 이를 참고·대조하고 웹 자료로 보강하세요]');
    lines.push(options.libraryContext.trim());
    lines.push('');
  }

  lines.push('[반드시 지킬 원칙]');
  lines.push('- 각 주장·내용에는 반드시 출처(저자/제목/학술지/URL)를 함께 제시하세요.');
  lines.push('- 확인되지 않은 내용은 지어내지 말고 "확인 필요"라고 표시하세요.');
  lines.push('- 교리적으로 다투는 지점은 단정하지 말고 여러 입장을 함께 제시하세요.');
  lines.push('');
  lines.push('[출력 형식 — 마크다운, 아래 구조를 따르세요]');
  lines.push('## 요약');
  lines.push('(3~5문장 핵심 요약)');
  lines.push('## 핵심 내용');
  lines.push('- 내용 … (출처: …)');
  lines.push('## 관점·쟁점');
  lines.push('(해당되면 전통·학자별 입장 비교)');
  lines.push('## 출처 목록');
  lines.push('1. [제목](URL) — 저자/학술지, 간단 설명');
  lines.push('');
  lines.push('[질문/주제]');
  lines.push(userQuery);

  return lines.join('\n');
}

// onData(text), onDone(code), onError(message)
function research(userQuery, options, callbacks) {
  const store = require('./store');
  const settings = store.getSettings();
  const cmd = settings.aiCliCommand || 'claude';
  const prompt = buildPrompt(userQuery, options);
  const args = (settings.aiCliArgs || ['-p', '{prompt}']).map(function (a) {
    return a.replace('{prompt}', prompt);
  });

  let child;
  try {
    child = spawn(cmd, args, { shell: true });
  } catch (e) {
    callbacks.onError('AI CLI 실행 실패: ' + String(e && e.message || e));
    return function () {};
  }

  child.stdout.on('data', function (d) { callbacks.onData(d.toString()); });
  child.stderr.on('data', function (d) { callbacks.onData(d.toString()); });
  child.on('error', function (e) {
    const msg = (e && e.code === 'ENOENT')
      ? 'AI CLI "' + cmd + '" 를 찾을 수 없습니다. 설정에서 명령을 확인하세요(예: claude).'
      : 'AI CLI 오류: ' + String(e && e.message || e);
    callbacks.onError(msg);
  });
  child.on('close', function (code) { callbacks.onDone(code); });

  return function cancel() {
    try { child.kill(); } catch (e) { /* 무시 */ }
  };
}

// 프롬프트 하나를 실행하고 전체 출력을 모아서 돌려준다(연구 에이전트용).
// opts: { onData(text), onSpawn(killFn) }
function runCli(prompt, opts) {
  opts = opts || {};
  const store = require('./store');
  const settings = store.getSettings();
  const cmd = settings.aiCliCommand || 'claude';
  const args = (settings.aiCliArgs || ['-p', '{prompt}']).map(function (a) {
    return a.replace('{prompt}', prompt);
  });
  return new Promise(function (resolve) {
    let child, out = '', err = '';
    try {
      child = spawn(cmd, args, { shell: true });
    } catch (e) {
      resolve({ ok: false, text: '', error: 'AI CLI 실행 실패: ' + String(e && e.message || e) });
      return;
    }
    if (opts.onSpawn) opts.onSpawn(function () { try { child.kill(); } catch (e) { /* 무시 */ } });
    child.stdout.on('data', function (d) { const s = d.toString(); out += s; if (opts.onData) opts.onData(s); });
    child.stderr.on('data', function (d) { err += d.toString(); });
    child.on('error', function (e) {
      const msg = (e && e.code === 'ENOENT')
        ? 'AI CLI "' + cmd + '" 를 찾을 수 없습니다. 설정에서 명령을 확인하세요(예: claude).'
        : 'AI CLI 오류: ' + String(e && e.message || e);
      resolve({ ok: false, text: out, error: msg });
    });
    child.on('close', function (code) {
      const text = out || err;
      resolve({ ok: (code === 0 || !!out.trim()), text: text, error: code === 0 ? null : ('종료 코드 ' + code) });
    });
  });
}

module.exports = { research, runCli, buildPrompt, SOURCE_LABELS };
