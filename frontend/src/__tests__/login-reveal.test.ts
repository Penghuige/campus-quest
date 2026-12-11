/**
 * Regression test for the login-reveal tear timing (owner report: after
 * the paper tears, the OLD login page was showing again over slow/flaky
 * networks). The reveal overlay must NOT tear off until the destination
 * route has actually rendered. The render-ready signal in this Next.js
 * setup is `window.location.pathname` changing — `router.replace` does
 * not commit the URL until the new route segment paints.
 *
 * `waitForPathChange` is the pure, unit-pinnable seam: the pathname source
 * is injected so the contract holds without a DOM.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { waitForPathChange } from "../features/auth/loginReveal";

describe("waitForPathChange (the reveal must not tear before the destination renders)", () => {
  test("resolves true once the pathname diverges from the starting path", async () => {
    let current = "/login";
    setTimeout(() => {
      current = "/";
    }, 60);
    const changed = await waitForPathChange("/login", {
      getPathname: () => current,
      timeoutMs: 1000,
      intervalMs: 20,
    });
    assert.equal(changed, true);
  });

  test("resolves false when the pathname never changes (soft nav stalled/dropped)", async () => {
    const changed = await waitForPathChange("/login", {
      getPathname: () => "/login",
      timeoutMs: 120,
      intervalMs: 20,
    });
    assert.equal(changed, false);
  });

  test("resolves immediately when the path has already changed", async () => {
    const changed = await waitForPathChange("/login", {
      getPathname: () => "/",
      timeoutMs: 1000,
      intervalMs: 20,
    });
    assert.equal(changed, true);
  });
});
