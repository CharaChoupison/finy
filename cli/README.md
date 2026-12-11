# `finy` : Finy en ligne de commande

Une commande pour lire et modifier ton budget Finy depuis le terminal du Mac, pour toi et pour Claude
(Claude Code ou Cowork). Elle passe par la synchro de Finy sur Celestia, dans ton tailnet : rien n'est
exposé sur internet, il n'y a ni serveur à installer ni OAuth.

```
Toi ou Claude (terminal du Mac)
        │  finy resume / finy ajouter-depense …
        ▼
  cli/finy.js ── calculs de core.js (les mêmes que l'app)
        │  HTTPS dans le tailnet, code de synchro
        ▼
  Finy sur Celestia : GET / PUT /api/sync
        │
        ▼
  Tes appareils récupèrent les changements à leur prochaine synchro
```

## Installation (une fois)

Il faut Node.js 18 ou plus sur le Mac, Tailscale allumé et la synchro active dans Finy.

Dans le terminal, depuis le dossier du dépôt, **une commande à la fois** :

```sh
sh cli/installer.sh                                    # crée ~/.local/bin/finy et l'ajoute au PATH (~/.zprofile et ~/.zshrc)
source ~/.zshrc                                        # ou ouvre un nouveau terminal
finy config --url https://<celestia>.<tailnet>.ts.net:8444
finy config --code                                     # colle le code deux fois : il va dans le trousseau macOS
finy resume --json                                     # pour vérifier
```

| Ce que tu vois | Ce qu'il faut faire |
| --- | --- |
| `command not found: finy` (code 127) | Relance `sh cli/installer.sh`, puis ouvre un nouveau terminal |
| Code 3, « Adresse de Finy inconnue » | `finy config --url …` |
| Code 3, « Code de synchro introuvable » ou « trop court » | `finy config --code`, seule, en collant le code en entier deux fois |
| Code 2, « Finy est injoignable » | Allume Tailscale sur le Mac, puis réessaie |
| Code 2, « Code de synchro refusé » | Le code ne correspond pas à celui du serveur : refais `finy config --code` |

Le code de synchro est la valeur de `FINY_SYNC_TOKEN` dans `/etc/finy/env` sur Celestia (ou dans ton
gestionnaire de mots de passe). Il est lu dans le trousseau (service `finy-sync`) ou dans la variable
`FINY_SYNC_TOKEN`, jamais écrit dans un fichier ni affiché. L'adresse est gardée dans `~/.config/finy/config.json`.

## Commandes

Toutes acceptent `--json` (montants en euros décimaux, dates `AAAA-MM-JJ`, mois `AAAA-MM`). Les commandes qui
modifient acceptent aussi `--simuler` : la réponse `{"commande", "type", "id", "avant", "apres", "impact",
"simulation": true}` montre le changement et son effet sur le libre et le budget par jour, sans rien envoyer.
`finy aide COMMANDE` donne l'aide détaillée d'une commande.

### Lire

| Commande | Ce qu'elle fait |
| --- | --- |
| `finy resume` | Ce qu'il te reste ce mois-ci, par jour, et la répartition |
| `finy abonnements [--charges \| --tous]` | Abonnements (ou charges fixes), total mensualisé, prochain prélèvement |
| `finy epargne` | Épargne fixe et objectifs : cible, déjà de côté, %, reste, à verser ce mois-ci, archivés |
| `finy enveloppes` | Budget, dépensé et reste de chaque enveloppe, archivées |
| `finy depenses [--du D] [--au D] [--enveloppe N \| --hors-enveloppe] [--limite N]` | Dépenses (par défaut le mois budgétaire en cours, 50 au plus, 200 maximum) |
| `finy revenus [--mois AAAA-MM]` | Salaire et revenus en plus |
| `finy categories` | Catégories autorisées pour les abonnements et les charges, et enveloppes des dépenses |

### Modifier

