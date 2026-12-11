/* Tests du CLI finy contre le vrai serveur Finy (server/server.js), lancé sur un port local avec des données
   temporaires. Lancer depuis la racine du dépôt :  node --test tests/   (Node 22 ou plus) */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const TOKEN = 'x'.repeat(48);
const PORT = 3290 + Math.floor(Math.random() * 9);
const URL_ = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'finy-cli-'));
process.env.FINY_STATE_DIR = path.join(TMP, 'state');
process.env.FINY_CONFIG = path.join(TMP, 'config.json');
const lib = require('../cli/lib.js');
const Core = require('../core.js');
const cfg = { url: URL_, token: TOKEN };
const NOW = '2026-11-04T12:00:00';

let server;

function iso(d) { return Core.iso(d); }
const today = new Date();
const todayIso = iso(today);

function seed() {
  return {
    v: 1, salary: 1200, savings: 100,
    categories: [{ id: 'c1', name: 'Alimentation', amount: 300, carry: false, carryFrom: null }, { id: 'c2', name: 'Essence', amount: 100, carry: false, carryFrom: null }],
    subs: [
      { id: 's1', name: 'Netflix', amount: 14.99, day: 5, frequency: 'month', month: 0, category: 'Streaming', site: 'netflix.com', image: null, trialEnd: '', paused: false, kind: 'sub' },
      { id: 's2', name: 'Assurance', amount: 120, day: 10, frequency: 'year', month: 2, category: 'Assurance', site: '', image: null, trialEnd: '', paused: false, kind: 'bill' },
      { id: 's3', name: 'Doublon', amount: 1, day: 1, frequency: 'month', month: 0, category: 'Autre', site: '', image: null, trialEnd: '', paused: false, kind: 'sub' },
      { id: 's4', name: 'doublon', amount: 2, day: 1, frequency: 'month', month: 0, category: 'Autre', site: '', image: null, trialEnd: '', paused: false, kind: 'sub' }
    ],
    goals: [{ id: 'g1', name: 'Voiture', target: 3000, saved: 500, months: 24, start: '2026-01', open: false, monthly: 0, deposits: [] }],
    incomes: [], expenses: [{ id: 'e1', cat: 'c1', amount: 42.5, date: '2026-11-02', note: 'Courses', ref: '' }],
    rules: {}, history: {}, profile: { name: 'Test', photo: null },
    meta: { since: '2026-01-01', lastExport: null, backupSnooze: null, onboarded: '2026-01-01', firstSteps: null },
    settings: { theme: 'system', homeCount: 3, annualMode: 'actual', alertDays: 5, payday: 1, reminders: { enabled: false, daysBefore: 3, sameDay: true, background: false } }
  };
}

async function put(data) {
  const cur = await (await fetch(URL_ + '/api/sync', { headers: { Authorization: 'Bearer ' + TOKEN } })).json();
  const res = await fetch(URL_ + '/api/sync', { method: 'PUT', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ baseRev: cur.rev, data }) });
  assert.equal(res.status, 200);
}

async function remote() {
  return (await fetch(URL_ + '/api/sync', { headers: { Authorization: 'Bearer ' + TOKEN } })).json();
}

function cli(args, env) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'cli', 'finy.js'), ...args], {
    encoding: 'utf8', env: Object.assign({}, process.env, { FINY_URL: URL_, FINY_SYNC_TOKEN: TOKEN }, env || {})
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test.before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'server', 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), FINY_SYNC_TOKEN: TOKEN, FINY_DATA_DIR: path.join(TMP, 'data') }),
    stdio: 'ignore'
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(URL_ + '/health')).ok) return; } catch (e) { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('serveur pas démarré');
});

test.after(() => { server.kill(); fs.rmSync(TMP, { recursive: true, force: true }); });

test.beforeEach(async () => { await put(seed()); });

// ---------- Lectures ----------

