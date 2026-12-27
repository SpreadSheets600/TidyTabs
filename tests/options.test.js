import { describe, it, expect, jest } from "@jest/globals";
import { readFileSync } from "node:fs";

jest.mock("../lib/embed.js", () => ({ MODEL: "", isModelDownloaded: async () => false, downloadModel: async () => {} }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const $ = (id) => document.getElementById(id);
const change = (id, value) => {
	$(id).value = value;
	$(id).dispatchEvent(new Event("change"));
};

describe("API key settings", () => {
	it("keeps a saved key with its own URL and saves a new service after asking for access", async () => {
		let settings = { provider: "openrouter", apiKey: "sk-or-saved" };
		const request = jest.fn(async () => true);
		globalThis.chrome = {
			runtime: { getManifest: () => ({ version: "0" }) },
			permissions: { request, contains: async () => false },
			storage: { local: { get: async () => ({ settings }), set: async (v) => (settings = v.settings ?? settings) } },
		};
		globalThis.IntersectionObserver = class {
			observe() {}
		};
		document.documentElement.innerHTML = readFileSync("options.html", "utf-8");
		await import("../options.js");
		document.dispatchEvent(new Event("DOMContentLoaded"));
		await settle();

		expect($("apiKeyInput").value).toBe("sk-or-saved");

		change("apiServiceSelect", "anthropic");
		expect($("apiUrlInput").value).toBe("https://api.anthropic.com/v1");
		expect($("apiKeyInput").value).toBe("");

		change("apiServiceSelect", "openrouter");
		expect($("apiKeyInput").value).toBe("sk-or-saved");

		change("apiUrlInput", "api.example.com");
		expect($("apiKeyInput").value).toBe("");
		expect($("apiServiceSelect").value).toBe("");

		$("apiKeyInput").value = "sk-new";
		$("modelInput").value = "some-model";
		$("saveApiKeyBtn").click();
		await settle();

		expect(request).toHaveBeenCalledWith({ origins: ["https://api.example.com/*"] });
		expect(settings).toMatchObject({ apiBaseUrl: "https://api.example.com/v1", apiKey: "sk-new", selectedModel: "some-model" });
	});
});
