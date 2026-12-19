// Groups the tabs in each fixture with the real Mozilla models and checks the expected groups.
// Usage: npm run eval [fixture.json ...]. A fixture is { tabs: [{ id, title, url, meta? }],
// together?: [[id, ...], ...] }; each listed set must land in one group, and no two sets in the same one.
// EVAL_VERBOSE=1 prints each topic-model prompt. Add a window by saving Settings → Debug (redact personal details) as a fixture.
import { readFileSync, readdirSync } from "node:fs";
import { pipeline, env } from "@huggingface/transformers";
import { groupTabsBuiltin } from "../lib/builtin.js";
import { MODEL, TOPIC_MODEL, MODEL_REVISION, TOPIC_REVISION, topicPrompt, cleanName } from "../lib/models.js";

const dir = "tests/fixtures";
const files = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => `${dir}/${f}`);

env.cacheDir = ".cache/models";
const extractor = await pipeline("feature-extraction", MODEL, { dtype: "q8", revision: MODEL_REVISION });
const namer = await pipeline("text2text-generation", TOPIC_MODEL, { dtype: "q8", revision: TOPIC_REVISION });
const embed = async (texts) => (await extractor(texts, { pooling: "mean", normalize: true })).tolist();
const name = async (keywords, titles) => {
	const prompt = topicPrompt(keywords, titles);
	if (process.env.EVAL_VERBOSE) console.log("prompt:", JSON.stringify(prompt));
	return cleanName((await namer(prompt, { max_new_tokens: 12 }))[0].generated_text);
};

let failed = 0;
for (const file of files) {
	const { tabs, together = [] } = JSON.parse(readFileSync(file, "utf-8"));
	const input = tabs.map((tab, i) => ({ windowId: 1, index: i, ...tab, domain: new URL(tab.url).hostname }));
	const { groups, debug } = await groupTabsBuiltin(input, { embed, name });
	console.log(`\n${file} (threshold ${debug.mergeThreshold})`);
	for (const g of groups) console.log(`  ${g.label.padEnd(24)} ${g.tabIds.length} tabs: ${g.tabIds.map((id) => input.find((t) => t.id === id).title.slice(0, 26)).join(" | ")}`);

	const groupOf = (id) => groups.find((g) => g.tabIds.includes(id));
	for (const set of together) {
		const split = new Set(set.map(groupOf)).size > 1;
		if (split) console.log(`  FAIL ${set.join(",")} should be one group`);
		failed += split;
	}
	const leads = together.map((set) => groupOf(set[0]));
	if (new Set(leads).size < leads.length) {
		console.log("  FAIL two expected sets share a group");
		failed++;
	}
}
process.exit(failed ? 1 : 0);
