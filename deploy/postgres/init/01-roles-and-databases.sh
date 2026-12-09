#!/usr/bin/env bash
# Runs once, when the data directory is first created (docker-entrypoint-initdb.d).
# Roles (PRD §28 "restricted credentials"):
#   quranclass_owner  owns the schema; used only by migrations (migrate.env)
#   quranclass_app    the API and worker: read and write data, no DDL
#   keycloak          owns the keycloak database
#   monitoring        postgres-exporter (pg_monitor)
# Passwords come from deploy/env/postgres.env and are passed as psql
# variables, so quotes in them cannot break the SQL.
set -euo pipefail

: "${APP_OWNER_PASSWORD:?set APP_OWNER_PASSWORD in postgres.env}"
: "${APP_RUNTIME_PASSWORD:?set APP_RUNTIME_PASSWORD in postgres.env}"
: "${KEYCLOAK_DB_PASSWORD:?set KEYCLOAK_DB_PASSWORD in postgres.env}"
: "${MONITORING_DB_PASSWORD:?set MONITORING_DB_PASSWORD in postgres.env}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_pw="$APP_OWNER_PASSWORD" \
  -v app_pw="$APP_RUNTIME_PASSWORD" \
  -v keycloak_pw="$KEYCLOAK_DB_PASSWORD" \
  -v monitoring_pw="$MONITORING_DB_PASSWORD" <<'SQL'
CREATE ROLE quranclass_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE quranclass_app LOGIN PASSWORD :'app_pw';
CREATE ROLE keycloak LOGIN PASSWORD :'keycloak_pw';
CREATE ROLE monitoring LOGIN PASSWORD :'monitoring_pw';
GRANT pg_monitor TO monitoring;

CREATE DATABASE quranclass OWNER quranclass_owner;
CREATE DATABASE keycloak OWNER keycloak;
REVOKE ALL ON DATABASE quranclass FROM PUBLIC;
REVOKE ALL ON DATABASE keycloak FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE quranclass TO quranclass_app;
GRANT CONNECT ON DATABASE quranclass TO monitoring;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname quranclass <<'SQL'
ALTER SCHEMA public OWNER TO quranclass_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO quranclass_app;

-- Everything migrations create later is usable by the API, but only as data.
ALTER DEFAULT PRIVILEGES FOR ROLE quranclass_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quranclass_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quranclass_owner IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO quranclass_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quranclass_owner IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO quranclass_app;

CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SQL
