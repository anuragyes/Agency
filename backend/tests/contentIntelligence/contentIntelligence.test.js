const test = require("node:test");
const assert = require("node:assert/strict");

const {
    evaluateHistoricalPost,
    deterministicFallback,
} = require("../../ai/contentIntelligence/PostEvaluationAgent");
const {
    buildLearningProfile,
    computeFormatStats,
    computeQualityTrend,
} = require("../../ai/contentIntelligence/LearningProfileAgent");
const {
    evaluateDraftAgainstHistory,
} = require("../../ai/contentIntelligence/NewPostEvaluationAgent");
const {
    hashPostState,
} = require("../../services/contentIntelligenceService");

test("deterministicFallback handles missing reach/saves/shares without throwing", () => {
    const res = deterministicFallback({
        hook: "How to save 3 hours a week?",
        caption: "How to save 3 hours a week?\n\nUse this workflow step by step and comment your favorite!",
        metrics: { likes: 12, comments: 2, reach: null, saves: null, shares: null },
    });

    assert.equal(typeof res.overallQualityScore, "number");
    assert.ok(res.overallQualityScore >= 0 && res.overallQualityScore <= 100);
    for (const key of [
        "hookQuality",
        "contentQuality",
        "visualQuality",
        "audienceRelevance",
        "ctaQuality",
        "contentClarity",
    ]) {
        assert.ok(res.dimensions[key], `Expected dimension ${key}`);
        assert.equal(typeof res.dimensions[key].score, "number");
        assert.ok(res.dimensions[key].reason.length > 0);
    }
});

test("evaluateHistoricalPost uses LLM scores and computes exact 6-dimension average", async () => {
    const mockLlm = {
        async generate() {
            return JSON.stringify({
                topicCategory: "skincare_routine",
                dimensions: {
                    hookQuality: { score: 80, reason: "Strong problem hook" },
                    contentQuality: { score: 90, reason: "Actionable 3-step guide" },
                    visualQuality: { score: 70, reason: "Clear layout" },
                    audienceRelevance: { score: 80, reason: "Matches target audience" },
                    ctaQuality: { score: 60, reason: "Could ask a direct question" },
                    contentClarity: { score: 100, reason: "Very easy to scan" },
                },
                whatWorked: ["Practical 3-step routine"],
                whatPerformedPoorly: ["Generic CTA"],
                mistakes: ["Too many hashtags"],
                improvements: ["Add a direct question CTA"],
            });
        },
    };

    const out = await evaluateHistoricalPost({
        post: { platform: "instagram", contentType: "carousel", caption: "3 steps...", metrics: { likes: 50, comments: 4 } },
        productProfile: { name: "GlowLab" },
        llm: mockLlm,
    });

    assert.equal(out.topicCategory, "skincare_routine");
    assert.equal(out.overallQualityScore, 80); // (80+90+70+80+60+100)/6 = 80
    assert.deepEqual(out.whatWorked, ["Practical 3-step routine"]);
    assert.deepEqual(out.mistakes, ["Too many hashtags"]);
});

test("evaluateHistoricalPost falls back cleanly when LLM throws", async () => {
    const failingLlm = {
        async generate() {
            throw new Error("Simulated LLM timeout");
        },
    };

    const out = await evaluateHistoricalPost({
        post: { caption: "Quick tip", metrics: { reach: null } },
        llm: failingLlm,
    });

    assert.ok(out.dimensions.hookQuality);
    assert.ok(out.overallQualityScore > 0);
});

test("computeFormatStats ranks best-performing formats and computes averages", () => {
    const stats = computeFormatStats([
        { contentType: "image", overallQualityScore: 70, metrics: { likes: 10, comments: 2, reach: 100 } },
        { contentType: "carousel", overallQualityScore: 86, metrics: { likes: 40, comments: 8, saves: 12, reach: 400 } },
        { contentType: "carousel", overallQualityScore: 90, metrics: { likes: 50, comments: 10, saves: 20, reach: 600 } },
    ]);

    assert.equal(stats[0].format, "carousel");
    assert.equal(stats[0].postCount, 2);
    assert.equal(stats[0].avgEngagement, 70); // ((40+8+12) + (50+10+20)) / 2 = 140/2 = 70
    assert.equal(stats[0].avgReach, 500);
    assert.equal(stats[0].avgQualityScore, 88);
    assert.equal(stats[1].format, "image");
});

