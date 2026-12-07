const express = require("express");
const {
    getProfile,
    syncIntelligence,
    getSyncJob,
    listProjectPosts,
    evaluateDraft,
    comparePost,
} = require("../controllers/contentIntelligenceController.js");
const { optionalAuth } = require("../middleware/authMiddleware.js");

const intelligenceRouter = express.Router();

intelligenceRouter.use(optionalAuth);
intelligenceRouter.get("/profile", getProfile);
intelligenceRouter.post("/sync", syncIntelligence);
intelligenceRouter.get("/sync/jobs/:jobId", getSyncJob);
intelligenceRouter.get("/posts", listProjectPosts);
intelligenceRouter.post("/evaluate-draft", evaluateDraft);
intelligenceRouter.get("/compare/:postId", comparePost);

module.exports = intelligenceRouter;
