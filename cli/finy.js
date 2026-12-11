#!/usr/bin/env node
/* finy : ton budget Finy en ligne de commande (pour toi, et pour Claude Code / Cowork sur ton Mac).
   Lance « finy aide » pour la liste des commandes. */
'use strict';

const os = require('node:os');
const { spawnSync } = require('node:child_process');
const lib = require('./lib.js');

// Une entrée par commande : usage, résumé (aide générale) et détails (« finy aide COMMANDE »).
const COMMANDS = [
  ['LIRE'],
  ['resume', 'finy resume', 'Ce qu\'il te reste ce mois-ci, par jour, et la répartition',
    'Mois budgétaire (il commence au jour de paie), revenus, épargne fixe, objectifs, abonnements, charges,\nenveloppes, dépenses hors enveloppe, libre et budget par jour.'],
  ['abonnements', 'finy abonnements [--charges | --tous]', 'Abonnements (ou charges fixes, ou les deux), total mensualisé',
    'Par défaut : les abonnements. --charges : les charges fixes (loyer, énergie…). --tous : les deux.\nPour chacun : montant, fréquence, équivalent par mois, prochain prélèvement, catégorie, pause.'],
  ['epargne', 'finy epargne', 'Épargne fixe et objectifs (cible, déjà de côté, %, reste, à verser ce mois-ci)',
    'Champs JSON des objectifs : objectif (cible), dejaDeCote, progression (%), reste (à épargner), parMois,\nverseCeMois, resteAVerserCeMois, sansEcheance, fin. « archives » liste les objectifs archivés.'],
  ['enveloppes', 'finy enveloppes', 'Budget, dépensé et reste de chaque enveloppe',
    'Pour chaque enveloppe : budget par mois, report, disponible (budget + report), dépensé, reste.\n« archivees » liste les enveloppes archivées.'],
  ['depenses', 'finy depenses [--du AAAA-MM-JJ] [--au AAAA-MM-JJ] [--enveloppe NOM | --hors-enveloppe] [--limite N]', 'Dépenses (par défaut le mois en cours)',
    'Par défaut : le mois budgétaire en cours, les plus récentes d\'abord, 50 au plus (--limite jusqu\'à 200).'],
  ['revenus', 'finy revenus [--mois AAAA-MM]', 'Salaire et revenus en plus d\'un mois', 'Par défaut : le mois budgétaire en cours.'],
  ['categories', 'finy categories', 'Catégories autorisées (abonnements, charges) et enveloppes',
    'Les catégories des abonnements et des charges sont une liste fixe de Finy. Une dépense, elle, va dans une\nenveloppe ou hors enveloppe.'],
  ['MODIFIER (une seule chose à la fois, jamais de suppression : on archive ou on met en pause)'],
  ['ajouter-depense', 'finy ajouter-depense MONTANT (--enveloppe NOM | --hors-enveloppe) [--date AAAA-MM-JJ] [--note TEXTE]', 'Note une dépense',
    'Date par défaut : aujourd\'hui (moins d\'un an dans le passé ou le futur). Note : 60 caractères au plus.'],
  ['modifier-depense', 'finy modifier-depense ID [--montant M] [--enveloppe NOM | --hors-enveloppe] [--date D] [--note T]', 'Corrige une dépense',
    'La dépense se désigne par son id (voir « finy depenses »).'],
  ['ajouter-revenu', 'finy ajouter-revenu MONTANT --nom NOM [--mois AAAA-MM]', 'Ajoute un revenu en plus du salaire', 'Mois par défaut : le mois budgétaire en cours.'],
  ['modifier-revenu', 'finy modifier-revenu ID [--nom N] [--montant M] [--mois AAAA-MM]', 'Corrige un revenu', ''],
  ['ajouter-abonnement', 'finy ajouter-abonnement MONTANT --nom NOM --jour J [--frequence mensuel|trimestriel|semestriel|annuel]\n                          [--mois 1-12] [--categorie C] [--charge] [--site netflix.com] [--fin-essai AAAA-MM-JJ]', 'Ajoute un abonnement ou une charge fixe',
    'MONTANT = le prix par période (par an pour un annuel). --mois : un des mois où il tombe (non mensuels).\n--charge : charge fixe (loyer…) au lieu d\'un abonnement. Catégories : « finy categories ».'],
  ['modifier-abonnement', 'finy modifier-abonnement NOM|ID [--montant M] [--jour J] [--frequence F] [--mois 1-12] [--nom N]\n                          [--categorie C] [--site S] [--fin-essai D] [--pause | --reprendre]', 'Modifie un abonnement',
    'Pour arrêter un abonnement : --pause (il n\'est plus compté), --reprendre pour le réactiver.'],
  ['ajouter-objectif', 'finy ajouter-objectif NOM --cible MONTANT [--par-mois M | --date-cible AAAA-MM-JJ] [--deja MONTANT]', 'Crée un objectif d\'épargne',
    '--date-cible : Finy calcule le montant par mois jusqu\'au mois de cette date.\n--par-mois : objectif sans échéance, avec ce montant chaque mois. Ni l\'un ni l\'autre : sans échéance, 0 €/mois.\n--deja : ce qui est déjà de côté (0 par défaut).'],
  ['modifier-objectif', 'finy modifier-objectif NOM|ID [--nom N] [--cible M] [--par-mois M | --date-cible D] [--archiver | --reactiver]', 'Modifie, archive ou réactive un objectif',
    'Comme dans l\'app, changer la cible ou l\'échéance repart du mois en cours. --archiver le sort des calculs\n(il reste dans « finy epargne », rubrique archives). Pour l\'argent de côté : « finy verser » / « finy retirer ».'],
  ['verser', 'finy verser OBJECTIF MONTANT', 'Ajoute un versement à un objectif', ''],
  ['retirer', 'finy retirer OBJECTIF MONTANT', 'Baisse « Déjà de côté » d\'un objectif', 'Les versements passés ne changent pas.'],
  ['modifier-epargne-fixe', 'finy modifier-epargne-fixe MONTANT', 'Change le montant mis de côté chaque mois',
    '0 arrête l\'épargne fixe. Avec --simuler, « impact » montre le libre et le budget par jour avant / après.'],
  ['modifier-salaire', 'finy modifier-salaire MONTANT [--jour-de-paie J]', 'Change le salaire et/ou le jour de paie',
    'Jour de paie de 1 à 28 : le mois budgétaire commence ce jour-là. « finy modifier-salaire --jour-de-paie 10 » seul marche aussi.'],
  ['ajouter-enveloppe', 'finy ajouter-enveloppe NOM --budget MONTANT [--report]', 'Crée une enveloppe',
    '--report : ce qui n\'est pas dépensé passe au mois suivant (à partir du mois en cours).'],
  ['modifier-enveloppe', 'finy modifier-enveloppe NOM|ID [--nom N] [--budget M] [--report | --sans-report] [--archiver | --reactiver]', 'Modifie, archive ou réactive une enveloppe',
    'Une enveloppe qui a des dépenses ce mois-ci ne peut pas être archivée avant le mois suivant.'],
  ['RÉGLAGES'],
  ['config', 'finy config [--url https://… | --code]', 'Adresse de Finy et code de synchro (trousseau macOS)',
    '--url : l\'adresse de Finy dans ton tailnet. --code : range le code de synchro dans le trousseau (tape-le toi-même,\ndeux fois). Sans option : affiche la configuration, jamais le code.'],
  ['aide', 'finy aide [COMMANDE]', 'Cette aide, ou celle d\'une commande', '']
];

