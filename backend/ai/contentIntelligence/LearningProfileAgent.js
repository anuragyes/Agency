// ─────────────────────────────────────────────────────────────
// LearningProfileAgent.js — Aggregates multiple PostAnalysis records
// into a persistent ContentLearningProfile per project + platform.
// ─────────────────────────────────────────────────────────────
const LLMFactory = require("../../llm/factory/LLMFactory");

const parseJson = (text) => {
    if (text && typeof text === "object") return text;
    const t = String(text || "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
    try { return JSON.parse(t); } catch { /* outer */ }
    const s = t.indexOf("{");
    const e = t.lastIndexOf("}");
    return s !== -1 && e > s ? JSON.parse(t.slice(s, e + 1)) : {};
};

const arrStr = (v, max = 6) =>
    (Array.isArray(v) ? v : [])
        .map((x) => String(x || "").trim())
        .filter(Boolean)
        .slice(0, max);

const computeFormatStats = (analyses = []) => {
    const byFormat = new Map();
    for (const a of analyses) {
        const fmt = String(a.contentType || "image").toLowerCase();
        if (!byFormat.has(fmt)) {
            byFormat.set(fmt, { format: fmt, postCount: 0, engSum: 0, reachSum: 0, reachCount: 0, qualSum: 0 });
        }
        const entry = byFormat.get(fmt);
        entry.postCount += 1;
        const eng = (Number(a.metrics?.likes) || 0) + (Number(a.metrics?.comments) || 0) + (Number(a.metrics?.shares) || 0) + (Number(a.metrics?.saves) || 0);
        entry.engSum += eng;
        if (a.metrics?.reach != null) {
            entry.reachSum += Number(a.metrics.reach) || 0;
            entry.reachCount += 1;
        }
        entry.qualSum += Number(a.overallQualityScore) || 0;
    }

    return [...byFormat.values()]
        .map((e) => ({
            format: e.format,
            postCount: e.postCount,
            avgEngagement: Math.round(e.engSum / e.postCount),
            avgReach: e.reachCount ? Math.round(e.reachSum / e.reachCount) : 0,
            avgQualityScore: Math.round(e.qualSum / e.postCount),
        }))
        .sort((a, b) => b.avgEngagement - a.avgEngagement || b.avgQualityScore - a.avgQualityScore);
};

const computeQualityTrend = (analyses = []) => {
    return [...analyses]
        .sort((a, b) => new Date(a.postedAt || a.createdAt || 0) - new Date(b.postedAt || b.createdAt || 0))
        .slice(-15)
        .map((a) => ({
            postId: String(a._id || a.externalMediaId || ""),
            label: String(a.hook || a.caption || "Post").slice(0, 32),
            postedAt: a.postedAt || a.createdAt || new Date(),
            qualityScore: Number(a.overallQualityScore) || 0,
            reach: a.metrics?.reach != null ? Number(a.metrics.reach) : 0,
            engagement: (Number(a.metrics?.likes) || 0) + (Number(a.metrics?.comments) || 0) + (Number(a.metrics?.saves) || 0) + (Number(a.metrics?.shares) || 0),
            format: a.contentType || "image",
        }));
};

const buildLearningProfile = async ({ analyses = [], productProfile = {}, platform = "instagram", llm = null } = {}) => {
    if (!analyses.length) {
        return {
            totalPostsAnalyzed: 0,
            avgQualityScore: 0,
            avgReach: 0,
            avgEngagement: 0,
            strengths: [],
            weaknesses: [],
            recurringMistakes: [],
            successfulPatterns: [],
            audiencePreferences: [],
            recommendedFormats: [],
            improvementPriorities: [],
            formatBreakdown: [],
            qualityTrend: [],
        };
    }

    const formatBreakdown = computeFormatStats(analyses);
    const qualityTrend = computeQualityTrend(analyses);

    const avgQualityScore = Math.round(analyses.reduce((s, a) => s + (Number(a.overallQualityScore) || 0), 0) / analyses.length);
    const reachPosts = analyses.filter((a) => a.metrics?.reach != null);
    const avgReach = reachPosts.length ? Math.round(reachPosts.reduce((s, a) => s + Number(a.metrics.reach), 0) / reachPosts.length) : 0;
    const avgEngagement = Math.round(
        analyses.reduce(
            (s, a) => s + (Number(a.metrics?.likes) || 0) + (Number(a.metrics?.comments) || 0) + (Number(a.metrics?.saves) || 0) + (Number(a.metrics?.shares) || 0),
            0
        ) / analyses.length
    );

    const p = productProfile?.aiProfile || productProfile || {};
    let narrative = null;

    try {
        const model = llm || LLMFactory.create();
        const systemInstruction = `You are Sociva's Content Intelligence Strategist.
Analyze the aggregated historical post evaluations for this ${platform} account and synthesize a persistent Content Learning Profile.
Return ONLY valid JSON:
{
  "strengths": ["3-5 core content strengths"],
  "weaknesses": ["3-5 core weaknesses"],
  "recurringMistakes": ["specific mistakes repeated across multiple posts"],
  "successfulPatterns": ["concrete patterns that drive saves, shares, or comments"],
  "audiencePreferences": ["what topics/formats/styles this audience responds to"],
  "recommendedFormats": ["ranked formats, e.g. carousel, reel, image"],
  "improvementPriorities": ["top 3-5 highest-impact fixes for upcoming posts"]
}`;

        const compactPosts = analyses.slice(0, 15).map((a) => ({
            format: a.contentType,
            topic: a.topicCategory,
            qualityScore: a.overallQualityScore,
            metrics: a.metrics,
            whatWorked: a.whatWorked,
            mistakes: a.mistakes,
            hook: String(a.hook || "").slice(0, 100),
        }));

        const raw = await model.generate({
            systemInstruction,
            input: JSON.stringify({ brand: p.name || "", platform, formatBreakdown, posts: compactPosts }),
            temperature: 0.25,
            responseSchema: { type: "object" },
        });
        narrative = parseJson(raw);
    } catch (err) {
        console.warn("[LearningProfileAgent] Fallback aggregation:", err.message);
    }

    const fallbackWorked = [...new Set(analyses.flatMap((a) => a.whatWorked || []))].slice(0, 4);
    const fallbackMistakes = [...new Set(analyses.flatMap((a) => a.mistakes || []))].slice(0, 4);
    const fallbackImprovements = [...new Set(analyses.flatMap((a) => a.improvements || []))].slice(0, 4);

    return {
        totalPostsAnalyzed: analyses.length,
        avgQualityScore,
        avgReach,
        avgEngagement,
        strengths: arrStr(narrative?.strengths, 5).length ? arrStr(narrative.strengths, 5) : (fallbackWorked.length ? fallbackWorked : ["Consistent publishing cadence"]),
        weaknesses: arrStr(narrative?.weaknesses, 5).length ? arrStr(narrative.weaknesses, 5) : (fallbackMistakes.length ? fallbackMistakes : ["Opening hooks and CTAs can be sharper"]),
        recurringMistakes: arrStr(narrative?.recurringMistakes, 5).length ? arrStr(narrative.recurringMistakes, 5) : fallbackMistakes,
        successfulPatterns: arrStr(narrative?.successfulPatterns, 5).length ? arrStr(narrative.successfulPatterns, 5) : fallbackWorked,
        audiencePreferences: arrStr(narrative?.audiencePreferences, 5).length ? arrStr(narrative.audiencePreferences, 5) : [`Best format so far: ${formatBreakdown[0]?.format || "reel"}`],
        recommendedFormats: arrStr(narrative?.recommendedFormats, 4).length ? arrStr(narrative.recommendedFormats, 4) : formatBreakdown.map((f) => f.format),
        improvementPriorities: arrStr(narrative?.improvementPriorities, 5).length ? arrStr(narrative.improvementPriorities, 5) : fallbackImprovements,
        formatBreakdown,
        qualityTrend,
    };
};

module.exports = { buildLearningProfile, computeFormatStats, computeQualityTrend };
