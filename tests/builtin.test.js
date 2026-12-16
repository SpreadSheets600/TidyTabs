import { describe, it, expect } from "@jest/globals";
import { groupTabsBuiltin, siteName, tokenize } from "../lib/builtin.js";
import { isProviderConfigured } from "../lib/storage.js";

describe("builtin grouping", () => {
	const t = (id, title, url) => ({ id, title, url: `https://${url}`, domain: url.split("/")[0] });
	const tabs = [
		t(1, "Best laptops 2026", "theverge.com/laptops"),
		t(2, "MacBook Air M4 review", "theverge.com/macbook-air-m4"),
		t(3, "Dell XPS vs MacBook Air laptop", "rtings.com/compare"),
		t(4, "Flights Kolkata to Goa", "google.com/flights"),
		t(5, "Goa beach resorts", "booking.com/goa"),
		t(6, "Things to do in Goa", "tripadvisor.in/goa"),
		t(7, "Random page", "example.org/"),
	];

	it("groups related tabs, covers every tab once, and parks strays in Other", async () => {
		const { groups } = await groupTabsBuiltin(tabs);
		const all = groups.flatMap((g) => g.tabIds).sort();
		expect(all).toEqual([1, 2, 3, 4, 5, 6, 7]);
		const of = (id) => groups.find((g) => g.tabIds.includes(id));
		expect(of(1)).toBe(of(2));
		expect(of(5)).toBe(of(6));
		expect(of(1)).not.toBe(of(5));
		expect(of(7).label).toBe("Other");
	});

	it("never exceeds 10 groups plus Other and has unique labels", async () => {
		const many = Array.from({ length: 60 }, (_, i) => t(i + 1, `topic${i % 20} word${i % 20} page`, `site${i % 20}.com/x`));
		const { groups } = await groupTabsBuiltin(many);
		expect(groups.filter((g) => g.label !== "Other").length).toBeLessThanOrEqual(10);
		expect(new Set(groups.map((g) => g.label)).size).toBe(groups.length);
	});

	it("accepts a custom embedder", async () => {
		const embed = async (texts) => texts.map((x) => (/goa/i.test(x) ? [1, 0] : [0, 1]));
		const { groups } = await groupTabsBuiltin(tabs, { embed });
		expect(groups.flatMap((g) => g.tabIds).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(groups.find((g) => g.tabIds.includes(5)).tabIds).toEqual(expect.arrayContaining([4, 5, 6]));
	});

	it("helpers", () => {
		expect(siteName("www.bbc.co.uk")).toBe("bbc");
		expect(siteName("mail.google.com")).toBe("google");
		expect(tokenize("The 2026 Laptops - Review")).toEqual(["laptop", "review"]);
	});

	it("builtin needs no setup", () => {
		expect(isProviderConfigured({ provider: "builtin" })).toBe(true);
		expect(isProviderConfigured({ provider: "local", localBaseUrl: "http://x", localModel: "" })).toBe(false);
		expect(isProviderConfigured({ provider: "openrouter", apiKey: "" })).toBe(false);
	});
});
