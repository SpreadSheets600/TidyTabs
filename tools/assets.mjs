// Copies the ONNX runtime binary into public/ so the extension ships its own code. Model weights
// are not bundled: the extension downloads them once after install (see lib/embed.js).
import { cpSync, mkdirSync } from "node:fs";

mkdirSync("public/ort", { recursive: true });
cpSync("node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "public/ort/ort-wasm-simd-threaded.wasm");
