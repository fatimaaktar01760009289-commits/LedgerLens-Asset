#!/usr/bin/env bash
set -euo pipefail
: "${BACKUP_PASSPHRASE_FILE:?Set BACKUP_PASSPHRASE_FILE to a protected passphrase file}"
: "${BACKUP_DIR:=./backups}"
test -r "$BACKUP_PASSPHRASE_FILE" || { echo "Backup passphrase file is not readable" >&2; exit 1; }
umask 077
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
output="$BACKUP_DIR/ledgerlens-postgres-$stamp.dump.enc"
docker compose exec -T db pg_dump -U ledgerlens -d ledgerlens --format=custom \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -out "$output"
printf 'Encrypted database backup created: %s\n' "$output"
