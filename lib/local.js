import { SYSTEM_PROMPT, parseResponse } from "./openrouter.js";

// Local OpenAI-compatible servers: Ollama, LM Studio, llama.cpp server, vLLM...

const MAX_TITLE = 80;

export function normalizeBaseUrl(input) {
	let url = (input || "").trim();
	if (!url) {
		return "";
	}
	if (!/^https?:\/\//i.test(url)) {
		url = `http://${url}`;
	}
	try {
		const parsed = new URL(url);
		const path = parsed.pathname.replace(/\/+$/, "");
		return `${parsed.origin}${path || "/v1"}`;
	} catch {
		return "";
	}
}

// Small local models have small context windows (Ollama defaults to 2-4k tokens and
// silently truncates), so send much less per tab than we do for hosted models.
export function compactTabData(tabs) {
	return tabs.map((t) => {
		let path = "";
		try {
			const u = new URL(t.url);
			path = u.pathname.split("/").filter(Boolean).slice(0, 4).join("/");
		} catch {}
		return {
			id: t.id,
			title: (t.title || "").slice(0, MAX_TITLE),
			url: path ? `${t.domain}/${path}` : t.domain,
		};
	});
}

function describeNetworkError(baseUrl) {
	return (
		`Can't reach the local server at ${baseUrl}. Is Ollama or LM Studio running? ` +
		`For Ollama, start it with OLLAMA_ORIGINS="chrome-extension://*" (or moz-extension://* on Firefox).`
	);
}

async function post(baseUrl, body) {
	let response;
	try {
		response = await fetch(`${baseUrl}/chat/completions`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	} catch {
		throw new Error(describeNetworkError(baseUrl));
	}

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		const detail = data.error?.message || (typeof data.error === "string" ? data.error : "");
		if (response.status === 403) {
			throw new Error("Local server refused the request (403). For Ollama set OLLAMA_ORIGINS=\"chrome-extension://*\" and restart it.");
		}
		if (response.status === 404) {
			throw new Error(detail || `Model "${body.model}" not found on the local server.`);
		}
		throw new Error(detail || `Local server error: ${response.status}`);
	}
	return response.json();
}

export async function callLocal(baseUrlInput, model, prompt, attempt = 0) {
	const baseUrl = normalizeBaseUrl(baseUrlInput);
	if (!baseUrl) {
		throw new Error("Local server URL is not valid");
	}
	if (!model) {
		throw new Error("Choose a model name for the local server");
	}

	// No response_format: LM Studio rejects "json_object", and parseResponse copes with fences/prose.
	const data = await post(baseUrl, {
		model,
		messages: [
			{ role: "system", content: SYSTEM_PROMPT },
			{ role: "user", content: prompt },
		],
		temperature: 0.2,
		max_tokens: 2048,
		stream: false,
	});

	const text = data.choices?.[0]?.message?.content;
	if (!text) {
		throw new Error("Empty response from local model");
	}

	try {
		return parseResponse(text);
	} catch (error) {
		if (attempt < 1) {
			return callLocal(baseUrl, model, prompt, attempt + 1);
		}
		throw new Error(`Local model did not return valid JSON (${error.message}). Try a larger or instruction-tuned model.`);
	}
}

export async function listLocalModels(baseUrlInput) {
	const baseUrl = normalizeBaseUrl(baseUrlInput);
	if (!baseUrl) {
		throw new Error("Local server URL is not valid");
	}
	let response;
	try {
		response = await fetch(`${baseUrl}/models`);
	} catch {
		throw new Error(describeNetworkError(baseUrl));
	}
	if (!response.ok) {
		throw new Error(`Local server error: ${response.status}`);
	}
	const data = await response.json();
	return (data.data || []).map((m) => m.id).filter(Boolean);
}
