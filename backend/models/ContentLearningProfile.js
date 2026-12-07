// ─────────────────────────────────────────────────────────────
// ContentLearningProfile.js — Persistent per-project & platform
// Content Intelligence profile updated asynchronously from PostAnalysis.
// ─────────────────────────────────────────────────────────────
const mongoose = require("mongoose");

const FormatStatSchema = new mongoose.Schema(
    {
        format: { type: String, required: true },
        postCount: { type: Number, default: 0 },
        avgEngagement: { type: Number, default: 0 },
        avgReach: { type: Number, default: 0 },
        avgQualityScore: { type: Number, default: 0 },
    },
    { _id: false }
);

const QualityTrendPointSchema = new mongoose.Schema(
    {
        postId: String,
        label: String,
        postedAt: Date,
        qualityScore: Number,
        reach: Number,
        engagement: Number,
        format: String,
    },
    { _id: false }
);

const ContentLearningProfileSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
        productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true, index: true },
        socialAccountId: { type: mongoose.Schema.Types.ObjectId, ref: "SocialAccount", index: true },
        platform: { type: String, enum: ["instagram", "facebook", "youtube", "all"], default: "instagram", index: true },

        totalPostsAnalyzed: { type: Number, default: 0 },
        avgQualityScore: { type: Number, default: 0 },
        avgReach: { type: Number, default: 0 },
        avgEngagement: { type: Number, default: 0 },

        strengths: { type: [String], default: [] },
        weaknesses: { type: [String], default: [] },
        recurringMistakes: { type: [String], default: [] },
        successfulPatterns: { type: [String], default: [] },
        audiencePreferences: { type: [String], default: [] },
        recommendedFormats: { type: [String], default: [] },
        improvementPriorities: { type: [String], default: [] },

        formatBreakdown: { type: [FormatStatSchema], default: [] },
        qualityTrend: { type: [QualityTrendPointSchema], default: [] },

        lastSyncedAt: { type: Date },
        lastError: { type: String, default: "" },
    },
    { timestamps: true }
);

ContentLearningProfileSchema.index({ productId: 1, platform: 1 }, { unique: true });

module.exports = mongoose.model("ContentLearningProfile", ContentLearningProfileSchema);
