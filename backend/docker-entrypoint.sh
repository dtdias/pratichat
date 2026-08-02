#!/bin/sh
set -eu

npm run db:migrate

exec node dist/server.js
