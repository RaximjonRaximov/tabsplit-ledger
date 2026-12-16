const express = require('express');
const path = require('path');
const crypto = require('crypto');
const L = require('./public/ledger');
const { createStore } = require('./src/store');

const CATEGORIES = ['food', 'groceries', 'transport', 'stay', 'fun', 'shopping', 'bills', 'health', 'other'];
const COLORS = ['#ff7a59', '#4fc3f7', '#9ccc65', '#ffca28', '#ba68c8', '#4db6ac', '#f06292', '#7986cb', '#a1887f', '#90a4ae'];
const id = (n = 6) => crypto.randomBytes(n).toString('base64url');
const text = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s));
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new HttpError(400, msg); };

function createApp({ dataFile, now = () => new Date() } = {}) {
  const store = createStore(dataFile), db = store.data;
  const app = express();
  const streams = new Map(); // groupId -> Set(res)
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const getGroup = req => { const g = db.groups[req.params.gid]; if (!g) throw new HttpError(404, 'group not found'); return g; };
  // Writes need the edit key (X-Edit-Key header). The group id alone gives read-only access.
  const editable = req => { const g = getGroup(req); if (!safeEq(req.get('x-edit-key') || '', g.editKey)) throw new HttpError(403, 'this link is read-only'); return g; };
  const pub = g => { const { editKey, ...rest } = g; return rest; };
  const log = (g, who, msg) => { g.activity.unshift({ at: now().toISOString(), who, msg }); g.activity.length = Math.min(g.activity.length, 200); };
  const changed = (g, who, msg) => {
    if (msg) log(g, who, msg);
    g.updatedAt = now().toISOString(); g.version = (g.version || 0) + 1; store.save();
    for (const res of streams.get(g.id) || []) res.write(`event: change\ndata: ${JSON.stringify({ version: g.version, msg })}\n\n`);
  };
  const member = (g, mid) => g.members.find(m => m.id === mid);
  const name = (g, mid) => member(g, mid)?.name || '?';

  function validRates(base, rates = {}) {
    const out = {};
    for (const [c, r] of Object.entries(rates || {})) {
      if (!L.CURRENCIES[c]) bad(`unsupported currency ${c}`);
      if (c === base) continue;
      const n = Number(r); if (!(n > 0 && n < 1e9)) bad(`rate for ${c} must be a positive number`); out[c] = n;
    }
    return out;
  }
  function buildExpense(g, body, existing = {}) {
    const title = text(body.title ?? existing.title, 80); if (!title) bad('title is required');
    const currency = body.currency ?? existing.currency ?? g.currency;
    if (!L.CURRENCIES[currency]) bad('unsupported currency');
    if (currency !== g.currency && !(g.rates[currency] > 0)) bad(`set an exchange rate for ${currency} in group settings first`);
    const amount = L.toMinor(body.amount ?? (existing.amount / 10 ** L.CURRENCIES[currency].decimals), currency);
    if (!(amount > 0) || amount > 1e13) bad('amount must be positive');
    const paidBy = body.paidBy ?? existing.paidBy; if (!member(g, paidBy)) bad('payer is not in the group');
    const split = body.split ?? existing.split; if (!split) bad('split is required');
    if (!split.members?.every?.(m => member(g, m))) bad('split includes someone who is not in the group');
    let shares; try { shares = L.computeSplit(amount, split, currency); } catch (e) { bad(e.message); }
    const category = CATEGORIES.includes(body.category ?? existing.category) ? (body.category ?? existing.category) : 'other';
    const date = body.date ?? existing.date ?? now().toISOString().slice(0, 10); if (!isDate(date)) bad('date must be YYYY-MM-DD');
    const note = text(body.note ?? existing.note ?? '', 300);
    return { ...existing, title, amount, currency, paidBy, split: { mode: split.mode, members: split.members, values: split.values || {} }, shares, category, date, note };
  }
  function summary(g) {
    const bal = L.balances(g), plan = L.simplify(bal), raw = L.pairwise(g), st = L.stats(g);
    return { currency: g.currency, balances: bal, settleUp: plan, pairwise: raw, stats: st, transfersSaved: Math.max(0, raw.length - plan.length) };
  }

  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'tabsplit-ledger', groups: Object.keys(db.groups).length }));
  app.get('/api/meta', (req, res) => res.json({ currencies: L.CURRENCIES, categories: CATEGORIES, modes: L.MODES }));

  app.post('/api/groups', (req, res) => {
    const b = req.body || {}, gname = text(b.name, 60); if (!gname) bad('group name is required');
    const currency = b.currency || 'UZS'; if (!L.CURRENCIES[currency]) bad('unsupported currency');
    const names = (Array.isArray(b.members) ? b.members : []).map(n => text(n, 30)).filter(Boolean);
    if (names.length < 2) bad('add at least two people');
    if (names.length > 30) bad('max 30 people');
    if (new Set(names.map(n => n.toLowerCase())).size !== names.length) bad('names must be unique');
    if (Object.keys(db.groups).length >= 10000) throw new HttpError(507, 'storage full');
    const g = { id: id(9), editKey: id(18), name: gname, emoji: text(b.emoji, 4) || '🧾', currency, rates: validRates(currency, b.rates), members: names.map((n, i) => ({ id: id(4), name: n, color: COLORS[i % COLORS.length] })), expenses: [], settlements: [], activity: [], createdAt: now().toISOString() };
    db.groups[g.id] = g; log(g, null, `Group “${g.name}” created`); changed(g);
    res.status(201).json({ ...pub(g), editKey: g.editKey });
  });
  app.get('/api/groups/:gid', (req, res) => { const g = getGroup(req); res.json({ ...pub(g), canEdit: safeEq(req.get('x-edit-key') || '', g.editKey), summary: summary(g) }); });
  app.patch('/api/groups/:gid', (req, res) => {
    const g = editable(req), b = req.body || {};
    if (b.name !== undefined) { const n = text(b.name, 60); if (!n) bad('group name is required'); g.name = n; }
    if (b.emoji !== undefined) g.emoji = text(b.emoji, 4) || '🧾';
    if (b.rates !== undefined) {
      const rates = validRates(g.currency, b.rates);
      const used = new Set([...g.expenses, ...g.settlements].map(x => x.currency).filter(c => c !== g.currency));
      for (const c of used) if (!(rates[c] > 0)) bad(`${c} is used by existing entries; keep a rate for it`);
      g.rates = rates;
    }
    changed(g, null, 'Group settings updated'); res.json(pub(g));
  });

  // members
  app.post('/api/groups/:gid/members', (req, res) => {
    const g = editable(req), n = text(req.body?.name, 30); if (!n) bad('name is required');
    if (g.members.length >= 30) bad('max 30 people');
    if (g.members.some(m => m.name.toLowerCase() === n.toLowerCase())) bad('that name is already in the group');
    const m = { id: id(4), name: n, color: COLORS[g.members.length % COLORS.length] }; g.members.push(m);
    changed(g, null, `${n} joined the group`); res.status(201).json(m);
  });
  app.patch('/api/groups/:gid/members/:mid', (req, res) => {
    const g = editable(req), m = member(g, req.params.mid); if (!m) throw new HttpError(404, 'member not found');
    const n = text(req.body?.name, 30); if (!n) bad('name is required');
    if (g.members.some(x => x !== m && x.name.toLowerCase() === n.toLowerCase())) bad('that name is already in the group');
    const old = m.name; m.name = n; changed(g, null, `${old} renamed to ${n}`); res.json(m);
  });
  app.delete('/api/groups/:gid/members/:mid', (req, res) => {
    const g = editable(req), m = member(g, req.params.mid); if (!m) throw new HttpError(404, 'member not found');
    const used = g.expenses.some(e => e.paidBy === m.id || m.id in e.shares) || g.settlements.some(s => s.from === m.id || s.to === m.id);
    if (used) throw new HttpError(409, `${m.name} appears in expenses or payments. Remove those first`);
    if (g.members.length <= 2) bad('a group needs at least two people');
    g.members = g.members.filter(x => x !== m); changed(g, null, `${m.name} left the group`); res.status(204).end();
  });

  // expenses
  app.post('/api/groups/:gid/expenses', (req, res) => {
    const g = editable(req); if (g.expenses.length >= 5000) bad('expense limit reached');
    const e = { id: id(6), ...buildExpense(g, req.body || {}), createdAt: now().toISOString() };
    g.expenses.push(e); changed(g, e.paidBy, `${name(g, e.paidBy)} added “${e.title}” · ${L.format(e.amount, e.currency)}`);
    res.status(201).json(e);
  });
  app.put('/api/groups/:gid/expenses/:eid', (req, res) => {
    const g = editable(req), i = g.expenses.findIndex(e => e.id === req.params.eid); if (i < 0) throw new HttpError(404, 'expense not found');
    g.expenses[i] = buildExpense(g, req.body || {}, g.expenses[i]);
    changed(g, null, `“${g.expenses[i].title}” edited`); res.json(g.expenses[i]);
  });
  app.delete('/api/groups/:gid/expenses/:eid', (req, res) => {
    const g = editable(req), e = g.expenses.find(x => x.id === req.params.eid); if (!e) throw new HttpError(404, 'expense not found');
    g.expenses = g.expenses.filter(x => x !== e); changed(g, null, `“${e.title}” deleted`); res.status(204).end();
  });

  // settlements (recorded payments)
  app.post('/api/groups/:gid/settlements', (req, res) => {
    const g = editable(req), b = req.body || {};
    if (!member(g, b.from) || !member(g, b.to) || b.from === b.to) bad('pick two different people');
    const currency = b.currency || g.currency; if (!L.CURRENCIES[currency]) bad('unsupported currency');
    if (currency !== g.currency && !(g.rates[currency] > 0)) bad(`no exchange rate for ${currency}`);
    // amountMinor lets the client pay back an exact simplified debt without rounding
    const amount = Number.isInteger(b.amountMinor) ? b.amountMinor : L.toMinor(b.amount, currency);
    if (!(amount > 0)) bad('amount must be positive');
    const date = b.date || now().toISOString().slice(0, 10); if (!isDate(date)) bad('date must be YYYY-MM-DD');
    const s = { id: id(6), from: b.from, to: b.to, amount, currency, date, createdAt: now().toISOString() };
    g.settlements.push(s); changed(g, b.from, `${name(g, b.from)} paid ${name(g, b.to)} ${L.format(amount, currency)}`);
    res.status(201).json(s);
  });
  app.delete('/api/groups/:gid/settlements/:sid', (req, res) => {
    const g = editable(req), s = g.settlements.find(x => x.id === req.params.sid); if (!s) throw new HttpError(404, 'payment not found');
    g.settlements = g.settlements.filter(x => x !== s); changed(g, null, `Payment ${name(g, s.from)} → ${name(g, s.to)} removed`); res.status(204).end();
  });

  app.get('/api/groups/:gid/summary', (req, res) => res.json(summary(getGroup(req))));
  app.get('/api/groups/:gid/export.csv', (req, res) => {
    const g = getGroup(req), q = v => `"${String(v).replace(/"/g, '""')}"`, dec = c => L.CURRENCIES[c].decimals;
    const rows = [['type', 'date', 'title', 'category', 'amount', 'currency', 'paid_by', ...g.members.map(m => 'share_' + m.name)]];
    for (const e of [...g.expenses].sort((a, b) => a.date.localeCompare(b.date))) rows.push(['expense', e.date, e.title, e.category, (e.amount / 10 ** dec(e.currency)).toFixed(dec(e.currency)), e.currency, name(g, e.paidBy), ...g.members.map(m => e.shares[m.id] ? (e.shares[m.id] / 10 ** dec(e.currency)).toFixed(dec(e.currency)) : '')]);
    for (const s of g.settlements) rows.push(['payment', s.date, `${name(g, s.from)} → ${name(g, s.to)}`, '', (s.amount / 10 ** dec(s.currency)).toFixed(dec(s.currency)), s.currency, name(g, s.from), ...g.members.map(() => '')]);
    res.type('text/csv').attachment(`${g.name.replace(/[^\w-]+/g, '_')}.csv`).send(rows.map(r => r.map(q).join(',')).join('\n'));
  });
  // live updates for everyone looking at the group
  app.get('/api/groups/:gid/events', (req, res) => {
    const g = getGroup(req);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }).flushHeaders();
    res.write(`event: hello\ndata: ${JSON.stringify({ version: g.version })}\n\n`);
    if (!streams.has(g.id)) streams.set(g.id, new Set()); streams.get(g.id).add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); streams.get(g.id)?.delete(res); });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));
  app.use((err, req, res, next) => { if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' }); res.status(err.status || 500).json({ error: err.status ? err.message : 'internal error' }); if (!err.status) console.error(err); });
  app.locals.flush = () => store.flush();
  app.locals.closeStreams = () => { for (const set of streams.values()) for (const r of set) r.end(); };
  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp({ dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json') }).listen(PORT, () => console.log(`TabSplit running at http://localhost:${PORT}`));
}
module.exports = { createApp, CATEGORIES };
