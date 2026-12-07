// ─────────────────────────────────────────────────────────────
// PostEvaluationAgent.js — Evaluates a single published post across
// 6 content intelligence dimensions without assuming low reach = bad quality.
// ─────────────────────────────────────────────────────────────
const LLMFactory = require("../../llm/factory/LLMFactory");

const parseJson = (text) => {
    if (text && typeof text === "object") return text;
    const t = String(text || "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
    try { return JSON.parse(t); } catch { /* outer json */ }
    const s = t.indexOf("{");
    const e = t.lastIndexOf("}");
    return s !== -1 && e > s ? JSON.parse(t.slice(s, e + 1)) : {};
};

const clampScore = (v, fallback = 60) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, Math.round(n)));
};

const arrStr = (v, max = 5) =>
    (Array.isArray(v) ? v : [])
        .map((x) => String(x || "").trim())
        .filter(Boolean)
        .slice(0, max);

const deterministicFallback = (post = {}) => {
    const caption = String(post.caption || "").trim();
    const hook = String(post.hook || caption.split("\n")[0] || "").trim();
    const hasQuestion = /\?/.test(hook) || /\?/.test(caption);
    const hasBreaks = caption.includes("\n\n");
    const hasCta = Boolean(post.callToAction) || /\b(comment|save|share|dm|link|try|check)\b/i.test(caption);

    const hookScore = hook.length >= 12 && hook.length <= 125 ? (hasQuestion ? 78 : 68) : 48;
    const ctaScore = hasCta ? (hasQuestion ? 76 : 64) : 42;
    const clarityScore = hasBreaks ? 76 : 55;
    const overall = Math.round((hookScore + 68 + 65 + 68 + ctaScore + clarityScore) / 6);

    return {
        topicCategory: post.topicCategory || "product_marketing",
        dimensions: {
            hookQuality: { score: hookScore, reason: hookScore >= 70 ? "Opening line is concise and engaging." : "Hook could be sharper and more curiosity-driven." },
            contentQuality: { score: 68, reason: caption.length > 80 ? "Provides useful context for the audience." : "Caption is very brief; adding practical value or proof helps." },
            visualQuality: { score: 65, reason: "Visual format evaluated based on post structure and media type." },
            audienceRelevance: { score: 68, reason: "Aligned with brand niche; sharper pain-point targeting can lift saves." },
            ctaQuality: { score: ctaScore, reason: hasCta ? "Includes a call to action." : "Missing a clear interaction prompt to drive comments/saves." },
            contentClarity: { score: clarityScore, reason: hasBreaks ? "Readable spacing and structure." : "Add paragraph breaks for faster mobile scanning." },
        },
        overallQualityScore: overall,
        whatWorked: [
            ...(hookScore >= 70 ? ["Concise opening hook grabs attention quickly"] : []),
            ...(hasBreaks ? ["Clean paragraph formatting improves readability"] : []),
            ...((post.metrics?.likes || 0) > 0 ? ["Generated positive audience reactions"] : []),
        ].slice(0, 4),
        whatPerformedPoorly: [
            ...(!hasCta ? ["Lacked an explicit comment/save CTA"] : []),
            ...(hookScore < 65 ? ["Opening line didn't create enough curiosity"] : []),
        ].slice(0, 4),
        mistakes: [
            ...(!hasBreaks ? ["Dense text block reduces mobile read-through"] : []),
            ...(!hasCta ? ["Missed opportunity to invite audience comments or saves"] : []),
        ].slice(0, 4),
        improvements: [
            "Open with a bold problem or result-driven hook under 12 words",
            "End with an open question CTA to encourage comments and shares",
        ],
    };
};

/**
 * Evaluate a single historical post across 6 dimensions.
 */
