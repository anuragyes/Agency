// ─────────────────────────────────────────────────────────────
// ConnectHelpAgent.js — Onboarding & OAuth Troubleshooting Chatbot
// Guides new users step-by-step to connect Instagram, Facebook Page,
// or YouTube in Sociva, combining deterministic OAuth rules + LLMFactory.
// ─────────────────────────────────────────────────────────────
const LLMFactory = require("../../llm/factory/LLMFactory");

const QUICK_DEFAULT = [
    "How do I connect Instagram?",
    "How do I connect Facebook Page?",
    "How do I connect YouTube?",
    "I got an error connecting",
];

const parseJson = (text) => {
    if (text && typeof text === "object") return text;
    const t = String(text || "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
    try { return JSON.parse(t); } catch { /* extract outer object */ }
    const s = t.indexOf("{");
    const e = t.lastIndexOf("}");
    return s !== -1 && e > s ? JSON.parse(t.slice(s, e + 1)) : null;
};

/**
 * Deterministic instant responses for key onboarding buttons & known OAuth errors
 * so users always get exact steps without latency or LLM hallucination.
 */
const matchDeterministicReply = ({ message = "", platform = null, lastError = "", connectedPlatforms = [] }) => {
    const q = String(message || "").toLowerCase().trim();
    const err = String(lastError || "").toLowerCase();

    // 1. Auto-handle OAuth error URLs
    if (err.includes("no_facebook_pages_found") || q.includes("no facebook page")) {
        return {
            reply:
                "Meta could not find a Facebook Page linked to your account. Instagram Business/Creator accounts MUST be connected through a Facebook Page for Sociva's official API to work.",
            steps: [
                "Open the Instagram app -> Settings & privacy -> Account type & tools -> Switch to Professional account (Business or Creator).",
                "Go to Instagram Profile -> Edit Profile -> Page -> Connect or Create a Facebook Page.",
                "Click 'Continue with Meta / Facebook' below and make sure ALL Pages & Instagram accounts are checked when Meta asks for permissions.",
            ],
            quickReplies: ["Still not showing my Page", "How to accept Tester invite", "Connect YouTube instead"],
            action: { type: "meta_oauth", label: "Try Meta Connect Again" },
        };
    }

    if (err.includes("redirect_uri") || err.includes("url blocked") || q.includes("url blocked") || q.includes("redirect")) {
        return {
            reply:
                "That redirect block happens when the app's Meta OAuth settings haven't whitelisted the callback URL or Client/Web OAuth Login is turned off.",
            steps: [
                "If you are a new user testing this app: ask the Sociva admin to add your Instagram username as an Instagram Tester.",
                "Once added, open Instagram Apps & Websites -> Tester Invites -> click Accept.",
                "Then retry 'Continue with Meta / Facebook' below.",
            ],
            quickReplies: ["How to accept Tester invite", "How do I connect Instagram?", "Connect YouTube instead"],
            action: { type: "external_link", label: "Open Instagram Tester Invites", url: "https://www.instagram.com/accounts/manage_access/" },
        };
    }

    if (err.includes("user cancelled") || q.includes("cancelled")) {
        return {
            reply:
                "Authorization was cancelled before completing login. To connect your account, please complete all permission prompts in the popup without closing it.",
            steps: [
                "Click 'Continue with Meta / Facebook' below.",
                "Select the Facebook Page and linked Instagram account you want Sociva to manage.",
                "Click Save / Continue to return back to Sociva.",
            ],
            quickReplies: ["How do I connect Instagram?", "How do I connect Facebook Page?"],
            action: { type: "meta_oauth", label: "Continue with Meta / Facebook" },
        };
    }

    // 2. Platform-specific guided flows
    if (q === "how do i connect instagram?" || q === "connect instagram" || (q === "__init__" && platform === "instagram")) {
        const hasIg = connectedPlatforms.includes("instagram");
        if (hasIg) {
            return {
                reply: "Your Instagram Business account is already connected and active! You can publish posts, fetch live hashtags, and track insights right now.",
                steps: [
                    "To switch accounts, click 'Switch / Reconnect Account' in the modal.",
                    "Or head straight to AI Content Studio to generate and publish your next post.",
                ],
                quickReplies: ["How do I connect Facebook Page?", "How do I connect YouTube?"],
                action: { type: "navigate", label: "Go to AI Content Studio", to: "/app/studio" },
            };
        }
        return {
            reply: "Follow these 3 quick steps to connect your Instagram account to Sociva:",
            steps: [
                "1. Switch to Business/Creator: In Instagram mobile app -> Settings -> Account type & tools -> Switch to Professional account.",
                "2. Link a Facebook Page: Edit Profile -> Page -> Link your Instagram account to a Facebook Page (required by Meta API).",
                "3. (If app is in Dev Mode) Accept Tester Invite: Open Instagram 'Apps and Websites' -> Tester Invites -> Accept, then click Connect below.",
            ],
            quickReplies: ["Accept Tester Invite link", "I don't have a Facebook Page", "I got an error connecting"],
            action: { type: "meta_oauth", label: "Continue with Meta / Facebook" },
        };
    }

    if (q.includes("tester") || q.includes("invite") || q.includes("accept tester")) {
        return {
            reply: "While the Meta app is in Development Mode, invited testers must accept the invite inside Instagram before connecting:",
            steps: [
                "Log in to Instagram in your browser with your business/creator account.",
                "Click the button below to open Instagram 'Apps and Websites'.",
                "Open the 'Tester Invites' tab and click 'Accept' next to the app.",
                "Come back here and click 'Continue with Meta / Facebook'.",
            ],
            quickReplies: ["How do I connect Instagram?", "I accepted, connect now"],
            action: { type: "external_link", label: "Open Tester Invites", url: "https://www.instagram.com/accounts/manage_access/" },
        };
    }

    if (q === "how do i connect facebook page?" || q === "connect facebook" || (q === "__init__" && platform === "facebook")) {
        return {
            reply: "Connecting your Facebook Page takes about 30 seconds via Meta OAuth:",
            steps: [
                "Make sure you have Admin / Full Control access to the Facebook Page you want to manage.",
                "Click 'Continue with Meta / Facebook' below.",
                "In the Meta popup, select all Pages you want Sociva to publish to and approve the requested permissions.",
            ],
            quickReplies: ["No Facebook Page error", "How do I connect Instagram?", "How do I connect YouTube?"],
            action: { type: "meta_oauth", label: "Continue with Meta / Facebook" },
        };
    }

    if (q === "how do i connect youtube?" || q === "connect youtube" || (q === "__init__" && platform === "youtube")) {
        return {
            reply: "You have two ways to connect YouTube in Sociva:",
            steps: [
                "Option A (Recommended for Publishing): Click 'Connect YouTube (Google OAuth)' to authorize video uploads, custom AI thumbnails, and channel analytics.",
                "Option B (Stats Only): Enter your channel @handle (e.g. @yourchannel) in the modal to track public metrics without publishing permissions.",
            ],
            quickReplies: ["How do I connect Instagram?", "How do I connect Facebook Page?"],
            action: { type: "youtube_oauth", label: "Connect YouTube (OAuth 2.0)" },
        };
    }

    if (q.includes("don't have a facebook page") || q.includes("personal") || q.includes("only instagram")) {
        return {
            reply: "Meta's official publishing API does not allow direct login with a Personal Instagram account alone—it requires an Instagram Business/Creator account linked to a Facebook Page.",
            steps: [
                "Create a quick Facebook Page (takes 1 minute) using your Facebook profile.",
                "In Instagram -> Edit Profile -> Page -> Connect that new Facebook Page.",
                "Then click 'Continue with Meta / Facebook' in Sociva—both your Facebook Page and Instagram will connect together!",
            ],
            quickReplies: ["Accept Tester Invite link", "I linked my Page, connect now"],
            action: { type: "meta_oauth", label: "Continue with Meta / Facebook" },
        };
    }

    if (q === "i accepted, connect now" || q === "i linked my page, connect now") {
        return {
            reply: "Awesome! You are ready to authorize. Click the button below to complete Meta OAuth and select your Page & Instagram account.",
            steps: [],
            quickReplies: ["I got an error connecting", "How do I connect YouTube?"],
            action: { type: "meta_oauth", label: "Continue with Meta / Facebook" },
        };
    }

    return null;
};

/**
 * Main entrypoint for the Connect Help Chatbot.
 */
const askConnectHelp = async ({
    message = "",
    history = [],
    platform = null,
    lastError = "",
    connectedAccounts = [],
    llm = null,
} = {}) => {
    const connectedPlatforms = [...new Set((connectedAccounts || []).map((a) => a.platform).filter(Boolean))];

    // 1. Initial greeting when widget opens or modal opens
    if (!message || message === "__init__") {
        const direct = matchDeterministicReply({ message: "__init__", platform, lastError, connectedPlatforms });
        if (direct && (platform || lastError)) return direct;

        return {
            reply: connectedPlatforms.length
                ? `Hi! I'm your Connect Assistant. You currently have ${connectedPlatforms.join(", ")} connected. Which account would you like to add or troubleshoot next?`
                : "Hi! I'm your Connect Assistant. I'll guide you step-by-step to connect your Instagram, Facebook Page, or YouTube channel in under 2 minutes. Which platform are you connecting?",
            steps: [],
            quickReplies: QUICK_DEFAULT,
            action: null,
        };
    }

    // 2. Check deterministic flows first (zero latency, exact Sociva rules)
    const deterministic = matchDeterministicReply({ message, platform, lastError, connectedPlatforms });
    if (deterministic) return deterministic;

    // 3. LLM fallback for custom / natural-language questions
    try {
        const model = llm || LLMFactory.create();
        const systemInstruction = `You are Sociva's friendly Onboarding & Social Connect Assistant.
Your ONLY job is to help users connect their social media accounts (Instagram, Facebook Page, YouTube) in Sociva and troubleshoot OAuth errors.

EXACT SOCIVA KNOWLEDGE BASE:
1. Instagram:
   - Requires Instagram Business or Creator account (Personal accounts cannot publish via API).
   - MUST be linked to a Facebook Page (Meta Graph API requirement).
   - Connecting uses "Continue with Meta / Facebook" (GET /api/auth/meta/connect).
   - If the Meta app is in Development Mode, the user's Instagram handle must be added as an Instagram Tester by the app admin and accepted at https://www.instagram.com/accounts/manage_access/ under "Tester Invites".
   - Common errors:
     * "no_facebook_pages_found": Instagram isn't linked to a Facebook Page or Page permission wasn't checked in the popup.
     * "User cancelled authorization": User closed or denied the Meta permission popup.
     * "URL blocked / redirect_uri": Callback URL missing in Meta Developer Portal or OAuth toggle disabled.
2. Facebook Page:
   - Requires Admin access on the Page. Uses the same "Continue with Meta / Facebook" button.
3. YouTube:
   - Full publishing (videos, Shorts, AI thumbnails) uses Google OAuth ("Connect YouTube Channel (OAuth 2.0)").
   - Metrics-only tracking works by entering the @channel handle in the modal.
4. Other channels (LinkedIn, TikTok, X, Threads, Pinterest, WhatsApp): Coming soon in Sociva.

USER'S LIVE STATUS:
- Connected platforms right now: ${connectedPlatforms.length ? connectedPlatforms.join(", ") : "None yet"}
- Selected modal platform: ${platform || "none"}
- Recent OAuth error: ${lastError || "none"}

Return STRICT JSON only in this exact schema:
{
  "reply": "Concise, helpful answer in 1-3 sentences.",
  "steps": ["Optional short step 1", "Optional short step 2"],
  "quickReplies": ["2 to 3 short follow-up question buttons"],
  "actionType": "none | meta_oauth | youtube_oauth | tester_invites | studio"
}`;

        const recentHistory = (Array.isArray(history) ? history : [])
            .slice(-6)
            .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${String(h.text || "").slice(0, 300)}`)
            .join("\n");

        const input = `${recentHistory ? `RECENT CHAT:\n${recentHistory}\n\n` : ""}USER MESSAGE: ${String(message).slice(0, 600)}\nReturn valid JSON only.`;

        const rawText = await model.generate({
            systemInstruction,
            input,
            temperature: 0.3,
            responseSchema: { type: "object" },
        });

        const parsed = parseJson(rawText);
        if (parsed?.reply) {
            const actionMap = {
                meta_oauth: { type: "meta_oauth", label: "Continue with Meta / Facebook" },
                youtube_oauth: { type: "youtube_oauth", label: "Connect YouTube (OAuth 2.0)" },
                tester_invites: { type: "external_link", label: "Open Tester Invites", url: "https://www.instagram.com/accounts/manage_access/" },
                studio: { type: "navigate", label: "Go to AI Content Studio", to: "/app/studio" },
            };
            return {
                reply: String(parsed.reply).trim(),
                steps: Array.isArray(parsed.steps) ? parsed.steps.map(String).slice(0, 5) : [],
                quickReplies: Array.isArray(parsed.quickReplies) && parsed.quickReplies.length
                    ? parsed.quickReplies.map(String).slice(0, 4)
                    : QUICK_DEFAULT.slice(0, 3),
                action: actionMap[parsed.actionType] || null,
            };
        }
    } catch (err) {
        console.warn("[ConnectHelpAgent] LLM fallback error:", err.message);
    }

    // 4. Safe deterministic fallback if LLM fails
    return {
        reply:
            "To connect your account, open the platform card (Instagram, Facebook, or YouTube) and follow the OAuth prompt. Make sure Instagram is a Business/Creator account linked to a Facebook Page.",
        steps: [
            "For Instagram/Facebook: Click 'Continue with Meta / Facebook' and approve all Page permissions.",
            "For YouTube: Click 'Connect YouTube Channel (OAuth 2.0)' for publishing, or enter your @handle for stats.",
        ],
        quickReplies: QUICK_DEFAULT,
        action: platform === "youtube"
            ? { type: "youtube_oauth", label: "Connect YouTube (OAuth 2.0)" }
            : { type: "meta_oauth", label: "Continue with Meta / Facebook" },
    };
};

module.exports = { askConnectHelp, QUICK_DEFAULT };

