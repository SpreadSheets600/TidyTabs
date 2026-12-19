// Built-in grouping: no server and no API key. Each tab is described by its title, URL and,
// when the user allows it, page metadata (see pagemeta.js). Tabs are compared with weighted word
// vectors (TF-IDF) and, when `embed` is given, sentence embeddings (see embed.js), then clustered
// bottom-up.

const STOPWORDS = new Set(
	`a about after all also an and any are as at be been but by can com did do does for from get had has have how i if in into is it its just more my new no not of on one or org our out so than that the their them then there these they this to up us use was we were what when where which who why will with you your www http https html php amp vs via`.split(/\s+/),
);

// Only tabs from the same project (site plus first two path segments, e.g. one GitHub repo
// or one subreddit) get a boost. A site-wide boost merged every GitHub tab into one group.
const SAME_PROJECT_BOOST = 0.15;
// Small nudges: a tab opened from another, or sitting right next to it, is likely the same task.
const OPENER_BOOST = 0.1;
const NEIGHBOUR_BOOST = 0.05;
const MERGE_THRESHOLD = 0.12;
// Sentence embeddings are denser than TF-IDF: related tabs score ~0.3-0.6, unrelated ~0-0.2.
// Used as is for small windows. From MIN_TABS_TO_ADAPT up, the merge threshold is set from how
// similar this window's tabs are to each other: THRESHOLD_SD standard deviations above the mean.
const EMBED_MERGE_THRESHOLD = 0.25;
const MIN_TABS_TO_ADAPT = 10;
const THRESHOLD_SD = 1.3;
const THRESHOLD_RANGE = [0.15, 0.35];
// With embeddings, the blended score is this much embedding and the rest TF-IDF, which is exact
// on rare shared words (repo names, product names) where embeddings are fuzzy.
const EMBED_SHARE = 0.75;
// Each tab is embedded as separate fields so a long description can't drown out the title.
const FIELD_WEIGHTS = [0.5, 0.35, 0.15];
// Groups have no size limit, but a big cluster that is also loosely related is split up.
// A leftover tab joins the closest group when it is within this share of the merge threshold.
const ATTACH_SHARE = 0.9;
const SPLIT_ABOVE = 8;
const TIGHT_CLUSTER = 0.5;
// A word in most titles (your username on every GitHub tab) says nothing about topic.
const COMMON_WORD_SHARE = 0.5;

// Words that name a kind of page or file, not what it is about. They only label a group when
// nothing better is shared.
const GENERIC_LABELS = new Set(["pdf", "file", "files", "week", "weekly", "page", "home", "download", "downloads", "document"]);
// A word on every title of a site is that site's template, but only once a site has this many tabs.
const MIN_TEMPLATE_TABS = 3;
const EVERY_TITLE = 0.999;
const DOC_EXTENSION = /\.(pdf|docx?|pptx?|xlsx?|csv|txt)$/i;

// A longer phrase replaces the shorter one inside it when this share of its tabs also have it.
const SUBSUME_SHARE = 0.5;

const TWO_PART_TLDS = new Set(["co.uk", "co.in", "com.au", "co.jp", "com.br", "org.uk", "ac.uk", "co.nz"]);

export function siteName(domain = "") {
	const parts = domain.toLowerCase().replace(/^www\./, "").split(".");
	if (parts.length <= 2) {
		return parts.length === 2 ? parts[0] : domain;
	}
	const tail = parts.slice(-2).join(".");
	return TWO_PART_TLDS.has(tail) ? parts[parts.length - 3] : parts[parts.length - 2];
}

function stem(word) {
	if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
	if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
	return word;
}

// Coarser than stem(): "organizer" and "organization" both become "organiz". Only used to decide
// whether two phrases are the same, never shown.
const ROOT_SUFFIXES = ["ation", "ing", "ers", "er", "ed"];

function root(word) {
	const base = stem(word.toLowerCase());
	const suffix = ROOT_SUFFIXES.find((x) => base.endsWith(x) && base.length - x.length >= 4);
	return suffix ? base.slice(0, -suffix.length) : base;
}

export function tokenize(text = "") {
	return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
		.filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w))
		.map(stem);
}

function pathWords(url = "") {
	try {
		const { protocol, pathname } = new URL(url);
		// The folders a local file sits in say where it is saved, not what it is about.
		return protocol === "file:" ? decodeURIComponent(pathname.split("/").pop()) : pathname;
	} catch {
		return "";
	}
}

