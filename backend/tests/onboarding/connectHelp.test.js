const test = require("node:test");
const assert = require("node:assert/strict");

const { askConnectHelp } = require("../../ai/onboarding/ConnectHelpAgent.js");

test("askConnectHelp returns step-by-step Instagram guide with Meta OAuth action", async () => {
    const res = await askConnectHelp({
        message: "How do I connect Instagram?",
        connectedAccounts: [],
    });

    assert.ok(res.reply.toLowerCase().includes("instagram"));
    assert.ok(Array.isArray(res.steps) && res.steps.length >= 2);
    assert.equal(res.action?.type, "meta_oauth");
});

test("askConnectHelp diagnoses no_facebook_pages_found error deterministically", async () => {
    const res = await askConnectHelp({
        message: "__init__",
        lastError: "no_facebook_pages_found",
        connectedAccounts: [],
    });

    assert.ok(res.reply.includes("Facebook Page"));
    assert.equal(res.action?.type, "meta_oauth");
    assert.ok(res.quickReplies.length > 0);
});

test("askConnectHelp uses LLM fallback for custom questions and parses structured JSON", async () => {
    const fakeLlm = {
        generate: async () => JSON.stringify({
            reply: "Switch your Instagram profile to Business first, then connect a Facebook Page.",
            steps: ["Open Instagram Settings", "Link Facebook Page"],
            quickReplies: ["Accept Tester Invite link", "How do I connect YouTube?"],
            actionType: "tester_invites",
        }),
    };

    const res = await askConnectHelp({
        message: "My business account is not appearing in popup",
        connectedAccounts: [{ platform: "youtube" }],
        llm: fakeLlm,
    });

    assert.ok(res.reply.includes("Business"));
    assert.equal(res.steps.length, 2);
    assert.equal(res.action?.type, "external_link");
    assert.ok(res.action?.url.includes("instagram.com/accounts/manage_access"));
});
