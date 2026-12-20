// Layered tab grouping. Tabs go through four layers, each narrower than the last, then clusters from
// different sites that cover the same topic are merged:
//   1. category  (categories.js)  broad kind of page: Video, Code, Docs...
//   2. site                       tabs of one site within a category
//   3. topic                      Mozilla's embedding + pair model clusters titles within a site
//   4. merge                      topic clusters of any site/category that match are joined
// A group is named by Mozilla's topic model; a name that looks like gibberish falls back to the
// site, and tabs that group with nothing are listed under Other, sorted by site.
import { CATEGORIES, categoryForHost, OTHER } from "./categories.js";

// Mozilla's trained weights for comparing two tabs. A cosine c enters as 0.5 * (c + 1); a pair
// belongs together at probability >= threshold.
const TITLE_ONLY = { title: 0.92513, site: 0.07487, intercept: -2.58574, threshold: 0.123 };
// The topic model is given this many titles, as in Firefox.
const TITLES_FOR_NAME = 3;

const STOPWORDS = new Set(
	`a about after all also an and any are as at be been but by can com do for from get has have how in into is it its more my new not of on or our out so than that the their this to up use was we what when which who why will with you your www http https`.split(/\s+/),
);

const TWO_PART_TLDS = new Set(["co.uk", "co.in", "com.au", "co.jp", "com.br", "org.uk", "ac.uk", "co.nz"]);

export function siteName(domain = "") {
	const parts = domain.toLowerCase().replace(/^www\./, "").split(".");
	if (parts.length <= 2) return parts.length === 2 ? parts[0] : domain;
	const tail = parts.slice(-2).join(".");
	return TWO_PART_TLDS.has(tail) ? parts[parts.length - 3] : parts[parts.length - 2];
}

// Firefox's preprocessText: a short last segment after " | ", " - " or " – " is the site's name
// ("· Hugging Face", "- Google Search") and is dropped before embedding.
export function preprocessTitle(text) {
	const parts = text.split(/(?<=\s)[|–-]+(?=\s)/);
	const hasEnoughInfo = parts.slice(0, -1).join(" ").length > 5;
	const isPotentialDomainInfo = parts.length > 1 && parts[parts.length - 1].length < 20;
	if (!hasEnoughInfo || !isPotentialDomainInfo) return text;
	return parts.slice(0, -1).map((t) => t.trim()).filter(Boolean).join(" ").trim();
}

function cosine(a, b) {
	let dot = 0, na = 0, nb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		na += a[i] * a[i];
		nb += b[i] * b[i];
	}
	return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const scaled = (c) => 0.5 * (c + 1);

// Firefox embeds the title, plus the description when it reads page details. A description several
// tabs share is the site's boilerplate ("Meet Gemini...") and would tie them together, so it is left out.
function embedText(tab, descriptions) {
	const title = preprocessTitle(tab.title || "") || "Unknown";
	const description = tab.meta?.description;
	return description && descriptions.get(description) === 1 ? `${title} ${description}` : title;
}

async function embedTabs(tabs, embed) {
	const descriptions = new Map();
	for (const tab of tabs) if (tab.meta?.description) descriptions.set(tab.meta.description, (descriptions.get(tab.meta.description) || 0) + 1);
	return embed(tabs.map((tab) => embedText(tab, descriptions)));
}

// Average-linkage agglomerative clustering from `start` (a list of index lists): merges the closest
// pair of clusters until none is similar enough, so the number of groups follows the tabs.
export function cluster(start, sim, threshold) {
	const clusters = start.map((c) => [...c]);
	const link = (a, b) => {
		let total = 0;
		for (const i of a) for (const j of b) total += sim[i][j];
		return total / (a.length * b.length);
	};
	for (;;) {
		let best = -1, bi = -1, bj = -1;
		for (let i = 0; i < clusters.length; i++) {
			for (let j = i + 1; j < clusters.length; j++) {
				const s = link(clusters[i], clusters[j]);
				if (s > best) { best = s; bi = i; bj = j; }
			}
		}
		if (bi < 0 || best < threshold) break;
		clusters[bi] = clusters[bi].concat(clusters[bj]);
		clusters.splice(bj, 1);
	}
	return clusters;
}

function words(title) {
	return (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w));
}