// A mix of letters and digits that long is an ID or hash (a Drive file, a Gemini chat), not a word.
function pathTokens(path) {
	return tokenize(path).filter((w) => !(w.length >= 6 && /\d/.test(w) && /[a-z]/.test(w)));
}

function segmentsOf(tab) {
	return pathWords(tab.url).split("/").filter(Boolean);
}

// A first path segment is a namespace (a GitHub user, a subreddit group) when several tabs on one
// site share it but go on to different second segments. Learned from the open tabs, so
// mail.google.com/mail/u/0, where every tab shares the second segment too, is not one.
function findNamespaces(tabs) {
	const seen = new Map();
	for (const tab of tabs) {
		const [first, second] = segmentsOf(tab);
		if (!first || !second) continue;
		const key = `${tab.domain}/${first}`.toLowerCase();
		const entry = seen.get(key) || { tabs: 0, seconds: new Set() };
		entry.tabs++;
		entry.seconds.add(second.toLowerCase());
		seen.set(key, entry);
	}
	return new Set([...seen].filter(([, e]) => e.tabs >= 3 && e.seconds.size >= 2).map(([key]) => key));
}

// Adds `owner`, `project` and `path` to a tab. Your own username is in every one of your repo
// titles and URLs, so the path is read without it, and the project is what follows it.
function describeTab(tab, namespaces) {
	const [first, second] = segmentsOf(tab);
	const inNamespace = first && namespaces.has(`${tab.domain}/${first}`.toLowerCase());
	if (!inNamespace) return { ...tab, owner: "", project: "", projectName: "", path: pathWords(tab.url) };
	return {
		...tab,
		owner: first,
		project: second ? `${tab.domain}/${first}/${second}`.toLowerCase() : "",
		projectName: second || "",
		path: `/${segmentsOf(tab).slice(1).join("/")}`,
	};
}

// A trailing " - YouTube" or " / X" names the site, not the topic, and would tie together every
// tab from one site.
function withoutSiteSuffix(title, tab) {
	const site = (tab.meta?.siteName || siteName(tab.domain)).toLowerCase();
	const match = title.match(/^(.*\S)\s+[-–—|·/]\s+([^-–—|·/]+)$/);
	return match && match[2].trim().toLowerCase().startsWith(site) ? match[1] : title;
}

// Owners are usually the user's own handle, which then shows up in titles on every site
// ("Workers & Pages | handle | Cloudflare"), so it is removed from all titles.
function cleanTitle(tab, handles) {
	// Chrome titles a local file with its full path; the file name is what describes it.
	const named = /^file:\/\//i.test(tab.title || "") ? pathWords(tab.title).replace(/_+/g, " ") : tab.title || "";
	// An email address in a title (a signed-in account) is noise, and not something to embed.
	let title = withoutSiteSuffix(named, tab).replace(DOC_EXTENSION, "").replace(/\S+@\S+\.\S+/g, " ").replace(/\s+/g, " ").replace(/[\s|·•\-–—]+$/, "");
	if (handles.size > 0) {
		const escaped = [...handles].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
		const pattern = new RegExp(`(?<![\\p{L}\\p{N}_-])(${escaped.join("|")})(?![\\p{L}\\p{N}_-])`, "giu");
		title = title.replace(pattern, " ").replace(/\s+/g, " ").replace(/^[\s\-–—|:·•/]+|[\s\-–—|:·•/]+$/g, "");
	}
	return title || tab.title;
}

// A description, keywords or heading line repeated on several tabs of one domain is the site's own
// boilerplate (YouTube: "video, sharing, camera phone...", Gemini: "Conversation with Gemini"),
// not the page's topic.
const BOILERPLATE_FIELDS = ["description", "keywords", "section", "heading"];

function withoutBoilerplate(tabs) {
	const counts = new Map();
	const key = (tab, field) => `${tab.domain}\n${field}\n${tab.meta[field]}`;
	for (const tab of tabs) {
		for (const field of BOILERPLATE_FIELDS) {
			if (tab.meta?.[field]) counts.set(key(tab, field), (counts.get(key(tab, field)) || 0) + 1);
		}
	}
	return tabs.map((tab) => {
		if (!tab.meta) return tab;
		const meta = { ...tab.meta };
		for (const field of BOILERPLATE_FIELDS) if (meta[field] && counts.get(key(tab, field)) > 1) meta[field] = "";
		return { ...tab, meta };
	});
}

