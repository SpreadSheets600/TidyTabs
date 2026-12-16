import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { normalizeBaseUrl, compactTabData, callLocal, listLocalModels } from "../lib/local.js";

describe("normalizeBaseUrl", () => {
	it("adds /v1 to bare origins", () => {
		expect(normalizeBaseUrl("http://localhost:11434")).toBe("http://localhost:11434/v1");
		expect(normalizeBaseUrl("localhost:1234/")).toBe("http://localhost:1234/v1");
	});
	it("keeps explicit paths", () => {
		expect(normalizeBaseUrl("http://localhost:1234/v1/")).toBe("http://localhost:1234/v1");
	});
	it("rejects junk", () => {
		expect(normalizeBaseUrl("")).toBe("");
		expect(normalizeBaseUrl("http://")).toBe("");
	});
});

describe("compactTabData", () => {
	it("trims titles and urls", () => {
		const [t] = compactTabData([{ id: 1, title: "x".repeat(200), url: "https://github.com/a/b/pull/12/files?q=1", domain: "github.com" }]);
		expect(t.title.length).toBe(80);
		expect(t.url).toBe("github.com/a/b/pull/12");
	});
});

describe("callLocal", () => {
	beforeEach(() => {
		global.fetch = jest.fn();
	});
	const ok = (content) => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });

	it("parses fenced JSON and omits response_format", async () => {
		fetch.mockResolvedValue(ok('```json\n{"groups":[{"label":"Dev","tabIds":[1]}]}\n```'));
		const r = await callLocal("http://localhost:11434", "qwen2.5:3b", "p");
		expect(r.groups[0].label).toBe("Dev");
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe("http://localhost:11434/v1/chat/completions");
		expect(JSON.parse(init.body).response_format).toBeUndefined();
	});

	it("retries once on bad JSON then fails clearly", async () => {
		fetch.mockResolvedValue(ok("sorry I cannot"));
		await expect(callLocal("http://localhost:1234", "m", "p")).rejects.toThrow(/valid JSON/);
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it("explains unreachable server", async () => {
		fetch.mockRejectedValue(new TypeError("Failed to fetch"));
		await expect(callLocal("http://localhost:11434", "m", "p")).rejects.toThrow(/OLLAMA_ORIGINS/);
	});

	it("explains 403", async () => {
		fetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) });
		await expect(callLocal("http://localhost:11434", "m", "p")).rejects.toThrow(/403/);
	});

	it("requires a model", async () => {
		await expect(callLocal("http://localhost:11434", "", "p")).rejects.toThrow(/model/);
	});

	it("lists models", async () => {
		fetch.mockResolvedValue({ ok: true, json: async () => ({ data: [{ id: "a" }, { id: "b" }] }) });
		expect(await listLocalModels("http://localhost:1234")).toEqual(["a", "b"]);
	});
});
