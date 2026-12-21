/** @jest-environment node */
import type { NextRequest } from "next/server";

import { GET } from "@/app/api/cron/email-changes/route";

const sweep = jest.fn();
jest.mock("@/lib/emailChange", () => ({ applyAllDueEmailChanges: (...a: unknown[]) => sweep(...a) }));

const SECRET = "c".repeat(32);
const call = (authorization?: string) =>
  GET(new Request("http://velo.test/api/cron/email-changes", { headers: authorization ? { authorization } : {} }) as unknown as NextRequest);

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
  sweep.mockReset().mockResolvedValue({ due: 2, applied: 2, failed: 0 });
});

it("runs the sweep for the scheduler and reports what it did", async () => {
  const res = await call(`Bearer ${SECRET}`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ data: { due: 2, applied: 2, failed: 0 } });
});

it("does nothing for anyone else, or when no secret is configured", async () => {
  expect((await call()).status).toBe(401);
  expect((await call("Bearer nope")).status).toBe(401);
  delete process.env.CRON_SECRET;
  expect((await call(`Bearer ${SECRET}`)).status).toBe(401);
  expect(sweep).not.toHaveBeenCalled();
});

it("answers 500 when the sweep itself fails", async () => {
  sweep.mockRejectedValue(new Error("db down"));
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  expect((await call(`Bearer ${SECRET}`)).status).toBe(500);
  log.mockRestore();
});
