import { pipeline, env } from "@huggingface/transformers";

const browserAPI = globalThis.browser || globalThis.chrome;

export const MODEL = "Xenova/all-MiniLM-L12-v2";
// Pinned so an upstream change can't alter what users run.
const MODEL_REVISION = "beeb2e4b69e95f188a15cc2e90d09fd035dac229";
const MODEL_FILE = "onnx/model_quantized.onnx";

// The model weights are downloaded once after install and kept in the Cache API. The runtime
// itself (JS and wasm) is bundled with the extension (see tools/assets.mjs).
env.allowRemoteModels = true;
env.allowLocalModels = false;
// No `mjs` entry: the bundled runtime then uses its embedded loader, since a service worker can't import() one.
env.backends.onnx.wasm.wasmPaths = { wasm: browserAPI.runtime.getURL("ort/ort-wasm-simd-threaded.wasm") };
env.backends.onnx.wasm.numThreads = 1;

let extractor;

function load(progress_callback) {
	extractor ??= pipeline("feature-extraction", MODEL, { dtype: "q8", revision: MODEL_REVISION, progress_callback }).catch((error) => {
		extractor = undefined;
		throw error;
	});
	return extractor;
}

// Fetches the weights if they aren't cached yet. `onProgress` gets 0-100.
export async function downloadModel(onProgress) {
	await load((p) => {
		if (p.status === "progress_total") onProgress?.(Math.round(p.progress));
	});
}

export async function isModelDownloaded() {
	const cache = await caches.open(env.cacheKey);
	return (await cache.keys()).some((req) => req.url.includes(MODEL) && req.url.endsWith(MODEL_FILE));
}

const CACHE_KEY = "embedCache";
// Oldest entries go first. 3000 vectors of 384 numbers is a few MB in storage.
const MAX_CACHED = 3000;
let cache;

async function loadCache() {
	if (cache) return cache;
	const stored = (await browserAPI.storage.local.get(CACHE_KEY))[CACHE_KEY];
	cache = new Map(stored?.revision === MODEL_REVISION ? stored.entries : []);
	return cache;
}

// Vectors are cached by text, so repeat and auto runs only embed tabs that changed.
export async function embedTexts(texts) {
	const known = await loadCache();
	const missing = [...new Set(texts.filter((t) => !known.has(t)))];
	if (missing.length > 0) {
		const output = await (await load())(missing, { pooling: "mean", normalize: true });
		output.tolist().forEach((vector, i) => known.set(missing[i], vector.map((v) => Math.round(v * 1e4) / 1e4)));
		while (known.size > MAX_CACHED) known.delete(known.keys().next().value);
		await browserAPI.storage.local.set({ [CACHE_KEY]: { revision: MODEL_REVISION, entries: [...known] } });
	}
	return texts.map((t) => known.get(t));
}
