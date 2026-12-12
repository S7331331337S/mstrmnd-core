import { test } from "node:test";
import assert from "node:assert/strict";
import { poolConfig } from "../lib/db";

const neon = "postgresql://u:p@ep-x-123.us-east-2.aws.neon.tech/db?sslmode=require&channel_binding=require";

test("neon sslmode=require is pinned to verify-full with verification on", () => {
  const cfg = poolConfig(neon, {});
  assert.match(cfg.connectionString!, /sslmode=verify-full&channel_binding=require/);
  assert.equal(cfg.ssl, true);
});

test("prefer and verify-ca are pinned too; verify-full is left alone", () => {
  assert.match(poolConfig("postgres://h/db?sslmode=prefer", {}).connectionString!, /sslmode=verify-full/);
  assert.match(poolConfig("postgres://h/db?sslmode=verify-ca", {}).connectionString!, /sslmode=verify-full/);
  assert.equal(poolConfig("postgres://h/db?sslmode=verify-full", {}).connectionString, "postgres://h/db?sslmode=verify-full");
});

test("neon host without sslmode still uses verified TLS", () => {
  assert.equal(poolConfig("postgres://u@ep-y.neon.tech/db", {}).ssl, true);
});

test("local postgres without ssl hints stays plaintext", () => {
  assert.deepEqual(poolConfig("postgres://postgres:postgres@localhost:5432/mstrmnd", {}), {
    connectionString: "postgres://postgres:postgres@localhost:5432/mstrmnd",
    ssl: undefined,
  });
});

test("PGSSL_INSECURE=1 is an explicit opt-out that drops sslmode so it takes effect", () => {
  const cfg = poolConfig("postgres://h/db?sslmode=require&x=1", { PGSSL_INSECURE: "1" });
  assert.equal(cfg.connectionString, "postgres://h/db?x=1");
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
  assert.equal(poolConfig("postgres://h/db?sslmode=require", { PGSSL_INSECURE: "1" }).connectionString, "postgres://h/db");
});

test("missing connection string yields no ssl config", () => {
  assert.deepEqual(poolConfig(undefined, {}), { connectionString: undefined, ssl: undefined });
});
