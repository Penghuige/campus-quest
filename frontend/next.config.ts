import type { NextConfig } from "next";

/**
 * Local-dev knobs. Two deliberate defaults:
 *
 * - `agentRules: false` — Next 16 would otherwise (re)generate
 *   `AGENTS.md` + `CLAUDE.md` inside `frontend/` on every `next dev`
 *   run; the repository's root agent docs cover this project, so the
 *   per-directory churn stays out of feature diffs.
 * - optional API proxy — the frontend calls same-origin `/api/v1/*`
 *   (`lib/api.ts`); production fronts the backend on the same origin.
 *   For local development against a separately-running backend, set
 *   CQ_DEV_API_PROXY to the backend origin (e.g. `http://localhost:8000`)
 *   and every `/api/v1` request is rewritten there. Unset — the default,
 *   including production builds — changes nothing.
 */
const proxyTarget = process.env.CQ_DEV_API_PROXY;
// Optional path-prefix mount (e.g. behind a reverse proxy serving the
// app at https://host/campus). Build-time only. The client API base
// stays the absolute `/api/v1` — route it at the proxy, NOT under the
// base path, so the backend's cookie paths keep matching.
const basePath = process.env.CQ_BASE_PATH || undefined;

/**
 * Anonymous root → the welcome landing, as a rewrite (URL unchanged,
 * 200) instead of the (student) layout's 307 hop. The deployment
 * platform's web probe fetches `/` and requires 200; a first-time
 * visitor already ends up on the same landing, so serving it at the
 * root removes one redirect without changing the page they see.
 *
 * The cookie conditions mirror `shellRedirectsToWelcome`: a request with
 * neither the readable CSRF cookie nor the staff shell hint is
 * anonymous; any evidence keeps the ordinary routing (dashboard or the
 * staff pre-resolve shell).
 */
const anonymousRootToWelcome = {
  source: "/",
  missing: [
    { type: "cookie" as const, key: "csrf_token" },
    { type: "cookie" as const, key: "cq_shell" },
  ],
  destination: "/welcome",
};

type RewriteRule = {
  source: string;
  destination: string;
  missing?: Array<{ type: "cookie"; key: string }>;
};

const nextConfig: NextConfig = {
  agentRules: false,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  basePath,
  async rewrites(): Promise<{
    beforeFiles: RewriteRule[];
    afterFiles: RewriteRule[];
    fallback: RewriteRule[];
  }> {
    const afterFiles: RewriteRule[] = [];
    if (proxyTarget !== undefined && proxyTarget !== "") {
      afterFiles.push({
        source: "/api/v1/:path*",
        destination: `${proxyTarget}/api/v1/:path*`,
      });
    }
    // beforeFiles: the root page exists, so an afterFiles rewrite would
    // never run — this rule must win before the filesystem match.
    return {
      beforeFiles: [anonymousRootToWelcome],
      afterFiles,
      fallback: [],
    };
  },
};

export default nextConfig;