test("computeQualityTrend orders points chronologically", () => {
    const trend = computeQualityTrend([
        { _id: "2", hook: "Newer", postedAt: "2026-12-05T10:00:00Z", overallQualityScore: 84, metrics: { likes: 20 } },
        { _id: "1", hook: "Older", postedAt: "2026-12-01T10:00:00Z", overallQualityScore: 62, metrics: { likes: 8 } },
    ]);

    assert.equal(trend.length, 2);
    assert.equal(trend[0].postId, "1");
    assert.equal(trend[1].postId, "2");
    assert.equal(trend[0].qualityScore, 62);
    assert.equal(trend[1].qualityScore, 84);
});

test("buildLearningProfile synthesizes profile fields with mock LLM and handles empty list", async () => {
    const empty = await buildLearningProfile({ analyses: [] });
    assert.equal(empty.totalPostsAnalyzed, 0);

    const mockLlm = {
        async generate() {
            return JSON.stringify({
                strengths: ["Clear tutorials"],
                weaknesses: ["Weak first lines"],
                recurringMistakes: ["Missing CTA"],
                successfulPatterns: ["Educational carousels drive saves"],
                audiencePreferences: ["Step-by-step comparisons"],
                recommendedFormats: ["carousel", "reel"],
                improvementPriorities: ["Write curiosity-driven hooks under 12 words"],
            });
        },
    };

    const profile = await buildLearningProfile({
        analyses: [
            { contentType: "carousel", overallQualityScore: 82, metrics: { likes: 20, comments: 3, saves: 10, reach: 300 }, whatWorked: ["Steps"], mistakes: ["No question"] },
        ],
        platform: "instagram",
        llm: mockLlm,
    });

    assert.equal(profile.totalPostsAnalyzed, 1);
    assert.equal(profile.avgQualityScore, 82);
    assert.equal(profile.avgReach, 300);
    assert.equal(profile.avgEngagement, 33);
    assert.deepEqual(profile.successfulPatterns, ["Educational carousels drive saves"]);
    assert.deepEqual(profile.improvementPriorities, ["Write curiosity-driven hooks under 12 words"]);
});

test("evaluateDraftAgainstHistory produces comparison checklist and non-destructive suggestions", async () => {
    const mockLlm = {
        async generate() {
            return JSON.stringify({
                readinessScore: 88,
                verdict: "Strong hook improvement; CTA still needs sharpening.",
                comparisonChecklist: [
                    { area: "Hook", status: "improved", explanation: "Opens with a concrete outcome." },
                    { area: "CTA & Engagement", status: "needs_work", explanation: "Generic sign-off." },
                ],
                weaknessesFixed: ["Replaced vague opening with specific benefit"],
                newOrRemainingWeaknesses: ["CTA lacks a conversation question"],
                suggestions: {
                    hookRewrite: "3 mistakes slowing down your skincare routine",
                    captionImprovement: "3 mistakes slowing down your skincare routine...\n\nComment which one surprised you!",
                    ctaSuggestion: "Which step are you trying tonight? Drop 1, 2, or 3 below!",
                    hashtags: ["#skincaretips", "#glowroutine"],
                    visualTip: "Put step numbers in bold top-left on each slide.",
                },
            });
        },
    };

    const review = await evaluateDraftAgainstHistory({
        draft: { hook: "Check our cream", caption: "Check our cream\n\nIt works great." },
        learningProfile: { weaknesses: ["Weak hook", "Generic CTA"] },
        referencePost: { hook: "Old post", mistakes: ["No practical example"] },
        llm: mockLlm,
    });

    assert.equal(review.readinessScore, 88);
    assert.equal(review.comparisonChecklist.length, 2);
    assert.equal(review.suggestions.ctaSuggestion, "Which step are you trying tonight? Drop 1, 2, or 3 below!");
});

test("hashPostState is deterministic and changes when metrics or caption change", () => {
    const base = {
        caption: "Hello world",
        metrics: { likes: 10, comments: 2, reach: 100, saves: 1, shares: 0 },
    };
    const h1 = hashPostState(base);
    const h2 = hashPostState({ ...base, metrics: { ...base.metrics } });
    const h3 = hashPostState({ ...base, metrics: { ...base.metrics, likes: 11 } });

    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
});
