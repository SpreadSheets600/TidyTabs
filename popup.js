import { getSettings, saveSettings, isProviderConfigured } from "./lib/storage.js";
import { getColorForGroup } from "./lib/colors.js";
import { renderIcons } from "./lib/icons.js";

const browserAPI = globalThis.browser || globalThis.chrome;

const elements = {
	// Stats
	tabCount: document.getElementById("tabCount"),
	allTabCount: document.getElementById("allTabCount"),
	groupCount: document.getElementById("groupCount"),
	providerBadge: document.getElementById("providerBadge"),

	// Warning
	apiKeyWarning: document.getElementById("apiKeyWarning"),
	addApiKeyBtn: document.getElementById("addApiKeyBtn"),

	// Controls
	scopeCurrent: document.getElementById("scopeCurrent"),
	scopeAll: document.getElementById("scopeAll"),
	modePreview: document.getElementById("modePreview"),
	modeInstant: document.getElementById("modeInstant"),
	modeSuggest: document.getElementById("modeSuggest"),

	// Auto-organize
	autoOrganizeToggle: document.getElementById("autoOrganizeToggle"),
	autoStatus: document.getElementById("autoStatus"),

	// Actions
	organizeBtn: document.getElementById("organizeBtn"),
	organizeLabel: document.getElementById("organizeLabel"),
	clearBtn: document.getElementById("clearBtn"),
	duplicatesBtn: document.getElementById("duplicatesBtn"),
	settingsBtn: document.getElementById("settingsBtn"),

	// Preview
	previewSection: document.getElementById("previewSection"),
	previewTitle: document.getElementById("previewTitle"),
	previewContent: document.getElementById("previewContent"),
	closePreviewBtn: document.getElementById("closePreviewBtn"),
	applyBtn: document.getElementById("applyBtn"),
	applyLabel: document.getElementById("applyLabel"),
	editBtn: document.getElementById("editBtn"),

	// Status
	loadingOverlay: document.getElementById("loadingOverlay"),
	errorMessage: document.getElementById("errorMessage"),
	errorText: document.getElementById("errorText"),
	dismissErrorBtn: document.getElementById("dismissErrorBtn"),
	successMessage: document.getElementById("successMessage"),
	successText: document.getElementById("successText"),
};

// State
let currentSettings = {};
let previewGroups = null;

async function init() {
	renderIcons();
	currentSettings = await getSettings();

	updateControls();
	updateProviderBadge();
	updateAutoOrganizeUI();

	await updateStats();
	checkApiKey();

	attachEventListeners();

	document.addEventListener("keydown", handleKeydown);

	// Suggestions are cheap to look at, so they are ready when the popup opens.
	if (isSuggesting() && isProviderConfigured(currentSettings)) await handleOrganize();
}

function isSuggesting() {
	return currentSettings.mode === "suggest";
}

function styleToggleButton(button, active) {
	button.setAttribute("aria-pressed", String(active));
}

function updateControls() {
	const scopeCurrentActive = currentSettings.scope === "current";
	const scopeAllActive = currentSettings.scope === "all";

	styleToggleButton(elements.scopeCurrent, scopeCurrentActive);
	styleToggleButton(elements.scopeAll, scopeAllActive);

	styleToggleButton(elements.modePreview, currentSettings.mode === "preview");
	styleToggleButton(elements.modeInstant, currentSettings.mode === "instant");
	styleToggleButton(elements.modeSuggest, isSuggesting());
	elements.organizeLabel.textContent = isSuggesting() ? "Suggest tabs" : "Organize tabs";

}

const PROVIDERS = {
	builtin: { icon: "shield-check", label: "Built-in" },
	local: { icon: "hard-drive", label: "Local" },
	openrouter: { icon: "cloud", label: "OpenRouter" },
};

function updateProviderBadge() {
	const { icon, label } = PROVIDERS[currentSettings.provider] || PROVIDERS.builtin;
	elements.providerBadge.innerHTML = `<i data-lucide="${icon}"></i><span>${label}</span>`;
	renderIcons(elements.providerBadge);
}

function updateAutoOrganizeUI() {
	const isEnabled = currentSettings.autoOrganize;
	elements.autoOrganizeToggle.checked = isEnabled;
	elements.autoStatus.textContent = isEnabled ? `Every ${currentSettings.autoOrganizeInterval}m` : "Off";
}

async function updateStats() {
	try {
		const response = await browserAPI.runtime.sendMessage({ action: "getStats" });
		elements.tabCount.textContent = response.currentWindow;
		elements.allTabCount.textContent = response.allWindows;
		const groups = await browserAPI.tabGroups.query({});
		elements.groupCount.textContent = groups.length;
	} catch (error) {
		console.error("Failed to get stats:", error);
	}
}

