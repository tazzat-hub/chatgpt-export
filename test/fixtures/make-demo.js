// Builds test/fixtures/demo.json: an invented ChatGPT conversation in the /backend-api/conversation
// format (no real chat data). Used by CI and for the README screenshots. It covers: a long paste
// attachment, thinking, a Python tool call, an interactive generative-UI card (state, buttons,
// slider, SVG), a chart widget, Markdown with code and math, and a regenerated answer (2 versions).
//   node test/fixtures/make-demo.js
const fs = require('fs');
const path = require('path');

const ID = '00000000-demo-4000-8000-000000000001';
const T0 = 1765000000; // fixed timestamps keep the output stable
const nodes = {};
let n = 0;
const add = (parent, message) => {
  const id = message ? message.id : 'client-created-root';
  nodes[id] = { id, message, parent, children: [] };
  if (parent) nodes[parent].children.push(id);
  return id;
};
const msg = (role, content, extra = {}) => ({ id: `msg-${String(++n).padStart(3, '0')}`, author: { role, name: extra.name ?? null, metadata: {} }, create_time: T0 + n * 30, content, status: 'finished_successfully', end_turn: null, weight: 1, metadata: extra.metadata || {}, recipient: extra.recipient || 'all' });
const text = (s) => ({ content_type: 'text', parts: [s] });

// --- turn 1: user with a long paste ---
const root = add(null, null);
const u1 = add(root, msg('user', text('Help me plan a 3-day Lisbon trip on a budget. My notes are attached.'), {
  metadata: { attachments: [{ id: 'file-demo-notes', name: 'Pasted text.txt', mime_type: 'text/plain', size: 1180, is_big_paste: true }] },
}));
const th = add(u1, msg('assistant', { content_type: 'thoughts', thoughts: [{ summary: 'Estimating daily costs', content: 'Hostel or budget hotel around €45 a night; food and transport €40–70 a day.', finished: true }] }));
const py = add(th, msg('assistant', { content_type: 'code', language: 'python', text: 'nights, hotel, daily = 3, 45, 60\nprint(f"Total: €{nights * (hotel + daily)}")' }, { recipient: 'python' }));
const out = add(py, msg('tool', { content_type: 'execution_output', text: 'Total: €315' }, { name: 'python' }));

