#!/usr/bin/env bash
# Isolated per-slot local test stack (separate compose project + port offset).
#
# Usage:
#   bash scripts/isolated-stack.sh env <slot>          # print shell exports
#   bash scripts/isolated-stack.sh up <slot>           # start stack + migrate test DB
#   bash scripts/isolated-stack.sh run <slot> <cmd...> # run a command with slot env
#   bash scripts/isolated-stack.sh reset <slot>        # reset test DB + Redis
#   bash scripts/isolated-stack.sh status <slot>
#   bash scripts/isolated-stack.sh down <slot>         # stop and remove slot volumes
#
# Slots 1..20 map every host port by +100*slot and use compose project
# campusquest-slot-<slot> (evidence project campusquest-slot-<slot>-evidence),
# so parallel developers/agents never share 3000/8000/15432/6379/9000/9002/3310.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

die() { echo "isolated-stack: $*" >&2; exit 1; }
usage() { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; }

load_slot() {
  local slot="${1:-}"
  [[ "$slot" =~ ^[0-9]+$ ]] || die "slot must be an integer in 1..20 (got '${slot}')"
  if [ "$slot" -lt 1 ] || [ "$slot" -gt 20 ]; then
    die "slot must be in 1..20 (got $slot)"
  fi
  CQ_STACK_SLOT="$slot"
  COMPOSE_PROJECT="campusquest-slot-$slot"
  CQ_COMPOSE_PROJECT="$COMPOSE_PROJECT"
  CQ_EVIDENCE_PROJECT="${COMPOSE_PROJECT}-evidence"
  CQ_E2E_FRONTEND_PORT=$((3000 + slot * 100))
  CQ_E2E_BACKEND_PORT=$((8000 + slot * 100))
  CQ_PG_PORT=$((15432 + slot * 100))
  CQ_REDIS_PORT=$((6379 + slot * 100))
  CQ_MINIO_PORT=$((9000 + slot * 100))
  CQ_MINIO_CONSOLE_PORT=$((9001 + slot * 100))
  CQ_E2E_MINIO_PORT=$((9002 + slot * 100))
  CQ_REPORT_PORT=$((8200 + slot * 100))
  CQ_CLAMAV_PORT=$((3310 + slot * 100))
  CQ_E2E_BASE_URL="https://localhost:${CQ_E2E_FRONTEND_PORT}"
  CQ_E2E_API_URL="http://localhost:${CQ_E2E_BACKEND_PORT}/api/v1"
  CQ_E2E_DATABASE_URL="postgresql+asyncpg://test:test@localhost:${CQ_PG_PORT}/campusquest_test"
  CQ_E2E_REDIS_URL="redis://localhost:${CQ_REDIS_PORT}/0"
  CQ_E2E_S3_ENDPOINT_URL="https://localhost:${CQ_E2E_MINIO_PORT}"
  DATABASE_URL="$CQ_E2E_DATABASE_URL"
  REDIS_URL="$CQ_E2E_REDIS_URL"
  S3_ENDPOINT_URL="http://localhost:${CQ_MINIO_PORT}"
  S3_BUCKET="campusquest-test"
  S3_ACCESS_KEY="campusquest"
  S3_SECRET_KEY="campusquest-dev"
  BUSINESS_TIMEZONE="Asia/Shanghai"
  CLAMD_HOST="127.0.0.1"
  CLAMD_PORT="$CQ_CLAMAV_PORT"
  # Keep the default 3000 origins in the allowlist so the object-storage
  # smoke assertion (Origin: http://localhost:3000) still passes on an
  # isolated stack; add this slot's origins for e2e pages.
  MINIO_API_CORS_ALLOW_ORIGIN="http://localhost:3000,http://127.0.0.1:3000,https://localhost:${CQ_E2E_FRONTEND_PORT},https://127.0.0.1:${CQ_E2E_FRONTEND_PORT}"
  MINIO_E2E_CORS_ALLOW_ORIGIN="https://localhost:3000,https://127.0.0.1:3000,https://localhost:${CQ_E2E_FRONTEND_PORT},https://127.0.0.1:${CQ_E2E_FRONTEND_PORT}"
  ENV_FILE="/tmp/cq-stack-slot-${slot}.env"
}

EXPORT_VARS=(
  CQ_STACK_SLOT COMPOSE_PROJECT CQ_COMPOSE_PROJECT CQ_EVIDENCE_PROJECT
  CQ_E2E_FRONTEND_PORT CQ_E2E_BACKEND_PORT CQ_PG_PORT CQ_REDIS_PORT
  CQ_MINIO_PORT CQ_MINIO_CONSOLE_PORT CQ_E2E_MINIO_PORT CQ_REPORT_PORT
  CQ_CLAMAV_PORT CQ_E2E_BASE_URL CQ_E2E_API_URL CQ_E2E_DATABASE_URL
  CQ_E2E_REDIS_URL CQ_E2E_S3_ENDPOINT_URL DATABASE_URL REDIS_URL
  S3_ENDPOINT_URL S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY BUSINESS_TIMEZONE
  CLAMD_HOST CLAMD_PORT MINIO_API_CORS_ALLOW_ORIGIN MINIO_E2E_CORS_ALLOW_ORIGIN
)

