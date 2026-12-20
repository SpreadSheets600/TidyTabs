// An embedding model that compares titles, and Mozilla's small T5 that writes a 1-3 word name for a
// group of titles. Pinned so an upstream change can't alter what users run. Kept free of browser APIs
// so tools/eval.mjs can share it. bge-small tells related titles from unrelated ones better than
// Mozilla's smart-tab-embedding did on a real 80-tab window (0.98 vs 0.91 AUC); its cosines run 0.45-0.95.
export const MODEL = "Xenova/bge-small-en-v1.5";
export const TOPIC_MODEL = "Mozilla/smart-tab-topic";
export const MODEL_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";
export const TOPIC_REVISION = "91a6ebc0318de964b0e318c89ba01514746aadb8";

// The model answers "None" when unsure and "Adult Content" for explicit titles; neither is a name.
const NO_NAME = /^(none|adult content)$/i;

// The prompt format Firefox sends the topic model: keywords, then titles one per line.
export function topicPrompt(keywords, titles) {
	return `Topic from keywords: ${keywords.join(", ")}. titles: \n${titles.join(" \n")}`;
}

// Returns "" when the model has no usable name. Like Firefox, a name is cut before its first repeated
// word ("Goa Goa Travel" becomes "Goa"), comparing words without a plural s.
export function cleanName(text) {
	const name = text.trim();
	if (NO_NAME.test(name)) return "";
	const seen = new Set();
	const kept = [];
	for (const word of name.split(/\s+/)) {
		const base = word.toLowerCase().replace(/(?<=.{3})s$/, "");
		if (seen.has(base)) break;
		seen.add(base);
		kept.push(word);
	}
	return kept.join(" ");
}
