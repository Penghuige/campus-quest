/**
 * Post-build CSS asset prefixer.
 *
 * Next rewrites `Link`/router URLs for `basePath` but leaves public-asset
 * URLs inside CSS alone, so a deployment mounted at `/campus` requests its
 * background images and `@font-face` files at the origin root and 404s.
 *
 * This runs after `next build` (the Dockerfile calls it) and prefixes
 * root-absolute `url(/…)` references with `CQ_BASE_PATH`. A root-mounted
 * build is a no-op; already-prefixed URLs are left as-is.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function prefixCssAssetUrls(css, base) {
  if (!base) return css;
  const prefix = base.replace(/\/$/, "");
  const segment = prefix.replace(/^\//, "");
  return css.replace(
    /url\(\s*(['"]?)\/(?!\/)([^'")]*)\1\s*\)/g,
    (match, quote, path) => {
      if (path === segment || path.startsWith(`${segment}/`)) return match;
      return `url(${quote}${prefix}/${path}${quote})`;
    },
  );
}

async function main() {
  const base = process.env.CQ_BASE_PATH || "";
  if (!base) {
    console.log("prefix-css-assets: CQ_BASE_PATH unset, nothing to do");
    return;
  }
  const dir = join(process.cwd(), ".next", "static", "chunks");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".css"));
  for (const name of files) {
    const path = join(dir, name);
    const css = await readFile(path, "utf8");
    const next = prefixCssAssetUrls(css, base);
    if (next !== css) await writeFile(path, next);
  }
  console.log(`prefix-css-assets: checked ${files.length} css file(s) for ${base}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}