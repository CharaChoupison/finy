/* Finy en ligne de commande : lecture et modification du budget synchronisé sur Celestia.
   Tout passe par l'API de synchro existante (GET /api/sync, PUT /api/sync avec baseRev) : les appareils
   récupèrent les changements à leur prochaine synchro, avec leur fusion élément par élément habituelle.
   Les calculs viennent de core.js (les mêmes que dans l'app). Aucune dépendance : seulement Node (18 ou plus). */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Core = require('../core.js');

// ---------- Erreurs ----------

// `code` sert de code de sortie : 1 = demande refusée (validation), 2 = serveur ou réseau, 3 = configuration.
class FinyError extends Error {
  constructor(message, code) { super(message); this.code = code || 1; }
}
const refuse = (msg) => { throw new FinyError(msg, 1); };

// ---------- Configuration ----------

const STATE_DIR = process.env.FINY_STATE_DIR || path.join(os.homedir(), '.local', 'state', 'finy');
const CONFIG_FILE = process.env.FINY_CONFIG || path.join(os.homedir(), '.config', 'finy', 'config.json');
const KEYCHAIN_SERVICE = 'finy-sync';
const COPIES_KEEP = 10;

function readConfigFile() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) || {}; } catch (e) { return {}; }
}

function writeConfigFile(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
}

