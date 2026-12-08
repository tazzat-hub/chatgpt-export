// Relative path for a Markdown link: URL-encoded, parentheses too.
const mdPath = (p) => encodeURI(p).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
// Resolve ChatGPT's server components (Cite, FileCite, Link, Entity, AsyncImage, StockChart…) for
// agents: source tags become plain Markdown with real URLs and local file paths.
//
// Data comes from model_dil_v2.appData.opGenui.componentResults (keyed by __resolutionId). Cite and
// FileCite carry their ref ids in the result, so they map directly; images are matched by order
// (the k-th <AsyncImage> in the source is the k-th AsyncImage call in the compiled code).

const RESOLVED_CALL = /__dil\.jsx\(([A-Z][\w$]*),\{((?:[^{}]|\{[^{}]*\})*)\}/g;

// Ordered list of server-component calls in compiled code: [{ name, state }]
function resolvedCalls(dil) {
  const results = dil.appData?.opGenui?.componentResults || {};
  const out = [];
  for (const m of dil.code.matchAll(RESOLVED_CALL)) {
    const c = /"__resolutionId":__dilConstants\["(\d+)"\]/.exec(m[2]);
    const id = c ? dil.constants?.[c[1]] : null;
    out.push({ name: m[1], state: id ? results[id]?.state ?? null : null });
  }
  return out;
}

const attr = (tag, name) => {
  const m = new RegExp(`\\b${name}=(?:"([^"]*)"|\\{([^}]*)\\})`).exec(tag);
  if (!m) return undefined;
  if (m[1] != null) return m[1];
  try { return JSON.parse(m[2]); } catch { return m[2]; }
};
// Small DIL tags GPT writes inside Markdown text and tables → plain Markdown.
const ICON_TEXT = { check: '✓', 'check-circle': '✓', 'check-circle-filled': '✓', 'circle-check': '✓', x: '✗', 'x-circle': '✗', 'circle-x': '✗', 'alert-triangle': '⚠', 'triangle-alert': '⚠', info: 'ℹ', minus: '–', circle: '○' };
const INLINE_DIL = /<escape>([\s\S]*?)<\/escape>|<icon\b[^>]*?name="([^"]+)"[^>]*\/>|<box\b[^>]*?background="([^"]+)"[^>]*\/>|<\/?(?:text|bold|italic|code|row|box|col|label|title|span)\b[^>]*>/g;
function inlineDil(m, esc, icon, swatch) {
  if (esc != null) return esc.includes('`') ? esc : '`' + esc + '`';
  if (icon) return ICON_TEXT[icon] || `(${icon})`;
  if (swatch) return '■';
  if (/^<\/?bold\b/.test(m)) return '**';
  if (/^<\/?italic\b/.test(m)) return '_';
  if (/^<\/?code\b/.test(m)) return '`';
  return '';
}
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const mdLink = (text, url) => `[${String(text).replace(/[[\]]/g, '')}](${String(url).replace(/[()\s]/g, (c) => encodeURIComponent(c))})`;

// Per-message resolver. ctx: { planWebImage(url, info) → local path, fileById(fileId) → local path|undefined,
//   writeJson(name, data) → relative path }
function makeResolver(dil, ctx) {
  const calls = dil ? resolvedCalls(dil) : [];
  const cites = new Map(); const files = new Map();
  for (const c of calls) {
    if (c.name === 'Cite') for (const it of c.state?.items || []) if (it.ref_id) cites.set(it.ref_id, it);
    if (c.name === 'FileCite' && c.state?.refid) files.set(c.state.refid, c.state);
  }
  const queues = {};
  for (const c of calls) (queues[c.name] ||= []).push(c.state);
  const take = (name) => (queues[name] || []).shift() || null;
  const images = []; // web images used, in order: { url, path, page, title }

  const imageMd = (im, alt) => {
    const remote = im.content_url || im.thumbnail_url;
    if (!remote) return '';
    const p = ctx.planWebImage(remote, { page: im.url, title: im.title || alt });
    images.push({ url: remote, path: p, page: im.url });
    return `![${String(alt || im.title || 'image').replace(/[[\]]/g, '')}](${mdPath(p)})${im.url ? ` (from ${mdLink(host(im.url), im.url)})` : ''}`;
  };

  const replaceTag = (tag, name, inner) => {
    switch (name) {
      case 'Cite': {
        const refs = [].concat(attr(tag, 'refs') || attr(tag, 'ref') || []);
        const links = refs.map((r) => cites.get(r)).filter(Boolean).map((it) => mdLink(it.source_label || it.source_name || host(it.url), it.url));
        take('Cite');
        return links.length ? ` (${links.join(', ')})` : '';
      }
      case 'FileCite': {
        const f = files.get(attr(tag, 'ref')); take('FileCite');
        if (!f) return '';
        const a = attr(tag, 'line_range_start'), b = attr(tag, 'line_range_end');
        const local = ctx.fileById(f.file_id);
        return ` (source: ${local ? mdLink(f.file_name, mdPath(local)) : f.file_name}${a != null ? `, lines ${a}–${b ?? a}` : ''})`;
      }
      case 'MemoryCite': take('MemoryCite'); return ' (from ChatGPT memory)';
      case 'Entity': take('Entity'); return inner || attr(tag, 'value') || '';
      case 'Link': { take('Link'); const url = attr(tag, 'url') || attr(tag, 'href'); return url ? mdLink(inner || url, url) : inner; }
      case 'AsyncImage': { const st = take('AsyncImage'); const q = [].concat(attr(tag, 'query') || '').join(', '); const im = st?.images?.[0]; return im ? imageMd(im, q) : `(image: ${q})`; }
      case 'AsyncImageGroup': { const st = take('AsyncImageGroup'); const qs = [].concat(attr(tag, 'query') || []); return (st?.images || []).map((im, i) => imageMd(im, qs[i] || qs[0])).join('\n') || `(images: ${qs.join(', ')})`; }
      case 'DisplayAutomation': {
        const st = take('DisplayAutomation');
        if (!st?.title) return `(ChatGPT scheduled task ${attr(tag, 'automation_id') || ''})`;
        return `**Scheduled task:** ${st.emoji ? st.emoji + ' ' : ''}${st.title} — ${[st.schedule_label, st.compact_schedule_label].filter(Boolean).join(' ')}${st.status ? ` (${st.status})` : ''}${st.url ? ` — ${mdLink('open in ChatGPT', st.url)}` : ''}`;
      }
      case 'StockChart': {
        const st = take('StockChart'); const t = attr(tag, 'ticker');
        if (!st) return `(stock chart: ${t})`;
        const p = ctx.writeJson(`stock-${t}`, st);
        return `**Stock chart: ${st.asset_display_name || t}** — ${st.current_price_text || ''} ${st.price_status_text || ''} (chart data: [${p}](${mdPath(p)}))`;
      }
      default: return null;
    }
  };

  // Client widgets written as tags (<Chart content={…}/>, <MapWidgetV2 …/>): data comes from the
  // message's widget list, in order per category.
  const widgetQueues = {};
  for (const w of ctx.widgets || []) (widgetQueues[w.category] ||= []).push(w);
  const chartMd = (c) => {
    const cols = c.chartType === 'pie' ? [c.nameKey || 'name', c.valueKey || 'value'] : [c.xKey, ...(c.series || []).map((s) => s.dataKey)];
    const label = (k) => (c.series || []).find((s) => s.dataKey === k)?.label || k;
    const rows = (c.formattedData || c.data || []).map((d) => `| ${cols.map((k) => String(d[k] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`);
    return [`| ${cols.map(label).join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`, ...rows].join('\n');
  };
  const widgetTag = (name) => {
    if (name === 'Chart') {
      const w = (widgetQueues.visualization || []).shift(); const c = w?.data?.content;
      if (!c) return null;
      const p = ctx.writeJson(`chart-${++chartNo}`, c);
      return `**Chart (${c.chartType})**${c.xAxisLabel ? ` — x: ${c.xAxisLabel}` : ''} · spec: [${p}](${mdPath(p)})\n\n${chartMd(c)}`;
    }
    if (name === 'MapWidgetV2') {
      const w = (widgetQueues.map || []).shift(); const pts = w?.data?.points;
      if (!pts) return null;
      return `**Map**${w.data.title ? `: ${w.data.title}` : ''}\n\n${pts.map((x) => `- ${x.name} — ${x.address || ''} (${x.latitude}, ${x.longitude})`).join('\n')}`;
    }
    return null;
  };
  let chartNo = 0;
  const WIDGET_LINE = /^\s*<(Chart|MapWidgetV2)\b.*\/>\s*$/;

  const NAMES = 'Cite|FileCite|MemoryCite|Entity|Link|AsyncImage|AsyncImageGroup|StockChart|DisplayAutomation';
  const TAG = new RegExp(`<(${NAMES})\\b((?:[^>"{]|"[^"]*"|\\{[^}]*\\})*?)(?:/>|>([\\s\\S]*?)</\\1>)`, 'g');

  // Rewrite Markdown text (outside code fences).
  function markdown(text) {
    let inFence = false;
    return text.split('\n').map((line) => {
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return line; }
      if (inFence) return line;
      const wl = WIDGET_LINE.exec(line);
      if (wl) { const r = widgetTag(wl[1]); if (r != null) return r; }
      // rewrite only outside inline code spans
      return line.split(/(`+[^`]*`+)/).map((part, i) => (i % 2 ? part : part
        .replace(TAG, (all, name, _a, inner) => { const r = replaceTag(all, name, inner); return r == null ? all : r; })
        .replace(/<caption>([^<]*)<\/caption>/g, '_$1_')
        .replace(/<badge\b[^>]*>([^<]*)<\/badge>/g, '`$1`')
        .replace(INLINE_DIL, inlineDil))).join('');
    }).join('\n');
  }

  // UI code stays verbatim; consume its server components so later Markdown pairs correctly,
  // and list the resolved images/links it shows.
  function uiExtras(code) {
    const out = [];
    for (const line of code.split('\n')) { const wl = WIDGET_LINE.exec(line); if (wl) { const r = widgetTag(wl[1]); if (r) out.push(r); } }
    for (const m of code.matchAll(TAG)) {
      const r = replaceTag(m[0], m[1], m[3]);
      if (r && /^!\[|\n!\[/.test(r)) out.push(r);
      else if (r && m[1] === 'StockChart') out.push(r);
    }
    return out;
  }

  return { markdown, uiExtras, images };
}

module.exports = { makeResolver, resolvedCalls };
