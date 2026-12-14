import { Router } from "express";
import {
  createService,
  getServiceById,
  overrideService,
} from "../controllers/service.controller";
import { branchGuard } from "../middleware/branch.middleware";
import {
  isCreateServiceInput,
  isServiceOverrideInput,
  validateBody,
} from "../middleware/validation.middleware";

const router = Router();

router.use(branchGuard);
router.post(
  "/",
  validateBody(
    isCreateServiceInput,
    "customerId, addressId, and planId are required.",
  ),
  createService,
);
router.get("/:id", getServiceById);
router.post(
  "/:id/override",
  validateBody(
    isServiceOverrideInput,
    "A non-empty override reason is required.",
  ),
  overrideService,
);

export default router;
