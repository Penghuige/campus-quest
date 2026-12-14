import assert from "node:assert/strict";
import test from "node:test";

import nextConfig from "../../next.config";

test("anonymous root serves the welcome landing without a redirect hop", async () => {
  assert.equal(typeof nextConfig.rewrites, "function");
  const result = await (
    nextConfig.rewrites as () => Promise<
      | Array<{
          source: string;
          destination: string;
          missing?: Array<{ type: string; key: string }>;
        }>
      | {
          beforeFiles: Array<{
            source: string;
            destination: string;
            missing?: Array<{ type: string; key: string }>;
          }>;
        }
    >
  )();
  const rules = Array.isArray(result) ? result : result.beforeFiles;
  const rule = rules.find((candidate) => candidate.source === "/");
  assert.ok(rule, "the root rewrite rule is registered");
  assert.equal(rule?.destination, "/welcome");
  assert.deepEqual(rule?.missing, [
    { type: "cookie", key: "csrf_token" },
    { type: "cookie", key: "cq_shell" },
  ]);
  if (!Array.isArray(result)) {
    assert.ok(
      result.beforeFiles.some((candidate) => candidate.source === "/"),
      "the root rule must run before the filesystem match",
    );
  }
});