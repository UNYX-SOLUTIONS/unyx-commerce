import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";

describe("GET /api/health", () => {
  it("responde correctamente", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("unyx-commerce-backend");
    expect(response.body.environment).toBeTruthy();
    expect(response.headers["x-request-id"]).toBeTruthy();
  });

  it("ready verifica base de datos y almacenamiento", async () => {
    const response = await request(app).get("/api/health/ready");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.checks.database.status).toBe("up");
    expect(response.body.checks.storage.status).toBe("up");
    expect(response.body.checks.storage.provider).toBe("local");
  });
});