function checkApiKey() {
	const hasKey = isProviderConfigured(currentSettings);
	elements.apiKeyWarning.classList.toggle("hidden", hasKey);
	elements.organizeBtn.disabled = !hasKey;
}

function showLoading(show = true, text = "Grouping tabs…") {
	const textEl = elements.loadingOverlay.querySelector("span");
	if (textEl) textEl.textContent = text;
	elements.loadingOverlay.classList.toggle("hidden", !show);
}

function showError(message) {
	elements.errorText.textContent = message || "Operation failed. Check extension background logs for details.";
	elements.errorMessage.classList.remove("hidden");
	elements.successMessage.classList.add("hidden");

	setTimeout(() => {
		elements.errorMessage.classList.add("hidden");
	}, 5000);
}

function showSuccess(message) {
	elements.successText.textContent = message;
	elements.successMessage.classList.remove("hidden");
	elements.errorMessage.classList.add("hidden");

	setTimeout(() => {
		elements.successMessage.classList.add("hidden");
	}, 3000);
}

// In suggest mode each group is a suggestion with its own Add button: tabs joining an open group,
// or a group the user had before and closed (no groupId).
function renderPreview(groups) {
	const suggesting = isSuggesting();
	previewGroups = groups;
	elements.previewContent.innerHTML = "";
	elements.previewTitle.textContent = suggesting ? "Tabs that fit your groups" : "Suggested groups";
	elements.applyLabel.textContent = suggesting ? "Add all" : "Apply";
	elements.editBtn.classList.toggle("hidden", suggesting);

	groups.forEach((group) => {
		const color = getColorForGroup(group.label);
		const count = group.tabIds.length;
		const countText = !suggesting ? `${count} tabs` : group.groupId === undefined ? `New group, ${count} tabs` : `+${count} ${count === 1 ? "tab" : "tabs"}`;
		const item = document.createElement("li");
		item.innerHTML = `
		  <span class="group-chip" style="--chip: var(--group-${color})">${escapeHtml(group.label)}</span>
		  <span class="group-count">${countText}</span>
		`;

		if (group.tabs) {
			const titles = group.tabs.map((t) => t.title).join("\n");
			item.title = titles;
		}

		if (suggesting) {
			const add = document.createElement("button");
			add.className = "icon-btn";
			add.setAttribute("aria-label", `Add to ${group.label}`);
			add.innerHTML = '<i data-lucide="plus"></i>';
			add.addEventListener("click", () => handleApply([group]));
			item.appendChild(add);
		}

		elements.previewContent.appendChild(item);
	});
	renderIcons(elements.previewContent);

	elements.previewSection.classList.remove("hidden");
}

function escapeHtml(text) {
	const div = document.createElement("div");
	div.textContent = text;
	return div.innerHTML;
}

async function handleOrganize() {
	showLoading(true, isSuggesting() ? "Finding tabs for your groups…" : undefined);
	hidePreview();

	try {
		const response = await browserAPI.runtime.sendMessage({
			action: "organizeTabs",
			scope: currentSettings.scope,
			mode: currentSettings.mode,
		});

		showLoading(false);

		if (!response.success) {
			if (response.needsApiKey) {
				browserAPI.runtime.openOptionsPage();
			}
			showError(response.error || "Unable to organize tabs in this browser.");
			return;
		}

		if (response.suggestions) {
			if (response.suggestions.length > 0) renderPreview(response.suggestions);
			else showSuccess("Nothing new fits your groups");
		} else if (response.preview) {
			renderPreview(response.groups);
		} else if (response.applied) {
			showSuccess(`Created ${response.groupsCreated} groups with ${response.tabsGrouped} tabs`);
			await updateStats();
		}
	} catch (error) {
		showLoading(false);
		showError(error.message || "Failed to organize tabs");
	}
}

async function handleApply(groups = previewGroups) {
	if (!groups) return;

	showLoading(true, "Applying groups...");

	try {
		const response = await browserAPI.runtime.sendMessage({
			action: "applyGroups",
			groups,
		});

		showLoading(false);
		hidePreview();

		if (!response.success) {
			showError(response.error || "Unable to apply tab groups in this browser.");
			return;
		}

		await updateStats();
		if (isSuggesting()) {
			// Refreshes what's left to suggest, and the badge.
			await handleOrganize();
			return;
		}
		showSuccess(`Created ${response.groupsCreated} groups with ${response.tabsGrouped} tabs`);
	} catch (error) {
		showLoading(false);
		showError(error.message || "Failed to apply groups");
	}
}

async function handleClear() {
	try {
		const response = await browserAPI.runtime.sendMessage({
			action: "clearGroups",
			scope: currentSettings.scope,
		});

		if (response.success) {
			showSuccess(`Cleared ${response.groupsRemoved} groups`);
			await updateStats();
		} else {
			showError(response.error || "Unable to clear tab groups in this browser.");
		}
	} catch (error) {
		showError(error.message || "Failed to clear groups");
	}
}

