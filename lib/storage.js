const browserAPI = globalThis.browser || globalThis.chrome;

export const DEFAULT_PROMPT_TEMPLATE = `Analyze the provided tab data (titles, URLs, domains) to intelligently group tabs by their primary topic, purpose, or category. Consider user intent and browsing patterns. Also consider grouping based on domains if needed.

Create 2-10 groups max. Use descriptive but concise labels (2-4 words). If tabs don't fit well, create a "Miscellaneous" group.

{{TAB_DATA}}

Output valid JSON only:
{"groups":[{"label":"Group Name","tabIds":[1,2,3]}]}`;

export const DEFAULT_LOCAL_URL = "http://localhost:11434/v1";

const DEFAULT_SETTINGS = {
	provider: "local",
	localBaseUrl: DEFAULT_LOCAL_URL,
	localModel: "",
	apiKey: "",
	selectedModel: "openai/gpt-oss-120b:free",
	scope: "current",
	mode: "preview",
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
	// Installs from before providers existed keep using OpenRouter.
	const provider = stored.provider || (stored.apiKey ? "openrouter" : DEFAULT_SETTINGS.provider);
	return { ...DEFAULT_SETTINGS, ...stored, provider };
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
	return !!settings.apiKey;
}

export async function getApiKey() {
	const settings = await getSettings();
	return settings.apiKey || "";
}

export async function saveApiKey(apiKey) {
	return saveSettings({ apiKey });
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
