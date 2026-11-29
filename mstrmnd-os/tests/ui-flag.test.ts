import { test } from "node:test";
import assert from "node:assert/strict";
import { decideRedesign } from "../lib/ui-flag-decision";
import { isPublicPath } from "../lib/proxy-paths";

test("os-redesign: production stays classic unless Steele sets MSTRMND_UI_REDESIGN=1", () => {
  assert.equal(decideRedesign({ vercelEnv: "production", envOverride: undefined, cookie: undefined }), false);
  // Cookies can't opt production users in.
  assert.equal(decideRedesign({ vercelEnv: "production", envOverride: undefined, cookie: "redesign" }), false);
  assert.equal(decideRedesign({ vercelEnv: "production", envOverride: "1", cookie: undefined }), true);
});

test("os-redesign: preview and dev default on, cookie and env can switch to classic", () => {
  assert.equal(decideRedesign({ vercelEnv: "preview", envOverride: undefined, cookie: undefined }), true);
  assert.equal(decideRedesign({ vercelEnv: undefined, envOverride: undefined, cookie: undefined }), true);
  assert.equal(decideRedesign({ vercelEnv: "preview", envOverride: undefined, cookie: "classic" }), false);
  assert.equal(decideRedesign({ vercelEnv: "preview", envOverride: "0", cookie: undefined }), false);
  assert.equal(decideRedesign({ vercelEnv: "preview", envOverride: "0", cookie: "redesign" }), true);
});

test("proxy: flags discovery is public (self-verified), app pages are not", () => {
  assert.equal(isPublicPath("/.well-known/vercel/flags"), true);
  assert.equal(isPublicPath("/sign-in"), true);
  assert.equal(isPublicPath("/eve/v1/sessions"), true);
  assert.equal(isPublicPath("/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/a-4-a/c.js"), true);
  assert.equal(isPublicPath("/opengraph-image"), true);
  assert.equal(isPublicPath("/"), false);
  assert.equal(isPublicPath("/design"), false);
  assert.equal(isPublicPath("/api/third-mind"), false);
});
