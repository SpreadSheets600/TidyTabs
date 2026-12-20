// Layered tab grouping. Tabs go through four layers, each narrower than the last, then clusters from
// different sites that cover the same topic are merged:
//   1. category  (categories.js)  broad kind of page: Video, Code, Docs...
//   2. site                       tabs of one site within a category
//   3. topic                      Mozilla's embedding + pair model clusters titles within a site
//   4. merge                      topic clusters of any site/category that match are joined
// A group is named by Mozilla's topic model; a name that looks like gibberish falls back to the
// site, and tabs that group with nothing are listed under Other, sorted by site.
import { CATEGORIES, categoryForHost, OTHER } from "./categories.js";

// Two tabs belong together when their similarity reaches this. Similarity is the larger of two
// signals: the title embeddings (what the page is about; cosines of related titles run 0.3-0.6 with
// Mozilla's model, unrelated ones about 0.1, so they are rescaled to 0-0.8 over 0.55-0.79, and scaled down for titles that are mostly identifiers) and the overlap
// of rare words in title and URL (what it is part of: a repo, a product, a project name). Mozilla's
// own pair model is too lenient: its site bonus links every tab of a busy site such as GitHub.
const SIMILAR = 0.4;
// Tabs sharing a URL scope (see scopeKey) are as good as the same page.
const SAME_SCOPE = 0.9;
// Capped below SAME_SCOPE: embeddings rate repo and URL-like titles alike however unrelated, and
// that must not outrank tabs that share a repo.
const rescale = (z) => Math.min(0.8, Math.max(0, (z - Z_FLOOR) / Z_WIDTH));
const Z_FLOOR = 0.25;
const Z_WIDTH = 2.5;
// The topic model is given this many titles, as in Firefox.
const TITLES_FOR_NAME = 3;

const STOPWORDS = new Set(
	`a about after all also an and any are as at be been but by can com do for from get has have how in into is it its more my new not of on or our out so than that the their this to up use was we what when which who why will with you your www http https`.split(/\s+/),
);

const TWO_PART_TLDS = new Set(["co.uk", "co.in", "com.au", "co.jp", "com.br", "org.uk", "ac.uk", "co.nz"]);

