"use client";

import { assetPath } from "@/lib/assetPath";

/**
 * Loaders for the two decorative WebGL programs vendored from the approved
 * landing reference (owner 2026-11-24). They are plain browser scripts, not
 * React components:
 *
 *  - `trail.js` — the photo-card trail over the intro copy. It is a
 *    self-mounting IIFE that finds `#paperLayer`, `.photo-window` and
 *    `.copy-zone`, appends its own canvas and reads `window.SPLIT_ASSETS`.
 *  - `render.mjs` — the 聚树成印 particle tree / water / seal journey. It
 *    reads `window.gsap` + `ScrollTrigger` (classic scripts, loaded first)
 *    and drives the DOM ids rendered by SealScene.
 */

export const TRAIL_IMAGES = [
  "F149",
  "C105",
  "C028",
  "F085",
  "F132",
  "F080",
  "C104",
  "C036",
  "C068",
  "C124",
  "C016",
  "C073",
].map((id) => assetPath(`/welcome/trail/${id}.jpg`));

type ScrollTriggerLike = { getAll: () => Array<{ kill: () => void }> };

declare global {
  interface Window {
    SPLIT_ASSETS?: { trail: Array<{ src: string; alt: string }> };
    ScrollTrigger?: ScrollTriggerLike;
    gsap?: { ticker: { sleep: () => void; wake: () => void } };
  }
}

const SEAL_MODULE = assetPath("/welcome/scene/render.mjs");
const GSAP_SOURCES = [
  assetPath("/welcome/scene/vendor/gsap/js/gsap.js"),
  assetPath("/welcome/scene/vendor/gsap/js/ScrollTrigger.js"),
];

let vendorPromise: Promise<void> | null = null;

function loadClassicScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.dataset.cqWelcome = src;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error(`welcome asset failed: ${src}`)), {
      once: true,
    });
    document.body.appendChild(script);
  });
}

/** gsap + ScrollTrigger are page globals; load them once per document. */
function loadVendor() {
  if (!vendorPromise) {
    vendorPromise = GSAP_SOURCES.reduce(
      (chain, src) => chain.then(() => loadClassicScript(src)),
      Promise.resolve(),
    );
  }
  return vendorPromise;
}

/**
 * The trail bundle is an IIFE with no teardown, so a fresh query string per
 * mount guarantees a remount attaches to the newly rendered DOM instead of
 * being skipped by the module cache.
 */
export function loadWelcomeTrail() {
  window.SPLIT_ASSETS = {
    trail: TRAIL_IMAGES.map((src) => ({ src, alt: "" })),
  };
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${assetPath("/welcome/scene/bundles/trail.js")}?v=${Date.now()}`;
    script.async = true;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("welcome asset failed: trail bundle")), {
      once: true,
    });
    document.body.appendChild(script);
  });
}

/**
 * `render.mjs` has no exports and registers document-level effects on import,
 * so each mount needs its own cache-busted module instance.
 */
export function loadSealScene() {
  return loadVendor()
    .then(() => {
      window.gsap?.ticker.wake();
    })
    .then(() =>
      import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${SEAL_MODULE}?v=${Date.now()}`),
    )
    .then(() => undefined);
}

/** Stop the vendored seal program when the page unmounts (SPA navigation). */
export function stopSealScene() {
  window.dispatchEvent(new Event("campus:scene-change"));
  window.ScrollTrigger?.getAll().forEach((trigger) => trigger.kill());
  window.gsap?.ticker.sleep();
}
