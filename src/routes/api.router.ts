import { Router } from "express";
import customerRoutes from "./customer.routes";
import installationRoutes from "./installation.routes";
import paymentRoutes from "./payment.routes";
import serviceRoutes from "./service.routes";

/** Combines all version-one API route groups. */
const apiRouter = Router();

apiRouter.use("/customers", customerRoutes);
apiRouter.use("/installation-jobs", installationRoutes);
apiRouter.use("/payments", paymentRoutes);
apiRouter.use("/services", serviceRoutes);

export default apiRouter;
