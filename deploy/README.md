# Finy sur Celestia

Finy est servie par un petit serveur Node (`server/server.js`, sans dépendance) sur le serveur Celestia,
et n'est accessible que depuis le tailnet (Mac, iPhone) grâce à `tailscale serve`.

| Élément | Valeur |
| --- | --- |
| Service systemd | `finy.service` (unité : `deploy/finy.service`) |
| Utilisateur | `finy` (système, sans shell) |
| Code | `/opt/finy/app` (l'app), `/opt/finy/server` (le serveur) |
| Version déployée | `/opt/finy/VERSION` (aussi renvoyée par `/health`) |
| Données | `/var/lib/finy/finy.db` (SQLite, base de synchro) |
| Sauvegardes | `/var/lib/finy/sync-backups/finy-AAAA-MM-JJ.db` (`VACUUM INTO`, une par jour, 7 gardées) |
| Secrets | `/etc/finy/env` : `FINY_SYNC_TOKEN` (droits 640, jamais dans git) |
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

## Activer la synchro (une seule fois)

Sur le serveur, crée le code de synchronisation (64 caractères), sans l'afficher dans le terminal, puis redémarre :

```sh
sudo sh -c 'umask 027; printf "FINY_SYNC_TOKEN=%s\n" "$(openssl rand -hex 32)" >> /etc/finy/env'
sudo chgrp finy /etc/finy/env
sudo systemctl restart finy
```

Pour le recopier dans Finy (Réglages › Synchronisation) : `sudo cat /etc/finy/env`, de préférence vers ton gestionnaire de mots de passe.
Sans code, `/api/sync` répond 503 et l'app reste locale.

## API de synchro

- `GET /api/sync` → `{ rev, data, updated }` (`data` vaut `null` tant que rien n'a été envoyé)
- `PUT /api/sync` avec `{ baseRev, data }` → `{ rev }`, ou 409 avec la version à jour si `baseRev` n'est plus la dernière
- En-tête `Authorization: Bearer <code>` obligatoire ; 20 codes faux par quart d'heure au plus.

## Mettre à jour

`sh scripts/bump-version.sh` si `app.js` ou `styles.css` ont changé, puis `sh deploy/deployer.sh`.

## Vérifier

```sh
systemctl status finy
journalctl -u finy -n 50
curl http://127.0.0.1:3200/health
```
