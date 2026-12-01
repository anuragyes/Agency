// ─────────────────────────────────────────────────────────────
// MentionSuggestionAgent.js — Platform-aware AI Mention Finder
// Suggests ~5 relevant accounts / pages to mention (@tag) before approving/publishing.
// For Instagram, verifies candidates with Business Discovery API when connected,
// falling back gracefully to AI suggestions if not connected.
// ─────────────────────────────────────────────────────────────
const LLMFactory = require("../../llm/factory/LLMFactory");
const { getCompetitorAccount } = require("../../services/instagramInsightsService.js");
const { getFacebookCompetitorPage } = require("../../services/facebookInsightsService.js");

const TARGET_COUNT = 5;
const MAX_MENTIONS = 20;

const parseJson = (text) => {
    if (text && typeof text === "object") return text;
    const t = String(text || "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
    try { return JSON.parse(t); } catch { /* outer json */ }
    const s = t.indexOf("{");
    const e = t.lastIndexOf("}");
    return s !== -1 && e > s ? JSON.parse(t.slice(s, e + 1)) : {};
};

const cleanHandle = (raw, platform) => {
    const base = String(raw || "").trim().replace(/^@+/, "");
    if (!base) return "";
    if (platform === "facebook") {
        return base.replace(/\s+/g, " ").replace(/[^\p{L}\p{N}._\- ]/gu, "").trim().slice(0, 60);
    }
    return base.replace(/\s+/g, "").replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 40);
};

/**
 * Suggest ~5 accounts/pages to mention on the given social platform.
 */
