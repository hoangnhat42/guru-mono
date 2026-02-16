#!/bin/bash
set -e

DB_CONTAINER="guru-ai-db"
BE_CONTAINER="guru-ai-be"

echo ""
echo "=========================================="
echo "  CLEAR DATABASE - LOCAL"
echo "=========================================="
echo ""

if ! docker ps --format '{{.Names}}' | grep -q "^${DB_CONTAINER}$"; then
  echo "ERROR: Container ${DB_CONTAINER} is not running."
  echo "Start services with: docker compose up -d"
  exit 1
fi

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
docker exec ${BE_CONTAINER} bun run src/db/migrate.ts

echo "[3/3] Seeding database..."
docker exec ${BE_CONTAINER} bun run src/db/seed.ts

echo ""
echo "Database cleared and re-initialized successfully."
