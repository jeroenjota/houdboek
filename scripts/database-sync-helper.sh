#!/usr/bin/env bash
set -euo pipefail
umask 077

if (($# != 3)); then
  echo "Gebruik: database-sync-helper.sh ACTIE OMGEVING APPMAP" >&2
  exit 1
fi
action="$1"
environment="$2"
root="$3"
if [[ "$environment" != production && "$environment" != development ]]; then
  echo "Onbekende databaseomgeving: $environment" >&2
  exit 1
fi
work="$(mktemp -d)"
trap 'rm -f -- "$work/client.cnf" "$work/endpoint"; rmdir -- "$work"' EXIT

if [[ "$environment" == production ]]; then
  env_file=/etc/houdboek/api.env
  node=/opt/houdboek/node/bin/node
  modules="$root/current/node_modules"
  backup_dir=/var/lib/houdboek/db-backups
else
  env_file="$root/.env"
  node=node
  modules="$root/node_modules"
  backup_dir="$HOME/.local/share/houdboek/db-backups"
fi

[[ -r "$env_file" ]] || {
  echo "Databaseconfiguratie niet leesbaar: $env_file" >&2
  exit 1
}
if [[ "$environment" == production ]]; then
  required=(mariadb mariadb-dump)
else
  required=(docker base64)
fi
for command in "${required[@]}"; do
  if ! command -v "$command" > /dev/null; then
    echo "Vereist programma ontbreekt: $command" >&2
    exit 1
  fi
done

# Use the same dotenv parser as the application, without placing passwords in arguments.
db="$(
  NODE_PATH="$modules" "$node" - "$env_file" "$work/client.cnf" "$work/endpoint" "$environment" << 'NODE'
const fs = require("node:fs");
const dotenv = require("dotenv");
const env = dotenv.parse(fs.readFileSync(process.argv[2]));
const db = env.DB_NAME || "houdboek";
const host = env.DB_HOST || "127.0.0.1";
if (!/^[a-zA-Z0-9_]+$/.test(db)) throw new Error("Ongeldige databasenaam");
if (!env.DB_SOCKET && !["127.0.0.1", "localhost", "::1"].includes(host)) {
  throw new Error("De database moet lokaal op de betreffende machine draaien");
}
if (!env.DB_USER) throw new Error("DB_USER ontbreekt");
const port = env.DB_PORT || "3306";
if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
  throw new Error("Ongeldige databasepoort");
}
if (process.argv[5] === "development") {
  if (env.DB_SOCKET) throw new Error("Een lokale Docker-database vereist DB_HOST en DB_PORT, geen DB_SOCKET");
  fs.writeFileSync(process.argv[4], `${host} ${Number(port)}\n`, { mode: 0o600 });
}
const quote = (value) => {
  if (/[\r\n\0]/.test(value)) throw new Error("Ongeldige databaseconfiguratie");
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
};
const options = {
  user: env.DB_USER,
  password: env.DB_PASSWORD || "",
  ...(env.DB_SOCKET ? { socket: env.DB_SOCKET } : {
    host: process.argv[5] === "development" ? "127.0.0.1" : host,
    port: process.argv[5] === "development" ? "3306" : port,
  }),
};
fs.writeFileSync(process.argv[3], `[client]\n${Object.entries(options)
  .map(([key, value]) => `${key}=${quote(value)}`).join("\n")}\n`, { mode: 0o600 });
process.stdout.write(db);
NODE
)"