// Words in every title and URL path of a site ("Quiz 2 PYQ Practice" on a quiz site) are its
// template: they would tie together tabs about different subjects.
function withoutTemplates(tabs) {
	const prepared = tabs.map((tab) => ({ ...tab, pathTokens: pathTokens(tab.path) }));
	const byDomain = new Map();
	tabs.forEach((tab, i) => tab.domain && byDomain.set(tab.domain, [...(byDomain.get(tab.domain) || []), i]));
	for (const indices of byDomain.values()) {
		if (indices.length < MIN_TEMPLATE_TABS) continue;
		const titles = stripCommonWords(indices.map((i) => tabs[i].title), { min: MIN_TEMPLATE_TABS, share: EVERY_TITLE });
		const paths = indices.map((i) => new Set(prepared[i].pathTokens));
		const sharedPath = [...paths[0]].filter((w) => paths.every((p) => p.has(w)));
		const stripped = titles.map((title) => title.replace(/^[\s\-–—|:·•/]+|[\s\-–—|:·•/]+$/g, ""));
		// "Week 8", "Week 7", or three Cloudflare "Workers & Pages" tabs: when stripping leaves a title
		// with no words, the shared words are what the tabs are about, not a template.
		const isTemplate = stripped.every((title) => tokenize(title).length > 0);
		indices.forEach((i, n) => {
			if (isTemplate) prepared[i].title = stripped[n];
			prepared[i].pathTokens = prepared[i].pathTokens.filter((w) => !sharedPath.includes(w));
		});
	}
	return prepared;
}

// Your own username is a whole segment of the titles of tabs on several sites ("Home | handle",
// "Workers | handle") and is in the addresses of the sites you own, so it would tie those tabs
// together. A word is taken for a handle when it is a title segment on 3+ tabs on 3+ sites and is in
// the addresses of 2+ sites. A project name inside a longer segment ("Issues · owner/mechvibes")
// does not count: it is a topic.
const HANDLE_MIN_TABS = 3;
const HANDLE_MIN_SITES = 3;
const HANDLE_MIN_ADDRESSES = 2;
const TITLE_SEPARATOR = /\s[-–—|:·•]\s|[|·•]/;

function findHandles(tabs) {
	const tabsWith = new Map();
	tabs.forEach((tab, i) => {
		const segments = (tab.title || "").toLowerCase().split(TITLE_SEPARATOR).map((x) => x.trim());
		for (const w of new Set(segments.filter((x) => /^[\p{L}\p{N}]{4,}$/u.test(x)))) {
			tabsWith.set(w, [...(tabsWith.get(w) || []), i]);
		}
	});
	const hosts = new Set(tabs.map((tab) => tab.domain?.toLowerCase()).filter(Boolean));
	return [...tabsWith]
		.filter(([word, indices]) => {
			if (indices.length < HANDLE_MIN_TABS) return false;
			if (new Set(indices.map((i) => tabs[i].domain)).size < HANDLE_MIN_SITES) return false;
			return [...hosts].filter((host) => host.includes(word)).length >= HANDLE_MIN_ADDRESSES;
		})
		.map(([word]) => word);
}

function prepareTabs(rawTabs) {
	const namespaces = findNamespaces(rawTabs);
	const described = rawTabs.map((tab) => describeTab(tab, namespaces));
	const handles = new Set([...described.map((t) => t.owner.toLowerCase()).filter((o) => o.length > 2), ...findHandles(described)]);
	return withoutTemplates(withoutBoilerplate(described).map((tab) => ({ ...tab, title: cleanTitle(tab, handles) })));
}

function tabTerms(tab) {
	const terms = new Map();
	const add = (word, weight) => terms.set(word, (terms.get(word) || 0) + weight);
	for (const w of tokenize(tab.title)) add(w, 1);
	for (const w of tab.pathTokens) add(w, 0.5);
	const meta = tab.meta || {};
	for (const w of tokenize(meta.heading)) add(w, 0.8);
	for (const w of tokenize(meta.keywords)) add(w, 1);
	for (const w of tokenize(meta.section)) add(w, 1);
	for (const w of tokenize(meta.description)) add(w, 0.8);
	const site = siteName(tab.domain);
	if (site) add(site, 1.5);
	return terms;
}

