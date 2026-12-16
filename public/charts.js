/* Tiny Canvas chart kit: diverging balance bars, donut, grouped bars, area timeline, transfer flow graph. */
const Charts = (() => {
  function setup(cv, h) { const dpr = devicePixelRatio || 1, w = cv.clientWidth || cv.parentElement.clientWidth; cv.style.height = h + 'px'; cv.width = w * dpr; cv.height = h * dpr; const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.font = '600 12px "Plus Jakarta Sans", sans-serif'; return [c, w, h]; }
  const ease = t => 1 - Math.pow(1 - t, 3);
  function animate(draw, ms = 600) { const t0 = performance.now(); (function f(now) { const k = Math.min(1, (now - t0) / ms); draw(ease(k)); if (k < 1) requestAnimationFrame(f); })(t0); }
  function rr(c, x, y, w, h, r) { r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2); if (w < 0) { x += w; w = -w; } c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }

  // rows: [{label, value, color}] — value signed
  function balances(cv, rows, fmt) {
    const h = Math.max(120, rows.length * 38 + 10), [c, w] = setup(cv, h), max = Math.max(1, ...rows.map(r => Math.abs(r.value))), mid = w / 2, half = w / 2 - 110;
    animate(k => {
      c.clearRect(0, 0, w, h); c.strokeStyle = '#e7e1d8'; c.beginPath(); c.moveTo(mid, 0); c.lineTo(mid, h); c.stroke();
      rows.forEach((r, i) => {
        const y = 8 + i * 38, len = (r.value / max) * half * k;
        c.fillStyle = r.value >= 0 ? '#17a673' : '#e5484d'; rr(c, mid, y + 6, len, 20, 6); c.fill();
        c.fillStyle = '#1d1b26'; c.textBaseline = 'middle'; c.textAlign = r.value >= 0 ? 'right' : 'left';
        c.fillText(r.label, r.value >= 0 ? mid - 8 : mid + 8, y + 16);
        c.fillStyle = r.value >= 0 ? '#17a673' : '#e5484d'; c.textAlign = r.value >= 0 ? 'left' : 'right';
        c.fillText(r.value === 0 ? 'settled' : fmt(r.value), mid + len + (r.value >= 0 ? 8 : -8), y + 16);
      });
    });
  }
  // slices: [{label, value, color}]
  function donut(cv, slices, center) {
    const [c, w, h] = setup(cv, 230), total = slices.reduce((a, s) => a + s.value, 0) || 1, cx = w / 2, cy = h / 2, R = 100, r = 64;
    animate(k => {
      c.clearRect(0, 0, w, h); let a = -Math.PI / 2;
      for (const s of slices) { const da = (s.value / total) * Math.PI * 2 * k; c.beginPath(); c.arc(cx, cy, R, a, a + da); c.arc(cx, cy, r, a + da, a, true); c.closePath(); c.fillStyle = s.color; c.fill(); a += da; }
      c.fillStyle = '#1d1b26'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 ${center.length > 12 ? 14 : 18}px "Plus Jakarta Sans"`; c.fillText(center, cx, cy - 6); c.font = '600 11px "Plus Jakarta Sans"'; c.fillStyle = '#6f6a7d'; c.fillText('TOTAL', cx, cy + 14);
    });
  }
  // groups: [{label, a, b, color}] two bars per person
  function pairBars(cv, groups, fmt) {
    const [c, w, h] = setup(cv, 230), max = Math.max(1, ...groups.flatMap(g => [g.a, g.b])), bw = Math.min(26, (w - 40) / groups.length / 2.6), gap = (w - 20) / groups.length;
    animate(k => {
      c.clearRect(0, 0, w, h);
      groups.forEach((g, i) => {
        const x = 10 + gap * i + gap / 2 - bw, base = h - 28;
        [[g.a, g.color, 1], [g.b, g.color, .35]].forEach(([v, col, al], j) => { const bh = (v / max) * (h - 60) * k; c.globalAlpha = al; c.fillStyle = col; rr(c, x + j * (bw + 2), base - bh, bw, bh, 5); c.fill(); c.globalAlpha = 1; });
        c.fillStyle = '#1d1b26'; c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText(g.label, x + bw, base + 8);
      });
      c.textAlign = 'left'; c.fillStyle = '#6f6a7d'; c.fillText('■ paid   ▢ share', 10, 4);
    });
  }
  // points: [{label, value}]
  function timeline(cv, points, fmt) {
    const [c, w, h] = setup(cv, 200), max = Math.max(1, ...points.map(p => p.value)), n = points.length;
    const X = i => n === 1 ? w / 2 : 30 + (i / (n - 1)) * (w - 60), Y = v => h - 30 - (v / max) * (h - 60);
    animate(k => {
      c.clearRect(0, 0, w, h); if (!n) return;
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#ff6a3d55'); g.addColorStop(1, '#ff6a3d00');
      c.beginPath(); c.moveTo(X(0), h - 30); points.forEach((p, i) => c.lineTo(X(i), Y(p.value * k))); c.lineTo(X(n - 1), h - 30); c.closePath(); c.fillStyle = g; c.fill();
      c.beginPath(); points.forEach((p, i) => i ? c.lineTo(X(i), Y(p.value * k)) : c.moveTo(X(i), Y(p.value * k))); c.strokeStyle = '#ff6a3d'; c.lineWidth = 3; c.stroke();
      points.forEach((p, i) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(X(i), Y(p.value * k), 5, 0, 7); c.fill(); c.strokeStyle = '#ff6a3d'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#6f6a7d'; c.textAlign = 'center'; c.fillText(p.label, X(i), h - 16); if (k === 1) { c.fillStyle = '#1d1b26'; c.fillText(fmt(p.value), X(i), Y(p.value) - 16); } });
    });
  }
  // people on a circle, arrows for transfers
  function flow(cv, people, transfers, fmt) {
    const [c, w, h] = setup(cv, 240), cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 34, pos = {};
    people.forEach((p, i) => { const a = -Math.PI / 2 + (i / people.length) * Math.PI * 2; pos[p.id] = [cx + Math.cos(a) * R, cy + Math.sin(a) * R]; });
    const max = Math.max(1, ...transfers.map(t => t.amount));
    let t0 = performance.now(); const tok = cv._tok = (cv._tok || 0) + 1;
    (function loop(now) {
      if (cv._tok !== tok || cv.offsetParent === null) return;
      const ph = ((now - t0) / 1400) % 1;
      c.clearRect(0, 0, w, h);
      for (const t of transfers) {
        const [x1, y1] = pos[t.from], [x2, y2] = pos[t.to], mx = (x1 + x2) / 2 + (y2 - y1) * .15, my = (y1 + y2) / 2 - (x2 - x1) * .15;
        c.strokeStyle = '#2b235033'; c.lineWidth = 2 + (t.amount / max) * 6; c.beginPath(); c.moveTo(x1, y1); c.quadraticCurveTo(mx, my, x2, y2); c.stroke();
        for (let d = 0; d < 3; d++) { const s = (ph + d / 3) % 1, bx = (1 - s) ** 2 * x1 + 2 * (1 - s) * s * mx + s * s * x2, by = (1 - s) ** 2 * y1 + 2 * (1 - s) * s * my + s * s * y2; c.fillStyle = '#ff6a3d'; c.beginPath(); c.arc(bx, by, 4, 0, 7); c.fill(); }
        c.fillStyle = '#1d1b26'; c.textAlign = 'center'; c.fillText(fmt(t.amount), mx, my - 6);
      }
      for (const p of people) { const [x, y] = pos[p.id]; c.fillStyle = p.color; c.beginPath(); c.arc(x, y, 18, 0, 7); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 12px "Plus Jakarta Sans"'; c.fillText(p.name.slice(0, 2).toUpperCase(), x, y); c.font = '600 12px "Plus Jakarta Sans"'; c.textBaseline = 'alphabetic'; }
      requestAnimationFrame(loop);
    })(t0);
  }
  return { balances, donut, pairBars, timeline, flow };
})();
