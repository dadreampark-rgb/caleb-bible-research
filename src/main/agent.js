'use strict';
// 연구 에이전트(엔진 A + 엔진 B 종합): 계획 → 수집 → 종합·검증.
// 순수 로직(계획 파싱·근거 수집·프롬프트 구성)은 Electron 비의존으로 분리해 테스트 가능.

const SOURCE_LABELS = {
  kci: '국내 학술지·논문 (KCI, RISS, DBpia)',
  atla: '해외 신학·학술 (ATLA Religion, JSTOR, de Gruyter, Brill)',
  scholar: '학술 검색 (Google Scholar, Semantic Scholar)',
  original: '성경 원어·본문 (STEP Bible, Bible Hub, Blue Letter Bible)',
  books: '국내외 도서 (교보문고, 알라딘, 국립중앙도서관)',
  web: '일반 웹 (배경·역사·예화 등)'
};

// ---- 1) 계획 프롬프트 ----
function buildPlanPrompt(topic) {
  return [
    '당신은 목회자의 성경 연구를 돕는 연구 설계자입니다.',
    '아래 주제를 깊이 연구하기 위한 계획을 세우세요.',
    '다음 JSON만 출력하세요(설명 금지). 코드블록으로 감싸세요:',
    '```json',
    '{ "subquestions": ["하위 질문 3~5개"], "terms": ["핵심어/원어 키워드 3~6개"] }',
    '```',
    '',
    '[주제]',
    topic
  ].join('\n');
}

// ```json ... ``` 또는 본문 내 첫 {...} 에서 계획 파싱
function parsePlan(text, topic) {
  const fallback = { subquestions: [topic], terms: [topic] };
  if (!text) return fallback;
  let jsonStr = null;
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) jsonStr = fence[1];
  if (!jsonStr) {
    const brace = text.match(/\{[\s\S]*\}/);
    if (brace) jsonStr = brace[0];
  }
  if (!jsonStr) return fallback;
  try {
    const obj = JSON.parse(jsonStr.trim());
    const subq = Array.isArray(obj.subquestions) ? obj.subquestions.filter(Boolean).map(String) : [];
    const terms = Array.isArray(obj.terms) ? obj.terms.filter(Boolean).map(String) : [];
    if (!subq.length && !terms.length) return fallback;
    return { subquestions: subq.length ? subq : [topic], terms: terms };
  } catch (e) {
    return fallback;
  }
}

// ---- 2) 엔진 A 근거 수집 ----
// searchFn(query) -> [{bookId,title,page,snippet}] ; 질의들을 돌며 상위 결과 수집·중복 제거
function gatherLocal(searchFn, queries, cap) {
  cap = cap || 10;
  const seen = {};
  const out = [];
  for (let i = 0; i < queries.length && out.length < cap; i++) {
    const q = (queries[i] || '').trim();
    if (!q) continue;
    let res = [];
    try { res = searchFn(q) || []; } catch (e) { res = []; }
    for (let j = 0; j < res.length && out.length < cap; j++) {
      const r = res[j];
      const key = r.bookId + '#' + r.page;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ bookId: r.bookId, title: r.title, page: r.page, snippet: r.snippet });
    }
  }
  return out;
}

function formatEvidence(evidence) {
  if (!evidence.length) return '(내 서재에서 관련 근거를 찾지 못함)';
  return evidence.map(function (e, i) {
    return (i + 1) + '. 『' + e.title + '』 ' + e.page + '쪽: ' + e.snippet;
  }).join('\n');
}

