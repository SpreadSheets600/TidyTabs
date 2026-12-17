import { describe, it, expect, jest } from "@jest/globals";

describe("embedTexts cache", () => {
	it("embeds each text once, then serves it from storage", async () => {
		const calls = [];
		const extractor = async (texts) => {
			calls.push(texts);
			return { tolist: () => texts.map((t) => [t.length, 1]) };
		};
		jest.resetModules();
		jest.doMock("@huggingface/transformers", () => ({
			pipeline: async () => extractor,
			env: { backends: { onnx: { wasm: {} } } },
		}));
		let stored = {};
		globalThis.chrome = {
			runtime: { getURL: (p) => p },
			storage: { local: { get: async () => stored, set: async (o) => Object.assign(stored, o) } },
		};
		const { embedTexts } = await import("../lib/embed.js");
		expect(await embedTexts(["aa", "bbb", "aa"])).toEqual([[2, 1], [3, 1], [2, 1]]);
		await embedTexts(["aa", "cccc"]);
		expect(calls).toEqual([["aa", "bbb"], ["cccc"]]);

		jest.resetModules();
		const fresh = await import("../lib/embed.js");
		await fresh.embedTexts(["bbb"]);
		expect(calls).toHaveLength(2);
	});
});