// Class-based TF-IDF, as Firefox does: words frequent in the group's titles but rare in the other
// tabs' titles. Returns the top three.
export function keywords(groupTitles, otherTitles) {
	const group = groupTitles.flatMap(words);
	const other = otherTitles.flatMap(words);
	const average = (group.length + other.length) / 2 || 1;
	const count = (list) => list.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map());
	const inGroup = count(group);
	const inOther = count(other);
	return [...inGroup]
		.map(([w, n]) => [w, n * Math.log(1 + average / (n + (inOther.get(w) || 0)))])
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 3)
		.map(([w]) => w);
}

function titleCase(text) {
	return text.charAt(0).toUpperCase() + text.slice(1);
}


// Hosts where the first two path segments name a project, so two tabs of one repo belong together
// whatever their titles say.
const PROJECT_HOSTS = new Set(["github.com", "gitlab.com", "bitbucket.org", "huggingface.co"]);

function projectKey(tab) {
	const host = tab.domain.replace(/^www\./, "");
	if (!PROJECT_HOSTS.has(host)) return null;
	try {
		const [owner, repo] = new URL(tab.url).pathname.split("/").filter(Boolean);
		return repo ? `${host}/${owner}/${repo}`.toLowerCase() : null;
	} catch {
		return null;
	}
}

