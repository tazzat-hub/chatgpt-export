// Toolbar button: open the side panel (panel.html). The panel finds ChatGPT tabs and chats itself;
// nothing is read or downloaded until the user picks a chat.
const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((e) => console.error(e));
chrome.runtime.onInstalled.addListener(openOnClick);
chrome.runtime.onStartup.addListener(openOnClick);
openOnClick();
