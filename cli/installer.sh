#!/bin/sh
# Installe la commande « finy » sur ton Mac (un lien vers ce dépôt, rien n'est copié) :  sh cli/installer.sh
# Ensuite : finy config --url https://<celestia>.<tailnet>.ts.net:8444   puis   finy config --code
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
BIN=${FINY_BIN_DIR:-$HOME/.local/bin}

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js est introuvable : installe-le avant (version 18 ou plus, par ex. « brew install node »)." >&2
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 18 ]; then
  echo "Node.js $major est trop ancien : il faut la version 18 ou plus." >&2
  exit 1
fi

chmod +x "$DIR/finy.js"
mkdir -p "$BIN"
ln -sf "$DIR/finy.js" "$BIN/finy"
echo "finy est installée dans $BIN/finy"
case ":$PATH:" in
  *":$BIN:"*) ;;
  *) echo "Ajoute $BIN à ton PATH, par ex. :  echo 'export PATH=\"$BIN:\$PATH\"' >> ~/.zshrc && source ~/.zshrc" ;;
esac
