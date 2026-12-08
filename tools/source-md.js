// Split an assistant message's source text (Markdown + inline generative-UI markup) into segments,
// so agents get plain Markdown plus the UI code fenced verbatim.
//
// Segment kinds: 'md' | 'ui' (component markup with its {@body}/{#each} logic) | 'writing' (WritingBlock text)
//   | 'logic' ({@body}/{@module} declarations with no element; shared by the elements that follow)

// Track element depth across a chunk of markup, ignoring anything inside {...} expressions and quotes.
// Bodies of these elements are raw HTML/CSS/JS (braces and "<" mean nothing there).
const RAW_TAGS = new Set(['AppBlock', 'WritingBlock', 'CodeBlock', 'script', 'style']);

function makeScanner() {
  let depth = 0, opened = 0, brace = 0, quote = null, inTag = false, closing = false, prev = '', name = '', raw = null;
  return {
    get depth() { return depth; },
    get opened() { return opened; }, // elements opened so far, including one-line and self-closing ones
    get idle() { return depth === 0 && brace === 0 && !inTag && !raw; },
    feed(s) {
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (raw) { if (s.startsWith(raw, i)) raw = null; else { prev = c; continue; } }
        if (quote) { if (c === quote && prev !== '\\') quote = null; prev = c; continue; }
        if (brace > 0) {
          if (c === '"' || c === "'" || c === '`') quote = c;
          else if (c === '{') brace++;
          else if (c === '}') brace--;
          prev = c; continue;
        }
        if (c === '{') { brace++; prev = c; continue; }
        if (inTag) {
          if (c === '"' || c === "'") quote = c;
          else if (c === '>') {
            const selfClose = prev === '/';
            if (closing) depth--; else { opened++; if (!selfClose) { depth++; if (RAW_TAGS.has(name)) raw = `</${name}`; } }
            inTag = false; closing = false;
          }
          prev = c; continue;
        }
        if (c === '<' && /[A-Za-z/]/.test(s[i + 1] || '')) { inTag = true; closing = s[i + 1] === '/'; name = (/^\/?([A-Za-z][\w-]*)/.exec(s.slice(i + 1)) || [])[1] || ''; }
        prev = c;
      }
    },
  };
}

