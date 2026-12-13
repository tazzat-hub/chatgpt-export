// The interactive side panel on the Pages site: the real panel (dist/extension, so run
// tools/build-extension.js first) outside the extension, with the fake ChatGPT tab of the tests
// (tools/fake-chatgpt-tab.js) serving the demo chat. "Prepare export" runs the real export core in
// a sandboxed frame, so the result can be saved as a .zip, all in the browser.
//   writePanelDemo(<siteDir>, { cid, body, contents })   (tools/demo-site.js calls it)
// writes <siteDir>/demo/: panel.html, sandbox.html, sandbox.js, assets.js.
// - panel.html: panel.html with panel.css and panel.js inlined, a scenario (?scenario=<key>) that
//   picks the fake tab's plan and clicks through to a screen, and a theme (?theme=light|dark, or
//   a {chatArchiveDemo: 'theme'} message from the parent page). Saving to a folder and opening
//   ChatGPT are disabled; nothing can be fetched (CSP).
// - sandbox.html: loads assets.js (6.7 MB, mostly Mermaid) and sandbox.js only when the first
//   export starts, so the page itself stays light.
// Every replacement must find its target, so a change to panel.html fails the build here instead
// of quietly breaking the demo (test/check-site.js then checks the result in a browser).
const fs = require('fs');
const path = require('path');
const { fakeChatgptTab } = require('./fake-chatgpt-tab');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist', 'extension');

// key, label, hint (shown on the site), expect (the selector test/check-site.js waits for), the
// fake tab's plan, and the steps that lead to the screen:
// [action, selector]: wait = until it exists, click, open = open a <details>
const SCENARIOS = [
  { key: 'pick', label: 'Pick a chat', expect: '#s-pick:not([hidden]) #recent .px-row', hint: 'The chat in this tab, other open tabs and recent chats. Click one to start.', plan: {}, steps: [['wait', '#recent .px-row']] },
  { key: 'overview', label: 'What the export will hold', expect: '#s-overview:not([hidden])', hint: 'Counts from the chat itself. Nothing is downloaded before you click Prepare export.', plan: {}, steps: [['click', '#this-tab .px-card'], ['wait', '#prepare:not([disabled])'], ['click', '#s-overview .px-collapse summary']] },
  { key: 'preparing', label: 'Preparing the export', expect: '#s-progress:not([hidden])', hint: 'Files download one by one (slowed down here to 15 seconds), then chat.html and chat.md are built.', plan: { slow: 15000 }, steps: [['click', '#this-tab .px-card'], ['click', '#prepare:not([disabled])']] },
  { key: 'ready', label: 'Ready to save', expect: '#s-result:not([hidden])', hint: 'The real export, built in your browser. Save as .zip downloads it.', plan: {}, steps: [['click', '#this-tab .px-card'], ['click', '#prepare:not([disabled])']] },
  { key: 'retry', label: 'Rate limited, retrying', expect: '#waitnote:not([hidden])', hint: 'ChatGPT asked to slow down; the panel waits and retries on its own.', plan: { rateLimitFirst: true, slow: 400 }, steps: [['click', '#this-tab .px-card'], ['click', '#prepare:not([disabled])'], ['wait', '#waitnote:not([hidden])'], ['open', '#logbox']] },
  { key: 'missing', label: 'A file is gone', expect: '#problems[open]', hint: 'A file ChatGPT no longer has is listed; the rest of the export works. Try Retry failed downloads.', plan: { goneUntilRetry: true }, steps: [['click', '#this-tab .px-card'], ['click', '#prepare:not([disabled])'], ['wait', '#s-result:not([hidden])'], ['open', '#problems']] },
  { key: 'signed-out', label: 'Signed out of ChatGPT', expect: '#s-error:not([hidden])', hint: 'The panel says what happened and what to do.', plan: { conv: { ok: false, code: 'logged-out', error: 'not logged in' } }, steps: [['click', '#this-tab .px-card'], ['wait', '#s-error:not([hidden])'], ['open', '#logbox']] },
  { key: 'no-tab', label: 'No ChatGPT tab open', expect: '#s-empty:not([hidden])', hint: 'With no chat open, the panel offers ChatGPT or a file.', plan: { noChatgptTab: true }, steps: [['wait', '#s-empty:not([hidden])']] },
  { key: 'file', label: 'Export from a file', expect: '#s-file:not([hidden])', hint: 'A saved conversation.json or a data export. Try conversation.json from this site; it stays in your browser.', plan: {}, steps: [['wait', '#this-tab .px-card'], ['click', '[data-for~="s-pick"] .to-file']] },
  { key: 'privacy', label: 'Privacy', expect: '#privacy:not([hidden])', hint: 'What the extension may contact, from its menu.', plan: {}, steps: [['wait', '#this-tab .px-card'], ['click', '#menu summary'], ['click', '#open-privacy']] },
];

