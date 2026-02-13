#!/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
DB_CONTAINER="guru-dev-db"
DB_PORT=5433
DB_USER="guru"
DB_PASS="guru"
DB_NAME="guru_db"
DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@localhost:${DB_PORT}/${DB_NAME}"

# ===== STEP 1: Start PostgreSQL via Docker if not running =====
echo ""
echo "=========================================="
echo "  GURU DEV - Local Development"
echo "=========================================="
echo ""

if docker ps --format '{{.Names}}' | grep -q "^${DB_CONTAINER}$"; then
  echo "[db] PostgreSQL already running on port ${DB_PORT}"
else
  if docker ps -a --format '{{.Names}}' | grep -q "^${DB_CONTAINER}$"; then
    echo "[db] Starting existing PostgreSQL container..."
    docker start "$DB_CONTAINER"
  else
    echo "[db] Creating PostgreSQL container (port ${DB_PORT})..."
    docker run -d \
      --name "$DB_CONTAINER" \
      -e POSTGRES_USER="$DB_USER" \
      -e POSTGRES_PASSWORD="$DB_PASS" \
      -e POSTGRES_DB="$DB_NAME" \
      -p "${DB_PORT}:5432" \
      -v guru_dev_pgdata:/var/lib/postgresql/data \
      postgres:15-alpine
  fi

  echo "[db] Waiting for PostgreSQL to accept connections..."
  for i in $(seq 1 30); do
    if docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1" > /dev/null 2>&1; then
      echo "[db] PostgreSQL is ready!"
      break
    fi
    if [ "$i" -eq 30 ]; then
      echo "[db] ERROR: PostgreSQL did not start in time"
      exit 1
    fi
    echo "[db] Waiting... ($i/30)"
    sleep 2
  done
fi

# ===== STEP 2: Run migrations & seed =====
echo ""
echo "[db] Running migrations..."
(cd "$ROOT_DIR/backend" && DATABASE_URL="$DATABASE_URL" bun run src/db/migrate.ts)
echo "[db] Running seed..."
(cd "$ROOT_DIR/backend" && DATABASE_URL="$DATABASE_URL" bun run src/db/seed.ts)

# ===== STEP 3: Copy config & start servers =====
echo ""
echo "[app] Copying config..."
cp "$ROOT_DIR/config.ts" "$ROOT_DIR/backend/config.ts"

echo "[app] Starting backend server..."
(cd "$ROOT_DIR/backend" && DATABASE_URL="$DATABASE_URL" bun src/index.ts) &
BACKEND_PID=$!

echo "[app] Starting frontend server..."
(cd "$ROOT_DIR/frontend" && bun dev) &
FRONTEND_PID=$!

echo ""
echo "=========================================="
echo "  Both servers are starting..."
echo "=========================================="
echo "  Frontend:   http://localhost:3399"
echo "  Backend:    http://localhost:9933"
echo "  PostgreSQL: localhost:${DB_PORT}"
echo "=========================================="
echo "  Press Ctrl+C to stop all servers"
echo "=========================================="
echo ""

cleanup() {
  echo ""
  echo "Shutting down..."
  kill $BACKEND_PID $FRONTEND_PID 2>/dev/null
  wait $BACKEND_PID $FRONTEND_PID 2>/dev/null
  echo "Servers stopped. PostgreSQL container '${DB_CONTAINER}' is still running."
  echo "  To stop it: docker stop ${DB_CONTAINER}"
  echo "  To remove it: docker rm -v ${DB_CONTAINER}"
}

trap cleanup EXIT INT TERM

wait