// Interactive answer: the source GPT writes, and the compiled code ChatGPT runs (metadata.model_dil_v2).
const chart = { chartType: 'bar', xKey: 'item', series: [{ dataKey: 'eur', label: 'Euros per day' }], data: [{ item: 'Hotel', eur: 45 }, { item: 'Food', eur: 32 }, { item: 'Transport', eur: 12 }, { item: 'Museums', eur: 16 }] };
const source = `Here is an interactive budget. Change the nights and the daily spend.

{@body const [nights,setNights]=DIL.useState(3)}
{@body const [daily,setDaily]=DIL.useState(60)}
<card gap={2}>
  <title size="md">Lisbon trip budget</title>
  <row gap={2} align="center">
    <button variant="outline" onClick={()=>setNights(v=>Math.max(1,v-1))}><icon name="minus"/></button>
    <text>{nights} nights</text>
    <button variant="outline" onClick={()=>setNights(v=>v+1)}><icon name="plus"/></button>
  </row>
  <caption>Daily spend: €{daily}</caption>
  <slider min={20} max={150} value={daily} onChange={setDaily}/>
  <svg viewBox="0 0 300 12" width="100%" height="12px" preserveAspectRatio="none">
    <rect width="300" height="12" rx="6" fill="#888888" opacity=".15"/>
    <rect width={Math.min(300,nights*(daily+45)/4)} height="12" rx="6" fill="#10a37f"/>
  </svg>
  <title size="2xl" tabularNums={true}>€{nights*(daily+45)}</title>
  <caption>Includes a €45/night budget hotel</caption>
</card>

### Where the money goes

<Chart content={${JSON.stringify(chart)}}/>

Prices are spring averages; Lisbon museums are free on Sunday mornings for residents only.`;
const C = ['Here is an interactive budget. Change the nights and the daily spend.', 'Lisbon trip budget', ' nights', 'Daily spend: €', '0 0 300 12', '100%', '12px', 'none', '300', '12', '6', '#888888', '.15', '#10a37f', '€', 'Includes a €45/night budget hotel', 'Where the money goes', 'chart-1', null, 'Prices are spring averages; Lisbon museums are free on Sunday mornings for residents only.'];
const constants = Object.fromEntries(C.map((v, i) => [String(i), v]));
const k = (i) => `__dilConstants["${i}"]`;
const code = `function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}

DIL.render(__dil.jsx(()=>{const __dilConstants=DIL.useConstants();const [nights,setNights]=DIL.useState(3,{key:"nights"})
const [daily,setDaily]=DIL.useState(60,{key:"daily"})
return __dil.jsx(__dil.Fragment,null,__dil.jsx("text",null,${k(0)}),__dil.jsx("card",{"gap":2},__dil.jsx("title",{"size":"md"},${k(1)}),__dil.jsx("row",{"gap":2,"align":"center"},__dilSafe(()=>(__dil.jsx("button",{"variant":"outline","onClick":()=>setNights(v=>Math.max(1,v-1))},__dil.jsx("icon",{"name":"minus"}))),null),__dil.jsx("text",null,__dilSafe(()=>(nights),null),${k(2)}),__dilSafe(()=>(__dil.jsx("button",{"variant":"outline","onClick":()=>setNights(v=>v+1)},__dil.jsx("icon",{"name":"plus"}))),null)),__dil.jsx("caption",null,${k(3)},__dilSafe(()=>(daily),null)),__dilSafe(()=>(__dil.jsx("slider",{"min":20,"max":150,"value":daily,"onChange":setDaily})),null),__dil.jsx("svg",{"viewBox":${k(4)},"width":${k(5)},"height":${k(6)},"preserveAspectRatio":${k(7)}},__dil.jsx("rect",{"width":${k(8)},"height":${k(9)},"rx":${k(10)},"fill":${k(11)},"opacity":${k(12)}}),__dilSafe(()=>(__dil.jsx("rect",{"width":Math.min(300,nights*(daily+45)/4),"height":${k(9)},"rx":${k(10)},"fill":${k(13)}})),null)),__dil.jsx("title",{"size":"2xl","tabularNums":true},${k(14)},__dilSafe(()=>(nights*(daily+45)),null)),__dil.jsx("caption",null,${k(15)})),__dil.jsx("title",{"size":"md"},${k(16)}),(${k(18)}==null?__dil.jsx("__chatgptClientDefinedWidget",{"key":"cdw:0","invocationId":${k(17)}}):null),__dil.jsx("text",null,${k(19)}))
},null))`;
const a1 = add(out, msg('assistant', text(source), {
  metadata: {
    content_references: [{ type: 'client_defined_widget', category: 'visualization', data: { content: chart, language: 'recharts-json', widget_type: 'charts_widget_v2' } }],
    model_dil_v2: { code, constants, fallbackMarkdown: 'Here is an interactive budget (open in ChatGPT to use it).', clientDefinedWidgets: { 'chart-1': { status: 'resolved', refIndex: 0, isStreaming: false } }, appData: { opGenui: { componentResults: {}, interactionSurface: 'mainline', modelDataBindings: {} } } },
  },
}));

// --- turn 2: two versions of the answer (regenerated) ---
const u2 = add(a1, msg('user', text('How do we split it between 3 friends if one stays only 2 nights? Give me the formula and a Python snippet.')));
add(u2, msg('assistant', text('Split per night: each person pays the nights they stay times the nightly cost divided by the people present that night.')));
add(u2, msg('assistant', text(`Split the cost **per night** among the people present that night.

For night $i$ with cost $c_i$ and $p_i$ people present, person $j$ pays

$$
\\text{share}_j = \\sum_{i \\in \\text{nights}(j)} \\frac{c_i}{p_i}
$$

\`\`\`python
nights = [105, 105, 105]            # cost per night (hotel + shared spend)
present = [{"Ana", "Ben", "Caro"}, {"Ana", "Ben", "Caro"}, {"Ana", "Ben"}]

share = {}
for cost, people in zip(nights, present):
    for p in people:
        share[p] = share.get(p, 0) + cost / len(people)

print({p: round(v, 2) for p, v in share.items()})
# {'Ana': 122.5, 'Ben': 122.5, 'Caro': 70.0}
\`\`\`

| Person | Nights | Pays |
|---|---|---|
| Ana | 3 | €122.50 |
| Ben | 3 | €122.50 |
| Caro | 2 | €70.00 |`)));
const a2 = nodes[u2].children.at(-1);

// --- turn 3: a Mermaid diagram ---
const u3 = add(a2, msg('user', text('Draw the three days as a diagram.')));
const last = add(u3, msg('assistant', text(`\`\`\`mermaid
flowchart LR
  A[Day 1: Alfama and the castle] -- tram 28 --> B[Day 2: Belém and the river]
  B -. train from Rossio .-> C[Day 3: Sintra day trip]
\`\`\`

Day 3 needs an early train from Rossio (about 40 minutes).`)));