const HELP = 'finy : ton budget Finy en ligne de commande\n' + COMMANDS.map((c) => (c.length === 1 ? '\n' + c[0] : '  ' + c[1].split('\n')[0] + (c[1].includes('\n') ? ' …' : '') + '\n      ' + c[2])).join('\n') +
  `\n\nOPTIONS (toutes les commandes)
  --json        Réponse en JSON : montants en euros, dates AAAA-MM-JJ, mois AAAA-MM
  --simuler     Écritures : montre l'avant / après et l'impact, sans rien envoyer

Montants en euros (12,50 ou 12.50), plafond ${lib.MAX_AMOUNT} € par opération (FINY_MAX_MONTANT).
Codes de sortie : 0 ok, 1 refusé, 2 serveur injoignable, 3 configuration manquante.
Chaque modification est notée dans ${lib.STATE_DIR}/journal.jsonl, avec une copie du budget d'avant.
Détail d'une commande : finy aide COMMANDE`;

function helpFor(name) {
  const c = COMMANDS.find((x) => x.length > 1 && x[0] === name);
  if (!c) throw new lib.FinyError('Commande inconnue « ' + name + ' ». Lance « finy aide ».', 1);
  const write = !!lib.WRITES[name];
  return c[1] + '\n\n' + c[2] + (c[3] ? '\n\n' + c[3] : '') +
    '\n\nOptions : --json' + (write ? ', --simuler (avant / après sans rien envoyer)' : '') + '.';
}

