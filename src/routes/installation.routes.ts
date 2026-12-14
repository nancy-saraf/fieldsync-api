import { Router } from "express";
import {
  completeJobSync,
  getAssignedJobs,
} from "../controllers/installation.controller";
import { branchGuard } from "../middleware/branch.middleware";
import {
  isCompleteJobSyncInput,
  validateBody,
} from "../middleware/validation.middleware";

const router = Router();

router.use(branchGuard);
router.get("/", getAssignedJobs);
router.post(
  "/:jobId/complete-sync",
  validateBody(isCompleteJobSyncInput, "Invalid job completion payload."),
  completeJobSync,
);

export default router;
