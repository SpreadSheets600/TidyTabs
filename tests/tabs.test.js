import { describe, it, expect, jest } from "@jest/globals";

describe("applyTabGroups", () => {
	it("adds tabs to an existing group without renaming it", async () => {
		const group = jest.fn(async ({ groupId }) => groupId ?? 99);
		const update = jest.fn();
		globalThis.chrome = {
			tabs: { group, query: async () => [{ id: 1 }, { id: 2 }, { id: 3 }] },
			tabGroups: { update },
		};
		jest.resetModules();
		const { applyTabGroups } = await import("../lib/tabs.js");
		const result = await applyTabGroups([{ label: "Trip", groupId: 7, tabIds: [1] }, { label: "New", tabIds: [2, 3] }], 1);
		expect(group.mock.calls).toEqual([[{ groupId: 7, tabIds: [1] }], [{ tabIds: [2, 3] }]]);
		expect(update).toHaveBeenCalledTimes(1);
		expect(result).toMatchObject({ success: true, groupsCreated: 1, tabsGrouped: 3 });
	});
});

describe("findDuplicateTabs", () => {
	it("keeps the pinned, then active, then leftmost copy and never closes pinned or active tabs", async () => {
		const tab = (id, url, extra = {}) => ({ id, url, index: id, pinned: false, active: false, ...extra });
		globalThis.chrome = {
			tabs: {
				query: async () => [
					tab(1, "https://a.com/"),
					tab(2, "https://a.com/", { active: true }),
					tab(3, "https://a.com/"),
					tab(4, "https://b.com/"),
					tab(5, "https://b.com/", { pinned: true }),
					tab(6, "https://b.com/"),
					tab(7, "chrome://newtab"),
					tab(8, "chrome://newtab"),
				],
			},
		};
		jest.resetModules();
		const { findDuplicateTabs } = await import("../lib/tabs.js");
		expect((await findDuplicateTabs()).sort()).toEqual([1, 3, 4, 6]);
	});
});
