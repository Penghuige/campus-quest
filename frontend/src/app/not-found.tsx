import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "页面不存在 · 智汇华师",
};

/**
 * The custom 404 (audit item B; owner feedback 2026-10-15): the product
 * speaks Chinese everywhere except the router's default English
 * not-found page. It wears the unified poster paper identity, keeps the
 * honest copy, and offers both a way home and a direct login path.
 */
export default function NotFound() {
  return (
    <main className="auth-shell not-found-shell">
      <div className="auth-card not-found-card">
        <span className="not-found-mark" aria-hidden="true">
          404 · 页面走丢了
        </span>
        <div className="auth-head">
          <h1 className="auth-title">页面不存在</h1>
          <p className="auth-subtitle">你访问的页面不存在或已被移动。</p>
        </div>
        <div className="not-found-actions">
          <Link className="btn btn-primary btn-block" href="/">
            返回首页
          </Link>
          <Link className="btn btn-secondary btn-block" href="/login">
            前往登录
          </Link>
        </div>
      </div>
    </main>
  );
}
