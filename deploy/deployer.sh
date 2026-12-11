#!/bin/sh
# Finy sur Celestia : déploiement, À LANCER DEPUIS LE MAC à la racine du dépôt :  sh deploy/deployer.sh
# Envoie l'app et le serveur sur Celestia (hôte ssh « pronoti »), redémarre le service et vérifie /health.
# Variables possibles : FINY_HOST (défaut pronoti), FINY_PORT (défaut 3200).
set -eu
cd "$(dirname "$0")/.."
HOST=${FINY_HOST:-pronoti}
PORT=${FINY_PORT:-3200}
TMP=/tmp/finy-deploy

app=$(sed -n "s/^  var APP_VERSION = \([0-9][0-9]*\);.*/\1/p" app.js)
sha=$(git rev-parse --short HEAD 2>/dev/null || echo inconnu)
dirty=""
git diff --quiet HEAD 2>/dev/null || dirty="-modifie"
VERSION="V0.$app ($sha$dirty, $(date -u +%Y-%m-%dT%H:%MZ))"
echo "Déploiement de Finy $VERSION sur $HOST…"

# Ce qui part sur le serveur : l'app, le serveur Node et les fichiers d'installation. Rien d'autre.
rsync -a --delete --exclude '.DS_Store' \
  index.html styles.css core.js app.js sw.js manifest.webmanifest icons vendor server deploy \
  "$HOST:$TMP/"
printf '%s\n' "$VERSION" | ssh "$HOST" "cat > $TMP/VERSION"

ssh -t "$HOST" "set -e
  sudo rsync -a --delete --chown=root:root --chmod=D755,F644 \
    $TMP/index.html $TMP/styles.css $TMP/core.js $TMP/app.js $TMP/sw.js $TMP/manifest.webmanifest $TMP/icons $TMP/vendor /opt/finy/app/
  sudo rsync -a --delete --chown=root:root --chmod=D755,F644 $TMP/server/ /opt/finy/server/
  sudo install -o root -g root -m 644 $TMP/VERSION /opt/finy/VERSION
  if ! sudo cmp -s $TMP/deploy/finy.service /etc/systemd/system/finy.service; then
    sudo install -o root -g root -m 644 $TMP/deploy/finy.service /etc/systemd/system/finy.service
    sudo systemctl daemon-reload
  fi
  sudo systemctl restart finy.service
  sleep 2
  systemctl is-active --quiet finy.service || { sudo journalctl -u finy -n 30 --no-pager; exit 1; }
  curl -fsS http://127.0.0.1:$PORT/health; echo
  rm -rf $TMP"
echo "Finy $VERSION est en ligne."
