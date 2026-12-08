// Endless-loop guard for model-generated code. JavaScript cannot interrupt a running loop from
// outside, so every loop body gets a call to __dilTick(), which throws once one piece of synchronous
// work has run longer than the limit. Applied at export time, so it protects the export (sandbox
// page, Node vm) and the exported chat.html alike (runtime.js defines its own __dilTick).
const acorn = require('acorn');

const LOOP = /^(?:For|ForIn|ForOf|While|DoWhile)Statement$/;

// code → code with __dilTick() at the start of every loop body; unchanged if it does not parse
// (it would fail to run anyway) or has no loops.
function guardLoops(code) {
  let ast;
  try { ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }); } catch { return code; }
  const edits = [];
  const visit = (n) => {
    if (LOOP.test(n.type)) {
      const b = n.body;
      if (b.type === 'BlockStatement') edits.push([b.start + 1, '__dilTick();']);
      else { edits.push([b.start, '{__dilTick();']); edits.push([b.end, '}']); }
    }
    for (const k in n) {
      if (k === 'type' || k === 'start' || k === 'end') continue;
      const v = n[k];
      if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') visit(x); } else if (v && typeof v.type === 'string') visit(v);
    }
  };
  visit(ast);
  if (!edits.length) return code;
  edits.sort((a, b) => b[0] - a[0]);
  let out = code;
  for (const [p, t] of edits) out = out.slice(0, p) + t + out.slice(p);
  return out;
}

// __dilTick for one environment: the clock starts at the first check inside a synchronous run and
// resets in the next microtask, i.e. after that run ends (a loop never yields, so it keeps counting).
function makeTick(limitMs) {
  let start = 0; let n = 0;
  return function __dilTick() {
    if ((++n & 1023) !== 0) return;
    const now = Date.now();
    if (!start) { start = now; queueMicrotask(() => { start = 0; }); return; }
    if (now - start > limitMs) { start = 0; throw new Error(`stopped a loop that ran for more than ${limitMs / 1000} s (it probably never ends)`); }
  };
}

module.exports = { guardLoops, makeTick };
