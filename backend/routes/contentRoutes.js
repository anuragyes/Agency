const express = require("express");
const { listPlatforms, createBrief, suggestMentions } = require("../controllers/contentController.js");
const { optionalAuth } = require("../middleware/authMiddleware.js");

const contentRouter = express.Router();

contentRouter.use(optionalAuth);
contentRouter.get("/platforms", listPlatforms);
contentRouter.post("/brief", createBrief); // Studio step 1: prompt + platform -> compact JSON brief
contentRouter.post("/mentions/suggest", suggestMentions); // Pre-approve AI mention suggestions (~5 accounts/pages)

module.exports = contentRouter;
