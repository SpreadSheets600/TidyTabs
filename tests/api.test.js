import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { API_SERVICES, callApi, normalizeApiUrl } from "../lib/api.js";

describe("normalizeApiUrl", () => {
	it("defaults to https and accepts a pasted endpoint", () => {
		expect(normalizeApiUrl("api.openai.com")).toBe("https://api.openai.com/v1");
		expect(normalizeApiUrl("https://openrouter.ai/api/v1/chat/completions")).toBe("https://openrouter.ai/api/v1");
	});
	it("refuses plain http except to this machine", () => {
		expect(normalizeApiUrl("http://api.example.com/v1")).toBe("");
		expect(normalizeApiUrl("http://localhost:4000")).toBe("http://localhost:4000/v1");
	});
});

describe("callApi", () => {
	const content = '{"groups":[{"label":"Dev","tabIds":[1]}]}';
	beforeEach(() => {
		global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });
	});
	const call = async (baseUrl) => {
		await callApi({ baseUrl, apiKey: "k", model: "m" }, "p");
		const [url, init] = fetch.mock.calls[0];
		return { url, headers: init.headers, body: JSON.parse(init.body) };
	};

	it("sends Claude only model and messages, with the browser header", async () => {
		const { url, headers, body } = await call(API_SERVICES.anthropic.url);
		expect(url).toBe("https://api.anthropic.com/v1/chat/completions");
		expect(headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
		expect(Object.keys(body)).toEqual(["model", "messages"]);
	});

	it("keeps JSON mode for OpenRouter", async () => {
		const { headers, body } = await call(API_SERVICES.openrouter.url);
		expect(body.response_format).toEqual({ type: "json_object" });
		expect(headers["anthropic-dangerous-direct-browser-access"]).toBeUndefined();
	});

	it("retries server errors, then reports the host", async () => {
		fetch.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
		await expect(callApi({ baseUrl: "https://x.test/v1", apiKey: "k", model: "m" }, "p")).rejects.toThrow(/x\.test: 503/);
		expect(fetch).toHaveBeenCalledTimes(3);
	});
});
