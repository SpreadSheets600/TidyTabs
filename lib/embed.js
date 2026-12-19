import { pipeline, env } from "@huggingface/transformers";
import { MODEL, TOPIC_MODEL, MODEL_REVISION, TOPIC_REVISION, topicPrompt, cleanName } from "./models.js";

export { MODEL };

const browserAPI = globalThis.browser || globalThis.chrome;

const MODEL_FILE = "onnx/model_quantized.onnx";
const TOPIC_FILE = "onnx/decoder_model_merged_quantized.onnx";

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

let namer;

function loadNamer(progress_callback) {
	namer ??= pipeline("text2text-generation", TOPIC_MODEL, { dtype: "q8", revision: TOPIC_REVISION, progress_callback }).catch((error) => {
		namer = undefined;
		throw error;
	});
	return namer;
}

// The embedding model is ~23 MB and the topic model ~57 MB, so they take this share of the progress bar.
const EMBED_PROGRESS_SHARE = 30;

// Fetches the weights if they aren't cached yet. `onProgress` gets 0-100.
export async function downloadModel(onProgress) {
	const report = (offset, share) => (p) => {
		if (p.status === "progress_total") onProgress?.(Math.round(offset + (p.progress * share) / 100));
	};
	await load(report(0, EMBED_PROGRESS_SHARE));
	await loadNamer(report(EMBED_PROGRESS_SHARE, 100 - EMBED_PROGRESS_SHARE));
}

export async function isModelDownloaded() {
	const urls = (await (await caches.open(env.cacheKey)).keys()).map((req) => req.url);
	const has = (model, file) => urls.some((url) => url.includes(model) && url.endsWith(file));
	return has(MODEL, MODEL_FILE) && has(TOPIC_MODEL, TOPIC_FILE);
}

// Names a group from its keywords and titles. Returns "" when the model has no usable name.
export async function nameGroup(keywords, titles) {
	const [{ generated_text }] = await (await loadNamer())(topicPrompt(keywords, titles), { max_new_tokens: 12 });
	return cleanName(generated_text);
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
