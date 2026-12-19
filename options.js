import { getSettings, saveSettings, saveApiKey, isProviderConfigured, DEFAULT_LOCAL_URL, getPresets, savePreset, deletePreset, getHistory, clearHistory, DEFAULT_PROMPT_TEMPLATE } from "./lib/storage.js";
import { testApiKey, getDefaultModel } from "./lib/openrouter.js";
import { callLocal, listLocalModels, normalizeBaseUrl } from "./lib/local.js";
import { renderIcons } from "./lib/icons.js";
import { MODEL, downloadModel, isModelDownloaded } from "./lib/embed.js";
import { clearPageCache, hasPageAccess, requestPageAccess } from "./lib/pagemeta.js";
import { getRememberedGroups, forgetGroup, clearRememberedGroups } from "./lib/memory.js";

const browserAPI = globalThis.browser || globalThis.chrome;

const elements = {
	providerRadios: document.querySelectorAll('input[name="provider"]'),
	localCard: document.getElementById("localCard"),
	builtinCard: document.getElementById("builtinCard"),
	modelStatus: document.getElementById("modelStatus"),
	modelProgress: document.getElementById("modelProgress"),
	downloadModelBtn: document.getElementById("downloadModelBtn"),
	usePageContent: document.getElementById("usePageContent"),
	rememberGroups: document.getElementById("rememberGroups"),
	rememberedList: document.getElementById("rememberedList"),
	minGroupSize: document.getElementById("minGroupSize"),
	maxGroupSize: document.getElementById("maxGroupSize"),
	builtinStatus: document.getElementById("builtinStatus"),
	openrouterCard: document.getElementById("openrouterCard"),
	localUrlInput: document.getElementById("localUrlInput"),
	localModelInput: document.getElementById("localModelInput"),
	localModelList: document.getElementById("localModelList"),
	localStatus: document.getElementById("localStatus"),
	saveLocalBtn: document.getElementById("saveLocalBtn"),
	loadModelsBtn: document.getElementById("loadModelsBtn"),
	testLocalBtn: document.getElementById("testLocalBtn"),

	apiKeyInput: document.getElementById("apiKeyInput"),
	toggleApiKeyBtn: document.getElementById("toggleApiKeyBtn"),

	saveApiKeyBtn: document.getElementById("saveApiKeyBtn"),
	testApiKeyBtn: document.getElementById("testApiKeyBtn"),

	apiKeyStatus: document.getElementById("apiKeyStatus"),

	modelInput: document.getElementById("modelInput"),

	defaultScope: document.getElementById("defaultScope"),

	defaultMode: document.getElementById("defaultMode"),

	respectPinned: document.getElementById("respectPinned"),
	respectExistingGroups: document.getElementById("respectExistingGroups"),
	contextMenuScope: document.getElementById("contextMenuScope"),

	autoOrganize: document.getElementById("autoOrganize"),
	autoOrganizeInterval: document.getElementById("autoOrganizeInterval"),
	autoOrganizeIntervalRow: document.getElementById("autoOrganizeIntervalRow"),

	promptTemplate: document.getElementById("promptTemplate"),

	savePromptBtn: document.getElementById("savePromptBtn"),
	resetPromptBtn: document.getElementById("resetPromptBtn"),

	presetNameInput: document.getElementById("presetNameInput"),

	savePresetBtn: document.getElementById("savePresetBtn"),
	presetsList: document.getElementById("presetsList"),

	runDebugBtn: document.getElementById("runDebugBtn"),
	copyDebugBtn: document.getElementById("copyDebugBtn"),
	debugOutput: document.getElementById("debugOutput"),

	historyList: document.getElementById("historyList"),
	clearHistoryBtn: document.getElementById("clearHistoryBtn"),
};

