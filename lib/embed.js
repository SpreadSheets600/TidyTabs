import { pipeline, env } from "@huggingface/transformers";

const browserAPI = globalThis.browser || globalThis.chrome;

// Everything is bundled with the extension (see tools/assets.mjs): no network at runtime.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = browserAPI.runtime.getURL("models/");
// No `mjs` entry: the bundled runtime then uses its embedded loader, since a service worker can't import() one.
env.backends.onnx.wasm.wasmPaths = { wasm: browserAPI.runtime.getURL("ort/ort-wasm-simd-threaded.wasm") };
env.backends.onnx.wasm.numThreads = 1;

let extractor;

export async function embedTexts(texts) {
	extractor ??= pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8" });
	const output = await (await extractor)(texts, { pooling: "mean", normalize: true });
	return output.tolist();
}
