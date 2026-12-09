import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  parseSignupAllowlist,
  isSignupAllowlisted,
  assertSignupAllowlisted,
  NotAllowlistedError,
} from "../lib/signup-allowlist";

describe("parseSignupAllowlist", () => {
  it("splits on commas and normalizes case and whitespace", () => {
    assert.deepEqual(
      [...parseSignupAllowlist("  Alice@Example.com, bob@example.com ,,")],
      ["alice@example.com", "bob@example.com"],
    );
  });

  it("empty or undefined input is an empty set", () => {
    assert.equal(parseSignupAllowlist(undefined).size, 0);
    assert.equal(parseSignupAllowlist("").size, 0);
    assert.equal(parseSignupAllowlist(" , ").size, 0);
  });
});

describe("isSignupAllowlisted", () => {
  it("allows listed emails, case-insensitively", () => {
    const env = {
      MSTRMND_SIGNUP_ALLOWLIST: "steele@mstrmnd.ai, steele@mstrmndlabs.com",
      NODE_ENV: "production",
    };
    assert.equal(isSignupAllowlisted("steele@mstrmnd.ai", env), true);
    assert.equal(isSignupAllowlisted("Steele@MSTRMND.AI", env), true);
    assert.equal(isSignupAllowlisted("someone@example.com", env), false);
  });

  it("is closed in production when the allowlist is unset", () => {
    assert.equal(
      isSignupAllowlisted("anyone@example.com", { NODE_ENV: "production" }),
      false,
    );
  });

  it("stays open outside production when the allowlist is unset", () => {
    assert.equal(
      isSignupAllowlisted("anyone@example.com", { NODE_ENV: "development" }),
      true,
    );
    assert.equal(
      isSignupAllowlisted("anyone@example.com", { NODE_ENV: "test" }),
      true,
    );
  });
});

describe("assertSignupAllowlisted", () => {
  it("throws NotAllowlistedError for non-listed emails", () => {
    const env = {
      MSTRMND_SIGNUP_ALLOWLIST: "steele@mstrmnd.ai",
      NODE_ENV: "production",
    };
    assert.throws(
      () => assertSignupAllowlisted("nope@example.com", env),
      NotAllowlistedError,
    );
  });

  it("does not throw for listed emails", () => {
    const env = {
      MSTRMND_SIGNUP_ALLOWLIST: "steele@mstrmnd.ai",
      NODE_ENV: "production",
    };
    assert.doesNotThrow(() => assertSignupAllowlisted("steele@mstrmnd.ai", env));
  });
});
