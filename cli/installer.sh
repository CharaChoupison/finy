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

# Rend « finy » disponible dans tous les nouveaux terminaux (zsh lit ~/.zprofile et ~/.zshrc).
# Ne rajoute la ligne que si elle n'y est pas déjà.
LINE="export PATH=\"$BIN:\$PATH\""
for rc in "$HOME/.zprofile" "$HOME/.zshrc"; do
  if ! grep -qsF "$BIN" "$rc"; then
    printf '\n# Commande finy (Finy en ligne de commande)\n%s\n' "$LINE" >> "$rc"
    echo "Ajouté au PATH dans $rc"
  fi
done
case ":$PATH:" in
  *":$BIN:"*) ;;
  *) echo "Ouvre un NOUVEAU terminal (ou lance : source ~/.zshrc) pour que la commande finy soit trouvée." ;;
esac
