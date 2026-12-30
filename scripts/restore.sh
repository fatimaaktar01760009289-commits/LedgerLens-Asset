#!/usr/bin/env bash
set -euo pipefail
: "${BACKUP_PASSPHRASE_FILE:?Set BACKUP_PASSPHRASE_FILE to a protected passphrase file}"
if [[ $# -ne 1 ]]; then echo "Usage: $0 path/to/ledgerlens-postgres.dump.enc" >&2; exit 2; fi
backup="$1"
test -r "$backup" || { echo "Backup file is not readable" >&2; exit 1; }
test -r "$BACKUP_PASSPHRASE_FILE" || { echo "Backup passphrase file is not readable" >&2; exit 1; }
if [[ "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  echo "Restore replaces current database objects/data. Set RESTORE_CONFIRM=YES after taking a current backup." >&2
  exit 1
fi
openssl enc -d -aes-256-cbc -pbkdf2 -in "$backup" -pass "file:$BACKUP_PASSPHRASE_FILE" \
  | docker compose exec -T db pg_restore -U ledgerlens -d ledgerlens --clean --if-exists --no-owner --exit-on-error
echo "Database restore completed. Verify /healthz and application records."
