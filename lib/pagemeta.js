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

// Resolves to a Map of tab id -> page details. Tabs that can't be read (discarded, still loading,
// blocked by the site) are left out, and grouping falls back to their title and URL.
export async function collectPageMeta(tabs) {
	const timeout = new Promise((resolve) => setTimeout(resolve, TAB_TIMEOUT_MS));
	const results = await Promise.all(tabs.map((t) => Promise.race([inject(t.id).catch(() => null), timeout])));
	const byTab = new Map();
	tabs.forEach((t, i) => {
		if (results[i]) byTab.set(t.id, results[i]);
	});
	return byTab;
}
