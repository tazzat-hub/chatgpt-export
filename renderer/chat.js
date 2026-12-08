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

  function work(items) {
    const d = el('details', 'work');
    const label = items.find((w) => w.kind === 'recap')?.text || `Worked · ${items.filter((w) => w.kind === 'tool').length} steps`;
    d.append(el('summary', null, label));
    for (const w of items) {
      if (w.kind === 'recap') continue;
      if (w.kind === 'thought') { const t = el('div', 'work-thought'); t.append(el('strong', null, w.title || 'Thinking'), document.createTextNode(w.text ? ' — ' + w.text : '')); d.append(t); continue; }
      const t = el('div', 'work-tool');
      t.append(el('div', 'work-name', w.name));
      if (w.input) t.append(el('pre', 'd-pre', w.input));
      if (w.output != null) { const o = el('pre', 'd-pre work-out', w.output); t.append(o); }
      if (w.outputPath) { const a = el('a', 'd-link', 'full output'); a.href = w.outputPath; a.target = '_blank'; t.append(a); }
      d.append(t);
    }
    return d;
  }

  function render(chat, root) {
    const head = el('header', 'chat-head');
    head.append(el('h1', null, chat.title), el('div', 'd-caption', `${chat.created} · exported ${chat.exported}`));
    root.append(head);
    for (const turn of chat.turns) {
      if (turn.role === 'user') {
        const wrap = el('section', 'turn user');
        const bubble = el('div', 'bubble');
        if (turn.attachments?.length) { const a = el('div', 'atts'); turn.attachments.forEach((x) => a.append(attachment(x))); bubble.append(a); }
        if (turn.text) { const t = el('div', 'user-text'); t.textContent = turn.text; bubble.append(t); }
        wrap.append(bubble, el('div', 'turn-time', turn.time));
        root.append(wrap);
        continue;
      }
      const wrap = el('section', 'turn assistant');
      for (const part of turn.parts) {
        if (part.kind === 'work') { wrap.append(work(part.items)); continue; }
        const body = el('div', 'msg-body');
        wrap.append(body);
        if (part.dil) {
          try { window.mountDilBlock(body, part.dil); } catch (e) { body.innerHTML = window.renderMarkdown(part.markdown || ''); body.append(el('div', 'd-caption', '⚠ interactive rendering failed: ' + e)); }
        } else body.innerHTML = window.renderMarkdown(part.markdown || '');
      }
      root.append(wrap);
    }
  }
  window.renderChat = render;
})();
