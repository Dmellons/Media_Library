#!/usr/bin/env bash
# Installs PostgreSQL on this machine and creates the Media Library database.
#
#   sudo bash scripts/setup-postgres.sh
#
# Safe to run again: it skips whatever already exists. The role's password is
# read from DATABASE_URL in .env, so the app and the database always agree.
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ $EUID -ne 0 ]]; then
    echo "Run with sudo: sudo bash scripts/setup-postgres.sh" >&2
    exit 1
fi

url=$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2-)
if [[ ! $url =~ ^postgres(ql)?://([^:]+):([^@]+)@([^:/]+):([0-9]+)/([A-Za-z0-9_]+)$ ]]; then
    echo "Could not read DATABASE_URL from .env" >&2
    exit 1
fi
role=${BASH_REMATCH[2]} password=${BASH_REMATCH[3]} dbname=${BASH_REMATCH[6]}

if ! command -v pg_ctlcluster >/dev/null; then
    echo "Installing PostgreSQL..."
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql
fi

systemctl enable --now postgresql

as_postgres() { sudo -u postgres psql -v ON_ERROR_STOP=1 -qtAX "$@"; }

if [[ $(as_postgres -c "select 1 from pg_roles where rolname = '$role'") != 1 ]]; then
    as_postgres -c "create role \"$role\" login password '$password'"
    echo "Created role $role"
else
    as_postgres -c "alter role \"$role\" password '$password'"
    echo "Role $role already exists; password synced with .env"
fi

if [[ $(as_postgres -c "select 1 from pg_database where datname = '$dbname'") != 1 ]]; then
    as_postgres -c "create database \"$dbname\" owner \"$role\""
    echo "Created database $dbname"
else
    echo "Database $dbname already exists"
fi

# The server listens on localhost only by default, which is what we want.
echo
echo "Done. PostgreSQL $(as_postgres -c 'show server_version') is running; listening on: $(as_postgres -c 'show listen_addresses')"