function buildVectors(tabs) {
	const docs = tabs.map(tabTerms);
	const df = new Map();
	for (const d of docs) for (const w of d.keys()) df.set(w, (df.get(w) || 0) + 1);
	const n = tabs.length;
	return docs.map((d) => {
		const vec = new Map();
		let norm = 0;
		for (const [w, tf] of d) {
			const weight = (1 + Math.log(tf)) * (Math.log((n + 1) / (df.get(w) + 0.5)) + 0.1);
			vec.set(w, weight);
			norm += weight * weight;
		}
		norm = Math.sqrt(norm) || 1;
		for (const [w, v] of vec) vec.set(w, v / norm);
		return vec;
	});
}

function dense(a, b) {
	let dot = 0, na = 0, nb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		na += a[i] * a[i];
		nb += b[i] * b[i];
	}
	return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

function sparse(a, b) {
	const [small, big] = a.size < b.size ? [a, b] : [b, a];
	let dot = 0;
	for (const [w, v] of small) {
		const o = big.get(w);
		if (o) dot += v * o;
	}
	return dot;
}

// The title, description and site context of each tab, in FIELD_WEIGHTS order. Empty when absent.
function fieldTexts(tab, title) {
	const meta = tab.meta || {};
	const heading = meta.heading && meta.heading !== title ? meta.heading : "";
	// The site name is left out on purpose: it would make every tab on a big site look related.
	// meta.type and meta.ldType ("website", "VideoObject") are left out: every tab of a site has them.
	const context = [meta.section, meta.keywords, tab.pathTokens.join(" ")];
	return [[title, heading].filter(Boolean).join(". "), meta.description || "", context.filter(Boolean).join(" ")];
}

async function embedFields(tabs, embed) {
	const titles = stripCommonWords(tabs.map((t) => t.title));
	const texts = tabs.map((tab, i) => fieldTexts(tab, titles[i]));
	const flat = texts.flat();
	const todo = flat.filter(Boolean);
	const vectors = todo.length > 0 ? await embed(todo) : [];
	let next = 0;
	const byText = flat.map((t) => (t ? vectors[next++] : null));
	return { texts, vectors: tabs.map((_, i) => byText.slice(i * FIELD_WEIGHTS.length, (i + 1) * FIELD_WEIGHTS.length)) };
}

function embeddingSimilarity(a, b) {
	let total = 0, weight = 0;
	FIELD_WEIGHTS.forEach((w, k) => {
		if (!a[k] || !b[k]) return;
		total += w * dense(a[k], b[k]);
		weight += w;
	});
	return weight ? total / weight : 0;
}

function relationBoost(a, b) {
	const opened = a.openerTabId === b.id || b.openerTabId === a.id || (a.openerTabId != null && a.openerTabId === b.openerTabId);
	const neighbours = a.windowId === b.windowId && Math.abs(a.index - b.index) === 1;
	return (opened ? OPENER_BOOST : 0) + (neighbours ? NEIGHBOUR_BOOST : 0);
}

function similarityMatrix(tabs, terms, fields) {
	const n = tabs.length;
	const sim = Array.from({ length: n }, () => new Array(n).fill(0));
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			let s = sparse(terms[i], terms[j]);
			if (fields) s = EMBED_SHARE * embeddingSimilarity(fields[i], fields[j]) + (1 - EMBED_SHARE) * s;
			s += relationBoost(tabs[i], tabs[j]);
			const project = tabs[i].project;
			if (project && project === tabs[j].project) s = Math.min(1, s + SAME_PROJECT_BOOST);
			sim[i][j] = sim[j][i] = s;
		}
	}
	return sim;
}

// Average-linkage agglomerative clustering over tab indices. Merges the closest pair of clusters
// until nothing is similar enough, so the number of groups follows the tabs, not a fixed cap.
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

// Big clusters stay whole when their tabs are tightly related; otherwise they are re-clustered
// at their own average similarity, which separates the loosest parts.
function adaptiveThreshold(sim, fallback) {
	const n = sim.length;
	if (n < MIN_TABS_TO_ADAPT) return fallback;
	const values = [];
	for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) values.push(sim[i][j]);
	const mean = values.reduce((a, b) => a + b, 0) / values.length;
	const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
	return Math.min(THRESHOLD_RANGE[1], Math.max(THRESHOLD_RANGE[0], mean + THRESHOLD_SD * sd));
}

