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

// Fills `tab.meta` with page details. A tab that can't be read (discarded, still loading, blocked by
// the site) gets `tab.metaError` instead, and grouping falls back to its title and URL.
export async function collectPageMeta(tabs) {
	await Promise.all(
		tabs.map(async (tab) => {
			let timer;
			const timeout = new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error("timed out")), TAB_TIMEOUT_MS);
			});
			try {
				tab.meta = (await Promise.race([inject(tab.id), timeout])) || undefined;
				if (!tab.meta) tab.metaError = "no result";
			} catch (error) {
				tab.metaError = String(error?.message || error);
			} finally {
				clearTimeout(timer);
			}
		}),
	);
}
