const test = require("node:test");
const assert = require("node:assert/strict");

const {
    cleanMentions,
    buildFinalCaption,
    normalizeInstagramPost,
    MAX_MENTIONS,
} = require("../../ai/marketResearch/platforms/instagram/InstagramPostValidator.js");

const {
    cleanFacebookMentions,
    buildFacebookMessage,
    normalizeFacebookPost,
} = require("../../ai/marketResearch/platforms/facebook/FacebookPostValidator.js");

const { suggestMentions } = require("../../ai/contentBrief/MentionSuggestionAgent.js");

test("cleanMentions normalizes handles, deduplicates, and caps at 20", () => {
    const raw = [
        "nike",
        "@Nike",
        "  @adidas_running ",
        "invalid handle!",
        ...Array.from({ length: 25 }, (_, i) => `brand_${i}`),
    ];
    const cleaned = cleanMentions(raw);
    assert.equal(cleaned.length, MAX_MENTIONS);
    assert.equal(cleaned[0], "@nike");
    assert.equal(cleaned[1], "@adidas_running");
    assert.equal(cleaned[2], "@invalidhandle");
});

test("buildFinalCaption includes caption, mentions, and hashtags", () => {
    const post = normalizeInstagramPost({
        hook: "Summer drop is here",
        caption: "Check out our latest drop!",
        mentions: ["nike", "@minimalist_official"],
        hashtags: ["#streetwear", "#summerfit"],
        callToAction: "Shop now",
        visual: { brief: "Product photo" },
    }, "image");

    const final = buildFinalCaption(post);
    assert.ok(final.includes("Check out our latest drop!"));
    assert.ok(final.includes("@nike @minimalist_official"));
    assert.ok(final.includes("#streetwear #summerfit"));
});

test("cleanFacebookMentions preserves page names cleanly and caps at 20", () => {
    const raw = ["Nike Running", "@nike running", "HubSpot", ...Array.from({ length: 25 }, (_, i) => `Page ${i}`)];
    const cleaned = cleanFacebookMentions(raw);
    assert.equal(cleaned.length, 20);
    assert.equal(cleaned[0], "@Nike Running");
    assert.equal(cleaned[1], "@HubSpot");

    const msg = buildFacebookMessage(normalizeFacebookPost({
        hook: "Launch",
        caption: "Live now",
        mentions: ["Nike Running"],
        hashtags: ["#launch"],
        visual: { brief: "Photo" },
    }, "image"));
    assert.ok(msg.includes("@Nike Running"));
});

test("suggestMentions returns up to 5 suggestions from mock LLM without crashing", async () => {
    const fakeLlm = {
        generate: async () => JSON.stringify({
            accounts: [
                { username: "brand_one", name: "Brand One", reason: "Great fit" },
                { username: "@brand_two", name: "Brand Two", reason: "Same audience" },
                { username: "brand_three", name: "Brand Three", reason: "Partner" },
                { username: "brand_four", name: "Brand Four", reason: "Community" },
                { username: "brand_five", name: "Brand Five", reason: "Creator" },
                { username: "brand_six", name: "Brand Six", reason: "Extra" },
            ],
        }),
    };

    const res = await suggestMentions({
        platform: "youtube",
        caption: "Testing a product launch",
        exclude: ["brand_one"],
        llm: fakeLlm,
    });

    assert.equal(res.maxMentions, 20);
    assert.equal(res.suggestions.length, 5);
    assert.equal(res.suggestions[0].mention, "@brand_two");
});
