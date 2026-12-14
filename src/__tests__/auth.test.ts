import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config/db", () => ({
  pool: {
    query: vi.fn(),
  },
}));

import { pool } from "../config/db";
import authRoutes from "../routes/auth.routes";

const app = express();
app.use(express.json());
app.use("/api/auth", authRoutes);

const user = {
  id: "11111111-1111-4111-a111-111111111111",
  email: "sarah.office@fieldsync.com",
  passwordHash: "correct-password",
  fullName: "Sarah Connor",
  role: "OfficeStaff",
  branchId: "b1111111-1111-4111-a111-111111111111",
  branchName: "North Hub",
  branchCode: "BR-NORTH",
  isActive: true,
  status: "Active",
};

describe("POST /api/auth/login", () => {
  beforeEach(() => {
    vi.mocked(pool.query).mockReset();
  });

  it("returns a JWT and user profile for valid credentials", async () => {
    vi.mocked(pool.query).mockResolvedValue([[user], []] as never);

    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "correct-password" });

    expect(response.status).toBe(200);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      branchId: user.branchId,
      branchName: user.branchName,
      branchCode: user.branchCode,
    });
  });

  it("returns 401 for an invalid password", async () => {
    vi.mocked(pool.query).mockResolvedValue([[user], []] as never);

    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "wrong-password" });

    expect(response.status).toBe(401);
  });

  it("returns 401 for an invalid email", async () => {
    vi.mocked(pool.query).mockResolvedValue([[], []] as never);

    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: "unknown@example.com", password: "correct-password" });

    expect(response.status).toBe(401);
  });
});
