// Spike: dump the shape of widget-related data in a conversation payload.
// Usage: node widgets.js <raw_two.json> <conversationId>
const fs = require('fs');
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const body = data[process.argv[3]].body;
const nodes = Object.values(body.mapping);
const cut = (o, n = 1500) => { const s = JSON.stringify(o); return s.length > n ? s.slice(0, n) + `...(+${s.length - n})` : s; };

let shown = 0;
const widgetKeys = {};
for (const n of nodes) {
  const m = n.message; if (!m) continue;
  for (const r of m.metadata?.content_references || []) {
    if (r.type !== 'client_defined_widget') continue;
    for (const k of Object.keys(r)) widgetKeys[k] = (widgetKeys[k] || 0) + 1;
    if (shown < 2) { console.log('\n### client_defined_widget in msg', m.id, '\n', cut(r, 4000)); shown++; }
  }
}
console.log('\nwidget ref keys:', widgetKeys);

// Text around a widget's matched_text marker in the assistant message
for (const n of nodes) {
  const m = n.message; if (!m) continue;
  const w = (m.metadata?.content_references || []).find(r => r.type === 'client_defined_widget');
  if (w) { const t = m.content.parts?.[0] || ''; const i = t.indexOf(w.matched_text); console.log('\n### text around marker:\n', JSON.stringify(t.slice(Math.max(0, i - 200), i + 300))); break; }
}

// chatgpt_sdk / app metadata
let sdk = 0;
for (const n of nodes) {
  const m = n.message; if (!m) continue;
  if (m.metadata?.chatgpt_sdk && sdk < 2) { console.log('\n### chatgpt_sdk on', m.author.role, m.recipient, m.content.content_type, '\n', cut(m.metadata.chatgpt_sdk, 2500)); sdk++; }
}
for (const n of nodes) {
  const m = n.message; if (!m) continue;
  if (m.author.name === 'api_tool.call_tool' && m.content.content_type === 'code') { console.log('\n### call_tool result\n', cut(m.content, 1500), '\nmeta invoked_resource:', cut(m.metadata.invoked_resource, 800), '\nconnector_tool_payload:', cut(m.metadata.connector_tool_payload, 800)); break; }
}
for (const n of nodes) {
  const m = n.message; if (!m) continue;
  if (m.metadata?.jit_plugin_data) { console.log('\n### jit_plugin_data\n', cut(m.metadata.jit_plugin_data, 1500)); break; }
}
for (const n of nodes) {
  const m = n.message; if (!m) continue;
  if (m.metadata?.aggregate_result) { console.log('\n### aggregate_result keys', Object.keys(m.metadata.aggregate_result)); break; }
}
