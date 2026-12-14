"use client";
/**
 * Client half of the dev-only tear preview. The placeholder page behind
 * the cover stands in for the real destination, so the frozen frame reads
 * like the production transition: paper and blue separate exactly along
 * the artwork's jagged torn edge.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { beginLoginReveal } from "@/features/auth/loginReveal";

type Phase = "idle" | "covered" | "frozen";

export function TearPreview() {
  const reveal = useRef<ReturnType<typeof beginLoginReveal> | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");

  const reset = useCallback(() => {
    reveal.current?.abort();
    reveal.current = null;
    setPhase("idle");
  }, []);

  const cover = useCallback(() => {
    reveal.current?.abort();
    reveal.current = beginLoginReveal();
    setPhase("covered");
  }, []);

  const freeze = useCallback(() => {
    const current = reveal.current;
    if (current === null) {
      return;
    }
    reveal.current = null;
    const root = document.querySelector<HTMLElement>(".login-reveal");
    if (root === null) {
      return;
    }
    // Hold the real animation at a deterministic half-open frame instead
    // of racing a screenshot against `complete()`.
    root.classList.add("login-reveal--tear");
    for (const half of root.querySelectorAll<HTMLElement>(".login-reveal__half")) {
      half.style.animationPlayState = "paused";
      half.style.animationDelay = "-260ms";
    }
    setPhase("frozen");
  }, []);

  useEffect(() => () => reveal.current?.abort(), []);

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        background: "var(--background)",
        color: "var(--foreground)",
        fontSize: "0.95rem",
      }}
    >
      <div style={{ display: "grid", gap: "0.5rem", textAlign: "center" }}>
        <h1 style={{ margin: 0, fontSize: "1.4rem" }}>登录后的目标页面</h1>
        <p style={{ margin: 0, color: "var(--subtle-foreground)" }}>
          撕纸转场结束后露出的就是这一页（示意占位）。
        </p>
      </div>
      <div
        style={{
          position: "fixed",
          insetBlockEnd: "1.5rem",
          insetInline: 0,
          zIndex: 61,
          display: "flex",
          gap: "0.75rem",
          justifyContent: "center",
        }}
      >
        <button type="button" onClick={cover}>
          盖上海报
        </button>
        <button type="button" onClick={freeze} disabled={phase !== "covered"}>
          定格半开
        </button>
        <button type="button" onClick={reset}>
          复位
        </button>
      </div>
    </div>
  );
}