export function siteName(domain = "") {
	if (/^[\d.:]+$|^\[/.test(domain) || domain === "localhost") return domain;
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

// Average similarity between the tabs of `a` and of `b`; with `within` set, between the tabs of `a`.
const averageLink = (sim) => (a, b, within = false) => {
	let total = 0, pairs = 0;
	for (const i of a) {
		for (const j of within ? a : b) {
			if (within && i >= j) continue;
			total += sim[i][j];
			pairs++;
		}
	}
	return pairs ? total / pairs : 0;
};

// Agglomerative clustering from `start` (a list of index lists): merges the pair of clusters with the
// highest `link(a, b)` until none reaches the threshold, so the number of groups follows the tabs.
export function cluster(start, link, threshold) {
	const clusters = start.map((c) => [...c]);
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

// Ids, hashes and account numbers ("24f2008474", "40b28ed") are mostly digits; they make poor keywords and names.
const isIdLike = (w) => w.length > 4 && (w.match(/\d/g) || []).length / w.length >= 0.4;

function words(title) {
	return (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !isIdLike(w) && !STOPWORDS.has(w));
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


// Words of a tab's title and URL (host and path, not the query), weighted by how rare they are across
// the tabs: a word in every tab says nothing, one in three tabs ties them. Returns one L2-normalised
// Map per tab.
function lexicalVectors(tabs) {
	const bags = tabs.map((tab) => {
		let address = "";
		try {
			const { hostname, pathname } = new URL(tab.url);
			address = `${hostname} ${decodeURIComponent(pathname)}`;
		} catch {}
		return words(`${preprocessTitle(tab.title || "")} ${address}`.replace(/[./_:@-]+/g, " "));
	});
	let df = new Map();
	const count = () => {
		df = new Map();
		for (const bag of bags) for (const w of new Set(bag)) df.set(w, (df.get(w) || 0) + 1);
	};
	count();
	// A site name no other tab uses says nothing and only dilutes the tab's real words.
	bags.forEach((bag, i) => {
		const own = siteName(tabs[i].domain);
		if (df.get(own) === 1) bags[i] = bag.filter((w) => w !== own);
	});
	count();
	return bags.map((bag) => {
		const vector = new Map();
		for (const w of new Set(bag)) vector.set(w, Math.log(tabs.length / df.get(w)));
		const norm = Math.hypot(...vector.values()) || 1;
		for (const [w, x] of vector) vector.set(w, x / norm);
		return vector;
	});
}

// `skip` is the site name when both tabs are on one site: it ties every tab of a site, which is what
// the site layer is for. Across sites it is evidence ("markverse.cc" and "github.com/markverse-app").
function lexicalSimilarity(a, b, skip) {
	let dot = 0;
	for (const [w, x] of a) if (w !== skip) dot += x * (b.get(w) || 0);
	return dot;
}

// The part of a URL that says what a tab belongs to: host plus the first two path segments
// (github.com/owner/repo, reddit.com/r/sub, dash.cloudflare.com/account/section). One segment says
// nothing (a profile page, /watch), so such pages have no scope.
function scopeKey(tab) {
	try {
		const { hostname, pathname } = new URL(tab.url);
		const segments = pathname.split("/").filter(Boolean);
		return segments.length >= 2 ? `${hostname}/${segments[0]}/${segments[1]}`.toLowerCase() : null;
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
	return words.some((w) => (/^[a-z]{4,}$/i.test(w) && !/[aeiouy]/i.test(w)) || isIdLike(w));
}

// Cosines between all tabs, corrected for hubs: a tab whose title looks like a lot of others (an
// error page, an OAuth callback) is close to everything, so each pair is lowered by how close its
// two tabs are to everything else (CSLS, Conneau et al.). The overall average is kept.
const HUB_NEIGHBOURS = 5;

function semanticMatrix(vectors) {
	const cos = vectors.map((a) => vectors.map((b) => cosine(a, b)));
	const hub = cos.map((row, i) => {
		const top = row.filter((_, j) => j !== i).sort((a, b) => b - a).slice(0, HUB_NEIGHBOURS);
		return top.reduce((sum, c) => sum + c, 0) / (top.length || 1);
	});
	const mean = hub.reduce((sum, h) => sum + h, 0) / (hub.length || 1);
	const adjusted = cos.map((row, i) => row.map((c, j) => c - (hub[i] + hub[j]) / 2 + mean));
	// Then in standard deviations from this window's typical pair, so what counts as close doesn't
	// depend on the model or on how alike the open tabs are (a window of only code tabs scores
	// everything high).
	const pairs = adjusted.flatMap((row, i) => row.slice(i + 1));
	const average = pairs.reduce((sum, c) => sum + c, 0) / (pairs.length || 1);
	const spread = Math.sqrt(pairs.reduce((sum, c) => sum + (c - average) ** 2, 0) / (pairs.length || 1)) || 1;
	return adjusted.map((row) => row.map((c) => (c - average) / spread));
}

// The share of a title's tokens that are plain words. The embedding model rates titles made of
// identifiers, versions and addresses ("127.0.0.1:27641/callback", "Release v0.3.33 · owner/repo")
// as close to each other whatever they are about, so such titles count for less.
function plainShare(tab) {
	const tokens = (tab.title || "").split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t));
	return tokens.length ? tokens.filter((t) => /^\p{L}{2,}[.,:;!?]?$/u.test(t)).length / tokens.length : 0;
}

// A group whose tabs are alike by less than this on average is dissolved.
const MIN_COHESION = 0.4;
// A tab that is alike the rest of its group by less than this on average is put out of it.
const MIN_MEMBER = 0.45;
// A host with at most this share of the tabs is specific enough to say two tabs go together, and
// they then need only this much similarity.
const RARE_HOST = 0.12;
const SAME_HOST_FLOOR = 0.2;
const UNIQUE_HOST = 0.03;
// Tabs grouped only for sharing a site must be at least this alike, else they go to Other.
const MIN_SITE_GROUP = 0.15;

// A group bigger than this is split into closer-knit parts, unless the user sets a limit.
const AUTO_LIMIT = 10;

// Splits `members` by raising the similarity they must have, until the parts fit in `limit`.
function tighten(members, link, from, limit) {
	if (members.length <= limit) return [members];
	for (let t = from + 0.05; t < 1; t += 0.05) {
		const parts = cluster(members.map((i) => [i]), link, t);
		// A split into nothing but single tabs only shatters the group; the size limit chunks it instead.
		if (parts.length > 1 && parts.some((part) => part.length > 1)) return parts.flatMap((part) => tighten(part, link, t, limit));
	}
	return [members];
}

// Layer 1 for tabs on sites we don't know: the closest category by title, if close enough.
const CATEGORY_MIN = 0.45;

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
// `minSize` is the fewest tabs a group may have; `maxSize` 0 means automatic (AUTO_LIMIT).
export async function groupTabs(input, { embed, name, minSize = 2, maxSize = 0 } = {}) {
	// Ties between equally close tabs are broken by position, so the result must not depend on the
	// order the tabs sit in: work in a fixed order, and list each group's tabs in the original one.
	const position = new Map(input.map((tab, i) => [tab.id, i]));
	const tabs = [...input].sort((a, b) => `${a.url}\0${a.title}`.localeCompare(`${b.url}\0${b.title}`) || a.id - b.id);
	const sites = tabs.map((tab) => siteName(tab.domain));
	const scopes = tabs.map(scopeKey);
	const lexical = lexicalVectors(tabs);
	const vectors = embed ? await embedTabs(tabs, embed) : null;
	const semantic = vectors && semanticMatrix(vectors);
	const plainness = tabs.map(plainShare);
	const threshold = SIMILAR;
	const categories = await categoriesFor(tabs, sites, vectors, embed);

	const sim = tabs.map((_, i) =>
		tabs.map((_, j) => {
			if (i === j || tabs[i].url === tabs[j].url) return 1;
			if (scopes[i] && scopes[i] === scopes[j]) return SAME_SCOPE;
			// Different apps on one domain (Docs and Gmail) are not the same site.
			if (!vectors) return Number(sites[i] === sites[j] && categories[i] === categories[j]);
			return Math.max(rescale(semantic[i][j]) * Math.min(plainness[i], plainness[j]), lexicalSimilarity(lexical[i], lexical[j], sites[i] === sites[j] ? sites[i] : null));
		}),
	);

	// Layers 1-3: category, then site, then topic clusters inside each (category, site) bucket.

	const buckets = new Map();
	tabs.forEach((_, i) => {
		const key = `${categories[i]}\0${sites[i]}`;
		buckets.set(key, [...(buckets.get(key) || []), i]);
	});
	const topics = [...buckets.values()].flatMap((indices) => cluster(indices.map((i) => [i]), averageLink(sim), threshold));

	// Layer 4: topics from different sites and categories that match become one group; a group that
	// comes out too large is split by asking for a closer match inside it.
	const limit = maxSize || AUTO_LIMIT;
	// Two topic clusters match on their average pair similarity or, since a cluster's average title says
	// more than any one title, on the closeness of their centroids.
	const pairLink = averageLink(sim);
	const centroids = new Map();
	const centroid = (members) => {
		if (!centroids.has(members)) {
			centroids.set(members, vectors[0].map((_, d) => members.reduce((total, i) => total + vectors[i][d], 0)));
		}
		return centroids.get(members);
	};
	// Only for clusters of two or more tabs: one tab's title is all noise, an average of several is not.
	const mergeLink = (a, b) => {
		const link = pairLink(a, b);
		return vectors && a.length > 1 && b.length > 1 ? Math.max(link, rescale(cosine(centroid(a), centroid(b)))) : link;
	};
	const merged = cluster(topics, mergeLink, threshold).flatMap((m) => tighten(m, pairLink, threshold, limit));

	// A tab left alone joins the group holding its closest match, if that match passes.
	// A group whose tabs are barely alike on average is a bag of leftovers, not a topic: its tabs are
	// treated as having no group.
	const scattered = merged.filter((m) => m.length >= minSize && pairLink(m, m, true) < MIN_COHESION);
	const big = merged.filter((m) => m.length >= minSize && !scattered.includes(m));
	const loose = scattered.flat();
	for (const i of merged.filter((m) => m.length < minSize).flat()) {
		let best = null, bestScore = threshold;
		for (const members of big) {
			// Mostly the average, since one lucky pair would pull a stray into a group it doesn't fit; a
			// strong single match still counts for part of it.
			const score = Math.max(pairLink([i], members), 0.8 * Math.max(...members.map((j) => sim[i][j])));
			if (score >= bestScore && members.length < limit) { best = members; bestScore = score; }
		}
		if (best) best.push(i);
		else loose.push(i);
	}

	// Put out the tabs that don't belong, worst first, re-checking after each. Identical pages count
	// once: two copies of one tab must not make each other look at home.
	const prune = (members) => {
		const kept = [...members];
		for (;;) {
			const fit = kept.map((i) => {
				const others = kept.filter((j) => tabs[j].url !== tabs[i].url);
				return others.length ? others.reduce((total, j) => total + sim[i][j], 0) / others.length : 1;
			});
			const worst = fit.indexOf(Math.min(...fit));
			if (kept.length < 3 || fit[worst] >= MIN_MEMBER) return kept;
			loose.push(...kept.splice(worst, 1));
		}
	};
	const final = [];
	for (const members of big) {
		const kept = prune(members);
		if (kept.length >= minSize) final.push(kept);
		else loose.push(...kept);
	}

	// A tab left over joins the group already holding tabs of its own address, when that address is
	// uncommon in the window (a busy host like github.com ties nothing) and nothing says they differ.
	const hostCount = tabs.reduce((m, tab) => m.set(tab.domain, (m.get(tab.domain) || 0) + 1), new Map());
	const rareHost = (i) => hostCount.get(tabs[i].domain) / tabs.length <= RARE_HOST;
	for (const i of [...loose]) {
		if (!rareHost(i)) continue;
		const onHost = (g) => g.filter((j) => tabs[j].domain === tabs[i].domain).length;
		// The group must be at least a third that host, unless the host is nearly unique to this tab.
		const homes = final.filter((g) => g.length < limit && onHost(g) > 0 && (onHost(g) / g.length >= 1 / 3 || hostCount.get(tabs[i].domain) / tabs.length <= UNIQUE_HOST));
		const score = (g) => pairLink([i], g);
		const home = homes.sort((a, b) => score(b) - score(a))[0];
		if (!home || score(home) < SAME_HOST_FLOOR) continue;
		home.push(i);
		loose.splice(loose.indexOf(i), 1);
	}

	const chunks = (members) => {
		const size = maxSize || members.length;
		const out = [];
		for (let i = 0; i < members.length; i += size) out.push(members.slice(i, i + size));
		return out;
	};

	// What fits no topic but shares a site is named after the site; the rest is Other, sorted by site.
	const bySite = new Map();
	// Per category too: Gmail and a Google search have nothing in common but the domain.
	for (const i of loose) bySite.set(`${sites[i]}\0${categories[i]}`, [...(bySite.get(`${sites[i]}\0${categories[i]}`) || []), i]);
	const siteGroups = [];
	const other = [];
	for (const [key, members] of bySite) {
		const site = key.split("\0")[0];
		// Addresses and localhost say nothing about what the tabs are.
		if (site && !/^[\d.:]+$|^localhost$/.test(site) && members.length >= minSize && pairLink(members, members, true) >= MIN_SITE_GROUP) siteGroups.push(...chunks(members).map((m) => ({ label: titleCase(site), members: m })));
		else other.push(...members);
	}
	const at = (i) => position.get(tabs[i].id);
	other.sort((a, b) => tabs[a].domain.localeCompare(tabs[b].domain) || at(a) - at(b));

	const groups = [];
	for (const members of final.flatMap(chunks).sort((a, b) => Math.min(...a.map(at)) - Math.min(...b.map(at)))) groups.push({ label: await labelFor(members, tabs, sites, categories, scopes, name), members });
	groups.push(...siteGroups);
	if (other.length > 0) groups.push({ label: OTHER, members: other });

	// Two clusters can get the same name.
	const seen = new Map();
	for (const g of groups.filter((g) => g.label !== OTHER)) {
		const n = (seen.get(g.label.toLowerCase()) || 0) + 1;
		seen.set(g.label.toLowerCase(), n);
		if (n > 1) g.label = `${g.label} ${n}`;
	}

	// Other keeps its sort by site; every other group lists its tabs in their original order.
	const result = groups.map((g) => {
		const ids = g.members.map((i) => tabs[i].id);
		return { label: g.label, tabIds: g.label === OTHER ? ids : ids.sort((a, b) => position.get(a) - position.get(b)) };
	});
	// Groups appear in the order of their first tab, with Other last.
	result.sort((a, b) => (a.label === OTHER) - (b.label === OTHER) || position.get(a.tabIds[0]) - position.get(b.tabIds[0]));
	const debug = buildDebug(tabs, sites, categories, groups, sim, vectors, threshold);
	debug.tabs.sort((a, b) => position.get(a.id) - position.get(b.id));
	return { groups: result, debug };
}

const stem = (word) => word.toLowerCase().slice(0, 5);

// A name is grounded when one of its words starts like a word of the group's titles or sites.
function isGrounded(name, titles, sites) {
	const known = new Set([...titles.flatMap(words), ...sites].map(stem));
	return words(name).some((w) => known.has(stem(w)));
}

// Group names, best first: the project the tabs share a URL scope with (github.com/owner/repo is
// "repo"), the topic model's name if it is real words from the tabs, the top keyword, the site if
// there is only one, the most common category.
async function labelFor(members, tabs, sites, categories, scopes, name) {
	const count = (values) => [...values.reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1])[0];
	const [scope, scopeCount] = count(members.map((i) => scopes[i] || "")) || [];
	if (scope && scopeCount > members.length / 2) return titleCase(scope.split("/").pop());

	const inGroup = new Set(members);
	const titles = [...new Set(members.map((i) => tabs[i].title))];
	const others = tabs.filter((_, i) => !inGroup.has(i)).map((tab) => tab.title);
	const top = keywords(titles.slice(0, TITLES_FOR_NAME), others);
	const memberSites = [...new Set(members.map((i) => sites[i]))];
	const named = name ? await name(top, titles.slice(0, TITLES_FOR_NAME)) : "";
	if (!isGibberish(named) && isGrounded(named, titles, memberSites)) return titleCase(named);
	if (top[0] && !isGibberish(top[0])) return titleCase(top[0]);
	if (memberSites.length === 1) return titleCase(memberSites[0]);
	return count(members.map((i) => categories[i]))[0];
}

// What the grouper saw and decided, for the Debug section in settings.
function buildDebug(tabs, sites, categories, groups, sim, vectors, threshold) {
	const round = (n) => Math.round(n * 1000) / 1000;
	return {
		method: vectors ? "Layered, bge-small" : "Layered, by site (models not loaded)",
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
