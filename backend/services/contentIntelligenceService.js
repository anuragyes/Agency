// ─────────────────────────────────────────────────────────────
// contentIntelligenceService.js — Syncs historical posts across
// Instagram, Facebook, and YouTube, caches PostAnalysis by metricHash,
// builds persistent ContentLearningProfile, and runs PerformanceComparison.
// ─────────────────────────────────────────────────────────────
const crypto = require("crypto");
const mongoose = require("mongoose");
const InstagramPost = require("../models/InstagramPost.js");
const FacebookPost = require("../models/FacebookPost.js");
const YouTubePost = require("../models/YouTubePost.js");
const Product = require("../models/Product.js");
const PostAnalysis = require("../models/PostAnalysis.js");
const ContentLearningProfile = require("../models/ContentLearningProfile.js");
const { getInstagramAccountOverview, getInstagramMediaDetails } = require("./instagramInsightsService.js");
const { getFacebookPageOverview } = require("./facebookInsightsService.js");
const { evaluateHistoricalPost } = require("../ai/contentIntelligence/PostEvaluationAgent.js");
const { buildLearningProfile } = require("../ai/contentIntelligence/LearningProfileAgent.js");

const hashPostState = (post) =>
    crypto
        .createHash("sha256")
        .update(JSON.stringify({
            caption: post.caption || "",
            likes: post.metrics?.likes || 0,
            comments: post.metrics?.comments || 0,
            reach: post.metrics?.reach ?? null,
            saves: post.metrics?.saves ?? null,
            shares: post.metrics?.shares ?? null,
        }))
        .digest("hex")
        .slice(0, 16);

