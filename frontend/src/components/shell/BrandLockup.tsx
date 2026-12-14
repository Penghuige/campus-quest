import Link from "next/link";

/**
 * Shared brand lockup: graduation-cap crest + "智汇华师" wordmark +
 * small "SCNU" sub-line (owner 2026-11-28). Renders the same markup the
 * student shell used to inline, now shared across student / teacher /
 * innovation shells so the crest and SCNU tag stay identical in both
 * workspaces. Pass `href` to make the lockup a link (e.g. innovation
 * home); otherwise it is a plain span.
 *
 * Visibility is CSS-driven: `.brand-crest` and `.brand-sub` are hidden
 * by default and shown inside `.app-body--wash:has(.home-poster)` /
 * `[data-poster-wait="true"]`, so transient frames keep a plain
 * wordmark while the authenticated workspace shows the full lockup.
 */
export function BrandLockup({ href }: { href?: string }) {
  const inner = (
    <>
      <span className="brand-crest" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
          <path d="M12 3L3 7.5L12 12L21 7.5L12 3Z" />
          <path d="M6 10.5V16.5C6 18.5 8.7 20 12 20C15.3 20 18 18.5 18 16.5V10.5" />
          <circle cx="12" cy="14" r="1.3" fill="currentColor" />
        </svg>
      </span>
      <span className="brand-text">
        <span className="brand-name">智汇华师</span>
        <span className="brand-sub">SCNU</span>
      </span>
    </>
  );

  if (href) {
    return (
      <Link className="app-brand" href={href}>
        {inner}
      </Link>
    );
  }
  return <span className="app-brand">{inner}</span>;
}
