#!/bin/bash
set -euo pipefail
NAME=${1:?usage: snapshot.sh <name>}; cd /app/.emergent/testing/db_snapshot
MONGO_URL="mongodb://localhost:27017"; DB_NAME="app"
mongodump --quiet --gzip --uri "$MONGO_URL" --db "$DB_NAME" --archive="$NAME.archive.gz.tmp"
mv "$NAME.archive.gz.tmp" "$NAME.archive.gz"
echo "SNAPSHOT $NAME"