function averageSimilarity(members, sim) {
	let total = 0;
	for (let a = 0; a < members.length; a++) for (let b = a + 1; b < members.length; b++) total += sim[members[a]][members[b]];
	return total / ((members.length * (members.length - 1)) / 2);
}

function splitLoose(members, sim) {
	if (members.length <= SPLIT_ABOVE) return [members];
	const average = averageSimilarity(members, sim);
	if (average >= TIGHT_CLUSTER) return [members];
	const parts = cluster(members, sim, average);
	return parts.length === 1 ? [members] : parts.flatMap((part) => splitLoose(part, sim));
}

// The user's hard limit: raise the merge threshold until the cluster falls apart, and cut it into
// consecutive chunks when it never does (identical tabs).
function capSize(members, sim, max) {
	if (!max || members.length <= max) return [members];
	let parts = [members];
	for (let threshold = averageSimilarity(members, sim); threshold <= 1 && parts.length === 1; threshold += 0.05) {
		parts = cluster(members, sim, threshold);
	}
	if (parts.length === 1) {
		parts = [];
		for (let i = 0; i < members.length; i += max) parts.push(members.slice(i, i + max));
	}
	return parts.flatMap((part) => capSize(part, sim, max));
}

function titleCase(word) {
	return word.charAt(0).toUpperCase() + word.slice(1);
}

const MAX_LABEL_WORDS = 3;
const MAX_CANDIDATES = 8;

function isGeneric(text) {
	return GENERIC_LABELS.has(text.toLowerCase());
}

function displayLabel(text) {
	return text === text.toLowerCase() ? text.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : text;
}

// Runs of 1-3 consecutive words from one title segment ("Python asyncio tutorial - YouTube" has
// the segments "Python asyncio tutorial" and "YouTube"), so phrases never span a separator.
function titlePhrases(title, skip) {
	const found = new Map();
	for (const segment of title.split(/\s[-–—|:·•]\s|[|·•]/)) {
		const words = segment.match(/[\p{L}\p{N}]+/gu) || [];
		for (let start = 0; start < words.length; start++) {
			for (let n = 1; n <= MAX_LABEL_WORDS && start + n <= words.length; n++) {
				const run = words.slice(start, start + n);
				const stems = run.map((w) => stem(w.toLowerCase()));
				const edge = [run[0], run[n - 1]].map((w) => w.toLowerCase());
				// A phrase may not start or end on a filler word, and may not mention skipped words.
				if (edge.some((w) => w.length < 3 || /^\d+$/.test(w) || STOPWORDS.has(w))) continue;
				if (stems.some((w) => skip.has(w))) continue;
				const key = run.map(root).join(" ");
				if (!found.has(key)) found.set(key, run.join(" "));
			}
		}
	}
	return found;
}

// The phrase most members' titles share, longest first when several are shared equally.
function sharedPhrases(members, tabs, skip) {
	const counts = new Map();
	// A tab open twice is one tab: counted twice, its own phrases would look shared.
	const distinct = [...new Map(members.map((i) => [tabs[i].url, i])).values()];
	for (const i of distinct) {
		const own = titlePhrases(tabs[i].title || "", skip);
		for (const [key, text] of own) {
			const seen = counts.get(key);
			counts.set(key, { text: seen?.text ?? text, key, tabs: (seen?.tabs ?? 0) + 1, words: key.split(" ").length });
		}
	}
	const ranked = [...counts.values()]
		.filter((c) => c.tabs >= 2)
		.sort((a, b) => b.tabs - a.tabs || b.words - a.words || a.text.localeCompare(b.text));
	// A phrase that sits inside a longer one shared by almost as many tabs is dropped:
	// "Software Testing" (5 tabs) says more than "Software" (7).
	const closed = ranked.filter((c) => !ranked.some((d) => d.words > c.words && d.tabs >= c.tabs * SUBSUME_SHARE && d.key.includes(c.key)));
	ranked.splice(0, ranked.length, ...closed);
	// A generic word ("Week") only leads when no other phrase is shared by as many tabs.
	const best = ranked.find((c) => !isGeneric(c.text));
	return best && best.tabs >= ranked[0].tabs ? [best, ...ranked.filter((c) => c !== best)] : ranked;
}

