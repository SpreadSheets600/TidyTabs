// Built-in grouping: no server, no API key, no download. Tabs are turned into
// weighted word vectors (TF-IDF over title, domain and URL path) and clustered
// bottom-up. `embed` swaps in sentence embeddings (see embed.js).

const STOPWORDS = new Set(
	`a about after all also an and any are as at be been but by can com did do does for from get had has have how i if in into is it its just more my new no not of on one or org our out so than that the their them then there these they this to up us use was we were what when where which who why will with you your www http https html php amp vs via`.split(/\s+/),
);

// Only tabs from the same project (site plus first two path segments, e.g. one GitHub repo
// or one subreddit) get a boost. A site-wide boost merged every GitHub tab into one group.
const SAME_PROJECT_BOOST = 0.15;
const MERGE_THRESHOLD = 0.12;
// Sentence embeddings are denser than TF-IDF: related tabs score ~0.3-0.6, unrelated ~0-0.2.
const EMBED_MERGE_THRESHOLD = 0.25;
const MAX_GROUPS = 10;
const MIN_CLUSTER_SIZE = 2;
// A word in most titles (your username on every GitHub tab) says nothing about topic.
const COMMON_WORD_SHARE = 0.5;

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

export function tokenize(text = "") {
	return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
		.filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w))
		.map(stem);
}

function pathWords(url = "") {
	try {
		return new URL(url).pathname;
	} catch {
		return "";
	}
}

function projectSegments(tab) {
	return pathWords(tab.url).split("/").filter(Boolean).slice(0, 2);
}

function projectKey(tab) {
	const segments = projectSegments(tab);
	return segments.length === 2 ? `${siteName(tab.domain)}/${segments.join("/")}`.toLowerCase() : "";
}

function tabTerms(tab) {
	const terms = new Map();
	const add = (word, weight) => terms.set(word, (terms.get(word) || 0) + weight);
	for (const w of tokenize(tab.title)) add(w, 1);
	for (const w of tokenize(pathWords(tab.url))) add(w, 0.5);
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

function cosine(a, b) {
	if (Array.isArray(a)) {
		let dot = 0, na = 0, nb = 0;
		for (let i = 0; i < a.length; i++) {
			dot += a[i] * b[i];
			na += a[i] * a[i];
			nb += b[i] * b[i];
		}
		return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
	}
	const [small, big] = a.size < b.size ? [a, b] : [b, a];
	let dot = 0;
	for (const [w, v] of small) {
		const o = big.get(w);
		if (o) dot += v * o;
	}
	return dot;
}

function similarityMatrix(tabs, vectors) {
	const n = tabs.length;
	const sim = Array.from({ length: n }, () => new Array(n).fill(0));
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			let s = cosine(vectors[i], vectors[j]);
			const project = projectKey(tabs[i]);
			if (project && project === projectKey(tabs[j])) s = Math.min(1, s + SAME_PROJECT_BOOST);
			sim[i][j] = sim[j][i] = s;
		}
	}
	return sim;
}

// Average-linkage agglomerative clustering. Stops when nothing is similar enough,
// then keeps merging the closest pair until at most MAX_GROUPS real groups remain.
export function cluster(tabs, vectors, { threshold = MERGE_THRESHOLD, maxGroups = MAX_GROUPS } = {}) {
	const sim = similarityMatrix(tabs, vectors);
	let clusters = tabs.map((_, i) => [i]);

	const link = (a, b) => {
		let total = 0;
		for (const i of a) for (const j of b) total += sim[i][j];
		return total / (a.length * b.length);
	};

	const real = () => clusters.filter((c) => c.length >= MIN_CLUSTER_SIZE).length;

	for (;;) {
		let best = -1, bi = -1, bj = -1;
		for (let i = 0; i < clusters.length; i++) {
			for (let j = i + 1; j < clusters.length; j++) {
				const s = link(clusters[i], clusters[j]);
				if (s > best) { best = s; bi = i; bj = j; }
			}
		}
		if (bi < 0) break;
		const mustMerge = real() > maxGroups;
		if (best < threshold && !mustMerge) break;
		clusters[bi] = clusters[bi].concat(clusters[bj]);
		clusters.splice(bj, 1);
	}
	return clusters;
}

function titleCase(word) {
	return word.charAt(0).toUpperCase() + word.slice(1);
}

// Prefer the shared project (repo, subreddit...), then the top keywords, then the site.
function labelFor(members, tabs, vectors, common) {
	const projects = new Set(members.map((i) => projectKey(tabs[i])));
	if (projects.size === 1 && !projects.has("")) {
		return titleCase(projectSegments(tabs[members[0]])[1]);
	}
	const sites = new Set(members.map((i) => siteName(tabs[i].domain)));
	const sums = new Map();
	for (const i of members) for (const [w, v] of vectors[i]) sums.set(w, (sums.get(w) || 0) + v);
	const ranked = [...sums.entries()]
		.filter(([w]) => !sites.has(w) && !common.has(w))
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 2)
		.map(([w]) => titleCase(w));
	return ranked.join(" ") || titleCase([...sites][0] || "Other");
}

// Words in most tabs (a username, the site) would otherwise win every label.
function commonTerms(vectors) {
	const df = new Map();
	for (const v of vectors) for (const w of v.keys()) df.set(w, (df.get(w) || 0) + 1);
	return new Set([...df].filter(([, n]) => vectors.length >= 6 && n / vectors.length > COMMON_WORD_SHARE).map(([w]) => w));
}

// Drops words that appear in most titles so they stop pulling unrelated tabs together.
export function stripCommonWords(titles) {
	if (titles.length < 6) return titles;
	const words = titles.map((t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) || []));
	const df = new Map();
	for (const set of words) for (const w of set) df.set(w, (df.get(w) || 0) + 1);
	const common = [...df].filter(([, n]) => n / titles.length > COMMON_WORD_SHARE).map(([w]) => w);
	if (common.length === 0) return titles;
	const escaped = common.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const pattern = new RegExp(`(?<![\\p{L}\\p{N}_-])(${escaped.join("|")})(?![\\p{L}\\p{N}_-])`, "giu");
	return titles.map((t) => t.replace(pattern, " ").replace(/\s+/g, " ").trim() || t);
}

export async function groupTabsBuiltin(tabs, { embed } = {}) {
	const vectors = embed ? await embed(stripCommonWords(tabs.map((t) => t.title))) : buildVectors(tabs);
	const clusters = cluster(tabs, vectors, embed ? { threshold: EMBED_MERGE_THRESHOLD } : {});

	const termVectors = embed ? buildVectors(tabs) : vectors;
	const common = commonTerms(termVectors);
	const groups = [];
	const loose = [];
	for (const members of clusters) {
		if (members.length < MIN_CLUSTER_SIZE) {
			loose.push(...members);
			continue;
		}
		groups.push({ label: labelFor(members, tabs, termVectors, common), tabIds: members.map((i) => tabs[i].id) });
	}
	if (loose.length > 0) {
		groups.push({ label: "Other", tabIds: loose.map((i) => tabs[i].id) });
	}

	// Two different clusters can end up with the same label; keep them distinguishable.
	const seen = new Map();
	for (const g of groups) {
		const n = (seen.get(g.label) || 0) + 1;
		seen.set(g.label, n);
		if (n > 1) g.label = `${g.label} ${n}`;
	}
	return { groups };
}