| Commande | Ce qu'elle fait |
| --- | --- |
| `finy ajouter-depense MONTANT (--enveloppe N \| --hors-enveloppe) [--date D] [--note T]` | Note une dépense |
| `finy modifier-depense ID …` | Corrige une dépense |
| `finy ajouter-revenu MONTANT --nom N [--mois AAAA-MM]` | Ajoute un revenu en plus du salaire |
| `finy modifier-revenu ID …` | Corrige un revenu |
| `finy ajouter-abonnement MONTANT --nom N --jour J [--frequence F] [--charge] …` | Ajoute un abonnement ou une charge fixe |
| `finy modifier-abonnement NOM\|ID [--montant M] [--pause \| --reprendre] …` | Modifie un abonnement (la pause remplace la suppression) |
| `finy ajouter-objectif NOM --cible M [--par-mois M \| --date-cible D] [--deja M]` | Crée un objectif d'épargne |
| `finy modifier-objectif NOM\|ID [--nom N] [--cible M] [--par-mois M \| --date-cible D] [--archiver \| --reactiver]` | Modifie, archive ou réactive un objectif |
| `finy verser OBJECTIF MONTANT` / `finy retirer OBJECTIF MONTANT` | Versement ou retrait sur un objectif |
| `finy modifier-epargne-fixe MONTANT` | Change l'épargne mise de côté chaque mois (0 pour l'arrêter) |
| `finy modifier-salaire MONTANT [--jour-de-paie J]` | Change le salaire et/ou le jour de paie (1 à 28) |
| `finy ajouter-enveloppe NOM --budget M [--report]` | Crée une enveloppe |
| `finy modifier-enveloppe NOM\|ID [--nom N] [--budget M] [--report \| --sans-report] [--archiver \| --reactiver]` | Modifie, archive ou réactive une enveloppe |

**Objectifs** : comme dans l'app, `--date-cible` fait calculer le montant par mois jusqu'au mois de cette date,
`--par-mois` crée un objectif sans échéance ; changer la cible ou l'échéance repart du mois en cours.

**Archiver** : un objectif ou une enveloppe archivé sort des calculs et des écrans, mais reste dans les données
(`archivedGoals`, `archivedCategories`) et dans `finy epargne` / `finy enveloppes`. `--reactiver` le remet.
Il faut Finy **V0.35 ou plus** sur Celestia (`sh deploy/deployer.sh`) : une version plus ancienne effacerait les
archivés à sa synchro, donc la commande refuse tant que la version déployée est plus ancienne. Une enveloppe qui
a des dépenses ce mois-ci ne peut être archivée qu'à partir du mois suivant.

## Garde-fous

- **Pas de suppression** (on archive ou on met en pause), une seule chose modifiée par commande, pas de modification « par filtre ».
- **Validation** : montants > 0 avec 2 décimales au plus et 10 000 € maximum par opération (`FINY_MAX_MONTANT`),
  dates réelles à moins d'un an (passé ou futur), enveloppes, abonnements et objectifs qui existent (par id ou nom
  exact ; deux éléments du même nom : l'id est exigé), textes limités et nettoyés, catégories de la liste de Finy.
- **Même nettoyage que l'app** : avant l'envoi, la modification passe par `merge()` de `core.js`. Si l'app ne la
  garderait pas telle quelle, rien n'est envoyé.
- **Conflits** : la commande envoie la révision qu'elle a lue. Si un appareil a synchronisé entre-temps, elle relit
  et recommence (3 essais) : rien n'est écrasé. Si le même élément est modifié au même moment sur un appareil hors
  ligne, c'est l'appareil qui gagne à sa prochaine synchro (règle habituelle de Finy).
- **Journal et copies** : chaque modification est notée dans `~/.local/state/finy/journal.jsonl` (avant, après,
  révisions), avec une copie du budget d'avant dans `~/.local/state/finy/copies/` (10 gardées). Le serveur garde
  aussi sa copie quotidienne.
- **Retrait d'épargne** : il baisse « Déjà de côté » sans toucher aux versements (toujours positifs dans Finy).

Codes de sortie : 0 réussi, 1 demande refusée (validation), 2 serveur ou réseau, 3 configuration.

## Tests

`node --test tests/cli.test.js` (Node 22 ou plus) lance le vrai serveur Finy sur un port local avec des données
temporaires, puis vérifie lectures, écritures, garde-fous, conflits et sortie de la commande.
