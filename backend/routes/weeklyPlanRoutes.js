// ─────────────────────────────────────────────────────────────
// weeklyPlanRoutes.js — API Routes for 7-Day Batch Planner
// ─────────────────────────────────────────────────────────────
const express = require("express");
const {
  createPlan,
  getLatestPlan,
  getPlanById,
  addSlot,
  updateSlot,
  removeSlot,
  uploadSlotMedia,
  generateAssets,
  regenerateSlot,
  toggleApproval,
  approveAll,
  scheduleAll,
  deletePlan,
} = require("../controllers/weeklyPlanController.js");

const weeklyPlanRouter = express.Router();

weeklyPlanRouter.post("/create", createPlan);
weeklyPlanRouter.get("/latest", getLatestPlan);
weeklyPlanRouter.get("/:id", getPlanById);
weeklyPlanRouter.delete("/:id", deletePlan);
weeklyPlanRouter.post("/:id/slots", addSlot);
weeklyPlanRouter.patch("/:id/slots/:slotId", updateSlot);
weeklyPlanRouter.delete("/:id/slots/:slotId", removeSlot);
weeklyPlanRouter.post(
  "/:id/slots/:slotId/upload-media",
  express.raw({ type: ["image/*", "video/*"], limit: process.env.MAX_UPLOAD_SIZE || "50mb" }),
  uploadSlotMedia
);
weeklyPlanRouter.post("/:id/generate-assets", generateAssets);
weeklyPlanRouter.post("/:id/slots/:slotId/regenerate", regenerateSlot);
weeklyPlanRouter.post("/:id/slots/:slotId/approve", toggleApproval);
weeklyPlanRouter.post("/:id/approve-all", approveAll);
weeklyPlanRouter.post("/:id/schedule-all", scheduleAll);

module.exports = weeklyPlanRouter;

