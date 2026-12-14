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

import {
  beginLoginReveal,
  landWithReveal,
  waitForPathChange,
} from "../features/auth/loginReveal";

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

describe("beginLoginReveal and landWithReveal (SSR/no-DOM seam)", () => {
  test("beginLoginReveal returns no-op handle when document is undefined", async () => {
    const reveal = beginLoginReveal();
    await reveal.complete();
    reveal.abort();
  });

  test("landWithReveal navigates on success and rethrows on login error", async () => {
    const replaced: string[] = [];
    let refreshed = 0;
    await landWithReveal({
      login: async () => undefined,
      refreshSession: () => {},
      readMe: async () => ({ role: "STUDENT" }),
      router: {
        replace: (url) => replaced.push(url),
        refresh: () => {
          refreshed += 1;
        },
      },
    });
    assert.deepEqual(replaced, ["/"]);
    assert.equal(refreshed, 1);

    await assert.rejects(
      landWithReveal({
        login: async () => {
          throw new Error("bad credentials");
        },
        refreshSession: () => {},
        readMe: async () => ({ role: "STUDENT" }),
        router: { replace: () => {}, refresh: () => {} },
      }),
      /bad credentials/,
    );
  });
});
