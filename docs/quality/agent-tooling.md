# CampusQuest Agent Tooling and Skills

> Skills and tools improve implementation quality. They do not override the CampusQuest specification, implementation plans, or AGENTS.md.

## 1. Workflow skills (on demand)

Skills are selected by the task; there is no mandatory chain. Use only the skill that matches the current step and lowers cost:

- brainstorming — when the owner asks for it, before designing new behavior;
- writing-plans — after approved architectural specs;
- test-driven-development / systematic-debugging — before implementing a feature or bug fix, or proposing a fix to an unexplained failure;
- verification-before-completion — before claiming success;
- code review / receiving-code-review — when the owner or the merge protocol asks for a review.

Do not create project code before the relevant design or plan gate has been satisfied. Project-specific test workflows live in `.claude/skills/campusquest-test-process/SKILL.md`; executable gates are authoritative over prose.

## 2. shadcn/ui skill

Official docs:
https://ui.shadcn.com/docs/skills

Purpose:

- project-aware shadcn component usage;
- correct CLI and component patterns;
- theming and registry awareness.

Current official docs show installation through the Skills CLI, for example:

~~~bash
pnpm dlx skills add shadcn/ui
~~~

Install only after the frontend has been scaffolded and the shadcn setup has reached the point where project configuration can be inspected.

After installation, verify the skill reads the actual CampusQuest configuration before relying on it.

Use for:

- adding or adapting shadcn components;
- discovering correct composition;
- theme and token work.

Do not use the skill as a design director. CampusQuest's frontend-design-system.md remains authoritative.

## 3. FastAPI official skill

Official source:
https://github.com/fastapi/fastapi/blob/master/fastapi/.agents/skills/fastapi/SKILL.md

The modern FastAPI package and repository expose an official FastAPI skill.

When the Python environment is installed, prefer package-provided or library-skill discovery where available instead of copying a stale skill file into the repository manually.

The official FastAPI full-stack template demonstrates an .agents/skills and library-skills workflow.

Use for:

- FastAPI APIs;
- dependencies;
- Pydantic request and response handling;
- current framework conventions;
- streaming and SSE if later needed.

CampusQuest-specific service, repository, transaction, privacy, and concurrency rules still come from backend-engineering.md.

## 4. Vercel React best-practices skill

Repository:
https://github.com/vercel-labs/agent-skills

Skill:
react-best-practices

Use when:

- writing or reviewing Next.js and React code;
- designing data-fetching architecture;
- reviewing bundle and rendering performance;
- inspecting server and client boundaries.

Prioritize its high-impact categories such as waterfalls and bundle or server performance before low-impact micro-optimization.

Before installation, use the repository's current Skills CLI instructions because commands and skill names may evolve.

## 5. Web design guidelines skill

Vercel's agent-skills repository also exposes a web-design-guidelines skill aimed at UI, accessibility, and UX review.

Use it as a **review skill**, not as the source of CampusQuest visual identity.

Recommended flow:

1. implement against CampusQuest design docs;
2. run the design and accessibility review skill;
3. resolve findings without changing product semantics.

Because upstream review guidance can evolve, pin or record the version when reproducibility matters.

## 6. frontend-design skill

Source:
https://github.com/vercel-labs/open-agents/blob/main/.agents/skills/frontend-design/SKILL.md

Use selectively when creating a new high-level page composition or visual treatment.

Important override:

CampusQuest does not want every page to choose a new bold aesthetic. The project has one coherent visual direction. Use this skill for craft and detail, not to reinvent the design language per task.

## 7. Next.js local docs

This is more important than a generic Next.js skill.

After next is installed, read:

~~~text
frontend/node_modules/next/dist/docs/
~~~

Use documentation matching the installed Next.js version.

Do this before uncertain work involving:

- App Router;
- caching;
- Server Components;
- Server Actions;
- middleware or proxy behavior;
- metadata;
- route handlers;
- bundling and runtime behavior.

Do not assume an API works because it existed in a previous major Next.js version.

## 8. Figma workflow

Figma is optional and valuable for visually sensitive work.

Recommended use:

- establish core frames;
- compare layout options;
- inspect spacing and token consistency;
- document component variants;
- hand a visual reference to the implementation Agent.

Required principle:

**code tokens are runtime truth.**

Do not maintain an untracked second token system in Figma.

Suggested Figma structure:

~~~text
CampusQuest
├── Foundations
│   ├── Color roles
│   ├── Typography
│   ├── Spacing
│   └── Radius and elevation
├── Components
│   ├── Buttons
│   ├── Status and Rarity
│   ├── Cards
│   ├── Tables
│   ├── Forms
│   └── Navigation
└── Product Frames
    ├── Student
    ├── Teacher
    └── Admin
~~~

If a Figma-to-code workflow is used, generated code still passes the normal quality gates.

## 9. Package-provided skill discovery

Modern libraries increasingly ship .agents/skills.