const INLINE_TAGS = new Set(['text', 'title', 'caption', 'bold', 'italic', 'code', 'badge', 'icon', 'math', 'divider', 'spacer', 'label', 'blockquote', 'table', 'list']);
const UI_START = /^\s*(<[A-Za-z][\w-]*[\s/>]|<[A-Za-z][\w-]*$|\{[@#])/;
const CONTINUES = /^\s*(<[A-Za-z/]|\{[@#:/])/;

function splitSource(text) {
  const lines = text.split('\n');
  const segs = [];
  let md = [], inFence = false;
  const flushMd = () => { if (md.join('\n').trim()) segs.push({ kind: 'md', text: md.join('\n') }); md = []; };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence || !UI_START.test(line)) { md.push(line); continue; }

    // UI segment: consume until markup is closed and the next non-blank line doesn't continue it.
    flushMd();
    const sc = makeScanner();
    const seg = [];
    let j = i, tpl = 0;
    for (; j < lines.length; j++) {
      seg.push(lines[j]);
      sc.feed(lines[j] + '\n');
      tpl += (lines[j].match(/\{#(each|if|await|key)\b/g) || []).length - (lines[j].match(/\{\/(each|if|await|key)\}/g) || []).length;
      if (!sc.idle) continue;
      let k = j + 1; while (k < lines.length && !lines[k].trim()) k++;
      if (k >= lines.length) break;
      if (tpl > 0) continue; // inside {#each}/{#if}: keep going until it closes
      if (sc.opened) break; // one complete top-level element (with its preceding {@body} logic)
      if (!CONTINUES.test(lines[k])) break; // logic lines with no element after them
    }
    i = j;
    const body = seg.join('\n');
    const wb = body.match(/^\s*<WritingBlock([^>]*)>([\s\S]*)<\/WritingBlock>\s*$/);
    if (wb) { segs.push({ kind: 'writing', attrs: wb[1].trim(), text: wb[2].replace(/^\n|\n$/g, '') }); continue; }
    const cb = body.match(/^\s*<CodeBlock([^>]*)>([\s\S]*)<\/CodeBlock>\s*$/);
    if (cb) { segs.push({ kind: 'code', lang: (/language="([^"]*)"/.exec(cb[1]) || [])[1] || '', attrs: cb[1].trim(), text: cb[2].replace(/^\n|\n$/g, '') }); continue; }
    if (!sc.opened) { segs.push({ kind: 'logic', text: body }); continue; }
    // Root element (after any {@body …} logic lines) decides: text-level tags and server-resolved
    // components (Capitalized, e.g. DisplayAutomation) stay inline as Markdown; the rest are UI elements.
    const root = (body.replace(/^\s*(\{@[^\n]*\n\s*)*/, '').match(/^\s*(?:\{#[^\n]*\n\s*)*<([A-Za-z][\w-]*)/) || [])[1];
    if (root === 'AppBlock') { segs.push({ kind: 'app', text: body, root }); continue; }
    if (root && (INLINE_TAGS.has(root) || /^[A-Z]/.test(root))) { md.push(...seg); continue; }
    segs.push({ kind: 'ui', text: body, root });
  }
  flushMd();
  return segs;
}

// Longest backtick run inside text decides the fence length, so content can't break out.
function fence(lang, text) {
  const longest = Math.max(2, ...((text.match(/`+/g) || []).map((r) => r.length)));
  const f = '`'.repeat(longest + 1);
  return `${f}${lang}\n${text}\n${f}`;
}

// Rebuild the message as Markdown; onUi/onWriting/onLogic return the replacement text for each segment.
function sourceToAgentMarkdown(text, { onUi, onWriting, onLogic, onApp, onMd = (t) => t }) {
  let ui = 0, writing = 0, app = 0;
  return splitSource(text).map((s) => {
    if (s.kind === 'md') return onMd(s.text.trim());
    if (s.kind === 'writing') return onWriting(s, ++writing);
    if (s.kind === 'app') return onApp ? onApp(s, ++app) : fence('html', s.text.trim());
    if (s.kind === 'code') return fence(s.lang, s.text);
    if (s.kind === 'logic') return onLogic ? onLogic(s) : fence('chatgpt-ui', s.text.trim());
    return onUi(s, ++ui);
  }).filter(Boolean).join('\n\n');
}

// Top-level {@module …} declarations (constants/functions shared by the message's UI), as JS.
// ChatGPT's compiler leaves them out of model_dil_v2.code, so the UI throws ReferenceErrors
// without them (ChatGPT itself fails to render such messages).
// A declaration ends at its matching brace; if GPT left braces unbalanced, it ends before the next
// {@ line or blank line, and closing braces are added until it parses (repaired: true).
function moduleDeclarations(text) {
  const out = [];
  let i = 0;
  while ((i = text.indexOf('{@module', i)) >= 0) {
    let j = i, brace = 0, quote = null, closed = false;
    const limit = (() => { const m = /\n\s*(\{@|\n)/.exec(text.slice(i)); return m ? i + m.index : text.length; })();
    for (; j < text.length; j++) {
      const c = text[j];
      if (quote) { if (c === quote && text[j - 1] !== '\\') quote = null; continue; }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') brace++;
      else if (c === '}' && --brace === 0) { closed = true; break; }
    }
    if (closed && j <= limit) { out.push({ code: text.slice(i + 8, j).trim() }); i = j + 1; continue; }
    let code = text.slice(i + 8, limit).trim().replace(/\}$/, '');
    let ok = false;
    for (let k = 0; k < 4 && !ok; k++) { try { new Function(code); ok = true; } catch { code += '}'; } }
    out.push({ code: ok ? code : text.slice(i + 8, limit).trim(), repaired: ok, broken: !ok });
    i = limit;
  }
  return out;
}

module.exports = { splitSource, sourceToAgentMarkdown, fence, moduleDeclarations };