// A name that is empty, too long, or not made of real words is the topic model babbling.
export function isGibberish(name) {
	if (!name || name.length < 3 || name.length > 32) return true;
	const words = name.split(/\s+/);
	if (words.length > 4) return true;
	if (!/^[\p{L}\p{N}][\p{L}\p{N} &+.'/-]*$/u.test(name)) return true;
	return words.some((w) => /^[a-z]{4,}$/i.test(w) && !/[aeiouy]/i.test(w));
}

// Layer 1 for tabs on sites we don't know: the closest category by title, if close enough.
const CATEGORY_MIN = 0.35;

async function categoriesFor(tabs, sites, vectors, embed) {
	const known = tabs.map((tab, i) => categoryForHost(tab.domain, sites[i]));
	if (!vectors || known.every(Boolean)) return known.map((c) => c || OTHER);
	const phrases = CATEGORIES.flatMap((c) => c.about.map((about) => [c.name, about]));
	const protoVectors = await embed(phrases.map(([, about]) => about));
	return known.map((category, i) => {
		if (category) return category;
		let best = OTHER, bestScore = CATEGORY_MIN;
		phrases.forEach(([name], p) => {
			const score = cosine(vectors[i], protoVectors[p]);
			if (score > bestScore) { best = name; bestScore = score; }
		});
		return best;
	});
}

// `embed(texts)` returns vectors (see embedTexts in embed.js); without it tabs are grouped by site.
// `name(keywords, titles)` names a group and returns "" for none (see nameGroup in embed.js).
// `minSize` is the fewest tabs a group may have; `maxSize` 0 means no limit.
export async function groupTabs(tabs, { embed, name, minSize = 2, maxSize = 0 } = {}) {
	const sites = tabs.map((tab) => siteName(tab.domain));
	const projects = tabs.map(projectKey);
	const vectors = embed ? await embedTabs(tabs, embed) : null;
	const threshold = vectors ? TITLE_ONLY.threshold : 0.5;
	const categories = await categoriesFor(tabs, sites, vectors, embed);

	const sim = tabs.map((_, i) =>
		tabs.map((_, j) => {
			if (i === j || (projects[i] && projects[i] === projects[j])) return 1;
			// Different apps on one domain (Docs and Gmail) are not the same site.
			const sameSite = Number(sites[i] === sites[j] && categories[i] === categories[j]);
			if (!vectors) return sameSite;
			return sigmoid(TITLE_ONLY.title * scaled(cosine(vectors[i], vectors[j])) + TITLE_ONLY.site * sameSite + TITLE_ONLY.intercept);
		}),
	);

	// Layers 1-3: category, then site, then topic clusters inside each (category, site) bucket.

	const buckets = new Map();
	tabs.forEach((_, i) => {
		const key = `${categories[i]}\0${sites[i]}`;
		buckets.set(key, [...(buckets.get(key) || []), i]);
	});
	const topics = [...buckets.values()].flatMap((indices) => cluster(indices.map((i) => [i]), sim, threshold));

	// Layer 4: topics from different sites and categories that match become one group.
	const merged = cluster(topics, sim, threshold);

	// A tab left alone joins the group holding its closest match, if that match passes.
	const big = merged.filter((m) => m.length >= minSize);
	const loose = [];
	for (const i of merged.filter((m) => m.length < minSize).flat()) {
		let best = null, bestScore = threshold;
		for (const members of big) {
			const score = Math.max(...members.map((j) => sim[i][j]));
			if (score >= bestScore) { best = members; bestScore = score; }
		}
		if (best) best.push(i);
		else loose.push(i);
	}

	const chunks = (members) => {
		const size = maxSize || members.length;
		const out = [];
		for (let i = 0; i < members.length; i += size) out.push(members.slice(i, i + size));
		return out;
	};

	// What fits no topic but shares a site is named after the site; the rest is Other, sorted by site.
	const bySite = new Map();
	for (const i of loose) bySite.set(sites[i], [...(bySite.get(sites[i]) || []), i]);
	const siteGroups = [];
	const other = [];
	for (const [site, members] of bySite) {
		if (site && members.length >= minSize) siteGroups.push(...chunks(members).map((m) => ({ label: titleCase(site), members: m })));
		else other.push(...members);
	}
	other.sort((a, b) => tabs[a].domain.localeCompare(tabs[b].domain) || a - b);

	const groups = [];
	for (const members of big.flatMap(chunks)) groups.push({ label: await labelFor(members, tabs, sites, categories, name), members });
	groups.push(...siteGroups);
	if (other.length > 0) groups.push({ label: OTHER, members: other });

	// Two clusters can get the same name.
	const seen = new Map();
	for (const g of groups.filter((g) => g.label !== OTHER)) {
		const n = (seen.get(g.label.toLowerCase()) || 0) + 1;
		seen.set(g.label.toLowerCase(), n);
		if (n > 1) g.label = `${g.label} ${n}`;
	}

	const result = groups.map((g) => ({ label: g.label, tabIds: g.members.map((i) => tabs[i].id) }));
	return { groups: result, debug: buildDebug(tabs, sites, categories, groups, sim, vectors, threshold) };
}

// The topic model names a group from its top keywords and three titles. If that is gibberish, a
// group on one site takes the site's name, else its top keyword, else its most common category.
async function labelFor(members, tabs, sites, categories, name) {
	const inGroup = new Set(members);
	const titles = [...new Set(members.map((i) => tabs[i].title))];
	const others = tabs.filter((_, i) => !inGroup.has(i)).map((tab) => tab.title);
	const top = keywords(titles.slice(0, TITLES_FOR_NAME), others);
	const named = name ? await name(top, titles.slice(0, TITLES_FOR_NAME)) : "";
	if (!isGibberish(named)) return named;
	const memberSites = new Set(members.map((i) => sites[i]));
	if (memberSites.size === 1) return titleCase([...memberSites][0]);
	if (top[0] && !isGibberish(top[0])) return titleCase(top[0]);
	const counts = new Map();
	for (const i of members) counts.set(categories[i], (counts.get(categories[i]) || 0) + 1);
	return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

// What the grouper saw and decided, for the Debug section in settings.
function buildDebug(tabs, sites, categories, groups, sim, vectors, threshold) {
	const round = (n) => Math.round(n * 1000) / 1000;
	return {
		method: vectors ? "Layered, Mozilla models" : "Layered, by site (models not loaded)",
		mergeThreshold: threshold,
		tabs: tabs.map((tab, i) => ({
			id: tab.id,
			title: tab.title,
			embeddedTitle: preprocessTitle(tab.title || ""),
			url: tab.url,
			category: categories[i],
			site: sites[i],
			pageDetails: tab.meta || null,
			pageError: tab.metaError,
		})),
		groups: groups.map((g) => {
			let total = 0, pairs = 0;
			for (let a = 0; a < g.members.length; a++) for (let b = a + 1; b < g.members.length; b++, pairs++) total += sim[g.members[a]][g.members[b]];
			return { label: g.label, tabIds: g.members.map((i) => tabs[i].id), averageScore: pairs ? round(total / pairs) : null };
		}),
	};
}
