// Mozilla's tab-title models: an embedding model (MiniLM fine-tuned on pairs of tab titles) and a
// small T5 that writes a 1-3 word name for a group of titles. Pinned so an upstream change can't
// alter what users run. Kept free of browser APIs so tools/eval.mjs can share it.
export const MODEL = "Mozilla/smart-tab-embedding";
export const TOPIC_MODEL = "Mozilla/smart-tab-topic";
export const MODEL_REVISION = "ddd107757e101aae901ee8667f8ac309dc7f3e93";
export const TOPIC_REVISION = "91a6ebc0318de964b0e318c89ba01514746aadb8";

// The model answers "None" when unsure and "Adult Content" for explicit titles; neither is a name.
const NO_NAME = /^(none|adult content)$/i;

// The prompt format the topic model was trained on: up to three keywords and three titles.
export function topicPrompt(keywords, titles) {
	return `Topic from keywords: ${keywords.slice(0, 3).join(",")}. titles: \n${titles.slice(0, 3).join("\n")}`;
}

// Returns "" when the model has no usable name. It sometimes repeats a word ("Goa Goa Travel").
export function cleanName(text) {
	const name = text.trim();
	return NO_NAME.test(name) ? "" : [...new Set(name.split(/\s+/))].join(" ");
}
