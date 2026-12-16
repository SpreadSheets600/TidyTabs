// Make any provider's answer safe to apply: real tab ids only, each tab once, nothing dropped.
export function normalizeGroups(response, tabs) {
	const valid = new Set(tabs.map((t) => t.id));
	const seen = new Set();
	const groups = [];

	for (const group of response.groups) {
		const tabIds = [];
		for (const id of group.tabIds) {
			if (valid.has(id) && !seen.has(id)) {
				seen.add(id);
				tabIds.push(id);
			}
		}
		if (tabIds.length > 0) {
			groups.push({ ...group, label: group.label.trim(), tabIds });
		}
	}

	const missing = tabs.map((t) => t.id).filter((id) => !seen.has(id));
	if (missing.length > 0) {
		const other = groups.find((g) => g.label.toLowerCase() === "other");
		if (other) {
			other.tabIds.push(...missing);
		} else {
			groups.push({ label: "Other", tabIds: missing });
		}
	}

	return { ...response, groups };
}
