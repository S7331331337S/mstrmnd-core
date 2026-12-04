import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { thirdMind } from "../agent/lib/third-mind";
import {
  GENERIC_THIRD_MIND_UNAVAILABLE,
  isMissingDatabaseError,
  missingDatabaseStatus,
  thirdMindClientError,
} from "../lib/missing-database";

const DB_KEYS = [
  "VERCEL",
  "MSTRMND_APP_DATABASE_URL",
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
] as const;

describe("thirdMind Vercel guard", () => {
  const prior: Record<string, string | undefined> = {};

  before(() => {
    for (const key of DB_KEYS) {
      prior[key] = process.env[key];
      delete process.env[key];
    }
  });

  after(() => {
    for (const key of DB_KEYS) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  });

  it("throws a DATABASE_URL error when VERCEL is set and there is no database", () => {
    process.env.VERCEL = "1";
    assert.throws(
      () => thirdMind(),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /DATABASE_URL is not set/);
        assert.match(err.message, /Third-Mind/);
        return true;
      },
    );
  });

  it("maps that error to HTTP 503, the same way signup and /api/third-mind do", () => {
    process.env.VERCEL = "1";
    let caught: unknown;
    try {
      thirdMind();
    } catch (err) {
      caught = err;
    }
    assert.ok(caught, "thirdMind() must throw");
    assert.equal(isMissingDatabaseError(caught), true);
    assert.equal(missingDatabaseStatus(caught, 500), 503);
  });

  it("maps a generic pg-like error to HTTP 500 with no internals in the body", () => {
    const err = new Error('password authentication failed for user "mstrmnd_app"');
    const logs: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };
    try {
      const body = thirdMindClientError(err);
      assert.equal(body.status, 500);
      assert.equal(body.error, GENERIC_THIRD_MIND_UNAVAILABLE);
      assert.equal(
        JSON.stringify(body).includes(err.message),
        false,
        "the response body must not contain the original error message",
      );
      assert.ok(
        logs.some((args) => args.includes(err) || String(args).includes(err.message)),
        "console.error is called with the real error",
      );
    } finally {
      console.error = original;
    }
  });
});
