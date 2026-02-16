#!/bin/bash
set -e

SSH_KEY="./saty-ims-qr-awd-journey.pem"
SSH_USER="ubuntu"
SSH_HOST="52.77.64.187"
DB_CONTAINER="guru-ai-db"
BE_CONTAINER="guru-ai-be"

echo ""
echo "=========================================="
echo "  CLEAR DATABASE - PRODUCTION"
echo "=========================================="
echo "  Server: $SSH_USER@$SSH_HOST"
echo "=========================================="
echo ""

if [ ! -f "$SSH_KEY" ]; then
  echo "ERROR: SSH key not found at: $SSH_KEY"
  exit 1
fi

echo "WARNING: This will DROP all data in PRODUCTION guru_db."
echo "This action CANNOT be undone."
read -p "Type 'CLEAR-PROD' to confirm: " confirm
if [ "$confirm" != "CLEAR-PROD" ]; then
  echo "Aborted."
  exit 0
fi

ssh -i "$SSH_KEY" "${SSH_USER}@${SSH_HOST}" << 'ENDSSH'
  set -e
  cd ~/services/guru-ai

  echo "[1/3] Dropping schemas..."
  docker exec guru-ai-db psql -U guru -d guru_db -c "
    DROP SCHEMA IF EXISTS drizzle CASCADE;
    DROP SCHEMA public CASCADE;
    CREATE SCHEMA public;
    GRANT ALL ON SCHEMA public TO guru;
    GRANT ALL ON SCHEMA public TO public;
  "

  echo "[2/3] Running migrations..."
  docker exec guru-ai-be bun run src/db/migrate.ts

  echo "[3/3] Seeding database..."
  docker exec guru-ai-be bun run src/db/seed.ts

  echo ""
  echo "Production database cleared and re-initialized successfully."
ENDSSH
