import { Router } from "express";
import { verifyAuth } from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  getMyConversations,
  getThreadMessages,
  sendMessage,
} from "./messages.controller";
import { sendMessageSchema } from "./messages.validation";

const router = Router();
router.use(verifyAuth);

router.get("/conversations", getMyConversations);
router.get("/thread/:listingId/:peerId", getThreadMessages);
router.post("/", validateBody(sendMessageSchema), sendMessage);

export default router;
