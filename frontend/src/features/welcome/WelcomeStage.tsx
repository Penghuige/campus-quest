"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { assetPath } from "@/lib/assetPath";
import { enterLogin, enterOverview } from "@/lib/pageHandoff";

import { IntroScene } from "./IntroScene";
import { SealScene } from "./SealScene";
import { loadSealScene, loadWelcomeTrail, stopSealScene } from "./landing-runtime";
import { useInkReveal } from "./useInkReveal";

const ARROW_PATH = "M.5 5h26m-4-4 4 4-4 4";
const CHEVRON_PATH = "M12 5v14m-6-6 6 6 6-6";

type Scene = "hero" | "intro" | "seal";
type Phase = "idle" | "out" | "in";

const SCENE_NAMES: Record<Scene, string> = {
  hero: "智汇华师",
  intro: "图文介绍",
  seal: "聚树成印",
};

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return reduced;
}

/**
 * The public landing page (owner 2026-11-24), ported from the approved
 * reference: ink hero → photo/copy intro → 聚树成印 seal scene → login.
 *
 * The reference swaps scenes instead of scrolling through them: only the
 * selected scene occupies flow, a fixed shade covers the 220ms swap, and the
 * seal stage is a fixed WebGL canvas driven by the `#scroll-space` spacer.
 * `document.documentElement.dataset.scene` / `scenePhase` are the contract the
 * vendored reference scripts read, so they are updated synchronously here.
 */
