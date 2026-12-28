# Privacy

**Everything runs on your computer. The extension sends your chats to no server: it has no
backend, no account, no analytics and no tracking.**

Chat Archive is an independent project, **not affiliated with OpenAI**. ChatGPT is named only to
say which site the extension works with.

## What the extension reads, and from where

| What | From | How |
| --- | --- | --- |
| Your chat list and the chat you export | chatgpt.com | In your open ChatGPT tab, with your existing login, the same requests the ChatGPT page makes. For them it reads the session token that ChatGPT gives that page, sends it only to chatgpt.com and never stores it. |
| Uploads, generated images and files | ChatGPT's file hosts (chatgpt.com, `images.openai.com`, `*.oaiusercontent.com`) | Download links ChatGPT gives for that chat. |
| Images shown in web-search answers | `images.openai.com`, where ChatGPT serves them | A plain image download without cookies. |

That is the whole list: the extension's own policy makes Chrome refuse every other server (see
[Permissions](#permissions)). An image that lives on another website isn't asked for; the export
lists it as not downloaded.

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
of the chat sit next to it. The viewer contacts nothing by itself. The network is used when:

- you click a link in the chat (it opens in a new tab);
- the chat shows a picture that lives on the web and wasn't downloaded into the export: your
  browser loads it from there when you open the file, and that server sees the request;
- code GPT wrote in that chat contacts the web itself.

The other files can do the same: `chat.md` names such a picture by its web address, and a Markdown
preview may load it; the files in `ui/` (`.html` and `.svg`) hold GPT's code and pictures as they
are.

That code runs in two ways. HTML apps run in a sandboxed frame with no access to the page, your
files or the extension. Interactive elements, such as cards, sliders and forms, run in the page
itself: they could read the whole chat in the file and send it somewhere. An app is also saved as
a file of its own, `ui/NNN-app-N.html`; opened directly, it runs without the frame.

**So open only exports of chats you trust.** A chat that somebody sent you can hold code that they
wrote.

## Permissions

| Permission | Why |
| --- | --- |
| `sidePanel` | Shows the extension in Chrome's side panel. |
| `scripting` | Adds the reader to ChatGPT tabs that were open before the extension was installed. |
| chatgpt.com, `images.openai.com`, `*.oaiusercontent.com` | Reads the chat and downloads its files, as listed above. |

In the extension, code that GPT wrote runs only in an isolated page: no cookies, no extension
access, and a policy that blocks fetches, pictures, frames, forms and opening another website. How
it runs in the exported file is described [above](#the-exported-chathtml). For the Chrome Web Store this counts as remote
code: inside the sandbox page `sandbox.html` the extension evaluates the interactive UI code
ChatGPT generated in your own chat, only to render it into the export; no code is downloaded from
a server of ours, and all of the extension's own logic is in its package.

## Changes

Any change to what this page says is listed in the [changelog](../CHANGELOG.md).
