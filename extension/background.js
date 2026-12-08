// Toolbar button: open the exporter next to the current tab. On a ChatGPT chat it exports that chat;
// elsewhere the exporter still lets you open a saved conversation.json.
const CHAT_URL = /^https:\/\/chatgpt\.com\/(?:g\/[^/]+\/)?c\/([0-9a-f-]{36})/;

chrome.action.onClicked.addListener((tab) => {
  const m = CHAT_URL.exec(tab.url || '');
  const q = m ? `?tab=${tab.id}&id=${m[1]}` : '';
  chrome.tabs.create({ url: chrome.runtime.getURL(`exporter.html${q}`), index: tab.index + 1, openerTabId: tab.id });
});