const PANEL_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; frame-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";
// the manifest's sandbox policy, plus the inline loader
const SANDBOX_CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; form-action 'none'; base-uri 'none'";

function replaceRequired(s, find, by) {
  if (!s.includes(find)) throw new Error(`panel demo: "${find}" is no longer in the panel; update tools/panel-demo.js`);
  return s.replace(find, () => by);
}
const inlineScript = (code) => `<script>\n${code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}\n</script>`;
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

// The panel follows the system theme (@media prefers-color-scheme). For the site's theme switch,
// each dark block applies when no theme is set, and its copy under :root[data-theme="dark"].
function themable(css) {
  const open = '@media (prefers-color-scheme: dark) {';
  const scope = (inner, prefix) => inner.replace(/([^{}]+)\{([^{}]*)\}/g, (_, sel, decls) => `${sel.split(',').map((s) => {
    s = s.trim();
    return s.startsWith(':root') ? prefix + s.slice(5) : `${prefix} ${s}`;
  }).join(', ')} {${decls}}`);
  let out = ''; let i = 0; let n = 0;
  for (let j; (j = css.indexOf(open, i)) >= 0; n++) {
    let k = j + open.length - 1; let depth = 0;
    for (; k < css.length; k++) { if (css[k] === '{') depth++; else if (css[k] === '}' && !--depth) break; }
    const inner = css.slice(j + open.length, k);
    out += css.slice(i, j) + `${open}\n${scope(inner, ':root:not([data-theme])')}\n}\n${scope(inner, ':root[data-theme="dark"]')}`;
    i = k + 1;
  }
  if (!n) throw new Error('panel demo: panel.css has no dark-mode block; update tools/panel-demo.js');
  return `${out}${css.slice(i)}\n:root[data-theme="light"] { color-scheme: light; }\n:root[data-theme="dark"] { color-scheme: dark; }\n`;
}

