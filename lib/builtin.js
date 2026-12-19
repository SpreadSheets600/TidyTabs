// Built-in grouping, the way Firefox's smart tab groups do it (browser/components/tabbrowser/
// SmartTabGrouping.sys.mjs): titles are embedded with Mozilla's smart-tab-embedding model, tabs are
// scored with Mozilla's logistic regression over title and site similarity, and each group is named
// by the smart-tab-topic model (see embed.js). Without the models, tabs are grouped by site.

// Mozilla's trained weights. TITLE_ONLY compares two tabs; WITH_GROUP_NAME compares a tab with a
// named group. A cosine c enters as 0.5 * (c + 1); a pair belongs together at probability >= threshold.
const TITLE_ONLY = { title: 0.92513, site: 0.07487, intercept: -2.58574, threshold: 0.123 };
const WITH_GROUP_NAME = { name: 0.10249, title: 0.54897, site: 0.34854, intercept: -0.07397, threshold: 0.59 };
// A group is compared through its first few tabs.
const MAX_ANCHORS = 3;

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

// Average-linkage agglomerative clustering: merges the closest pair of clusters until none is
// similar enough, so the number of groups follows the tabs.
export function cluster(indices, sim, threshold) {
	const clusters = indices.map((i) => [i]);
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

// `embed(texts)` returns vectors (see embedTexts in embed.js); without it tabs are grouped by site.
// `name(keywords, titles)` names a group and returns "" for none (see nameGroup in embed.js).
// `minSize` is the fewest tabs a group may have (smaller ones go to Other); `maxSize` 0 means no limit.
// `existing` is groups the user already has ({ groupId, label, tabs }): a new tab that fits one
// joins it and the group keeps its name. One without a groupId is a group the user had before
// (see memory.js): it takes tabs from any window, and comes back only when `minSize` tabs fit it.
// `suggestOnly` returns just those joins: no new groups and no Other.
export async function groupTabsBuiltin(newTabs, { embed, name, minSize = 2, maxSize = 0, existing = [], suggestOnly = false } = {}) {
	const tabs = [...newTabs, ...existing.flatMap((g) => g.tabs)];
	const sites = tabs.map((tab) => siteName(tab.domain));
	const vectors = embed ? await embedTabs(tabs, embed) : null;
	const labelVectors = embed && existing.length > 0 ? await embed(existing.map((g) => g.label)) : [];

	// Two tabs: Mozilla's title-only model. Without embeddings, only the site counts.
	const sim = tabs.map((_, i) =>
		tabs.map((_, j) => {
			if (i === j) return 1;
			const sameSite = Number(sites[i] === sites[j]);
			if (!vectors) return sameSite;
			return sigmoid(TITLE_ONLY.title * scaled(cosine(vectors[i], vectors[j])) + TITLE_ONLY.site * sameSite + TITLE_ONLY.intercept);
		}),
	);
	const threshold = vectors ? TITLE_ONLY.threshold : 0.5;

	// A tab and a named group: Mozilla's model with the group name, against the group's first tabs.
	let next = newTabs.length;
	const anchors = existing.map((g, k) => ({ ...g, members: g.tabs.map(() => next++), labelVector: labelVectors[k], joined: [] }));
	const fit = (i, g) => {
		const anchorsOf = g.members.slice(0, MAX_ANCHORS);
		const sameSite = anchorsOf.filter((j) => sites[j] === sites[i]).length / anchorsOf.length;
		if (!vectors) return { score: sameSite, threshold: 0.5 };
		const title = Math.max(...anchorsOf.map((j) => scaled(cosine(vectors[i], vectors[j]))));
		const nameScore = scaled(cosine(vectors[i], g.labelVector));
		const score = sigmoid(WITH_GROUP_NAME.name * nameScore + WITH_GROUP_NAME.title * title + WITH_GROUP_NAME.site * sameSite + WITH_GROUP_NAME.intercept);
		return { score, threshold: WITH_GROUP_NAME.threshold };
	};
	const open = [];
	for (let i = 0; i < newTabs.length; i++) {
		let best = null, bestScore = -1;
		for (const g of anchors) {
			if (g.groupId !== undefined && g.tabs[0].windowId !== tabs[i].windowId) continue;
			if (maxSize && g.members.length + g.joined.length >= maxSize) continue;
			const { score, threshold: needed } = fit(i, g);
			if (score >= needed && score > bestScore) { best = g; bestScore = score; }
		}
		if (best) best.joined.push(i);
		else open.push(i);
	}
	for (const g of anchors) {
		if (g.groupId === undefined && g.joined.length < minSize) open.push(...g.joined.splice(0));
	}
	open.sort((a, b) => a - b);

	const clusters = suggestOnly ? [] : cluster(open, sim, threshold);
	const big = clusters.filter((members) => members.length >= minSize);
	// Like Firefox's tab suggestions: a tab left out of every group joins the group holding its
	// closest match, if that match passes. A cluster compares averages, which loses a video that fits
	// one of the notes but not all of them.
	const loose = [];
	for (const i of clusters.filter((members) => members.length < minSize).flat()) {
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

	// Tabs that fit no topic but share a site still say something: "Github" beats Other. They share
	// no topic, so the group is named after the site, not by the model.
	const bySite = new Map();
	for (const i of loose) bySite.set(sites[i], [...(bySite.get(sites[i]) || []), i]);
	const siteGroups = [];
	const other = [];
	for (const [site, members] of bySite) {
		if (site && members.length >= minSize) siteGroups.push(...chunks(members).map((m) => ({ site, members: m })));
		else other.push(...members);
	}

	const groups = anchors.filter((g) => g.joined.length > 0).map((g) => ({ label: g.label, groupId: g.groupId, tabIds: g.joined.map((i) => tabs[i].id) }));
	for (const members of big.flatMap(chunks)) {
		groups.push({ label: await labelFor(members, newTabs, sites, embed && name), tabIds: members.map((i) => tabs[i].id) });
	}
	for (const { site, members } of siteGroups) groups.push({ label: titleCase(site), tabIds: members.map((i) => tabs[i].id) });
	if (other.length > 0) groups.push({ label: "Other", tabIds: other.map((i) => tabs[i].id) });

	// Two clusters can get the same name; existing groups keep theirs.
	const seen = new Map();
	for (const g of groups.filter((g) => g.groupId === undefined && g.label !== "Other")) {
		const n = (seen.get(g.label.toLowerCase()) || 0) + 1;
		seen.set(g.label.toLowerCase(), n);
		if (n > 1) g.label = `${g.label} ${n}`;
	}

	return { groups, debug: buildDebug(newTabs, tabs, sim, groups, vectors, threshold) };
}

// The topic model gets the group's top keywords and three of its titles. Without the model, or
// when it has no name, the group is named after its top keyword, else its site.
async function labelFor(members, newTabs, sites, name) {
	const inGroup = new Set(members);
	const titles = [...new Set(members.map((i) => newTabs[i].title))];
	const others = newTabs.filter((_, i) => !inGroup.has(i)).map((tab) => tab.title);
	const top = keywords(titles.slice(0, MAX_ANCHORS), others);
	const named = name ? await name(top, titles.slice(0, MAX_ANCHORS)) : "";
	if (named) return named;
	const memberSites = members.map((i) => sites[i]);
	const site = memberSites.find((s) => memberSites.every((x) => x === s));
	return titleCase((name && top[0]) || site || top[0] || "Group");
}

// What the grouper saw and decided, for the Debug section in settings.
function buildDebug(newTabs, tabs, sim, groups, vectors, threshold) {
	const round = (n) => Math.round(n * 1000) / 1000;
	const index = new Map(tabs.map((tab, i) => [tab.id, i]));
	return {
		method: vectors ? "Mozilla models" : "by site (models not loaded)",
		mergeThreshold: threshold,
		tabs: newTabs.map((tab, i) => {
			let nearest = -1;
			for (let j = 0; j < tabs.length; j++) if (j !== i && (nearest < 0 || sim[i][j] > sim[i][nearest])) nearest = j;
			return {
				id: tab.id,
				title: tab.title,
				embeddedTitle: preprocessTitle(tab.title || ""),
				url: tab.url,
				pageDetails: tab.meta || null,
				pageError: tab.metaError,
				nearest: nearest < 0 ? null : { id: tabs[nearest].id, score: round(sim[i][nearest]) },
			};
		}),
		groups: groups.map((g) => {
			const members = g.tabIds.map((id) => index.get(id));
			let total = 0, pairs = 0;
			for (let a = 0; a < members.length; a++) for (let b = a + 1; b < members.length; b++, pairs++) total += sim[members[a]][members[b]];
			return { label: g.label, tabIds: g.tabIds, averageScore: pairs ? round(total / pairs) : null };
		}),
	};
}
