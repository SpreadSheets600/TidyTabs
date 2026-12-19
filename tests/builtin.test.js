import { describe, it, expect } from "@jest/globals";
import { groupTabsBuiltin, siteName, stripCommonWords, tokenize } from "../lib/builtin.js";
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

	it("names groups with the topic model, and keeps the rule-based label when it has no name", async () => {
		const seen = [];
		const name = async (keywords, titles) => {
			seen.push(titles);
			return titles.some((x) => x.includes("Goa")) ? "Goa Trip" : "";
		};
		const { groups } = await groupTabsBuiltin(tabs, { name });
		const label = (id) => groups.find((g) => g.tabIds.includes(id)).label;
		expect(label(5)).toBe("Goa Trip");
		expect(label(1)).not.toBe("Goa Trip");
		expect(label(7)).toBe("Other");
		expect(seen.every((titles) => titles.length >= 2)).toBe(true);
	});

	it("ignores a generic model name and keeps the rule-based label", async () => {
		const { groups } = await groupTabsBuiltin(tabs, { name: async () => "Home" });
		expect(groups.map((g) => g.label)).not.toContain("Home");
	});

	it("keeps a site's shared title words when stripping them would empty a title", async () => {
		const cf = (id, title) => t(id, title, "dash.example.com/p");
		const embedded = [];
		const embed = async (texts) => (embedded.push(...texts), texts.map(() => [1, 0]));
		await groupTabsBuiltin([cf(1, "Workers & Pages | me"), cf(2, "blog-io | Workers & Pages | me"), cf(3, "docs-io | Workers & Pages | me")], { embed });
		expect(embedded.some((text) => /Workers/.test(text))).toBe(true);
	});

	it("names a group of unrelated tabs from one site after the site, not the model", async () => {
		const video = (id, title) => ({ ...t(id, title, "youtube.com/watch"), meta: { siteName: "YouTube" } });
		const { groups } = await groupTabsBuiltin([video(1, "accessing internet with sound only"), video(2, "Can we hit IMMORTAL today")], {
			embed: async (texts) => texts.map(() => [1, 0]),
			name: async () => "Digital",
		});
		expect(groups.map((g) => g.label)).toEqual(["YouTube"]);
	});

	it("has no group cap, and every label is unique", async () => {
		const many = Array.from({ length: 60 }, (_, i) => t(i + 1, `topic${i % 20} word${i % 20} page`, `site${i % 20}.com/x`));
		const { groups } = await groupTabsBuiltin(many);
		expect(groups.filter((g) => g.label !== "Other").length).toBe(20);
		expect(new Set(groups.map((g) => g.label)).size).toBe(groups.length);
	});

	it("keeps a big group together when it is one topic, and splits it when it is two", async () => {
		const onTopic = Array.from({ length: 10 }, (_, i) => t(i + 1, `kubernetes cluster guide part ${i}`, "docs.example.com/k8s"));
		expect((await groupTabsBuiltin(onTopic)).groups).toHaveLength(1);

		const topics = { cat: [1, 0.2, 0.2], dog: [0.2, 1, 0.2], fox: [0.2, 0.2, 1] };
		const embed = async (texts) => texts.map((x) => topics[Object.keys(topics).find((k) => x.includes(k))]);
		const mixed = Object.keys(topics).flatMap((k, n) => Array.from({ length: 4 }, (_, i) => t(n * 4 + i + 1, `${k} ${i}`, `${k}${i}.com/x`)));
		const { groups } = await groupTabsBuiltin(mixed, { embed });
		expect(groups.map((g) => g.tabIds.length)).toEqual([4, 4, 4]);
	});

	it("honours the smallest and largest group size", async () => {
		const same = Array.from({ length: 12 }, (_, i) => t(i + 1, `kubernetes cluster guide part ${i}`, "docs.example.com/k8s"));
		const { groups } = await groupTabsBuiltin(same, { maxSize: 5 });
		expect(groups.every((g) => g.tabIds.length <= 5)).toBe(true);
		expect(groups.flatMap((g) => g.tabIds).sort((a, b) => a - b)).toEqual(same.map((x) => x.id));

		const pair = await groupTabsBuiltin(tabs, { minSize: 3 });
		expect(pair.groups.find((g) => g.tabIds.includes(5)).label).toBe("Other");
		expect(pair.groups.find((g) => g.tabIds.includes(1)).tabIds).toEqual(expect.arrayContaining([1, 2, 3]));
		const strict = await groupTabsBuiltin(tabs, { minSize: 4 });
		expect(strict.groups.map((g) => g.label)).toEqual(["Other"]);
	});

	it("nudges tabs that were opened from each other or sit side by side closer together", async () => {
		const pair = (extra) => [
			{ ...t(1, "alpha", "one.com/a"), windowId: 1, index: 0, ...extra },
			{ ...t(2, "omega", "two.com/b"), windowId: 1, index: extra ? 1 : 5 },
		];
		const base = (await groupTabsBuiltin(pair())).debug.tabs[0].nearest.similarity;
		const related = (await groupTabsBuiltin(pair({ openerTabId: 2 }))).debug.tabs[0].nearest.similarity;
		expect(related).toBeGreaterThan(base);
	});

	it("attaches a leftover tab to a group it nearly matches, unless the group is full", async () => {
		const vectors = { alpha: [1, 0], beta: [1, 0], gamma: [0.32, 0.947] };
		const embed = async (texts) => texts.map((x) => vectors[x]);
		const near = [t(1, "alpha", "a.com"), t(2, "beta", "b.com"), t(3, "gamma", "c.com")];
		const joined = await groupTabsBuiltin(near, { embed });
		expect(joined.groups).toHaveLength(1);
		expect(joined.groups[0].tabIds).toHaveLength(3);
		const full = await groupTabsBuiltin(near, { embed, maxSize: 2 });
		expect(full.groups.find((g) => g.tabIds.includes(3)).label).toBe("Other");
	});

	it("sets the merge threshold from how alike the tabs are, within limits", async () => {
		const same = Array.from({ length: 12 }, (_, i) => t(i + 1, `title${i}`, `site${i}.com`));
		const embed = async (texts) => texts.map(() => [1, 0]);
		expect((await groupTabsBuiltin(same, { embed })).debug.mergeThreshold).toBe(0.35);
		expect((await groupTabsBuiltin(same.slice(0, 5), { embed })).debug.mergeThreshold).toBe(0.25);
	});

	it("adds a new tab to an existing group that fits it and keeps the group's name", async () => {
		const existing = [{ groupId: 7, label: "Trip", tabs: [{ ...t(5, "Goa beach resorts", "booking.com/goa"), windowId: 1 }, { ...t(6, "Goa beach shacks resorts", "tripadvisor.in/goa"), windowId: 1 }] }];
		const fresh = [
			{ ...t(10, "Goa beach resorts deals", "lonelyplanet.com/goa"), windowId: 1 },
			{ ...t(11, "Quarterly tax filing guide", "irs.gov/forms"), windowId: 1 },
			{ ...t(12, "Goa food guide", "lonelyplanet.com/goa-food"), windowId: 2 },
		];
		const { groups, debug } = await groupTabsBuiltin(fresh, { existing });
		const trip = groups.find((g) => g.groupId === 7);
		expect(trip).toEqual({ label: "Trip", groupId: 7, tabIds: [10] });
		expect(groups.flatMap((g) => g.tabIds).sort((a, b) => a - b)).toEqual([10, 11, 12]);
		expect(debug.tabs.map((x) => x.id)).toEqual([10, 11, 12]);
	});

	it("brings back a remembered group from any window, but only when enough tabs fit it", async () => {
		const existing = [{ label: "Trip", tabs: [{ ...t(-1, "Goa beach resorts", "booking.com/goa") }, { ...t(-2, "Goa beach shacks resorts", "tripadvisor.in/goa") }] }];
		const goa = [
			{ ...t(10, "Goa beach resorts deals", "lonelyplanet.com/goa"), windowId: 1 },
			{ ...t(11, "Goa beach resorts cheap", "makemytrip.com/goa"), windowId: 2 },
			{ ...t(12, "Quarterly tax filing guide", "irs.gov/forms"), windowId: 1 },
			{ ...t(13, "Best laptops 2026", "theverge.com/laptops"), windowId: 1 },
			{ ...t(14, "Python asyncio tutorial", "realpython.com/asyncio"), windowId: 1 },
		];
		const back = await groupTabsBuiltin(goa, { existing });
		expect(back.groups[0]).toEqual({ label: "Trip", groupId: undefined, tabIds: [10, 11] });
		const one = await groupTabsBuiltin([goa[0], ...goa.slice(2)], { existing });
		expect(one.groups.find((g) => g.label === "Trip")).toBeUndefined();
	});

	it("only suggests tabs for existing groups when suggestOnly is set", async () => {
		const existing = [{ groupId: 7, label: "Trip", tabs: [{ ...t(5, "Goa beach resorts", "booking.com/goa"), windowId: 1 }, { ...t(6, "Goa beach shacks resorts", "tripadvisor.in/goa"), windowId: 1 }] }];
		const fresh = [
			{ ...t(10, "Goa beach resorts deals", "lonelyplanet.com/goa"), windowId: 1 },
			{ ...t(11, "Best laptops 2026", "theverge.com/laptops"), windowId: 1 },
			{ ...t(12, "MacBook Air laptops review", "theverge.com/macbook"), windowId: 1 },
		];
		const { groups } = await groupTabsBuiltin(fresh, { existing, suggestOnly: true });
		expect(groups).toEqual([{ label: "Trip", groupId: 7, tabIds: [10] }]);
	});

	it("uses page metadata to group tabs whose titles say nothing", async () => {
		const page = (id, title, domain, description) => ({ ...t(id, title, `${domain}/app`), meta: { description } });
		const withMeta = [
			page(1, "Overview", "stripe.com", "manage payments invoices subscriptions"),
			page(2, "Home", "chargebee.com", "billing payments invoices subscriptions"),
			page(3, "Panel", "grafana.com", "metrics monitoring alerts observability"),
			page(4, "Start", "datadoghq.com", "monitoring metrics alerts observability"),
		];
		const { groups } = await groupTabsBuiltin(withMeta);
		const of = (id) => groups.find((g) => g.tabIds.includes(id));
		expect(of(1)).toBe(of(2));
		expect(of(3)).toBe(of(4));
		expect(of(1)).not.toBe(of(3));
	});

	it("names a group after the phrase its titles share and explains itself in debug", async () => {
		const { groups, debug } = await groupTabsBuiltin(tabs);
		expect(groups.find((g) => g.tabIds.includes(5)).label).toBe("Goa");
		const goa = debug.groups.find((g) => g.tabIds.includes(5));
		expect(goa.labelSource).toBe("shared phrase");
		expect(debug.tabs).toHaveLength(tabs.length);
	});

	it("accepts a custom embedder", async () => {
		const embed = async (texts) => texts.map((x) => (/goa/i.test(x) ? [1, 0] : [0, 1]));
		const { groups } = await groupTabsBuiltin(tabs, { embed });
		expect(groups.flatMap((g) => g.tabIds).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(groups.find((g) => g.tabIds.includes(5)).tabIds).toEqual(expect.arrayContaining([4, 5, 6]));
	});

	it("splits one site into its projects and names groups after them", async () => {
		const repo = (id, title, path) => t(id, `${title} · me`, `github.com/me/${path}`);
		const gh = [
			repo(1, "feat: faster autocomplete", "typeahead/pull/1"),
			repo(2, "feat: dark settings window", "typeahead/pull/2"),
			repo(3, "Pull requests", "typeahead/pulls"),
			repo(4, "Lab 1 linked lists", "dsa-programs/blob/lab1"),
			repo(5, "Lab 2 binary trees", "dsa-programs/blob/lab2"),
			repo(6, "Issues", "dsa-programs/issues"),
		];
		const { groups } = await groupTabsBuiltin(gh);
		const of = (id) => groups.find((g) => g.tabIds.includes(id));
		expect(of(1)).toBe(of(3));
		expect(of(4)).toBe(of(6));
		expect(of(1)).not.toBe(of(4));
		expect(of(1).label).toBe("Typeahead");
	});

	it("ignores boilerplate repeated across a site when naming groups", async () => {
		const boiler = { keywords: "video, sharing, camera phone, video phone, free, upload", description: "Enjoy the videos and music you love" };
		const yt = (id, title) => ({ ...t(id, title, `youtube.com/watch?v=${id}`), meta: boiler });
		const { groups } = await groupTabsBuiltin([yt(1, "VCT LCQ watchparty"), yt(2, "VCT LCQ highlights")]);
		expect(groups).toHaveLength(1);
		expect(groups[0].label).not.toMatch(/phone|video/i);
	});

	it("names a group after its site when titles share no word", async () => {
		const { groups } = await groupTabsBuiltin([t(1, "(12) VCT LCQ watchparty HO JAE", "youtube.com/watch"), t(2, "(12) Winning Every Valorant Game", "youtube.com/watch")], { embed: async (texts) => texts.map(() => [1, 0]) });
		expect(groups.map((g) => g.label)).toEqual(["Youtube"]);
	});

	it("does not treat mail URLs as projects and ignores site names in titles", async () => {
		const mail = [
			t(1, "Inbox (3) - Gmail", "mail.google.com/mail/u/0"),
			t(2, "Inbox (4) - Gmail", "mail.google.com/mail/u/0"),
			t(3, "Invoice 42 - Gmail", "mail.google.com/mail/u/0"),
		];
		const { groups } = await groupTabsBuiltin(mail);
		expect(groups.map((g) => g.label)).not.toContain("U");

		const searches = [t(4, "rust async book - Google Search", "google.com/search"), t(5, "pasta recipe - Google Search", "google.com/search")];
		const { groups: apart } = await groupTabsBuiltin(searches);
		expect(apart).toHaveLength(1);
		expect(apart[0].label).toBe("Google");
	});

	it("groups leftover tabs from one site under the site, and leaves a lone tab in Other", async () => {
		const gh = (id, title, path) => ({ ...t(id, title, `github.com/${path}`), meta: { siteName: "GitHub" } });
		const { groups } = await groupTabsBuiltin([gh(1, "Feed", "feed"), gh(2, "Release v3.5", "a/b"), t(3, "Lone tab", "example.org/x")], { embed: async (texts) => texts.map((x) => (/feed/i.test(x) ? [1, 0] : /release/i.test(x) ? [0, 1] : [-1, 0])) });
		expect(groups.map((g) => g.label).sort()).toEqual(["GitHub", "Other"]);
	});

	it("keeps a project name that is in many titles and addresses, since it is a topic", async () => {
		const embedded = [];
		const embed = async (texts) => (embedded.push(...texts), texts.map(() => [1, 0]));
		const repo = [
			t(1, "Release v3.5 · dev/mechvibes", "github.com/dev/mechvibes/releases"),
			t(2, "Issues · dev/mechvibes", "github.com/dev/mechvibes/issues"),
			t(3, "Mechvibes - Keyboard sounds", "mechvibes.com/"),
			t(4, "Mechvibes docs - Setup", "docs.mechvibes.com/"),
			t(5, "Hello", "example.org/"),
		];
		await groupTabsBuiltin(repo, { embed });
		expect(embedded.filter((x) => /mechvibes/i.test(x)).length).toBeGreaterThanOrEqual(4);
	});

	it("drops a username that is in titles and addresses across sites, but keeps a topic word", async () => {
		const embedded = [];
		const embed = async (texts) => (embedded.push(...texts), texts.map(() => [1, 0]));
		const mine = [
			t(1, "Dashboard | zorbo99", "dash.cloudflare.com/a"),
			t(2, "Home | zorbo99", "zorbo99.xyz/"),
			t(3, "Blog | zorbo99", "blog.zorbo99.xyz/"),
			t(4, "Rust book", "doc.rust-lang.org/b"),
		];
		await groupTabsBuiltin(mine, { embed });
		expect(embedded.some((x) => /zorbo99/.test(x))).toBe(false);
	});

	it("names local files by their file name, not their folder", async () => {
		const file = (id, name) => ({ id, title: `file:///C:/Users/ME/Downloads/${name}`, url: `file:///C:/Users/ME/Downloads/${name}`, domain: "" });
		const { groups, debug } = await groupTabsBuiltin([file(1, "Cooking_Pasta_Recipes.pdf"), file(2, "Cooking_Pasta_Sauce.pdf")]);
		expect(groups.map((g) => g.label)).toEqual(["Cooking Pasta"]);
		expect(JSON.stringify(debug.groups)).not.toMatch(/Users|Downloads/i);
	});

	it("drops words shared by every title on a site so subjects decide the group", async () => {
		const quiz = (id, subject) => t(id, `${subject} Quiz 2 PYQ Practice — Study Hub`, `hub.example.app/exams/${subject.toLowerCase()}-quiz2.html`);
		const mixed = [quiz(1, "Software Testing"), quiz(2, "Deep Learning"), quiz(3, "Cooking Pasta"), t(4, "Software Testing video lecture", "youtube.com/watch"), t(5, "Deep Learning video lecture", "youtube.com/watch2")];
		const { groups } = await groupTabsBuiltin(mixed, { embed: async (texts) => texts.map((x) => [/software/i.test(x) ? 1 : 0, /learning/i.test(x) ? 1 : 0, /pasta/i.test(x) ? 1 : 0]) });
		const of = (id) => groups.find((g) => g.tabIds.includes(id));
		expect(of(1)).toBe(of(4));
		expect(of(2)).toBe(of(5));
		expect(of(1)).not.toBe(of(2));
	});

	it("splits a cluster of two subjects that embeddings score as near-identical", async () => {
		const subject = (id, title, site) => t(id, title, `${site}.com/p${id}`);
		const mixed = [
			subject(1, "Software Testing basics", "a"),
			subject(2, "Software Testing tools", "b"),
			subject(3, "Software Testing exam notes", "c"),
			subject(4, "Software Engineering lectures", "d"),
			subject(5, "Software Engineering exam notes", "e"),
		];
		const { groups } = await groupTabsBuiltin(mixed, { embed: async (texts) => texts.map(() => [1, 0]) });
		const of = (id) => groups.find((g) => g.tabIds.includes(id));
		expect(of(1)).toBe(of(3));
		expect(of(4)).toBe(of(5));
		expect(of(1)).not.toBe(of(4));
	});

	it("names a repeated label after its site, and matches phrases by word root", async () => {
		const embed = async (texts) => texts.map((x) => (/organiz/i.test(x) ? [1, 0] : [0, 1]));
		const { groups } = await groupTabsBuiltin(
			[
				t(1, "AI Tab Organizer for Chrome", "a.com/x"),
				t(2, "Tab organization made simple", "b.com/y"),
				t(3, "Weekly reading list", "c.com/z"),
				t(4, "Weekly cooking list", "d.com/w"),
			],
			{ embed },
		);
		expect(groups.find((g) => g.tabIds.includes(1)).label).toBe("Tab Organizer");
		const twins = [t(1, "Week 5", "drive.google.com/a"), t(2, "Week 7", "drive.google.com/b"), t(3, "Week 5 (b)", "mit.edu/a"), t(4, "Week 7 (b)", "mit.edu/b")];
		const dup = await groupTabsBuiltin(twins, { embed: async (texts) => texts.map((x) => (/\(b\)/.test(x) ? [0, 1] : [1, 0])) });
		expect(dup.groups.map((g) => g.label).sort()).toEqual(["Week", "Week (Mit)"]);
	});

	it("keeps a template word when removing it would leave only numbers", async () => {
		const drive = (id, n) => ({ ...t(id, `Week ${n}.pdf - Google Drive`, `drive.google.com/file/d/id${n}/view`) });
		const { groups } = await groupTabsBuiltin([drive(1, 5), drive(2, 7), drive(3, 8)]);
		expect(groups.map((g) => g.label)).toEqual(["Week"]);
	});

	it("counts a tab open twice once when naming a group", async () => {
		const repo = (id, title) => t(id, title, "github.com/x/tool");
		const { debug } = await groupTabsBuiltin([repo(1, "Hundreds of Chrome tabs"), { ...repo(2, "Hundreds of Chrome tabs") }, t(3, "Hundreds of tabs sorter", "github.com/y/sorter")]);
		expect(debug.groups.flatMap((g) => g.labelCandidates.map((c) => c.text))).not.toContain("hundreds of Chrome");
	});

	it("strips words that appear in most titles", () => {
		const titles = ["a · me", "b · me", "c · me", "d · me", "e · me", "f"];
		expect(stripCommonWords(titles)).toEqual(["a ·", "b ·", "c ·", "d ·", "e ·", "f"]);
		expect(stripCommonWords(["me", "me"])).toEqual(["me", "me"]);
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
