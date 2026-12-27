const browserAPI = globalThis.browser || globalThis.chrome;

export const DEFAULT_PROMPT_TEMPLATE = `Group these tabs by the project or task they belong to, not by website. Tabs from the same repository, course or trip belong together; tabs that only share a site (like github.com) do not.

Prefer several small, specific groups over a few broad ones. Split any group of more than 8 tabs unless every tab is the same task. Label each group with the project or task name in 1-3 words, never the site name. Put tabs that fit nowhere in "Other".

{{TAB_DATA}}

Output valid JSON only:
{"groups":[{"label":"Group Name","tabIds":[1,2,3]}]}`;

export const DEFAULT_LOCAL_URL = "http://localhost:11434/v1";

const DEFAULT_SETTINGS = {
	provider: "local",
	localBaseUrl: DEFAULT_LOCAL_URL,
	localModel: "",
	apiBaseUrl: "https://openrouter.ai/api/v1",
	apiKey: "",
	selectedModel: "openai/gpt-oss-120b:free",
	scope: "current",
	mode: "preview",
	usePageContent: false,
	minGroupSize: 2,
	maxGroupSize: 0,
	respectPinned: true,
	autoOrganize: false,
	respectExistingGroups: false,
	autoOrganizeInterval: 5,
	lastAutoOrganize: 0,
	contextMenuScope: "all",
	promptTemplate: DEFAULT_PROMPT_TEMPLATE,
	presets: [],
	history: [],
};

const MAX_HISTORY_ENTRIES = 50;

export async function getSettings() {
	const result = await browserAPI.storage.local.get("settings");
	const stored = result.settings || {};
	// Installs from before providers existed keep using OpenRouter. The "openrouter" id now means any API key.
	const provider = stored.provider || (stored.apiKey ? "openrouter" : DEFAULT_SETTINGS.provider);
	// Suggest mode is gone; those installs fall back to previewing.
	const mode = stored.mode === "suggest" ? "preview" : stored.mode;
	return { ...DEFAULT_SETTINGS, ...stored, provider, ...(mode && { mode }) };
}

export async function saveSettings(settings) {
	const current = await getSettings();
	const merged = { ...current, ...settings };
	await browserAPI.storage.local.set({ settings: merged });
	return merged;
}

export function isProviderConfigured(settings) {
	if (settings.provider === "builtin") {
		return true;
	}
	if (settings.provider === "local") {
		return !!settings.localBaseUrl && !!settings.localModel;
	}
	return !!settings.apiKey && !!settings.selectedModel;
}

export async function getApiKey() {
	const settings = await getSettings();
	return settings.apiKey || "";
}

export async function getPromptTemplate() {
	const settings = await getSettings();
	return settings.promptTemplate;
}

export async function savePromptTemplate(template) {
	return saveSettings({ promptTemplate: template });
}

export async function getPresets() {
	const settings = await getSettings();
	return settings.presets || [];
}

export async function savePreset(preset) {
	const presets = await getPresets();
	const existingIndex = presets.findIndex((p) => p.name === preset.name);

	if (existingIndex >= 0) {
		presets[existingIndex] = preset;
	} else {
		presets.push(preset);
	}

	return saveSettings({ presets });
}

export async function deletePreset(name) {
	const presets = await getPresets();
	const filtered = presets.filter((p) => p.name !== name);
	return saveSettings({ presets: filtered });
}

export async function addToHistory(entry) {
	const settings = await getSettings();
	const history = settings.history || [];

	history.unshift({
		...entry,
		timestamp: Date.now(),
	});

	if (history.length > MAX_HISTORY_ENTRIES) {
		history.length = MAX_HISTORY_ENTRIES;
	}

	return saveSettings({ history });
}

export async function getHistory(limit = 10) {
	const settings = await getSettings();
	return (settings.history || []).slice(0, limit);
}

export async function clearHistory() {
	return saveSettings({ history: [] });
}

export async function resetSettings() {
	await browserAPI.storage.local.set({ settings: DEFAULT_SETTINGS });
	return DEFAULT_SETTINGS;
}