async function init() {
	renderIcons();
	document.getElementById("version").textContent = `Version ${browserAPI.runtime.getManifest().version}`;
	const settings = await getSettings();

	if (settings.apiKey) {
		elements.apiKeyInput.value = settings.apiKey;
	}

	elements.modelInput.value = settings.selectedModel || getDefaultModel();

	for (const radio of elements.providerRadios) radio.checked = radio.value === settings.provider;
	elements.localUrlInput.value = settings.localBaseUrl || DEFAULT_LOCAL_URL;
	elements.localModelInput.value = settings.localModel || "";
	updateProviderVisibility();

	elements.defaultScope.value = settings.scope || "current";
	elements.defaultMode.value = settings.mode || "preview";

	elements.usePageContent.checked = settings.usePageContent === true && (await hasPageAccess());
	elements.rememberGroups.checked = settings.rememberGroups;
	await renderRemembered();
	elements.minGroupSize.value = settings.minGroupSize;
	elements.maxGroupSize.value = settings.maxGroupSize;
	await refreshModelStatus();

	elements.respectPinned.checked = settings.respectPinned !== false;
	elements.respectExistingGroups.checked = settings.respectExistingGroups === true;

	elements.contextMenuScope.value = settings.contextMenuScope || "all";
	elements.autoOrganize.checked = settings.autoOrganize === true;
	elements.autoOrganizeInterval.value = settings.autoOrganizeInterval || 5;

	updateAutoOrganizeIntervalVisibility();
	elements.promptTemplate.value = settings.promptTemplate || DEFAULT_PROMPT_TEMPLATE;

	await renderPresets();
	await renderHistory();
	attachEventListeners();
	trackActiveSection();
}

function selectedProvider() {
	return document.querySelector('input[name="provider"]:checked')?.value;
}

function updateProviderVisibility() {
	const provider = selectedProvider();
	elements.localCard.classList.toggle("hidden", provider !== "local");
	elements.openrouterCard.classList.toggle("hidden", provider !== "openrouter");
	elements.builtinCard.classList.toggle("hidden", provider !== "builtin");
}

function setStatus(element, message, type) {
	element.textContent = message;
	element.className = `notice status notice-${type === "info" ? "warning" : type}`;
}

function showLocalStatus(message, type = "info") {
	setStatus(elements.localStatus, message, type);
}

async function handleProviderChange() {
	updateProviderVisibility();
	await saveSettings({ provider: selectedProvider() });
}

async function refreshModelStatus() {
	const ready = await isModelDownloaded();
	elements.modelStatus.textContent = ready ? "Downloaded and ready" : "Not downloaded yet. Until it is, grouping uses a simpler keyword method.";
	elements.downloadModelBtn.classList.toggle("hidden", ready);
}

async function handleDownloadModel() {
	elements.downloadModelBtn.disabled = true;
	elements.modelProgress.classList.remove("hidden");
	elements.modelStatus.textContent = "Downloading...";
	try {
		await downloadModel((percent) => {
			elements.modelProgress.value = percent;
		});
		setStatus(elements.builtinStatus, "Model ready", "success");
	} catch (error) {
		setStatus(elements.builtinStatus, `Download failed: ${error.message}`, "error");
	} finally {
		elements.downloadModelBtn.disabled = false;
		elements.modelProgress.classList.add("hidden");
		await refreshModelStatus();
	}
}

async function handleGroupSizeChange() {
	const min = Math.max(1, parseInt(elements.minGroupSize.value, 10) || 2);
	const max = Math.max(0, parseInt(elements.maxGroupSize.value, 10) || 0);
	// A limit below the minimum would leave no valid group size.
	const fixedMax = max > 0 && max < min ? min : max;
	elements.minGroupSize.value = min;
	elements.maxGroupSize.value = fixedMax;
	await saveSettings({ minGroupSize: min, maxGroupSize: fixedMax });
}

async function handlePageContentChange() {
	const wanted = elements.usePageContent.checked;
	const granted = wanted ? await requestPageAccess() : false;
	elements.usePageContent.checked = granted;
	await saveSettings({ usePageContent: granted });
	if (!granted) await clearPageCache();
	if (wanted && !granted) setStatus(elements.builtinStatus, "Permission was not granted", "error");
}

async function handleRememberGroupsChange() {
	const remember = elements.rememberGroups.checked;
	await saveSettings({ rememberGroups: remember });
	if (!remember) await clearRememberedGroups();
	await renderRemembered();
}

async function renderRemembered() {
	const groups = await getRememberedGroups();
	if (groups.length === 0) {
		elements.rememberedList.innerHTML = elements.rememberGroups.checked ? '<li class="empty">Name a tab group and it shows up here.</li>' : "";
		return;
	}
	elements.rememberedList.innerHTML = groups
		.map((group) => {
			const sites = [...new Set(group.tabs.map((t) => new URL(t.url).hostname.replace(/^www\./, "")))].join(", ");
			return `
      <li data-name="${escapeHtml(group.label)}">
        <i data-lucide="boxes"></i>
        <div>
          <strong>${escapeHtml(group.label)}</strong>
          <small>${escapeHtml(sites)}</small>
        </div>
        <div class="item-actions">
          <button class="ghost forget-group" aria-label="Forget ${escapeHtml(group.label)}"><i data-lucide="trash"></i> Forget</button>
        </div>
      </li>
    `;
		})
		.join("");
	renderIcons(elements.rememberedList);
	elements.rememberedList.querySelectorAll(".forget-group").forEach((btn) => {
		btn.addEventListener("click", async (e) => {
			await forgetGroup(e.target.closest("[data-name]").dataset.name);
			await renderRemembered();
		});
	});
}

