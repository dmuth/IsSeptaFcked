#!/bin/bash
# 
# Restore our database from S3
#

# Errors are fatal
set -e

#
# Resolve application-relative paths from the repository root.
#
pushd "$(dirname "$0")/.." > /dev/null

# Use local defaults while honoring explicitly configured database settings.
if [[ -z "${FLY_APP_NAME:-}" && -f ./env ]]; then
    SAVED_DB_PATH="${SEPTA_DB_PATH-}"
    SAVED_S3_PREFIX="${SEPTA_BACKUPS_S3_PREFIX-}"
    HAD_DB_PATH="${SEPTA_DB_PATH+x}"
    HAD_S3_PREFIX="${SEPTA_BACKUPS_S3_PREFIX+x}"
    echo "# Local environment detected, loading env file"
    set -a
    source ./env
    if [[ "$HAD_DB_PATH" ]]; then SEPTA_DB_PATH="$SAVED_DB_PATH"; fi
    if [[ "$HAD_S3_PREFIX" ]]; then SEPTA_BACKUPS_S3_PREFIX="$SAVED_S3_PREFIX"; fi
    set +a
fi

function now_ms() {
    node -p 'process.hrtime.bigint() / 1_000_000n + ""'
}

#
# Reject incomplete configuration before creating or transferring backup files.
#
if [[ -z "${SEPTA_DB_PATH:-}" || "${SEPTA_BACKUPS_S3_PREFIX:-}" != s3://* ]]; then
    echo "# Restore requires SEPTA_DB_PATH and an S3 SEPTA_BACKUPS_S3_PREFIX." >&2
    exit 1
fi
mkdir -p "$(dirname "$SEPTA_DB_PATH")"

# Append a slash if it wasn't there.
S3_PREFIX="${SEPTA_BACKUPS_S3_PREFIX%/}/"

#
# List candidates beneath the configured S3 prefix.
#
S3_LOCATION="${S3_PREFIX#s3://}"
S3_BUCKET="${S3_LOCATION%%/*}"
S3_KEY_PREFIX="${S3_LOCATION#*/}"

echo "# Getting the latest database backup from ${S3_PREFIX}..."
START_MS=$(now_ms)
# The high-level `aws s3 ls` can exit 1 for an empty listing.
if ! S3_LISTING=$(AWS_EC2_METADATA_DISABLED=true aws s3api list-objects-v2 --bucket "$S3_BUCKET" \
    --prefix "${S3_KEY_PREFIX}db-" --query 'Contents[].[Key]' --output text); then
    echo "# Could not list database backups under ${S3_PREFIX}." >&2
    exit 1
fi
TOTAL_MS=$(( $(now_ms) - START_MS ))
TOTAL_SEC=$(printf '%d.%03d' "$((TOTAL_MS / 1000))" "$((TOTAL_MS % 1000))")
echo "# Got listing from ${S3_PREFIX} in ${TOTAL_SEC} sec"

#
# Accept only timestamped direct children; lexical ordering selects the latest UTC name.
#
LATEST_OBJECT=$(printf '%s\n' "$S3_LISTING" | awk -v prefix="$S3_KEY_PREFIX" '
    { key=$0; if (prefix != "") {
        if (index(key, prefix) != 1) next;
        key=substr(key, length(prefix)+1)
      }
      if (key ~ /^db-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]\.gz$/) print key }
' | sort | tail -n 1)
#
# Fail before downloading when no recognized backup is available.
#
if [[ -z "$LATEST_OBJECT" ]]; then
    echo "No database backups found under ${S3_PREFIX}." >&2
    exit 1
fi

# Strip the path from the object then make a full S3 path to the object
LATEST_OBJECT="${LATEST_OBJECT##*/}"
S3_PATH="${S3_PREFIX}${LATEST_OBJECT}"

#
# Remove the temporary download on success and on any subsequent failure.
#
DATABASE_BACKUP=$(mktemp "${SEPTA_DB_PATH}.backup.XXXXXX")
trap 'rm -f "$DATABASE_BACKUP"' EXIT

echo "# Downloading database from ${S3_PATH} to ${SEPTA_DB_PATH}..."
START_MS=$(now_ms)
#
# Disable metadata to speed up restores in Docker containers.
#
AWS_EC2_METADATA_DISABLED=true aws s3 cp "$S3_PATH" "$DATABASE_BACKUP"
TOTAL_MS=$(( $(now_ms) - START_MS ))
TOTAL_SEC=$(printf '%d.%03d' "$((TOTAL_MS / 1000))" "$((TOTAL_MS % 1000))")
echo "# Downloaded ${DATABASE_BACKUP} in ${TOTAL_SEC} sec"

#
# Validate and install through the offline SQLite lifecycle helper; database users must be stopped.
#
START_MS=$(now_ms)
node ./bin/sqlite-lifecycle.mjs restore "$DATABASE_BACKUP" "$SEPTA_DB_PATH"
TOTAL_MS=$(( $(now_ms) - START_MS ))
TOTAL_SEC=$(printf '%d.%03d' "$((TOTAL_MS / 1000))" "$((TOTAL_MS % 1000))")
echo "# Validated and restored database in ${TOTAL_SEC} sec"

echo "# OK: Database restored from ${S3_PATH}"
