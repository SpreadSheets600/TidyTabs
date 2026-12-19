// The user's named groups, remembered so tabs that fit one get the same name again after the group
// is closed. Kept in this browser only.
const browserAPI = globalThis.browser || globalThis.chrome;

const MEMORY_KEY = "rememberedGroups";
const MAX_GROUPS = 40;
// A few tabs are enough to recognise a group, and few enough not to outweigh the open tabs.
const MAX_TABS = 6;

const sameLabel = (a, b) => a.toLowerCase() === b.toLowerCase();

export async function getRememberedGroups() {
	return (await browserAPI.storage.local.get(MEMORY_KEY))[MEMORY_KEY] || [];
}

export async function rememberGroups(open) {
	await browserAPI.storage.local.set({ [MEMORY_KEY]: mergeRemembered(await getRememberedGroups(), open) });
}

export async function forgetGroup(label) {
	const kept = (await getRememberedGroups()).filter((g) => g.label !== label);
	await browserAPI.storage.local.set({ [MEMORY_KEY]: kept });
}

export async function clearRememberedGroups() {
	await browserAPI.storage.local.remove(MEMORY_KEY);
}

// Open groups replace what was remembered under their name, newest first. A renamed group (same id
// and a tab in common) drops its old name.
export function mergeRemembered(stored, open, now = Date.now()) {
	const fresh = [];
	for (const group of open) {
		if (fresh.some((f) => sameLabel(f.label, group.label))) continue;
		const tabs = [...new Map(group.tabs.map((t) => [t.url, { title: t.title, url: t.url }])).values()].slice(0, MAX_TABS);
		fresh.push({ label: group.label, groupId: group.groupId, tabs, updated: now });
	}
	const renamed = (old) => fresh.some((f) => f.groupId === old.groupId && f.tabs.some((t) => old.tabs.some((o) => o.url === t.url)));
	const kept = stored.filter((old) => !fresh.some((f) => sameLabel(f.label, old.label)) && !renamed(old));
	return [...fresh, ...kept].slice(0, MAX_GROUPS);
}

// Remembered groups in the shape groupTabsBuiltin takes for `existing`: no groupId, and negative tab
// ids that can't match a real tab. Groups named like one in `open` are left out: tabs join that one.
export function asExistingGroups(remembered, open = []) {
	let id = 0;
	return remembered
		.filter((g) => !open.some((o) => sameLabel(o.label, g.label)))
		.map((g) => ({ label: g.label, tabs: g.tabs.map((t) => ({ ...t, id: --id, domain: new URL(t.url).hostname })) }));
}
