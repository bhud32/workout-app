/* 3D Form demos for Brandon's workout app.
   Uses the MIT-licensed TalktoFit 3D Exercises player (https://github.com/cihataykas/talktofit-3d-exercises),
   bundled with three.js into vendor3d/exercise-player.js. Data: 3d-data/ (male body only, matched exercises only). */
(function () {
  'use strict';
  const DATA = '3d-data';
  let cat = null, catP = null, modP = null;
  let modal = null, player = null, cur = null, state = null, pausedByUs = null, token = 0;

  function loadCatalog() {
    if (cat) return Promise.resolve(cat);
    if (!catP) catP = fetch(DATA + '/catalog.json').then((r) => { if (!r.ok) throw new Error('catalog ' + r.status); return r.json(); }).then((j) => { cat = j; refresh(); return j; }).catch((e) => { catP = null; throw e; });
    return catP;
  }
  function loadModule() { if (!modP) modP = import('./vendor3d/exercise-player.js').catch((e) => { modP = null; throw e; }); return modP; }
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function lookup(kind, key) {
    if (!cat) return null;
    const m = (cat[kind] || {})[key];
    return m ? { id: m.id, note: m.note || '', ex: cat.exercises[m.id] } : null;
  }
  function btnHTML(kind, key, label) {
    const m = lookup(kind, key);
    if (!m) return '';
    return '<button type="button" class="sm form3d-btn" data-form3d="' + kind + '" data-key="' + esc(key) + '" data-label="' + esc(label || '') + '" aria-label="3D form demo">&#129485; 3D Form</button>';
  }
  // Buttons are placeholders until the catalog loads; fill them in afterwards without re-rendering the screen.
  function refresh() {
    document.querySelectorAll('[data-form3d-slot]').forEach((slot) => {
      if (slot.dataset.filled) return;
      const h = btnHTML(slot.dataset.form3dSlot, slot.dataset.key, slot.dataset.label);
      slot.dataset.filled = '1'; if (h) slot.innerHTML = h;
    });
  }
  function slotHTML(kind, key, label) {
    if (cat) { const h = btnHTML(kind, key, label); return h ? '<span class="form3d-slot">' + h + '</span>' : ''; }
    loadCatalog().catch(() => {});
    return '<span class="form3d-slot" data-form3d-slot="' + kind + '" data-key="' + esc(key) + '" data-label="' + esc(label || '') + '"></span>';
  }

  // ---------- posture / mobility timers: pause while the demo is open, resume after ----------
  function pauseTimers() {
    pausedByUs = [];
    try {
      if (window.__pos && window.__pos() && !window.__pos().fin && window.__pos().seq && location.hash.indexOf('#/posrun/') === 0) {
        const pos = window.__pos(); const p = pos.seq[pos.i];
        if (p && p.kind !== 'reps' && !pos.paused) { pos.rem = Math.max(0, (pos.endAt - Date.now()) / 1000); pos.paused = true; pausedByUs.push('pos'); const b = document.getElementById('pos-pause'); if (b) b.textContent = '\u25B6 Resume'; }
      }
      if (window.__mob && window.__mob() && !window.__mob().fin && location.hash.indexOf('#/mob/') === 0) {
        const mob = window.__mob(); if (!mob.paused) { mob.rem = Math.max(0, (mob.endAt - Date.now()) / 1000); mob.paused = true; pausedByUs.push('mob'); const b = document.getElementById('mob-pause'); if (b) b.textContent = 'Resume'; }
      }
    } catch (e) { /* ignore */ }
  }
  function resumeTimers() {
    if (!pausedByUs) return;
    try {
      if (pausedByUs.indexOf('pos') >= 0 && window.__pos && window.__pos() && !window.__pos().fin && window.__pos().paused) { const pos = window.__pos(); pos.endAt = Date.now() + pos.rem * 1000; pos.paused = false; const b = document.getElementById('pos-pause'); if (b) b.textContent = '\u23F8 Pause'; if (window.__posTick) window.__posTick(); }
      if (pausedByUs.indexOf('mob') >= 0 && window.__mob && window.__mob() && !window.__mob().fin && window.__mob().paused) { const mob = window.__mob(); mob.endAt = Date.now() + mob.rem * 1000; mob.paused = false; const b = document.getElementById('mob-pause'); if (b) b.textContent = 'Pause'; }
    } catch (e) { /* ignore */ }
    pausedByUs = null;
  }

  function zoom(factor) {
    if (!player) return;
    const cam = player.camera, ctl = player.controls;
    if (!cam || !ctl) return;
    const off = cam.position.clone().sub(ctl.target); const len = off.length();
    const nl = Math.max(ctl.minDistance || 0.1, Math.min(ctl.maxDistance || 1e6, len * factor));
    cam.position.copy(ctl.target).add(off.setLength(nl)); ctl.update();
  }

  function buildModal(label, m) {
    const ex = m.ex;
    const mistakes = ex.mistakes || [];
    const muscles = ex.muscles || [];
    const el = document.createElement('div');
    el.className = 'modal form3d-modal'; el.id = 'form3d';
    el.innerHTML = '<div class="form3d-sheet" role="dialog" aria-modal="true" aria-label="3D form demo">' +
      '<div class="row sp form3d-head"><div style="min-width:0;flex:1"><h3 style="margin:0">' + esc(label || ex.name) + '</h3><div class="small mut">3D demo: ' + esc(ex.name) + ' \u00B7 TalktoFit 3D Exercises (MIT)</div></div><button class="sm" data-f3="close" aria-label="Close 3D demo">\u2715 Close</button></div>' +
      (m.note ? '<div class="small form3d-note">' + esc(m.note) + '</div>' : '') +
      '<div class="form3d-stage"><canvas id="form3d-canvas"></canvas><div class="form3d-msg" id="form3d-msg">Loading 3D demo\u2026</div>' +
      '<div class="form3d-zoom"><button class="sm" data-f3="zin" aria-label="Zoom in">+</button><button class="sm" data-f3="zout" aria-label="Zoom out">\u2212</button></div></div>' +
      '<div class="small mut form3d-tip">Drag to rotate \u00B7 pinch or use + / \u2212 to zoom</div>' +
      '<div class="row form3d-ctl"><button class="pri" data-f3="play" id="form3d-play">\u23F8 Pause</button><span class="small mut">Speed</span><button class="sm chip3d" data-f3="speed" data-v="0.5">0.5\u00D7</button><button class="sm chip3d on" data-f3="speed" data-v="1">1\u00D7</button></div>' +
      (mistakes.length ? '<div class="form3d-sec"><div class="small mut">Form</div><div class="chips"><button class="chip on" data-f3="good">Good form</button>' + mistakes.map((k, i) => '<button class="chip" data-f3="mistake" data-i="' + i + '">' + esc(k.label) + '</button>').join('') + '</div></div>' : '') +
      (muscles.length ? '<div class="form3d-sec"><div class="small mut">Muscle highlight</div><div class="chips"><button class="chip on" data-f3="muscle" data-i="0">All</button>' + muscles.map((k, i) => '<button class="chip" data-f3="muscle" data-i="' + (i + 1) + '">' + esc(k.name) + '</button>').join('') + '</div></div>' : '') +
      '</div>';
    return el;
  }

  async function open(kind, key, label) {
    close(true);
    const my = ++token;
    let m;
    try { await loadCatalog(); m = lookup(kind, key); } catch (e) { m = null; }
    if (!m) { alert('The 3D demo could not be loaded. Check your connection and try again.'); return; }
    pauseTimers();
    modal = buildModal(label, m); document.body.appendChild(modal); document.body.classList.add('form3d-open');
    state = { playing: true, speed: 1, mistake: null, muscle: 0 };
    cur = m;
    try {
      const mod = await loadModule();
      if (my !== token || !modal) return;
      const canvas = modal.querySelector('#form3d-canvas');
      player = new mod.ExercisePlayer(canvas, { data: DATA, background: null });
      const ok = await player.load(m.id, 'male', (m.ex.muscles || []).map((x) => x.share));
      if (my !== token || !modal) return;
      const msg = modal.querySelector('#form3d-msg'); if (msg) msg.hidden = true;
      player.play();
      window.__form3d = { player, id: m.id, ok };
    } catch (e) {
      if (my !== token || !modal) return;
      const msg = modal.querySelector('#form3d-msg'); if (msg) { msg.hidden = false; msg.textContent = 'Could not show the 3D demo: ' + (e && e.message ? e.message : e); }
      window.__form3dErr = String(e);
    }
  }

  function disposePlayer() {
    if (!player) return;
    try { player.pause(); } catch (e) { /* ignore */ }
    try { player.dispose(); } catch (e) { /* ignore */ }
    try { if (player.renderer && player.renderer.forceContextLoss) player.renderer.forceContextLoss(); } catch (e) { /* ignore */ }
    player = null; window.__form3d = null;
  }

  function close(silent) {
    token++;
    disposePlayer();
    if (modal) { modal.remove(); modal = null; }
    document.body.classList.remove('form3d-open');
    resumeTimers();
  }

  function setOn(sel, target) { modal.querySelectorAll(sel).forEach((b) => b.classList.toggle('on', b === target)); }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-form3d]');
    if (b) { e.preventDefault(); e.stopPropagation(); open(b.dataset.form3d, b.dataset.key, b.dataset.label); return; }
    if (!modal) return;
    if (e.target === modal) { close(); return; }
    const c = e.target.closest('[data-f3]'); if (!c) return;
    const a = c.dataset.f3;
    if (a === 'close') { close(); return; }
    if (!player) return;
    if (a === 'play') { if (player.playing) { player.pause(); c.innerHTML = '\u25B6 Play'; } else { player.play(); c.innerHTML = '\u23F8 Pause'; } }
    else if (a === 'speed') { player.speed = Number(c.dataset.v); setOn('[data-f3=speed]', c); }
    else if (a === 'zin') zoom(0.8);
    else if (a === 'zout') zoom(1.25);
    else if (a === 'good') { player.compare(null, false); setOn('[data-f3=good],[data-f3=mistake]', c); }
    else if (a === 'mistake') { const k = cur.ex.mistakes[+c.dataset.i]; player.compare({ id: k.id, region: k.region }, true); setOn('[data-f3=good],[data-f3=mistake]', c); }
    else if (a === 'muscle') { player.select(+c.dataset.i); setOn('[data-f3=muscle]', c); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal) close(); });

  window.Form3D = { slotHTML, open, close, refresh, get catalog() { return cat; }, get isOpen() { return !!modal; }, get hasPlayer() { return !!player; } };
  loadCatalog().catch(() => {});
})();
