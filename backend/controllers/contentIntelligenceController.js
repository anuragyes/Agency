// ─────────────────────────────────────────────────────────────
// contentIntelligenceController.js — /api/intelligence/*
// ─────────────────────────────────────────────────────────────
const mongoose = require("mongoose");
const PostAnalysis = require("../models/PostAnalysis.js");
const ContentLearningProfile = require("../models/ContentLearningProfile.js");
const Product = require("../models/Product.js");
const {
    collectProjectPublishedPosts,
    syncAndAnalyzeProject,
    comparePostPerformance,
} = require("../services/contentIntelligenceService.js");
const {
    startIntelligenceSyncJob,
    getIntelligenceSyncJob,
} = require("../services/intelligenceJobService.js");
const { evaluateDraftAgainstHistory } = require("../ai/contentIntelligence/NewPostEvaluationAgent.js");

const fail = (res, status, message) => res.status(status).json({ success: false, message });

/** GET /api/intelligence/profile?productId=...&platform=... */
const getProfile = async (req, res, next) => {
    try {
        const { productId, platform = "instagram" } = req.query;
        if (!productId || !mongoose.isValidObjectId(productId)) {
            return fail(res, 400, "Valid productId is required");
        }
        const profile = await ContentLearningProfile.findOne({ productId, platform }).lean();
        return res.json({ success: true, data: profile || null });
    } catch (err) {
        next(err);
    }
};

/** POST /api/intelligence/sync  { productId, platform?, async? } */
const syncIntelligence = async (req, res, next) => {
    try {
        const { productId, platform = "instagram", limit = 12, async: runAsync = true } = req.body || {};
        if (!productId || !mongoose.isValidObjectId(productId)) {
            return fail(res, 400, "Valid productId is required");
        }
        if (runAsync) {
            const job = await startIntelligenceSyncJob({ productId, userId: req.user?._id, platform, limit });
            return res.status(202).json({ success: true, data: job });
        }
        const result = await syncAndAnalyzeProject({ productId, userId: req.user?._id, platform, limit });
        return res.json({ success: true, data: result });
    } catch (err) {
        next(err);
    }
};

/** GET /api/intelligence/sync/jobs/:jobId */
const getSyncJob = async (req, res, next) => {
    try {
        const job = await getIntelligenceSyncJob(req.params.jobId);
        if (!job) return fail(res, 404, "Sync job not found");
        return res.json({ success: true, data: job });
    } catch (err) {
        next(err);
    }
};

/**
 * GET /api/intelligence/posts?productId=...&platform=...
 * Returns project-scoped published posts merged with cached PostAnalysis (if analyzed).
 */
const listProjectPosts = async (req, res, next) => {
    try {
        const { productId, platform = "all", limit = 20 } = req.query;
        if (!productId || !mongoose.isValidObjectId(productId)) {
            return fail(res, 400, "Valid productId is required");
        }

        const [analyses, rawPublished] = await Promise.all([
            PostAnalysis.find({
                productId,
                ...(platform !== "all" ? { platform } : {}),
            })
                .sort({ postedAt: -1 })
                .limit(Number(limit) || 20)
                .lean(),
            collectProjectPublishedPosts({
                productId,
                userId: req.user?._id,
                platform,
                limit: Number(limit) || 20,
            }),
        ]);

        const byExternal = new Map();
        const bySource = new Map();
        for (const a of analyses) {
            if (a.externalMediaId) byExternal.set(`${a.platform}:${a.externalMediaId}`, a);
            if (a.sourcePostId) bySource.set(String(a.sourcePostId), a);
        }

        const merged = rawPublished.map((p) => {
            const matched =
                (p.externalMediaId && byExternal.get(`${p.platform}:${p.externalMediaId}`)) ||
                (p.sourcePostId && bySource.get(String(p.sourcePostId))) ||
                null;
            return {
                ...p,
                analysisId: matched?._id || null,
                analyzed: Boolean(matched),
                overallQualityScore: matched?.overallQualityScore ?? null,
                dimensions: matched?.dimensions || null,
                whatWorked: matched?.whatWorked || [],
                whatPerformedPoorly: matched?.whatPerformedPoorly || [],
                mistakes: matched?.mistakes || [],
                improvements: matched?.improvements || [],
                topicCategory: matched?.topicCategory || "general",
                metrics: matched?.metrics || p.metrics,
            };
        });

        return res.json({ success: true, data: merged });
    } catch (err) {
        next(err);
    }
};

/** POST /api/intelligence/evaluate-draft  { productId, platform, draft, referencePostId? } */
const evaluateDraft = async (req, res, next) => {
    try {
        const { productId, platform = "instagram", draft = {}, referencePostId = null, referencePost = null } = req.body || {};

        let productProfile = {};
        let learningProfile = null;
        if (productId && mongoose.isValidObjectId(productId)) {
            const [prod, prof] = await Promise.all([
                Product.findById(productId).select("aiProfile").lean(),
                ContentLearningProfile.findOne({ productId, platform }).lean(),
            ]);
            productProfile = prod?.aiProfile || {};
            learningProfile = prof || null;
        }

        let refDoc = referencePost || null;
        if (!refDoc && referencePostId && mongoose.isValidObjectId(referencePostId)) {
            refDoc = await PostAnalysis.findOne({
                $or: [{ _id: referencePostId }, { sourcePostId: referencePostId }],
            }).lean();
        }

        const result = await evaluateDraftAgainstHistory({
            draft,
            platform,
            learningProfile,
            referencePost: refDoc,
            productProfile,
        });

        return res.json({ success: true, data: result });
    } catch (err) {
        next(err);
    }
};

/** GET /api/intelligence/compare/:postId?productId=... */
const comparePost = async (req, res, next) => {
    try {
        const data = await comparePostPerformance(req.params.postId, {
            productId: req.query.productId,
        });
        return res.json({ success: true, data });
    } catch (err) {
        next(err);
    }
};

module.exports = {
    getProfile,
    syncIntelligence,
    getSyncJob,
    listProjectPosts,
    evaluateDraft,
    comparePost,
};