// Le code de synchro : variable FINY_SYNC_TOKEN, sinon le trousseau macOS (service « finy-sync »).
// Il n'est jamais écrit dans un fichier ni affiché.
function readKeychainToken() {
  if (process.platform !== 'darwin') return '';
  try {
    return execFileSync('security', ['find-generic-password', '-a', os.userInfo().username, '-s', KEYCHAIN_SERVICE, '-w'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) { return ''; /* pas dans le trousseau */ }
}

function readToken() {
  if (process.env.FINY_SYNC_TOKEN) return process.env.FINY_SYNC_TOKEN.trim();
  return readKeychainToken();
}

function loadConfig() {
  const url = (process.env.FINY_URL || readConfigFile().url || '').replace(/\/+$/, '');
  if (!url) throw new FinyError('Adresse de Finy inconnue : lance « finy config --url https://… » (l\'adresse de Finy dans ton tailnet).', 3);
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
    throw new FinyError('L\'adresse de Finy doit commencer par https:// (ou être http://127.0.0.1 en local).', 3);
  }
  const token = readToken();
  if (token.length < 32) throw new FinyError((token ? 'Code de synchro trop court (' + token.length + ' caractères au lieu de 64)' : 'Code de synchro introuvable') + ' : lance « finy config --code » (trousseau macOS) ou définis FINY_SYNC_TOKEN.', 3);
  return { url, token };
}

// ---------- API de synchro ----------

async function api(cfg, method, body) {
  let res;
  try {
    res = await fetch(cfg.url + '/api/sync', {
      method,
      headers: Object.assign({ Authorization: 'Bearer ' + cfg.token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000)
    });
  } catch (e) {
    throw new FinyError('Finy est injoignable (' + cfg.url + ') : Tailscale est-il allumé ?', 2);
  }
  if (res.status === 401) throw new FinyError('Code de synchro refusé par le serveur.', 2);
  if (res.status === 503) throw new FinyError('La synchro n\'est pas activée sur le serveur.', 2);
  if (res.status === 429) throw new FinyError('Trop d\'essais refusés : réessaie dans un quart d\'heure.', 2);
  if (!res.ok && res.status !== 409) throw new FinyError('Le serveur a répondu ' + res.status + '.', 2);
  return { status: res.status, body: await res.json() };
}

async function fetchDoc(cfg) {
  const res = await api(cfg, 'GET');
  if (!res.body.data) throw new FinyError('Le serveur n\'a pas encore de budget : active la synchro dans Finy (Réglages › Synchronisation).', 2);
  return res.body;
}

// ---------- Dates ----------

function todayDate(now) {
  const d = now ? new Date(now) : new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Calculs de l'app sur un budget nettoyé, à une date donnée.
function view(data, now) {
  const state = Core.merge(null, data);
  const t = todayDate(now);
  return { state, calc: Core.bind(() => state, () => t), today: t };
}

// ---------- Validation ----------

const MAX_AMOUNT = Number(process.env.FINY_MAX_MONTANT) > 0 ? Number(process.env.FINY_MAX_MONTANT) : 10000;
const FREQ_IN = { mensuel: 'month', trimestriel: 'quarter', semestriel: 'half', annuel: 'year', month: 'month', quarter: 'quarter', half: 'half', year: 'year' };
const FREQ_OUT = { month: 'mensuel', quarter: 'trimestriel', half: 'semestriel', year: 'annuel' };

function amount(v, what, allowZero) {
  what = what || 'Le montant';
  if (v === undefined || v === true || v === '') refuse(what + ' est obligatoire.');
  const s = String(v).replace(/[\s  €]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) refuse(what + ' doit être un nombre positif avec 2 décimales au plus (ex. 12,50) : « ' + v + ' ».');
  const n = Math.round(parseFloat(s) * 100) / 100;
  if (allowZero ? n < 0 : !(n > 0)) refuse(what + (allowZero ? ' ne peut pas être négatif.' : ' doit être supérieur à 0.'));
  if (n > MAX_AMOUNT) refuse(what + ' dépasse le plafond de ' + MAX_AMOUNT + ' € par opération (FINY_MAX_MONTANT).');
  return n;
}

function text(v, max, what, required) {
  if (v === undefined || v === true) { if (required) refuse(what + ' est obligatoire.'); return ''; }
  // Pas de caractères de contrôle ni de balises : ces textes sont affichés dans l'app.
  const s = String(v).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  if (required && !s) refuse(what + ' est obligatoire.');
  if (s.length > max) refuse(what + ' fait ' + s.length + ' caractères : ' + max + ' au plus.');
  return s;
}

function isoDay(v, t, what) {
  what = what || 'La date';
  if (!Core.isIsoDate(String(v))) refuse(what + ' doit être au format AAAA-MM-JJ : « ' + v + ' ».');
  const d = Core.parseIso(v);
  if (Core.iso(d) !== v) refuse(what + ' n\'existe pas : « ' + v + ' ».');
  const max = new Date(t.getFullYear() + 1, t.getMonth(), t.getDate());
  if (d > max) refuse(what + ' est à plus d\'un an dans le futur.');
  // L'app oublie les dépenses de plus d'un an environ : inutile d'en noter de plus anciennes.
  const min = new Date(t.getFullYear() - 1, t.getMonth(), 1);
  if (d < min) refuse(what + ' est trop ancienne (avant le ' + Core.iso(min) + ') : Finy ne garde pas les dépenses plus vieilles.');
  return v;
}

function monthArg(v, t) {
  if (!Core.isMonthKey(String(v))) refuse('Le mois doit être au format AAAA-MM : « ' + v + ' ».');
  const m = +v.slice(5, 7);
  if (m < 1 || m > 12) refuse('Le mois n\'existe pas : « ' + v + ' ».');
  const k = Core.monthKey(t);
  if (v > Core.monthKey(new Date(t.getFullYear() + 1, t.getMonth(), 1))) refuse('Le mois est à plus d\'un an dans le futur.');
  if (v < Core.monthKey(new Date(t.getFullYear() - 1, t.getMonth(), 1))) refuse('Le mois est trop ancien (plus d\'un an avant ' + k + ').');
  return v;
}

function intArg(v, min, max, what) {
  if (!/^\d+$/.test(String(v))) refuse(what + ' doit être un nombre entier : « ' + v + ' ».');
  const n = parseInt(v, 10);
  if (n < min || n > max) refuse(what + ' doit être entre ' + min + ' et ' + max + '.');
  return n;
}

function frequency(v) {
  const f = FREQ_IN[String(v).toLowerCase()];
  if (!f) refuse('Fréquence inconnue « ' + v + ' » : mensuel, trimestriel, semestriel ou annuel.');
  return f;
}

function category(v, kind) {
  const list = kind === 'bill' ? Core.BILL_CATEGORIES : Core.SUB_CATEGORIES;
  const hit = list.find((c) => norm(c) === norm(v));
  if (!hit) refuse('Catégorie inconnue « ' + v + ' ». Pour ' + (kind === 'bill' ? 'une charge' : 'un abonnement') + ' : ' + list.join(', ') + '.');
  return hit;
}

// ---------- Recherche par id ou par nom ----------

function norm(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim(); }

// Un élément par son id exact, sinon par son nom exact (sans tenir compte des majuscules ni des accents).
// Plusieurs éléments du même nom : refusé, pour ne jamais modifier le mauvais.
function find(list, ref, what) {
  if (ref === undefined || ref === true || ref === '') refuse('Indique ' + what + ' (id ou nom).');
  const byId = list.filter((x) => x.id === String(ref));
  if (byId.length === 1) return byId[0];
  const byName = list.filter((x) => typeof x.name === 'string' && norm(x.name) === norm(ref));
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) refuse('Plusieurs éléments s\'appellent « ' + ref + ' » : précise l\'id (' + byName.map((x) => x.id).join(', ') + ').');
  const close = list.filter((x) => typeof x.name === 'string' && norm(x.name).includes(norm(ref))).slice(0, 5);
  refuse('Introuvable : ' + what + ' « ' + ref + ' ».' + (close.length ? ' Tu voulais dire : ' + close.map((x) => x.name + ' (' + x.id + ')').join(', ') + ' ?' : ''));
}

function envelopeOf(doc, args) {
  if (args['hors-enveloppe']) return '';
  if (args.enveloppe === undefined) refuse('Choisis une enveloppe (--enveloppe <nom ou id>) ou --hors-enveloppe.');
  return find(doc.categories || [], args.enveloppe, 'l\'enveloppe').id;
}

function newId(list) {
  let id;
  do { id = Core.uid(); } while ((list || []).some((x) => x.id === id));
  return id;
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// ---------- Opérations d'écriture ----------
// Chacune modifie UNE entité du document (tel qu'il est sur le serveur) et renvoie { type, id, avant, apres }.
// Pas d'opération de suppression : un abonnement se met en pause.

// Échéance d'un objectif, comme dans l'app : soit une date (durée en mois à partir du mois en cours),
// soit un montant par mois sans échéance. Toute modification repart du mois en cours (start).
function goalTerm(args, v, g) {
  const perMonth = args['par-mois'], date = args['date-cible'];
  if (perMonth !== undefined && date !== undefined) refuse('--par-mois ou --date-cible, pas les deux : avec une date, Finy calcule le montant par mois.');
  const k = v.calc.curKey();
  if (date !== undefined) {
    if (!Core.isIsoDate(String(date)) || Core.iso(Core.parseIso(date)) !== date) refuse('La date cible doit être une date AAAA-MM-JJ : « ' + date + ' ».');
    const months = (+date.slice(0, 4) - +k.slice(0, 4)) * 12 + (+date.slice(5, 7) - +k.slice(5, 7));
    if (months < 1) refuse('La date cible doit tomber après le mois budgétaire en cours (' + k + ').');
    if (months > 600) refuse('La date cible est à plus de 50 ans.');
    return { open: false, months, start: k, monthly: 0 };
  }
  if (perMonth !== undefined) return { open: true, monthly: amount(perMonth, 'Le montant par mois (--par-mois)', true), months: 12, start: k };
  if (!g) return {};
  // Seule la cible change : la durée restante est gardée (comme dans l'app).
  return g.open ? { start: k } : { months: v.calc.goalPlan(Core.merge(null, { goals: [g] }).goals[0]).left, start: k };
}

const WRITES = {
  'ajouter-depense'(doc, args, v) {
    const item = {
      id: newId(doc.expenses), cat: envelopeOf(doc, args), amount: amount(args._[0] !== undefined ? args._[0] : args.montant),
      date: args.date !== undefined ? isoDay(args.date, v.today) : Core.iso(v.today), note: text(args.note, 60, 'La note'), ref: ''
    };
    doc.expenses = (doc.expenses || []).concat(item);
    return { type: 'expenses', id: item.id, avant: null, apres: item };
  },

  'modifier-depense'(doc, args, v) {
    const x = find(doc.expenses || [], args._[0], 'la dépense (son id, voir « finy depenses »)');
    const avant = clone(x);
    if (args.montant !== undefined) x.amount = amount(args.montant);
    if (args.enveloppe !== undefined || args['hors-enveloppe']) x.cat = envelopeOf(doc, args);
    if (args.date !== undefined) x.date = isoDay(args.date, v.today);
    if (args.note !== undefined) x.note = text(args.note, 60, 'La note');
    return { type: 'expenses', id: x.id, avant, apres: x };
  },

  'ajouter-revenu'(doc, args, v) {
    const item = {
      id: newId(doc.incomes), name: text(args.nom, 40, 'Le nom (--nom)', true),
      amount: amount(args._[0] !== undefined ? args._[0] : args.montant),
      month: args.mois !== undefined ? monthArg(args.mois, v.today) : v.calc.curKey()
    };
    doc.incomes = (doc.incomes || []).concat(item);
    return { type: 'incomes', id: item.id, avant: null, apres: item };
  },

  'modifier-revenu'(doc, args, v) {
    const x = find(doc.incomes || [], args._[0], 'le revenu');
    const avant = clone(x);
    if (args.nom !== undefined) x.name = text(args.nom, 40, 'Le nom', true);
    if (args.montant !== undefined) x.amount = amount(args.montant);
    if (args.mois !== undefined) x.month = monthArg(args.mois, v.today);
    return { type: 'incomes', id: x.id, avant, apres: x };
  },

  'ajouter-abonnement'(doc, args, v) {
    const kind = args.charge ? 'bill' : 'sub';
    const freq = args.frequence !== undefined ? frequency(args.frequence) : 'month';
    const item = {
      id: newId(doc.subs), name: text(args.nom, 60, 'Le nom (--nom)', true),
      amount: amount(args._[0] !== undefined ? args._[0] : args.montant),
      day: args.jour !== undefined ? intArg(args.jour, 1, 31, 'Le jour') : refuse('Indique le jour du prélèvement (--jour 1 à 31).'),
      frequency: freq,
      month: args.mois !== undefined ? intArg(args.mois, 1, 12, 'Le mois') - 1 : v.today.getMonth(),
      category: args.categorie !== undefined ? category(args.categorie, kind) : 'Autre',
      site: '', image: null,
      trialEnd: args['fin-essai'] !== undefined ? isoDay(args['fin-essai'], v.today, 'La fin de l\'essai') : '',
      paused: false, kind
    };
    if (args.site !== undefined) item.site = Core.normalizeSite(args.site) || refuse('Site invalide « ' + args.site + ' » (ex. netflix.com).');
    doc.subs = (doc.subs || []).concat(item);
    return { type: 'subs', id: item.id, avant: null, apres: item };
  },

  'modifier-abonnement'(doc, args, v) {
    const s = find(doc.subs || [], args._[0], 'l\'abonnement');
    const avant = clone(s);
    if (args.pause && args.reprendre) refuse('--pause ou --reprendre, pas les deux.');
    if (args.nom !== undefined) s.name = text(args.nom, 60, 'Le nom', true);
    if (args.montant !== undefined) s.amount = amount(args.montant);
    if (args.jour !== undefined) s.day = intArg(args.jour, 1, 31, 'Le jour');
    if (args.frequence !== undefined) s.frequency = frequency(args.frequence);
    if (args.mois !== undefined) s.month = intArg(args.mois, 1, 12, 'Le mois') - 1;
    if (args.categorie !== undefined) s.category = category(args.categorie, s.kind === 'bill' ? 'bill' : 'sub');
    if (args.site !== undefined) s.site = args.site === '' ? '' : (Core.normalizeSite(args.site) || refuse('Site invalide « ' + args.site + ' ».'));
    if (args['fin-essai'] !== undefined) s.trialEnd = args['fin-essai'] === '' ? '' : isoDay(args['fin-essai'], v.today, 'La fin de l\'essai');
    if (args.pause) s.paused = true;
    if (args.reprendre) s.paused = false;
    return { type: 'subs', id: s.id, avant, apres: s };
  },

  verser(doc, args, v) {
    const g = find(doc.goals || [], args._[0], 'l\'objectif');
    const n = amount(args._[1] !== undefined ? args._[1] : args.montant);
    const avant = clone(g);
    g.saved = Math.round(((Number(g.saved) || 0) + n) * 100) / 100;
    g.deposits = (Array.isArray(g.deposits) ? g.deposits : []).concat({ m: v.calc.curKey(), amount: n });
    if (g.deposits.length > 120) g.deposits = g.deposits.slice(-120);
    return { type: 'goals', id: g.id, avant, apres: g };
  },

  // Un retrait baisse « Déjà de côté » sans toucher aux versements (toujours positifs dans Finy).
  retirer(doc, args) {
    const g = find(doc.goals || [], args._[0], 'l\'objectif');
    const n = amount(args._[1] !== undefined ? args._[1] : args.montant);
    const saved = Number(g.saved) || 0;
    if (n > saved) refuse('Il n\'y a que ' + saved + ' € de côté sur « ' + g.name + ' » : impossible de retirer ' + n + ' €.');
    const avant = clone(g);
    g.saved = Math.round((saved - n) * 100) / 100;
    return { type: 'goals', id: g.id, avant, apres: g };
  },

  // ---------- Objectifs ----------

  'ajouter-objectif'(doc, args, v) {
    const goals = (doc.goals || []).concat(doc.archivedGoals || []);
    const name = text(args._[0] !== undefined ? args._[0] : args.nom, 40, 'Le nom de l\'objectif', true);
    if (goals.some((g) => norm(g.name) === norm(name))) refuse('Un objectif s\'appelle déjà « ' + name + ' » (peut-être archivé : voir « finy epargne »).');
    const item = {
      id: newId(goals), name, target: amount(args.cible, 'La cible (--cible)'),
      saved: args.deja !== undefined ? amount(args.deja, 'Le montant déjà de côté (--deja)', true) : 0,
      months: 12, start: v.calc.curKey(), open: true, monthly: 0, deposits: []
    };
    Object.assign(item, goalTerm(args, v, null));
    doc.goals = (doc.goals || []).concat(item);
    return { type: 'goals', id: item.id, avant: null, apres: item };
  },

  'modifier-objectif'(doc, args, v) {
    if (args.archiver && args.reactiver) refuse('--archiver ou --reactiver, pas les deux.');
    const active = doc.goals || [], archived = doc.archivedGoals || [];
    const g = args.reactiver ? find(archived, args._[0], 'l\'objectif archivé') : find(active, args._[0], 'l\'objectif');
    const avant = clone(g);
    if (args.nom !== undefined) {
      const name = text(args.nom, 40, 'Le nom', true);
      if (active.concat(archived).some((x) => x !== g && norm(x.name) === norm(name))) refuse('Un autre objectif s\'appelle déjà « ' + name + ' ».');
      g.name = name;
    }
    if (args.deja !== undefined) refuse('Pour changer ce qui est de côté, utilise « finy verser » ou « finy retirer ».');
    const termChanged = args.cible !== undefined || args['par-mois'] !== undefined || args['date-cible'] !== undefined;
    if (args.cible !== undefined) g.target = amount(args.cible, 'La cible (--cible)');
    if (termChanged) Object.assign(g, goalTerm(args, v, g));
    let type = 'goals';
    if (args.archiver) {
      doc.goals = active.filter((x) => x !== g);
      doc.archivedGoals = archived.concat(g);
      type = 'archivedGoals';
    } else if (args.reactiver) {
      doc.archivedGoals = archived.filter((x) => x !== g);
      doc.goals = active.concat(g);
    }
    return { type, id: g.id, avant, apres: g, etat: args.archiver ? 'archivé' : args.reactiver ? 'réactivé' : undefined, needsArchive: !!(args.archiver || args.reactiver) };
  },

  // ---------- Épargne fixe et salaire ----------

  'modifier-epargne-fixe'(doc, args) {
    const avant = { savings: Number(doc.savings) || 0 };
    doc.savings = amount(args._[0] !== undefined ? args._[0] : args.montant, 'L\'épargne fixe', true);
    return { type: 'epargneFixe', id: null, avant, apres: { savings: doc.savings } };
  },

  'modifier-salaire'(doc, args) {
    doc.settings = doc.settings || {};
    const avant = { salary: Number(doc.salary) || 0, payday: doc.settings.payday || 1 };
    if (args._[0] !== undefined || args.montant !== undefined) doc.salary = amount(args._[0] !== undefined ? args._[0] : args.montant, 'Le salaire');
    if (args['jour-de-paie'] !== undefined) doc.settings.payday = intArg(args['jour-de-paie'], 1, 28, 'Le jour de paie');
    if (args._[0] === undefined && args.montant === undefined && args['jour-de-paie'] === undefined) refuse('Indique le salaire (ex. 1175) et/ou --jour-de-paie J.');
    return { type: 'salaire', id: null, avant, apres: { salary: Number(doc.salary) || 0, payday: doc.settings.payday } };
  },

  // ---------- Enveloppes ----------

  'ajouter-enveloppe'(doc, args, v) {
    const all = (doc.categories || []).concat(doc.archivedCategories || []);
    const name = text(args._[0] !== undefined ? args._[0] : args.nom, 40, 'Le nom de l\'enveloppe', true);
    if (all.some((c) => norm(c.name) === norm(name))) refuse('Une enveloppe s\'appelle déjà « ' + name + ' » (peut-être archivée : voir « finy enveloppes »).');
    const item = { id: newId(all), name, amount: amount(args.budget, 'Le budget (--budget)'), carry: !!args.report, carryFrom: args.report ? v.calc.curKey() : null };
    doc.categories = (doc.categories || []).concat(item);
    return { type: 'categories', id: item.id, avant: null, apres: item };
  },

  'modifier-enveloppe'(doc, args, v) {
    if (args.archiver && args.reactiver) refuse('--archiver ou --reactiver, pas les deux.');
    if (args.report && args['sans-report']) refuse('--report ou --sans-report, pas les deux.');
    const active = doc.categories || [], archived = doc.archivedCategories || [];
    const c = args.reactiver ? find(archived, args._[0], 'l\'enveloppe archivée') : find(active, args._[0], 'l\'enveloppe');
    const avant = clone(c);
    if (args.nom !== undefined) {
      const name = text(args.nom, 40, 'Le nom', true);
      if (active.concat(archived).some((x) => x !== c && norm(x.name) === norm(name))) refuse('Une autre enveloppe s\'appelle déjà « ' + name + ' ».');
      c.name = name;
    }
    if (args.budget !== undefined) c.amount = amount(args.budget, 'Le budget (--budget)');
    // Le report compte à partir du mois où il est activé (comme dans l'app).
    if (args.report && !c.carry) { c.carry = true; c.carryFrom = v.calc.curKey(); }
    if (args['sans-report']) { c.carry = false; c.carryFrom = null; }
    let type = 'categories';
    if (args.archiver) {
      const spent = v.calc.spentIn(c.id);
      if (spent > 0) refuse('« ' + c.name + ' » a déjà ' + spent + ' € de dépenses ce mois-ci : archive-la le mois prochain, ou mets son budget au minimum d\'ici là.');
      doc.categories = active.filter((x) => x !== c);
      doc.archivedCategories = archived.concat(c);
      type = 'archivedCategories';
    } else if (args.reactiver) {
      doc.archivedCategories = archived.filter((x) => x !== c);
      doc.categories = active.concat(c);
    }
    return { type, id: c.id, avant, apres: c, etat: args.archiver ? 'archivé' : args.reactiver ? 'réactivé' : undefined, needsArchive: !!(args.archiver || args.reactiver) };
  }
};

// Vérifie que l'app gardera ce qui a été modifié tel quel (même nettoyage que merge() dans l'app).
// Les champs non touchés par la commande ne sont pas jugés : c'est l'app qui les a écrits.
const SCALARS = {
  epargneFixe: (c) => ({ savings: c.savings }),
  salaire: (c) => ({ salary: c.salary, payday: c.settings.payday })
};

function checkRoundTrip(doc, change) {
  const cleanDoc = Core.merge(null, doc);
  const clean = SCALARS[change.type] ? SCALARS[change.type](cleanDoc) : (cleanDoc[change.type] || []).find((x) => x.id === change.id);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const bad = !clean || Object.keys(change.apres).some((k) =>
    !same(clean[k], change.apres[k]) && !(change.avant && same(change.avant[k], change.apres[k])));
  if (bad) throw new FinyError('Modification refusée : l\'app ne la garderait pas telle quelle (rien n\'a été envoyé).', 1);
}

// Ce que la modification change au mois en cours : ce qui reste libre et le budget par jour.
function impact(before, after, now) {
  const a = view(before, now).calc.totals(), b = view(after, now).calc.totals();
  const r = (n) => Math.round(n * 100) / 100;
  return { libre: { avant: r(a.free), apres: r(b.free) }, parJour: { avant: r(a.daily), apres: r(b.daily) } };
}

// Les objectifs et enveloppes archivés n'existent que depuis la V0.35 de l'app. Une version plus ancienne
// les effacerait à sa prochaine synchro : on vérifie la version déployée avant d'archiver.
async function checkArchiveSupport(cfg) {
  let version = '';
  try { version = (await (await fetch(cfg.url + '/health', { signal: AbortSignal.timeout(10000) })).json()).version || ''; } catch (e) { /* vérifié plus bas */ }
  const m = /^V0\.(\d+)/.exec(version);
  if (version !== 'dev' && (!m || +m[1] < 35)) {
    throw new FinyError('Archiver demande Finy V0.35 ou plus sur Celestia (version déployée : ' + (version || 'inconnue') + '). Lance d\'abord « sh deploy/deployer.sh », puis rouvre Finy sur tes appareils.', 1);
  }
}

// ---------- Journal et copies locales ----------

function ensureStateDir() { fs.mkdirSync(path.join(STATE_DIR, 'copies'), { recursive: true, mode: 0o700 }); }

// Copie du budget tel qu'il était sur le serveur avant la modification (10 gardées).
function keepCopy(remote) {
  ensureStateDir();
  const dir = path.join(STATE_DIR, 'copies');
  const file = path.join(dir, 'finy-rev' + remote.rev + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify(remote), { mode: 0o600 });
  fs.readdirSync(dir).filter((f) => /^finy-rev\d+-.*\.json$/.test(f)).sort((a, b) => fs.statSync(path.join(dir, b)).mtimeMs - fs.statSync(path.join(dir, a)).mtimeMs)
    .slice(COPIES_KEEP).forEach((f) => fs.unlinkSync(path.join(dir, f)));
  return file;
}

function journal(entry) {
  ensureStateDir();
  fs.appendFileSync(path.join(STATE_DIR, 'journal.jsonl'), JSON.stringify(entry) + '\n', { mode: 0o600 });
}

// ---------- Écriture avec le protocole de synchro ----------

// Relit le budget, applique l'opération, l'envoie avec la révision lue. Si un appareil est passé
// entre-temps (409), on recommence sur la version à jour (3 essais).
async function write(cfg, command, args, opts) {
  opts = opts || {};
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await fetchDoc(cfg);
    const doc = clone(remote.data);
    const v = view(doc, opts.now);
    const change = WRITES[command](doc, args, v);
    checkRoundTrip(doc, change);
    if (change.needsArchive && attempt === 0) await checkArchiveSupport(cfg);
    const result = { commande: command, type: change.type, id: change.id, avant: change.avant, apres: change.apres };
    if (change.etat) result.etat = change.etat;
    result.impact = impact(remote.data, doc, opts.now);
    if (opts.simulate) return Object.assign(result, { simulation: true });
    const copy = opts.noCopy ? null : keepCopy(remote);
    const res = await api(cfg, 'PUT', { baseRev: remote.rev, data: doc });
    if (res.status === 409) continue;
    const entry = Object.assign({ date: new Date().toISOString(), revAvant: remote.rev, revApres: res.body.rev }, result);
    if (!opts.noCopy) journal(entry);
    return Object.assign(result, { rev: res.body.rev, copie: copy });
  }
  throw new FinyError('Le serveur était occupé (d\'autres appareils synchronisaient) : réessaie dans un instant.', 2);
}

// ---------- Lectures ----------

const r2 = (n) => Math.round(n * 100) / 100;

function periodInfo(v) {
  const p = v.calc.period();
  return { mois: p.key, debut: Core.iso(p.start), fin: Core.iso(p.end), joursRestants: Math.max(1, Core.diffDays(p.end, v.today) + 1) };
}

const READS = {
  resume(v) {
    const t = v.calc.totals();
    return {
      periode: periodInfo(v),
      salaire: r2(v.state.salary), revenusEnPlus: r2(t.extras), revenus: r2(t.income),
      epargneFixe: r2(v.state.savings), objectifsDuMois: r2(t.goals),
      abonnements: r2(t.subs), charges: r2(t.bills),
      enveloppesReservees: r2(t.cats), depensesHorsEnveloppe: r2(t.loose),
      depenseCeMois: r2(t.spent),
      resteApresFixes: r2(t.rest), libre: r2(t.free), parJour: r2(t.daily),
      totalDejaDeCote: r2(v.state.goals.reduce((a, g) => a + g.saved, 0))
    };
  },

  abonnements(v, args) {
    const kind = args.charges ? 'bill' : args.tous ? null : 'sub';
    const list = v.state.subs.filter((s) => (kind ? (kind === 'bill') === (s.kind === 'bill') : true));
    const items = list.map((s) => ({
      id: s.id, nom: s.name, type: s.kind === 'bill' ? 'charge' : 'abonnement', montant: s.amount,
      frequence: FREQ_OUT[s.frequency], parMois: r2(s.paused ? 0 : s.amount / (Core.EVERY[s.frequency] || 1)),
      jour: s.day, prochainPrelevement: s.paused ? null : Core.iso(v.calc.nextDate(s, v.today)),
      categorie: s.category, enPause: s.paused, finEssai: s.trialEnd || null, site: s.site || null,
      compteCeMois: r2(v.calc.costThisMonth(s))
    })).sort((a, b) => (a.enPause - b.enPause) || String(a.prochainPrelevement).localeCompare(String(b.prochainPrelevement)));
    return {
      periode: periodInfo(v),
      totalMensualise: r2(items.reduce((a, s) => a + s.parMois, 0)),
      totalCeMois: r2(items.reduce((a, s) => a + s.compteCeMois, 0)),
      totalParAn: r2(items.reduce((a, s) => a + s.parMois * 12, 0)),
      elements: items
    };
  },

  epargne(v) {
    const goals = v.state.goals.map((g) => {
      const p = v.calc.goalPlan(g);
      return {
        id: g.id, nom: g.name, objectif: g.target, dejaDeCote: g.saved, progression: Math.round(p.progress * 1000) / 10,
        reste: r2(p.missing), parMois: r2(p.monthly), verseCeMois: r2(p.paid), resteAVerserCeMois: r2(p.toGo),
        sansEcheance: g.open, fin: p.end ? Core.monthKey(p.end) : null, atteint: p.done
      };
    });
    return {
      periode: periodInfo(v),
      epargneFixeParMois: r2(v.state.savings),
      objectifsParMois: r2(goals.reduce((a, g) => a + g.parMois, 0)),
      totalDejaDeCote: r2(goals.reduce((a, g) => a + g.dejaDeCote, 0)),
      objectifs: goals,
      // Archivés : hors des calculs, réactivables avec « finy modifier-objectif NOM --reactiver ».
      archives: v.state.archivedGoals.map((g) => ({ id: g.id, nom: g.name, objectif: g.target, dejaDeCote: g.saved }))
    };
  },

  enveloppes(v) {
    const items = v.state.categories.map((c) => {
      const spent = v.calc.spentIn(c.id), avail = v.calc.catAvail(c);
      return { id: c.id, nom: c.name, budget: c.amount, report: c.carry, disponible: r2(avail), depense: r2(spent), reste: r2(avail - spent) };
    });
    return {
      periode: periodInfo(v), horsEnveloppe: r2(v.calc.looseSpent()), enveloppes: items,
      archivees: v.state.archivedCategories.map((c) => ({ id: c.id, nom: c.name, budget: c.amount, report: c.carry }))
    };
  },

  // Les valeurs autorisées : catégories des abonnements et des charges, et enveloppes des dépenses.
  categories(v) {
    return {
      abonnements: Core.SUB_CATEGORIES.slice(), charges: Core.BILL_CATEGORIES.slice(),
      enveloppes: v.state.categories.map((c) => ({ id: c.id, nom: c.name })),
      enveloppesArchivees: v.state.archivedCategories.map((c) => ({ id: c.id, nom: c.name })),
      depenses: 'Une dépense va dans une enveloppe (--enveloppe NOM) ou hors enveloppe (--hors-enveloppe).'
    };
  },

  depenses(v, args) {
    const p = v.calc.period();
    const du = args.du !== undefined ? isoDayLoose(args.du, 'du') : Core.iso(p.start);
    const au = args.au !== undefined ? isoDayLoose(args.au, 'au') : Core.iso(p.end);
    const lim = args.limite !== undefined ? intArg(args.limite, 1, 200, 'La limite') : 50;
    let cat = null;
    if (args['hors-enveloppe']) cat = '';
    else if (args.enveloppe !== undefined) cat = find(v.state.categories, args.enveloppe, 'l\'enveloppe').id;
    const names = {};
    v.state.categories.forEach((c) => { names[c.id] = c.name; });
    const all = v.state.expenses.filter((x) => x.date >= du && x.date <= au && (cat === null || x.cat === cat))
      .sort((a, b) => b.date.localeCompare(a.date));
    return {
      du, au, total: r2(all.reduce((a, x) => a + x.amount, 0)), nombre: all.length, affichees: Math.min(lim, all.length),
      depenses: all.slice(0, lim).map((x) => ({ id: x.id, date: x.date, montant: x.amount, enveloppe: x.cat ? (names[x.cat] || x.cat) : null, note: x.note || null, importee: !!x.ref }))
    };
  },

  revenus(v, args) {
    const k = args.mois !== undefined ? (Core.isMonthKey(String(args.mois)) ? args.mois : refuse('Le mois doit être au format AAAA-MM.')) : v.calc.curKey();
    const extras = v.state.incomes.filter((i) => i.month === k).map((i) => ({ id: i.id, nom: i.name, montant: i.amount, mois: i.month }));
    return { mois: k, salaire: r2(v.state.salary), revenusEnPlus: extras, total: r2(v.state.salary + extras.reduce((a, i) => a + i.montant, 0)) };
  }
};

function isoDayLoose(v, what) {
  if (!Core.isIsoDate(String(v)) || Core.iso(Core.parseIso(v)) !== v) refuse('--' + what + ' doit être une date AAAA-MM-JJ : « ' + v + ' ».');
  return v;
}

async function read(cfg, command, args, opts) {
  const remote = await fetchDoc(cfg);
  const v = view(remote.data, (opts || {}).now);
  return Object.assign(READS[command](v, args), { rev: remote.rev, synchroniseLe: remote.updated });
}

module.exports = {
  FinyError, READS, WRITES, readKeychainToken, read, write, loadConfig, readConfigFile, writeConfigFile, CONFIG_FILE, STATE_DIR,
  KEYCHAIN_SERVICE, MAX_AMOUNT, FREQ_OUT, view
};
