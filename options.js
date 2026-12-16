import { getSettings, saveSettings, saveApiKey, isProviderConfigured, DEFAULT_LOCAL_URL, getPresets, savePreset, deletePreset, getHistory, clearHistory, DEFAULT_PROMPT_TEMPLATE } from "./lib/storage.js";
import { testApiKey, getDefaultModel } from "./lib/openrouter.js";
import { callLocal, listLocalModels, normalizeBaseUrl } from "./lib/local.js";

const browserAPI = globalThis.browser || globalThis.chrome;

const elements = {
	providerSelect: document.getElementById("providerSelect"),
	localCard: document.getElementById("localCard"),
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

	historyList: document.getElementById("historyList"),
	clearHistoryBtn: document.getElementById("clearHistoryBtn"),
};

async function init() {
	const settings = await getSettings();

	if (settings.apiKey) {
		elements.apiKeyInput.value = settings.apiKey;
	}

	elements.modelInput.value = settings.selectedModel || getDefaultModel();

	elements.providerSelect.value = settings.provider || "openrouter";
	elements.localUrlInput.value = settings.localBaseUrl || DEFAULT_LOCAL_URL;
	elements.localModelInput.value = settings.localModel || "";
	updateProviderVisibility();

	elements.defaultScope.value = settings.scope || "current";
	elements.defaultMode.value = settings.mode || "preview";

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
}

function updateProviderVisibility() {
	const provider = elements.providerSelect.value;
	elements.localCard.classList.toggle("hidden", provider !== "local");
	elements.openrouterCard.classList.toggle("hidden", provider !== "openrouter");
}

function showLocalStatus(message, type = "info") {
	elements.localStatus.textContent = message;
	elements.localStatus.className = `uk-alert${type === "error" ? " uk-alert-destructive" : ""} uk-margin-small-top`;
}

async function handleProviderChange() {
	updateProviderVisibility();
	await saveSettings({ provider: elements.providerSelect.value });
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
	elements.autoOrganizeIntervalRow.style.opacity = isEnabled ? "1" : "0.5";
	elements.autoOrganizeInterval.disabled = !isEnabled;
}

function showApiKeyStatus(message, type = "info") {
	elements.apiKeyStatus.textContent = message;
	let alertClass = "uk-alert";

	if (type === "error") {
		alertClass = "uk-alert uk-alert-destructive";
	}

	elements.apiKeyStatus.className = `${alertClass} uk-margin-small-top`;
	elements.apiKeyStatus.classList.remove("hidden");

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
		showApiKeyStatus("✓ API key is valid!", "success");
	} else {
		showApiKeyStatus("✗ API key is invalid or model not available", "error");
	}
}

function toggleApiKeyVisibility() {
	const isPassword = elements.apiKeyInput.type === "password";

	elements.apiKeyInput.type = isPassword ? "text" : "password";
	elements.toggleApiKeyBtn.innerHTML =
		isPassword ?
			`<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`
		:	`<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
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

	elements.savePromptBtn.textContent = "✓ Saved!";
	setTimeout(() => {
		elements.savePromptBtn.textContent = "Save Prompt";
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
		elements.presetsList.innerHTML = '<div class="uk-text-muted uk-text-small">No presets saved yet</div>';
		return;
	}

	elements.presetsList.innerHTML = presets
		.map(
			(preset) => `
    <div class="uk-flex uk-flex-between uk-flex-middle uk-padding-small uk-margin-small-bottom" style="border: 1px solid var(--uk-border-color, #e5e7eb); border-radius: 4px;" data-name="${escapeHtml(preset.name)}">
      <span class="uk-text-bold uk-text-small">${escapeHtml(preset.name)}</span>
      <div class="uk-flex" style="gap: 0.25rem;">
        <button class="uk-btn uk-btn-ghost uk-btn-xs load-preset">Load</button>
        <button class="uk-btn uk-btn-ghost uk-btn-xs uk-text-destructive delete-preset">Delete</button>
      </div>
    </div>
  `,
		)
		.join("");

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
		elements.historyList.innerHTML = '<div class="uk-text-muted uk-text-small">No history yet</div>';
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
      <div class="uk-flex uk-flex-between uk-flex-middle uk-padding-small uk-margin-small-bottom" style="border-radius: 4px;">
        <div>
          <span class="uk-text-bold uk-text-small">${dateStr}${autoLabel}</span>
          <span class="uk-text-muted uk-text-small uk-display-block">${groupCount} groups, ${tabCount} tabs</span>
        </div>
      </div>
    `;
		})
		.join("");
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

function attachEventListeners() {
	elements.providerSelect.addEventListener("change", handleProviderChange);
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