test('resume : mêmes chiffres que les calculs de l\'app', async () => {
  const r = await lib.read(cfg, 'resume', { _: [] }, { now: NOW });
  const st = Core.merge(null, seed());
  const t = Core.bind(() => st, () => new Date(2026, 10, 4)).totals();
  assert.equal(r.periode.mois, '2026-11');
  assert.equal(r.revenus, 1200);
  assert.equal(r.abonnements, Math.round(t.subs * 100) / 100);
  assert.equal(r.libre, Math.round(t.free * 100) / 100);
  assert.equal(r.totalDejaDeCote, 500);
});

test('abonnements : abonnements seuls par défaut, total mensualisé', async () => {
  const r = await lib.read(cfg, 'abonnements', { _: [] }, { now: NOW });
  assert.deepEqual(r.elements.map((s) => s.id).sort(), ['s1', 's3', 's4']);
  assert.equal(r.totalMensualise, 17.99);
  const c = await lib.read(cfg, 'abonnements', { _: [], charges: true }, { now: NOW });
  assert.equal(c.elements.length, 1);
  assert.equal(c.elements[0].parMois, 10);
  assert.equal(c.elements[0].prochainPrelevement, '2027-03-10');
});

test('epargne, enveloppes, depenses, revenus', async () => {
  const e = await lib.read(cfg, 'epargne', { _: [] }, { now: NOW });
  assert.equal(e.objectifs[0].progression, 16.7);
  const env = await lib.read(cfg, 'enveloppes', { _: [] }, { now: NOW });
  assert.equal(env.enveloppes[0].reste, 257.5);
  const d = await lib.read(cfg, 'depenses', { _: [], enveloppe: 'alimentation' }, { now: NOW });
  assert.equal(d.total, 42.5);
  assert.equal(d.depenses[0].enveloppe, 'Alimentation');
  const rv = await lib.read(cfg, 'revenus', { _: [] }, { now: NOW });
  assert.equal(rv.total, 1200);
});

// ---------- Écritures ----------

