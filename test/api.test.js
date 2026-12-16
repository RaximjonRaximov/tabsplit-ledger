const test = require('node:test');
const assert = require('node:assert');
const os = require('os'), fs = require('fs'), path = require('path');
const { createApp } = require('../server');

let server, base, file, app, G, K;
test.before(async () => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ts-')), 'db.json');
  app = createApp({ dataFile: file });
  server = app.listen(0); await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { app.locals.closeStreams(); server.close(); });
const j = async (p, { key, ...opts } = {}) => {
  const headers = { 'Content-Type': 'application/json' }; if (key) headers['X-Edit-Key'] = key;
  const r = await fetch(base + p, { ...opts, headers, body: opts.body && JSON.stringify(opts.body) });
  return { status: r.status, body: r.status === 204 ? null : (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text() };
};

test('create group validates input and returns an edit key', async () => {
  assert.strictEqual((await j('/api/groups', { method: 'POST', body: { name: 'X', members: ['Solo'] } })).status, 400);
  assert.strictEqual((await j('/api/groups', { method: 'POST', body: { name: 'X', members: ['A', 'a'] } })).status, 400);
  const r = await j('/api/groups', { method: 'POST', body: { name: 'Trip', currency: 'UZS', members: ['Aziz', 'Malika', 'Javohir'], rates: { USD: 12800 } } });
  assert.strictEqual(r.status, 201); assert.ok(r.body.editKey); G = r.body; K = r.body.editKey;
  const read = await j('/api/groups/' + G.id); assert.strictEqual(read.body.canEdit, false); assert.ok(!('editKey' in read.body));
  assert.strictEqual((await j('/api/groups/' + G.id, { key: K })).body.canEdit, true);
});

test('writes require the edit key', async () => {
  const [a, b] = G.members.map(m => m.id);
  const r = await j(`/api/groups/${G.id}/expenses`, { method: 'POST', body: { title: 'x', amount: 1, paidBy: a, split: { mode: 'equal', members: [a, b] } } });
  assert.strictEqual(r.status, 403);
  assert.strictEqual((await j(`/api/groups/${G.id}/members`, { method: 'POST', key: 'wrong', body: { name: 'Z' } })).status, 403);
});

test('expenses: add, validate, multi-currency, edit, delete', async () => {
  const [a, m, jv] = G.members.map(x => x.id), all = [a, m, jv];
  const e1 = await j(`/api/groups/${G.id}/expenses`, { method: 'POST', key: K, body: { title: 'Train', amount: '300 000', paidBy: a, category: 'transport', date: '2026-12-05', split: { mode: 'equal', members: all } } });
  assert.strictEqual(e1.status, 201); assert.deepStrictEqual(Object.values(e1.body.shares), [100000, 100000, 100000]);
  const bad = await j(`/api/groups/${G.id}/expenses`, { method: 'POST', key: K, body: { title: 'Bad', amount: 100, paidBy: a, split: { mode: 'percent', members: all, values: { [a]: 50, [m]: 20, [jv]: 20 } } } });
  assert.strictEqual(bad.status, 400); assert.match(bad.body.error, /100/);
  assert.strictEqual((await j(`/api/groups/${G.id}/expenses`, { method: 'POST', key: K, body: { title: 'E', amount: 5, currency: 'EUR', paidBy: a, split: { mode: 'equal', members: all } } })).status, 400, 'no EUR rate');
  const usd = await j(`/api/groups/${G.id}/expenses`, { method: 'POST', key: K, body: { title: 'Hotel', amount: 90, currency: 'USD', paidBy: m, category: 'stay', split: { mode: 'shares', members: all, values: { [a]: 1, [m]: 1, [jv]: 1 } } } });
  assert.strictEqual(usd.status, 201);
  const ed = await j(`/api/groups/${G.id}/expenses/${e1.body.id}`, { method: 'PUT', key: K, body: { amount: 330000 } });
  assert.strictEqual(ed.body.amount, 330000); assert.strictEqual(ed.body.title, 'Train');
  const tmp = await j(`/api/groups/${G.id}/expenses`, { method: 'POST', key: K, body: { title: 'Tmp', amount: 1000, paidBy: jv, split: { mode: 'equal', members: [jv, a] } } });
  assert.strictEqual((await j(`/api/groups/${G.id}/expenses/${tmp.body.id}`, { method: 'DELETE', key: K })).status, 204);
});

test('summary: balances sum to zero; settle-up plan clears every debt', async () => {
  const s = (await j(`/api/groups/${G.id}/summary`)).body;
  assert.strictEqual(Object.values(s.balances).reduce((x, y) => x + y, 0), 0);
  assert.strictEqual(s.stats.total, 330000 + 90 * 12800);
  for (const t of s.settleUp) await j(`/api/groups/${G.id}/settlements`, { method: 'POST', key: K, body: { from: t.from, to: t.to, amountMinor: t.amount } });
  const after = (await j(`/api/groups/${G.id}/summary`)).body;
  assert.ok(Object.values(after.balances).every(v => v === 0)); assert.strictEqual(after.settleUp.length, 0);
});

test('members: rates guarded, member in use cannot be removed, rename works', async () => {
  const [a] = G.members.map(x => x.id);
  assert.strictEqual((await j('/api/groups/' + G.id, { method: 'PATCH', key: K, body: { rates: {} } })).status, 400, 'USD in use');
  assert.strictEqual((await j(`/api/groups/${G.id}/members/${a}`, { method: 'DELETE', key: K })).status, 409);
  const nw = await j(`/api/groups/${G.id}/members`, { method: 'POST', key: K, body: { name: 'Nilufar' } });
  assert.strictEqual(nw.status, 201);
  assert.strictEqual((await j(`/api/groups/${G.id}/members/${nw.body.id}`, { method: 'PATCH', key: K, body: { name: 'Nilu' } })).body.name, 'Nilu');
  assert.strictEqual((await j(`/api/groups/${G.id}/members/${nw.body.id}`, { method: 'DELETE', key: K })).status, 204);
});

test('SSE pushes a change event to viewers', async () => {
  const ctrl = new AbortController(), r = await fetch(`${base}/api/groups/${G.id}/events`, { signal: ctrl.signal });
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
  const got = (async () => { while (!buf.includes('event: change')) { const { value } = await reader.read(); buf += dec.decode(value); } })();
  await new Promise(res => setTimeout(res, 50));
  await j('/api/groups/' + G.id, { method: 'PATCH', key: K, body: { name: 'Trip 2026' } });
  await got; ctrl.abort(); assert.match(buf, /Group settings updated/);
});

test('CSV export and persistence', async () => {
  const csv = await j(`/api/groups/${G.id}/export.csv`);
  assert.match(csv.body, /"expense","2026-12-05","Train","transport","330000","UZS","Aziz"/);
  assert.match(csv.body, /"payment"/);
  await new Promise(r => setTimeout(r, 200));
  const db = JSON.parse(fs.readFileSync(file, 'utf8')); assert.strictEqual(db.groups[G.id].name, 'Trip 2026');
  assert.strictEqual((await j('/api/groups/nope')).status, 404);
  assert.strictEqual((await j('/api/health')).body.status, 'ok');
});
