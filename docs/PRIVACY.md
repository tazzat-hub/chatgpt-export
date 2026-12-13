# Privacy

**Everything runs on your computer. The extension sends your chats to no server: it has no
backend, no account, no analytics and no tracking.**

Chat Archive is an independent project, **not affiliated with OpenAI**. ChatGPT is named only to
say which site the extension works with.

## What the extension reads, and from where

| What | From | How |
| --- | --- | --- |
| Your chat list and the chat you export | chatgpt.com | In your open ChatGPT tab, with your existing login, the same requests the ChatGPT page makes. |
| Uploads, generated images and files | ChatGPT's file hosts (chatgpt.com, `images.openai.com`, `*.oaiusercontent.com`) | Download links ChatGPT gives for that chat. |
| Images shown in web-search answers | `images.openai.com`, where ChatGPT serves them | A plain image download without cookies. |

That is the whole list: Chrome lets the extension reach only chatgpt.com and OpenAI's file
servers (see [Permissions](#permissions)). An image that lives on another website can't be
downloaded; the export lists it as not downloaded.

Nothing is uploaded: these requests only download. The extension sends no chat text, file or
usage data anywhere, and nothing reaches the extension's authors.

### The generated-file header

To download files GPT generated (`sandbox:` links), the extension's requests to chatgpt.com carry
the header `x-openai-web-frontend: codex_webview`. It is the same value ChatGPT's own page sends
for these downloads; without it ChatGPT answers "File not available". It is a fixed value that
holds nothing about you or the chat. If ChatGPT still says the file is gone, the extension asks
once more without the header. No other request sends it.

## What it writes

- The export, only where you choose: a `.zip` in your downloads, or the folder you pick.
- In the browser, only:
  - the folder you picked (a folder handle in the extension's own IndexedDB, so it is
    remembered; **Reset** in the panel removes it);
  - in `chat.html`, your theme and panel settings (the page's own `localStorage`).

There are no cookies, no sync storage and no copies of your chats in the extension.

## The exported chat.html

`chat.html` works offline: its viewer, styles and libraries are inside the file, and the files
of the chat sit next to it. It contacts nothing by itself. It reaches the network only when:

- you click a link in the chat (it opens in a new tab);
- an HTML app GPT wrote in that chat loads something from the web itself. Such apps run in a
  sandboxed frame with no access to the page, your files or the extension.

## Permissions

| Permission | Why |
| --- | --- |
| `sidePanel` | Shows the extension in Chrome's side panel. |
| `scripting` | Adds the reader to ChatGPT tabs that were open before the extension was installed. |
| chatgpt.com, `images.openai.com`, `*.oaiusercontent.com` | Reads the chat and downloads its files, as listed above. |

Code that GPT wrote runs only in an isolated extension page (no cookies, no extension access, no
network) and, in `chat.html`, in sandboxed frames. For the Chrome Web Store this counts as remote
code: inside the sandbox page `sandbox.html` the extension evaluates the interactive UI code
ChatGPT generated in your own chat, only to render it into the export; no code is downloaded from
a server of ours, and all of the extension's own logic is in its package.

## Changes

Any change to what this page says is listed in the [changelog](../CHANGELOG.md).
