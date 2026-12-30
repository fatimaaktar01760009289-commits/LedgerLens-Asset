#!/usr/bin/env bash
set -euo pipefail
: "${BACKUP_PASSPHRASE_FILE:?Set BACKUP_PASSPHRASE_FILE to a protected passphrase file}"
: "${BACKUP_DIR:=./backups}"
command -v gpg >/dev/null || { echo "GnuPG is required for authenticated encrypted backups" >&2; exit 1; }
test -r "$BACKUP_PASSPHRASE_FILE" || { echo "Backup passphrase file is not readable" >&2; exit 1; }
umask 077
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
output="$BACKUP_DIR/ledgerlens-postgres-$stamp.dump.gpg"
docker compose exec -T db pg_dump -U ledgerlens -d ledgerlens --format=custom \
  | gpg --batch --yes --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" --symmetric --cipher-algo AES256 --output "$output"
printf 'Authenticated encrypted PostgreSQL backup created: %s\n' "$output"