const suggestMentions = async ({
    platform = "instagram",
    productId,
    productProfile = {},
    caption = "",
    hook = "",
    brief = null,
    userPrompt = "",
    exclude = [],
    userId,
    llm = LLMFactory.create(),
} = {}) => {
    const normPlatform = String(platform || "instagram").toLowerCase().trim();
    const excludeSet = new Set(
        (Array.isArray(exclude) ? exclude : [])
            .map((x) => cleanHandle(x, normPlatform).toLowerCase())
            .filter(Boolean)
    );

    const p = productProfile?.aiProfile || productProfile || {};
    const brandContext = {
        name: p.name || brief?.product?.name || "",
        category: p.category || "",
        description: String(p.description || "").slice(0, 300),
        keywords: (p.keywords || brief?.importantWords || []).slice(0, 8),
        targetAudience: p.targetAudience || brief?.audience || "",
    };

    const postContext = {
        hook: String(hook || "").slice(0, 150),
        caption: String(caption || "").slice(0, 500),
        angle: brief?.angle || "",
        prompt: String(userPrompt || brief?.optimizedPrompt || "").slice(0, 300),
    };

    const platformRules = {
        instagram: "Instagram Business/Creator @usernames (exact real lowercase handles like nike, sephora, minimalist_official — NO spaces, NO '@')",
        facebook: "official Facebook Page names or handles (real pages/brands relevant to this post, e.g. Nike, HubSpot, Sephora)",
        youtube: "YouTube Creator/Brand @handles (real channels relevant to this topic, NO '@')",
    }[normPlatform] || `${normPlatform} brand/creator handles`;

    const systemInstruction =
        `You are a social media growth & collaboration strategist for ${normPlatform}. ` +
        `Given the brand and post details, suggest 10 real, active, well-known ${platformRules} that would be natural, high-value accounts or pages to mention/tag in this post (e.g. complementary brands, industry publications, creators, communities, or relevant partners — avoid direct hostile competitors unless relevant for comparison). ` +
        `Return ONLY valid JSON: {"accounts": [{"username": "handle", "name": "Display Name", "reason": "Why mentioning this page fits the post (max 10 words)"}]}.`;

    const input = `PLATFORM: ${normPlatform}\nBRAND: ${JSON.stringify(brandContext)}\nPOST: ${JSON.stringify(postContext)}\nSuggest 10 relevant ${normPlatform} accounts/pages to mention. Return valid JSON only.`;

    let aiCandidates = [];
    try {
        const text = await llm.generate({
            systemInstruction,
            input,
            temperature: 0.35,
            responseSchema: { type: "object" },
        });
        const parsed = parseJson(text);
        const rawList = Array.isArray(parsed.accounts) ? parsed.accounts : [];
        const seen = new Set();
        for (const item of rawList) {
            const handle = cleanHandle(item?.username || item?.handle || item?.name, normPlatform);
            if (!handle) continue;
            const key = handle.toLowerCase();
            if (seen.has(key) || excludeSet.has(key)) continue;
            seen.add(key);
            aiCandidates.push({
                username: handle,
                mention: `@${handle}`,
                name: String(item?.name || handle).trim().slice(0, 80),
                reason: String(item?.reason || "Relevant niche brand/community").trim().slice(0, 120),
                profilePictureUrl: null,
                followers: null,
                verified: false,
                source: "ai",
            });
        }
    } catch (err) {
        console.warn("[MentionSuggestionAgent] LLM error:", err.message);
    }

    if (!aiCandidates.length) {
        return { platform: normPlatform, maxMentions: MAX_MENTIONS, suggestions: [] };
    }

    // Verify top candidates on Instagram via Business Discovery API when possible
    if (normPlatform === "instagram") {
        const toCheck = aiCandidates.slice(0, 10);
        const verifiedList = [];
        const fallbackList = [];
        let idx = 0;

        await Promise.all(
            Array.from({ length: 4 }, async () => {
                while (idx < toCheck.length) {
                    const cand = toCheck[idx++];
                    try {
                        const acc = await getCompetitorAccount(cand.username, {
                            mediaLimit: 3,
                            productId,
                            userId,
                        });
                        verifiedList.push({
                            username: acc.profile.username,
                            mention: `@${acc.profile.username}`,
                            name: acc.profile.name || cand.name,
                            reason: cand.reason,
                            profilePictureUrl: acc.profile.profilePictureUrl || null,
                            followers: acc.profile.followers ?? null,
                            verified: true,
                            source: "instagram_api",
                        });
                    } catch {
                        fallbackList.push(cand);
                    }
                }
            })
        );

        const combined = [...verifiedList, ...fallbackList].slice(0, TARGET_COUNT);
        return { platform: normPlatform, maxMentions: MAX_MENTIONS, suggestions: combined };
    }

    // Best-effort verification on Facebook (optional; many apps lack Page Public Content Access)
    if (normPlatform === "facebook") {
        const toCheck = aiCandidates.slice(0, 6);
        const verifiedList = [];
        const fallbackList = [];
        let idx = 0;

        await Promise.all(
            Array.from({ length: 3 }, async () => {
                while (idx < toCheck.length) {
                    const cand = toCheck[idx++];
                    try {
                        const fbHandle = cand.username.replace(/\s+/g, "");
                        const page = await getFacebookCompetitorPage(fbHandle, { postLimit: 1 });
                        verifiedList.push({
                            username: page.profile.username || fbHandle,
                            mention: `@${page.profile.username || cand.username}`,
                            name: page.profile.name || cand.name,
                            reason: cand.reason,
                            profilePictureUrl: page.profile.profilePictureUrl || null,
                            followers: page.profile.followers ?? null,
                            verified: true,
                            source: "facebook_api",
                        });
                    } catch {
                        fallbackList.push(cand);
                    }
                }
            })
        );

        const combined = [...verifiedList, ...fallbackList].slice(0, TARGET_COUNT);
        return { platform: normPlatform, maxMentions: MAX_MENTIONS, suggestions: combined };
    }

    return {
        platform: normPlatform,
        maxMentions: MAX_MENTIONS,
        suggestions: aiCandidates.slice(0, TARGET_COUNT),
    };
};

module.exports = { suggestMentions, TARGET_COUNT, MAX_MENTIONS };