The FastAPI full-stack template includes a library-skills tool for discovering package-provided skills after dependencies are installed.

When the project is scaffolded, an Agent may evaluate:

~~~bash
uvx library-skills scan --json
# or
npx library-skills scan --json
~~~

before manually copying skill files.

Do not install every discovered skill automatically. Choose only skills relevant to CampusQuest and record why.

## 10. Skill installation policy

Before adding a skill:

1. verify the source is trusted;
2. read the skill file;
3. check license;
4. check whether it runs scripts or fetches remote instructions;
5. prefer official framework or vendor skills;
6. pin or record version when reproducibility matters;
7. verify it does not conflict with CampusQuest instructions.

Do not blindly run an all-skills installation command for third-party collections.

## 11. Review recipe by task type

### New frontend page

Use:

- CampusQuest frontend design system;
- frontend patterns;
- installed Next.js docs;
- shadcn skill if component work is involved;
- React best-practices skill;
- web-design-guidelines review.

### Backend feature

Use:

- CampusQuest backend engineering standard;
- FastAPI official skill and docs;
- TDD;
- PostgreSQL integration tests where invariants or locking are involved;
- code review and verification skills.

### UI polish task

Use:

- frontend-design-system;
- optional Figma;
- optional frontend-design skill;
- web design and accessibility review;
- screenshot or browser verification.

### Bug

Use:

- systematic debugging;
- failing regression test;
- relevant project quality document;
- verification-before-completion.

## 12. CampusQuest custom skills

The first project skill, `campusquest-test-process` (repo `.claude/skills/`), landed 2026-10-07 when §12's original four conditions were met: the test process had become a conditional workflow (change-type → gate matrix, port-lending, baseline discipline, exemption mechanics) that static checks cannot fully carry. Invoke it when writing tests, adding features, or touching test infrastructure.

Keep the bar for further custom skills: conditional/non-obvious workflows with repeated agent failure modes that gates and documents cannot enforce. Mechanical rules still belong in AGENTS.md, quality docs, linters, tests, and CI — not in skills.

## 13. Evidence discipline (PR #19/#21/#22 incidents, owner-ratified 2026-10-07)

1. Gate commands run bare with explicit success markers (`npm run typecheck && echo CLEAN`); never pipe gate output through `tail`/`&&` chains — they mask exit codes and failure lines.
2. Every number reported (passed/failed/coverage) comes from the current head's own log line; a missing check is stated as missing, never backfilled from an earlier round.
3. An API-surface change carries its generated contract artifacts (OpenAPI snapshot, generated client types) in the same PR.
4. Files from a tree carry that tree's gates: a backend PR that ships frontend artifacts runs the frontend gates on the same head (and vice versa).

## 14. What to run before pushing

- `make pre-push` is the fast local gate before every push (~2 min, no docker stack): docs truth guard, coverage-floor direction (floors only move up), backend lint/format/typecheck, architecture lint (import-linter + dependency-cruiser), spec-test matrix coherence, integration/e2e marker coverage, the G3 placeholder guard, OpenAPI snapshot and frontend TS-type freshness, frontend typecheck/lint/CSS guard, and the frontend coverage ratchet — CI's highest-frequency failure points.
- `.githooks/pre-push` runs it automatically; `git push --no-verify` is the escape hatch for a single push. hooksPath is per-clone local git config — after a fresh clone, run `git config core.hooksPath .githooks` once to wire the hook.
- Backend coverage ratchet, integration, e2e, and pixel/axe are not in it — they need the compose stack and belong to `make release-gate` / CI. Reach for `make release-gate` when the change moves backend coverage, e2e flows, or pixel baselines, and always as the product-level acceptance run on merged main.
- Local iteration shortcuts: `make fix` runs ruff format, ruff check `--fix`, and ESLint `--fix`; focused backend reruns can use `pytest --lf` (last-failed) or `pytest --ff` (failed first), and `--durations=20` while profiling slow tests. These only shorten the feedback loop — the full relevant gates above remain authoritative before push and merge.

## 15. Test report dashboard

`make test-report` builds the offline seven-layer dashboard (`reports/test-report.html`) from `reports/artifacts/`. It auto-runs only the backend unit+worker suite and (when `frontend/node_modules` exists) the frontend unit suite; integration/e2e/Playwright/pixel layers are never started or borrowed. Usage, artifact commands, the four block states, and the exploration manifest format are documented in `docs/operations/test-report.md`. The report viewer rides the compose "report" profile: `make stack` (= `docker compose --profile report up -d`) starts it with the stack and `make stack-down` stops both; bare `docker compose up -d` — the gate prerequisite, other sessions, production — does not start it (documented behavior, campus reviewer ruling 2026-10-26). Exploration rounds run on demand via `make explore-round` (own gate CQ_E2E_EXPLORE=1, noskip-exempt, borrow protocol applies; manual cadence after major merges — same ruling).
