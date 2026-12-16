# TidyTabs

AI-powered browser tab organization using OpenRouter to intelligently group your tabs by topic, domain, and context. Supports any model available on OpenRouter.

<p align="center">
<img src="https://img.shields.io/badge/version-1.0.0-blue" alt="Download from GitHub" height="47" />
<img src="https://img.shields.io/badge/platform-chrome-brightgreen" alt="Download from GitHub" height="47" />
<img src="https://img.shields.io/badge/platform-firefox-brightgreen" alt="Download from GitHub" height="47" />
<img src="https://img.shields.io/badge/manifest-v3-orange" alt="Download from GitHub" height="47" />
</p>

---

<p align="center">
    <a href="https://github.com/SpreadSheets600/TidyTabs/releases"><img src="https://img.shields.io/badge/GitHub-blue?style=for-the-badge&logo=github&logoColor=white&labelColor=grey&color=blue" alt="Download from GitHub" height="47" /></a>
    <a href="https://chromewebstore.google.com/detail/tidytabs/cpmlaapifmhgklniidiijogjgnnhcbmn?authuser=3&pageId=none"><img src="https://github.com/user-attachments/assets/20a6e44b-fd46-4e6c-8ea6-aad436035753" alt="Download from Chrome Web Store" height="47" /></a>
</p>

## Key Features

- Privacy-focused: all data stays local, API key stored client-side
- Preview mode to review AI suggestions before applying
- Fully customizable prompts with variable templates
- AI-powered semantic grouping via OpenRouter (any model)
- Fully local option: Ollama / LM Studio (any OpenAI-compatible server), or a built-in grouper that needs no setup
- Dark mode UI with shadcn-inspired aesthetics
- Right-click context menu for quick access
- Auto-organize on scheduled intervals

## Usage

![preview](.github/preview.gif)

<h3>
<details>
<summary>Screenshots</summary>

1. Popup

![image-1](.github/screenshots/image-1.png)

2. Option Configuration

![image-1](.github/screenshots/image-2.png)

</details>
</h3>

## Technologies Used

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css&logoColor=white)
![OpenRouter](https://img.shields.io/badge/OpenRouter-6366f1?style=for-the-badge&logo=openai&logoColor=white)
![Chrome Extensions](https://img.shields.io/badge/Chrome%20Extensions-4285F4?style=for-the-badge&logo=google-chrome&logoColor=white)

## Installation

### Prerequisites

- Any Chromium-based browser (Chrome, Edge, etc.)
- OpenRouter API key from [OpenRouter](https://openrouter.ai/keys)

### Download and Install

1. Go to the [Releases](https://github.com/SpreadSheets600/TidyTabs/releases) page of this repository.

2. Download the latest `.zip` file for your browser (e.g., `tidytabs-chromium-v1.0.0.zip`).

3. Unzip the downloaded file.

4. Open your browser and navigate to the extensions page:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`
   - Or any other chromium browser extensions page

5. Enable "Developer mode" (toggle in the top-right corner).

6. Click "Load unpacked" and select the unzipped folder.

7. The TidyTabs extension should now be installed.

### Choosing a provider

Pick one in Settings > Provider:

- **Local server** (default, recommended) - tabs stay on your machine. Run Ollama (`OLLAMA_ORIGINS="chrome-extension://*" ollama serve`) or LM Studio, press "Load models", choose one (a 3B+ instruct model such as `qwen2.5:3b` works well) and press Test. Titles and URLs are shortened for local models because they have small context windows.
- **OpenRouter** - hosted models, needs an API key. Existing installs with a saved key stay on OpenRouter.
- **Built-in** - no server, no key, works offline. A small sentence-embedding model (MiniLM, ~23 MB, bundled with the extension) runs inside the browser and clusters tabs by meaning, so Spotify and a lo-fi YouTube mix land together. Groups are named from shared keywords or the site. If the model can't load, it falls back to keyword (TF-IDF) clustering. It groups and names but doesn't write natural-language labels like a chat model does.

### Configuration

1. Click the TidyTabs extension icon in the browser toolbar.

2. Click the settings icon (gear) to open options.

3. Enter your OpenRouter API key and model name.

4. Click "Save Key" and "Test Key" to verify the connection.

## Roadmap

- [ ] Analytics dashboard for tab organization patterns
- [x] Support for any AI model via OpenRouter
- [x] Local model support (Ollama / LM Studio) and built-in offline grouping
- [x] Sentence-embedding grouping in the built-in provider
- [ ] Export/import preset configurations
- [ ] Tab search and filter within groups
- [ ] Undo/redo group operations
- [x] Firefox extension port

## Contributing

For developers who want to contribute code:

1. Clone the repository:

   ```bash
   git clone https://github.com/SpreadSheets600/TidyTabs.git
   cd TidyTabs
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

   `npm run dev` and `npm run build` first run `npm run assets`, which copies the ONNX runtime and downloads the MiniLM model into `public/` (needs network once).

3. Start development mode:

   ```bash
   npm run dev
   ```

4. Build for production:

   ```bash
   npm run build
   ```