async function handleRunDebug() {
	elements.debugOutput.value = "Running...";
	const response = await browserAPI.runtime.sendMessage({ action: "organizeTabs", mode: "preview", forceRefresh: true });
	if (!response?.success) {
		elements.debugOutput.value = `Failed: ${response?.error || "no response"}`;
		return;
	}
	if (!response.debug) {
		elements.debugOutput.value = "No report: choose Built-in as the provider, then run again.";
		return;
	}
	const report = {
		version: browserAPI.runtime.getManifest().version,
		model: MODEL,
		modelDownloaded: await isModelDownloaded(),
		pageAccessGranted: await hasPageAccess(),
		pageDetailsEnabled: elements.usePageContent.checked,
		...response.debug,
	};
	elements.debugOutput.value = JSON.stringify(report, null, 2);
}

async function handleCopyDebug() {
	await navigator.clipboard.writeText(elements.debugOutput.value);
	elements.copyDebugBtn.textContent = "Copied";
	setTimeout(() => {
		elements.copyDebugBtn.innerHTML = '<i data-lucide="copy"></i> Copy report';
		renderIcons();
	}, 1500);
}

async function handleSaveLocal() {
	const url = normalizeBaseUrl(elements.localUrlInput.value);
	const model = elements.localModelInput.value.trim();
	if (!url) {
		showLocalStatus("Enter a valid server URL", "error");
		return;
	}
	elements.localUrlInput.value = url;
	await saveSettings({ localBaseUrl: url, localModel: model });
	showLocalStatus(model ? "Saved" : "Saved. Pick a model name to finish setup.", model ? "success" : "info");
}

async function handleLoadModels() {
	showLocalStatus("Asking the server for its models...", "info");
	try {
		const models = await listLocalModels(elements.localUrlInput.value);
		elements.localModelList.innerHTML = "";
		for (const id of models) {
			const option = document.createElement("option");
			option.value = id;
			elements.localModelList.appendChild(option);
		}
		if (!elements.localModelInput.value && models.length > 0) {
			elements.localModelInput.value = models[0];
		}
		showLocalStatus(models.length ? `Found ${models.length} model(s)` : "Server is up but reports no models. Pull one first.", models.length ? "success" : "error");
	} catch (error) {
		showLocalStatus(error.message, "error");
	}
}

async function handleTestLocal() {
	const model = elements.localModelInput.value.trim();
	if (!model) {
		showLocalStatus("Choose a model first", "error");
		return;
	}
	showLocalStatus(`Testing ${model}...`, "info");
	try {
		const result = await callLocal(elements.localUrlInput.value, model, 'Group these tabs: [{"id":1,"title":"React docs","url":"react.dev"},{"id":2,"title":"Vue guide","url":"vuejs.org"}]');
		showLocalStatus(`Works. Got ${result.groups.length} group(s) back.`, "success");
	} catch (error) {
		showLocalStatus(error.message, "error");
	}
}

function updateAutoOrganizeIntervalVisibility() {
	const isEnabled = elements.autoOrganize.checked;
	elements.autoOrganizeIntervalRow.classList.toggle("is-disabled", !isEnabled);
	elements.autoOrganizeInterval.disabled = !isEnabled;
}

function showApiKeyStatus(message, type = "info") {
	setStatus(elements.apiKeyStatus, message, type);

	if (type === "success") {
		setTimeout(() => {
			elements.apiKeyStatus.classList.add("hidden");
		}, 3000);
	}
}

async function handleSaveApiKey() {
	const key = elements.apiKeyInput.value.trim();

	if (!key) {
		showApiKeyStatus("Please enter an API key", "error");
		return;
	}

	await saveApiKey(key);
	showApiKeyStatus("API key saved successfully", "success");
}

async function handleModelChange() {
	const model = elements.modelInput.value.trim();
	if (model) {
		await saveSettings({ selectedModel: model });
	}
}