async function handleDuplicates() {
	try {
		const scope = currentSettings.scope;
		const { count } = await browserAPI.runtime.sendMessage({ action: "findDuplicates", scope });
		if (count === 0) {
			showSuccess("No duplicate tabs");
			return;
		}
		if (!confirm(`Close ${count} duplicate ${count === 1 ? "tab" : "tabs"}? One copy of each stays open.`)) return;
		await browserAPI.runtime.sendMessage({ action: "closeDuplicates", scope });
		showSuccess(`Closed ${count} duplicate ${count === 1 ? "tab" : "tabs"}`);
		await updateStats();
	} catch (error) {
		showError(error.message || "Failed to close duplicates");
	}
}

function hidePreview() {
	elements.previewSection.classList.add("hidden");
	previewGroups = null;
}

async function handleScopeChange(scope) {
	currentSettings.scope = scope;
	await saveSettings({ scope });

	updateControls();
	await updateStats();
}

async function handleModeChange(mode) {
	currentSettings.mode = mode;
	await saveSettings({ mode });
	updateControls();
	hidePreview();
	if (isSuggesting()) await handleOrganize();
	else await browserAPI.action.setBadgeText({ text: "" });
}

async function handleAutoOrganizeToggle() {
	const enabled = elements.autoOrganizeToggle.checked;

	if (enabled && !isProviderConfigured(currentSettings)) {
		elements.autoOrganizeToggle.checked = false;
		showError("Set up a provider first in Settings");
		return;
	}

	try {
		const response = await browserAPI.runtime.sendMessage({
			action: "setAutoOrganize",
			enabled: enabled,
			interval: currentSettings.autoOrganizeInterval || 5,
		});

		if (response.success) {
			currentSettings.autoOrganize = enabled;
			currentSettings.autoOrganizeInterval = response.autoOrganizeInterval;
			updateAutoOrganizeUI();

			if (enabled) {
				showSuccess(`Auto-organize enabled (every ${response.autoOrganizeInterval}m)`);
			} else {
				showSuccess("Auto-organize disabled");
			}
		}
	} catch (error) {
		elements.autoOrganizeToggle.checked = !enabled;
		showError("Failed to update auto-organize");
	}
}

function handleKeydown(event) {
	if (event.key === "Enter" && !elements.organizeBtn.disabled) {
		if (previewGroups && !elements.previewSection.classList.contains("hidden")) {
			handleApply();
		} else {
			handleOrganize();
		}
		return;
	}

	if (event.key === "Escape") {
		if (!elements.previewSection.classList.contains("hidden")) {
			hidePreview();
		} else {
			window.close();
		}
		return;
	}

	if (event.key === "s" || event.key === "S") {
		browserAPI.runtime.openOptionsPage();
		return;
	}

	if (event.key === "c" || event.key === "C") {
		handleClear();
		return;
	}

	if (event.key === "a" || event.key === "A") {
		elements.autoOrganizeToggle.checked = !elements.autoOrganizeToggle.checked;
		handleAutoOrganizeToggle();
		return;
	}
}

function attachEventListeners() {
	// Scope toggles
	elements.scopeCurrent.addEventListener("click", () => handleScopeChange("current"));
	elements.scopeAll.addEventListener("click", () => handleScopeChange("all"));

	// Mode toggles
	elements.modePreview.addEventListener("click", () => handleModeChange("preview"));
	elements.modeInstant.addEventListener("click", () => handleModeChange("instant"));
	elements.modeSuggest.addEventListener("click", () => handleModeChange("suggest"));

	// Auto-organize toggle
	elements.autoOrganizeToggle.addEventListener("change", handleAutoOrganizeToggle);

	// Action buttons
	elements.organizeBtn.addEventListener("click", handleOrganize);
	elements.clearBtn.addEventListener("click", handleClear);
	elements.duplicatesBtn.addEventListener("click", handleDuplicates);
	elements.settingsBtn.addEventListener("click", () => browserAPI.runtime.openOptionsPage());

	// Preview actions
	elements.closePreviewBtn.addEventListener("click", hidePreview);
	elements.applyBtn.addEventListener("click", () => handleApply());
	elements.editBtn.addEventListener("click", () => browserAPI.runtime.openOptionsPage());

	// API key warning
	elements.addApiKeyBtn.addEventListener("click", () => browserAPI.runtime.openOptionsPage());

	// Error dismiss
	elements.dismissErrorBtn.addEventListener("click", () => {
		elements.errorMessage.classList.add("hidden");
	});
}

document.addEventListener("DOMContentLoaded", init);
