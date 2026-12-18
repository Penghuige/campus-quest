#!/usr/bin/env node
// CSS integrity guard: used-but-undefined classes, raw colors outside
// token declarations, !important. Runs in CI; the only dependencies are
// the already-installed postcss + @tailwindcss/postcss, used to harvest
// the utilities the app's own compiled pipeline generates (Plan 14 T2).
import { readdirSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

const cssPath = "src/app/globals.css";
// globals.css imports cascade-ordered partials from src/app/styles/; the
// integrity scan discovers every stylesheet under src/app so partial
// rules count as defined and raw-color/!important checks cover them too.
function collectCssFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return collectCssFiles(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}
const extraCssPaths = collectCssFiles("src/app")
  .filter((path) => path !== cssPath)
  .sort();
const cssPaths = [cssPath, ...extraCssPaths];
const cssByPath = new Map(cssPaths.map((path) => [path, readFileSync(path, "utf8")]));
const globals = cssByPath.get(cssPath);
const errors = [];

// Bracket-form arbitrary values sanctioned by an owner ruling; empty at
// C3 adoption (the codebase has zero bracket classNames — the rule is
// preventive). Extend only with a comment citing the ruling.
const ALLOWED_ARBITRARY = new Set([
]);
const warnings = [];

// --- defined classes: every .class token appearing in any selector ---
// Parsing via the postcss AST (not a raw-text regex) keeps declaration
// values — SVG data-URI xmlns URLs like `www.w3.org`, decimal lengths —
// out of the class harvest: `.w3` was never a stylesheet class.
// `definedInStylesheets` alone feeds the dead-CSS warning (its purpose is
// flagging stale hand-written rules); the union feeds the used-check.
function addSelectorClasses(selector, target) {
  // BEM element suffixes use `_` (`ie-split__filters`); keep it inside the
  // token so the block name is not reported as dead while its elements are
  // still referenced.
  for (const m of selector.matchAll(/\.([a-z][a-z0-9_-]*)/g)) {
    target.add(m[1]);
  }
}

const definedInStylesheets = new Set();
for (const [path, stylesheet] of cssByPath) {
  let root;
  try {
    root = postcss.parse(stylesheet, { from: path });
  } catch (error) {
    errors.push(`CSS parse failed at ${path}: ${error.message}`);
    continue;
  }
  root.walkRules((rule) => addSelectorClasses(rule.selector, definedInStylesheets));
}
const defined = new Set(definedInStylesheets);

// --- defined classes, compiled pipeline: Tailwind v4 generates utilities
// by scanning the source for candidates, so a used utility never appears
// in globals.css or its partials. Compile through the SAME postcss pipeline the app uses
// and harvest the emitted selectors (unescaping variant syntax, so the
// compiled `.md\:grid` defines the class token `md:grid`). A compilation
// failure propagates and fails the guard — never silently skipped.
const compiled = await postcss([tailwindcss()]).process(globals, {
  from: cssPath,
});
// Harvest compiled selectors from the AST as well (the compiled output
// still carries URL values; a raw-text regex would harvest `.tld`).
const compiledRoot = postcss.parse(compiled.css, { from: cssPath });
compiledRoot.walkRules((rule) => {
  for (const m of rule.selector.matchAll(
    /\.((?:\\.|[-_a-zA-Z])(?:\\.|[-_a-zA-Z0-9])*)/g,
  )) {
    defined.add(m[1].replace(/\\(.)/g, "$1"));
  }
});

// --- used classes: static string literals inside className={...} ---
// File list: pathspec form ('' pattern matches every line, so -l lists
// all .tsx under src); the plan's `git grep -l -- '*.tsx' -- src` treated
// the glob as the match pattern and listed nothing.
// Env immunity (2026-10-19, the push-hook class): the pre-push hook
// exports GIT_DIR/GIT_WORK_TREE for its own re-anchoring — inherited by
// this checker's git child, a pathspec-relative grep then matches
// NOTHING and exits 1 (the css-guard test run inside the hook's
// coverage child was the first visible casualty). A tree-walking
// checker must discover git from ITS cwd: strip the ambient plumbing.
const gitEnv = { ...process.env };
delete gitEnv.GIT_DIR;
delete gitEnv.GIT_WORK_TREE;
delete gitEnv.GIT_INDEX_FILE;
const files = execSync(
  "git grep -l '' -- 'src/*.tsx' | grep -v __tests__",
  { encoding: "utf8", env: gitEnv },
).trim().split("\n").filter(Boolean);
// Dead-CSS scanning is broader than className literals: classList.add,
// helpers in .ts modules (pageHandoff, loginReveal) and dynamic template
// arguments are real references too. Tests are excluded — asserting a
// class name in a unit test must not keep its stylesheet rule alive.
const sourceFiles = execSync(
  "git grep -l '' -- 'src/*.ts' 'src/*.tsx' | grep -v __tests__",
  { encoding: "utf8", env: gitEnv },
).trim().split("\n").filter(Boolean);
const used = new Map(); // class -> [file]
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const m of text.matchAll(/className\s*=\s*(\{[^}]*\}|"[^"]*"|'[^']*')/gs)) {
    const expr = m[1];
    // template literal: still scan the static segments
    for (const s of expr.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/gs)) {
      const lit = s[1] ?? s[2] ?? s[3];
      for (const tok of lit.split(/\s+/)) {
        // Variant syntax joins segments with colons (responsive/state
        // prefixes); each segment stays lowercase-token shaped. BEM
        // element suffixes (`ie-split__filters`) include underscores.
        // C3 guard re-pointing (plan-12 Phase C): the bracket form is
        // an ARBITRARY VALUE — Tailwind-era rule: none of those are
        // allowed outside the @theme bridge (which only references
        // :root vars and compiles to plain utilities). They used to
        // be skipped silently; now they fail the gate. Extend
        // ALLOWED_ARBITRARY only with a comment citing the producing
        // code and the owner ruling that sanctioned it.
        if (!/^[a-z][a-z0-9_-]*(?::[a-z][a-z0-9_-]*)*$/.test(tok)) {
          if (/[\[\]]/.test(tok) && !/\$\{/.test(tok)) {
            if (!ALLOWED_ARBITRARY.has(tok)) {
              errors.push(
                `${f}: arbitrary value "${tok}" outside the theme bridge — use a token utility or a plain CSS class`,
              );
            }
          }
          continue;
        }
        if (/\$\{/.test(tok)) continue;
        if (!used.has(tok)) used.set(tok, []);
        used.get(tok).push(f);
      }
    }
  }
}

