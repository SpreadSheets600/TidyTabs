import { describe, it, expect } from "@jest/globals";
import { groupTabsBuiltin, siteName, preprocessTitle, keywords } from "../lib/builtin.js";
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

describe("builtin grouping", () => {
	const tabs = [
		t(1, "Goa beach resorts", "booking.com/goa"),
		t(2, "Things to do in Goa", "tripadvisor.in/goa"),
		t(3, "Best laptop 2026", "theverge.com/laptops"),
		t(4, "Laptop deals", "amazon.in/laptops"),
		t(5, "Quarterly tax guide", "irs.gov/forms"),
	];
	const of = (groups, id) => groups.find((g) => g.tabIds.includes(id));

	it("clusters tabs with close titles, covers every tab once, and parks strays in Other", async () => {
		const { groups } = await groupTabsBuiltin(tabs, { embed });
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
		const { groups } = await groupTabsBuiltin(tabs, { embed, name });
		expect(of(groups, 1).label).toBe("Goa Trip");
		expect(of(groups, 3).label).toBe("Laptop");
		expect(seen[0].words[0]).toBe("goa");
	});

	it("moves a tab left out of every group into the group holding its closest match", async () => {
		const vectors = { notes: [1, 0, 0], video: [0.7, 0, -0.714], slides: [0.5, 0, 0.866], other: [0, 1, 0] };
		const spaced = async (texts) => texts.map((x) => vectors[x]);
		const loose = [t(1, "notes", "a.com"), t(2, "video", "b.com"), t(3, "slides", "c.com"), t(4, "other", "d.com")];
		const { groups } = await groupTabsBuiltin(loose, { embed: spaced });
		expect(groups.map((g) => g.tabIds)).toEqual([[1, 2, 3], [4]]);
	});

	it("groups leftover tabs from one site under the site, and leaves a lone tab in Other", async () => {
		const vectors = { goa: [1, 0, 0, 0], feed: [0, 1, 0, 0], release: [0, 0, 1, 0], tax: [0, 0, 0, 1] };
		const apart = async (texts) => texts.map((x) => vectors[Object.keys(vectors).find((w) => x.toLowerCase().includes(w))]);
		const strays = [t(1, "Goa beach", "booking.com"), t(2, "Goa food", "zomato.com"), t(3, "Feed", "github.com/"), t(4, "Release notes", "github.com/x/y/releases"), t(5, "Quarterly tax guide", "irs.gov")];
		const { groups } = await groupTabsBuiltin(strays, { embed: apart });
		expect(groups.map((g) => [g.label, g.tabIds])).toEqual([
			["Goa", [1, 2]],
			["Github", [3, 4]],
			["Other", [5]],
		]);
	});

	it("groups by site without the models", async () => {
		const { groups, debug } = await groupTabsBuiltin([t(1, "A", "github.com/a"), t(2, "B", "github.com/b"), t(3, "C", "example.org")]);
		expect(groups).toEqual([
			{ label: "Github", tabIds: [1, 2] },
			{ label: "Other", tabIds: [3] },
		]);
		expect(debug.method).toMatch(/by site/);
	});

	it("honours the smallest and largest group size, and keeps labels unique", async () => {
		const many = [1, 2, 3, 4, 5].map((id) => t(id, `Goa page ${id}`, `site${id}.com`));
		const { groups } = await groupTabsBuiltin(many, { embed, maxSize: 2 });
		expect(groups.map((g) => g.tabIds.length)).toEqual([2, 2, 1]);
		expect(new Set(groups.map((g) => g.label)).size).toBe(3);
		const strict = await groupTabsBuiltin(tabs, { embed, minSize: 3 });
		expect(strict.groups.map((g) => g.label)).toEqual(["Other"]);
	});

	it("adds a new tab to an open named group in its window, and the group keeps its name", async () => {
		const existing = [{ groupId: 7, label: "Trip", tabs: [t(20, "Goa beach resorts", "booking.com/goa"), t(21, "Goa shacks", "tripadvisor.in/goa")] }];
		const fresh = [t(10, "Goa food guide", "lonelyplanet.com/goa"), t(11, "Goa nightlife", "roughguides.com/goa", { windowId: 2 }), t(12, "Quarterly tax guide", "irs.gov/forms")];
		const { groups } = await groupTabsBuiltin(fresh, { embed, existing });
		expect(groups.find((g) => g.groupId === 7)).toEqual({ label: "Trip", groupId: 7, tabIds: [10] });
	});

	it("brings back a remembered group from any window, only when enough tabs fit it", async () => {
		const existing = [{ label: "Trip", tabs: [t(-1, "Goa beach resorts", "booking.com/goa"), t(-2, "Goa shacks", "tripadvisor.in/goa")] }];
		const goa = [t(10, "Goa food guide", "lonelyplanet.com/goa"), t(11, "Goa nightlife", "makemytrip.com/goa", { windowId: 2 }), t(12, "Quarterly tax guide", "irs.gov/forms")];
		const back = await groupTabsBuiltin(goa, { embed, existing });
		expect(back.groups[0]).toEqual({ label: "Trip", groupId: undefined, tabIds: [10, 11] });
		const one = await groupTabsBuiltin([goa[0], goa[2]], { embed, existing });
		expect(one.groups.find((g) => g.label === "Trip")).toBeUndefined();
	});

	it("puts a tab back in the group you put it in, and otherwise lets it follow its closest match", async () => {
		const vectors = { notes: [1, 0, 0], issues: [0.8, 0.6, 0], pulls: [0.8, 0.6, 0], other: [0, 0, 1] };
		const own = async (texts) => texts.map((x) => vectors[Object.keys(vectors).find((w) => x.toLowerCase().includes(w))]);
		const existing = [{ label: "Project", tabs: [t(-1, "notes", "a.com/notes"), t(-2, "other", "b.com/kept")] }];
		const fresh = [t(1, "issues", "c.com/issues"), t(2, "pulls", "c.com/pulls"), t(3, "other", "b.com/kept"), t(4, "other", "d.com/x")];
		const { groups } = await groupTabsBuiltin(fresh, { embed: own, existing });
		// 3 was in the group before; 1 and 2 are closest to each other, so they form their own group.
		expect(groups.find((g) => g.label === "Project").tabIds).toContain(3);
		expect(groups.find((g) => g.tabIds.includes(1)).tabIds).toEqual([1, 2]);
	});

	it("only suggests tabs for existing groups when suggestOnly is set", async () => {
		const existing = [{ groupId: 7, label: "Trip", tabs: [t(20, "Goa beach resorts", "booking.com/goa")] }];
		const fresh = [t(10, "Goa food guide", "lonelyplanet.com/goa"), t(11, "Best laptop 2026", "theverge.com/laptops"), t(12, "Laptop deals", "amazon.in/laptops")];
		const { groups } = await groupTabsBuiltin(fresh, { embed, existing, suggestOnly: true });
		expect(groups).toEqual([{ label: "Trip", groupId: 7, tabIds: [10] }]);
	});

	it("leaves out a description that several tabs share", async () => {
		const texts = [];
		const spy = async (list) => (texts.push(...list), embed(list));
		const boiler = { description: "Meet Gemini, an AI assistant" };
		await groupTabsBuiltin([t(1, "Chat one", "gemini.google.com/a", { meta: boiler }), t(2, "Chat two", "gemini.google.com/b", { meta: boiler }), t(3, "Goa", "x.com", { meta: { description: "beach guide" } })], { embed: spy });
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
