/* Finy — calculs et données partagés par l'app (navigateur) et les outils en ligne de commande (Node).
   Aucune dépendance, aucun accès au DOM. Dans le navigateur : window.FinyCore ; dans Node : require('./core.js').
   Les fonctions liées au budget s'obtiennent avec FinyCore.bind(lireLeBudget, aujourdhui) : elles lisent
   toujours le budget courant, comme le faisait app.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FinyCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Fréquences des prélèvements : nombre de mois entre deux paiements.
  var EVERY = { month: 1, quarter: 3, half: 6, year: 12 };
  var SUB_CATEGORIES = ['Streaming', 'Logiciels', 'Téléphonie', 'Sport', 'Jeux', 'Transport', 'Maison', 'Autre'];
  var BILL_CATEGORIES = ['Logement', 'Énergie', 'Assurance', 'Crédit', 'Impôts', 'Santé', 'Autre'];

  // ---------- Formats et dates ----------

  function isIsoDate(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v); }

  function isMonthKey(v) { return typeof v === 'string' && /^\d{4}-\d{2}$/.test(v); }

  // Seules les images recadrées par Finy (JPEG ou PNG en base64) sont acceptées.
  function isImageData(v) {
    return typeof v === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 200000;
  }

  // « https://www.Netflix.com/fr » → « netflix.com ». Renvoie null si ce n'est pas un nom de site.
  function normalizeSite(input) {
    var s = String(input || '').trim().toLowerCase()
      .replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) && s.length <= 100 ? s : null;
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function daysIn(y, m) { return new Date(y, m + 1, 0).getDate(); }

  function onDay(y, m, day) { return new Date(y, m, Math.min(day, daysIn(y, m))); }

  function diffDays(a, b) { return Math.round((a - b) / 86400000); }

  function parseIso(s) { return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }

  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function monthKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }

  // ---------- Données ----------
  // merge() nettoie un budget venu du stockage, d'un fichier ou du serveur. Le parcours guidé (onboarding),
  // propre à l'app, est ajouté par app.js.

  function defaults() {
    return {
      v: 1,
      profile: { name: '', photo: null },
      salary: 0,
      savings: 0,
      categories: [],
      subs: [],
      goals: [],
      // Objectifs et enveloppes archivés (depuis la commande finy) : gardés à part, hors des calculs et des écrans.
      archivedGoals: [],
      archivedCategories: [],
      incomes: [],
      expenses: [],
      // Enveloppe apprise à l'import d'un relevé : début du libellé → id de l'enveloppe ('' : hors enveloppe).
      rules: {},
      history: {},
      meta: { since: null, lastExport: null, backupSnooze: null, onboarded: null, firstSteps: null },
      onboarding: null,
      settings: {
        theme: 'system',
        homeCount: 3,
        annualMode: 'actual',
        alertDays: 5,
        payday: 1,
        reminders: { enabled: false, daysBefore: 3, sameDay: true, background: false }
      },
      notified: {}
    };
  }

  function merge(base, data) {
    var out = defaults();
    if (!data || typeof data !== 'object') return out;
    var num = function (v, d) { return typeof v === 'number' && isFinite(v) ? v : d; };
    out.profile.name = typeof (data.profile || {}).name === 'string' ? data.profile.name.slice(0, 40) : '';
    out.profile.photo = isImageData((data.profile || {}).photo) ? data.profile.photo : null;
    out.salary = Math.max(0, num(data.salary, 0));
    out.savings = Math.max(0, num(data.savings, 0));
    var cleanCategories = function (list) {
      return Array.isArray(list) ? list.filter(function (c) {
        return c && typeof c.name === 'string' && typeof c.amount === 'number';
      }).map(function (c) {
        return { id: String(c.id || uid()), name: c.name.slice(0, 40), amount: Math.max(0, c.amount), carry: c.carry === true, carryFrom: isMonthKey(c.carryFrom) ? c.carryFrom : null };
      }) : [];
    };
    out.categories = cleanCategories(data.categories);
    out.archivedCategories = cleanCategories(data.archivedCategories);
    out.subs = Array.isArray(data.subs) ? data.subs.filter(function (s) {
      return s && typeof s.name === 'string' && typeof s.amount === 'number';
    }).map(function (s) {
      return {
        id: String(s.id || uid()),
        name: s.name.slice(0, 60),
        amount: Math.max(0, s.amount),
        day: Math.min(31, Math.max(1, Math.round(num(s.day, 1)))),
        frequency: Object.prototype.hasOwnProperty.call(EVERY, s.frequency) ? s.frequency : 'month',
        month: Math.min(11, Math.max(0, Math.round(num(s.month, new Date().getMonth())))),
        category: typeof s.category === 'string' && s.category ? s.category.slice(0, 30) : 'Autre',
        site: typeof s.site === 'string' ? (normalizeSite(s.site) || '') : '',
        image: isImageData(s.image) ? s.image : null,
        trialEnd: isIsoDate(s.trialEnd) ? s.trialEnd : '',
        paused: s.paused === true,
        kind: s.kind === 'bill' ? 'bill' : 'sub'
      };
    }) : [];
    var cleanGoals = function (list) {
      return Array.isArray(list) ? list.filter(function (g) {
        return g && typeof g.name === 'string' && typeof g.target === 'number';
      }).map(function (g) {
        return {
          id: String(g.id || uid()),
          name: g.name.slice(0, 40),
          target: Math.max(0, g.target),
          saved: Math.max(0, num(g.saved, 0)),
          months: Math.min(600, Math.max(1, Math.round(num(g.months, 12)))),
          start: isMonthKey(g.start) ? g.start : monthKey(new Date()),
          open: g.open === true,
          monthly: Math.max(0, num(g.monthly, 0)),
          deposits: Array.isArray(g.deposits) ? g.deposits.filter(function (d) {
            return d && isMonthKey(d.m) && typeof d.amount === 'number' && d.amount > 0;
          }).map(function (d) { return { m: d.m, amount: d.amount }; }) : []
        };
      }) : [];
    };
    out.goals = cleanGoals(data.goals);
    out.archivedGoals = cleanGoals(data.archivedGoals);
    out.incomes = Array.isArray(data.incomes) ? data.incomes.filter(function (i) {
      return i && typeof i.name === 'string' && typeof i.amount === 'number' && isMonthKey(i.month);
    }).map(function (i) {
      return { id: String(i.id || uid()), name: i.name.slice(0, 40), amount: Math.max(0, i.amount), month: i.month };
    }) : [];
    out.expenses = Array.isArray(data.expenses) ? data.expenses.filter(function (x) {
      return x && typeof x.cat === 'string' && typeof x.amount === 'number' && x.amount > 0 && isIsoDate(x.date);
    }).map(function (x) {
      // `cat` vide : dépense hors enveloppe. `ref` : ligne de relevé importée (pour ne pas l'importer deux fois).
      return { id: String(x.id || uid()), cat: x.cat.slice(0, 40), amount: x.amount, date: x.date, note: typeof x.note === 'string' ? x.note.slice(0, 60) : '', ref: typeof x.ref === 'string' ? x.ref.slice(0, 120) : '' };
    }) : [];
    if (data.rules && typeof data.rules === 'object' && !Array.isArray(data.rules)) {
      Object.keys(data.rules).slice(0, 400).forEach(function (k) {
        if (typeof data.rules[k] === 'string' && k.length <= 40) out.rules[k] = data.rules[k].slice(0, 40);
      });
    }
    if (data.history && typeof data.history === 'object') {
      Object.keys(data.history).forEach(function (k) {
        var h = data.history[k];
        if (!isMonthKey(k) || !h || typeof h !== 'object') return;
        out.history[k] = { income: num(h.income, 0), saved: num(h.saved, 0), subs: num(h.subs, 0), bills: num(h.bills, 0), cats: num(h.cats, 0), spent: num(h.spent, -1), free: num(h.free, 0) };
      });
    }
    var meta = data.meta || {};
    ['since', 'lastExport', 'backupSnooze', 'onboarded', 'firstSteps'].forEach(function (k) { out.meta[k] = isIsoDate(meta[k]) ? meta[k] : null; });
    var st = data.settings || {};
    out.settings.theme = ['system', 'light', 'dark'].indexOf(st.theme) >= 0 ? st.theme : 'system';
    out.settings.homeCount = st.homeCount === 5 ? 5 : 3;
    out.settings.annualMode = st.annualMode === 'smooth' ? 'smooth' : 'actual';
    out.settings.alertDays = Math.min(30, Math.max(1, Math.round(num(st.alertDays, 5))));
    out.settings.payday = Math.min(28, Math.max(1, Math.round(num(st.payday, 1))));
    var r = st.reminders || {};
    out.settings.reminders.enabled = r.enabled === true;
    out.settings.reminders.daysBefore = Math.min(30, Math.max(1, Math.round(num(r.daysBefore, 3))));
    out.settings.reminders.sameDay = r.sameDay !== false;
    out.settings.reminders.background = r.background === true;
    out.notified = data.notified && typeof data.notified === 'object' ? data.notified : {};
    return out;
  }

  // ---------- Calculs liés au budget ----------
  // getState() renvoie le budget (même forme que defaults()), getToday() la date du jour à minuit.

  function bind(getState, getToday) {
    var S = getState, T = getToday;

    // Mois budgétaire : du jour de paie à la veille du suivant (payé le 1er : le mois du calendrier).
    // Il porte le nom du mois qu'il couvre le plus : payé le 28 octobre, c'est le budget de novembre ;
    // payé le 5 novembre, c'est encore novembre. `key` (« 2026-11 ») range dépenses, revenus et historique.
    function periodOf(d) {
      var p = S().settings.payday;
      var y = d.getFullYear(), m = d.getMonth() - (d.getDate() < p ? 1 : 0);
      var start = new Date(y, m, p);
      var end = new Date(y, m + 1, p - 1);
      var label = new Date(y, m + (p > 15 ? 1 : 0), 1);
      return { start: start, end: end, key: monthKey(label), label: label, days: diffDays(end, start) + 1 };
    }

    // Le mois budgétaire en cours, et celui d'une clé (« 2026-11 »).
    function period() { return periodOf(T()); }

    function curKey() { return period().key; }

    function periodFor(k) {
      var m = +k.slice(5, 7) - 1 - (S().settings.payday > 15 ? 1 : 0);
      return periodOf(new Date(+k.slice(0, 4), m, S().settings.payday));
    }

    // Clé du mois budgétaire `n` mois avant (n > 0) ou après (n < 0) la clé `k`.
    function shiftKey(k, n) { return monthKey(new Date(+k.slice(0, 4), +k.slice(5, 7) - 1 - n, 1)); }

    function inPeriod(isoDate, p) { return isoDate >= iso(p.start) && isoDate <= iso(p.end); }

    // Le mois `m` est-il un mois de prélèvement ? (`s.month` : un mois où il tombe, pour les non-mensuels.)
    function chargeMonth(s, m) {
      var e = EVERY[s.frequency] || 1;
      return e === 1 || ((m - s.month) % e + e) % e === 0;
    }

    // Prochain prélèvement d'un abonnement à partir d'une date, quelle que soit sa fréquence, après l'essai gratuit.
    function nextDate(s, from) {
      if (s.trialEnd && parseIso(s.trialEnd) > from) from = parseIso(s.trialEnd);
      for (var i = 0; i <= 12; i++) {
        var y = from.getFullYear(), m = from.getMonth() + i;
        var d = onDay(y + Math.floor(m / 12), ((m % 12) + 12) % 12, s.day);
        if (chargeMonth(s, d.getMonth()) && d >= from) return d;
      }
      return onDay(from.getFullYear() + 1, from.getMonth(), s.day);
    }

    // Date du prélèvement pendant ce mois du calendrier, ou null (pas ce mois-ci, en pause ou encore en essai).
    function chargeIn(s, y, m) {
      if (s.paused || !chargeMonth(s, m)) return null;
      var d = onDay(y, m, s.day);
      return s.trialEnd && d < parseIso(s.trialEnd) ? null : d;
    }

    // Coût compté pour le mois budgétaire en cours, selon le réglage :
    // « actual » = ce qui est vraiment prélevé pendant ce mois, « smooth » = annuels et trimestriels lissés.
    function costThisMonth(s) {
      var p = period();
      if (s.paused) return 0;
      var e = EVERY[s.frequency] || 1;
      if (e > 1 && S().settings.annualMode === 'smooth') {
        return s.trialEnd && parseIso(s.trialEnd) > p.end ? 0 : s.amount / e;
      }
      return nextDate(s, p.start) <= p.end ? s.amount : 0;
    }

    // Pas mensuel : annuel, semestriel ou trimestriel.
    function isSpread(s) { return (EVERY[s.frequency] || 1) > 1; }

    function isBill(s) { return s.kind === 'bill'; }

    // Abonnements ou charges fixes (loyer, énergie, assurance…) : même fonctionnement, comptés à part.
    function ofKind(kind, list) { return (list || S().subs).filter(function (s) { return (kind === 'bill') === isBill(s); }); }

    function yearTotal(kind) {
      return ofKind(kind).reduce(function (a, s) { return a + (s.paused ? 0 : s.amount * 12 / (EVERY[s.frequency] || 1)); }, 0);
    }

    // Objectif d'épargne : la durée part du mois où il a été créé (ou modifié pour la dernière fois).
    // Le montant du mois est calculé sur ce qui était de côté au début du mois : un versement ne le fait pas baisser.
    // Sans échéance (`open`), c'est l'inverse : le montant par mois est choisi (ou nul) et la date de fin en découle.
    function goalPlan(g) {
      var k = curKey();
      var ky = +k.slice(0, 4), km = +k.slice(5, 7) - 1;
      var paid = g.deposits.reduce(function (a, d) { return a + (d.m === k ? d.amount : 0); }, 0);
      var before = Math.max(0, g.saved - paid);
      var missing = Math.max(0, g.target - before);
      var left, monthly, end;
      if (g.open) {
        left = g.monthly > 0 && missing > 0 ? Math.ceil(missing / g.monthly) : 0;
        monthly = Math.min(g.monthly, missing);
        end = left ? new Date(ky, km + left, 1) : null;
      } else {
        var y = parseInt(g.start.slice(0, 4), 10);
        var m = parseInt(g.start.slice(5, 7), 10) - 1;
        var elapsed = (ky - y) * 12 + (km - m);
        left = Math.max(1, g.months - Math.max(0, elapsed));
        monthly = missing > 0 ? Math.ceil(missing / left * 100) / 100 : 0;
        end = new Date(y, m + g.months, 1);
      }
      return {
        left: left,
        missing: Math.max(0, g.target - g.saved),
        done: g.saved >= g.target,
        monthly: monthly,
        paid: paid,
        toGo: Math.max(0, Math.min(monthly - paid, g.target - g.saved)),
        progress: g.target > 0 ? Math.min(1, g.saved / g.target) : 1,
        end: end
      };
    }

    function goalsMonthly() {
      return S().goals.reduce(function (a, g) { return a + goalPlan(g).monthly; }, 0);
    }

    // Revenus en plus du salaire (prime, remboursement…), pour le mois en cours seulement.
    function extrasThisMonth() {
      var k = curKey();
      return S().incomes.filter(function (i) { return i.month === k; });
    }

    // Ce qui a été dépensé pendant un mois budgétaire (le mois en cours par défaut) dans une enveloppe.
    // `catId` vide : les dépenses hors enveloppe.
    function spentIn(catId, p) {
      p = p || period();
      var a = iso(p.start), b = iso(p.end);
      return S().expenses.reduce(function (s, x) { return s + (x.cat === catId && x.date >= a && x.date <= b ? x.amount : 0); }, 0);
    }

    // Report : ce qui n'a pas été dépensé les mois d'avant reste dans l'enveloppe (12 mois au plus,
    // depuis le mois où le report a été activé). Un dépassement ne se reporte pas : il est déjà retiré du libre.
    function carryIn(c) {
      if (!c.carry || !c.carryFrom) return 0;
      var k = curKey();
      var bal = 0;
      for (var n = 12; n >= 1; n--) {
        var pk = shiftKey(k, n);
        if (pk < c.carryFrom) continue;
        bal = Math.max(0, c.amount + bal - spentIn(c.id, periodFor(pk)));
      }
      return Math.round(bal * 100) / 100;
    }

    // Ce que contient l'enveloppe ce mois-ci : son budget, plus le report.
    function catAvail(c) { return c.amount + carryIn(c); }

    // Ce qu'une enveloppe retire de ce mois-ci : son budget, ou plus si on dépasse budget et report.
    // Le report vient des mois d'avant : il ne coûte rien à ce mois-ci.
    function catCost(c) { return Math.max(c.amount, spentIn(c.id) - carryIn(c)); }

    // Dépenses hors enveloppe du mois : retirées directement de ce qui est libre.
    function looseSpent(p) { return spentIn('', p); }

    // `o` permet de simuler un autre salaire, une autre épargne ou d'autres abonnements (mode « Et si… »).
    function totals(o) {
      o = o || {};
      var salary = o.salary != null ? o.salary : S().salary;
      var savings = o.savings != null ? o.savings : S().savings;
      var extras = extrasThisMonth().reduce(function (a, i) { return a + i.amount; }, 0);
      var cost = function (a, s) { return a + costThisMonth(s); };
      var subs = ofKind('sub', o.subs).reduce(cost, 0);
      var bills = ofKind('bill', o.subs).reduce(cost, 0);
      var cats = S().categories.reduce(function (a, c) { return a + catCost(c); }, 0);
      var catSpent = S().categories.reduce(function (a, c) { return a + spentIn(c.id); }, 0);
      var loose = looseSpent();
      var goals = goalsMonthly();
      var income = salary + extras;
      var rest = income - savings - goals - subs - bills;
      var free = rest - cats - loose;
      // Budget par jour : ce qui est encore libre (enveloppes réservées, dépenses hors enveloppe retirées),
      // réparti sur les jours qui restent jusqu'à la fin du mois budgétaire, aujourd'hui compris.
      var p = period();
      var daysLeft = Math.max(1, diffDays(p.end, T()) + 1);
      return { income: income, extras: extras, subs: subs, bills: bills, spent: subs + bills + catSpent + loose, cats: cats, loose: loose, goals: goals, rest: rest, free: free, daily: Math.max(0, free) / daysLeft, daysLeft: daysLeft };
    }

    return { periodOf, period, curKey, periodFor, shiftKey, inPeriod, chargeMonth, nextDate, chargeIn, costThisMonth, isSpread, isBill, ofKind, yearTotal, goalPlan, goalsMonthly, extrasThisMonth, spentIn, carryIn, catAvail, catCost, looseSpent, totals };
  }

  return {
    EVERY: EVERY, SUB_CATEGORIES: SUB_CATEGORIES, BILL_CATEGORIES: BILL_CATEGORIES,
    isIsoDate: isIsoDate, isMonthKey: isMonthKey, isImageData: isImageData, normalizeSite: normalizeSite, uid: uid,
    daysIn: daysIn, onDay: onDay, diffDays: diffDays, parseIso: parseIso, iso: iso, monthKey: monthKey,
    defaults: defaults, merge: merge, bind: bind
  };
});
