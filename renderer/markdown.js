// Small Markdown → HTML renderer for messages without generative UI (user text, plain answers).
// Covers what ChatGPT emits: headings, paragraphs, emphasis, inline code, links, lists, tables,
// fenced code, blockquotes, rules. Output is built from escaped text, so it is safe to inject.
(function () {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // LaTeX: \(…\), \[…\], $$…$$ and $…$. A single-dollar span starting with a digit counts only when it
  // has TeX in it, so prices ("$5 and $10") stay text. Drawn by typesetMath (Temml); the TeX source is
  // the fallback text.
  const mathSpan = (tex, display) => `<span class="d-math"${display ? ' data-display=""' : ''} data-tex="${esc(tex)}">${esc(tex)}</span>`;

  function inline(s) {
    const codes = []; const maths = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    const keep = (tex, display) => { maths.push([tex, display]); return `\u0001${maths.length - 1}\u0001`; };
    s = s.replace(/\\\[(.+?)\\\]/g, (_, t) => keep(t, true))
      .replace(/\\\((.+?)\\\)/g, (_, t) => keep(t, false))
      .replace(/\$\$(.+?)\$\$/g, (_, t) => keep(t, true))
      .replace(/(^|[^\\$\w])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?![\w$])/g, (m, pre, t) => (/^\d/.test(t) && !/[\\^_=]/.test(t) ? m : pre + keep(t, false)));
    s = esc(s)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => `<img alt="${a}" src="${u}" class="d-img">`)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a class="d-link" href="${u}" target="_blank" rel="noreferrer">${t}</a>`)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/\\([\\`*_{}[\]()#+\-.!:|])/g, '$1');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code class="d-code">${esc(codes[i])}</code>`)
      .replace(/\u0001(\d+)\u0001/g, (_, i) => mathSpan(maths[i][0], maths[i][1]));
  }

  function render(md) {
    const lines = md.replace(/\r/g, '').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; ) {
      const l = lines[i];
      const fence = l.match(/^\s*(`{3,}|~{3,})\s*([\w+-]*)/);
      if (fence) {
        const body = []; i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
        i++; out.push(`<pre class="d-pre"><code data-lang="${esc(fence[2])}">${esc(body.join('\n'))}</code></pre>`); continue;
      }
      const bm = l.trim().match(/^(\$\$|\\\[)(.*)$/);
      if (bm) { // display math, on one line or several
        const close = bm[1] === '$$' ? '$$' : '\\]';
        const body = []; let rest = bm[2]; i++;
        while (!rest.includes(close) && i < lines.length) { body.push(rest); rest = lines[i++]; }
        body.push(rest.includes(close) ? rest.slice(0, rest.indexOf(close)) : rest);
        out.push(`<div class="d-math-block">${mathSpan(body.join('\n').trim(), true)}</div>`); continue;
      }
      const h = l.match(/^(#{1,6})\s+(.*)/);
      if (h) { out.push(`<div class="d-title" data-size="${['2xl', 'xl', 'lg', 'md', 'sm', 'sm'][h[1].length - 1]}">${inline(h[2])}</div>`); i++; continue; }
      if (/^\s*(---|\*\*\*|___)\s*$/.test(l)) { out.push('<hr class="d-divider">'); i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        const row = (r) => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim()));
        const head = row(l); i += 2; const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(row(lines[i++]));
        out.push(`<div class="d-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
        continue;
      }
      const li = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/);
      if (li) {
        const ordered = /\d/.test(li[2]); const items = [];
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/);
          if (m) { items.push(m[3]); i++; continue; }
          if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; }
          break;
        }
        out.push(`<${ordered ? 'ol' : 'ul'} class="d-list">${items.map((t) => `<li>${inline(t.replace(/^\[( |x)\]\s*/i, (m, x) => (x.trim() ? '☑ ' : '☐ ')))}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
        continue;
      }
      if (/^\s*>/.test(l)) {
        const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push(`<blockquote class="d-quote">${render(q.join('\n'))}</blockquote>`); continue;
      }
      if (!l.trim()) { i++; continue; }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^\s*(#{1,6}\s|```|~~~|>|\||[-*+]\s|\d+[.)]\s|\$\$|\\\[)/.test(lines[i])) para.push(lines[i++]);
      if (!para.length) para.push(lines[i++]);
      out.push(`<p class="d-text">${para.map(inline).join('<br>')}</p>`);
    }
    return out.join('\n');
  }

  // Draw the math spans render() produced, when Temml is included (it is, if the chat has math).
  function typesetMath(root) {
    if (!window.temml) return;
    root.querySelectorAll('.d-math[data-tex]').forEach((el) => {
      try { window.temml.render(el.dataset.tex, el, { displayMode: el.hasAttribute('data-display'), throwOnError: false }); el.removeAttribute('data-tex'); } catch { /* keep the TeX text */ }
    });
  }

  if (typeof module !== 'undefined') module.exports = { renderMarkdown: render };
  else { window.renderMarkdown = render; window.typesetMath = typesetMath; }
})();