// A cluster of two subjects ("Software Testing", "Software Engineering") is cut in two when each
// has its own multi-word phrase shared by 2+ tabs; embeddings can't tell such titles apart.
function splitByPhrase(members, tabs, common) {
	if (members.length < 4) return [members];
	const skip = new Set([...members.map((i) => siteName(tabs[i].domain)), ...common]);
	const lead = sharedPhrases(members, tabs, skip).find((c) => c.words > 1);
	if (!lead) return [members];
	const has = (i) => titlePhrases(tabs[i].title || "", skip).has(lead.key);
	const inside = members.filter(has);
	const rest = members.filter((i) => !has(i));
	if (rest.length < 2 || !sharedPhrases(rest, tabs, skip).some((c) => c.words > 1)) return [members];
	return [...splitByPhrase(inside, tabs, common), ...splitByPhrase(rest, tabs, common)];
}

// With a model, the label is the candidate closest in meaning to the group as a whole, weighted
// by how many of its tabs use the phrase, instead of whichever phrase happens to be most common.
async function labelByMeaning(infos, fields, embed, tabs) {
	const withPhrases = infos.filter((info) => info.source === "shared phrase");
	const texts = withPhrases.flatMap((info) => info.candidates.map((c) => c.text));
	if (texts.length === 0) return;
	const vectors = await embed(texts);
	let next = 0;
	for (const info of withPhrases) {
		const centroid = new Array(vectors[0].length).fill(0);
		for (const i of info.members) fields.vectors[i][0]?.forEach((v, d) => (centroid[d] += v));
		const scored = info.candidates.map((c) => ({
			text: c.text,
			tabs: c.tabs,
			score: Math.round(dense(vectors[next++], centroid) * Math.sqrt(c.tabs / info.members.length) * 100) / 100,
		}));
		// On a tie the phrase found in fewer tabs overall is the more specific one ("Zen" over "Tab").
		const spread = (text) => tabs.filter((tab) => tab.title.toLowerCase().includes(text.toLowerCase())).length;
		scored.sort((a, b) => b.score - a.score || spread(a.text) - spread(b.text));
		info.candidates = scored;
		info.label = displayLabel(scored[0].text);
	}
}

// A word from a single title is that tab's quirk, not the group's topic, so it can't name it.
function topKeywords(members, tabs, vectors, skip, count) {
	const inTitles = new Map();
	for (const i of members) for (const w of new Set(tokenize(tabs[i].title))) inTitles.set(w, (inTitles.get(w) || 0) + 1);
	const sums = new Map();
	for (const i of members) for (const [w, v] of vectors[i]) sums.set(w, (sums.get(w) || 0) + v);
	return [...sums.entries()]
		.filter(([w]) => inTitles.get(w) >= 2 && !skip.has(w))
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, count)
		.map(([w]) => w);
}

// With the topic model, a group is named from its keywords and the three titles most typical of it.
// Projects keep their repo or subreddit name, groups with no shared words keep their site name, and a group the model can't name keeps its rule-based label.
async function nameByModel(infos, tabs, vectors, sim, common, name) {
	for (const info of infos) {
		// No shared words means no shared topic (two unrelated YouTube videos): the site is the better name.
		if (info.source === "project" || info.source === "site") continue;
		const { members } = info;
		const sites = new Set(members.map((i) => siteName(tabs[i].domain)));
		const keywords = topKeywords(members, tabs, vectors, new Set([...sites, ...common]), 3);
		// The site suffix was stripped from the titles, so a one-site group would lose "Cloudflare".
		if (sites.size === 1 && [...sites][0]) keywords.unshift([...sites][0]);
		const typical = (i) => members.reduce((total, j) => total + sim[i][j], 0);
		const seen = new Set();
		const titles = members
			.filter((i) => !seen.has(tabs[i].title) && seen.add(tabs[i].title))
			.sort((a, b) => typical(b) - typical(a))
			.map((i) => tabs[i].title);
		const label = await name(keywords, titles);
		if (!label || isGeneric(label)) continue;
		info.candidates = [{ text: info.label, tabs: members.length }, ...info.candidates];
		info.label = displayLabel(label);
		info.source = "topic model";
	}
}