const body = { title: 'Lisbon trip on a budget (demo)', create_time: T0, update_time: T0 + 600, mapping: nodes, current_node: last, conversation_id: ID, is_archived: false };
fs.writeFileSync(path.join(__dirname, 'demo.json'), JSON.stringify({ [ID]: { status: 200, body } }, null, 1));
console.log('wrote test/fixtures/demo.json');

// --- edge.json: broken model output the exporter and chat.html must survive ---
{
  for (const k of Object.keys(nodes)) delete nodes[k];
  n = 0;
  const EID = '00000000-edge-4000-8000-000000000002';
  const dilMsg = (src, code) => msg('assistant', text(src), { metadata: { model_dil_v2: { code: `function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}\n${code}`, constants: {}, fallbackMarkdown: 'Fallback text for this answer.', appData: { opGenui: { componentResults: {} } } } } });
  let p = add(null, null);
  const ask = (q) => { p = add(p, msg('user', text(q))); };
  ask('Endless loop while rendering');
  p = add(p, dilMsg('<card><text>loops</text></card>', 'DIL.render(__dil.jsx(()=>{let i=0;while(true){i++}return __dil.jsx("card",null,__dil.jsx("text",null,"never"))},null))'));
  ask('Endless loop on click');
  p = add(p, dilMsg('{@body const [n,setN]=DIL.useState(0)}\n<card><button onClick={()=>{for(;;){}}}>Freeze</button><text>{n}</text></card>',
    'DIL.render(__dil.jsx(()=>{const [n,setN]=DIL.useState(0,{key:"n"});return __dil.jsx("card",null,__dil.jsx("button",{"onClick":()=>{for(;;){}}},"Freeze"),__dil.jsx("text",null,n))},null))'));
  ask('Re-renders itself forever');
  p = add(p, dilMsg('{@body const [n,setN]=DIL.useState(0)}\n<card><text>{n}</text></card>',
    'DIL.render(__dil.jsx(()=>{const [n,setN]=DIL.useState(0,{key:"n"});setN(n+1);return __dil.jsx("card",null,__dil.jsx("text",null,n))},null))'));
  ask('Code that throws');
  p = add(p, dilMsg('<card><text>{missing.value}</text></card>', 'DIL.render(__dil.jsx(()=>__dil.jsx("card",null,__dil.jsx("text",null,missing.value)),null))'));
  ask('Prices and math');
  p = add(p, msg('assistant', text('Tickets cost $5 and $10. Inline \\(a^2+b^2=c^2\\) and $x_i$.\n\n\\[\n\\int_0^1 x\\,dx = \\tfrac12\n\\]')));
  ask('Download the generated report');
  p = add(p, msg('assistant', text('[Download report.json](sandbox:/workspace/scratch/demo-report/report.json)')));
  ask('Invalid diagram');
  p = add(p, msg('assistant', text('```mermaid\nflowchart LR\n  A --> \n  ((( not valid\n```')));
  // Images for the chat.html image viewer: an uploaded photo, two generated images (the test leaves
  // the second one missing), a tool screenshot in the work log and a Markdown image.
  p = add(p, msg('user', text('Images: here is a photo of the street.'), { metadata: { attachments: [{ id: 'file-edge-photo', name: 'street.png', mime_type: 'image/png', size: 70 }] } }));
  p = add(p, msg('assistant', text('{"prompt":"a yellow tram at sunset"}'), { recipient: 't2uay3k.sj1i4kz' }));
  const genImage = (id, title) => msg('tool', { content_type: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer', asset_pointer: `sediment://file_${id}`, width: 64, height: 48, size_bytes: 70 }] }, { name: 't2uay3k.sj1i4kz', metadata: { image_gen_title: title } });
  p = add(p, genImage('edgegen1', 'Yellow tram at sunset'));
  p = add(p, genImage('edgegen2', 'Map sketch of the route'));
  p = add(p, msg('assistant', text('open the tram timetable page'), { recipient: 'browser' }));
  p = add(p, msg('tool', { content_type: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer', asset_pointer: 'file-service://file-edge-shot', width: 64, height: 48, size_bytes: 70 }] }, { name: 'browser' }));
  p = add(p, msg('assistant', text('Here is the route as a drawing:\n\n![Hand-drawn route](md-route.png)\n\nThe zebra crossing is near the tram stop.')));
  ask('Download the updated report');
  p = add(p, msg('assistant', text('[Download updated report](sandbox:/workspace/scratch/demo-report/report.json)')));
  const ebody = { title: 'Edge cases (test)', create_time: T0, update_time: T0, mapping: nodes, current_node: p, conversation_id: EID };
  fs.writeFileSync(path.join(__dirname, 'edge.json'), JSON.stringify({ [EID]: { status: 200, body: ebody } }, null, 1));
  console.log('wrote test/fixtures/edge.json');
}
