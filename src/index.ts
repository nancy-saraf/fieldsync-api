import "dotenv/config";
import cors from "cors";
import express from "express";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import swaggerUi from "swagger-ui-express";
import { parse as parseYaml } from "yaml";
import authRoutes from "./routes/auth.routes";
import apiRouter from "./routes/api.router";
import {
  errorMiddleware,
  notFoundMiddleware,
} from "./middleware/error.middleware";
import type { RequestHandler } from "express";

const app = express();
const port = Number(process.env.PORT || 7123);
const openApiYamlPath = resolve(process.cwd(), "docs/openapi.yaml");
const openApiSpec = parseYaml(readFileSync(openApiYamlPath, "utf8"));

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

app.use(cors());
app.use(express.json());

/** Reports that the HTTP process is accepting requests. */
const healthCheck: RequestHandler = (_req, res) => {
  res.status(200).json({ status: "ok" });
};

/** Logs the API address once the HTTP listener is ready. */
function logStartupStatus(): void {
  console.log(`FieldSync API listening at http://localhost:${port}`);
  console.log(`Health check available at http://localhost:${port}/health`);
  console.log(`Swagger UI available at http://localhost:${port}/api-docs`);
}
app.use("/api/auth", authRoutes);
app.get("/health", healthCheck);
app.use("/api", apiRouter);
app.get("/api-docs.json", (_req, res) => {
  res.json(openApiSpec);
});
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));
app.use(notFoundMiddleware);
app.use(errorMiddleware);

/** Starts the HTTP server and reports its local endpoints. */
function startServer(): void {
  app.listen(port, logStartupStatus);
}

startServer();

export default app;
