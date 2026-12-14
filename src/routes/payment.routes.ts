import { Router } from "express";
import { handlePaymentCallback } from "../controllers/payment.controller";
import { branchGuard } from "../middleware/branch.middleware";
import {
  isPaymentCallbackInput,
  validateBody,
} from "../middleware/validation.middleware";

const router = Router();

router.use(branchGuard);
router.post(
  "/callback",
  validateBody(isPaymentCallbackInput, "Invalid payment callback payload."),
  handlePaymentCallback,
);

export default router;