async function handleTestApiKey() {
	const key = elements.apiKeyInput.value.trim();
	const model = elements.modelInput.value.trim();

	if (!key) {
		showApiKeyStatus("Please enter an API key first", "error");
		return;
	}

	showApiKeyStatus(`Testing API key with ${model}...`, "info");

	const isValid = await testApiKey(key, model);

	if (isValid) {
		showApiKeyStatus("API key works", "success");
	} else {
		showApiKeyStatus("Key was rejected or the model is unavailable. Check both and try again.", "error");
	}
}

function toggleApiKeyVisibility() {
	const isPassword = elements.apiKeyInput.type === "password";

	elements.apiKeyInput.type = isPassword ? "text" : "password";
	elements.toggleApiKeyBtn.innerHTML = `<i data-lucide="${isPassword ? "eye-off" : "eye"}"></i>`;
	renderIcons(elements.toggleApiKeyBtn);
}

async function handleSettingsChange() {
	await saveSettings({
		scope: elements.defaultScope.value,
		mode: elements.defaultMode.value,
		respectPinned: elements.respectPinned.checked,
		respectExistingGroups: elements.respectExistingGroups.checked,
	});
}

async function handleContextMenuSettingsChange() {
	await saveSettings({
		contextMenuScope: elements.contextMenuScope.value,
	});
}

async function handleAutoOrganizeChange() {
	const enabled = elements.autoOrganize.checked;
	const interval = parseInt(elements.autoOrganizeInterval.value, 10);

	updateAutoOrganizeIntervalVisibility();

	const settings = await getSettings();
	if (enabled && !isProviderConfigured(settings)) {
		elements.autoOrganize.checked = false;
		updateAutoOrganizeIntervalVisibility();
		showApiKeyStatus("Set up a provider first before enabling auto-organize", "error");
		return;
	}

	await browserAPI.runtime.sendMessage({
		action: "setAutoOrganize",
		enabled: enabled,
		interval: interval,
	});
}

async function handleAutoOrganizeIntervalChange() {
	const enabled = elements.autoOrganize.checked;
	const interval = parseInt(elements.autoOrganizeInterval.value, 10);

	if (enabled) {
		await browserAPI.runtime.sendMessage({
			action: "setAutoOrganize",
			enabled: true,
			interval: interval,
		});
	} else {
		await saveSettings({ autoOrganizeInterval: interval });
	}
}

async function handleSavePrompt() {
	const prompt = elements.promptTemplate.value.trim();

	if (!prompt) {
		alert("Prompt cannot be empty");
		return;
	}

	await saveSettings({ promptTemplate: prompt });

	const label = elements.savePromptBtn.innerHTML;
	elements.savePromptBtn.innerHTML = `<i data-lucide="check"></i> Saved`;
	renderIcons(elements.savePromptBtn);
	setTimeout(() => {
		elements.savePromptBtn.innerHTML = label;
	}, 2000);
}

async function handleResetPrompt() {
	if (!confirm("Reset prompt to default? Your current prompt will be lost.")) {
		return;
	}

	elements.promptTemplate.value = DEFAULT_PROMPT_TEMPLATE;
	await saveSettings({ promptTemplate: DEFAULT_PROMPT_TEMPLATE });
}

async function handleSavePreset() {
	const name = elements.presetNameInput.value.trim();
	const prompt = elements.promptTemplate.value.trim();

	if (!name) {
		alert("Please enter a preset name");
		return;
	}

	if (!prompt) {
		alert("Prompt cannot be empty");
		return;
	}

	await savePreset({ name, prompt });
	elements.presetNameInput.value = "";
	await renderPresets();
}

async function handleLoadPreset(name) {
	const presets = await getPresets();
	const preset = presets.find((p) => p.name === name);

	if (preset) {
		elements.promptTemplate.value = preset.prompt;
	}
}

async function handleDeletePreset(name) {
	if (!confirm(`Delete preset "${name}"?`)) {
		return;
	}

	await deletePreset(name);
	await renderPresets();
}