emit_env() {
  local name value
  for name in "${EXPORT_VARS[@]}"; do
    value="${!name}"
    printf "export %s='%s'\n" "$name" "$value"
  done
}

save_env_file() {
  emit_env > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}

export_into_shell() {
  local name
  for name in "${EXPORT_VARS[@]}"; do
    export "$name=${!name}"
  done
}

check_ports_free() {
  python3 - "$CQ_E2E_FRONTEND_PORT" "$CQ_E2E_BACKEND_PORT" "$CQ_PG_PORT" \
    "$CQ_REDIS_PORT" "$CQ_MINIO_PORT" "$CQ_MINIO_CONSOLE_PORT" \
    "$CQ_E2E_MINIO_PORT" "$CQ_CLAMAV_PORT" <<'PY'
import socket
import sys

busy = []
for raw in sys.argv[1:]:
    port = int(raw)
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("127.0.0.1", port))
    except OSError:
        busy.append(port)
    finally:
        sock.close()
if busy:
    print("ports already in use: " + ", ".join(map(str, busy)), file=sys.stderr)
    sys.exit(1)
PY
}

wait_healthy() {
  local project="$1" service="$2"
  local cid status
  for _ in $(seq 1 90); do
    cid="$(docker compose -p "$project" -f infra/docker-compose.yml ps -q "$service" 2>/dev/null || true)"
    if [ -n "$cid" ]; then
      status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
      if [ "$status" = "healthy" ] || [ "$status" = "running" ]; then
        return 0
      fi
    fi
    sleep 2
  done
  die "$service ($project) did not become healthy"
}

cmd="${1:-}"
shift || true
case "$cmd" in
  env)
    load_slot "${1:-}"
    emit_env
    ;;
  run)
    slot="${1:-}"
    shift || true
    [ "$#" -gt 0 ] || die "usage: isolated-stack.sh run <slot> <command...>"
    load_slot "$slot"
    export_into_shell
    exec "$@"
    ;;
  up)
    slot="${1:-}"
    load_slot "$slot"
    command -v docker >/dev/null || die "docker not found"
    check_ports_free || die "slot $slot ports busy; choose another slot or run: $0 down $slot"
    export_into_shell
    bash infra/scripts/gen-e2e-minio-cert.sh >/dev/null
    docker compose -p "$COMPOSE_PROJECT" -f infra/docker-compose.yml --profile e2e up -d
    for svc in postgres redis minio; do wait_healthy "$COMPOSE_PROJECT" "$svc"; done
    for _ in $(seq 1 60); do
      if docker compose -p "$COMPOSE_PROJECT" -f infra/docker-compose.yml ps --status exited --services 2>/dev/null | grep -qx 'minio-e2e-init'; then
        break
      fi
      sleep 1
    done
    (cd backend && uv run alembic upgrade head >/dev/null)
    docker compose -p "$CQ_EVIDENCE_PROJECT" -f infra/docker-compose.clamav.yml up -d --wait --wait-timeout 420
    save_env_file
    echo "isolated stack slot $slot is up (project $COMPOSE_PROJECT)"
    echo "  eval \"\$(bash scripts/isolated-stack.sh env $slot)\""
    echo "  bash scripts/isolated-stack.sh run $slot make playwright-e2e"
    echo "  bash scripts/isolated-stack.sh down $slot"
    ;;
  reset)
    slot="${1:-}"
    load_slot "$slot"
    export_into_shell
    exec make --no-print-directory reset-test-db
    ;;
  status)
    slot="${1:-}"
    load_slot "$slot"
    export_into_shell
    echo "slot=$slot project=$COMPOSE_PROJECT frontend=https://localhost:$CQ_E2E_FRONTEND_PORT"
    docker compose -p "$COMPOSE_PROJECT" -f infra/docker-compose.yml --profile e2e ps || true
    docker compose -p "$CQ_EVIDENCE_PROJECT" -f infra/docker-compose.clamav.yml ps || true
    ;;
  down)
    slot="${1:-}"
    load_slot "$slot"
    export_into_shell
    docker compose -p "$COMPOSE_PROJECT" -f infra/docker-compose.yml --profile e2e --profile report down -v || true
    docker compose -p "$CQ_EVIDENCE_PROJECT" -f infra/docker-compose.clamav.yml down -v || true
    rm -f "$ENV_FILE"
    echo "isolated stack slot $slot stopped"
    ;;
  -h|--help|"")
    usage
    ;;
  *)
    die "unknown command '$cmd' (try --help)"
    ;;
esac