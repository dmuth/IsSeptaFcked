#!/bin/bash

# Errors are fatal
set -e

# Change to parent directory
pushd "$(dirname "$0")/.." > /dev/null

echo "# Local environment detected, loading env file"
set -a
source ./env
set +a

npm start
