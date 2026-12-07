// ─────────────────────────────────────────────────────────────
// intelligenceJobService.js — Async Content Intelligence sync & analysis
// Mirrors researchJobService.js: runs asynchronously in memory (or BullMQ/Redis
// when configured) so historical post analysis never blocks UI requests.
// ─────────────────────────────────────────────────────────────
const crypto = require("crypto");
const { syncAndAnalyzeProject } = require("./contentIntelligenceService.js");

const MEMORY_JOB_TTL_MS = 60 * 60 * 1000;
const memoryJobs = new Map();

const pruneMemoryJobs = () => {
    const cutoff = Date.now() - MEMORY_JOB_TTL_MS;
    for (const [id, job] of memoryJobs) {
        if (job.createdAt < cutoff) memoryJobs.delete(id);
    }
};

const startIntelligenceSyncJob = async ({ productId, userId, platform = "instagram", limit = 12 } = {}) => {
    pruneMemoryJobs();
    const jobId = `intel_${crypto.randomBytes(8).toString("hex")}`;
    const job = {
        jobId,
        state: "active",
        progress: { stage: "queued", message: "Starting Content Intelligence sync..." },
        result: null,
        failedReason: null,
        createdAt: Date.now(),
    };
    memoryJobs.set(jobId, job);

    // Run asynchronously in background
    Promise.resolve()
        .then(() =>
            syncAndAnalyzeProject({
                productId,
                userId,
                platform,
                limit,
                onProgress: (p) => {
                    job.progress = p;
                },
            })
        )
        .then((res) => {
            job.state = "completed";
            job.progress = { stage: "done", message: "Content Intelligence updated!" };
            job.result = res;
        })
        .catch((err) => {
            job.state = "failed";
            job.failedReason = err.message || "Sync failed";
        });

    return { jobId, mode: "async" };
};

const getIntelligenceSyncJob = async (jobId) => {
    pruneMemoryJobs();
    return memoryJobs.get(jobId) || null;
};

module.exports = { startIntelligenceSyncJob, getIntelligenceSyncJob };