test('ajouter-depense : ajoutée sur le serveur, gardée par l\'app, notée au journal', async () => {
  const before = await remote();
  const r = await lib.write(cfg, 'ajouter-depense', { _: ['12,5'], enveloppe: 'Essence', note: 'Plein <b>' });
  assert.equal(r.avant, null);
  assert.deepEqual({ cat: r.apres.cat, amount: r.apres.amount, date: r.apres.date, note: r.apres.note }, { cat: 'c2', amount: 12.5, date: todayIso, note: 'Plein b' });
  const after = await remote();
  assert.equal(after.rev, before.rev + 1);
  assert.equal(Core.merge(null, after.data).expenses.find((x) => x.id === r.id).amount, 12.5);
  // Rien d'autre n'a bougé.
  const rest = Object.assign({}, after.data, { expenses: before.data.expenses });
  assert.deepEqual(rest, before.data);
  const log = fs.readFileSync(path.join(process.env.FINY_STATE_DIR, 'journal.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(log[log.length - 1].id, r.id);
  assert.ok(fs.existsSync(r.copie));
});

test('--simuler : avant / après sans rien envoyer', async () => {
  const before = await remote();
  const r = await lib.write(cfg, 'modifier-abonnement', { _: ['netflix'], montant: '15,99' }, { simulate: true });
  assert.equal(r.simulation, true);
  assert.equal(r.avant.amount, 14.99);
  assert.equal(r.apres.amount, 15.99);
  assert.equal((await remote()).rev, before.rev);
});

test('modifier-abonnement : pause, puis reprise', async () => {
  const r = await lib.write(cfg, 'modifier-abonnement', { _: ['Netflix'], pause: true });
  assert.equal(r.avant.paused, false);
  assert.equal(r.apres.paused, true);
  const back = await lib.write(cfg, 'modifier-abonnement', { _: ['s1'], reprendre: true, jour: '7' });
  assert.equal(back.apres.paused, false);
  assert.equal(back.apres.day, 7);
});

test('modifier un élément écrit par une ancienne version (champs manquants)', async () => {
  const data = seed();
  data.subs[0] = { id: 's1', name: 'Netflix', amount: 14.99, day: 5 };
  await put(data);
  const r = await lib.write(cfg, 'modifier-abonnement', { _: ['Netflix'], pause: true });
  assert.equal(r.apres.paused, true);
  assert.equal(Core.merge(null, (await remote()).data).subs[0].paused, true);
});

test('ajouter-abonnement et ajouter-revenu', async () => {
  const s = await lib.write(cfg, 'ajouter-abonnement', { _: ['9,99'], nom: 'Spotify', jour: '12', categorie: 'streaming', site: 'https://www.spotify.com/fr' });
  assert.equal(s.apres.category, 'Streaming');
  assert.equal(s.apres.site, 'spotify.com');
  assert.equal(s.apres.frequency, 'month');
  const c = await lib.write(cfg, 'ajouter-abonnement', { _: ['600'], nom: 'Loyer', jour: '5', charge: true, categorie: 'Logement' });
  assert.equal(c.apres.kind, 'bill');
  const i = await lib.write(cfg, 'ajouter-revenu', { _: ['80'], nom: 'Remboursement', mois: Core.monthKey(today) });
  assert.equal(i.apres.month, Core.monthKey(today));
});

test('verser puis retirer sur un objectif', async () => {
  const v = await lib.write(cfg, 'verser', { _: ['Voiture', '50'] });
  assert.equal(v.apres.saved, 550);
  assert.equal(v.apres.deposits.length, 1);
  const r = await lib.write(cfg, 'retirer', { _: ['Voiture', '20,5'] });
  assert.equal(r.apres.saved, 529.5);
  assert.equal(r.apres.deposits.length, 1);
  await assert.rejects(lib.write(cfg, 'retirer', { _: ['Voiture', '9000'] }), /impossible de retirer/);
});

test('conflit : un appareil synchronise pendant l\'écriture, rien n\'est perdu', async () => {
  const realFetch = global.fetch;
  let injected = false;
  global.fetch = async (url, init) => {
    if (init && init.method === 'PUT' && !injected) {
      injected = true;
      const cur = await (await realFetch(URL_ + '/api/sync', { headers: { Authorization: 'Bearer ' + TOKEN } })).json();
      cur.data.expenses.push({ id: 'iphone', cat: '', amount: 3, date: todayIso, note: 'Café', ref: '' });
      await realFetch(URL_ + '/api/sync', { method: 'PUT', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ baseRev: cur.rev, data: cur.data }) });
    }
    return realFetch(url, init);
  };
  try {
    const r = await lib.write(cfg, 'ajouter-depense', { _: ['7'], 'hors-enveloppe': true });
    const ids = (await remote()).data.expenses.map((x) => x.id);
    assert.ok(ids.includes('iphone'));
    assert.ok(ids.includes(r.id));
  } finally { global.fetch = realFetch; }
});

// ---------- Garde-fous ----------