// Classes produced dynamically or by libraries; extend only with a
// comment citing the producing code.
const ALLOWED_UNDEFINED = new Set([
  // e.g. "active" toggled via data attributes elsewhere
  // Ternary comparison operands / template-interpolation suffixes misread
  // as class tokens (the rendered classes — badge-*, alert-*, btn-* — are
  // defined; these literals never reach the DOM as classes):
  "success",    // badge-${... "success" ...}: WhitelistAdmin/RewardsAdmin/SystemAdmin/ValidationReport
  "muted",      // badge-${...} suffix + claim.tone === "muted": RewardsAdmin/SubmissionReview/SystemAdmin/WhitelistAdmin
  "info",       // badge-${... "info" ...}: SubmissionReview.tsx:249
  "danger",     // badge-${... "danger" ...}: ValidationReport.tsx:26
  "approved",   // outcome.kind === "approved": SubmissionReview.tsx:664
  "revision",   // outcome.kind === "revision": SubmissionReview.tsx:664
  "compact",    // size === "compact": TaskLifecycleActions.tsx:74
  "wide",       // size === "wide": components/ui/dialog.tsx (DialogContent size variant)
  "ok",         // outcome.tone === "ok": TaskRating.tsx:145
  "verified",   // view.state === "verified": AccountSettings.tsx:532
  "unverified", // view.state === "unverified": AccountSettings.tsx:534
]);

// A BEM element base (`foo__bar`) may carry only modifier rules
// (`foo__bar--1`); the base class is still a real hook, not a missing
// definition. Any other undefined token still fails the gate.
function isDefinedClass(cls) {
  if (defined.has(cls)) return true;
  if (!cls.includes("__")) return false;
  const modifierPrefix = `${cls}--`;
  for (const candidate of defined) {
    if (candidate.startsWith(modifierPrefix)) return true;
  }
  return false;
}

for (const [cls, where] of used) {
  if (isDefinedClass(cls)) continue;
  if (ALLOWED_UNDEFINED.has(cls)) continue;
  errors.push(`used-but-undefined class ".${cls}" in ${[...new Set(where)].join(", ")}`);
}

// --- raw colors: strip custom-property declarations, then scan ---
for (const [path, stylesheet] of cssByPath) {
  const withoutDecls = stylesheet.replace(/^\s*--[a-z0-9-]+\s*:[^;]+;.*$/gim, "");
  for (const [i, line] of withoutDecls.split("\n").entries()) {
    if (/#[0-9a-fA-F]{3,8}\b/.test(line))
      errors.push(`raw hex color at ${path}:${i + 1}: ${line.trim()}`);
    if (/\boklch\(/.test(line))
      errors.push(`raw oklch() outside token declaration at ${path}:${i + 1}: ${line.trim()}`);
    if (/!important/.test(line))
      errors.push(`!important at ${path}:${i + 1}: ${line.trim()}`);
  }
}

// --- defined-but-unreferenced: warning only (hand-written rules; the
// compiled utility harvest is generated, never "dead CSS") ---
const sourceTexts = sourceFiles.map((f) => readFileSync(f, "utf8"));
function isReferencedInSource(cls) {
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(?<![A-Za-z0-9_-])${escape(cls)}(?![A-Za-z0-9_-])`,
  );
  if (sourceTexts.some((text) => pattern.test(text))) {
    return true;
  }
  // Template-built class names (`comment-depth-${depth}`): treat the
  // static prefix before `${` as a reference to `prefix-<suffix>`.
  for (let cut = cls.lastIndexOf("-"); cut > 0; cut = cls.lastIndexOf("-", cut - 1)) {
    const prefix = cls.slice(0, cut);
    const dynamic = new RegExp(
      `(?<![A-Za-z0-9_-])${escape(prefix)}-\\$\\{`,
    );
    if (sourceTexts.some((text) => dynamic.test(text))) {
      return true;
    }
  }
  return false;
}
for (const cls of definedInStylesheets) {
  if (!isReferencedInSource(cls))
    warnings.push(`defined-but-unreferenced ".${cls}" (dead CSS candidate)`);
}

for (const w of warnings) console.warn(`warn: ${w}`);
if (errors.length) {
  console.error(`CSS integrity: ${errors.length} error(s)`);
  errors.forEach((e, i) => console.error(`${i + 1}. ${e}`));
  process.exit(1);
}
console.log(`CSS integrity OK (${used.size} used classes, ${defined.size} defined, ${warnings.length} warnings)`);
