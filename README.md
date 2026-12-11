# Finy

Web app pour savoir ce qu'il te reste chaque mois, après ton épargne et tes abonnements. Elle s'installe sur l'écran d'accueil du téléphone et marche hors ligne. Les données sont gardées sur l'appareil (stockage du navigateur) et, si tu actives la synchronisation, sur ton serveur Celestia, accessible seulement par tes appareils : rien ne part sur internet.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html` | La page, la barre d'onglets et la fenêtre qui monte du bas |
| `styles.css` | Le design (couleurs du design system Finy, thèmes clair et sombre) |
| `core.js` | Les calculs et le nettoyage des données, partagés par l'app et la commande `finy` |
| `app.js` | L'app : les 5 écrans, les rappels, la sauvegarde, la synchro |
| `manifest.webmanifest` | Nom, icône et couleurs de l'app installée |
| `sw.js` | Garde l'app disponible sans connexion, affiche les rappels reçus en arrière-plan |
| `server/` | Petit serveur Node qui sert Finy sur Celestia (voir `deploy/README.md`) |
| `deploy/` | Installation et déploiement sur Celestia |
| `cli/` | La commande `finy` : ton budget dans le terminal, pour toi et pour Claude (voir `cli/README.md`) |
| `push-server/` | Serveur de rappels facultatif (Cloudflare Workers, gratuit) : voir `push-server/README.md` |
| `icons/` | Icône de l'app (180, 192 et 512 px) |
| `vendor/pdfjs/` | [pdf.js](https://mozilla.github.io/pdf.js/) 3.11.174 (Mozilla, licence Apache 2.0), pour lire les factures et relevés en PDF |
| `tests/` | Tests des calculs, des dates et de l'import (à ouvrir dans le navigateur, voir plus bas) |
| `scripts/bump-version.sh` | Passe à la version suivante (app.js et sw.js) |

## Jour de paie

Par défaut, ton mois va du 1er au dernier jour. Si tu es payé un autre jour, touche **Salaire** sur l'accueil (ou **Réglages › Jour de paie**) : ton mois Finy commence alors ce jour-là. Payé le 28 octobre, c'est ton budget de novembre, jusqu'au 27 novembre. Ce qu'il te reste, les enveloppes, les revenus en plus, les objectifs et l'historique suivent ce mois-là. Le calendrier, lui, reste un calendrier normal.

## Budget par jour

Sous le montant principal, Finy affiche ce que tu peux dépenser **par jour** jusqu'à la fin du mois : ce qui est libre, divisé par les jours qui restent. Il baisse quand tu notes une dépense hors enveloppe, et se recalcule chaque jour.

## Enveloppes et dépenses

- **Dépense** (bouton rond ou en bas à droite) : tape le montant, choisis l'enveloppe ou **Hors enveloppe** pour un resto ou un cadeau qui ne rentre nulle part. Les montants que tu notes souvent dans une enveloppe sont proposés en raccourci.
- **Reporter le reste** : dans une enveloppe, choisis **Reste dans l'enveloppe**. Ce que tu n'as pas dépensé s'ajoute au mois suivant (pratique pour les cadeaux ou les vêtements). Un dépassement, lui, ne se reporte pas.
- **Importer un relevé** (sous « Mes enveloppes ») : Finy lit un relevé CSV ou PDF, garde les dépenses du mois en cours et propose une enveloppe pour chacune (Carrefour → Alimentation, Total → Essence…). Tu corriges si besoin : Finy retient tes choix pour la prochaine fois. Les rentrées d'argent, virements, retraits, abonnements déjà suivis et lignes déjà importées sont écartés.

## Abonnements et charges : fréquences

Un abonnement ou une charge peut être **mensuel, trimestriel, semestriel ou annuel**. Pour un trimestriel, indique un des mois où il tombe (par exemple février pour février, mai, août et novembre). En mode **Lissé**, les paiements non mensuels sont répartis sur chaque mois.

## Objectifs d'épargne

Dans **Épargne**, touche **Nouvel objectif** : un nom, le montant à atteindre, ce que tu as déjà de côté et une durée (en mois ou en ans). Finy calcule ce qu'il faut mettre de côté chaque mois, et le recalcule au fil des mois avec le temps qui reste. Pour avancer, ouvre l'objectif et mets à jour **Déjà de côté**. Les objectifs s'ajoutent à ton épargne mensuelle : leur montant est retiré de ce qu'il te reste, et ils ont leur propre ligne dans la répartition de l'accueil.

## Importer un relevé ou une facture

Dans **Abonnements**, touche **Ajouter** puis **Importer un relevé ou une facture** (ou le lien en bas de la liste).

- **Relevé bancaire en CSV** (Revolut, BNP, Caisse d'Épargne, PayPal…) : Finy repère les paiements qui reviennent chaque mois ou chaque année au même montant, et te propose une liste à cocher. Il faut au moins deux prélèvements par abonnement, donc un relevé de plusieurs mois. Si le format n'est pas reconnu, Finy te demande quelle colonne contient la date, le libellé et le montant.
- **Facture en PDF** : Finy remplit le formulaire (service, montant total, fréquence, jour) et tu vérifies avant d'ajouter. Les PDF scannés (images) ne sont pas lisibles.
- **Relevé en PDF** : lu comme un CSV, mais le sens des opérations (débit ou crédit) se perd souvent : décoche ce qui n'est pas un abonnement.

Le fichier est lu sur le téléphone et n'est jamais envoyé.

## Où Finy est en ligne

Finy est hébergée sur le serveur perso **Celestia** et n'est accessible que depuis le tailnet (Mac, iPhone, avec Tailscale allumé), à l'adresse `https://<celestia>.<tailnet>.ts.net`. Installation, déploiement et configuration : voir [`deploy/README.md`](deploy/README.md).

## L'installer sur l'iPhone

1. Ouvre l'adresse dans **Safari**.
2. Touche **Partager**, puis **Sur l'écran d'accueil**, puis **Ajouter**.
3. Ouvre Finy depuis son icône. Elle s'affiche en plein écran, comme une app.

Pour les rappels, va dans **Réglages › Rappels**, active-les et accepte l'autorisation. Ils sont vérifiés à chaque ouverture de Finy. Si le serveur de rappels est en place (voir `push-server/README.md`), active aussi **Même quand Finy est fermée** : les rappels arrivent alors vers 9 h, app fermée. Le serveur ne reçoit que l'heure des réveils, jamais les noms ni les montants.

## L'utiliser sur ordinateur

Ouvre la même adresse dans ton navigateur. À partir de 960 px de large, Finy passe en mise en page ordinateur : un menu fixe à gauche (avec Réglages en bas), des écrans sur deux colonnes, et des fenêtres centrées. Dans Chrome ou Edge, tu peux aussi l'installer comme une app avec l'icône d'installation dans la barre d'adresse.

Pour avoir les mêmes données sur le téléphone et l'ordinateur, active la synchronisation (ci-dessous).

## Synchronisation entre appareils

**Réglages › Synchronisation › Synchroniser mes appareils**, puis colle le code de synchronisation (la valeur de `FINY_SYNC_TOKEN` dans `/etc/finy/env` sur Celestia). À faire une fois sur chaque appareil. Si le serveur a déjà des données, Finy te demande lesquelles garder pour démarrer ; l'autre version reste dans les copies automatiques.

- Finy reste utilisable hors ligne : elle synchronise à l'ouverture, après chaque modification, au retour du réseau et toutes les minutes quand elle est ouverte. Sur l'iPhone, il faut Tailscale allumé.
- La fusion se fait élément par élément : une dépense notée sur l'iPhone et un abonnement ajouté sur le Mac sont tous les deux gardés. Si le même élément a été modifié sur les deux appareils entre deux synchros, c'est la version de l'appareil qui synchronise en dernier qui gagne.
- Restent propres à chaque appareil : les rappels en arrière-plan, les rappels déjà affichés et les copies automatiques.
- Le serveur garde une copie par jour de la base de synchro (7 au plus).

## Mettre à jour

Si tu modifies `app.js` ou `styles.css`, lance d'abord `sh scripts/bump-version.sh` : il passe `APP_VERSION` (dans `app.js`) et le cache `finy-vN` (dans `sw.js`) au numéro suivant, pour que les appareils récupèrent bien la nouvelle version. Puis lance `sh deploy/deployer.sh` depuis le Mac. Si l'ancienne version s'affiche encore, ferme Finy complètement et rouvre-la, ou utilise **Réglages › Recharger Finy**.

## Finy dans le terminal (et pour Claude)

La commande `finy` lit et modifie ton budget depuis le Mac (`finy resume`, `finy ajouter-depense 12,50 --enveloppe Alimentation`…), en passant par la synchro de Celestia. Claude Code ou Cowork peuvent s'en servir. Installation et garde-fous : [`cli/README.md`](cli/README.md).

## Tests

Lance un serveur local (`python3 -m http.server 8766`) depuis ce dossier, puis ouvre `http://localhost:8766/tests/`. La page vérifie le mois budgétaire, les fréquences, ce qu'il te reste, le report des enveloppes, les objectifs et l'import, et affiche « Les N tests passent » (aussi dans le titre de l'onglet). Elle utilise ses propres données : les tiennes ne sont pas touchées.

La commande `finy` a ses propres tests : `node --test tests/cli.test.js` (Node 22 ou plus).

## Sauvegarde

**Réglages › Exporter une sauvegarde** crée un fichier `.json` avec tout ton budget. **Importer une sauvegarde** le recharge, par exemple sur un nouveau téléphone. Pense à exporter de temps en temps : si tu effaces les données de Safari, ou si tu supprimes l'app de l'écran d'accueil, les données disparaissent.

Finy demande aussi au navigateur de ne pas effacer ses données quand il manque de place (Réglages › Données indique s'il a accepté), et garde des **copies automatiques** sur l'appareil : une par jour d'utilisation et une avant chaque import ou restauration, 8 au plus. **Réglages › Copies automatiques** permet de revenir à l'une d'elles après une erreur. Elles disparaissent avec le reste si Safari est vidé : elles ne remplacent pas l'export.

## Raccourcis

Sur Android (appui long sur l'icône) et sur ordinateur (app installée), Finy propose **Nouvelle dépense**, **Nouveau revenu** et **Nouvel abonnement**. L'iPhone ne gère pas ces raccourcis.
