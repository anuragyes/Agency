const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const {
    hasDeviceMedia,
    saveUploadedSlotMedia,
    processSingleSlot,
} = require("../../services/weeklyPlanService.js");
const WeeklyPlan = require("../../models/WeeklyPlan.js");
const LLMFactory = require("../../llm/factory/LLMFactory.js");

test("hasDeviceMedia returns true only when imageSource is device and mediaUrls is non-empty", () => {
    assert.equal(hasDeviceMedia({ imageSource: "device", mediaUrls: ["http://localhost:5000/uploads/weekly/a.jpg"] }), true);
    assert.equal(hasDeviceMedia({ imageSource: "device", mediaUrls: [] }), false);
    assert.equal(hasDeviceMedia({ imageSource: "ai", mediaUrls: ["http://localhost:5000/uploads/weekly/a.jpg"] }), false);
    assert.equal(hasDeviceMedia(null), false);
});

test("saveUploadedSlotMedia writes buffer to uploads/weekly and returns public URL", async () => {
    const sampleBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const url = await saveUploadedSlotMedia(sampleBuf, {
        slotId: "tue-1",
        mimeType: "image/jpeg",
        baseUrl: "http://localhost:5000",
    });

    assert.ok(url.includes("/uploads/weekly/device_tue-1_"));
    assert.ok(url.endsWith(".jpg"));

    const filename = url.split("/uploads/weekly/")[1];
    const savedPath = path.join(__dirname, "../../uploads/weekly", filename);
    assert.equal(fs.existsSync(savedPath), true);
    fs.unlinkSync(savedPath);
});

test("processSingleSlot preserves device mediaUrls and generates caption without regenerating AI images", async () => {
    const origCreate = LLMFactory.create;
    const origFindOneAndUpdate = WeeklyPlan.findOneAndUpdate;

    let capturedUpdate = null;
    LLMFactory.create = () => ({
        async generate() {
            return JSON.stringify({
                caption: "Tuesday highlight caption with your real product!",
                hashtags: ["product", "tuesday", "brand"],
            });
        },
    });
    WeeklyPlan.findOneAndUpdate = async (_query, update) => {
        capturedUpdate = update;
        return {
            slots: [
                {
                    slotId: "tue-1",
                    status: "ready",
                    caption: update.$set["slots.$.caption"],
                    hashtags: update.$set["slots.$.hashtags"],
                    mediaUrls: update.$set["slots.$.mediaUrls"],
                    imageSource: update.$set["slots.$.imageSource"],
                },
            ],
        };
    };

    try {
        const uploadedUrl = "http://localhost:5000/uploads/weekly/device_tue-1_sample.jpg";
        const result = await processSingleSlot(
            "64f000000000000000000001",
            {
                slotId: "tue-1",
                dayName: "Tuesday",
                platform: "instagram",
                format: "image",
                topic: "Best-Selling Espresso Beans",
                hook: "Taste fresh roast every morning",
                imagePrompt: "Coffee beans on table",
                imageSource: "device",
                mediaUrls: [uploadedUrl],
            },
            { name: "Cooffo" }
        );

        assert.equal(result.success, true);
        assert.deepEqual(result.mediaUrls, [uploadedUrl]);
        assert.equal(capturedUpdate.$set["slots.$.imageSource"], "device");
        assert.deepEqual(capturedUpdate.$set["slots.$.mediaUrls"], [uploadedUrl]);
        assert.equal(capturedUpdate.$set["slots.$.caption"], "Tuesday highlight caption with your real product!");
        assert.equal(capturedUpdate.$set["slots.$.status"], "ready");
    } finally {
        LLMFactory.create = origCreate;
        WeeklyPlan.findOneAndUpdate = origFindOneAndUpdate;
    }
});
