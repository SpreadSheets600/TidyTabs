import { describe, it, expect, jest } from "@jest/globals";

describe("page detail cache", () => {
	it("falls back to details remembered from an earlier read", async () => {
		const stored = {};
		const live = { description: "A tidy page" };
		let readable = true;
		globalThis.chrome = {
			storage: { local: { get: async () => stored, set: async (o) => Object.assign(stored, o), remove: async () => {} } },
			scripting: { executeScript: async () => (readable ? [{ result: live }] : Promise.reject(new Error("tab is discarded"))) },
		};
		jest.resetModules();
		const { collectPageMeta } = await import("../lib/pagemeta.js");

		const first = [{ id: 1, url: "https://a.com/x?token=secret#h" }];
		await collectPageMeta(first);
		expect(first[0].meta).toEqual(live);
		expect(Object.keys(Object.fromEntries(stored.pageCache))).toEqual(["https://a.com/x"]);

		readable = false;
		const later = [{ id: 1, url: "https://a.com/x?other=1" }, { id: 2, url: "https://b.com/" }];
		await collectPageMeta(later);
		expect(later[0].meta).toEqual(live);
		expect(later[1].meta).toBeUndefined();
		expect(later[1].metaError).toBe("tab is discarded");
	});
});
