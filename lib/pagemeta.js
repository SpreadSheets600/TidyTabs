const browserAPI = globalThis.browser || globalThis.chrome;

const ALL_URLS = { origins: ["<all_urls>"] };
const TAB_TIMEOUT_MS = 3000;

export function hasPageAccess() {
	return browserAPI.permissions.contains(ALL_URLS);
}

export function requestPageAccess() {
	return browserAPI.permissions.request(ALL_URLS);
}

// Runs inside the page, so it must not reference anything outside itself.
function readPage() {
	const clip = (text, max) => (text || "").replace(/\s+/g, " ").trim().slice(0, max);
	const meta = (selector) => clip(document.querySelector(selector)?.content, 300);

	let ldType = "";
	for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
		try {
			const data = JSON.parse(script.textContent);
			const node = Array.isArray(data) ? data[0] : data["@graph"]?.[0] || data;
			const type = [].concat(node?.["@type"] || [])[0];
			if (type) {
				ldType = String(type);
				break;
			}
		} catch {}
	}

	return {
		siteName: meta('meta[property="og:site_name"]'),
		type: meta('meta[property="og:type"]'),
		ldType,
		description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
		keywords: meta('meta[name="keywords"]') || meta('meta[property="article:tag"]'),
		section: meta('meta[property="article:section"]'),
		heading: clip(document.querySelector("h1")?.textContent, 150),
	};
}

function inject(tabId) {
	if (browserAPI.scripting) {
		return browserAPI.scripting.executeScript({ target: { tabId }, func: readPage }).then(([r]) => r?.result);
	}
	// Firefox MV2 has no scripting API.
	return browserAPI.tabs.executeScript(tabId, { code: `(${readPage})()` }).then(([r]) => r);
}

const CACHE_KEY = "pageCache";
// Oldest pages go first.
const MAX_PAGES = 500;
let pages;

// Keyed without the query and hash: those can hold tokens and codes, and the description rarely
// depends on them.
function pageKey(url) {
	try {
		const { origin, pathname } = new URL(url);
		return origin + pathname;
	} catch {
		return "";
	}
}

async function loadPages() {
	pages ??= new Map((await browserAPI.storage.local.get(CACHE_KEY))[CACHE_KEY] || []);
	return pages;
}

async function remember(url, meta) {
	const known = await loadPages();
	const key = pageKey(url);
	if (!key) return;
	known.delete(key);
	known.set(key, meta);
	while (known.size > MAX_PAGES) known.delete(known.keys().next().value);
}

function savePages() {
	return browserAPI.storage.local.set({ [CACHE_KEY]: [...pages] });
}

export async function clearPageCache() {
	pages = undefined;
	await browserAPI.storage.local.remove(CACHE_KEY);
}

// Called as a tab finishes loading, so details are on hand later even if the browser discards the
// tab. Private windows are never read.
export async function rememberPage(tab) {
	if (tab.incognito || !/^https?:/.test(tab.url || "")) return;
	const meta = await inject(tab.id).catch(() => null);
	if (!meta) return;
	await remember(tab.url, meta);
	await savePages();
}

// Fills `tab.meta` with page details, from the live page or else from the cache. A tab that can't
// be read (discarded, still loading, blocked by the site) and has nothing cached gets
// `tab.metaError`, and grouping falls back to its title and URL.
export async function collectPageMeta(tabs) {
	const known = await loadPages();
	await Promise.all(
		tabs.map(async (tab) => {
			let timer;
			const timeout = new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error("timed out")), TAB_TIMEOUT_MS);
			});
			try {
				tab.meta = (await Promise.race([inject(tab.id), timeout])) || undefined;
				if (!tab.meta) tab.metaError = "no result";
				else await remember(tab.url, tab.meta);
			} catch (error) {
				tab.metaError = String(error?.message || error);
				tab.meta = known.get(pageKey(tab.url));
			} finally {
				clearTimeout(timer);
			}
		}),
	);
	await savePages();
}
