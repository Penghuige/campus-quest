import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const RELATIVE_IMPORT = /^@import\s+["'](\.\/[^"']+)["'];$/gm;

function expandCss(path: string): string {
  const source = readFileSync(path, "utf8");
  return source.replace(RELATIVE_IMPORT, (_match, specifier: string) =>
    expandCss(join(dirname(path), specifier)),
  );
}

/** Read globals.css with relative partial imports expanded in cascade order. */
export function readStylesheetCss(root = process.cwd()): string {
  return expandCss(join(root, "src/app/globals.css"));
}
