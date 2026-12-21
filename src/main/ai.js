'use strict';
// 엔진 B: AI CLI 연동 골격.
// 사용자가 이미 쓰는 AI CLI(기본: Claude Code `claude -p`)를 자식 프로세스로 실행해
// 웹 조사·요약 결과를 스트리밍으로 받는다. CLI 종류가 바뀌어도 설정만 교체하면 된다.
const { spawn } = require('child_process');
const store = require('./store');

// 목회 연구용 조사 프롬프트를 구성한다. (출처 중심 원칙 반영)
function buildPrompt(userQuery) {
  return [
    '당신은 목회자의 성경 연구를 돕는 조사 조력자입니다.',
    '아래 주제/질문에 대해 신뢰할 수 있는 국내외 서적·학술지·참고문헌을 조사하고,',
    '반드시 각 내용에 출처(책·논문·URL)를 함께 제시하세요.',
    '확인되지 않은 내용은 추측하지 말고 "확인 필요"라고 표시하세요.',
    '한국어로, 목회 현장에서 바로 활용할 수 있게 정리하세요.',
    '',
    '[질문/주제]',
    userQuery
  ].join('\n');
}

// onData(text), onDone(code), onError(message)
function research(userQuery, callbacks) {
  const settings = store.getSettings();
  const cmd = settings.aiCliCommand || 'claude';
  const prompt = buildPrompt(userQuery);
  const args = (settings.aiCliArgs || ['-p', '{prompt}']).map(function (a) {
    return a.replace('{prompt}', prompt);
  });

  let child;
  try {
    // shell:true → Windows PATH에서 claude 등 CLI를 찾을 수 있게.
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

  // 취소 함수 반환
  return function cancel() {
    try { child.kill(); } catch (e) { /* 무시 */ }
  };
}

module.exports = { research, buildPrompt };
