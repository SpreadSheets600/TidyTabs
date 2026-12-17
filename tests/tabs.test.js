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
