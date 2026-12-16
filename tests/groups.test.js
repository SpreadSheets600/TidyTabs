import { describe, it, expect } from "@jest/globals";
import { normalizeGroups } from "../lib/groups.js";

describe("normalizeGroups", () => {
	const tabs = [{ id: 1 }, { id: 2 }, { id: 3 }];
	it("drops unknown ids, dedupes, and rescues missing tabs", () => {
		const r = normalizeGroups({ groups: [{ label: "A", tabIds: [1, 99, 1] }, { label: "Empty", tabIds: [42] }] }, tabs);
		expect(r.groups).toEqual([
			{ label: "A", tabIds: [1] },
			{ label: "Other", tabIds: [2, 3] },
		]);
	});
	it("reuses an existing Other group", () => {
		const r = normalizeGroups({ groups: [{ label: "Other", tabIds: [1] }] }, tabs);
		expect(r.groups).toEqual([{ label: "Other", tabIds: [1, 2, 3] }]);
	});
});
