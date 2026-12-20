// Layer 1: broad categories. A site we know decides the category outright; otherwise the tab title
// is matched against each category's `about` phrases with the embedding model. Categories describe
// the kind of page, not the topic: topics are found in the layers after this one and may join
// tabs from different categories.
export const CATEGORIES = [
	{ name: "Video", sites: "youtube youtu twitch kick netflix primevideo hulu disneyplus crunchyroll vimeo dailymotion bilibili hotstar", about: ["watch a video", "streaming live", "movie or tv show", "anime episode"] },
	{ name: "Music", sites: "spotify soundcloud music.apple deezer bandcamp tidal", about: ["music album", "song lyrics", "playlist", "podcast episode"] },
	{ name: "Social", sites: "reddit twitter x facebook instagram linkedin discord threads mastodon bsky tumblr pinterest quora", about: ["social media post", "forum discussion thread", "chat messages"] },
	{ name: "Code", sites: "github gitlab bitbucket stackoverflow stackexchange npmjs pypi crates codepen codesandbox replit huggingface leetcode", about: ["source code repository", "programming question", "software library documentation", "developer tools"] },
	{ name: "Docs", sites: "docs.google drive.google sheets.google slides.google notion airtable office365 onedrive dropbox confluence figma canva", about: ["document or spreadsheet", "notes and notebook", "presentation slides"] },
	{ name: "Mail", sites: "mail.google gmail outlook proton yahoo calendar.google", about: ["email inbox", "calendar and meetings"] },
	{ name: "Shopping", sites: "amazon ebay flipkart etsy aliexpress walmart bestbuy myntra shopify", about: ["buy a product online", "price and reviews of a product", "shopping cart"] },
	{ name: "News", sites: "bbc cnn nytimes theguardian reuters bloomberg techcrunch theverge wired medium substack", about: ["news article", "breaking headlines", "blog post opinion"] },
	{ name: "AI", sites: "chatgpt openai claude anthropic gemini perplexity poe copilot", about: ["chat with an AI assistant", "large language model"] },
	{ name: "Learning", sites: "wikipedia coursera udemy khanacademy edx geeksforgeeks w3schools freecodecamp arxiv scholar", about: ["tutorial or course", "encyclopedia article", "research paper", "lecture notes"] },
	{ name: "Cloud", sites: "cloudflare vercel netlify aws.amazon console.cloud.google azure digitalocean heroku supabase firebase render", about: ["cloud hosting dashboard", "server deployment"] },
	{ name: "Games", sites: "steampowered steamcommunity epicgames itch roblox gog ign", about: ["video game", "game guide and walkthrough"] },
	{ name: "Finance", sites: "paypal stripe coinbase binance zerodha groww robinhood tradingview", about: ["bank account and payments", "stocks and crypto trading"] },
	{ name: "Travel", sites: "booking airbnb expedia tripadvisor makemytrip skyscanner maps.google", about: ["hotel and flight booking", "travel destination guide", "map directions"] },
	{ name: "Search", sites: "google bing duckduckgo ecosia brave", about: ["web search results"] },
];

const SITE_TO_CATEGORY = new Map(CATEGORIES.flatMap((c) => c.sites.split(" ").map((s) => [s, c.name])));

// `host` is the full hostname ("docs.google.com"); the longest entry that starts it or matches its
// site name wins, so docs.google.com is Docs while google.com is Search.
export function categoryForHost(host = "", site = "") {
	const bare = host.toLowerCase().replace(/^www\./, "");
	for (const [key, name] of SITE_TO_CATEGORY) if (key.includes(".") && bare.startsWith(key)) return name;
	// A subdomain can name the app (gemini.google.com), so it is tried before the site (google).
	const subdomains = bare.split(".").slice(0, -2);
	for (const label of subdomains) if (SITE_TO_CATEGORY.has(label)) return SITE_TO_CATEGORY.get(label);
	return SITE_TO_CATEGORY.get(site) || null;
}

export const OTHER = "Other";
