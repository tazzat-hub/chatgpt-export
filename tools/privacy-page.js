// The privacy policy page of the Pages site (https://tazzat-hub.github.io/chatgpt-export/privacy.html,
// the Chrome Web Store's privacy policy URL), rendered from docs/PRIVACY.md so the two can't drift.
//   node tools/privacy-page.js <out.html>      (tools/demo-site.js writes it into the site)
// One file: styles and the icon inline, no scripts; only the site's own fonts (fonts/, from
// store/fonts, copied by tools/demo-site.js) load, as on the landing page (the page's CSP says so too). The renderer covers what PRIVACY.md uses: headings, paragraphs,
// **bold**, `code`, links, tables and lists (nested by two spaces). Relative links point to the
// repository on GitHub. test/check-privacy.js checks the result.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const REPO = 'https://github.com/tazzat-hub/chatgpt-export/blob/main/';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\- ]/g, '').trim().replace(/ /g, '-');

function href(url) {
  if (/^(https?:|mailto:|#)/.test(url)) return url;
  const [file, hash = ''] = url.split('#');
  return REPO + path.posix.normalize(path.posix.join('docs', file)) + (hash ? `#${hash}` : '');
}

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const to = href(u.replace(/&amp;/g, '&'));
      return `<a href="${esc(to)}"${to.startsWith('#') ? '' : ' rel="noreferrer"'}>${t}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}

function render(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = []; let title = '';
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      const text = inline(h[2]); const n = h[1].length;
      if (n === 1) { title = h[2]; out.push(`<h1>${text}</h1>`); } else out.push(`<h${n} id="${slug(text)}">${text}</h${n}>`);
      i++; continue;
    }
    if (/^\|/.test(l) && /^\|[\s:|-]+\|$/.test((lines[i + 1] || '').trim())) {
      const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const head = row(l); const rows = []; i += 2;
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(row(lines[i++]));
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead>\n<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*- /.test(l)) {
      // items as [depth, text]; a line indented past the marker continues the item before it
      const items = [];
      for (; i < lines.length && lines[i].trim(); i++) {
        const m = lines[i].match(/^(\s*)- (.*)/);
        if (m) items.push([m[1].length >> 1, m[2]]);
        else items[items.length - 1][1] += ' ' + lines[i].trim();
      }
      const list = (from, depth) => {
        let html = '<ul>'; let k = from;
        while (k < items.length && items[k][0] >= depth) {
          html += `<li>${inline(items[k][1])}`; k++;
          if (k < items.length && items[k][0] > depth) { const [sub, next] = list(k, depth + 1); html += sub; k = next; }
          html += '</li>';
        }
        return [html + '</ul>', k];
      };
      out.push(list(0, 0)[0]);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\||\s*- )/.test(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return { title, body: out.join('\n') };
}

const CSS = `
@font-face { font-family: Inter; font-style: normal; font-weight: 100 900; font-display: swap; src: url(fonts/Inter-latin-wght.woff2) format('woff2'); }
@font-face { font-family: 'JetBrains Mono'; font-style: normal; font-weight: 100 800; font-display: swap; src: url(fonts/JetBrainsMono-latin-wght.woff2) format('woff2'); }
:root { color-scheme: light dark; --primary: #5e6ad2; --primary-c: #eef0fc; --on-primary-c: #3b449b; --bg: #fafafa; --card: #fff; --code: #f4f4f5;
  --fg: #18181b; --fg-2: #52525b; --line: #e4e4e7; --font: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
  --mono: "JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace; }
@media (prefers-color-scheme: dark) { :root { --primary-c: #262b52; --on-primary-c: #c7ccf5; --bg: #121215; --card: #18181c; --code: #1f1f25;
  --fg: #f4f4f5; --fg-2: #a1a1aa; --line: #2c2c34; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.6 var(--font); -webkit-font-smoothing: antialiased; }
header, main, footer { max-width: 760px; margin: 0 auto; padding: 0 24px; }
header { display: flex; align-items: center; gap: 10px; padding-top: 24px; padding-bottom: 24px; border-bottom: 1px solid var(--line); }
header img { width: 32px; height: 32px; }
header .name { font-weight: 600; letter-spacing: -.2px; }
header a { margin-left: auto; color: var(--fg-2); font-size: 13px; text-decoration: none; }
header a:hover { color: var(--primary); }
main { padding-top: 8px; padding-bottom: 32px; }
h1 { font-size: 32px; line-height: 1.2; letter-spacing: -.6px; margin: 32px 0 16px; }
h2 { font-size: 20px; letter-spacing: -.3px; margin: 40px 0 12px; }
h3 { font-size: 16px; margin: 28px 0 8px; }
p, ul { margin: 0 0 14px; }
ul { padding-left: 22px; }
ul ul { margin: 4px 0 0; }
li { margin: 4px 0; }
a { color: var(--primary); text-underline-offset: 2px; }
code { font: 13px var(--mono); background: var(--code); border: 1px solid var(--line); border-radius: 6px; padding: 1px 5px; overflow-wrap: anywhere; }
.table { overflow-x: auto; margin: 0 0 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: left; vertical-align: top; padding: 10px 14px; border-top: 1px solid var(--line); }
thead th { border-top: 0; background: var(--primary-c); color: var(--on-primary-c); font-weight: 600; }
footer { padding-top: 20px; padding-bottom: 40px; border-top: 1px solid var(--line); color: var(--fg-2); font-size: 13px; }
`;

function privacyPage(md) {
  const { title, body } = render(md);
  const icon = `data:image/png;base64,${fs.readFileSync(path.join(root, 'extension', 'icons', '32.png')).toString('base64')}`;
  const big = `data:image/png;base64,${fs.readFileSync(path.join(root, 'extension', 'icons', '48.png')).toString('base64')}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'">
<title>${esc(title)} · Chat Archive</title>
<link rel="icon" type="image/png" href="${icon}">
<style>${CSS}</style>
</head>
<body>
<header><img src="${big}" alt=""><span class="name">Chat Archive</span><a href="./">Chat Archive home</a></header>
<main>
${body}
</main>
<footer>Chat Archive is an open-source Chrome extension (Apache License 2.0), not affiliated with OpenAI. This page is <a href="${REPO}docs/PRIVACY.md" rel="noreferrer">docs/PRIVACY.md</a> in the <a href="https://github.com/tazzat-hub/chatgpt-export" rel="noreferrer">repository</a>.</footer>
</body>
</html>
`;
}

module.exports = { privacyPage };

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('usage: node tools/privacy-page.js <out.html>'); process.exit(2); }
  fs.writeFileSync(out, privacyPage(fs.readFileSync(path.join(root, 'docs', 'PRIVACY.md'), 'utf8')));
  console.log('privacy page written to', out);
}
