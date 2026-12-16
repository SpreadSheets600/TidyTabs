// Copies the ONNX runtime binary and fetches the MiniLM model into public/ so the extension
// ships everything it needs and never loads code or weights from the network at runtime.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";

const MODEL = "Xenova/all-MiniLM-L6-v2";
const MODEL_FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_quantized.onnx"];

mkdirSync("public/ort", { recursive: true });
cpSync("node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "public/ort/ort-wasm-simd-threaded.wasm");

for (const f of MODEL_FILES) {
	const dest = `public/models/${MODEL}/${f}`;
	if (existsSync(dest)) continue;
	const res = await fetch(`https://huggingface.co/${MODEL}/resolve/main/${f}`);
	if (!res.ok) throw new Error(`Failed to fetch ${f}: ${res.status}`);
	mkdirSync(dest.slice(0, dest.lastIndexOf("/")), { recursive: true });
	writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}
