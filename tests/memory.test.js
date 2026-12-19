import { describe, it, expect } from "@jest/globals";
import { mergeRemembered, asExistingGroups } from "../lib/memory.js";

const tab = (url, title = url) => ({ url: `https://${url}`, title });

describe("remembered groups", () => {
	it("replaces a group remembered under the same name and keeps the rest, newest first", () => {
		const stored = [
			{ label: "trip", groupId: 1, tabs: [tab("booking.com")], updated: 1 },
			{ label: "Work", groupId: 2, tabs: [tab("jira.com")], updated: 1 },
		];
		const merged = mergeRemembered(stored, [{ label: "Trip", groupId: 9, tabs: [tab("airbnb.com")] }], 5);
		expect(merged).toEqual([
			{ label: "Trip", groupId: 9, tabs: [tab("airbnb.com")], updated: 5 },
			{ label: "Work", groupId: 2, tabs: [tab("jira.com")], updated: 1 },
		]);
	});

	it("forgets the old name of a renamed group", () => {
		const stored = [{ label: "Worker", groupId: 3, tabs: [tab("dash.cloudflare.com/a")], updated: 1 }];
		const open = [{ label: "Cloudflare", groupId: 3, tabs: [tab("dash.cloudflare.com/a"), tab("dash.cloudflare.com/b")] }];
		expect(mergeRemembered(stored, open).map((g) => g.label)).toEqual(["Cloudflare"]);
	});

	it("keeps a few distinct tabs per group, with only title and address", () => {
		const tabs = [...Array.from({ length: 9 }, (_, i) => ({ ...tab(`a.com/${i}`), id: i, windowId: 1 })), tab("a.com/0")];
		const [group] = mergeRemembered([], [{ label: "A", groupId: 1, tabs }]);
		expect(group.tabs).toHaveLength(6);
		expect(Object.keys(group.tabs[0])).toEqual(["title", "url"]);
	});

	it("gives remembered tabs ids no real tab has, and skips groups that are open", () => {
		const remembered = [
			{ label: "Trip", tabs: [tab("www.booking.com/goa")] },
			{ label: "Work", tabs: [tab("jira.com"), tab("github.com")] },
		];
		const groups = asExistingGroups(remembered, [{ label: "trip", groupId: 4, tabs: [] }]);
		expect(groups).toEqual([
			{
				label: "Work",
				tabs: [
					{ ...tab("jira.com"), id: -1, domain: "jira.com" },
					{ ...tab("github.com"), id: -2, domain: "github.com" },
				],
			},
		]);
	});
});
