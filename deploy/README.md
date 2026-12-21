# Platform artifact recipe (api / web / worker)

This directory documents how the three deployment artifacts are built and
released on the CampusQuest platform (module `campusquest`). The recipe lives
next to the code it packages so a fresh checkout can rebuild the exact
artifacts.

## Platform contract

- An artifact is a **container filesystem export** (`docker export` of a
  container created from the image), gzip-compressed. The upload filename
  stays `*.tar` even though the content is gzip.
- The filesystem root carries an executable `/scnu-start`. The api and web
  modules listen on `0.0.0.0:8080`; the worker has no HTTP port.
- The worker additionally carries `/scnu-check` (pre-flight: settings, task
  registry, PostgreSQL, Redis) and `/scnu-health` (periodic process check).
- The platform runs the artifact as UID 65534, writes temp data under
  `/tmp`, and expects persistent state in the database. **No secrets belong
  in an image** — runtime configuration is injected by the platform.
- Each artifact must be ≤ 3 GiB, compressed and uncompressed.

## Build

Build for the platform architecture (`linux/amd64`) from this repository
root:

```bash
docker build --platform linux/amd64 -t cq-api:<sha>    -f backend/Dockerfile.scnu   backend
docker build --platform linux/amd64 -t cq-worker:<sha> -f backend/Dockerfile.worker backend
docker build --platform linux/amd64 -t cq-web:<sha>    -f frontend/Dockerfile.scnu  frontend
```

The web build bakes the mount prefix in (`CQ_BASE_PATH=/campus`,
`NEXT_PUBLIC_API_BASE=/campus`, `NEXT_PUBLIC_BASE_PATH=/campus` — already
set in the Dockerfile). Next re-evaluates `next.config.ts` on `next start`,
so `/scnu-start` re-asserts `CQ_BASE_PATH` at runtime.

Public-asset URLs are **not** rewritten by Next. The build prefix is applied
in three places: `assetPath()` for `<img src>` / script URLs,
`scripts/prefix-css-assets.mjs` for `url(/…)` inside the emitted CSS (run by
the Dockerfile after `next build`), and `manifest.ts` for the PWA icons and
`start_url`. A root-mounted build (local dev, e2e) leaves every path
untouched.

Export and compress:

```bash
for m in api worker web; do
  docker create --name cq-$m-export cq-$m:<sha> /scnu-start >/dev/null
  docker export cq-$m-export -o $m.tar
  docker rm cq-$m-export >/dev/null
  gzip -1 $m.tar
done
```

### Base images behind a rate-limited mirror

If the Docker daemon points at a registry mirror whose free tier is
throttled, pull the base images from Docker Hub's registry host directly and
tag them locally; the build then resolves them from the local store:

```bash
for img in python:3.12-slim node:22-slim; do
  docker pull registry-1.docker.io/library/$img
  docker tag  registry-1.docker.io/library/$img $img
done
docker pull ghcr.io/astral-sh/uv:0.12.1   # ghcr is reached directly
```

## Upload

One group, three fixed names, under `/campusquest` on the upload endpoint:

```
api.tar  web.tar  worker.tar
```

Upload with size verification; a dropped transfer resumes with `reput`
(`put` the first attempt, `reput` afterwards, then compare the remote size
with the local one before renaming into place):

```
put   <local>/api.tar.gz    /campusquest/api.<nonce>.part
reput <local>/api.tar.gz    /campusquest/api.<nonce>.part
rename /campusquest/api.<nonce>.part /campusquest/api.tar
```

## Release

```
stage-campusquest     # unpacks the three tars, starts candidates, runs checks
release-campusquest   # {"group_ready": true, "components": {... "ready": slot}}
publish-campusquest   # switches the whole group; reply names active/previous
rollback-campusquest  # returns to the previous group
```

`stage` starts the candidates and applies the platform's health checks:

| Component | Probe | Must answer |
|---|---|---|
| api | `GET /health/ready` (prefix-stripped) | 200, PostgreSQL and Redis `ok` |
| web | `GET /` **and** `GET /welcome` | 200 |
| worker | `/scnu-check` at stage, `/scnu-health` periodically | exit 0 |

The web root answers 200 for an anonymous visitor because
`frontend/next.config.ts` rewrites `/` to `/welcome` (beforeFiles) when the
request carries neither the `csrf_token` cookie nor the `cq_shell` hint —
the same conditions as the student layout's redirect. `GET /healthz`
(basePath-prefixed: `/campus/healthz`) is a dependency-free liveness route
kept as an alternate probe path.

## Database migrations

Migrations are not baked into the release flow; run them before `publish`.
The api image already carries the matching Alembic environment:

```bash
docker run --rm --network host \
  -e DATABASE_URL=<migration-account-url> \
  -e REDIS_URL=redis://127.0.0.1:6379/0 \
  -e S3_ENDPOINT_URL=http://127.0.0.1:9000 \
  -e S3_BUCKET=migration-placeholder \
  -e S3_ACCESS_KEY=migration-placeholder \
  -e S3_SECRET_KEY=migration-placeholder \
  -e BUSINESS_TIMEZONE=Asia/Shanghai \
  cq-api:<sha> /app/.venv/bin/alembic upgrade head
```

`--network host` lets the container reach a local SSH tunnel that forwards
the database port. The placeholder `S3_*`/`REDIS_URL` values only satisfy
settings validation; migrations do not touch those services.

## Post-release verification

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://<host>/<prefix>            # 200
curl -s https://<host>/<prefix>/health/ready                                # status available
curl -s -o /dev/null -w '%{http_code}\n' https://<host>/<prefix>/healthz    # 200
```

Then check `logs-campusquest` for `Scheduler: Sending due task` lines — the
beat schedule fires every minute.

## Reverse-proxy requirements

- Set `FORWARDED_ALLOW_IPS` on the `api` container to the platform gateway's
  exact source IP/CIDR when it connects from a non-loopback address
  (`/scnu-start` defaults to `127.0.0.1`). Without it, `X-Forwarded-For` is
  ignored and every user collapses onto the gateway IP (breaking IP rate
  limits, `management_network_cidrs`, and audit IP logs).
- Ensure the gateway emits baseline security response headers on every
  proxied response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
  (or equivalent `frame-ancestors`), `Referrer-Policy`,
  `Strict-Transport-Security`, and `Content-Security-Policy`.
- `GET /health/workers` is an Admin-only diagnostic endpoint (protected by
  `require_admin_actor` + `require_management_network_from_store`); platform
  probes keep using `GET /health/ready` (api), `GET /` + `/welcome` (web), and
  `/scnu-check` + `/scnu-health` (worker).