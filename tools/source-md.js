// Split an assistant message's source text (Markdown + inline generative-UI markup) into segments,
// so agents get plain Markdown plus the UI code fenced verbatim.
//
// Segment kinds: 'md' | 'ui' (component markup with its {@body}/{#each} logic) | 'writing' (WritingBlock text)

// Track element depth across a chunk of markup, ignoring anything inside {...} expressions and quotes.
function makeScanner() {
  let depth = 0, brace = 0, quote = null, inTag = false, closing = false, tagStart = false, prev = '';
  return {
    get depth() { return depth; },
    get idle() { return depth === 0 && brace === 0 && !inTag; },
    feed(s) {
      for (let i = 0; i < s.length; i++) {
        const c = s[i];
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
            if (closing) depth--; else if (!selfClose) depth++;
            inTag = false; closing = false;
          }
          prev = c; continue;
        }
        if (c === '<' && /[A-Za-z/]/.test(s[i + 1] || '')) { inTag = true; closing = s[i + 1] === '/'; }
        prev = c;
      }
    },
  };
}

const INLINE_TAGS = new Set(['text', 'title', 'caption', 'bold', 'italic', 'code', 'badge', 'icon', 'math', 'divider', 'spacer', 'label', 'blockquote', 'table', 'list']);
const UI_START =/^\s*(<[A-Za-z][\w-]*[\s/>]|<[A-Za-z][\w-]*$|\{[@#])/;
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
    let j = i, tpl = 0, sawElement = false;
    for (; j < lines.length; j++) {
      seg.push(lines[j]);
      const before = sc.depth;
      sc.feed(lines[j] + '\n');
      if (sc.depth > 0 || before > 0 || /<[A-Za-z][^>]*\/>/.test(lines[j])) sawElement = true;
      tpl += (lines[j].match(/\{#(each|if|await|key)\b/g) || []).length - (lines[j].match(/\{\/(each|if|await|key)\}/g) || []).length;
      if (!sc.idle) continue;
      let k = j + 1; while (k < lines.length && !lines[k].trim()) k++;
      if (k >= lines.length) break;
      if (tpl > 0) continue; // inside {#each}/{#if}: keep going until it closes
      if (sawElement) break; // one complete top-level element (with its preceding {@body} logic)
      if (!CONTINUES.test(lines[k])) break; // stray logic lines with nothing after them
    }
    i = j;
    const body = seg.join('\n');
    const wb = body.match(/^\s*<WritingBlock([^>]*)>([\s\S]*)<\/WritingBlock>\s*$/);
    if (wb) { segs.push({ kind: 'writing', attrs: wb[1].trim(), text: wb[2].replace(/^\n|\n$/g, '') }); continue; }
    // Root element (after any {@body …} logic lines) decides: text-level tags and server-resolved
    // components (Capitalized, e.g. DisplayAutomation) stay inline as Markdown; the rest are UI elements.
    const root = (body.replace(/^\s*(\{@[^\n]*\n\s*)*/, '').match(/^\s*(?:\{#[^\n]*\n\s*)*<([A-Za-z][\w-]*)/) || [])[1];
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

// Rebuild the message as Markdown; onUi/onWriting return the replacement text for each segment.
function sourceToAgentMarkdown(text, { onUi, onWriting }) {
  let ui = 0, writing = 0;
  return splitSource(text).map((s) => {
    if (s.kind === 'md') return s.text.trim();
    if (s.kind === 'writing') return onWriting(s, ++writing);
    return onUi(s, ++ui);
  }).filter(Boolean).join('\n\n');
}

module.exports = { splitSource, sourceToAgentMarkdown, fence };
