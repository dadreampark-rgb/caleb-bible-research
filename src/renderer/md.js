'use strict';
/* 가벼운 마크다운 렌더러 + 출처 추출 (외부 라이브러리 없이, CSP 안전).
   브라우저(window.md)와 Node(require) 양쪽에서 사용. */
(function () {
  function escape(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function inline(s) {
    // 코드 → 링크 → 굵게 → 기울임 순
    s = s.replace(/`([^`]+)`/g, '<code class="md-code">$1</code>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, txt, url) {
      if (/^https?:\/\//i.test(url)) {
        return '<a class="md-link" href="' + url + '" data-ext="' + url + '" target="_blank" rel="noreferrer">' + txt + '</a>';
      }
      return txt;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return s;
  }

  function splitRow(line) {
    return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function (c) { return c.trim(); });
  }

  function renderMarkdown(src) {
    const lines = escape(src).replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let inList = false, listType = null;
    let inCode = false, codeBuf = [];
    function closeList() { if (inList) { html += (listType === 'ol' ? '</ol>' : '</ul>'); inList = false; listType = null; } }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const t = line.trim();

      if (/^```/.test(t)) {
        if (inCode) { html += '<pre class="md-pre"><code>' + codeBuf.join('\n') + '</code></pre>'; inCode = false; codeBuf = []; }
        else { closeList(); inCode = true; }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }

      if (t === '') { closeList(); continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { closeList(); html += '<hr/>'; continue; }

      const hm = t.match(/^(#{1,6})\s+(.*)$/);
      if (hm) { closeList(); const lvl = hm[1].length; html += '<h' + lvl + ' class="md-h md-h' + lvl + '">' + inline(hm[2]) + '</h' + lvl + '>'; continue; }

      if (/^&gt;\s?/.test(t)) { closeList(); html += '<blockquote class="md-bq">' + inline(t.replace(/^&gt;\s?/, '')) + '</blockquote>'; continue; }

      const om = t.match(/^(\d+)[.)]\s+(.*)$/);
      if (om) { if (!inList || listType !== 'ol') { closeList(); html += '<ol class="md-ol">'; inList = true; listType = 'ol'; } html += '<li>' + inline(om[2]) + '</li>'; continue; }

      const um = t.match(/^[-*+]\s+(.*)$/);
      if (um) { if (!inList || listType !== 'ul') { closeList(); html += '<ul class="md-ul">'; inList = true; listType = 'ul'; } html += '<li>' + inline(um[1]) + '</li>'; continue; }

      // GFM 표: 헤더행 + 구분선 + 행들 (양끝 파이프 형식)
      if (/^\|.+\|$/.test(t) && i + 1 < lines.length && /^\|[\s:\-|]+\|$/.test(lines[i + 1].trim())) {
        closeList();
        const header = splitRow(t);
        i++; // 구분선 건너뜀
        const rows = [];
        while (i + 1 < lines.length && /^\|.+\|$/.test(lines[i + 1].trim())) {
          i++;
          rows.push(splitRow(lines[i].trim()));
        }
        const th = '<thead><tr>' + header.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead>';
        const tb = '<tbody>' + rows.map(function (r) {
          return '<tr>' + r.map(function (c) { return '<td>' + inline(c) + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody>';
        html += '<div class="md-table-wrap"><table class="md-table">' + th + tb + '</table></div>';
        continue;
      }

      closeList();
      html += '<p>' + inline(t) + '</p>';
    }
    closeList();
    if (inCode) { html += '<pre class="md-pre"><code>' + codeBuf.join('\n') + '</code></pre>'; }
    return html;
  }

  // 원문 마크다운에서 출처(링크/URL) 추출
  function extractSources(src) {
    const out = [];
    const seen = {};
    let m;
    const linkRe = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
    while ((m = linkRe.exec(src))) {
      const url = m[2];
      if (!seen[url]) { seen[url] = 1; out.push({ text: m[1], url: url }); }
    }
    const bareRe = /(^|[\s(])(https?:\/\/[^\s)]+)/g;
    while ((m = bareRe.exec(src))) {
      const url = m[2].replace(/[.,;]+$/, '');
      if (!seen[url]) { seen[url] = 1; out.push({ text: url, url: url }); }
    }
    return out;
  }

  const apiObj = { renderMarkdown: renderMarkdown, extractSources: extractSources };
  if (typeof module !== 'undefined' && module.exports) module.exports = apiObj;
  if (typeof window !== 'undefined') window.md = apiObj;
})();
