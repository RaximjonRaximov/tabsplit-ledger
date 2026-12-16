/* TabSplit client: routing, group dashboard, expense editor with live split preview, settle-up, SSE sync. */
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); };
  const CAT = { food: ['🍽', 'Food'], groceries: ['🛒', 'Groceries'], transport: ['🚕', 'Transport'], stay: ['🏨', 'Stay'], fun: ['🎉', 'Fun'], shopping: ['🛍', 'Shopping'], bills: ['💡', 'Bills'], health: ['💊', 'Health'], other: ['📦', 'Other'] };
  const CAT_COLORS = { food: '#ff6a3d', groceries: '#17a673', transport: '#4f7cff', stay: '#a855f7', fun: '#f5b301', shopping: '#ec4899', bills: '#0ea5e9', health: '#14b8a6', other: '#94a3b8' };
  const keys = JSON.parse(localStorage.getItem('ts.keys') || '{}'); // gid -> editKey
  const recent = JSON.parse(localStorage.getItem('ts.recent') || '[]');
  const saveLocal = () => { localStorage.setItem('ts.keys', JSON.stringify(keys)); localStorage.setItem('ts.recent', JSON.stringify(recent.slice(0, 12))); };
  let G = null, es = null;

  async function api(url, opts = {}) {
    const headers = { 'Content-Type': 'application/json' }; if (G && keys[G.id]) headers['X-Edit-Key'] = keys[G.id];
    const r = await fetch(url, { ...opts, headers, body: opts.body && JSON.stringify(opts.body) });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.statusText); return j;
  }
  const fmt = (m, c = G.currency) => Ledger.format(m, c);
  const mem = id => G.members.find(m => m.id === id) || { name: '?', color: '#999' };
  const av = id => { const m = mem(id); return `<span class="av" style="background:${m.color}">${esc(m.name.slice(0, 2).toUpperCase())}</span>`; };

  // ---------- routing ----------
  async function route() {
    const h = location.hash.slice(1);
    const m = /^\/g\/([\w-]+)(?:\/k\/([\w-]+))?/.exec(h);
    es?.close(); es = null; $('#live').classList.add('hidden');
    if (m) {
      if (m[2]) { keys[m[1]] = m[2]; saveLocal(); history.replaceState(null, '', '#/g/' + m[1]); } // edit link: remember key, hide it from the URL bar
      $('#v-home').classList.add('hidden'); $('#v-group').classList.remove('hidden');
      await loadGroup(m[1]); connect(m[1]);
    } else { G = null; $('#v-group').classList.add('hidden'); $('#v-home').classList.remove('hidden'); home(); }
  }
  addEventListener('hashchange', route);

  // ---------- home ----------
  let meta = null;
  async function home() {
    meta ||= await (await fetch('/api/meta')).json();
    $('#c-cur').innerHTML = Object.keys(meta.currencies).map(c => `<option>${c}</option>`).join('');
    if (!$('#c-people').children.length) ['', ''].forEach(addPerson);
    $('#mine-wrap').classList.toggle('hidden', !recent.length);
    $('#mine').innerHTML = recent.map(r => `<a class="gcard" href="#/g/${r.id}"><span class="e">${esc(r.emoji)}</span><div><b>${esc(r.name)}</b><small>${r.members} people · ${keys[r.id] ? 'can edit' : 'view only'}</small></div></a>`).join('');
  }
  function addPerson(v = '') { const d = document.createElement('div'); d.className = 'person'; d.innerHTML = `<input placeholder="Name" maxlength="30" value="${esc(v)}" /><button type="button" title="Remove">✕</button>`; d.querySelector('button').onclick = () => d.remove(); $('#c-people').appendChild(d); }
  $('#c-add').onclick = () => addPerson();
  $('#create').onsubmit = async e => {
    e.preventDefault();
    try {
      const g = await api('/api/groups', { method: 'POST', body: { name: $('#c-name').value, emoji: $('#c-emoji').value, currency: $('#c-cur').value, members: $$('#c-people input').map(i => i.value).filter(Boolean) } });
      keys[g.id] = g.editKey; saveLocal(); location.hash = '/g/' + g.id; toast('Group created. Share the link with your friends');
    } catch (err) { toast(err.message); }
  };
  $('#demo').onclick = async () => {
    try {
      const g = await api('/api/groups', { method: 'POST', body: { name: 'Samarkand weekend', emoji: '🕌', currency: 'UZS', members: ['Aziz', 'Malika', 'Javohir', 'Nilufar'], rates: { USD: 12800 } } });
      keys[g.id] = g.editKey; G = g; const [a, m, j, n] = g.members.map(x => x.id), all = [a, m, j, n];
      const add = b => api(`/api/groups/${g.id}/expenses`, { method: 'POST', body: b });
      await add({ title: 'Afrosiyob train tickets', amount: 1080000, paidBy: a, category: 'transport', date: '2026-12-05', split: { mode: 'equal', members: all } });
      await add({ title: 'Hotel, 2 nights', amount: 180, currency: 'USD', paidBy: m, category: 'stay', date: '2026-12-05', split: { mode: 'shares', members: all, values: { [a]: 1, [m]: 1, [j]: 2, [n]: 1 } }, note: 'Javohir took the single room' });
      await add({ title: 'Plov at Samarkand Restaurant', amount: 465000, paidBy: j, category: 'food', date: '2026-12-05', split: { mode: 'equal', members: all } });
      await add({ title: 'Registan tickets', amount: 300000, paidBy: n, category: 'fun', date: '2026-12-06', split: { mode: 'equal', members: [a, m, n] } });
      await add({ title: 'Siab bazaar souvenirs', amount: 520000, paidBy: m, category: 'shopping', date: '2026-12-06', split: { mode: 'exact', members: [m, n], values: { [m]: 320000, [n]: 200000 } } });
      await add({ title: 'Taxi to the Shah-i-Zinda', amount: 60000, paidBy: a, category: 'transport', date: '2026-12-06', split: { mode: 'percent', members: all, values: { [a]: 25, [m]: 25, [j]: 25, [n]: 25 } } });
      await api(`/api/groups/${g.id}/settlements`, { method: 'POST', body: { from: j, to: a, amount: 100000 } });
      location.hash = '/g/' + g.id;
    } catch (err) { toast(err.message); }
  };

  // ---------- group ----------
  async function loadGroup(gid) {
    try { G = await api('/api/groups/' + gid); } catch (e) { toast(e.message); location.hash = '/'; return; }
    meta ||= await (await fetch('/api/meta')).json();
    const r = recent.findIndex(x => x.id === G.id); if (r >= 0) recent.splice(r, 1);
    recent.unshift({ id: G.id, name: G.name, emoji: G.emoji, members: G.members.length }); saveLocal();
    render();
  }
  function connect(gid) {
    es = new EventSource(`/api/groups/${gid}/events`);
    es.addEventListener('hello', () => $('#live').classList.remove('hidden'));
    es.addEventListener('change', async ev => { const d = JSON.parse(ev.data); if (G && d.version > (G.version || 0)) { const mine = pendingMine; pendingMine = false; await loadGroup(gid); if (!mine && d.msg) toast('🔄 ' + d.msg); } });
    es.onerror = () => $('#live').classList.add('hidden');
  }
  let pendingMine = false;
  const mutate = async (url, opts) => { pendingMine = true; try { return await api(url, opts); } catch (e) { pendingMine = false; throw e; } };

  let tab = 'expenses';
  $$('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; $$('#tabs button').forEach(x => x.classList.toggle('on', x === b)); $$('.tab').forEach(t => t.classList.toggle('hidden', t.id !== 't-' + tab)); render(); });

  function render() {
    if (!G) return;
    const S = G.summary, ro = !G.canEdit;
    document.title = `${G.name} · TabSplit`;
    $('#g-emoji').textContent = G.emoji; $('#g-name').textContent = G.name;
    $('#g-meta').textContent = `${G.members.length} people · base ${G.currency} · ${G.expenses.length} expenses`;
    $('#ro').classList.toggle('hidden', !ro); $$('#add-exp, #add-pay, #s-save, #s-add, #s-rates-save').forEach(b => b.disabled = ro);
    $('#csv').href = `/api/groups/${G.id}/export.csv`;
    const open = Object.values(S.balances).filter(v => v > 0).reduce((a, b) => a + b, 0);
    $('#kpis').innerHTML = [['Total spent', fmt(S.stats.total)], ['Per person', fmt(Math.round(S.stats.total / G.members.length))], ['Still owed', fmt(open)], ['Transfers to settle', S.settleUp.length]].map(([k, v]) => `<div class="kpi"><small>${k}</small><b>${v}</b></div>`).join('');
    ({ expenses: renderExpenses, balances: renderBalances, stats: renderStats, activity: renderActivity, settings: renderSettings })[tab]();
  }

  function renderExpenses() {
    const fc = $('#f-cat'), fw = $('#f-who');
    if (fc.options.length === 1) fc.innerHTML += Object.entries(CAT).map(([k, [i, n]]) => `<option value="${k}">${i} ${n}</option>`).join('');
    const sel = fw.value; fw.innerHTML = '<option value="">Anyone paid</option>' + G.members.map(m => `<option value="${m.id}">${esc(m.name)} paid</option>`).join(''); fw.value = sel;
    const q = $('#q').value.trim().toLowerCase();
    const list = [...G.expenses].filter(e => (!q || (e.title + ' ' + e.note).toLowerCase().includes(q)) && (!fc.value || e.category === fc.value) && (!fw.value || e.paidBy === fw.value)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    if (!list.length) { $('#list').innerHTML = `<div class="empty">${G.expenses.length ? 'Nothing matches your filters.' : '🧾 No expenses yet.<br/>Add the first one with <b>+ Expense</b>.'}</div>`; return; }
    let day = '', html = '';
    for (const e of list) {
      if (e.date !== day) { day = e.date; html += `<div class="day">${new Date(day + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>`; }
      const n = Object.keys(e.shares).length, modeTxt = { equal: 'split equally', exact: 'exact amounts', percent: 'by %', shares: 'by shares' }[e.split.mode];
      html += `<div class="exp" data-id="${e.id}"><div class="ic">${CAT[e.category]?.[0] || '📦'}</div><div class="t"><b>${esc(e.title)}</b><small>${av(e.paidBy)} ${esc(mem(e.paidBy).name)} paid · ${n} people, ${modeTxt}${e.note ? ' · ' + esc(e.note) : ''}</small></div><div class="a"><b>${fmt(e.amount, e.currency)}</b>${e.currency !== G.currency ? `<small class="muted">≈ ${fmt(Ledger.convert(e.amount, e.currency, G.currency, G.rates))}</small>` : ''}</div></div>`;
    }
    $('#list').innerHTML = html;
    $$('#list .exp').forEach(el => el.onclick = () => openExpense(G.expenses.find(x => x.id === el.dataset.id)));
  }
  ['#q', '#f-cat', '#f-who'].forEach(s => $(s).addEventListener('input', renderExpenses));

  function renderBalances() {
    const S = G.summary;
    Charts.balances($('#bal-chart'), G.members.map(m => ({ label: m.name, value: S.balances[m.id] || 0 })).sort((a, b) => b.value - a.value), v => fmt(v));
    $('#saved').textContent = S.transfersSaved ? `${S.transfersSaved} fewer transfers than paying each debt separately` : '';
    $('#saved').classList.toggle('hidden', !S.transfersSaved);
    $('#plan').innerHTML = S.settleUp.length ? S.settleUp.map((t, i) => `<div class="tr">${av(t.from)}<div class="who"><b>${esc(mem(t.from).name)}</b> pays <b>${esc(mem(t.to).name)}</b></div><b class="amt">${fmt(t.amount)}</b>${G.canEdit ? `<button class="btn sm" data-i="${i}">Mark paid</button>` : ''}</div>`).join('') : '<div class="empty">🎉 Everyone is settled up!</div>';
    $$('#plan [data-i]').forEach(b => b.onclick = async () => {
      const t = S.settleUp[b.dataset.i];
      try { await mutate(`/api/groups/${G.id}/settlements`, { method: 'POST', body: { from: t.from, to: t.to, amountMinor: t.amount, currency: G.currency } }); toast('Payment recorded ✓'); } catch (e) { toast(e.message); }
    });
    $('#flow').classList.toggle('hidden', !S.settleUp.length);
    if (S.settleUp.length) Charts.flow($('#flow'), G.members, S.settleUp, v => fmt(v));
    $('#payments').innerHTML = G.settlements.length ? [...G.settlements].reverse().map(s => `<div class="pm">${av(s.from)}<span><b>${esc(mem(s.from).name)}</b> → <b>${esc(mem(s.to).name)}</b> <small class="muted">${s.date}</small></span><b>${fmt(s.amount, s.currency)}</b>${G.canEdit ? `<button class="btn sm ghost" data-s="${s.id}" title="Remove">✕</button>` : ''}</div>`).join('') : '<p class="muted small" style="margin-bottom:10px">No payments recorded yet.</p>';
    $$('#payments [data-s]').forEach(b => b.onclick = async () => { if (!confirm('Remove this payment?')) return; try { await mutate(`/api/groups/${G.id}/settlements/${b.dataset.s}`, { method: 'DELETE' }); } catch (e) { toast(e.message); } });
  }

  function renderStats() {
    const st = G.summary.stats, cats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]);
    Charts.donut($('#cat-chart'), cats.map(([k, v]) => ({ label: k, value: v, color: CAT_COLORS[k] })), fmt(st.total));
    $('#cat-legend').innerHTML = cats.map(([k, v]) => `<span><i style="background:${CAT_COLORS[k]}"></i>${CAT[k][1]} · ${fmt(v)} (${Math.round(v / st.total * 100)}%)</span>`).join('') || '<span class="muted">No data yet</span>';
    const paid = {}; for (const e of G.expenses) paid[e.paidBy] = (paid[e.paidBy] || 0) + Ledger.convert(e.amount, e.currency, G.currency, G.rates);
    Charts.pairBars($('#who-chart'), G.members.map(m => ({ label: m.name, a: paid[m.id] || 0, b: st.byMember[m.id] || 0, color: m.color })), fmt);
    const monthly = Object.keys(st.byMonth).length > 1, series = Object.entries(monthly ? st.byMonth : st.byDay).sort();
    Charts.timeline($('#time-chart'), series.map(([k, v]) => ({ label: new Date((monthly ? k + '-01' : k) + 'T00:00').toLocaleDateString('en-GB', monthly ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }), value: v })), v => fmt(v));
  }

  function renderActivity() {
    $('#activity').innerHTML = G.activity.map(a => `<div class="act"><time>${new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time><span>${esc(a.msg)}</span></div>`).join('') || '<p class="muted">Nothing yet.</p>';
  }

  function renderSettings() {
    $('#s-emoji').value = G.emoji; $('#s-name').value = G.name;
    $('#s-people').innerHTML = G.members.map(m => `<div class="pm">${av(m.id)}<span>${esc(m.name)}</span><b class="${G.summary.balances[m.id] > 0 ? 'pos' : G.summary.balances[m.id] < 0 ? 'neg' : 'muted'}">${fmt(G.summary.balances[m.id])}</b>${G.canEdit ? `<button class="btn sm ghost" data-r="${m.id}" title="Rename">✎</button><button class="btn sm ghost" data-d="${m.id}" title="Remove">✕</button>` : ''}</div>`).join('');
    $$('#s-people [data-r]').forEach(b => b.onclick = async () => { const n = prompt('New name', mem(b.dataset.r).name); if (n) try { await mutate(`/api/groups/${G.id}/members/${b.dataset.r}`, { method: 'PATCH', body: { name: n } }); } catch (e) { toast(e.message); } });
    $$('#s-people [data-d]').forEach(b => b.onclick = async () => { if (confirm('Remove ' + mem(b.dataset.d).name + '?')) try { await mutate(`/api/groups/${G.id}/members/${b.dataset.d}`, { method: 'DELETE' }); } catch (e) { toast(e.message); } });
    $('#s-rates').innerHTML = Object.keys(meta.currencies).filter(c => c !== G.currency).map(c => `<label>1 ${c} = <input data-c="${c}" inputmode="decimal" placeholder="—" value="${G.rates[c] ?? ''}" /> ${G.currency}</label>`).join('');
  }
  $('#s-save').onclick = async () => { try { await mutate('/api/groups/' + G.id, { method: 'PATCH', body: { name: $('#s-name').value, emoji: $('#s-emoji').value } }); toast('Saved'); } catch (e) { toast(e.message); } };
  $('#s-add').onclick = async () => { try { await mutate(`/api/groups/${G.id}/members`, { method: 'POST', body: { name: $('#s-new').value } }); $('#s-new').value = ''; } catch (e) { toast(e.message); } };
  $('#s-rates-save').onclick = async () => { const rates = {}; $$('#s-rates input').forEach(i => { if (i.value.trim()) rates[i.dataset.c] = Number(i.value.replace(',', '.')); }); try { await mutate('/api/groups/' + G.id, { method: 'PATCH', body: { rates } }); toast('Rates saved'); } catch (e) { toast(e.message); } };

  $('#share').onclick = async () => {
    const base = `${location.origin}/#/g/${G.id}`, edit = keys[G.id] ? `${base}/k/${keys[G.id]}` : null;
    const choice = edit ? confirm('OK copies the EDIT link (friends can add expenses).\nCancel copies a READ-ONLY link.') : false;
    await navigator.clipboard?.writeText(choice ? edit : base).catch(() => {});
    toast(choice ? 'Edit link copied' : 'Read-only link copied');
  };

  // ---------- expense editor ----------
  const E = { editing: null, mode: 'equal', cat: 'food', on: new Set(), vals: {} };
  $$('[data-close]').forEach(b => b.onclick = () => b.closest('.modal').classList.add('hidden'));
  $$('.modal').forEach(m => m.addEventListener('mousedown', e => { if (e.target === m) m.classList.add('hidden'); }));
  addEventListener('keydown', e => { if (e.key === 'Escape') $$('.modal').forEach(m => m.classList.add('hidden')); });
  $('#add-exp').onclick = () => openExpense(null);
  function openExpense(exp) {
    E.editing = exp; E.mode = exp?.split.mode || 'equal'; E.cat = exp?.category || 'food';
    E.on = new Set(exp ? exp.split.members : G.members.map(m => m.id)); E.vals = { ...(exp?.split.values || {}) };
    const cur = exp?.currency || G.currency, d = meta.currencies[cur].decimals;
    $('#exp-title').textContent = exp ? (G.canEdit ? 'Edit expense' : 'Expense') : 'Add expense';
    $('#e-title').value = exp?.title || ''; $('#e-amount').value = exp ? (exp.amount / 10 ** d).toFixed(d) : ''; $('#e-note').value = exp?.note || '';
    $('#e-cur').innerHTML = [G.currency, ...Object.keys(G.rates)].map(c => `<option ${c === cur ? 'selected' : ''}>${c}</option>`).join('');
    $('#e-paid').innerHTML = G.members.map(m => `<option value="${m.id}" ${m.id === (exp?.paidBy || G.members[0].id) ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
    $('#e-date').value = exp?.date || new Date().toISOString().slice(0, 10);
    $('#e-cats').innerHTML = Object.entries(CAT).map(([k, [i, n]]) => `<button type="button" data-c="${k}" class="${k === E.cat ? 'on' : ''}">${i} ${n}</button>`).join('');
    $$('#e-cats button').forEach(b => b.onclick = () => { E.cat = b.dataset.c; $$('#e-cats button').forEach(x => x.classList.toggle('on', x === b)); });
    $$('#e-modes button').forEach(b => b.classList.toggle('on', b.dataset.m === E.mode));
    $('#e-del').classList.toggle('hidden', !exp || !G.canEdit); $('#e-err').textContent = '';
    $('#exp-form button.primary').disabled = !G.canEdit;
    drawSplit(); $('#m-exp').classList.remove('hidden'); setTimeout(() => $('#e-title').focus(), 50);
  }
  $$('#e-modes button').forEach(b => b.onclick = () => { E.mode = b.dataset.m; $$('#e-modes button').forEach(x => x.classList.toggle('on', x === b)); if (E.mode === 'shares') G.members.forEach(m => E.vals[m.id] ??= 1); drawSplit(); });
  function drawSplit() {
    $('#e-split').innerHTML = G.members.map(m => `<div class="sm-row"><input type="checkbox" data-m="${m.id}" ${E.on.has(m.id) ? 'checked' : ''} /><span class="nm">${av(m.id)} ${esc(m.name)}</span>${E.mode === 'equal' ? '' : `<input class="v" data-v="${m.id}" inputmode="decimal" placeholder="${E.mode === 'percent' ? '%' : E.mode === 'shares' ? 'shares' : '0.00'}" value="${E.vals[m.id] ?? ''}" ${E.on.has(m.id) ? '' : 'disabled'} />`}<span class="calc" data-calc="${m.id}"></span></div>`).join('');
    $$('#e-split [data-m]').forEach(c => c.onchange = () => { c.checked ? E.on.add(c.dataset.m) : E.on.delete(c.dataset.m); drawSplit(); });
    $$('#e-split [data-v]').forEach(i => i.oninput = () => { E.vals[i.dataset.v] = i.value; preview(); });
    preview();
  }
  function splitBody() { const members = G.members.map(m => m.id).filter(id => E.on.has(id)); return { mode: E.mode, members, values: Object.fromEntries(members.map(id => [id, Number(String(E.vals[id] ?? 0).replace(',', '.')) || 0])) }; }
  // live preview with the same code the server uses
  function preview() {
    const cur = $('#e-cur').value; $$('[data-calc]').forEach(s => s.textContent = '');
    let amount; try { amount = Ledger.toMinor($('#e-amount').value || 0, cur); } catch { amount = 0; }
    const sum = $('#e-sum');
    try {
      if (!(amount > 0)) { sum.textContent = ''; return; }
      const sh = Ledger.computeSplit(amount, splitBody(), cur);
      for (const [id, v] of Object.entries(sh)) $(`[data-calc="${id}"]`).textContent = Ledger.format(v, cur);
      sum.className = 'split-sum pos'; sum.textContent = `✓ ${Ledger.format(amount, cur)} split across ${Object.keys(sh).length}`;
    } catch (e) { sum.className = 'split-sum neg'; sum.textContent = e.message; }
  }
  ['#e-amount', '#e-cur'].forEach(s => $(s).addEventListener('input', preview));
  $('#exp-form').onsubmit = async e => {
    e.preventDefault();
    const body = { title: $('#e-title').value, amount: $('#e-amount').value.replace(',', '.'), currency: $('#e-cur').value, paidBy: $('#e-paid').value, date: $('#e-date').value, category: E.cat, note: $('#e-note').value, split: splitBody() };
    try {
      if (E.editing) await mutate(`/api/groups/${G.id}/expenses/${E.editing.id}`, { method: 'PUT', body }); else await mutate(`/api/groups/${G.id}/expenses`, { method: 'POST', body });
      $('#m-exp').classList.add('hidden'); toast(E.editing ? 'Expense updated' : 'Expense added');
    } catch (err) { $('#e-err').textContent = err.message; }
  };
  $('#e-del').onclick = async () => { if (!confirm('Delete this expense?')) return; try { await mutate(`/api/groups/${G.id}/expenses/${E.editing.id}`, { method: 'DELETE' }); $('#m-exp').classList.add('hidden'); toast('Deleted'); } catch (e) { toast(e.message); } };

  // ---------- payment ----------
  $('#add-pay').onclick = () => {
    const opts = G.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
    $('#p-from').innerHTML = opts; $('#p-to').innerHTML = opts; if (G.members[1]) $('#p-to').value = G.members[1].id;
    $('#p-cur').innerHTML = [G.currency, ...Object.keys(G.rates)].map(c => `<option>${c}</option>`).join(''); $('#p-amount').value = ''; $('#p-err').textContent = '';
    $('#m-pay').classList.remove('hidden');
  };
  $('#pay-form').onsubmit = async e => {
    e.preventDefault();
    try { await mutate(`/api/groups/${G.id}/settlements`, { method: 'POST', body: { from: $('#p-from').value, to: $('#p-to').value, amount: $('#p-amount').value.replace(',', '.'), currency: $('#p-cur').value } }); $('#m-pay').classList.add('hidden'); toast('Payment recorded'); }
    catch (err) { $('#p-err').textContent = err.message; }
  };

  addEventListener('resize', () => { clearTimeout(route.r); route.r = setTimeout(render, 150); });
  route();
})();
