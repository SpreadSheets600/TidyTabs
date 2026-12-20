import { describe, it, expect } from "@jest/globals";
import { groupTabs, siteName, preprocessTitle, keywords } from "../lib/engine.js";
import { isGibberish } from "../lib/engine.js";
import { topicPrompt, cleanName } from "../lib/models.js";
import { isProviderConfigured } from "../lib/storage.js";

const t = (id, title, url, extra = {}) => ({ id, title, url: `https://${url}`, domain: url.split("/")[0], windowId: 1, ...extra });

// A fake embedding model: each text maps to the vector of the first topic word it contains.
const TOPICS = { goa: [1, 0, 0], laptop: [0, 1, 0], tax: [0, 0, 1], trip: [0.9, 0.1, 0] };
const embed = async (texts) =>
	texts.map((text) => {
		const word = Object.keys(TOPICS).find((w) => text.toLowerCase().includes(w));
		return word ? TOPICS[word] : [0.577, 0.577, 0.577];
	});

describe("layered grouping", () => {
	const tabs = [
		t(1, "Goa beach resorts", "booking.com/goa"),
		t(2, "Things to do in Goa", "tripadvisor.in/goa"),
		t(3, "Best laptop 2026", "theverge.com/laptops"),
		t(4, "Laptop deals", "amazon.in/laptops"),
		t(5, "Quarterly tax guide", "irs.gov/forms"),
	];
	const of = (groups, id) => groups.find((g) => g.tabIds.includes(id));

	it("clusters tabs with close titles, covers every tab once, and parks strays in Other", async () => {
		const { groups } = await groupTabs(tabs, { embed });
		expect(groups.flatMap((g) => g.tabIds).sort()).toEqual([1, 2, 3, 4, 5]);
		expect(of(groups, 1)).toBe(of(groups, 2));
		expect(of(groups, 3)).toBe(of(groups, 4));
		expect(of(groups, 1)).not.toBe(of(groups, 3));
		expect(of(groups, 5).label).toBe("Other");
	});

	it("names groups with the topic model, falling back to the top keyword", async () => {
		const seen = [];
		const name = async (words, titles) => {
			seen.push({ words, titles });
			return titles[0].includes("Goa") ? "Goa Trip" : "";
		};
		const { groups } = await groupTabs(tabs, { embed, name });
		expect(of(groups, 1).label).toBe("Goa Trip");
		expect(of(groups, 3).label).toBe("Laptop");
		expect(seen[0].words[0]).toBe("goa");
	});

	it("leaves tabs that only share a site, and nothing else, in Other sorted by site", async () => {
		const vectors = { goa: [1, 0, 0, 0], feed: [0, 1, 0, 0], release: [0, 0, 1, 0], tax: [0, 0, 0, 1] };
		const apart = async (texts) => texts.map((x) => vectors[Object.keys(vectors).find((w) => x.toLowerCase().includes(w))] || [0.5, 0.5, 0.5, 0.5]);
		const strays = [t(1, "Goa beach", "booking.com"), t(2, "Goa food", "zomato.com"), t(3, "Feed", "github.com/"), t(4, "Release notes", "github.com/x/y/releases"), t(5, "Quarterly tax guide", "irs.gov")];
		const { groups } = await groupTabs(strays, { embed: apart });
		expect(groups.map((g) => [g.label, g.tabIds])).toEqual([
			["Goa", [1, 2]],
			["Other", [3, 4, 5]],
		]);
	});

	it("groups by site without the models", async () => {
		const { groups, debug } = await groupTabs([t(1, "A", "github.com/a"), t(2, "B", "github.com/b"), t(3, "C", "example.org")]);
		expect(groups).toEqual([
			{ label: "Github", tabIds: [1, 2] },
			{ label: "Other", tabIds: [3] },
		]);
		expect(debug.method).toMatch(/by site/);
	});

	it("honours the smallest and largest group size, and keeps labels unique", async () => {
		const many = [1, 2, 3, 4, 5].map((id) => t(id, `Goa page ${id}`, `site${id}.com`)).concat([6, 7, 8].map((id) => t(id, `Tax page ${id}`, `site${id}.com`)));
		const { groups } = await groupTabs(many, { embed, maxSize: 2 });
		expect(groups.every((g) => g.tabIds.length <= 2)).toBe(true);
		expect(groups.flatMap((g) => g.tabIds).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(new Set(groups.map((g) => g.label)).size).toBe(groups.length);
		const strict = await groupTabs(tabs, { embed, minSize: 3 });
		expect(strict.groups.map((g) => g.label)).toEqual(["Other"]);
	});

	it("merges topic clusters from different sites and categories into one group", async () => {
		// docs.google.com is Docs and youtube.com is Video, but both pages are about Goa.
		const mixed = [t(1, "Goa notes", "docs.google.com/d/1"), t(2, "Goa trip video", "youtube.com/watch"), t(3, "Laptop review", "youtube.com/watch2"), t(4, "Laptop deals", "amazon.in/l")];
		const { groups, debug } = await groupTabs(mixed, { embed });
		expect(groups.map((g) => g.tabIds)).toEqual([[1, 2], [3, 4]]);
		expect(debug.tabs.map((x) => x.category)).toEqual(["Docs", "Video", "Video", "Shopping"]);
	});

	it("ties a site to a repository that carries the site's name", async () => {
		const tabs = [
			t(1, "Markverse - Rust editor", "markverse.cc"),
			t(2, "markverse-app/markverse: native editor", "github.com/markverse-app/markverse"),
			t(3, "Markverse docs comparison", "markverse.cc/docs/comparison"),
			t(4, "Awesome Rust editor", "github.com/zed-industries/awesome-rust"),
			t(5, "Rust editor list", "github.com/someone/editors"),
		];
		const { groups } = await groupTabs(tabs, { embed: async (texts) => texts.map(() => [0.577, 0.577, 0.577]) });
		const of = (id) => groups.find((g) => g.tabIds.includes(id));
		expect(of(1)).toBe(of(2));
		expect(of(1)).toBe(of(3));
	});

	it("does not treat two apps on one domain as the same site", async () => {
		const sameDomain = [t(1, "Goa notes", "docs.google.com/d/1"), t(2, "Inbox", "mail.google.com/mail")];
		const { debug } = await groupTabs(sameDomain, { embed });
		expect(debug.tabs.map((x) => x.category)).toEqual(["Docs", "Mail"]);
	});

	it("falls back to the top keyword when the topic model's name is gibberish", async () => {
		const sameSite = [t(1, "Goa page one", "example.org/a"), t(2, "Goa page two", "example.org/b"), t(3, "Tax form", "irs.gov/a"), t(4, "Tax rules", "irs.gov/b")];
		const { groups } = await groupTabs(sameSite, { embed, name: async () => "xzqvk" });
		expect(groups.find((g) => g.tabIds.includes(1)).label).toBe("Goa");
	});

	it("names tabs of one repository after it and sorts Other by domain", async () => {
		const repo = [t(1, "Issues", "github.com/me/app/issues"), t(2, "Pulls", "github.com/me/app/pulls"), t(3, "zeta", "z.com"), t(4, "alpha", "a.com")];
		const { groups } = await groupTabs(repo, { embed: async (x) => x.map((_, i) => [0, 1, 2, 3].map((d) => Number(d === i))) });
		expect(groups).toEqual([{ label: "App", tabIds: [1, 2] }, { label: "Other", tabIds: [4, 3] }]);
	});

	it("leaves out a description that several tabs share", async () => {
		const texts = [];
		const spy = async (list) => (texts.push(...list), embed(list));
		const boiler = { description: "Meet Gemini, an AI assistant" };
		await groupTabs([t(1, "Chat one", "gemini.google.com/a", { meta: boiler }), t(2, "Chat two", "gemini.google.com/b", { meta: boiler }), t(3, "Goa", "x.com", { meta: { description: "beach guide" } })], { embed: spy });
		expect(texts).toEqual(["Chat one", "Chat two", "Goa beach guide"]);
	});
});

describe("helpers", () => {
	it("drops a short site name after the last separator, as Firefox does", () => {
		expect(preprocessTitle("Mozilla/smart-tab-topic - Google Search")).toBe("Mozilla/smart-tab-topic");
		expect(preprocessTitle("Workers & Pages | SpreadSheets600 | Cloudflare")).toBe("Workers & Pages SpreadSheets600");
		expect(preprocessTitle("Home | A very long site name for testing")).toBe("Home | A very long site name for testing");
		expect(preprocessTitle("Hi - YouTube")).toBe("Hi - YouTube");
	});

	it("picks keywords distinctive to the group", () => {
		expect(keywords(["Goa beach resorts", "Goa beach shacks"], ["Beach volleyball rules"])).toEqual(["goa", "beach", "resorts"]);
	});

	it("builds Firefox's topic prompt and cleans the name", () => {
		expect(topicPrompt(["goa", "beach"], ["A", "B"])).toBe("Topic from keywords: goa, beach. titles: \nA \nB");
		expect(cleanName(" Goa Goa Travel ")).toBe("Goa");
		expect(cleanName("Game Games")).toBe("Game");
		expect(cleanName("None")).toBe("");
	});

	it("reads site names", () => {
		expect(siteName("www.bbc.co.uk")).toBe("bbc");
		expect(siteName("mail.google.com")).toBe("google");
	});

	it("builtin needs no setup", () => {
		expect(isProviderConfigured({ provider: "builtin" })).toBe(true);
		expect(isProviderConfigured({ provider: "local", localBaseUrl: "http://x", localModel: "" })).toBe(false);
	});
});

describe("isGibberish", () => {
	it("accepts short real names and rejects babble", () => {
		expect(["Goa Trip", "C++ Notes", "React"].some(isGibberish)).toBe(false);
		expect(["", "xz", "xzqvk", "a b c d e", "!!??", "x".repeat(40)].every(isGibberish)).toBe(true);
	});
});
