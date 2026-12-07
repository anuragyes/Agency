// ─────────────────────────────────────────────────────────────
// NewPostEvaluationAgent.js — Evaluates a NEW draft against the
// project's ContentLearningProfile + optional user-selected Reference Post.
// Produces non-destructive improvement suggestions for user approval.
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

const evaluateDraftAgainstHistory = async ({
    draft = {},
    platform = "instagram",
    learningProfile = null,
    referencePost = null,
    productProfile = {},
    llm = null,
} = {}) => {
    const p = productProfile?.aiProfile || productProfile || {};
    const draftHook = String(draft.hook || String(draft.caption || "").split("\n")[0] || "").trim();
    const draftCaption = String(draft.caption || draft.description || "").trim();
    const draftCta = String(draft.callToAction || "").trim();

    try {
        const model = llm || LLMFactory.create();
        const systemInstruction = `You are Sociva's Pre-Publication Content Intelligence Reviewer.
Compare the NEW DRAFT against the brand's historical Content Learning Profile and (if provided) the user's selected Reference Post.
Check whether previous mistakes were corrected, identify any remaining/new weaknesses, and generate concrete, NON-DESTRUCTIVE suggested improvements the user can choose to apply.

Return ONLY valid JSON:
{
  "readinessScore": 0,
  "verdict": "1-sentence summary of how this draft compares to past posts",
  "comparisonChecklist": [
    { "area": "Hook", "status": "improved | needs_work | ok", "explanation": "Why..." },
    { "area": "Practical Value & Storytelling", "status": "improved | needs_work | ok", "explanation": "Why..." },
    { "area": "CTA & Engagement", "status": "improved | needs_work | ok", "explanation": "Why..." },
    { "area": "Clarity & Visual Fit", "status": "improved | needs_work | ok", "explanation": "Why..." }
  ],
  "weaknessesFixed": ["..."],
  "newOrRemainingWeaknesses": ["..."],
  "suggestions": {
    "hookRewrite": "Stronger scroll-stopping opening hook (plain text)",
    "captionImprovement": "Full improved plain-text caption (no Markdown ** or # headings)",
    "ctaSuggestion": "Engaging question/action CTA to drive comments & saves",
    "hashtags": ["#tag1", "#tag2", "#tag3"],
    "visualTip": "Specific improvement for image, carousel slides, or video pacing"
  }
}`;

        const input = JSON.stringify({
            platform,
            brand: { name: p.name || "", category: p.category || "", targetAudience: p.targetAudience || [] },
            learningProfile: learningProfile ? {
                strengths: learningProfile.strengths,
                weaknesses: learningProfile.weaknesses,
                recurringMistakes: learningProfile.recurringMistakes,
                improvementPriorities: learningProfile.improvementPriorities,
                recommendedFormats: learningProfile.recommendedFormats,
            } : null,
            referencePost: referencePost ? {
                hook: referencePost.hook,
                caption: String(referencePost.caption || "").slice(0, 500),
                metrics: referencePost.metrics,
                whatWorked: referencePost.whatWorked,
                mistakes: referencePost.mistakes,
                improvements: referencePost.improvements,
            } : null,
            newDraft: {
                contentType: draft.contentType,
                hook: draftHook,
                caption: draftCaption.slice(0, 1500),
                callToAction: draftCta,
                hashtags: draft.hashtags || [],
            },
        });

        const raw = await model.generate({
            systemInstruction,
            input,
            temperature: 0.35,
            responseSchema: { type: "object" },
        });
        const parsed = parseJson(raw);
        if (parsed?.comparisonChecklist) {
            return {
                readinessScore: Math.max(0, Math.min(100, Math.round(Number(parsed.readinessScore) || 72))),
                verdict: String(parsed.verdict || "Draft evaluated against historical learnings.").trim(),
                comparisonChecklist: Array.isArray(parsed.comparisonChecklist) ? parsed.comparisonChecklist.slice(0, 6) : [],
                weaknessesFixed: Array.isArray(parsed.weaknessesFixed) ? parsed.weaknessesFixed.slice(0, 5) : [],
                newOrRemainingWeaknesses: Array.isArray(parsed.newOrRemainingWeaknesses) ? parsed.newOrRemainingWeaknesses.slice(0, 5) : [],
                suggestions: {
                    hookRewrite: String(parsed.suggestions?.hookRewrite || "").trim(),
                    captionImprovement: String(parsed.suggestions?.captionImprovement || "").trim(),
                    ctaSuggestion: String(parsed.suggestions?.ctaSuggestion || "").trim(),
                    hashtags: Array.isArray(parsed.suggestions?.hashtags) ? parsed.suggestions.hashtags.slice(0, 6) : [],
                    visualTip: String(parsed.suggestions?.visualTip || "").trim(),
                },
            };
        }
    } catch (err) {
        console.warn("[NewPostEvaluationAgent] Fallback used:", err.message);
    }

    const hasQ = /\?/.test(draftHook) || /\?/.test(draftCaption);
    return {
        readinessScore: hasQ ? 76 : 64,
        verdict: hasQ
            ? "Good conversational opening; consider sharpening the CTA for more saves and shares."
            : "Your draft is clear, but adding a curiosity hook and question CTA will improve engagement over past posts.",
        comparisonChecklist: [
            { area: "Hook", status: draftHook.length > 10 && draftHook.length <= 125 ? "improved" : "needs_work", explanation: draftHook.length <= 125 ? "Concise opening line." : "Shorten the first line under 125 characters." },
            { area: "CTA & Engagement", status: hasQ ? "ok" : "needs_work", explanation: hasQ ? "Includes a question to invite replies." : "Add a direct question at the end to trigger comments." },
        ],
        weaknessesFixed: draftCaption.includes("\n\n") ? ["Clean paragraph spacing applied"] : [],
        newOrRemainingWeaknesses: hasQ ? [] : ["Needs an interactive comment/save CTA"],
        suggestions: {
            hookRewrite: draftHook ? `Wait — ${draftHook.replace(/^wait\s*[—-]?\s*/i, "")}` : "",
            captionImprovement: "",
            ctaSuggestion: "Which tip are you trying first? Comment below or save this for later!",
            hashtags: draft.hashtags || [],
            visualTip: "Keep key text high-contrast in the top/center safe zone for mobile feeds.",
        },
    };
};

module.exports = { evaluateDraftAgainstHistory };
