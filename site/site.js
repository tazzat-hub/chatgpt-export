// The landing page's controls: the theme button (system → light → dark, remembered), the side panel
// demo's scenario picker (demo/panel.html?scenario=…) and the chat.html / chat.md tabs.
// Loaded in <head> without defer so the theme applies before the first paint.
(() => {
  const KEY = 'chat-archive-theme';
  const THEMES = ['auto', 'light', 'dark'];
  const LABEL = { auto: 'system', light: 'light', dark: 'dark' };
  let theme = 'auto';
  try { theme = THEMES.includes(localStorage.getItem(KEY)) ? localStorage.getItem(KEY) : 'auto'; } catch { /* storage blocked */ }
  const applyTheme = () => {
    if (theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  };
  applyTheme();

  document.addEventListener('DOMContentLoaded', () => {
    const panel = document.getElementById('panel');
    const select = document.getElementById('scenario');
    const hint = document.getElementById('scenario-hint');
    const button = document.getElementById('theme');
    const tellPanel = () => panel.contentWindow?.postMessage({ chatArchiveDemo: 'theme', theme }, '*');

    const showTheme = () => {
      const label = `Theme: ${LABEL[theme]}`;
      button.setAttribute('aria-label', label); button.title = label;
    };
    showTheme();
    button.addEventListener('click', () => {
      theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
      try { localStorage.setItem(KEY, theme); } catch { /* storage blocked */ }
      applyTheme(); showTheme(); tellPanel();
    });

    const load = (key) => {
      if (![...select.options].some((o) => o.value === key)) key = select.options[0].value;
      select.value = key;
      hint.textContent = select.selectedOptions[0].dataset.hint;
      panel.src = `demo/panel.html?scenario=${encodeURIComponent(key)}${theme === 'auto' ? '' : `&theme=${theme}`}`;
    };
    panel.addEventListener('load', tellPanel);
    select.addEventListener('change', () => load(select.value));
    for (const a of document.querySelectorAll('[data-scenario]')) a.addEventListener('click', () => load(a.dataset.scenario));
    load(new URLSearchParams(location.search).get('scenario'));

    const tabs = [...document.querySelectorAll('[role="tab"]')];
    const pick = (tab) => {
      for (const t of tabs) {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      }
    };
    for (const t of tabs) {
      t.addEventListener('click', () => pick(t));
      t.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const next = tabs[(tabs.indexOf(t) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        pick(next); next.focus();
      });
    }
  });
})();