const evaluateHistoricalPost = async ({ post, productProfile = {}, accountBaseline = {}, llm = null } = {}) => {
    const p = productProfile?.aiProfile || productProfile || {};
    try {
        const model = llm || LLMFactory.create();
        const systemInstruction = `You are Sociva's Senior Social Media Content Intelligence Analyst.
Evaluate ONE published post fairly across 6 dimensions (0-100 each) and identify what worked, what performed poorly, mistakes, and concrete improvements.

CRITICAL RULE:
- Do NOT assume that low reach automatically means poor content quality (reach can be affected by timing, account size, or missing metrics).
- If some metrics (reach, saves, shares) are null/unavailable, evaluate based on available metrics + copy/format quality without crashing or guessing numbers.

Evaluate these 6 dimensions:
1. hookQuality — Does the opening line stop the scroll?
2. contentQuality — Does it deliver practical, useful, or compelling value?
3. visualQuality — Is the format/visual concept clear, attractive, and scannable?
4. audienceRelevance — Does it speak directly to the brand's target audience?
5. ctaQuality — Does it encourage meaningful comments, saves, shares, or clicks?
6. contentClarity — Is the message concise and easy to read on mobile?

Return ONLY valid JSON:
{
  "topicCategory": "short 2-3 word topic tag",
  "dimensions": {
    "hookQuality": { "score": 0, "reason": "..." },
    "contentQuality": { "score": 0, "reason": "..." },
    "visualQuality": { "score": 0, "reason": "..." },
    "audienceRelevance": { "score": 0, "reason": "..." },
    "ctaQuality": { "score": 0, "reason": "..." },
    "contentClarity": { "score": 0, "reason": "..." }
  },
  "whatWorked": ["..."],
  "whatPerformedPoorly": ["..."],
  "mistakes": ["..."],
  "improvements": ["..."]
}`;

        const input = JSON.stringify({
            brand: { name: p.name || "", category: p.category || "", targetAudience: p.targetAudience || [] },
            accountBaseline,
            post: {
                platform: post.platform,
                contentType: post.contentType,
                postedAt: post.postedAt,
                hook: post.hook,
                caption: String(post.caption || "").slice(0, 1500),
                hashtags: (post.hashtags || []).slice(0, 10),
                callToAction: post.callToAction || "",
                metrics: post.metrics || {},
                audienceCommentsSample: (post.audienceInteractionsSample || []).slice(0, 8),
            },
        });

        const raw = await model.generate({
            systemInstruction,
            input,
            temperature: 0.25,
            responseSchema: { type: "object" },
        });
        const parsed = parseJson(raw);
        if (!parsed?.dimensions) return deterministicFallback(post);

        const d = parsed.dimensions;
        const dims = {
            hookQuality: { score: clampScore(d.hookQuality?.score), reason: String(d.hookQuality?.reason || "").slice(0, 220) },
            contentQuality: { score: clampScore(d.contentQuality?.score), reason: String(d.contentQuality?.reason || "").slice(0, 220) },
            visualQuality: { score: clampScore(d.visualQuality?.score), reason: String(d.visualQuality?.reason || "").slice(0, 220) },
            audienceRelevance: { score: clampScore(d.audienceRelevance?.score), reason: String(d.audienceRelevance?.reason || "").slice(0, 220) },
            ctaQuality: { score: clampScore(d.ctaQuality?.score), reason: String(d.ctaQuality?.reason || "").slice(0, 220) },
            contentClarity: { score: clampScore(d.contentClarity?.score), reason: String(d.contentClarity?.reason || "").slice(0, 220) },
        };

        const overallQualityScore = Math.round(
            (dims.hookQuality.score +
                dims.contentQuality.score +
                dims.visualQuality.score +
                dims.audienceRelevance.score +
                dims.ctaQuality.score +
                dims.contentClarity.score) / 6
        );

        return {
            topicCategory: String(parsed.topicCategory || "general").trim().slice(0, 60),
            dimensions: dims,
            overallQualityScore,
            whatWorked: arrStr(parsed.whatWorked, 5),
            whatPerformedPoorly: arrStr(parsed.whatPerformedPoorly, 5),
            mistakes: arrStr(parsed.mistakes, 5),
            improvements: arrStr(parsed.improvements, 5),
        };
    } catch (err) {
        console.warn("[PostEvaluationAgent] Fallback used:", err.message);
        return deterministicFallback(post);
    }
};

module.exports = { evaluateHistoricalPost, deterministicFallback };
