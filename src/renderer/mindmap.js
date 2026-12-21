'use strict';
/* 마크다운(연구 결과) → 트리 → 접이식 마인드맵 HTML.
   브라우저(window.mindmap)와 Node(require) 양쪽에서 사용. CSP 안전(문자열 이스케이프). */
(function () {
  function escape(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function stripInline(s) {
    return String(s == null ? '' : s)
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')   // 링크 → 텍스트
      .replace(/[*`_#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function truncate(s, n) { n = n || 70; s = String(s); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; }
  function splitRow(line) { return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function (c) { return c.trim(); }); }

  // 마크다운을 {text, children[]} 트리로
  function buildTree(markdown, rootLabel) {
    const root = { text: rootLabel || '연구', children: [] };
    const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
    const stack = [{ level: 0, node: root }];
    function top() { return stack[stack.length - 1].node; }
    function pushHeading(level, text) {
      while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
      const node = { text: text, children: [] };
      top().children.push(node);
      stack.push({ level: level, node: node });
    }
    function addLeaf(text) {
      const t = truncate(stripInline(text));
      if (!t) return;
      const parent = top();
      if (parent.children.length < 14) parent.children.push({ text: t, children: [] });
    }

    let inCode = false;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (/^```/.test(t)) { inCode = !inCode; continue; }
      if (inCode || t === '') continue;
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) continue;

      const hm = t.match(/^(#{1,6})\s+(.*)$/);
      if (hm) { pushHeading(hm[1].length, truncate(stripInline(hm[2]), 40)); continue; }

      // GFM 표 → 행마다 분기 노드
      if (/^\|.+\|$/.test(t) && i + 1 < lines.length && /^\|[\s:\-|]+\|$/.test(lines[i + 1].trim())) {
        const header = splitRow(t);
        i++;
        const parent = top();
        while (i + 1 < lines.length && /^\|.+\|$/.test(lines[i + 1].trim())) {
          i++;
          const cells = splitRow(lines[i].trim());
          const rowNode = { text: truncate(stripInline(cells[0] || ''), 40), children: [] };
          for (let c = 1; c < cells.length; c++) {
            const label = header[c] ? (stripInline(header[c]) + ': ') : '';
            const val = stripInline(cells[c] || '');
            if (val) rowNode.children.push({ text: truncate(label + val, 70), children: [] });
          }
          if (parent.children.length < 16 && rowNode.text) parent.children.push(rowNode);
        }
        continue;
      }

      const li = t.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/);
      if (li) { addLeaf(li[1]); continue; }

      addLeaf(t);
    }
    return root;
  }

  function nodeHTML(node, isRoot) {
    const hasKids = node.children && node.children.length;
    const itemCls = 'mm-item' + (isRoot ? ' mm-top' : '');
    const nodeCls = 'mm-node' + (isRoot ? ' mm-rt' : '') + (hasKids ? ' has-kids' : '');
    const caret = hasKids ? '<span class="mm-caret">▾</span>' : '';
    let html = '<div class="' + itemCls + '"><div class="' + nodeCls + '">' + caret + '<span class="mm-label">' + escape(node.text) + '</span></div>';
    if (hasKids) {
      html += '<div class="mm-sub">' + node.children.map(function (c) { return nodeHTML(c, false); }).join('') + '</div>';
    }
    html += '</div>';
    return html;
  }
  function renderMindmapHTML(tree) {
    return '<div class="mm-canvas">' + nodeHTML(tree, true) + '</div>';
  }

  const apiObj = { buildTree: buildTree, renderMindmapHTML: renderMindmapHTML };
  if (typeof module !== 'undefined' && module.exports) module.exports = apiObj;
  if (typeof window !== 'undefined') window.mindmap = apiObj;
})();
