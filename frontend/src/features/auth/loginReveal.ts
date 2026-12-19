/**
 * 登录成功后的撕纸转场（业主 2026-11-22）：验证通过的那一刻，整屏盖上
 * 与登录页同款的纸面底（统一海报主题的奶油纸色/点阵）；新的页面就绪后，
 * 左右两半沿原海报采样出的**撕裂轮廓**向两侧撕开（撕口轮廓见
 * loginTearContour.ts），露出下面的目标页面。
 *
 * 用命令式 DOM 而不是组件，是因为登录落地的入口分散在
 * UnifiedLoginPanel（验证码/密码/动态口令/最近登录卡）、FastLoginHint
 * 与 InlineRegister 三处——一个 append/remove 的覆盖层能在所有路径上
 * 复用，不必把转场状态一层层透传。
 *
 * 约定：覆盖层纯装饰（aria-hidden），不抢焦点；reduced-motion 下不做
 * 位移，退化为淡出（设计系统 §11 的「更少、更轻」原则）。
 */
import { landAfterStaffLogin, type StaffLoginLandingDeps } from "./staffLoginFlow";
import { tearPolygons } from "./loginTearContour";

/** 覆盖层最短停留时间：避免登录接口很快时只闪一下。 */
const MIN_COVER_MS = 320;
/** 与 CSS `--motion-tear` 对齐（动画结束后卸载覆盖层）。 */
const TEAR_MS = 640;
/** reduced-motion 的淡出时长，与 `--motion-out` 对齐。 */
const REDUCED_FADE_MS = 180;
/** 软导航最长等待：超时后改硬跳转，避免用户卡在被盖住的旧登录页。 */
const NAV_TIMEOUT_MS = 8000;
const NAV_POLL_MS = 50;

interface RevealCompleteOptions {
  /** 导航前的 pathname；撕纸前等它变化（= 目标页真正渲染）。 */
  startPath?: string;
  /** 软导航超时未落地时的硬跳转目标。 */
  targetPath?: string;
}

interface LoginReveal {
  /** 新页面已就绪：等最短停留结束后撕开并卸载。 */
  complete: (opts?: RevealCompleteOptions) => Promise<void>;
  /** 落地失败：立即撤销覆盖层，把错误交回表单。 */
  abort: () => void;
}

/** 当前覆盖层的清理函数：让位时同时解绑 resize 监听，而不是只摘 DOM。 */
let activeCleanup: (() => void) | null = null;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/**
 * 等到当前 pathname 偏离 `fromPath`——本项目的 Next.js 里，
 * `router.replace` 要等新路由段渲染后才提交 URL，所以 pathname 变化
 * 就是"目标页已就绪"的可靠信号。慢网/丢包时软导航可能比固定的撕纸
 * 计时器更慢，提前揭盖就会露出底下旧的登录页（"撕完又出现登录页"）。
 * 纯函数：pathname 来源注入，便于无 DOM 单测。
 */
export async function waitForPathChange(
  fromPath: string,
  opts: {
    getPathname: () => string;
    timeoutMs?: number;
    intervalMs?: number;
  },
): Promise<boolean> {
  const timeoutMs = opts.timeoutMs ?? NAV_TIMEOUT_MS;
  const intervalMs = opts.intervalMs ?? NAV_POLL_MS;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (opts.getPathname() !== fromPath) {
      return true;
    }
    await wait(intervalMs);
  }
  return opts.getPathname() !== fromPath;
}

/** 盖上撕纸覆盖层（无动画）。必须在浏览器事件回调里调用。 */
export function beginLoginReveal(): LoginReveal {
  if (typeof document === "undefined") {
    return { complete: async () => {}, abort: () => {} };
  }
  // 重复登录/连续点击：旧的覆盖层直接让位，绝不叠两层。
  activeCleanup?.();
  const startedAt = performance.now();
  const root = document.createElement("div");
  root.className = "login-reveal";
  root.setAttribute("aria-hidden", "true");
  const halves: Record<"left" | "right", HTMLElement> = {
    left: document.createElement("div"),
    right: document.createElement("div"),
  };
  for (const side of ["left", "right"] as const) {
    halves[side].className = `login-reveal__half login-reveal__half--${side}`;
    root.append(halves[side]);
  }
  document.body.append(root);

  /* 撕口 = 原图自己的锯齿边缘（业主 2026-11-23）。海报用 cover 铺满，
   * 撕口在屏幕上的位置随视口比例变化，所以按当前视口现算两条互补
   * clip-path；旋转/缩放时重算，保证撕开线始终贴着原图的轮廓。 */
  const applySeam = () => {
    const { left, right } = tearPolygons({
      width: root.clientWidth || window.innerWidth,
      height: root.clientHeight || window.innerHeight,
    });
    halves.left.style.clipPath = left;
    halves.right.style.clipPath = right;
  };
  applySeam();
  window.addEventListener("resize", applySeam);

  let removed = false;
  const remove = () => {
    if (removed) {
      return;
    }
    removed = true;
    window.removeEventListener("resize", applySeam);
    root.remove();
    if (activeCleanup === remove) {
      activeCleanup = null;
    }
  };
  activeCleanup = remove;

  return {
    abort: remove,
    complete: async (opts) => {
      const remaining = MIN_COVER_MS - (performance.now() - startedAt);
      if (remaining > 0) {
        await wait(remaining);
      }
      // 等目标页真正渲染（pathname 提交）再撕。慢网/丢包时软导航可能比固定
      // 计时器慢，提前揭盖会露出底下旧的登录页；超时则硬跳转，不让用户卡在
      // 被盖住的旧页。
      if (opts?.startPath !== undefined) {
        const rendered = await waitForPathChange(opts.startPath, {
          getPathname: () => window.location.pathname,
        });
        if (!rendered) {
          if (opts.targetPath !== undefined) {
            window.location.assign(opts.targetPath);
          }
          return;
        }
      }
      if (prefersReducedMotion()) {
        root.classList.add("login-reveal--reduced");
        await wait(REDUCED_FADE_MS);
        remove();
        return;
      }
      // 两帧确保新页面已经上屏再撕开，避免露出旧的登录页。
      await nextFrame();
      await nextFrame();
      root.classList.add("login-reveal--tear");
      await wait(TEAR_MS);
      remove();
    },
  };
}

/** 登录成功后的落地：盖纸 → 路由 → 撕开。 */
export async function landWithReveal(deps: StaffLoginLandingDeps): Promise<void> {
  const reveal = beginLoginReveal();
  const startPath = typeof window !== "undefined" ? window.location.pathname : "/";
  let targetPath: string | undefined;
  try {
    targetPath = await landAfterStaffLogin(deps);
  } catch (error) {
    reveal.abort();
    throw error;
  }
  await reveal.complete({ startPath, targetPath });
}