async function renderPresets() {
	const presets = await getPresets();

	if (presets.length === 0) {
		elements.presetsList.innerHTML = '<li class="empty">Save the prompt above under a name to switch back to it later.</li>';
		return;
	}

	elements.presetsList.innerHTML = presets
		.map(
			(preset) => `
    <li data-name="${escapeHtml(preset.name)}">
      <i data-lucide="bookmark"></i>
      <div><strong>${escapeHtml(preset.name)}</strong></div>
      <div class="item-actions">
        <button class="ghost load-preset"><i data-lucide="rotate-ccw"></i> Load</button>
        <button class="icon-btn delete-preset" aria-label="Delete ${escapeHtml(preset.name)}"><i data-lucide="trash"></i></button>
      </div>
    </li>
  `,
		)
		.join("");
	renderIcons(elements.presetsList);

	elements.presetsList.querySelectorAll(".load-preset").forEach((btn) => {
		btn.addEventListener("click", (e) => {
			const name = e.target.closest("[data-name]").dataset.name;
			handleLoadPreset(name);
		});
	});

	elements.presetsList.querySelectorAll(".delete-preset").forEach((btn) => {
		btn.addEventListener("click", (e) => {
			const name = e.target.closest("[data-name]").dataset.name;
			handleDeletePreset(name);
		});
	});
}

async function renderHistory() {
	const history = await getHistory(20);

	if (history.length === 0) {
		elements.historyList.innerHTML = '<li class="empty">Each time tabs are organized, it shows up here.</li>';
		return;
	}

	elements.historyList.innerHTML = history
		.map((entry) => {
			const date = new Date(entry.timestamp);
			const dateStr = date.toLocaleDateString() + " " + date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			const groupCount = entry.groups?.length || 0;
			const tabCount = entry.tabCount || 0;
			const autoLabel = entry.auto ? " (auto)" : "";

			return `
      <li>
        <i data-lucide="${entry.auto ? "timer" : "wand-sparkles"}"></i>
        <div>
          <strong>${dateStr}${autoLabel}</strong>
          <small>${groupCount} groups, ${tabCount} tabs</small>
        </div>
      </li>
    `;
		})
		.join("");
	renderIcons(elements.historyList);
}

async function handleClearHistory() {
	if (!confirm("Clear all history? This cannot be undone.")) {
		return;
	}

	await clearHistory();
	await renderHistory();
}

function escapeHtml(text) {
	const div = document.createElement("div");
	div.textContent = text;
	return div.innerHTML;
}

// Highlights the sidebar link of the section currently in view.
function trackActiveSection() {
	const links = new Map([...document.querySelectorAll(".nav a")].map((a) => [a.getAttribute("href").slice(1), a]));
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				for (const a of links.values()) a.classList.remove("active");
				links.get(entry.target.id)?.classList.add("active");
			}
		},
		{ rootMargin: "0px 0px -70% 0px" },
	);
	for (const id of links.keys()) observer.observe(document.getElementById(id));
}

function attachEventListeners() {
	for (const radio of elements.providerRadios) radio.addEventListener("change", handleProviderChange);
	elements.runDebugBtn.addEventListener("click", handleRunDebug);
	elements.copyDebugBtn.addEventListener("click", handleCopyDebug);
	elements.downloadModelBtn.addEventListener("click", handleDownloadModel);
	elements.usePageContent.addEventListener("change", handlePageContentChange);
	elements.rememberGroups.addEventListener("change", handleRememberGroupsChange);
	elements.minGroupSize.addEventListener("change", handleGroupSizeChange);
	elements.maxGroupSize.addEventListener("change", handleGroupSizeChange);
	elements.saveLocalBtn.addEventListener("click", handleSaveLocal);
	elements.loadModelsBtn.addEventListener("click", handleLoadModels);
	elements.testLocalBtn.addEventListener("click", handleTestLocal);
	elements.saveApiKeyBtn.addEventListener("click", handleSaveApiKey);
	elements.testApiKeyBtn.addEventListener("click", handleTestApiKey);
	elements.toggleApiKeyBtn.addEventListener("click", toggleApiKeyVisibility);

	elements.modelInput.addEventListener("change", handleModelChange);

	elements.defaultScope.addEventListener("change", handleSettingsChange);
	elements.defaultMode.addEventListener("change", handleSettingsChange);

	elements.respectPinned.addEventListener("change", handleSettingsChange);
	elements.respectExistingGroups.addEventListener("change", handleSettingsChange);

	elements.contextMenuScope.addEventListener("change", handleContextMenuSettingsChange);
	elements.autoOrganize.addEventListener("change", handleAutoOrganizeChange);
	elements.autoOrganizeInterval.addEventListener("change", handleAutoOrganizeIntervalChange);

	elements.savePromptBtn.addEventListener("click", handleSavePrompt);
	elements.resetPromptBtn.addEventListener("click", handleResetPrompt);
	elements.savePresetBtn.addEventListener("click", handleSavePreset);
	elements.clearHistoryBtn.addEventListener("click", handleClearHistory);
}

document.addEventListener("DOMContentLoaded", init);