// Prefer the shared project (repo, subreddit...), then a phrase the titles share, then top keywords.
function labelFor(members, tabs, vectors, common) {
	const projects = new Set(members.map((i) => tabs[i].project));
	if (projects.size === 1 && !projects.has("")) {
		return { label: titleCase(tabs[members[0]].projectName), source: "project", candidates: [] };
	}
	const sites = new Set(members.map((i) => siteName(tabs[i].domain)));
	const skip = new Set([...sites, ...common]);
	const phrases = sharedPhrases(members, tabs, skip);
	if (phrases.length > 0) {
		return { label: displayLabel(phrases[0].text), source: "shared phrase", candidates: phrases.slice(0, MAX_CANDIDATES) };
	}
	const ranked = topKeywords(members, tabs, vectors, skip, 2).map(titleCase);
	const named = sites.size === 1 && members.map((i) => tabs[i].meta?.siteName).find(Boolean);
	const site = named || titleCase([...sites][0] || "Files");
	return { label: ranked.join(" ") || site, source: ranked.length ? "keywords" : "site", candidates: ranked };
}

// Words in most tabs (a username, the site) would otherwise win every label.
function commonTerms(vectors) {
	const df = new Map();
	for (const v of vectors) for (const w of v.keys()) df.set(w, (df.get(w) || 0) + 1);
	return new Set([...df].filter(([, n]) => vectors.length >= 6 && n / vectors.length > COMMON_WORD_SHARE).map(([w]) => w));
}

// Drops words that appear in most titles so they stop pulling unrelated tabs together.
export function stripCommonWords(titles, { min = 6, share = COMMON_WORD_SHARE } = {}) {
	if (titles.length < min) return titles;
	const words = titles.map((t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) || []));
	const df = new Map();
	for (const set of words) for (const w of set) df.set(w, (df.get(w) || 0) + 1);
	const common = [...df].filter(([, n]) => n / titles.length > share).map(([w]) => w);
	if (common.length === 0) return titles;
	const escaped = common.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const pattern = new RegExp(`(?<![\\p{L}\\p{N}_-])(${escaped.join("|")})(?![\\p{L}\\p{N}_-])`, "giu");
	return titles.map((t) => t.replace(pattern, " ").replace(/\s+/g, " ").trim() || t);
}

