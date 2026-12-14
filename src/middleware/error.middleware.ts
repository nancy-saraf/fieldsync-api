import type { ErrorRequestHandler } from "express";
import type { RequestHandler } from "express";
import { AppError } from "../services/app-error";

/** Forwards unmatched requests as standardized 404 application errors. */
export const notFoundMiddleware: RequestHandler = (req, _res, next) => {
  next(
    new AppError(`Route ${req.method} ${req.originalUrl} was not found.`, 404),
  );
};

/** Converts application and unexpected errors into safe JSON responses. */
export const errorMiddleware: ErrorRequestHandler = (
  error,
  _req,
  res,
  next,
) => {
  console.error("Unhandled request error:", error);

  if (res.headersSent) {
    next(error);
    return;
  }

  const isExpectedError = error instanceof AppError;
  const statusCode = isExpectedError ? error.statusCode : 500;
  const response: { success: false; error: string; details?: unknown } = {
    success: false,
    error: isExpectedError ? error.message : "Internal server error.",
  };

  if (isExpectedError && error.details !== undefined) {
    response.details = error.details;
  }

  res.status(statusCode).json(response);
};
