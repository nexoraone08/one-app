#!/bin/bash
set -euo pipefail
NAME=${1:?usage: restore.sh <name>}; cd /app/.emergent/testing/db_snapshot
MONGO_URL="mongodb://localhost:27017"; DB_NAME="app"
[ -f "$NAME.archive.gz" ] || { echo "no snapshot $NAME" >&2; exit 1; }
sudo supervisorctl stop backend
mongosh "$MONGO_URL" --quiet --eval "db.getSiblingDB('$DB_NAME').dropDatabase()"
mongorestore --quiet --gzip --uri "$MONGO_URL" --archive="$NAME.archive.gz" --nsInclude="$DB_NAME.*"
sudo supervisorctl start backend
echo "RESTORED $NAME"
