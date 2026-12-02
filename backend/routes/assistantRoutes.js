const express = require("express");
const { connectHelp } = require("../controllers/assistantController.js");
const { optionalAuth } = require("../middleware/authMiddleware.js");

const assistantRouter = express.Router();

assistantRouter.use(optionalAuth);
assistantRouter.post("/connect-help", connectHelp);

module.exports = assistantRouter;
