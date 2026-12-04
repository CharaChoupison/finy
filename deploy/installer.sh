#!/bin/sh
# Finy sur Celestia : installation initiale (une seule fois), À LANCER SUR LE SERVEUR avec sudo,
# depuis le dossier envoyé par deployer.sh :  sudo sh /tmp/finy-deploy/deploy/installer.sh
# Crée l'utilisateur, les dossiers et l'unité systemd. Ne touche ni à Caddy, ni au pare-feu, ni à tailscale.
# Peut être relancé sans risque : il ne refait que ce qui manque.
set -eu
SRC=$(cd "$(dirname "$0")/.." && pwd)

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js est introuvable : installe-le avant (version 22 ou plus)." >&2
  exit 1
fi

id finy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/finy --shell /usr/sbin/nologin finy
install -d -o root -g root -m 755 /opt/finy /opt/finy/app /opt/finy/server
install -d -o finy -g finy -m 700 /var/lib/finy
install -d -o root -g finy -m 750 /etc/finy
[ -f /etc/finy/env ] || install -o root -g finy -m 640 /dev/null /etc/finy/env

install -o root -g root -m 644 "$SRC/deploy/finy.service" /etc/systemd/system/finy.service
systemctl daemon-reload
systemctl enable finy.service
echo "Installation prête. Lance maintenant deployer.sh depuis le Mac pour envoyer l'app et démarrer le service."
