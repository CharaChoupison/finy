# Finy sur Celestia

Finy est servie par un petit serveur Node (`server/server.js`, sans dépendance) sur le serveur Celestia,
et n'est accessible que depuis le tailnet (Mac, iPhone) grâce à `tailscale serve`.

| Élément | Valeur |
| --- | --- |
| Service systemd | `finy.service` (unité : `deploy/finy.service`) |
| Utilisateur | `finy` (système, sans shell) |
| Code | `/opt/finy/app` (l'app), `/opt/finy/server` (le serveur) |
| Version déployée | `/opt/finy/VERSION` (aussi renvoyée par `/health`) |
| Données | `/var/lib/finy` (vide tant que la synchro n'existe pas) |
| Secrets | `/etc/finy/env` (droits 640, jamais dans git) |
| Écoute | `127.0.0.1:3200` uniquement |
| Exposition | `tailscale serve` → `https://<celestia>.<tailnet>.ts.net` |
| Sonde de santé | `GET http://127.0.0.1:3200/health` → `{"ok":true,"version":…}` |

Le serveur ne sert que les fichiers de l'app (`index.html`, `styles.css`, `app.js`, `sw.js`,
`manifest.webmanifest`, `icons/`, `vendor/`) : ni `server/`, ni `deploy/`, ni `push-server/`.

## Première installation (une seule fois)

1. Depuis le Mac, envoie les fichiers (le script échouera au redémarrage la première fois, c'est normal) :
   `sh deploy/deployer.sh`
2. Sur le serveur : `sudo sh /tmp/finy-deploy/deploy/installer.sh`
3. Depuis le Mac, relance `sh deploy/deployer.sh` : il démarre le service et affiche `/health`.
4. Sur le serveur, vérifie ce qui est déjà exposé (`tailscale serve status`), puis expose Finy sur un port
   HTTPS libre du tailnet, par exemple : `sudo tailscale serve --bg --https=443 http://127.0.0.1:3200`

## Mettre à jour

`sh scripts/bump-version.sh` si `app.js` ou `styles.css` ont changé, puis `sh deploy/deployer.sh`.

## Vérifier

```sh
systemctl status finy
journalctl -u finy -n 50
curl http://127.0.0.1:3200/health
```
