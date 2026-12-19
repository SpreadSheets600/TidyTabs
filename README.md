<p align="center">
  <img src="icons/logo.svg" alt="TidyTabs" width="88" height="88" />
</p>

<h1 align="center">TidyTabs</h1>

<p align="center">
  Sort a messy tab strip into named tab groups in one click.<br />
  Runs a model inside your browser, on your own machine, or through OpenRouter.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/tidytabs/cpmlaapifmhgklniidiijogjgnnhcbmn">Chrome Web Store</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/SpreadSheets600/TidyTabs/releases">Releases</a>
</p>

<p align="center">
  <img src=".github/preview.gif" alt="TidyTabs grouping tabs" width="720" />
</p>

## What it does

- Groups the tabs in this window, or every window, by what you are working on.
- Shows the suggested groups first, so you can apply them or try again.
- Runs on a schedule if you want it to, and from the right-click menu.
- Leaves pinned tabs and existing groups alone when you ask it to. With Built-in, new tabs can join a named group they fit.
- **Suggest** mode (Built-in): never makes up groups. It only suggests tabs that fit one of your named groups, or a group you had before, each with its own Add button. With auto-organize on, a badge on the toolbar icon counts them instead of moving tabs.
- Remembers your named groups (Built-in, kept in the browser), so matching tabs get the same group name after you close it. **Settings → Built-in model** lists them, with a Forget button for each.
- Lets you edit the prompt and save variations of it.

## Choose where the model runs

Pick a provider in **Settings → Provider**.

| Provider | Setup | Your tabs go to |
| --- | --- | --- |
| **Built-in** | None. Press **Download** in Settings once to fetch the model. | Nowhere. Two small models by Mozilla ([smart-tab-embedding](https://huggingface.co/Mozilla/smart-tab-embedding) and [smart-tab-topic](https://huggingface.co/Mozilla/smart-tab-topic), about 80 MB) are downloaded from Hugging Face once, then run in the browser. |
| **Local server** | Run [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai), press **Load models**, pick one. | Your own machine. |
| **OpenRouter** | Paste a key from [openrouter.ai/keys](https://openrouter.ai/keys). | OpenRouter and the model you choose. |

For Ollama, start the server with `OLLAMA_ORIGINS="chrome-extension://*" ollama serve` so the extension may connect. A 3B+ instruct model such as `qwen2.5:3b` works well.

Built-in groups tabs by meaning and names each group with a small model trained on tab titles (a repo or subreddit keeps its own name). Names are 1-3 words, not the free-form labels of a chat model. A group whose titles share no words is named after its site ("YouTube"), and leftover tabs from one site are grouped under that site instead of Other. Your own username, email addresses and a site's template words are ignored when comparing tabs. Group sizes follow the tabs: a large group is only split when its tabs are loosely related. **Settings → Debug** shows what it read from your tabs and why it grouped them as it did. Until the model is downloaded, or if it can't load, it falls back to keyword clustering.

Turn on **Read page details** in Settings to let it use each page's description, keywords and headings, which helps with tabs whose titles say little. That asks for access to the pages you have open. The details are read in your browser and never sent anywhere. Short summaries of the pages you visit (not private windows) are kept in the extension's local storage so unloaded tabs can still be grouped, and are deleted when you turn the setting off.

## Install

From the [Chrome Web Store](https://chromewebstore.google.com/detail/tidytabs/cpmlaapifmhgklniidiijogjgnnhcbmn), or by hand:

1. Download the zip from [Releases](https://github.com/SpreadSheets600/TidyTabs/releases) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder.

## Shortcuts

| Key | In the popup |
| --- | --- |
| `Ctrl+Shift+G` | Open TidyTabs |
| `Enter` | Organize, or apply the preview |
| `Esc` | Close the preview, then the popup |
| `S` | Open settings |
| `C` | Clear groups |
| `A` | Toggle auto-organize |

## Screenshots

<table>
  <tr>
    <td align="center">
      <strong>Popup</strong><br />
      <img src=".github/screenshots/image-1.png" alt="Popup" width="300" />
    </td>
    <td align="center">
      <strong>Settings</strong><br />
      <img src=".github/screenshots/image-2.png" alt="Settings" width="520" />
    </td>
  </tr>
</table>

## Develop

```bash
git clone https://github.com/SpreadSheets600/TidyTabs.git
cd TidyTabs
npm install
npm run dev      # launches a browser with the extension loaded
npm test         # unit tests
npm run eval     # groups the windows in tests/fixtures with the real models (downloads them on first run)
npm run build    # zip for Chromium browsers
```

`dev` and `build` first run `npm run assets`, which copies the ONNX runtime into `public/`.

The UI uses [Pico CSS](https://picocss.com) and [Lucide](https://lucide.dev) icons. The logo source is `icons/logo.svg`.

## Roadmap

- [x] Any OpenRouter model
- [x] Local servers (Ollama, LM Studio) and in-browser grouping
- [ ] Undo the last grouping
- [ ] Export and import saved prompts
- [ ] Search tabs within groups
