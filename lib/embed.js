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

export async function embedTexts(texts) {
	const output = await (await load())(texts, { pooling: "mean", normalize: true });
	return output.tolist();
}
