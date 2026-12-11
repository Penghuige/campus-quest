"use client";

import { useEffect } from "react";

/**
 * Campus-ink hero reveal (ported from the owner's landing reference).
 *
 * A low-resolution deposit mask records the pointer trail; a soft brush
 * stamp is added along every move, the mask fades each frame, and the
 * campus painting is clipped through that mask. Motion stops on its own
 * once the trail has evaporated, so the loop never runs idle.
 */
export function useInkReveal(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  imageRef: React.RefObject<HTMLImageElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const canvasNode = canvasRef.current;
    const imageNode = imageRef.current;
    if (!canvasNode || !imageNode || !enabled) return;
    const context = canvasNode.getContext("2d", { alpha: true });
    if (!context) return;

    const canvas: HTMLCanvasElement = canvasNode;
    const image: HTMLImageElement = imageNode;
    const ctx: CanvasRenderingContext2D = context;

    const mask = document.createElement("canvas");
    const maskContext = mask.getContext("2d");
    if (!maskContext) return;
    const maskCtx: CanvasRenderingContext2D = maskContext;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let frame = 0;
    let lastX: number | null = null;
    let lastY: number | null = null;
    let velocityX = 0;
    let velocityY = 0;
    let active = false;
    let idleFrames = 0;

    const fade = 0.045;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      mask.width = Math.round(width * 0.5);
      mask.height = Math.round(height * 0.5);
      maskCtx.clearRect(0, 0, mask.width, mask.height);
      lastX = lastY = null;
      paint();
    }

    function stamp(x: number, y: number, radius: number) {
      const scale = mask.width / Math.max(1, width);
      const mx = x * scale;
      const my = y * scale;
      const mr = Math.max(1, radius * scale);
      const gradient = maskCtx.createRadialGradient(mx, my, 0, mx, my, mr);
      gradient.addColorStop(0, "rgba(255,255,255,0.62)");
      gradient.addColorStop(0.55, "rgba(255,255,255,0.4)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      maskCtx.fillStyle = gradient;
      maskCtx.beginPath();
      maskCtx.arc(mx, my, mr, 0, Math.PI * 2);
      maskCtx.fill();
    }

    function paint() {
      if (!image.naturalWidth) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      // object-fit: cover / object-position: center bottom
      const ratio = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const drawWidth = image.naturalWidth * ratio;
      const drawHeight = image.naturalHeight * ratio;
      const dx = (width - drawWidth) / 2;
      const dy = height - drawHeight;
      ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(mask, 0, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
    }

    function tick(now: number) {
      frame = 0;
      maskCtx.globalCompositeOperation = "destination-out";
      maskCtx.fillStyle = `rgba(0,0,0,${fade})`;
      maskCtx.fillRect(0, 0, mask.width, mask.height);
      maskCtx.globalCompositeOperation = "source-over";

      if (active && lastX !== null && lastY !== null) {
        const base = Math.min(width, height) * 0.075;
        const radius =
          base + Math.min(Math.hypot(velocityX, velocityY), 60) * 1.4 + Math.sin(now * 0.0023) * base * 0.15;
        stamp(lastX, lastY, radius);
      }
      paint();
      // Keep fading for a moment after the pointer leaves, then idle.
      if (active) idleFrames = 0;
      else idleFrames += 1;
      if (active || idleFrames < 40) frame = requestAnimationFrame(tick);
    }

    function wake() {
      if (!frame) frame = requestAnimationFrame(tick);
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (lastX !== null && lastY !== null) {
        velocityX += (x - lastX - velocityX) * 0.25;
        velocityY += (y - lastY - velocityY) * 0.25;
        const distance = Math.hypot(x - lastX, y - lastY);
        const step = Math.max(2, Math.min(width, height) * 0.02);
        const count = Math.min(24, Math.max(1, Math.ceil(distance / step)));
        for (let i = 1; i <= count; i += 1) {
          stamp(lastX + ((x - lastX) * i) / count, lastY + ((y - lastY) * i) / count, Math.min(width, height) * 0.075);
        }
      } else {
        stamp(x, y, Math.min(width, height) * 0.075);
      }
      lastX = x;
      lastY = y;
      active = true;
      wake();
    }

    function onPointerLeave() {
      active = false;
      lastX = lastY = null;
      velocityX = velocityY = 0;
      wake();
    }

    const host = canvas.parentElement ?? canvas;
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerleave", onPointerLeave);
    image.addEventListener("load", resize);
    resize();

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerleave", onPointerLeave);
      image.removeEventListener("load", resize);
    };
  }, [canvasRef, imageRef, enabled]);
}