const extractHook = (caption = "") =>
    String(caption || "").trim().split("\n")[0]?.replace(/^[#•\-\s]+/, "").slice(0, 120).trim() || "";

/**
 * Collect published posts for a specific project (productId) and optionally
 * augment with live platform insights when connected.
 */
async function collectProjectPublishedPosts({ productId, userId, platform = "instagram", limit = 15 } = {}) {
    const items = [];
    const seenExternal = new Set();

    const filter = { status: "published" };
    if (productId && mongoose.isValidObjectId(productId)) filter.productId = productId;
    else if (userId) filter.userId = userId;

    // 1. Fetch Sociva-published posts for this project
    if (platform === "instagram" || platform === "all") {
        const igDocs = await InstagramPost.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
        for (const doc of igDocs) {
            const extId = doc.instagram?.mediaId || null;
            if (extId) seenExternal.add(extId);
            items.push({
                platform: "instagram",
                sourcePostId: doc._id,
                externalMediaId: extId,
                permalink: doc.instagram?.permalink || "",
                mediaUrl: doc.media?.[0]?.url || "",
                thumbnailUrl: doc.coverUrl || doc.media?.[0]?.url || "",
                contentType: doc.contentType || "image",
                hook: doc.content?.hook || extractHook(doc.content?.caption),
                caption: doc.content?.caption || "",
                hashtags: doc.content?.hashtags || [],
                callToAction: doc.content?.callToAction || "",
                postedAt: doc.instagram?.publishedAt || doc.updatedAt || doc.createdAt,
                metrics: {
                    reach: null,
                    impressions: null,
                    likes: 0,
                    comments: 0,
                    shares: null,
                    saves: null,
                    views: null,
                    engagementRate: null,
                },
                audienceInteractionsSample: [],
            });
        }
    }

    if (platform === "facebook" || platform === "all") {
        const fbDocs = await FacebookPost.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
        for (const doc of fbDocs) {
            const extId = doc.facebook?.postId || doc.facebook?.mediaId || null;
            if (extId) seenExternal.add(extId);
            items.push({
                platform: "facebook",
                sourcePostId: doc._id,
                externalMediaId: extId,
                permalink: doc.facebook?.permalink || "",
                mediaUrl: doc.media?.[0]?.url || "",
                thumbnailUrl: doc.media?.[0]?.url || "",
                contentType: doc.contentType || "image",
                hook: doc.content?.hook || extractHook(doc.content?.caption),
                caption: doc.content?.caption || "",
                hashtags: doc.content?.hashtags || [],
                callToAction: doc.content?.callToAction || "",
                postedAt: doc.facebook?.publishedAt || doc.updatedAt || doc.createdAt,
                metrics: { reach: null, impressions: null, likes: 0, comments: 0, shares: 0, saves: null, views: null, engagementRate: null },
                audienceInteractionsSample: [],
            });
        }
    }

    if (platform === "youtube" || platform === "all") {
        const ytDocs = await YouTubePost.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
        for (const doc of ytDocs) {
            const extId = doc.youtube?.videoId || null;
            items.push({
                platform: "youtube",
                sourcePostId: doc._id,
                externalMediaId: extId,
                permalink: doc.youtube?.videoUrl || "",
                mediaUrl: doc.video?.url || "",
                thumbnailUrl: doc.thumbnail?.url || "",
                contentType: doc.contentType || "short",
                hook: doc.content?.title || doc.content?.hooks?.[0] || "",
                caption: doc.content?.description || "",
                hashtags: doc.content?.tags || [],
                callToAction: "",
                postedAt: doc.youtube?.publishedAt || doc.updatedAt || doc.createdAt,
                metrics: { reach: null, impressions: null, likes: 0, comments: 0, shares: null, saves: null, views: null, engagementRate: null },
                audienceInteractionsSample: [],
            });
        }
    }

    // 2. Augment Instagram items with live metrics (likes, comments, reach, saved, commentsList)
    if (platform === "instagram" || platform === "all") {
        try {
            const overview = await getInstagramAccountOverview({ productId, userId, mediaLimit: limit });
            const liveById = new Map((overview?.recentPosts || []).map((p) => [p.id, p]));
            const followers = Number(overview?.profile?.followers) || 0;

            // Enrich matching Sociva posts
            for (const item of items) {
                if (item.platform !== "instagram" || !item.externalMediaId) continue;
                const live = liveById.get(item.externalMediaId);
                if (live) {
                    item.metrics.likes = Number(live.likes) || 0;
                    item.metrics.comments = Number(live.comments) || 0;
                    item.mediaUrl = item.mediaUrl || live.mediaUrl || "";
                    item.thumbnailUrl = item.thumbnailUrl || live.thumbnailUrl || live.mediaUrl || "";
                    if (followers > 0) {
                        item.metrics.engagementRate = Number((((item.metrics.likes + item.metrics.comments) / followers) * 100).toFixed(2));
                    }
                }
                try {
                    const det = await getInstagramMediaDetails(item.externalMediaId, { productId, userId });
                    if (det.reach != null) item.metrics.reach = det.reach;
                    if (det.saved != null) item.metrics.saves = det.saved;
                    if (Array.isArray(det.commentsList) && det.commentsList.length) {
                        item.audienceInteractionsSample = det.commentsList.slice(0, 8).map((c) => `@${c.username}: ${c.text}`);
                    }
                } catch {
                    // Graceful fallback if insights unavailable for this media type
                }
            }

            // If project has fewer than 5 Sociva-created posts, include recent live IG posts for context
            if (items.filter((i) => i.platform === "instagram").length < 5) {
                for (const live of overview?.recentPosts || []) {
                    if (seenExternal.has(live.id)) continue;
                    seenExternal.add(live.id);
                    const engRate = followers > 0 ? Number((((Number(live.likes) || 0) + (Number(live.comments) || 0)) / followers * 100).toFixed(2)) : null;
                    const entry = {
                        platform: "instagram",
                        sourcePostId: null,
                        externalMediaId: live.id,
                        permalink: live.permalink || "",
                        mediaUrl: live.mediaUrl || "",
                        thumbnailUrl: live.thumbnailUrl || live.mediaUrl || "",
                        contentType: String(live.mediaType || "image").toLowerCase(),
                        hook: extractHook(live.caption),
                        caption: live.caption || "",
                        hashtags: live.hashtags || [],
                        callToAction: "",
                        postedAt: live.timestamp || new Date(),
                        metrics: {
                            reach: null,
                            impressions: null,
                            likes: Number(live.likes) || 0,
                            comments: Number(live.comments) || 0,
                            shares: null,
                            saves: null,
                            views: null,
                            engagementRate: engRate,
                        },
                        audienceInteractionsSample: [],
                    };
                    try {
                        const det = await getInstagramMediaDetails(live.id, { productId, userId });
                        if (det.reach != null) entry.metrics.reach = det.reach;
                        if (det.saved != null) entry.metrics.saves = det.saved;
                        if (Array.isArray(det.commentsList) && det.commentsList.length) {
                            entry.audienceInteractionsSample = det.commentsList.slice(0, 8).map((c) => `@${c.username}: ${c.text}`);
                        }
                    } catch {}
                    items.push(entry);
                    if (items.filter((i) => i.platform === "instagram").length >= limit) break;
                }
            }
        } catch (err) {
            console.warn("[ContentIntelligence] IG live sync skipped:", err.message);
        }
    }

    // 3. Augment Facebook items with live Page post metrics if available
    if (platform === "facebook" || platform === "all") {
        try {
            const fbOverview = await getFacebookPageOverview({ productId, userId, postLimit: limit });
            const fbById = new Map((fbOverview?.recentPosts || []).map((p) => [p.id, p]));
            for (const item of items) {
                if (item.platform !== "facebook" || !item.externalMediaId) continue;
                const live = fbById.get(item.externalMediaId);
                if (live) {
                    item.metrics.likes = Number(live.likes) || 0;
                    item.metrics.comments = Number(live.comments) || 0;
                    item.metrics.shares = Number(live.shares) || 0;
                }
            }
        } catch (err) {
            console.warn("[ContentIntelligence] FB live sync skipped:", err.message);
        }
    }

    return items;
}

/**
 * Sync & evaluate historical posts for a project, caching unchanged posts by metricHash,
 * and update the persistent ContentLearningProfile.
 */
async function syncAndAnalyzeProject({ productId, userId, platform = "instagram", limit = 12, onProgress } = {}) {
    if (!productId || !mongoose.isValidObjectId(productId)) {
        throw Object.assign(new Error("Valid productId is required"), { statusCode: 400 });
    }

    const product = await Product.findById(productId).select("aiProfile").lean();
    const productProfile = product?.aiProfile || {};

    onProgress?.({ stage: "fetching", message: "Syncing published posts and metrics..." });
    const rawPosts = await collectProjectPublishedPosts({ productId, userId, platform, limit });

    const analyses = [];
    let newlyAnalyzed = 0;
    let reusedCache = 0;

    for (let i = 0; i < rawPosts.length; i++) {
        const post = rawPosts[i];
        const metricHash = hashPostState(post);

        const matchQuery = post.externalMediaId
            ? { productId, platform: post.platform, externalMediaId: post.externalMediaId }
            : { productId, platform: post.platform, sourcePostId: post.sourcePostId };

        let existing = await PostAnalysis.findOne(matchQuery).lean();
        if (existing && existing.metricHash === metricHash) {
            reusedCache++;
            analyses.push(existing);
            continue;
        }

        onProgress?.({ stage: "evaluating", current: i + 1, total: rawPosts.length, message: `Evaluating post ${i + 1}/${rawPosts.length}...` });
        const evaluation = await evaluateHistoricalPost({ post, productProfile });

        const completeness = {
            hasReach: post.metrics.reach != null,
            hasSaves: post.metrics.saves != null,
            hasShares: post.metrics.shares != null,
            hasCommentsList: (post.audienceInteractionsSample || []).length > 0,
            note: post.metrics.reach == null ? "Reach metric unavailable from API; evaluated using engagement & content dimensions." : "",
        };

        const saved = await PostAnalysis.findOneAndUpdate(
            matchQuery,
            {
                $set: {
                    ...(userId && { userId }),
                    productId,
                    platform: post.platform,
                    sourcePostId: post.sourcePostId || undefined,
                    externalMediaId: post.externalMediaId || undefined,
                    permalink: post.permalink,
                    mediaUrl: post.mediaUrl,
                    thumbnailUrl: post.thumbnailUrl,
                    contentType: post.contentType,
                    topicCategory: evaluation.topicCategory,
                    hook: post.hook,
                    caption: post.caption,
                    hashtags: post.hashtags,
                    callToAction: post.callToAction,
                    postedAt: post.postedAt,
                    metrics: post.metrics,
                    dataCompleteness: completeness,
                    audienceInteractionsSample: post.audienceInteractionsSample,
                    dimensions: evaluation.dimensions,
                    overallQualityScore: evaluation.overallQualityScore,
                    whatWorked: evaluation.whatWorked,
                    whatPerformedPoorly: evaluation.whatPerformedPoorly,
                    mistakes: evaluation.mistakes,
                    improvements: evaluation.improvements,
                    metricHash,
                    analyzedAt: new Date(),
                },
            },
            { upsert: true, returnDocument: "after" }
        ).lean();

        newlyAnalyzed++;
        analyses.push(saved);
    }

    onProgress?.({ stage: "synthesizing", message: "Updating Content Learning Profile..." });
    const profileData = await buildLearningProfile({ analyses, productProfile, platform });

    const profile = await ContentLearningProfile.findOneAndUpdate(
        { productId, platform },
        {
            $set: {
                ...(userId && { userId }),
                productId,
                platform,
                ...profileData,
                lastSyncedAt: new Date(),
                lastError: "",
            },
        },
        { upsert: true, returnDocument: "after" }
    ).lean();

    return {
        profile,
        analyses,
        stats: { totalFetched: rawPosts.length, newlyAnalyzed, reusedCache },
    };
}

/**
 * Compare a published post against comparable historical posts (same platform + format/topic).
 */
async function comparePostPerformance(postId, { productId } = {}) {
    if (!mongoose.isValidObjectId(postId)) {
        throw Object.assign(new Error("Invalid postId"), { statusCode: 400 });
    }

    const target = await PostAnalysis.findOne({
        $or: [{ _id: postId }, { sourcePostId: postId }],
    }).lean();

    if (!target) {
        return { comparableCount: 0, message: "Sync & analyze this post first to compare performance." };
    }

    const peerFilter = {
        _id: { $ne: target._id },
        productId: productId || target.productId,
        platform: target.platform,
    };
    const allPeers = await PostAnalysis.find(peerFilter).sort({ postedAt: -1 }).limit(20).lean();
    const sameFormatPeers = allPeers.filter((p) => p.contentType === target.contentType);
    const peers = sameFormatPeers.length >= 2 ? sameFormatPeers : allPeers;

    if (!peers.length) {
        return { target, comparableCount: 0, message: "No comparable historical posts yet." };
    }

    const avg = (arr, fn) => {
        const vals = arr.map(fn).filter((v) => v != null && Number.isFinite(v));
        return vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : null;
    };

    const pctDiff = (cur, base) => {
        if (cur == null || base == null || base === 0) return null;
        return Math.round(((cur - base) / base) * 100);
    };

    const avgReach = avg(peers, (p) => p.metrics?.reach);
    const avgEng = avg(peers, (p) => (p.metrics?.likes || 0) + (p.metrics?.comments || 0) + (p.metrics?.saves || 0) + (p.metrics?.shares || 0));
    const avgQuality = avg(peers, (p) => p.overallQualityScore);
    const curEng = (target.metrics?.likes || 0) + (target.metrics?.comments || 0) + (target.metrics?.saves || 0) + (target.metrics?.shares || 0);

    return {
        target,
        comparableCount: peers.length,
        baseline: {
            avgReach,
            avgEngagement: avgEng,
            avgQualityScore: avgQuality,
            avgSaves: avg(peers, (p) => p.metrics?.saves),
            avgShares: avg(peers, (p) => p.metrics?.shares),
        },
        deltaPct: {
            reach: pctDiff(target.metrics?.reach, avgReach),
            engagement: pctDiff(curEng, avgEng),
            qualityScore: pctDiff(target.overallQualityScore, avgQuality),
        },
    };
}

module.exports = {
    collectProjectPublishedPosts,
    syncAndAnalyzeProject,
    comparePostPerformance,
    hashPostState,
};