// The site's fonts (store/fonts), inline: the demo's sandboxed frame has no origin, so fetching
// them from the site would need CORS.
const font = (f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'store', 'fonts', f)).toString('base64')}) format('woff2')`;
const FONTS = () => `@font-face { font-family: Inter; font-style: normal; font-weight: 100 900; src: ${font('Inter-latin-wght.woff2')}; }
@font-face { font-family: 'JetBrains Mono'; font-style: normal; font-weight: 100 800; src: ${font('JetBrainsMono-latin-wght.woff2')}; }
`;

// Runs in the demo page, before panel.js: theme, scenario, fake tab.
function demoSetup([scenarios, cid, body, base, fakeTab]) {
  const q = new URLSearchParams(location.search);
  const theme = (t) => { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
  theme(q.get('theme'));
  addEventListener('message', (e) => { if (e.source === parent && e.data?.chatArchiveDemo === 'theme') theme(e.data.theme); });
  const scenario = scenarios.find((s) => s.key === q.get('scenario')) || scenarios[0];
  window.__demoScenario = scenario;
  // "Retry failed downloads" finds the file again
  document.addEventListener('click', (e) => { if (e.target.closest?.('#refetch')) window.__mockFixed = true; }, true);
  fakeTab([cid, body, { ...scenario.plan, ...base }]);
}

// Runs after panel.js: disables what needs the real browser, then walks the scenario's steps.
function demoDirect() {
  const off = ['#folder', '#folder-change', '#open-chatgpt'];
  const disable = () => {
    for (const el of document.querySelectorAll(off.join(','))) {
      if (!el.disabled) { el.disabled = true; el.title = 'Available in the installed extension'; }
    }
  };
  disable();
  new MutationObserver(disable).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
  const until = (sel) => new Promise((res, rej) => {
    const t0 = Date.now();
    const tick = () => { const el = document.querySelector(sel); if (el) res(el); else if (Date.now() - t0 > 60_000) rej(new Error(`demo: ${sel} did not appear`)); else setTimeout(tick, 50); };
    tick();
  });
  (async () => {
    for (const [action, sel] of window.__demoScenario.steps) {
      const el = await until(sel);
      if (action === 'click') el.click();
      else if (action === 'open') el.open = true;
    }
    document.activeElement?.blur();
    document.documentElement.dataset.demoReady = '';
  })().catch((e) => console.error(e.message));
}

// sandbox.html: the export core loads on the first export request
function sandboxLoader() {
  let ready = false; let loading = null;
  const load = (src) => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error(`could not load ${src}`));
    document.body.append(s);
  });
  addEventListener('message', (e) => {
    if (ready || e.data?.type !== 'export') return;
    e.stopImmediatePropagation();
    const { data, source } = e;
    loading ||= load('assets.js').then(() => load('sandbox.js')).then(() => { ready = true; });
    loading.then(() => dispatchEvent(new MessageEvent('message', { data, source })), (err) => source.postMessage({ ok: false, seq: data.seq, error: String(err) }, '*'));
  });
}

function writePanelDemo(site, { cid, body, contents }) {
  const read = (f) => fs.readFileSync(path.join(dist, f), 'utf8');
  if (!fs.existsSync(path.join(dist, 'panel.js'))) throw new Error('panel demo: build the extension first (node tools/build-extension.js)');
  const version = JSON.parse(read('manifest.json')).version;
  const out = path.join(site, 'demo');
  fs.mkdirSync(out, { recursive: true });

  let html = read('panel.html');
  html = replaceRequired(html, '<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${PANEL_CSP}">\n<meta name="robots" content="noindex">`);
  html = replaceRequired(html, '<title>Chat Archive</title>', '<title>Chat Archive side panel (demo)</title>');
  html = replaceRequired(html, '<link rel="stylesheet" href="panel.css">', `<style>\n${FONTS()}${themable(read('panel.css'))}</style>`);
  html = replaceRequired(html, '<iframe id="sandbox" src="sandbox.html" hidden></iframe>', '<iframe id="sandbox" src="sandbox.html" sandbox="allow-scripts" hidden></iframe>');
  const scenarios = SCENARIOS.map(({ key, plan, steps }) => ({ key, plan, steps }));
  html = replaceRequired(html, '<script src="panel.js"></script>', [
    inlineScript(`(${demoSetup})([${json(scenarios)}, ${json(cid)}, ${json(body)}, ${json({ standalone: true, version, contents })}, ${fakeChatgptTab}]);`),
    inlineScript(read('panel.js')),
    inlineScript(`(${demoDirect})();`),
  ].join('\n'));
  html = html.replace('<!doctype html>', '<!doctype html>\n<!-- Generated by tools/panel-demo.js from the extension\'s panel.html: edit those, not this file. -->');
  fs.writeFileSync(path.join(out, 'panel.html'), html);

  fs.writeFileSync(path.join(out, 'sandbox.html'), `<!doctype html>
<!-- Generated by tools/panel-demo.js: the extension's sandbox page, loading the export core on first use. -->
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">
</head><body>
${inlineScript(`(${sandboxLoader})();`)}
</body></html>
`);
  fs.copyFileSync(path.join(dist, 'sandbox.js'), path.join(out, 'sandbox.js'));
  fs.copyFileSync(path.join(dist, 'assets.js'), path.join(out, 'assets.js'));
  return { version };
}

module.exports = { writePanelDemo, SCENARIOS, themable };