if [[ "$environment" == development ]]; then
  container="${HOUDBOEK_DB_CONTAINER:-mariadb}"
  if [[ ! "$container" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]]; then
    echo "Ongeldige naam voor de MariaDB-container." >&2
    exit 1
  fi
  docker_host="${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$(docker context show)")}"
  if [[ "$docker_host" != unix://* ]]; then
    echo "De Docker-daemon moet lokaal via een Unix-socket bereikbaar zijn." >&2
    exit 1
  fi
  read -r host port < "$work/endpoint"
  published="$(docker port "$container" 3306/tcp)"
  if [[ "$host" == ::1 ]]; then
    pattern="^(\[::\]|\[::1\]):$port$"
  else
    pattern="^(0\.0\.0\.0|127\.0\.0\.1):$port$"
  fi
  if ! grep -Eq "$pattern" <<< "$published"; then
    echo "Docker-container $container publiceert poort 3306 niet op $host:$port." >&2
    exit 1
  fi
fi

run_database_command() {
  if [[ "$environment" == production ]]; then
    local command="$1"
    shift
    "$command" "--defaults-file=$work/client.cnf" "$@"
  else
    {
      base64 < "$work/client.cnf" | tr -d '\n'
      printf '\n'
      cat
    } | docker exec -i "$container" sh -c '
      set -eu
      umask 077
      config="$(mktemp)"
      trap '\''rm -f -- "$config"'\'' EXIT
      IFS= read -r encoded
      printf "%s" "$encoded" | base64 -d > "$config"
      command="$1"
      shift
      "$command" "--defaults-file=$config" "$@"
    ' sh "$@"
  fi
}

database_encoding() {
  local encoding charset collation
  encoding="$(run_database_command mariadb --batch --skip-column-names -e \
    "SELECT DEFAULT_CHARACTER_SET_NAME, DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = '$db'" < /dev/null)" || return 1
  read -r charset collation <<< "$encoding"
  if [[ ! "$charset" =~ ^[a-zA-Z0-9_]+$ || ! "$collation" =~ ^[a-zA-Z0-9_]+$ ]]; then
    echo "Database $db bestaat niet of heeft een ongeldige tekenset." >&2
    return 1
  fi
  printf '%s %s' "$charset" "$collation"
}

make_dump() {
  local encoding
  encoding="$(database_encoding)" || return 1
  printf '%s %s\n' '-- HOUDBOEK_ENCODING' "$encoding"
  run_database_command mariadb-dump --single-transaction --quick --routines --events \
    --triggers --hex-blob --default-character-set=utf8mb4 "$db" < /dev/null
}

case "$action" in
  check)
    database_encoding > /dev/null
    ;;
  dump)
    make_dump
    ;;
  backup)
    mkdir -p -- "$backup_dir"
    chmod 700 -- "$backup_dir"
    temp="$(mktemp "$backup_dir/.backup-XXXXXXXX")"
    if ! make_dump > "$temp"; then
      rm -f -- "$temp"
      exit 1
    fi
    backup="$backup_dir/backup-$(date -u +%Y%m%dT%H%M%S%N)-${temp##*-}.sql"
    mv -- "$temp" "$backup"
    echo "Back-up gemaakt: $backup" >&2
    names="$(find "$backup_dir" -maxdepth 1 -type f -name 'backup-*.sql' -printf '%f\n' | LC_ALL=C sort -r)"
    count=0
    while IFS= read -r name; do
      [[ -n "$name" ]] || continue
      count=$((count + 1))
      if ((count > 3)); then rm -- "$backup_dir/$name"; fi
    done <<< "$names"
    ;;
  restore)
    IFS=' ' read -r marker label charset collation
    if [[ "$marker" != -- || "$label" != HOUDBOEK_ENCODING ||
      ! "$charset" =~ ^[a-zA-Z0-9_]+$ || ! "$collation" =~ ^[a-zA-Z0-9_]+$ ]]; then
      echo "Ongeldige database-export; de doeldatabase is niet gewijzigd." >&2
      exit 1
    fi
    run_database_command mariadb -e "CREATE DATABASE IF NOT EXISTS \`$db\`" < /dev/null
    run_database_command mariadb -e "DROP DATABASE \`$db\`; CREATE DATABASE \`$db\` CHARACTER SET $charset COLLATE $collation" < /dev/null
    run_database_command mariadb "$db"
    ;;
  *)
    echo "Onbekende databaseactie: $action" >&2
    exit 1
    ;;
esac
