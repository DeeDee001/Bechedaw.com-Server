import { Router } from "express";
import { validateBody } from "../../middlewares/validate";
import { chatWithAssistant } from "./assistant.controller";
import { assistantChatSchema } from "./assistant.validation";

const router = Router();

router.post("/chat", validateBody(assistantChatSchema), chatWithAssistant);

export default router;
