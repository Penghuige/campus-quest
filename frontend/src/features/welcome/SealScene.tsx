"use client";

import { useEffect, useRef, type CSSProperties } from "react";

import { assetPath } from "@/lib/assetPath";

const TITLE = Array.from("校内资源，在这里汇聚");

const CARDS = [
  { id: "tasks", label: "校园项目", lines: ["参与有反馈，", "投入有回响"] },
  { id: "projects", label: "项目库", lines: ["在实践里，", "找到自己的方向"] },
  { id: "recruitments", label: "正在招募", lines: ["各有所长，", "一起成事"] },
  { id: "talents", label: "人才库", lines: ["让能力，", "遇见机会"] },
  { id: "achievements", label: "校内成果", lines: ["让成果，", "被更多人看见"] },
];

type SealSceneProps = {
  active: boolean;
  onEnter: () => void;
};

/**
 * Reference DOM for the 聚树成印 scene. Every id here is read by the vendored
 * `render.mjs` (stage canvas, orbit text, scroll hint, stamp, status outputs),
 * so the markup mirrors the reference one-for-one; the script owns all of the
 * motion and the `paper` / `stamping` phases.
 */
export function SealScene({ active, onEnter }: SealSceneProps) {
  const stampRef = useRef<HTMLButtonElement>(null);
  const enterRef = useRef(onEnter);

  useEffect(() => {
    enterRef.current = onEnter;
  }, [onEnter]);

  // The scene program owns the stamp's click wiring; a native listener keeps
  // the login hand-off independent of the event's propagation path.
  useEffect(() => {
    const node = stampRef.current;
    if (!node) return;
    const handler = () => enterRef.current();
    node.addEventListener("click", handler);
    return () => node.removeEventListener("click", handler);
  }, []);

  return (
    <div
      id="seal-experience"
      aria-label="聚树成印"
      aria-hidden={!active}
      inert={!active}
    >
      <div id="stage" aria-hidden="true">
        <canvas id="scene" />
      </div>

      <div id="seal-ui" inert aria-hidden="true">
        <section id="seal-orbit" data-mode="hidden" hidden aria-hidden="true">
          <h2 className="orbit-title" aria-hidden="true">
            {TITLE.map((character, index) => (
              <span
                key={`${character}-${index}`}
                className="orbit-char"
                style={{ "--char-index": index } as CSSProperties}
              >
                {character}
              </span>
            ))}
          </h2>
          <div className="orbit-track" aria-hidden="true">
            {CARDS.map((card) => (
              <article key={card.id} className="orbit-card" data-card-id={card.id}>
                <p className="orbit-label">{card.label}</p>
                <p className="orbit-sentence">
                  {card.lines.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </p>
              </article>
            ))}
          </div>
          <section className="orbit-reading" aria-label="华师令板块介绍" tabIndex={-1}>
            <h2>校内资源，在这里汇聚</h2>
            <ol>
              {CARDS.map((card) => (
                <li key={card.id}>
                  <span className="reading-label">{card.label}</span>
                  <span className="reading-sentence">{card.lines.join("")}</span>
                </li>
              ))}
            </ol>
          </section>
        </section>

        <div id="hint" className="scroll-prompt" aria-hidden="true">
          <span className="scroll-prompt-label">向下滚动</span>
          <span className="scroll-prompt-track">
            <i className="scroll-prompt-bar" />
          </span>
        </div>

        <button
          ref={stampRef}
          id="stamp"
          type="button"
          className="stamp"
          aria-label="进入平台预览"
          disabled
          hidden
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- the stamp is
              moved by the scene script; next/image would add a wrapper. */}
          <img id="stamp-image" src={assetPath("/welcome/scene/assets/imprint.png")} alt="" draggable={false} />
        </button>
        <p id="feedback" role="status" hidden />

        {/* The reference's replay/inspect panel stays in the DOM (the scene
            script queries every control) and is hidden by CSS unless the page
            is opened with ?inspect=1. */}
        <details id="tools">
          <summary>回放与检查</summary>
          <div className="actions">
            <button id="play" type="button">
              播放一次
            </button>
            <button id="reset" type="button">
              回到起点
            </button>
            <button id="pause" type="button" disabled>
              暂停
            </button>
          </div>
          <label className="seek-label">
            检查滚动段 <output id="journey-time">0.00 屏</output>
            <input id="journey" aria-label="检查滚动段" type="range" min="0" max="7.6" step="0.01" defaultValue="0" />
          </label>
          <label className="seek-label">
            检查自动段 <output id="time">0.00 s</output>
            <input id="seek" type="range" min="0" max="1.8" step="0.01" value="0" disabled />
          </label>
          <label>
            <input id="static-mode" type="checkbox" /> 静态模式
          </label>
          <button id="handoff" type="button" disabled>
            比较 Canvas / DOM
          </button>
          <p id="state" role="status">
            正在加载…
          </p>
          <p id="water-state" role="status" />
          <small>滚动聚树成印，触水后自动抬印。点击整枚拓印，进入平台预览。</small>
        </details>
      </div>
    </div>
  );
}
