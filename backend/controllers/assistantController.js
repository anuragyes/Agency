// ─────────────────────────────────────────────────────────────
// assistantController.js — Endpoints for Sociva Connect Help Chatbot
// ─────────────────────────────────────────────────────────────
const SocialAccount = require("../models/SocialAccount.js");
const { askConnectHelp } = require("../ai/onboarding/ConnectHelpAgent.js");

/**
 * POST /api/assistant/connect-help
 * Body: { message, history?, platform?, productId?, lastError? }
 */
const connectHelp = async (req, res, next) => {
    try {
        const {
            message = "",
            history = [],
            platform = null,
            productId = null,
            lastError = "",
        } = req.body || {};

        let connectedAccounts = [];
        if (req.user?._id) {
            const filter = { userId: req.user._id, status: "connected" };
            connectedAccounts = await SocialAccount.find(filter)
                .select("platform name username")
                .lean();
        }

        const result = await askConnectHelp({
            message,
            history,
            platform,
            productId,
            lastError,
            connectedAccounts,
        });

        return res.json({
            success: true,
            data: {
                ...result,
                connectedPlatforms: [...new Set(connectedAccounts.map((a) => a.platform))],
            },
        });
    } catch (err) {
        next(err);
    }
};

module.exports = { connectHelp };