export function WelcomeStage() {
  const reduced = useReducedMotion();
  const [pointerFine, setPointerFine] = useState(false);
  const [inkReady, setInkReady] = useState(false);
  const [scene, setScene] = useState<Scene>("hero");
  const [busy, setBusy] = useState(false);

  const sceneRef = useRef<Scene>("hero");
  const phaseRef = useRef<Phase>("idle");
  const shadeRef = useRef<HTMLDivElement>(null);
  const trailStarted = useRef(false);
  const sealStarted = useRef(false);
  const heroCanvas = useRef<HTMLCanvasElement>(null);
  const heroImage = useRef<HTMLImageElement>(null);
  const introRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const media = window.matchMedia("(hover: hover) and (pointer: fine)");
    const sync = () => setPointerFine(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const animatedInk = scene === "hero" && inkReady && !reduced && pointerFine;
  useInkReveal(heroCanvas, heroImage, animatedInk);

  const startTrail = useCallback(() => {
    if (trailStarted.current) return;
    trailStarted.current = true;
    void loadWelcomeTrail().catch((error: unknown) => {
      trailStarted.current = false;
      console.warn("image trail unavailable", error);
    });
  }, []);

  const startSeal = useCallback(() => {
    if (sealStarted.current) return;
    sealStarted.current = true;
    void loadSealScene().catch((error: unknown) => {
      sealStarted.current = false;
      console.warn("seal scene unavailable", error);
    });
  }, []);

  const setPhase = useCallback((phase: Phase) => {
    phaseRef.current = phase;
    document.documentElement.dataset.scenePhase = phase;
    window.dispatchEvent(new Event("campus:scene-state"));
  }, []);

  const show = useCallback((next: Scene) => {
    sceneRef.current = next;
    document.documentElement.dataset.scene = next;
    // The reference scripts measure the new scene synchronously: commit the
    // hidden/inert attributes before dispatching the scene-change event.
    flushSync(() => setScene(next));
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new CustomEvent("campus:scene-change", { detail: { scene: next } }));
  }, []);

  const fade = useCallback(
    async (next: Scene) => {
      if (phaseRef.current !== "idle" || sceneRef.current === next) return;
      const shade = shadeRef.current;
      setBusy(true);
      setPhase("out");
      if (shade) {
        shade.style.background = next === "seal" ? "var(--welcome-deep)" : "var(--welcome-paper)";
        if (!reduced) {
          await shade.animate(
            [{ opacity: Number(getComputedStyle(shade).opacity) }, { opacity: 1 }],
            { duration: 220, easing: "ease-in-out", fill: "forwards" },
          ).finished;
        }
        shade.style.opacity = "1";
      }
      show(next);
      if (next !== "hero") {
        startTrail();
        startSeal();
      }
      setPhase("in");
      if (shade) {
        if (!reduced) {
          await shade.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 260,
            easing: "ease-in-out",
            fill: "forwards",
          }).finished;
        }
        shade.style.opacity = "0";
      }
      setPhase("idle");
      setBusy(false);
      document
        .querySelector<HTMLElement>(
          next === "hero"
            ? "#hero .scene-next"
            : next === "intro"
              ? "#paperLayer .scene-next"
              : ".seal-fallback",
        )
        ?.focus({ preventScroll: true });
    },
    [reduced, setPhase, show, startSeal, startTrail],
  );

  // The landing hands over to the poster overview (owner 2026-12-06) for the
  // preview tour; the cover keeps the paper ground across the document swap.
  const enter = useCallback(() => void enterOverview(), []);
  // A direct login/register path stays one click away on every scene — the
  // cinematic journey is optional, never the only route in.
  const enterLoginNow = useCallback(() => void enterLogin(), []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("welcome-doc");
    root.dataset.scene = "hero";
    root.dataset.scenePhase = "idle";
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = "manual";
    startTrail();
    return () => {
      root.classList.remove("welcome-doc");
      delete root.dataset.scene;
      delete root.dataset.scenePhase;
      history.scrollRestoration = previousRestoration;
      stopSealScene();
    };
  }, [startTrail]);

  return (
    <main className="welcome-landing">
      <nav className="welcome-quick-nav" aria-label="快捷入口">
        <button type="button" className="welcome-entry" onClick={enter}>
          预览平台
          <svg
            viewBox="0 0 28 10"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth={1}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={ARROW_PATH} />
          </svg>
        </button>
        <button type="button" className="welcome-quick-login" onClick={enterLoginNow}>
          登录 / 注册
        </button>
      </nav>

      <section
        id="hero"
        className="welcome-stage welcome-hero"
        data-mode={animatedInk ? "animated" : "static"}
        aria-label="智汇华师"
        hidden={scene !== "hero"}
        inert={scene !== "hero"}
        aria-hidden={scene !== "hero"}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- canvas ink
            layer needs the raw bitmap; next/image cannot expose one. */}
        <img
          ref={(element) => {
            heroImage.current = element;
            // The bitmap may finish before hydration; onLoad would never run.
            if (element?.complete && element.naturalWidth > 0) setInkReady(true);
          }}
          className="welcome-hero__painting"
          src={assetPath("/welcome/hero/campus-ink.png")}
          alt=""
          aria-hidden="true"
          draggable={false}
          onLoad={() => setInkReady(true)}
          onError={() => setInkReady(false)}
        />
        <canvas ref={heroCanvas} className="welcome-hero__ink" aria-hidden="true" />

        <div className="welcome-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size
              brand mark; next/image adds no value for a 196x53 SVG. */}
          <img src={assetPath("/brand/scnu-logo.svg")} alt="华南师范大学" width={196} height={53} />
        </div>

        <h1 className="welcome-title">智汇华师</h1>

        <button
          type="button"
          className="scene-next"
          aria-label="进入图文介绍"
          disabled={busy}
          onClick={() => void fade("intro")}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path className="arrow-halo" d={CHEVRON_PATH} vectorEffect="non-scaling-stroke" />
            <path d={CHEVRON_PATH} vectorEffect="non-scaling-stroke" />
          </svg>
        </button>

        <p className="welcome-cursor-hint" aria-hidden="true">
          移动光标，水墨随之流动
        </p>
      </section>

      <IntroScene
        sectionRef={introRef}
        active={scene === "intro"}
        reduced={reduced}
        busy={busy}
        onNext={() => void fade("seal")}
      />

      <SealScene active={scene === "seal"} onEnter={enter} />

      {scene === "seal" ? (
        <button type="button" className="seal-fallback" onClick={enterLoginNow}>
          直接进入登录
        </button>
      ) : null}

      <div id="scroll-space" aria-hidden="true" hidden={scene !== "seal"} />
      <div id="scene-shade" ref={shadeRef} aria-hidden="true" />
      <p id="scene-status" className="scene-status" role="status">
        {SCENE_NAMES[scene]}
      </p>
    </main>
  );
}