// ---- 3) 종합·검증 프롬프트 ----
function buildSynthPrompt(topic, plan, evidence, options) {
  options = options || {};
  const sources = (options.sources && options.sources.length) ? options.sources : Object.keys(SOURCE_LABELS);
  const srcLines = sources.filter(function (s) { return SOURCE_LABELS[s]; }).map(function (s) { return '  - ' + SOURCE_LABELS[s]; });

  const lines = [
    '당신은 목회자의 설교·성경 연구를 돕는 연구 종합가입니다.',
    '아래 주제를, 제공된 "내 서재 근거"와 웹 조사를 함께 엮어 한국어로 종합하세요.',
    '',
    '[주제]', topic, '',
    '[하위 질문]', plan.subquestions.map(function (q) { return '  - ' + q; }).join('\n'), '',
    '[웹에서 우선 조사할 자료]', srcLines.join('\n'), '',
    '[내 서재 근거 — 반드시 참고·대조하고, 인용 시 『책』 n쪽으로 표기]',
    formatEvidence(evidence), '',
    '[반드시 지킬 원칙]',
    '- 각 주장 끝에 근거 표시를 붙이세요: 내 서재 근거는 [서재], 웹 근거는 [웹], 확인되지 않으면 [확인 필요].',
    '- 출처(저자/제목/학술지/URL 또는 『책』 n쪽)를 함께 제시하세요.',
    '- 교리적으로 다투는 지점은 단정하지 말고 여러 입장을 대조하세요.',
    '- 지어내지 마세요. 모르면 [확인 필요]로 두세요.',
    '',
    '[출력 형식 — 마크다운]',
    '## 요약',
    '(3~5문장)',
    '## 관점 대조표',
    '| 입장/전통 | 핵심 주장 | 근거·대표 학자 | 비고 |',
    '| --- | --- | --- | --- |',
    '| … | … | … | … |',
    '## 핵심 내용',
    '- 내용 … [서재|웹|확인 필요] (출처: …)',
    '## 설교·적용 포인트',
    '- …',
    '## 출처 목록',
    '1. [제목](URL) 또는 『책』 n쪽 — 설명'
  ];
  return lines.join('\n');
}

// ---- 오케스트레이션 ----
// deps: { runCli(prompt, opts)->Promise<{ok,text,error}>, search(query)->results }
// hooks: { step(id,status,detail), data(text), onSpawn(killFn) }
async function runResearch(topic, options, deps, hooks) {
  hooks = hooks || {};
  function step(id, status, detail) { if (hooks.step) hooks.step(id, status, detail); }

  // 1) 계획
  step('plan', 'run', '질문을 하위 질문으로 분해 중…');
  const planRes = await deps.runCli(buildPlanPrompt(topic), { onSpawn: hooks.onSpawn });
  if (!planRes.ok || hooks.canceled?.()) throw new Error(planRes.error || '연구 중지');
  const plan = parsePlan(planRes.text, topic);
  step('plan', 'done', plan.subquestions.length + '개 하위 질문 · 핵심어 ' + plan.terms.length + '개');

  // 2) 엔진 A 근거 수집
  step('gather', 'run', '내 서재에서 근거 수집 중…');
  const queries = [topic].concat(plan.subquestions, plan.terms);
  const share=options?.includeLibrary===true;
  const initial=share && deps.searchTopic ? await deps.searchTopic(topic) : null;
  const evidence = share ? gatherLocal(q=>q===topic && initial ? initial : deps.search(q),queries,10) : [];
  if (hooks.canceled?.()) throw new Error('연구 중지');
  step('gather', 'done', '내 서재 근거 ' + evidence.length + '개 수집');

  // 3) 종합·검증
  step('synth', 'run', '연구 내용 종합·관점 대조 중…');
  const synthRes = await deps.runCli(buildSynthPrompt(topic, plan, evidence, options), {
    onData: hooks.data, onSpawn: hooks.onSpawn
  });
  step('synth', synthRes.ok ? 'done' : 'error', synthRes.ok ? '완료' : (synthRes.error || '오류'));

  return {
    ok: synthRes.ok,
    error: synthRes.error || null,
    markdown: synthRes.text,
    plan: plan,
    evidence: evidence
  };
}

module.exports = {
  buildPlanPrompt, parsePlan, gatherLocal, formatEvidence, buildSynthPrompt, runResearch, SOURCE_LABELS
};
