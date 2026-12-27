#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
server="jeroen@192.168.178.10"
app_root="/home/jeroen/apps/houdboek"
ssh_options=(-o BatchMode=yes -o StrictHostKeyChecking=yes)
helper="$root/scripts/database-sync-helper.sh"

case "${1:-}" in
  naar-productie)
    destination=production
    label=PRODUCTIE
    ;;
  naar-development)
    destination=development
    label=DEVELOPMENT
    ;;
  *)
    echo "Gebruik: bash scripts/sync-piserver-database.sh {naar-productie|naar-development}" >&2
    exit 1
    ;;
esac
if (($# != 1)); then
  echo "Geef precies één richting op." >&2
  exit 1
fi

echo "De volledige database van $label wordt vervangen."
echo "Stop eerst de ontwikkel-API en alle andere schrijvers op beide databases."
echo "De productie-API wordt tijdens de synchronisatie tijdelijk gestopt."
read -r -p "Typ 'OVERSCHRIJF $label' om door te gaan: " confirmation < /dev/tty
if [[ "$confirmation" != "OVERSCHRIJF $label" ]]; then
  echo "Afgebroken; er is niets gewijzigd." >&2
  exit 1
fi

mkdir -p -- "$HOME/.cache/houdboek"
chmod 700 -- "$HOME/.cache/houdboek"
exec 9> "$HOME/.cache/houdboek/database-sync.lock"
if ! flock -n 9; then
  echo "Een databasesynchronisatie is al actief." >&2
  exit 1
fi

work="$(mktemp -d)"
remote_work=""
locked=0
stopped=0
production_incomplete=0
development_incomplete=0
cleanup() {
  local status=$?
  trap - EXIT
  if ((stopped)); then
    if ((production_incomplete)); then
      echo "Productie kan onvolledig zijn; de API blijft gestopt. Herstel eerst de back-up." >&2
    elif ! ssh "${ssh_options[@]}" -tt "$server" \
      'sudo systemctl start houdboek-api && curl --retry 5 --retry-connrefused --retry-delay 1 -fs http://127.0.0.1:3001/api/status > /dev/null' < /dev/tty; then
      echo "De productie-API kon niet opnieuw worden gestart." >&2
      status=1
    fi
  fi
  if ((development_incomplete)); then
    echo "Development kan onvolledig zijn; herstel eerst de back-up voordat je de API start." >&2
  fi
  if [[ -n "$remote_work" ]] \
    && ! ssh "${ssh_options[@]}" "$server" "rm -f -- '$remote_work/helper.sh' '$remote_work/source.sql' && rmdir -- '$remote_work'"; then
    echo "De tijdelijke map op productie kon niet worden verwijderd: $remote_work" >&2
    status=1
  fi
  if ((locked)); then
    if ((production_incomplete)); then
      echo "De deployvergrendeling blijft staan tot na herstel van productie." >&2
    elif ! ssh "${ssh_options[@]}" "$server" "rmdir '$app_root/.deploy-lock'"; then
      echo "De deployvergrendeling kon niet worden verwijderd." >&2
      status=1
    fi
  fi
  rm -f -- "$work/source.sql"
  rmdir -- "$work"
  if ((status == 0)); then echo "Database naar $label overgezet."; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

bash "$helper" check development "$root"
ssh "${ssh_options[@]}" -tt "$server" 'sudo -v' < /dev/tty
if ! ssh "${ssh_options[@]}" "$server" "mkdir '$app_root/.deploy-lock'"; then
  echo "Deploy of databasesynchronisatie is al actief, of de vergrendeling is niet beschikbaar." >&2
  exit 1
fi
locked=1
remote_path="$(ssh "${ssh_options[@]}" "$server" "umask 077; mktemp -d '$app_root/.database-sync-XXXXXXXX'")"
if [[ ! "$remote_path" =~ ^/home/jeroen/apps/houdboek/\.database-sync-[a-zA-Z0-9]{8}$ ]]; then
  echo "Ongeldig pad voor tijdelijke productiebestanden." >&2
  exit 1
fi
remote_work="$remote_path"
ssh "${ssh_options[@]}" "$server" "cat > '$remote_work/helper.sh'" < "$helper"

remote() {
  local command="sudo bash '$remote_work/helper.sh' '$1' production '$app_root'"
  case "$1" in
    dump) command="umask 077; $command > '$remote_work/source.sql'" ;;
    restore) command="$command < '$remote_work/source.sql'" ;;
  esac
  ssh "${ssh_options[@]}" -tt "$server" "$command" < /dev/tty
}
remote check
state="$(ssh "${ssh_options[@]}" "$server" 'systemctl show --property=ActiveState --value houdboek-api')"
case "$state" in
  active)
    ssh "${ssh_options[@]}" -tt "$server" 'sudo systemctl stop houdboek-api' < /dev/tty
    stopped=1
    ;;
  inactive | failed) ;;
  *)
    echo "Onverwachte status van productie-API: $state" >&2
    exit 1
    ;;
esac

if [[ "$destination" == production ]]; then
  bash "$helper" dump development "$root" > "$work/source.sql"
  ssh "${ssh_options[@]}" "$server" "umask 077; cat > '$remote_work/source.sql'" < "$work/source.sql"
  remote backup
  production_incomplete=1
  remote restore
  production_incomplete=0
else
  remote dump
  ssh "${ssh_options[@]}" "$server" "cat '$remote_work/source.sql'" > "$work/source.sql"
  bash "$helper" backup development "$root"
  development_incomplete=1
  bash "$helper" restore development "$root" < "$work/source.sql"
  development_incomplete=0
fi