// `name(keywords, titles)` writes a group's name (see nameGroup in embed.js) and returns "" for none.
// `minSize` is the fewest tabs a group may have (smaller ones go to Other); `maxSize` 0 means no limit.
// `existing` is groups the user already has ({ groupId, label, tabs }): a new tab that fits one
// joins it and the group keeps its name. One without a groupId is a group the user had before
// (see memory.js): it takes tabs from any window, and comes back only when `minSize` tabs fit it.
// `suggestOnly` returns just those joins: no new groups and no Other.
export async function groupTabsBuiltin(newTabs, { embed, name, minSize = 2, maxSize = 0, existing = [], suggestOnly = false } = {}) {
	const originalTabs = [...newTabs, ...existing.flatMap((g) => g.tabs)];
	const tabs = prepareTabs(originalTabs);
	const termVectors = buildVectors(tabs);
	const fields = embed ? await embedFields(tabs, embed) : null;
	const sim = similarityMatrix(tabs, termVectors, fields?.vectors);
	const threshold = embed ? adaptiveThreshold(sim, EMBED_MERGE_THRESHOLD) : MERGE_THRESHOLD;

	let next = newTabs.length;
	const anchors = existing.map((g) => ({ ...g, members: g.tabs.map(() => next++), joined: [] }));
	const open = [];
	for (let i = 0; i < newTabs.length; i++) {
		let best = null, bestLink = threshold;
		for (const g of anchors) {
			if (g.groupId !== undefined && g.tabs[0].windowId !== tabs[i].windowId) continue;
			if (maxSize && g.members.length + g.joined.length >= maxSize) continue;
			// The closest member, not the average: a group often spans sites (a project's site and its
			// repo), and a tab only needs to fit one part of it.
			const link = Math.max(...g.members.map((j) => sim[i][j]));
			if (link >= bestLink) { best = g; bestLink = link; }
		}
		if (best) best.joined.push(i);
		else open.push(i);
	}
	for (const g of anchors) {
		if (g.groupId === undefined && g.joined.length < minSize) open.push(...g.joined.splice(0));
	}
	open.sort((a, b) => a - b);

	const common = commonTerms(termVectors);
	const clusters = suggestOnly ? [] : cluster(open, sim, threshold)
		.flatMap((c) => splitLoose(c, sim))
		.flatMap((c) => splitByPhrase(c, tabs, common))
		.flatMap((c) => capSize(c, sim, maxSize));

	const kept = clusters.filter((c) => c.length >= minSize);
	const loose = [];
	for (const i of clusters.filter((c) => c.length < minSize).flat()) {
		let best = null, bestLink = threshold * ATTACH_SHARE;
		for (const c of kept) {
			if (maxSize && c.length >= maxSize) continue;
			const link = c.reduce((total, j) => total + sim[i][j], 0) / c.length;
			if (link >= bestLink) { best = c; bestLink = link; }
		}
		if (best) best.push(i);
		else loose.push(i);
	}

	// Leftovers from one site still say something: "GitHub" beats "Other".
	const bySite = new Map();
	for (const i of loose.splice(0)) {
		const site = siteName(tabs[i].domain);
		bySite.set(site, [...(bySite.get(site) || []), i]);
	}
	for (const [site, members] of bySite) {
		if (site && members.length >= minSize) kept.push(...capSize(members, sim, maxSize));
		else loose.push(...members);
	}

	const infos = kept.map((members) => ({ ...labelFor(members, tabs, termVectors, common), members }));
	if (embed) await labelByMeaning(infos, fields, embed, tabs);
	if (name) await nameByModel(infos, tabs, termVectors, sim, common, name);
	if (loose.length > 0) infos.push({ label: "Other", source: "no close match", candidates: [], members: loose });

	// Existing groups come first and keep their names; only new groups need unique labels.
	const joins = anchors.filter((g) => g.joined.length > 0);
	const labelInfo = [...joins.map((g) => ({ source: "existing group", candidates: [], members: g.joined })), ...infos];
	const groups = [
		...joins.map((g) => ({ label: g.label, groupId: g.groupId, tabIds: g.joined.map((i) => tabs[i].id) })),
		...infos.map((info) => ({ label: info.label, tabIds: info.members.map((i) => tabs[i].id) })),
	];

	// Two different clusters can end up with the same label; keep them distinguishable.
	const seen = new Map();
	for (const g of groups.filter((g) => !g.groupId)) {
		const n = (seen.get(g.label) || 0) + 1;
		seen.set(g.label, n);
		if (n === 1) continue;
		// "Week (Google)" says more than "Week 2" when the repeat comes from one site.
		const sites = new Set(g.tabIds.map((id) => siteName(tabs.find((t) => t.id === id).domain)));
		g.label = sites.size === 1 && [...sites][0] ? `${g.label} (${titleCase([...sites][0])})` : `${g.label} ${n}`;
	}
	const debug = buildDebug(originalTabs, tabs, sim, groups, labelInfo, fields?.texts, embed ? threshold : null);
	debug.tabs = debug.tabs.slice(0, newTabs.length);
	return { groups, debug };
}

// What the grouper saw and decided, for the Debug section in settings.
function buildDebug(originalTabs, tabs, sim, groups, labelInfo, fieldTexts, embedThreshold) {
	const round = (n) => Math.round(n * 100) / 100;
	return {
		method: embedThreshold ? "embeddings + keywords" : "keywords only",
		mergeThreshold: Math.round((embedThreshold || MERGE_THRESHOLD) * 1000) / 1000,
		tabs: tabs.map((tab, i) => {
			let nearest = -1;
			for (let j = 0; j < tabs.length; j++) if (j !== i && (nearest < 0 || sim[i][j] > sim[i][nearest])) nearest = j;
			return {
				id: tab.id,
				title: originalTabs[i].title,
				url: tab.url,
				discarded: tab.discarded,
				pageDetails: tab.meta || null,
				pageError: tab.metaError,
				embeddedText: fieldTexts ? Object.fromEntries(["title", "description", "context"].map((k, n) => [k, fieldTexts[i][n]])) : null,
				nearest: nearest < 0 ? null : { id: tabs[nearest].id, similarity: round(sim[i][nearest]) },
			};
		}),
		groups: groups.map((g, n) => {
			const { members, source, candidates } = labelInfo[n];
			let total = 0, pairs = 0;
			for (let a = 0; a < members.length; a++) for (let b = a + 1; b < members.length; b++, pairs++) total += sim[members[a]][members[b]];
			return { label: g.label, labelSource: source, labelCandidates: candidates, averageSimilarity: pairs ? round(total / pairs) : null, tabIds: g.tabIds };
		}),
	};
}