const FLAGS = new Set(['json', 'simuler', 'charges', 'tous', 'hors-enveloppe', 'charge', 'pause', 'reprendre', 'code', 'aide', 'help',
  'archiver', 'reactiver', 'report', 'sans-report']);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { out.aide = true; continue; }
    if (!a.startsWith('--')) { out._.push(a); continue; }
    let key = a.slice(2), val;
    const eq = key.indexOf('=');
    if (eq >= 0) { val = key.slice(eq + 1); key = key.slice(0, eq); }
    else if (FLAGS.has(key)) val = true;
    else if (i + 1 < argv.length) val = argv[++i];
    else throw new lib.FinyError('--' + key + ' attend une valeur.', 1);
    if (Object.prototype.hasOwnProperty.call(out, key)) throw new lib.FinyError('--' + key + ' est donné deux fois.', 1);
    out[key] = val;
  }
  return out;
}

// ---------- Affichage lisible ----------

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur = (n) => money.format(n || 0);
const pad = (s, n) => String(s).padEnd(n);

function frDate(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso + 'T12:00:00'));
}

const SHOW = {
  resume(r) {
    return [
      `Mois budgétaire ${r.periode.mois} (du ${frDate(r.periode.debut)} au ${frDate(r.periode.fin)}, ${r.periode.joursRestants} j restants)`,
      '',
      `  Revenus              ${eur(r.revenus)}${r.revenusEnPlus ? ` (dont ${eur(r.revenusEnPlus)} en plus du salaire)` : ''}`,
      `  Épargne fixe         ${eur(r.epargneFixe)}`,
      `  Objectifs            ${eur(r.objectifsDuMois)}`,
      `  Abonnements          ${eur(r.abonnements)}`,
      `  Charges fixes        ${eur(r.charges)}`,
      `  Il te reste          ${eur(r.resteApresFixes)}`,
      `  Enveloppes           ${eur(r.enveloppesReservees)}`,
      `  Hors enveloppe       ${eur(r.depensesHorsEnveloppe)}`,
      `  Libre                ${eur(r.libre)}  (${eur(r.parJour)} par jour)`,
      '',
      `  Déjà de côté sur tes objectifs : ${eur(r.totalDejaDeCote)}`
    ].join('\n');
  },
  abonnements(r) {
    const rows = r.elements.map((s) => `  ${pad(s.nom, 26)} ${pad(eur(s.montant), 11)} ${pad(s.frequence, 12)} ${s.enPause ? 'en pause' : 'le ' + frDate(s.prochainPrelevement)}   [${s.id}]`);
    return (rows.length ? rows.join('\n') : '  (aucun)') + `\n\n  Total : ${eur(r.totalMensualise)} par mois (${eur(r.totalParAn)} par an), ${eur(r.totalCeMois)} compté ce mois-ci`;
  },
  epargne(r) {
    const rows = r.objectifs.map((g) => `  ${pad(g.nom, 24)} ${pad(eur(g.dejaDeCote) + ' / ' + eur(g.objectif), 26)} ${pad(String(g.progression).replace('.', ',') + ' %', 8)} ${g.atteint ? 'atteint' : eur(g.parMois) + '/mois, ' + eur(g.resteAVerserCeMois) + ' à verser ce mois-ci'}   [${g.id}]`);
    return `  Épargne fixe : ${eur(r.epargneFixeParMois)} par mois\n` + (rows.length ? rows.join('\n') : '  (aucun objectif)') + `\n\n  Total déjà de côté : ${eur(r.totalDejaDeCote)}` +
      (r.archives.length ? '\n  Archivés : ' + r.archives.map((g) => g.nom + ' [' + g.id + ']').join(', ') : '');
  },
  enveloppes(r) {
    const rows = r.enveloppes.map((c) => `  ${pad(c.nom, 22)} dépensé ${pad(eur(c.depense), 11)} sur ${pad(eur(c.disponible), 11)} reste ${eur(c.reste)}   [${c.id}]`);
    return (rows.length ? rows.join('\n') : '  (aucune enveloppe)') + `\n  Hors enveloppe : ${eur(r.horsEnveloppe)}` +
      (r.archivees.length ? '\n  Archivées : ' + r.archivees.map((c) => c.nom + ' [' + c.id + ']').join(', ') : '');
  },
  depenses(r) {
    const rows = r.depenses.map((x) => `  ${x.date}  ${pad(eur(x.montant), 11)} ${pad(x.enveloppe || 'hors enveloppe', 20)} ${x.note || ''}   [${x.id}]`);
    return `Du ${frDate(r.du)} au ${frDate(r.au)} : ${r.nombre} dépense(s), ${eur(r.total)}` + (r.affichees < r.nombre ? ` (${r.affichees} affichées)` : '') + '\n' + (rows.join('\n') || '  (aucune)');
  },
  categories(r) {
    return '  Abonnements : ' + r.abonnements.join(', ') + '\n  Charges     : ' + r.charges.join(', ') +
      '\n  Enveloppes  : ' + (r.enveloppes.map((c) => c.nom + ' [' + c.id + ']').join(', ') || '(aucune)') +
      (r.enveloppesArchivees.length ? '\n  Archivées   : ' + r.enveloppesArchivees.map((c) => c.nom).join(', ') : '');
  },
  revenus(r) {
    return `Mois ${r.mois} : salaire ${eur(r.salaire)}\n` + r.revenusEnPlus.map((i) => `  + ${pad(i.nom, 24)} ${eur(i.montant)}   [${i.id}]`).join('\n') + `\n  Total : ${eur(r.total)}`;
  }
};

