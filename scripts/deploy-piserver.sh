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
  server/package.json server/index.js server/db.js server/accounts.js server/sourceLinks.js server/fiscalYearClosing.js server/invoiceMail.js server/invoicePdf.js \
  "$server:$release/server/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  src/invoiceNumber.mjs src/salesAccounts.mjs src/invoiceAmounts.mjs src/invoiceTemplate.mjs src/invoiceAttachments.mjs "$server:$release/src/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  scripts/prune-piserver-releases.cjs "$server:$release/scripts/"
rsync -a -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes" \
  .houdboek-deploy/ "$server:$release/dist/"

ssh "${ssh_options[@]}" "$server" "umask 077; cat > '$release/scripts/activate-release.sh'" << 'REMOTE'
set -euo pipefail
release="$1"
app_root="$2"
release_id="${release##*/}"
export PATH="/opt/houdboek/node/bin:$PATH"
trap 'rm -f -- "$release/scripts/activate-release.sh"' EXIT

test -r "$release/package-lock.json"
sudo test -r /etc/houdboek/api.env
cd "$release"
npm ci --omit=dev

sudo install -d -m 755 /var/www/houdboek/releases
sudo cp -a "$release/dist" "/var/www/houdboek/releases/$release_id"
previous="$(readlink "$app_root/current" || true)"
rollback_api() {
  if [ -n "$previous" ]; then
    ln -s "$previous" "$app_root/current.new"
    mv -Tf "$app_root/current.new" "$app_root/current"
    sudo systemctl restart houdboek-api
  else
    sudo systemctl stop houdboek-api
    rm -f "$app_root/current"
  fi
}
ln -s "$release" "$app_root/current.new"
mv -Tf "$app_root/current.new" "$app_root/current"
if ! sudo systemctl restart houdboek-api || \
   ! curl --retry 5 --retry-connrefused --retry-delay 1 -fs http://127.0.0.1:3001/api/status > /dev/null; then
  rollback_api
  echo "API-start mislukt; de webversie is niet gewijzigd." >&2
  exit 1
fi

if ! sudo ln -s "/var/www/houdboek/releases/$release_id" /var/www/houdboek/current.new; then
  rollback_api
  echo "Webversie voorbereiden mislukt; de API is teruggezet." >&2
  exit 1
fi
if ! sudo mv -Tf /var/www/houdboek/current.new /var/www/houdboek/current; then
  sudo rm -f /var/www/houdboek/current.new
  rollback_api
  echo "Webversie activeren mislukt; de API is teruggezet." >&2
  exit 1
fi
if ! sudo /opt/houdboek/node/bin/node "$release/scripts/prune-piserver-releases.cjs" "$release" "$previous"; then
  echo "De nieuwe versie is actief, maar oude releases konden niet worden opgeruimd." >&2
  exit 1
fi
printf 'Deploy gereed: %s\n' "$release_id"
REMOTE
ssh "${ssh_options[@]}" -tt "$server" \
  "bash '$release/scripts/activate-release.sh' '$release' '$app_root'" < /dev/tty
