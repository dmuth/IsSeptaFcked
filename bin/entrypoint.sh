#!/bin/sh

# Errors are fatal
set -e

if test "$1"
then
	echo "# "
	echo "# Argument specified! Executing command: $@"
	echo "# "
    echo "# You are currently in directory $(pwd)"
    echo "# "
    echo "# If you are in prod, make sure you're in /app"
    echo "# If you're in dev, make sure you're in /mnt and mounted the code directory."
    echo "# "
    echo "# "
	echo "# Run 'npm start' to start the website."
	echo "# "
	exec $@
fi

if [ -z "${SEPTA_NO_RESTORE_AT_STARTUP:-}" ]; then
    if [ -z "${SEPTA_BACKUPS_S3_PREFIX:-}" ]; then
        echo "SEPTA_BACKUPS_S3_PREFIX must be set to restore the SQLite database." >&2
        exit 1
    fi
    echo "# Restoring database, run with SEPTA_NO_RESTORE_AT_STARTUP=1 to disable this..."
    ./bin/restore-db.sh
fi

if [ -n "${SEPTA_BACKUPS_S3_PREFIX:-}" ]; then
    /app/bin/cron.sh &
fi

echo "# "
echo "# Running 'node ./web.mjs'"
echo "# "
exec node ./web.mjs
