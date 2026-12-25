#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
server="jeroen@192.168.178.10"
app_root="/home/jeroen/apps/houdboek"
ssh_options=(-o BatchMode=yes -o StrictHostKeyChecking=yes)

cd "$root"
if ! mkdir .houdboek-deploy; then
  echo "Tijdelijke map .houdboek-deploy bestaat al of kon niet worden gemaakt." >&2
  exit 1
fi
trap 'rm -rf -- .houdboek-deploy' EXIT
npm run build -- --outDir .houdboek-deploy

if ! ssh "${ssh_options[@]}" "$server" 'mkdir "$HOME/apps/houdboek/.deploy-lock"'; then
  echo "Deploy vergrendeld: controleer of er al een deploy actief is." >&2
  exit 1
fi
cleanup() {
  status=$?
  trap - EXIT
  if ! ssh "${ssh_options[@]}" "$server" 'rmdir "$HOME/apps/houdboek/.deploy-lock"'; then
    echo "De deployvergrendeling kon niet worden verwijderd." >&2
    status=1
  fi
  rm -rf -- .houdboek-deploy
  exit "$status"
}
trap cleanup EXIT

release="$(ssh "${ssh_options[@]}" "$server" \
  'mkdir -p "$HOME/apps/houdboek/releases" && mktemp -d "$HOME/apps/houdboek/releases/release-XXXXXXXXXX"')"
ssh "${ssh_options[@]}" "$server" "mkdir -p '$release/server' '$release/src' '$release/scripts'"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  package.json package-lock.json "$server:$release/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  server/package.json server/index.js server/db.js server/accounts.js server/sourceLinks.js server/fiscalYearClosing.js \
  "$server:$release/server/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  src/invoiceNumber.mjs "$server:$release/src/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  scripts/prune-piserver-releases.cjs "$server:$release/scripts/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  .houdboek-deploy/ "$server:$release/dist/"

ssh "${ssh_options[@]}" "$server" bash -s -- "$release" "$app_root" <<'REMOTE'
set -euo pipefail
release="$1"
app_root="$2"
release_id="${release##*/}"
export PATH="/opt/houdboek/node/bin:$PATH"

test -r "$release/package-lock.json"
sudo -A test -r /etc/houdboek/api.env
cd "$release"
npm ci --omit=dev

sudo -A install -d -m 755 /var/www/houdboek/releases
sudo -A cp -a "$release/dist" "/var/www/houdboek/releases/$release_id"
previous="$(readlink "$app_root/current" || true)"
rollback_api() {
  if [ -n "$previous" ]; then
    ln -s "$previous" "$app_root/current.new"
    mv -Tf "$app_root/current.new" "$app_root/current"
    sudo -A systemctl restart houdboek-api
  else
    sudo -A systemctl stop houdboek-api
    rm -f "$app_root/current"
  fi
}
ln -s "$release" "$app_root/current.new"
mv -Tf "$app_root/current.new" "$app_root/current"
if ! sudo -A systemctl restart houdboek-api || \
   ! curl --retry 5 --retry-connrefused --retry-delay 1 -fs http://127.0.0.1:3001/api/status > /dev/null; then
  rollback_api
  echo "API-start mislukt; de webversie is niet gewijzigd." >&2
  exit 1
fi

if ! sudo -A ln -s "/var/www/houdboek/releases/$release_id" /var/www/houdboek/current.new; then
  rollback_api
  echo "Webversie voorbereiden mislukt; de API is teruggezet." >&2
  exit 1
fi
if ! sudo -A mv -Tf /var/www/houdboek/current.new /var/www/houdboek/current; then
  sudo -A rm -f /var/www/houdboek/current.new
  rollback_api
  echo "Webversie activeren mislukt; de API is teruggezet." >&2
  exit 1
fi
if ! sudo -A /opt/houdboek/node/bin/node "$release/scripts/prune-piserver-releases.cjs" "$release" "$previous"; then
  echo "De nieuwe versie is actief, maar oude releases konden niet worden opgeruimd." >&2
  exit 1
fi
printf 'Deploy gereed: %s\n' "$release_id"
REMOTE
