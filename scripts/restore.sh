#!/usr/bin/env bash
set -euo pipefail
: "${BACKUP_PASSPHRASE_FILE:?Set BACKUP_PASSPHRASE_FILE to a protected passphrase file}"
command -v gpg >/dev/null || { echo "GnuPG is required to decrypt authenticated backups" >&2; exit 1; }
if [[ $# -ne 1 ]]; then echo "Usage: $0 path/to/ledgerlens-postgres.dump.gpg" >&2; exit 2; fi
backup="$1"
test -r "$backup" || { echo "Backup file is not readable" >&2; exit 1; }
test -r "$BACKUP_PASSPHRASE_FILE" || { echo "Backup passphrase file is not readable" >&2; exit 1; }
if [[ "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  echo "Restore replaces current database objects/data. Take a current backup first, then set RESTORE_CONFIRM=YES." >&2
  exit 1
fi
gpg --batch --yes --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" --decrypt "$backup" \
  | docker compose exec -T db pg_restore -U ledgerlens -d ledgerlens --clean --if-exists --no-owner --exit-on-error
echo "Database restore command completed. Verify health and representative records."