const LABEL = { salary: 'salaire', payday: 'jour de paie', savings: 'épargne fixe', carryFrom: 'report depuis', carry: 'report', name: 'nom', amount: 'montant', cat: 'enveloppe', date: 'date', note: 'note', ref: 'import', month: 'mois', day: 'jour',
  frequency: 'fréquence', category: 'catégorie', site: 'site', trialEnd: 'fin essai', paused: 'en pause', kind: 'type', target: 'objectif',
  saved: 'de côté', months: 'durée', start: 'début', open: 'sans fin', monthly: 'par mois', id: 'id' };

function showChange(r) {
  const lines = [(r.simulation ? 'Simulation (rien n\'a été envoyé) : ' : 'C\'est fait : ') + r.commande + ' [' + r.id + ']'];
  const keys = Array.from(new Set(Object.keys(r.avant || {}).concat(Object.keys(r.apres || {})))).filter((k) => k !== 'image' && k !== 'deposits' && k !== 'id' && !(k === 'ref' && !(r.apres || {}).ref));
  keys.forEach((k) => {
    const a = r.avant ? JSON.stringify(r.avant[k]) : undefined, b = JSON.stringify(r.apres[k]);
    if (!r.avant) lines.push(`  ${pad(LABEL[k] || k, 11)} ${b}`);
    else if (a !== b) lines.push(`  ${pad(LABEL[k] || k, 11)} ${a} → ${b}`);
  });
  if (r.avant && lines.length === 1 && !r.etat) lines.push('  (aucun changement)');
  if (r.etat) lines.push('  ' + r.etat);
  if (r.impact && (r.impact.libre.avant !== r.impact.libre.apres)) {
    lines.push(`  Libre ce mois-ci : ${eur(r.impact.libre.avant)} → ${eur(r.impact.libre.apres)} (${eur(r.impact.parJour.avant)} → ${eur(r.impact.parJour.apres)} par jour)`);
  }
  if (!r.simulation) lines.push('Tes appareils le récupèrent à leur prochaine synchro.');
  return lines.join('\n');
}

