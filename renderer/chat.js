// Offline chat viewer: renders window.CHAT (built by tools/export.js) like the ChatGPT page.
// Generative-UI answers run through runtime.js (interactive); others through markdown.js.
(function () {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const fmtSize = (b) => (b == null ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b > 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`);

  function attachment(a) {
    if (a.isImage) { const img = el('img', 'att-img'); img.src = a.path; img.alt = a.name; img.loading = 'lazy'; return img; }
    const chip = el('a', 'att-chip'); chip.href = a.path; chip.target = '_blank';
    chip.append(el('span', 'att-icon', '📄'), el('span', 'att-name', a.name), el('span', 'att-meta', `${a.bigPaste ? 'Pasted text · ' : ''}${fmtSize(a.size)}`));
    return chip;
  }

  // Local image; if it was not downloaded, say so instead of showing a broken image.
  function image(src, alt, w, hgt) {
    const fig = el('figure', 'gen-img');
    const img = el('img'); img.src = src; img.alt = alt || ''; img.loading = 'lazy';
    if (w && hgt) img.style.aspectRatio = w + '/' + hgt;
    img.onerror = () => fig.replaceChildren(el('div', 'img-missing', 'Image not downloaded: ' + src));
    fig.append(img);
    if (alt) fig.append(el('figcaption', 'd-caption', alt));
    return fig;
  }

  // Python "interactive dataframe" (CSV) and chart (JSON spec), embedded at export time.
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
      if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function dataviz(part) {
    const box = el('div', 'd-card dataviz');
    box.append(el('div', 'd-title', part.title || (part.vizType === 'table' ? 'Table' : 'Chart')));
    const link = el('a', 'd-link', part.path); link.href = part.path; link.target = '_blank';
    if (!part.data) { box.append(el('div', 'd-caption', 'Data file not downloaded: '), link); return box; }
    if (part.vizType === 'table') {
      const [head, ...rows] = parseCsv(part.data).filter((r) => r.length > 1 || r[0]);
      const filter = el('input', 'd-input'); filter.placeholder = 'Filter rows…';
      const wrap = el('div', 'd-table'); const t = el('table'); wrap.append(t);
      let sortCol = -1, asc = true;
      const draw = () => {
        const q = filter.value.toLowerCase();
        let rs = rows.filter((r) => !q || r.some((c) => c.toLowerCase().includes(q)));
        if (sortCol >= 0) rs = [...rs].sort((a, b) => { const x = a[sortCol], y = b[sortCol]; const n = parseFloat(x) - parseFloat(y); return (isNaN(n) ? String(x).localeCompare(y) : n) * (asc ? 1 : -1); });
        t.replaceChildren();
        const numeric = head.map((_, i) => rows.length && rows.every((r) => r[i] === '' || !isNaN(parseFloat(r[i]))));
        const tr = el('tr'); head.forEach((hd, i) => { const th = el('th', null, hd + (i === sortCol ? (asc ? ' ▲' : ' ▼') : '')); th.style.cursor = 'pointer'; if (numeric[i]) th.style.textAlign = 'right'; th.onclick = () => { asc = sortCol === i ? !asc : true; sortCol = i; draw(); }; tr.append(th); }); t.append(tr);
        rs.forEach((r) => { const row = el('tr'); r.forEach((c) => { const td = el('td', null, c); if (!isNaN(parseFloat(c))) td.style.textAlign = 'right'; row.append(td); }); t.append(row); });
      };
      filter.oninput = draw; draw();
      box.append(filter, wrap, el('div', 'd-caption', `${rows.length} rows · `));
      box.lastChild.append(link);
      return box;
    }
    try {
      const spec = JSON.parse(part.data);
      const content = { chartType: spec.type === 'pie' ? 'pie' : spec.type === 'scatter' ? 'scatter' : spec.type === 'line' ? 'line' : 'bar', xKey: 'x', xAxisLabel: spec.x_label,
        series: (spec.datasets || []).map((d, i) => ({ dataKey: 's' + i, label: d.label || spec.y_label || 'value' })),
        data: (spec.labels || []).map((lab, j) => Object.assign({ x: lab, name: lab }, ...(spec.datasets || []).map((d, i) => ({ ['s' + i]: d.data[j] })))) };
      if (content.chartType === 'pie') Object.assign(content, { nameKey: 'name', valueKey: 's0' });
      box.append(window.dilChart(content));
      if (spec.y_label) box.append(el('div', 'd-caption', `y: ${spec.y_label}`));
    } catch (e) { box.append(el('pre', 'd-pre', part.data)); }
    return box;
  }

  function work(items) {
    const d = el('details', 'work');
    const label = items.find((w) => w.kind === 'recap')?.text || `Worked · ${((n) => `${n} step${n === 1 ? '' : 's'}`)(items.filter((w) => w.kind === 'tool').length)}`;
    d.append(el('summary', null, label));
    for (const w of items) {
      if (w.kind === 'recap') continue;
      if (w.kind === 'thought') { const t = el('div', 'work-thought'); t.append(el('strong', null, w.title || 'Thinking'), document.createTextNode(w.text ? ' — ' + w.text : '')); d.append(t); continue; }
      const t = el('div', 'work-tool');
      t.append(el('div', 'work-name', w.name));
      if (w.input) t.append(el('pre', 'd-pre', w.input));
      if (w.output != null) { const o = el('pre', 'd-pre work-out', w.output); t.append(o); }
      for (const p of w.images || []) t.append(image(p));
      if (w.outputPath) { const a = el('a', 'd-link', 'full output'); a.href = w.outputPath; a.target = '_blank'; t.append(a); }
      d.append(t);
    }
    return d;
  }

  // Theme: system preference by default; the button cycles Auto → Light → Dark (remembered).
  function themeToggle() {
    const modes = ['auto', 'light', 'dark'];
    let mode = localStorage.getItem('chat-export-theme') || 'auto';
    const b = el('button', 'theme-toggle');
    const apply = () => {
      if (mode === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = mode;
      b.textContent = `Theme: ${mode}`;
      const scheme = mode === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : mode;
      document.querySelectorAll('iframe.d-app').forEach((f) => f.contentWindow?.postMessage({ type: 'dil-theme', scheme }, '*'));
      const changed = window.DIL_THEME && window.DIL_THEME !== scheme;
      window.DIL_THEME = scheme;
      if (changed) window.dilRedrawMermaid?.();
    };
    b.onclick = () => { mode = modes[(modes.indexOf(mode) + 1) % modes.length]; localStorage.setItem('chat-export-theme', mode); apply(); };
    apply();
    return b;
  }

  function renderTurn(turn, root, pager) {
    {
      if (turn.role === 'user') {
        const wrap = el('section', 'turn user');
        const bubble = el('div', 'bubble');
        if (turn.attachments?.length) { const a = el('div', 'atts'); turn.attachments.forEach((x) => a.append(attachment(x))); bubble.append(a); }
        if (turn.text) {
          const t = el('div', 'user-text'); t.textContent = turn.text; bubble.append(t);
          if (turn.text.length > 1200 || turn.text.split('\n').length > 14) {
            t.classList.add('collapsed');
            const more = el('button', 'show-more', 'Show more');
            more.onclick = () => { const c = t.classList.toggle('collapsed'); more.textContent = c ? 'Show more' : 'Show less'; };
            bubble.append(more);
          }
        }
        wrap.append(bubble, el('div', 'turn-time', turn.time));
        if (pager) wrap.append(pager);
        root.append(wrap);
        return;
      }
      const wrap = el('section', 'turn assistant');
      if (pager) wrap.append(pager);
      for (const part of turn.parts) {
        if (part.kind === 'work') { wrap.append(work(part.items)); continue; }
        if (part.kind === 'image') { wrap.append(image(part.path, part.alt, part.width, part.height)); continue; }
        if (part.kind === 'dataviz') { wrap.append(dataviz(part)); continue; }
        if (part.kind === 'hidden') { const d = el('details', 'work hidden-part'); d.append(el('summary', null, part.label + ' (not shown in ChatGPT)')); const b = el('div', 'msg-body'); b.innerHTML = window.renderMarkdown(part.markdown || ''); d.append(b); wrap.append(d); continue; }
        const body = el('div', 'msg-body');
        wrap.append(body);
        if (part.dil) {
          try { window.mountDilBlock(body, part.dil); } catch (e) { body.innerHTML = window.renderMarkdown(part.markdown || ''); body.append(el('div', 'd-caption', '⚠ interactive rendering failed: ' + e)); }
        } else body.innerHTML = window.renderMarkdown(part.markdown || '');
        body.querySelectorAll('pre.d-pre > code[data-lang]').forEach((c) => {
          if (/^mermaid$/i.test(c.dataset.lang) && window.dilMermaid) c.parentElement.replaceWith(window.dilMermaid(c.textContent));
          else window.dilHighlight?.(c, c.dataset.lang);
        });
      }
      window.typesetMath?.(wrap);
      root.append(wrap);
    }
  }

  // Branches: chat.versions = [{ at: turnIndex, versions: [{ active } | { turns }] }]. Choosing a version
  // replaces everything from that turn on, like the ‹ 2/3 › switcher in ChatGPT.
  function render(chat, root) {
    document.body.append(themeToggle());
    const head = el('header', 'chat-head');
    head.append(el('h1', null, chat.title), el('div', 'd-caption', `${chat.created} · exported ${chat.exported}`));
    const list = el('div', 'turns');
    root.append(head, list);
    const forks = new Map((chat.versions || []).map((v) => [v.at, v]));
    let choice = null; // { at, k } — a non-active version picked at fork "at"
    const pagerFor = (at) => {
      const fork = forks.get(at); if (!fork) return null;
      const n = fork.versions.length, active = fork.versions.findIndex((v) => v.active);
      const k = choice?.at === at ? choice.k : active;
      const p = el('div', 'version-pager');
      const go = (d) => { const nk = (k + d + n) % n; choice = nk === active ? null : { at, k: nk }; draw(); };
      const prev = el('button', null, '‹'); prev.onclick = () => go(-1);
      const next = el('button', null, '›'); next.onclick = () => go(1);
      p.append(prev, el('span', null, `${k + 1}/${n}`), next);
      p.title = 'Other versions of this message (edited or regenerated in ChatGPT)';
      return p;
    };
    function draw() {
      const y = window.scrollY;
      list.replaceChildren();
      const turns = choice ? [...chat.turns.slice(0, choice.at), ...forks.get(choice.at).versions[choice.k].turns] : chat.turns;
      turns.forEach((t, i) => renderTurn(t, list, i <= (choice?.at ?? Infinity) ? pagerFor(i) : null));
      window.scrollTo(0, y);
    }
    draw();
  }
  window.renderChat = render;
})();
