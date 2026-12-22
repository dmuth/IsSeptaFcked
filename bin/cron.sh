#!/bin/bash
#
# Run our regularly recurring scripts
#

# Errors are fatal
set -e 

# Change to the parent directory
pushd $(dirname $0)/.. > /dev/null

# Load environment variables and make them exportable
if test "${SEPTA_DB_PATH}" == ""
then
    echo "# Looks like we don't have an env, try loading it from env..."
    set -a
    source ./env
    set +a
fi

SLEEP=60
INTERVAL_BACKUP=${SEPTA_BACKUP_INTERVAL:-300}

# Check the digits before arithmetic, then check for integer overflow.
if ! [[ $INTERVAL_BACKUP =~ ^[1-9][0-9]*$ ]] ||
    [[ $((INTERVAL_BACKUP)) != "$INTERVAL_BACKUP" ]]
then
    echo "# SEPTA_BACKUP_INTERVAL must be a positive integer in seconds within Bash's integer range (no leading zeros)" >&2
    exit 1
fi

if (( INTERVAL_BACKUP < SLEEP )); then
    SLEEP=$INTERVAL_BACKUP
fi

# Backups wait for the configured interval unless an immediate backup was requested.
LAST_BACKUP=${SECONDS}
BACKUP_IMMEDIATE=${SEPTA_BACKUP_IMMEDIATE}

#
# Main loop for all of our tasks
#
while true
do

    AGO=$(($SECONDS - $LAST_BACKUP))
    if [[ -n $BACKUP_IMMEDIATE ]]; then
        echo "# SEPTA_BACKUP_IMMEDIATE is set, running backup immediately"
        AGO=$INTERVAL_BACKUP
        BACKUP_IMMEDIATE=
    fi
    if (( AGO >= INTERVAL_BACKUP )); then
        echo "# Last backup was ${AGO} seconds ago, running backup..."
        LAST_BACKUP=$SECONDS
        ./bin/backup-db.sh 2>&1 || true
    else
        NEXT=$(($INTERVAL_BACKUP - $AGO))
        echo "# Last backup was ${AGO} seconds ago, next in ${NEXT} secs, skipping backup..."
    fi

    echo "# Sleeping for ${SLEEP} seconds..."
    sleep ${SLEEP}

done
