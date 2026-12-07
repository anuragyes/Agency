// ─────────────────────────────────────────────────────────────
// PostAnalysis.js — Per-post historical performance + 6-dimension AI evaluation
// Cached per (productId, platform, externalOrSourceId) + metricHash to avoid
// redundant LLM calls when metrics and post content haven't changed.
// ─────────────────────────────────────────────────────────────
const mongoose = require("mongoose");

const DimensionScoreSchema = new mongoose.Schema(
    {
        score: { type: Number, min: 0, max: 100, default: 50 },
        reason: { type: String, default: "" },
    },
    { _id: false }
);

const PostAnalysisSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
        productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", index: true },
        socialAccountId: { type: mongoose.Schema.Types.ObjectId, ref: "SocialAccount", index: true },
        platform: { type: String, enum: ["instagram", "facebook", "youtube"], required: true, index: true },

        // Link to Sociva post doc (if created in Sociva) and/or external platform post/media ID
        sourcePostId: { type: mongoose.Schema.Types.ObjectId, index: true },
        externalMediaId: { type: String, index: true },
        permalink: String,
        mediaUrl: String,
        thumbnailUrl: String,

        contentType: { type: String, default: "image" },
        topicCategory: { type: String, default: "general" },
        hook: { type: String, default: "" },
        caption: { type: String, default: "" },
        hashtags: { type: [String], default: [] },
        callToAction: { type: String, default: "" },
        postedAt: { type: Date, index: true },

        // Real synced metrics (null when unavailable from platform API)
        metrics: {
            reach: { type: Number, default: null },
            impressions: { type: Number, default: null },
            likes: { type: Number, default: 0 },
            comments: { type: Number, default: 0 },
            shares: { type: Number, default: null },
            saves: { type: Number, default: null },
            views: { type: Number, default: null },
            engagementRate: { type: Number, default: null },
        },
        dataCompleteness: {
            hasReach: { type: Boolean, default: false },
            hasSaves: { type: Boolean, default: false },
            hasShares: { type: Boolean, default: false },
            hasCommentsList: { type: Boolean, default: false },
            note: { type: String, default: "" },
        },
        audienceInteractionsSample: { type: [String], default: [] },

        // 6-dimension evaluation
        dimensions: {
            hookQuality: { type: DimensionScoreSchema, default: () => ({}) },
            contentQuality: { type: DimensionScoreSchema, default: () => ({}) },
            visualQuality: { type: DimensionScoreSchema, default: () => ({}) },
            audienceRelevance: { type: DimensionScoreSchema, default: () => ({}) },
            ctaQuality: { type: DimensionScoreSchema, default: () => ({}) },
            contentClarity: { type: DimensionScoreSchema, default: () => ({}) },
        },
        overallQualityScore: { type: Number, min: 0, max: 100, default: 50 },

        whatWorked: { type: [String], default: [] },
        whatPerformedPoorly: { type: [String], default: [] },
        mistakes: { type: [String], default: [] },
        improvements: { type: [String], default: [] },

        // Hash of caption + metrics so we skip redundant LLM re-evaluation
        metricHash: { type: String, index: true },
        analyzedAt: { type: Date, default: Date.now },
    },
    { timestamps: true }
);

PostAnalysisSchema.index({ productId: 1, platform: 1, externalMediaId: 1 });
PostAnalysisSchema.index({ productId: 1, platform: 1, sourcePostId: 1 });

module.exports = mongoose.model("PostAnalysis", PostAnalysisSchema);
