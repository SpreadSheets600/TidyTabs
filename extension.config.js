import path from "node:path";

const dist = (pkg, file) => path.resolve("node_modules", pkg, "dist", file);

export default {
	config: (config) => {
		config.resolve.alias = {
			...config.resolve.alias,
			// The default "node" export condition pulls in node:fs; the extension needs the web build.
			"@huggingface/transformers$": dist("@huggingface/transformers", "transformers.web.js"),
			// CPU/WASM-only runtime: smaller, and the WebGPU build drags in Node-only imports.
			"onnxruntime-web/webgpu$": dist("onnxruntime-web", "ort.wasm.bundle.min.mjs"),
			// Node-only branches inside the runtime; never reached in the browser.
			"node:fs": false,
			"node:path": false,
			"node:url": false,
			"node:os": false,
		};
		// Keep `new URL(asset, import.meta.url)` untouched: bundling those emits a runtime that reads
		// document.baseURI, which throws in a service worker. The assets are served from public/ instead.
		config.module.parser = { ...config.module.parser, javascript: { ...config.module.parser?.javascript, url: false } };
		return config;
	},
};