test('validation : montants, dates, enveloppes, noms ambigus', async () => {
  const before = await remote();
  const bad = [
    ['ajouter-depense', { _: ['-5'], enveloppe: 'Essence' }, /nombre positif/],
    ['ajouter-depense', { _: ['0'], enveloppe: 'Essence' }, /supérieur à 0/],
    ['ajouter-depense', { _: ['1.234'], enveloppe: 'Essence' }, /2 décimales/],
    ['ajouter-depense', { _: ['10001'], enveloppe: 'Essence' }, /plafond/],
    ['ajouter-depense', { _: ['5'] }, /Choisis une enveloppe/],
    ['ajouter-depense', { _: ['5'], enveloppe: 'Sorties' }, /Introuvable/],
    ['ajouter-depense', { _: ['5'], enveloppe: 'Essence', date: '2026-02-30' }, /n'existe pas/],
    ['ajouter-depense', { _: ['5'], enveloppe: 'Essence', date: iso(new Date(today.getFullYear() + 2, 0, 1)) }, /futur/],
    ['ajouter-depense', { _: ['5'], enveloppe: 'Essence', note: 'x'.repeat(61) }, /60 au plus/],
    ['modifier-abonnement', { _: ['Doublon'], montant: '3' }, /Plusieurs éléments/],
    ['modifier-abonnement', { _: ['Netflix'], categorie: 'Logement' }, /Catégorie inconnue/],
    ['modifier-abonnement', { _: ['Netflix'], pause: true, reprendre: true }, /pas les deux/],
    ['ajouter-abonnement', { _: ['5'], nom: 'X' }, /jour du prélèvement/],
    ['ajouter-abonnement', { _: ['5'], nom: 'X', jour: '32' }, /entre 1 et 31/],
    ['ajouter-abonnement', { _: ['5'], nom: 'X', jour: '3', frequence: 'hebdo' }, /Fréquence inconnue/],
    ['ajouter-revenu', { _: ['5'] }, /nom/i],
    ['modifier-depense', { _: ['nexistepas'], montant: '3' }, /Introuvable/]
  ];
  for (const [cmd, args, re] of bad) await assert.rejects(lib.write(cfg, cmd, args), re, cmd + ' ' + JSON.stringify(args));
  assert.equal((await remote()).rev, before.rev);
});

test('pas de commande de suppression', () => {
  assert.deepEqual(Object.keys(lib.WRITES).filter((k) => /suppr|effac|delete/i.test(k)), []);
});

// ---------- Ligne de commande ----------

test('cli : JSON, codes de sortie, code refusé', () => {
  const ok = cli(['resume', '--json']);
  assert.equal(ok.code, 0);
  assert.equal(JSON.parse(ok.out).revenus, 1200);
  const refused = cli(['ajouter-depense', 'abc', '--hors-enveloppe', '--json']);
  assert.equal(refused.code, 1);
  assert.match(JSON.parse(refused.out).erreur, /nombre positif/);
  const token = cli(['resume'], { FINY_SYNC_TOKEN: 'y'.repeat(48) });
  assert.equal(token.code, 2);
  assert.match(token.err, /refusé/);
  const unknown = cli(['supprimer', 's1']);
  assert.equal(unknown.code, 1);
  const help = cli(['aide']);
  assert.match(help.out, /ajouter-depense/);
});

test('cli : texte lisible avec avant / après', () => {
  const r = cli(['modifier-abonnement', 'Netflix', '--montant', '15,99']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /montant\s+14\.99 → 15\.99/);
});

// ---------- Objectifs, épargne fixe, enveloppes, salaire ----------

test('ajouter-objectif : date cible, par mois, sans échéance', async () => {
  const sim = await lib.write(cfg, 'ajouter-objectif', { _: ['Japon'], cible: '3000', 'date-cible': '2027-11-15', deja: '200' }, { simulate: true, now: NOW });
  assert.equal(sim.simulation, true);
  assert.deepEqual({ open: sim.apres.open, months: sim.apres.months, start: sim.apres.start, saved: sim.apres.saved }, { open: false, months: 12, start: '2026-11', saved: 200 });
  assert.ok(sim.impact.libre.apres < sim.impact.libre.avant);
  const p = await lib.write(cfg, 'ajouter-objectif', { _: ['Permis'], cible: '1500', 'par-mois': '100' });
  assert.deepEqual({ open: p.apres.open, monthly: p.apres.monthly }, { open: true, monthly: 100 });
  const o = await lib.write(cfg, 'ajouter-objectif', { _: ['Coussin'], cible: '2000' });
  assert.deepEqual({ open: o.apres.open, monthly: o.apres.monthly }, { open: true, monthly: 0 });
  const e = await lib.read(cfg, 'epargne', { _: [] });
  assert.deepEqual(e.objectifs.map((g) => g.nom).sort(), ['Coussin', 'Permis', 'Voiture']);
});

test('modifier-objectif : cible, nom, archiver puis réactiver', async () => {
  const m = await lib.write(cfg, 'modifier-objectif', { _: ['voiture'], cible: '4000', nom: 'Voiture neuve' }, { now: NOW });
  assert.equal(m.avant.target, 3000);
  assert.equal(m.apres.target, 4000);
  assert.equal(m.apres.name, 'Voiture neuve');
  const a = await lib.write(cfg, 'modifier-objectif', { _: ['Voiture neuve'], archiver: true });
  assert.equal(a.etat, 'archivé');
  let e = await lib.read(cfg, 'epargne', { _: [] });
  assert.equal(e.objectifs.length, 0);
  assert.equal(e.archives[0].nom, 'Voiture neuve');
  assert.equal(e.totalDejaDeCote, 0);
  // Gardé par l'app (merge) dans la liste des archivés.
  assert.equal(Core.merge(null, (await remote()).data).archivedGoals[0].id, 'g1');
  await assert.rejects(lib.write(cfg, 'verser', { _: ['Voiture neuve', '10'] }), /Introuvable/);
  const r = await lib.write(cfg, 'modifier-objectif', { _: ['g1'], reactiver: true });
  assert.equal(r.etat, 'réactivé');
  e = await lib.read(cfg, 'epargne', { _: [] });
  assert.equal(e.objectifs[0].id, 'g1');
  assert.equal(e.archives.length, 0);
});

test('modifier-epargne-fixe : impact sur libre et par jour', async () => {
  const sim = await lib.write(cfg, 'modifier-epargne-fixe', { _: ['150'] }, { simulate: true, now: NOW });
  assert.deepEqual(sim.avant, { savings: 100 });
  assert.deepEqual(sim.apres, { savings: 150 });
  assert.equal(Math.round((sim.impact.libre.avant - sim.impact.libre.apres) * 100) / 100, 50);
  assert.ok(sim.impact.parJour.apres < sim.impact.parJour.avant);
  const w = await lib.write(cfg, 'modifier-epargne-fixe', { _: ['0'] });
  assert.equal(w.apres.savings, 0);
  assert.equal((await remote()).data.savings, 0);
});

test('modifier-salaire : montant et jour de paie', async () => {
  const w = await lib.write(cfg, 'modifier-salaire', { _: ['1300'], 'jour-de-paie': '10' });
  assert.deepEqual(w.avant, { salary: 1200, payday: 1 });
  assert.deepEqual(w.apres, { salary: 1300, payday: 10 });
  const r = await lib.read(cfg, 'resume', { _: [] }, { now: NOW });
  assert.equal(r.periode.debut, '2026-10-10');
  const d = await lib.write(cfg, 'modifier-salaire', { _: [], 'jour-de-paie': '1' });
  assert.deepEqual(d.apres, { salary: 1300, payday: 1 });
});

test('enveloppes : ajouter, modifier, report, archiver, réactiver', async () => {
  const a = await lib.write(cfg, 'ajouter-enveloppe', { _: ['Cadeaux'], budget: '40', report: true }, { now: NOW });
  assert.deepEqual({ amount: a.apres.amount, carry: a.apres.carry, carryFrom: a.apres.carryFrom }, { amount: 40, carry: true, carryFrom: '2026-11' });
  const m = await lib.write(cfg, 'modifier-enveloppe', { _: ['cadeaux'], budget: '50', 'sans-report': true });
  assert.deepEqual({ amount: m.apres.amount, carry: m.apres.carry, carryFrom: m.apres.carryFrom }, { amount: 50, carry: false, carryFrom: null });
  const ar = await lib.write(cfg, 'modifier-enveloppe', { _: ['Cadeaux'], archiver: true });
  assert.equal(ar.etat, 'archivé');
  const env = await lib.read(cfg, 'enveloppes', { _: [] });
  assert.ok(!env.enveloppes.some((c) => c.nom === 'Cadeaux'));
  assert.equal(env.archivees[0].nom, 'Cadeaux');
  await assert.rejects(lib.write(cfg, 'ajouter-depense', { _: ['5'], enveloppe: 'Cadeaux' }), /Introuvable/);
  await assert.rejects(lib.write(cfg, 'ajouter-enveloppe', { _: ['cadeaux'], budget: '10' }), /déjà/);
  const re = await lib.write(cfg, 'modifier-enveloppe', { _: ['Cadeaux'], reactiver: true });
  assert.equal(re.etat, 'réactivé');
  const cats = await lib.read(cfg, 'categories', { _: [] });
  assert.ok(cats.enveloppes.some((c) => c.nom === 'Cadeaux'));
  assert.ok(cats.abonnements.includes('Streaming'));
  assert.ok(cats.charges.includes('Logement'));
});

test('enveloppe avec des dépenses ce mois-ci : archivage refusé', async () => {
  const data = seed();
  data.expenses[0].date = todayIso;
  await put(data);
  await assert.rejects(lib.write(cfg, 'modifier-enveloppe', { _: ['Alimentation'], archiver: true }), /mois prochain/);
});

test('archiver : refusé si l\'app déployée est trop ancienne', async () => {
  const realFetch = global.fetch;
  global.fetch = async (url, init) => (String(url).endsWith('/health')
    ? new Response(JSON.stringify({ ok: true, version: 'V0.34 (abc)' }))
    : realFetch(url, init));
  try {
    await assert.rejects(lib.write(cfg, 'modifier-objectif', { _: ['Voiture'], archiver: true }), /V0\.35/);
  } finally { global.fetch = realFetch; }
});

test('nouvelles commandes : noms ambigus, montants négatifs ou nuls refusés', async () => {
  const data = seed();
  data.goals.push(Object.assign({}, data.goals[0], { id: 'g2', name: 'VOITURE' }));
  data.categories.push({ id: 'c3', name: 'essence', amount: 20, carry: false, carryFrom: null });
  await put(data);
  const before = await remote();
  const bad = [
    ['modifier-objectif', { _: ['Voiture'], cible: '10' }, /Plusieurs éléments/],
    ['modifier-enveloppe', { _: ['Essence'], budget: '10' }, /Plusieurs éléments/],
    ['ajouter-objectif', { _: ['Neuf'], cible: '-5' }, /nombre positif/],
    ['ajouter-objectif', { _: ['Neuf'], cible: '0' }, /supérieur à 0/],
    ['ajouter-objectif', { _: ['Neuf'] }, /cible/],
    ['ajouter-objectif', { _: ['Neuf'], cible: '100', 'par-mois': '10', 'date-cible': '2027-01-01' }, /pas les deux/],
    ['ajouter-objectif', { _: ['Neuf'], cible: '100', 'date-cible': '2020-01-01' }, /après le mois/],
    ['ajouter-objectif', { _: ['Neuf'], cible: '100', deja: '-1' }, /nombre positif/],
    ['modifier-epargne-fixe', { _: ['-10'] }, /nombre positif/],
    ['modifier-salaire', { _: ['0'] }, /supérieur à 0/],
    ['modifier-salaire', { _: ['1000'], 'jour-de-paie': '31' }, /entre 1 et 28/],
    ['modifier-salaire', { _: [] }, /Indique le salaire/],
    ['ajouter-enveloppe', { _: ['Neuve'], budget: '0' }, /supérieur à 0/],
    ['ajouter-enveloppe', { _: ['Neuve'], budget: '-3' }, /nombre positif/],
    ['modifier-enveloppe', { _: ['c1'], report: true, 'sans-report': true }, /pas les deux/],
    ['modifier-enveloppe', { _: ['c1'], archiver: true, reactiver: true }, /pas les deux/],
    ['modifier-objectif', { _: ['g1'], deja: '5' }, /verser/]
  ];
  for (const [cmd, args, re] of bad) await assert.rejects(lib.write(cfg, cmd, args), re, cmd + ' ' + JSON.stringify(args));
  assert.equal((await remote()).rev, before.rev);
});

test('cli : aide par commande, categories en JSON, simulation', () => {
  const h = cli(['aide', 'modifier-epargne-fixe']);
  assert.equal(h.code, 0);
  assert.match(h.out, /impact/);
  assert.match(h.out, /--simuler/);
  assert.equal(cli(['aide', 'inconnue']).code, 1);
  const c = cli(['categories', '--json']);
  assert.equal(c.code, 0);
  assert.ok(JSON.parse(c.out).abonnements.includes('Jeux'));
  const s = cli(['modifier-epargne-fixe', '450', '--simuler', '--json']);
  assert.equal(s.code, 0, s.err);
  const j = JSON.parse(s.out);
  assert.deepEqual(Object.keys(j).filter((k) => ['commande', 'type', 'id', 'avant', 'apres', 'simulation'].includes(k)).sort(), ['apres', 'avant', 'commande', 'id', 'simulation', 'type']);
  assert.ok('libre' in j.impact && 'parJour' in j.impact);
});
