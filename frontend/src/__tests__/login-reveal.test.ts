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
    const deps = {
      login: async () => undefined,
      refreshSession: () => {
        refreshed += 1;
      },
      readMe: async () => ({ role: "STUDENT" }),
      router: {
        replace: (url: string) => replaced.push(url),
        refresh: () => {
          refreshed += 1;
        },
      },
    };
    await landWithReveal(deps);
    assert.deepEqual(replaced, ["/"]);
    assert.equal(refreshed, 2);

    await assert.rejects(
      landWithReveal({
        ...deps,
        login: async () => {
          throw new Error("bad credentials");
        },
      }),
      /bad credentials/,
    );
  });

  test("beginLoginReveal drives DOM overlay, resize seam, and reduced-motion fade", async () => {
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const classes = new Set<string>();
    const makeEl = () => ({
      className: "",
      style: { clipPath: "" },
      clientWidth: 1440,
      clientHeight: 900,
      classList: { add: (c: string) => classes.add(c) },
      setAttribute: () => {},
      append: () => {},
      remove: () => {},
    });
    const listeners: Record<string, (() => void) | undefined> = {};
    Object.assign(globalThis, {
      document: {
        createElement: makeEl,
        body: { append: () => {} },
      },
      window: {
        innerWidth: 1440,
        innerHeight: 900,
        location: { pathname: "/" },
        matchMedia: () => ({ matches: true }),
        addEventListener: (ev: string, fn: () => void) => {
          listeners[ev] = fn;
        },
        removeEventListener: () => {},
      },
    });
    try {
      const reveal = beginLoginReveal();
      listeners.resize?.();
      await reveal.complete({ startPath: "/login", targetPath: "/" });
      assert.equal(classes.has("login-reveal--reduced"), true);
    } finally {
      Object.assign(globalThis, { document: prevDoc, window: prevWin });
    }
  });
});
