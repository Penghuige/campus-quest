# CampusQuest Agent Instructions

This file is the default entry point for coding agents working in this repository.

## Source-of-truth order

When instructions conflict, use this precedence:

1. The human's current explicit request.
2. docs/superpowers/specs/README.md (spec index) and docs/superpowers/specs/2026-09-19-campusquest-design.md, together with any explicitly active amendment.
3. The implementation plan for an in-progress task, only within its authorized scope; historical plans do not override the current spec.
4. This AGENTS.md and the quality documents under docs/quality/
5. Official documentation matching the installed dependency version.
6. External reference repositories and skills.

An active amendment must name the spec sections it supersedes. When its rules are merged into the main spec, mark the amendment as merged/historical in the same change; do not leave both versions active. Review receipts, verification reports, and collaboration notes are historical evidence, not current product contracts. If current documents still conflict, stop and resolve the authority question instead of selecting the newest file by date.

External templates are examples, not product requirements.

## Required reading before editing

All agents MUST read:

- docs/superpowers/specs/2026-09-19-campusquest-design.md
- the implementation plan for the task they are executing
- docs/quality/quality-gates.md — including §16 Engineering Golden Rules,
  which is a long-term merge gate (PR #2 onward): every implementation and
  review must comply, with G1/G2/G3/G17/G18 as blocking checks

Frontend work MUST also read:

- docs/quality/frontend-design-system.md
- docs/quality/frontend-patterns.md
- docs/quality/agent-tooling.md

Backend, worker, database, and integration work MUST also read:

- docs/quality/backend-engineering.md
- docs/quality/agent-tooling.md

When deciding whether to copy a pattern from another codebase, read:

- docs/quality/reference-projects.md

## Development discipline

- Sedimented practices for testing/CI tasks live in `docs/best-practices/testing-ci.md` — check them before starting such work.
- Use test-driven development for features and bug fixes.
- Reproduce a bug with a failing regression test before fixing it.
- Run focused tests while developing, then the relevant module gate before completion.
- Run `make pre-push` before pushing (fast local gate — docs truth, lint/types/architecture/contract freshness/frontend ratchet, ~30s–2min, no docker stack; the pre-push hook runs it automatically, `git push --no-verify` skips a single push).
- Bring the local service stack up with `make stack`: it starts the compose stack with the report profile (`docker compose --profile report up -d`, bringing the `report-viewer` service up at http://127.0.0.1:8200/) and writes a fresh report for HEAD (including the commit's GitHub Actions record). The report viewer rides the report profile: bare `docker compose up -d` does NOT start it (documented behavior — the gate prerequisite, other sessions, and production all use bare up). `make stack-down` stops the stack and the viewer together; `make test-report` only regenerates the page.
- Use a fresh verification run before claiming the task is complete.
- Request code review for completed implementation tasks before merging them into a wider workstream.
- Do not silently change product semantics to make implementation easier. Amend the spec or plan first if a real ambiguity is discovered.
- Do not introduce a new dependency when a project dependency or platform primitive already solves the problem adequately.
- Do not make unrelated refactors.
- Behavior-preserving refactoring: follow docs/best-practices/refactoring.md for scope, invariants, and verification.

## Next.js rule

After Next.js is installed, agents MUST read the version-matched documentation bundled with the installed package before relying on training-data assumptions:

frontend/node_modules/next/dist/docs/

If Next.js generates or updates its managed agent block in this file, preserve CampusQuest instructions outside that managed block.

## FastAPI rule

Prefer current FastAPI patterns and the official FastAPI skill or documentation.

In particular:

- use current dependency-injection forms;
- keep routers thin;
- keep public response schemas explicit;
- do not invent legacy patterns from memory when installed or current docs disagree.

## Frontend quality rule

CampusQuest is an academic productivity product with restrained gamification, not a generic SaaS template and not a game UI.

Agents MUST:

- use the design tokens and visual hierarchy defined in frontend-design-system.md;
- reuse project primitives and components before creating near-duplicates;
- keep rarity and gamification accents local rather than tinting whole pages;
- preserve visible focus, keyboard access, reduced-motion behavior, and non-color status cues;
- treat loading, empty, error, permission-denied, long-content, and mobile states as first-class states;
- avoid decorative gradients, glassmorphism, neon glows, excessive cards, and arbitrary animation unless the design spec explicitly calls for them;
- never expose student number, phone, email, object keys, internal IDs, or anonymous identities in public or student-facing DOM.

The backend is authoritative for reward tiers, points, permissions, deadlines, and workflow states. Frontend countdowns and optimistic updates are presentation conveniences only.

## Innovation module boundary

The innovation module (`modules/innovation/`, `features/innovation/`) lives under the boundary and collaboration covenant in `docs/architecture/innovation-boundary.md` — read it before touching innovation code or any shared file it registers into.

## Backend quality rule

The backend is a modular monolith. Keep domain ownership explicit:

router -> application/domain service -> repository/query/port -> infrastructure

Agents MUST:

- keep transaction boundaries in services or use cases;
- never implement core multi-table state changes directly in routers;
- never duplicate domain state-transition logic in Celery jobs;
- use PostgreSQL constraints and locks for real invariants, not only Python checks;
- keep Pydantic transport DTOs distinct from persistence models;
- use the injectable Clock for business time;
- access SMS, email, object storage, ranking projection, and other external systems through ports and adapters;
- preserve immutable history for Claims, Submissions, Ledger entries, Reviews, and AuditLog;
- use stable BusinessError codes for expected business conflicts;
- avoid catch-all exception swallowing.

## Database and migration rule

- Integration and concurrency behavior is verified on PostgreSQL, not SQLite.
- Every schema change gets an Alembic migration.
- Migrations must be deterministic and reviewable.
- Do not modify already-shipped migration history unless the branch has not been shared and the implementation plan explicitly allows it.
- Do not put application runtime logic into migrations.
- Serialize migration ownership when multiple agents work in parallel.

## Generated code and external references

Generated API clients, shadcn components, and template-derived code must be reviewed like handwritten code.

Do not copy entire external templates into CampusQuest. Extract the pattern that solves the task while preserving our architecture and design language.

See docs/quality/reference-projects.md for approved references and explicit learn/do-not-copy guidance.

## Skill usage

Use installed project or runtime skills when their trigger matches the task. Recommended skills and installation notes are documented in docs/quality/agent-tooling.md.

Skills do not override the CampusQuest spec or these instructions.

## Completion evidence

A task is not complete until:

- relevant tests pass;
- formatter, linter, and type checks for touched code pass;
- database migrations were exercised when applicable;
- accessibility and visual checks were performed for frontend work;
- high-risk concurrency and idempotency tests were run when applicable;
- the diff contains no secrets, debug artifacts, placeholder TODOs, or accidental generated files;
- the implementation matches the relevant plan acceptance criteria.

## Owner acceptance

Merge approval belongs to the owner. Branch protection on main enforces the first line of defense for every merge, owner included (enforce_admins): the three required status checks ("Backend (Python 3.12)", "Frontend (Node 22)", "Pixel visual regression (Playwright)") must be green on the exact head, the PR must be up-to-date with main (strict), and force pushes and branch deletion are blocked. Reviewer APPROVE plus these enforced checks are necessary, not sufficient. Before merging a reviewed PR, the owner double-checks:

- the reviewer verdict names the exact head commit and is APPROVE;
- CI is green on that same head (match the run URL to the head commit, not an earlier run);
- the PR is up-to-date with main — the strict requirement blocks merging a stale head;
- no unresolved reviewer or bot threads remain on the PR.

Merge order follows reviewer-stated dependencies when they exist.

After a batch of merges lands on main, the owner accepts at the product level:

- run the strongest currently implemented gate on merged main (`make verify`, then `make release-gate`) as a fresh run — a reused or pre-merge log is not acceptance evidence;
- manually reproduce every fixed defect from the QA sheet (docs/qa/*.csv) against a running stack, following the reproduction steps in each row, and record the outcome in the fix-status column;
- treat any number claimed in chat, PR descriptions, or handoffs as unverified until it matches a fresh gate output or the reviewer's independently re-run results.

Agents keep acceptance cheap: per-head gate logs, updated generated contract artifacts (OpenAPI snapshot, generated clients) in the same PR as the API change, and QA-sheet closure after owner verification are part of deliverables, not follow-ups.

## Test artifacts manifest

A feature or fix PR walks this manifest before requesting review; "yes" items ship in the same PR (G19):

- new/changed behavior → spec-test matrix rows for the touched domain (docs/quality/test-matrix/), predictions derived from spec text before locating tests;
- new e2e spec or skip-gated tests → an exemption entry (frontend/e2e/noskip-exemptions.mjs) if any test may legitimately skip, with gate + reason;
- new stable-screen UI → pixel baseline under the pinned-font discipline; never regenerate baselines to force green (font-normalization regenerations are separate commits with a walk-through note);
- new selectors that specs depend on → docs/quality/e2e-selector-contract.md B-table entry;
- coverage moved → ratchet floors updated via the documented `--update`/`coverage:update` path with the reason in the same PR;
- API surface changed → regenerated OpenAPI snapshot + generated client types. **Docstrings count**: any router/endpoint docstring edit lands in the OpenAPI `description` layer and flips both freshness gates — regen (`dump_openapi.py` + `npm run api:types:snapshot`) rides in the same PR. Two incidents on record: #71→#75, #76→this.

The campusquest-test-process skill (repo `.claude/skills/`) holds the full gate matrix and protocols; invoke it when writing tests or touching test infrastructure.
