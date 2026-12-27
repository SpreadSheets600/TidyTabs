import { normalizeBaseUrl } from "./local.js";

const browserAPI = globalThis.browser || globalThis.chrome;

export const API_SERVICES = {
	openrouter: { label: "OpenRouter", url: "https://openrouter.ai/api/v1", model: "openai/gpt-oss-120b:free" },
	anthropic: { label: "Claude", url: "https://api.anthropic.com/v1", model: "claude-haiku-5-5" },
	openai: { label: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-5.4-mini" },
};

export function findService(baseUrl) {
	return Object.keys(API_SERVICES).find((id) => API_SERVICES[id].url === baseUrl);
}

// The key travels with every request, so plain http is only allowed to this machine.
export function normalizeApiUrl(input) {
	let url = (input || "").trim().replace(/\/chat\/completions\/?$/, "");
	if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
	const normalized = normalizeBaseUrl(url);
	if (!normalized) return "";
	const { protocol, hostname } = new URL(normalized);
	return protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1" ? normalized : "";
}

// Must be called straight from a click, or the browser refuses to show the permission prompt.
export function requestApiAccess(baseUrl) {
	const { protocol, hostname } = new URL(baseUrl);
	return browserAPI.permissions.request({ origins: [`${protocol}//${hostname}/*`] });
}

export const SYSTEM_PROMPT = `You are a tab organization assistant. Your job is to analyze browser tabs and group them intelligently.

Rules:
- Group by project or task, not by website: same repository, course or trip go together.
- Prefer small, specific groups; split a group of more than 8 tabs unless it is one task.
- Label groups with the project or task name (1-3 words), never just the site name.
- Every tab must be assigned to exactly one group.
- If a tab doesn't fit well anywhere, put it in "Other".
- Never create empty groups.
- Respond with valid JSON only, no markdown, no explanation.

Output format:
{"groups":[{"label":"Group Name","tabIds":[1,2,3]}]}`;

export function buildPrompt(template, variables) {
	let prompt = template;

	for (const [key, value] of Object.entries(variables)) {
		const placeholder = `{{${key}}}`;
		const replacement = typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
		prompt = prompt.replace(new RegExp(placeholder, "g"), replacement);
	}

	return prompt;
}

export function parseResponse(text) {
	let jsonStr = text.trim();

	const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
	if (jsonMatch) {
		jsonStr = jsonMatch[1].trim();
	}

	const objectMatch = jsonStr.match(/\{[\s\S]*\}/);
	if (objectMatch) {
		jsonStr = objectMatch[0];
	}

	const parsed = JSON.parse(jsonStr);

	if (!parsed.groups || !Array.isArray(parsed.groups)) {
		throw new Error('Response missing "groups" array');
	}

	for (const group of parsed.groups) {
		if (typeof group.label !== "string" || !group.label.trim()) {
			throw new Error('Each group must have a non-empty "label" string');
		}
		if (!Array.isArray(group.tabIds)) {
			throw new Error('Each group must have a "tabIds" array');
		}
		group.tabIds = group.tabIds.map((id) => Number(id)).filter((id) => !isNaN(id));
	}

	return parsed;
}

async function post({ baseUrl, apiKey, body }) {
	const { host, hostname } = new URL(baseUrl);
	const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };
	// Anthropic turns away browser requests without this.
	if (hostname === "api.anthropic.com") headers["anthropic-dangerous-direct-browser-access"] = "true";

	let response;
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			response = await fetch(`${baseUrl}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) });
		} catch {
			throw new Error(`Can't reach ${host}. Check the API URL, then press Save in settings to allow access.`);
		}
		if (response.status < 500) break;
	}

	if (!response.ok) {
		const data = await response.json().catch(() => ({}));
		if (response.status === 401) throw new Error(`${host} rejected the API key`);
		if (response.status === 429) throw new Error("Rate limit exceeded. Please wait a moment.");
		throw new Error(data.error?.message || `API error from ${host}: ${response.status}`);
	}

	return response.json();
}

export async function callApi({ baseUrl, apiKey, model }, prompt) {
	if (!apiKey) {
		throw new Error("API key is required");
	}

	// Other services reject one or more of these: Claude refuses json_object and temperature,
	// OpenAI reasoning models refuse max_tokens. parseResponse copes without them.
	const extras = findService(baseUrl) === "openrouter" ? { temperature: 0.3, max_tokens: 4096, response_format: { type: "json_object" } } : {};

	const data = await post({
		baseUrl,
		apiKey,
		body: {
			model,
			messages: [
				{ role: "system", content: SYSTEM_PROMPT },
				{ role: "user", content: prompt },
			],
			...extras,
		},
	});

	const text = data.choices?.[0]?.message?.content;
	if (!text) {
		throw new Error("Empty response from the model");
	}

	return parseResponse(text);
}

export async function testApi({ baseUrl, apiKey, model }) {
	await post({ baseUrl, apiKey, body: { model, messages: [{ role: "user", content: 'Say "ok"' }] } });
}
