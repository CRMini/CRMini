#!/usr/bin/env bash
set -euo pipefail

image="${1:-crmini:smoke}"
network="crmini-smoke-$$"
postgres="crmini-smoke-db-$$"
app=""
cleanup() {
  if [[ -n "$app" ]]; then docker rm -f "$app" >/dev/null 2>&1 || true; fi
  docker rm -f "$postgres" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$network" >/dev/null
docker run -d --name "$postgres" --network "$network" \
  -e POSTGRES_USER=smoke -e POSTGRES_PASSWORD=smoke -e POSTGRES_DB=smoke \
  postgres:17-alpine >/dev/null
for attempt in {1..30}; do
  if docker exec "$postgres" pg_isready -U smoke -d smoke >/dev/null 2>&1; then break; fi
  if [[ "$attempt" == 30 ]]; then echo "PostgreSQL smoke não iniciou" >&2; exit 1; fi
  sleep 1
done

url="postgres://smoke:smoke@${postgres}:5432/smoke"
docker run --rm --network "$network" \
  -e CRM_POSTGRES_URL="$url" "$image" node database/postgresql/migrate.cjs
app="$(docker run -d --network "$network" -p 127.0.0.1::3000 \
  -e CRM_POSTGRES_URL="$url" "$image")"
port="$(docker port "$app" 3000/tcp | awk -F: 'NR == 1 {print $NF}')"
for attempt in {1..30}; do
  if curl --fail --silent "http://127.0.0.1:${port}/" -o /dev/null &&
    [[ "$(curl --fail --silent "http://127.0.0.1:${port}/api/companies")" == "[]" ]]; then
    echo "Smoke HTTP e PostgreSQL OK"
    exit 0
  fi
  if [[ "$attempt" == 30 ]]; then
    docker logs "$app" >&2
    echo "Smoke HTTP falhou" >&2
    exit 1
  fi
  sleep 2
done
