/* TabSplit ledger core (UMD, shared by browser and server).
 * All money is integer minor units (cents/tiyin). Splits always sum exactly to the amount:
 * leftover cents are handed out deterministically (largest remainder, then member order). */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.Ledger = f(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const CURRENCIES = { UZS: { symbol: "so'm", decimals: 0 }, USD: { symbol: '$', decimals: 2 }, EUR: { symbol: '€', decimals: 2 }, RUB: { symbol: '₽', decimals: 2 }, KZT: { symbol: '₸', decimals: 2 }, TRY: { symbol: '₺', decimals: 2 }, GBP: { symbol: '£', decimals: 2 } };
  const MODES = ['equal', 'exact', 'percent', 'shares'];

  function toMinor(value, cur) {
    const d = CURRENCIES[cur]?.decimals ?? 2;
    const n = typeof value === 'string' ? Number(value.replace(/[\s,]/g, '')) : value;
    if (!Number.isFinite(n)) throw new Error('invalid amount');
    return Math.round(n * 10 ** d);
  }
  function format(minor, cur) {
    const c = CURRENCIES[cur] || { symbol: cur, decimals: 2 }, neg = minor < 0, v = Math.abs(minor) / 10 ** c.decimals;
    const s = v.toLocaleString('en-US', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals }).replace(/,/g, c.decimals === 0 ? ' ' : ',');
    return (neg ? '−' : '') + (cur === 'UZS' ? `${s} ${c.symbol}` : `${c.symbol}${s}`);
  }

  // Distribute `total` across `weights` (non-negative numbers) so parts sum exactly to total.
  function apportion(total, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!(sum > 0)) throw new Error('split weights must add up to more than zero');
    const raw = weights.map(w => (total * w) / sum), base = raw.map(Math.floor);
    let rest = total - base.reduce((a, b) => a + b, 0);
    const order = raw.map((r, i) => [r - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; rest > 0; k = (k + 1) % order.length) { if (weights[order[k][1]] > 0) { base[order[k][1]]++; rest--; } }
    return base;
  }

  /* split: { mode, members:[id], values?: {id: number} }  → { id: minor } */
  function computeSplit(amount, split, cur) {
    const { mode, members } = split;
    if (!MODES.includes(mode)) throw new Error('unknown split mode');
    if (!Array.isArray(members) || !members.length) throw new Error('pick at least one person to split with');
    if (new Set(members).size !== members.length) throw new Error('duplicate member in split');
    const v = split.values || {};
    let parts;
    if (mode === 'equal') parts = apportion(amount, members.map(() => 1));
    else if (mode === 'shares') { const w = members.map(m => Number(v[m])); if (w.some(x => !(x >= 0))) throw new Error('shares must be ≥ 0'); parts = apportion(amount, w); }
    else if (mode === 'percent') {
      const w = members.map(m => Number(v[m]));
      if (w.some(x => !(x >= 0))) throw new Error('percentages must be ≥ 0');
      const s = w.reduce((a, b) => a + b, 0); if (Math.abs(s - 100) > 0.001) throw new Error(`percentages must add up to 100 (now ${+s.toFixed(3)})`);
      parts = apportion(amount, w);
    } else {
      parts = members.map(m => toMinor(v[m] ?? 0, cur));
      if (parts.some(x => x < 0)) throw new Error('exact amounts must be ≥ 0');
      const s = parts.reduce((a, b) => a + b, 0); if (s !== amount) throw new Error(`exact amounts add up to ${format(s, cur)}, expected ${format(amount, cur)}`);
    }
    return Object.fromEntries(members.map((m, i) => [m, parts[i]]));
  }

  // Convert an amount in `cur` to the group's base currency with rates { CUR: basePerUnit }.
  function convert(minor, cur, base, rates) {
    if (cur === base) return minor;
    const r = rates?.[cur]; if (!(r > 0)) throw new Error(`no exchange rate for ${cur}`);
    const major = minor / 10 ** (CURRENCIES[cur]?.decimals ?? 2);
    return Math.round(major * r * 10 ** (CURRENCIES[base]?.decimals ?? 2));
  }

  /* Net balance per member in base minor units. Positive = is owed money; negative = owes.
   * expense: { paidBy, amount, currency, shares:{id:minor} } ; settlement: { from, to, amount, currency } */
  function balances(group) {
    const bal = Object.fromEntries(group.members.map(m => [m.id, 0]));
    for (const e of group.expenses) {
      const ids = Object.keys(e.shares), inBase = convert(e.amount, e.currency, group.currency, group.rates);
      const parts = e.currency === group.currency ? ids.map(i => e.shares[i]) : apportion(inBase, ids.map(i => e.shares[i]));
      bal[e.paidBy] += inBase;
      ids.forEach((id, k) => { bal[id] -= parts[k]; });
    }
    for (const s of group.settlements) { const a = convert(s.amount, s.currency, group.currency, group.rates); bal[s.from] += a; bal[s.to] -= a; }
    return bal;
  }

  /* Debt simplification: settle everything with few transfers.
   * Exact search for zero-sum subgroups (each subgroup of k people needs k-1 transfers) when the
   * group is small; greedy largest-creditor/largest-debtor matching otherwise. */
  function simplify(bal) {
    const people = Object.entries(bal).filter(([, v]) => v !== 0).map(([id, v]) => ({ id, v }));
    if (people.length <= 12) {
      const parts = zeroSumPartition(people.map(p => p.v));
      if (parts) return parts.flatMap(idx => greedy(idx.map(i => ({ ...people[i] }))));
    }
    return greedy(people.map(p => ({ ...p })));
  }
  function greedy(people) {
    const out = [], cred = people.filter(p => p.v > 0), debt = people.filter(p => p.v < 0);
    while (cred.length && debt.length) {
      cred.sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1)); debt.sort((a, b) => a.v - b.v || (a.id < b.id ? -1 : 1));
      const c = cred[0], d = debt[0], x = Math.min(c.v, -d.v);
      out.push({ from: d.id, to: c.id, amount: x });
      c.v -= x; d.v += x;
      if (!c.v) cred.shift(); if (!d.v) debt.shift();
    }
    return out;
  }
  // Maximum number of disjoint zero-sum subsets (bitmask DP). Returns arrays of indices.
  function zeroSumPartition(vals) {
    const n = vals.length, N = 1 << n, sum = new Float64Array(N), dp = new Int8Array(N).fill(-1), from = new Int32Array(N);
    for (let m = 1; m < N; m++) { const low = m & -m, i = 31 - Math.clz32(low); sum[m] = sum[m ^ low] + vals[i]; }
    dp[0] = 0;
    for (let m = 1; m < N; m++) {
      // dp[m] = max over removing one element; +1 if sum[m] == 0
      let best = -1, arg = 0;
      for (let b = m; b; b &= b - 1) { const low = b & -b, p = dp[m ^ low]; if (p > best) { best = p; arg = low; } }
      dp[m] = best + (sum[m] === 0 ? 1 : 0); from[m] = arg;
    }
    // Reconstruct: walk removing elements, cutting a group whenever the running prefix sum hits zero
    const order = []; for (let m = N - 1; m; m ^= from[m]) order.push(31 - Math.clz32(from[m]));
    order.reverse(); // elements in the order they were added
    const groups = []; let cur = [], s = 0;
    for (const i of order) { cur.push(i); s += vals[i]; if (s === 0) { groups.push(cur); cur = []; } }
    if (cur.length) return null;
    return groups;
  }

  // Raw pairwise debts (who owes whom before simplification) — useful for "why" views.
  function pairwise(group) {
    const m = {};
    const add = (a, b, x) => { if (a === b || !x) return; const k = a < b ? `${a}|${b}` : `${b}|${a}`, sign = a < b ? 1 : -1; m[k] = (m[k] || 0) + sign * x; };
    for (const e of group.expenses) {
      const ids = Object.keys(e.shares), inBase = convert(e.amount, e.currency, group.currency, group.rates);
      const parts = e.currency === group.currency ? ids.map(i => e.shares[i]) : apportion(inBase, ids.map(i => e.shares[i]));
      ids.forEach((id, k) => add(id, e.paidBy, parts[k])); // id owes payer
    }
    for (const s of group.settlements) add(s.to, s.from, convert(s.amount, s.currency, group.currency, group.rates));
    return Object.entries(m).filter(([, v]) => v).map(([k, v]) => { const [a, b] = k.split('|'); return v > 0 ? { from: a, to: b, amount: v } : { from: b, to: a, amount: -v }; });
  }

  function stats(group) {
    const byCat = {}, byMember = {}, byMonth = {}, byDay = {};
    let total = 0;
    for (const e of group.expenses) {
      const x = convert(e.amount, e.currency, group.currency, group.rates); total += x;
      byCat[e.category || 'other'] = (byCat[e.category || 'other'] || 0) + x;
      const ids = Object.keys(e.shares), parts = e.currency === group.currency ? ids.map(i => e.shares[i]) : apportion(x, ids.map(i => e.shares[i]));
      ids.forEach((id, k) => byMember[id] = (byMember[id] || 0) + parts[k]);
      const mo = (e.date || '').slice(0, 7); byMonth[mo] = (byMonth[mo] || 0) + x; byDay[e.date] = (byDay[e.date] || 0) + x;
    }
    return { total, byCat, byMember, byMonth, byDay, count: group.expenses.length };
  }

  return { CURRENCIES, MODES, toMinor, format, apportion, computeSplit, convert, balances, simplify, pairwise, stats, greedy };
});