// ---------- Réglages ----------

function config(args) {
  const cfg = lib.readConfigFile();
  if (args.url !== undefined) {
    const url = String(args.url).replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+$/.test(url)) throw new lib.FinyError('Donne l\'adresse de Finy sans chemin, par ex. https://celestia.<tailnet>.ts.net:8444', 1);
    cfg.url = url;
    lib.writeConfigFile(cfg);
    console.log('Adresse enregistrée dans ' + lib.CONFIG_FILE);
  }
  if (args.code) {
    if (process.platform !== 'darwin') throw new lib.FinyError('Le trousseau n\'existe que sur macOS : utilise la variable FINY_SYNC_TOKEN.', 3);
    console.log('Colle le code de synchro (FINY_SYNC_TOKEN dans /etc/finy/env sur Celestia). Il ne s\'affiche pas.');
    // « -w » en dernier : c'est security qui demande le code, il ne passe ni par l'historique ni par ce programme.
    const r = spawnSync('security', ['add-generic-password', '-U', '-a', os.userInfo().username, '-s', lib.KEYCHAIN_SERVICE, '-l', 'Finy (code de synchro)', '-w'], { stdio: 'inherit' });
    if (r.status !== 0) throw new lib.FinyError('Le code n\'a pas été enregistré.', 3);
    // Un code collé en même temps que d'autres commandes peut être remplacé par la ligne suivante : on vérifie.
    const saved = lib.readKeychainToken();
    if (saved.length < 32) {
      throw new lib.FinyError('Le code enregistré ne fait que ' + saved.length + ' caractères (il en faut 64) : relance « finy config --code » seule, et colle le code en entier deux fois.', 3);
    }
    console.log('Code rangé dans le trousseau (service « ' + lib.KEYCHAIN_SERVICE + ' », ' + saved.length + ' caractères).');
  }
  if (args.url === undefined && !args.code) {
    let token = false;
    try { token = lib.loadConfig().token.length >= 32; } catch (e) { /* affiché plus bas */ }
    console.log('Adresse : ' + (process.env.FINY_URL || cfg.url || '(non définie)'));
    console.log('Code de synchro : ' + (token ? 'trouvé' : 'introuvable'));
    console.log('Journal et copies : ' + lib.STATE_DIR);
  }
}

// ---------- Programme ----------

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { return fail(e, false); }
  const json = !!args.json;
  const command = args._.shift();
  try {
    if ((command === 'aide' || command === 'help') && args._[0]) { console.log(helpFor(args._[0])); return; }
    if (command && (args.aide || args.help) && command !== 'aide' && command !== 'help') { console.log(helpFor(command)); return; }
    if (!command || command === 'aide' || command === 'help' || args.aide || args.help) { console.log(HELP); return; }
    if (command === 'config') return config(args);
    if (lib.READS[command]) {
      const r = await lib.read(lib.loadConfig(), command, args);
      console.log(json ? JSON.stringify(r, null, 2) : SHOW[command](r));
      return;
    }
    if (lib.WRITES[command]) {
      const r = await lib.write(lib.loadConfig(), command, args, { simulate: !!args.simuler });
      console.log(json ? JSON.stringify(r, null, 2) : showChange(r));
      return;
    }
    throw new lib.FinyError('Commande inconnue « ' + command + ' ». Lance « finy aide ».', 1);
  } catch (e) { fail(e, json); }
}

function fail(e, json) {
  const known = e instanceof lib.FinyError;
  const msg = known ? e.message : 'Erreur inattendue : ' + e.message;
  if (json) console.log(JSON.stringify({ erreur: msg }));
  else console.error(msg);
  process.exitCode = known ? e.code : 2;
}

main();
