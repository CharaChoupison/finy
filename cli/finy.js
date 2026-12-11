#!/usr/bin/env node
/* finy : ton budget Finy en ligne de commande (pour toi, et pour Claude Code / Cowork sur ton Mac).
   Lance « finy aide » pour la liste des commandes. */
'use strict';

const os = require('node:os');
const { spawnSync } = require('node:child_process');
const lib = require('./lib.js');

const HELP = `finy : ton budget Finy en ligne de commande

LIRE
  finy resume                         Ce qu'il te reste ce mois-ci, par jour, et la répartition
  finy abonnements [--charges|--tous] Abonnements (ou charges fixes, ou les deux), total mensualisé
  finy epargne                        Épargne fixe et objectifs (progression, à verser ce mois-ci)
  finy enveloppes                     Budget, dépensé et reste de chaque enveloppe
  finy depenses [--du AAAA-MM-JJ] [--au AAAA-MM-JJ] [--enveloppe NOM | --hors-enveloppe] [--limite N]
                                      Dépenses (par défaut : le mois budgétaire en cours, 50 au plus)
  finy revenus [--mois AAAA-MM]       Salaire et revenus en plus d'un mois

MODIFIER (une seule chose à la fois, jamais de suppression)
  finy ajouter-depense MONTANT (--enveloppe NOM | --hors-enveloppe) [--date AAAA-MM-JJ] [--note TEXTE]
  finy modifier-depense ID [--montant M] [--enveloppe NOM | --hors-enveloppe] [--date D] [--note T]
  finy ajouter-revenu MONTANT --nom NOM [--mois AAAA-MM]
  finy modifier-revenu ID [--nom N] [--montant M] [--mois AAAA-MM]
  finy ajouter-abonnement MONTANT --nom NOM --jour J [--frequence mensuel|trimestriel|semestriel|annuel]
                          [--mois 1-12] [--categorie C] [--charge] [--site netflix.com] [--fin-essai AAAA-MM-JJ]
  finy modifier-abonnement NOM|ID [--montant M] [--jour J] [--frequence F] [--mois 1-12] [--nom N]
                          [--categorie C] [--site S] [--fin-essai D] [--pause | --reprendre]
  finy verser OBJECTIF MONTANT        Ajoute un versement à un objectif d'épargne
  finy retirer OBJECTIF MONTANT       Baisse « Déjà de côté » d'un objectif

OPTIONS
  --json        Réponse en JSON (pratique pour Claude)
  --simuler     Montre l'avant / après sans rien envoyer

RÉGLAGES
  finy config --url https://…         Adresse de Finy dans ton tailnet
  finy config --code                  Range le code de synchro dans le trousseau macOS
  finy config                         Affiche la configuration (jamais le code)

Montants en euros (12,50 ou 12.50), plafond ${lib.MAX_AMOUNT} € par opération (FINY_MAX_MONTANT).
Chaque modification est notée dans ${lib.STATE_DIR}/journal.jsonl, avec une copie du budget d'avant.`;

const FLAGS = new Set(['json', 'simuler', 'charges', 'tous', 'hors-enveloppe', 'charge', 'pause', 'reprendre', 'code', 'aide', 'help']);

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
    return `  Épargne fixe : ${eur(r.epargneFixeParMois)} par mois\n` + (rows.length ? rows.join('\n') : '  (aucun objectif)') + `\n\n  Total déjà de côté : ${eur(r.totalDejaDeCote)}`;
  },
  enveloppes(r) {
    const rows = r.enveloppes.map((c) => `  ${pad(c.nom, 22)} dépensé ${pad(eur(c.depense), 11)} sur ${pad(eur(c.disponible), 11)} reste ${eur(c.reste)}   [${c.id}]`);
    return (rows.length ? rows.join('\n') : '  (aucune enveloppe)') + `\n  Hors enveloppe : ${eur(r.horsEnveloppe)}`;
  },
  depenses(r) {
    const rows = r.depenses.map((x) => `  ${x.date}  ${pad(eur(x.montant), 11)} ${pad(x.enveloppe || 'hors enveloppe', 20)} ${x.note || ''}   [${x.id}]`);
    return `Du ${frDate(r.du)} au ${frDate(r.au)} : ${r.nombre} dépense(s), ${eur(r.total)}` + (r.affichees < r.nombre ? ` (${r.affichees} affichées)` : '') + '\n' + (rows.join('\n') || '  (aucune)');
  },
  revenus(r) {
    return `Mois ${r.mois} : salaire ${eur(r.salaire)}\n` + r.revenusEnPlus.map((i) => `  + ${pad(i.nom, 24)} ${eur(i.montant)}   [${i.id}]`).join('\n') + `\n  Total : ${eur(r.total)}`;
  }
};

const LABEL = { name: 'nom', amount: 'montant', cat: 'enveloppe', date: 'date', note: 'note', ref: 'import', month: 'mois', day: 'jour',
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
  if (r.avant && lines.length === 1) lines.push('  (aucun changement)');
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
