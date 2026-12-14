import { Router } from "express";
import {
  createCustomer,
  deleteCustomer,
  getCustomerById,
  getCustomers,
  updateCustomer,
} from "../controllers/customer.controller";
import { branchGuard } from "../middleware/branch.middleware";
import {
  isCreateCustomerInput,
  isUpdateCustomerInput,
  validateBody,
} from "../middleware/validation.middleware";

const router = Router();

router.use(branchGuard);
router.get("/", getCustomers);
router.get("/:id", getCustomerById);
router.post(
  "/",
  validateBody(isCreateCustomerInput, "Invalid customer or address input."),
  createCustomer,
);
router.put(
  "/:id",
  validateBody(isUpdateCustomerInput, "Invalid customer update input."),
  updateCustomer,
);
router.delete("/:id", deleteCustomer);

export default router;
