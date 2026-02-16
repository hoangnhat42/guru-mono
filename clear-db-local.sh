#!/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
DATABASE_URL="postgresql://guru:guru@localhost:5433/guru_db"

if docker ps --format '{{.Names}}' | grep -q "^guru-dev-db$"; then
  DB_CONTAINER="guru-dev-db"
  USE_HOST_MIGRATE=1
elif docker ps --format '{{.Names}}' | grep -q "^guru-ai-db$"; then
  DB_CONTAINER="guru-ai-db"
  USE_HOST_MIGRATE=0
else
  echo "ERROR: No database container found (guru-dev-db or guru-ai-db)."
  echo "  Dev:  ./start.sh  (starts guru-dev-db)"
  echo "  Prod: docker compose up -d"
  exit 1
fi

echo ""
echo "=========================================="
echo "  CLEAR DATABASE - LOCAL"
echo "=========================================="
echo "  Using: ${DB_CONTAINER}"
echo "=========================================="
echo ""

echo "WARNING: This will DROP all data in guru_db."
read -p "Type 'yes' to confirm: " confirm
if [ "$confirm" != "yes" ]; then
  echo "Aborted."
  exit 0
fi

echo "[1/3] Dropping schemas..."
docker exec ${DB_CONTAINER} psql -U guru -d guru_db -c "
  DROP SCHEMA IF EXISTS drizzle CASCADE;
  DROP SCHEMA public CASCADE;
  CREATE SCHEMA public;
  GRANT ALL ON SCHEMA public TO guru;
  GRANT ALL ON SCHEMA public TO public;
"

echo "[2/3] Running migrations..."
if [ "$USE_HOST_MIGRATE" = "1" ]; then
  (cd "$ROOT_DIR/backend" && DATABASE_URL="$DATABASE_URL" bun run src/db/migrate.ts)
else
  docker exec guru-ai-be bun run src/db/migrate.ts
fi

echo "[3/3] Seeding database..."
if [ "$USE_HOST_MIGRATE" = "1" ]; then
  (cd "$ROOT_DIR/backend" && DATABASE_URL="$DATABASE_URL" bun run src/db/seed.ts)
else
  docker exec guru-ai-be bun run src/db/seed.ts
fi

echo ""
echo "Database cleared and re-initialized successfully."
