"use client";

/**
 * Public start-page handoff: paint a full-viewport cover, then navigate the
 * whole document.
 *
 * A full navigation is deliberate. The vendored welcome scenes tear down on
 * `pagehide` while their DOM is still attached (an SPA unmount would strand
 * the WebGL hosts), and /login paints `login-background.png` as its shell
 * background — covering the exit with that same poster keeps one image on
 * screen instead of a white cut between documents.
 *
 * The guard survives until the document unloads so a second click during the
 * fade cannot queue a second navigation. A bfcache restore resets it and
 * removes the leftover cover.
 */
let handoffStarted = false;

export async function coverAndNavigate(href: string, coverClass: string) {
  if (handoffStarted) return;
  handoffStarted = true;
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const cover = document.createElement("div");
    cover.className = `page-handoff-cover ${coverClass}`;
    cover.setAttribute("aria-hidden", "true");
    document.body.append(cover);
    try {
      await cover.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 240,
        easing: "ease-in-out",
        fill: "forwards",
      }).finished;
    } catch {
      // A cancelled animation must not strand the visitor on this page.
    }
  }
  // Full navigation is deliberate (see the module comment): an SPA unmount
  // would tear the welcome scene DOM down before the WebGL host can release it.
  window.location.assign(href);
}

/** Landing/overview → the login poster, which /login keeps painting. */
export function enterLogin() {
  return coverAndNavigate("/login", "welcome-login-cover");
}

/** Landing → the poster overview, on the same cream paper it opens with. */
export function enterOverview() {
  return coverAndNavigate("/overview", "overview-handoff-cover");
}

if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    handoffStarted = false;
    document.querySelector(".page-handoff-cover")?.remove();
  });
}
