/**
 * Absolute path of a file under `public/` on the deployed origin.
 *
 * `next start` serves `public/` beneath `basePath`, but Next does not
 * rewrite raw `<img src>` / script URLs. A prefixed deployment
 * (`NEXT_PUBLIC_BASE_PATH=/campus`) therefore needs every public-asset
 * reference prefixed explicitly — otherwise the browser asks the origin
 * root and gets a 404.
 *
 * `NEXT_PUBLIC_*` is inlined at build time; unset (local dev, e2e at the
 * root mount) leaves the path untouched.
 */
export function assetPath(path: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  return `${base}${path}`;
}