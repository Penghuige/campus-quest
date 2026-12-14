"use client";

import { useEffect, useState } from "react";

import { assetPath } from "@/lib/assetPath";

const CAROUSEL = [
  { id: "F110", src: assetPath("/welcome/carousel/F110.jpg"), position: "50% 65%" },
  { id: "F123", src: assetPath("/welcome/carousel/F123.jpg"), position: "50% 75%" },
  { id: "F083", src: assetPath("/welcome/carousel/F083.jpg"), position: "50% 48%" },
  { id: "C015", src: assetPath("/welcome/carousel/C015.jpg"), position: "50% 58%" },
];

const CHEVRON_PATH = "M12 5v14m-6-6 6 6 6-6";
const HOLD = 2000;
const FADE = 1400;

type IntroSceneProps = {
  sectionRef: React.RefObject<HTMLElement | null>;
  active: boolean;
  reduced: boolean;
  busy: boolean;
  onNext: () => void;
};

/**
 * Reference DOM for the photo/copy scene. The drifting photo-card trail is
 * the vendored WebGL program mounted by landing-runtime (`#paperLayer` +
 * `.photo-window` + `.copy-zone` are its anchors), so this component only
 * owns the carousel and the copy.
 */
export function IntroScene({ sectionRef, active, reduced, busy, onNext }: IntroSceneProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!active || reduced) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % CAROUSEL.length);
    }, HOLD + FADE);
    return () => window.clearInterval(timer);
  }, [active, reduced]);

  return (
    <section
      ref={sectionRef}
      id="paperLayer"
      className="intro-section"
      aria-label="华师令介绍"
      hidden={!active}
      inert={!active}
      aria-hidden={!active}
    >
      <div className="intro-grid">
        <div className="visual-column">
          <div
            className="photo-window"
            role="img"
            aria-label="校园照片自动轮播：林荫道、砚湖、教学楼连廊与图书馆"
          >
            {CAROUSEL.map((photo, photoIndex) => (
              // eslint-disable-next-line @next/next/no-img-element -- crossfading raw bitmaps; next/image adds a wrapper that breaks the absolute stacking.
              <img
                key={photo.id}
                data-id={photo.id}
                src={photo.src}
                alt=""
                aria-hidden="true"
                draggable={false}
                data-active={photoIndex === index}
                style={{ objectPosition: photo.position }}
              />
            ))}
          </div>
        </div>

        <section className="copy-zone" id="trailZone" aria-labelledby="introTitle">
          <div className="intro-copy">
            <h2 className="intro-title" id="introTitle" aria-label="在华师，有所为。">
              <span className="title-line">在华师，</span>
              <span className="title-line">有所为。</span>
            </h2>
            <ul className="intro-uses">
              <li>参与校园项目</li>
              <li>寻找项目伙伴</li>
              <li>展示技能与作品</li>
            </ul>
          </div>
        </section>
      </div>

      <button
        type="button"
        className="scene-next"
        aria-label="进入聚树成印"
        disabled={busy}
        onClick={onNext}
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
    </section>
  );
}
