import { describe, it, expect, jest } from "@jest/globals";

describe("getSettings provider default", () => {
	const load = async (settings) => {
		globalThis.chrome = { storage: { local: { get: async () => ({ settings }) } } };
		jest.resetModules();
		return (await import("../lib/storage.js")).getSettings();
	};
	it("defaults new installs to local", async () => {
		expect((await load(undefined)).provider).toBe("local");
	});
	it("keeps existing OpenRouter users on OpenRouter", async () => {
		expect((await load({ apiKey: "k" })).provider).toBe("openrouter");
	});
	it("respects an explicit choice", async () => {
		expect((await load({ apiKey: "k", provider: "builtin" })).provider).toBe("builtin");
	});
});
