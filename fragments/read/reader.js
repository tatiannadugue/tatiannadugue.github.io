{
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const CFG = window.FRAGMENTS_CONFIG || {};
  const book = $('#book');
  const store = {
    get(k, d) { try { const v = localStorage.getItem('fragments:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('fragments:' + k, JSON.stringify(v)); return true; } catch { return false; } }
  };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = id => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- toast ----------
  const toastEl = $('#toast');
  let toastTimer;
  function toast(msg, action) {
    toastEl.innerHTML = '';
    const span = document.createElement('span'); span.textContent = msg; toastEl.append(span);
    if (action) {
      const b = document.createElement('button'); b.textContent = action.label;
      b.addEventListener('click', () => { action.run(); toastEl.hidden = true; });
      toastEl.append(b);
    }
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, action ? 9000 : 3500);
  }

  // ---------- load the book ----------
  // Locked edition: lock.json is present and every file is encrypted with a key
  // made from the password printed in the PDF. Without lock.json the book loads
  // as plain files (the preview).
  const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64e = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const normPw = pw => pw.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  let LOCK = null, KEY = null;
  const blobCache = new Map();
  async function decryptFile(path) {
    const res = await fetch(path + '.bin');
    if (!res.ok) throw new Error(path + ' ' + res.status);
    const buf = new Uint8Array(await res.arrayBuffer());
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, KEY, buf.slice(12));
  }
  const TYPES = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', mp3: 'audio/mpeg' };
  function mediaUrl(path) {
    if (!LOCK) return Promise.resolve(path);
    if (!blobCache.has(path)) {
      blobCache.set(path, decryptFile(path).then(buf =>
        URL.createObjectURL(new Blob([buf], { type: TYPES[path.split('.').pop()] || '' }))));
    }
    return blobCache.get(path);
  }
  async function deriveKey(pw) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normPw(pw)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64d(LOCK.salt), iterations: LOCK.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  }
  async function tryKey(key) {
    KEY = key;
    try { return new TextDecoder().decode(await decryptFile('content.html')); }
    catch { KEY = null; return null; }
  }
  function askPassword() {
    return new Promise(resolve => {
      document.body.classList.add('locked');
      book.innerHTML = `<form class="gate" id="gate">
        <img class="title-art" src="../assets/title-lettering.webp" alt="">
        <h1>Welcome to the interactive edition</h1>
        <p>Enter the password printed in your copy of <em>Fragments</em>.</p>
        <label class="sr-only" for="pw">Password</label>
        <input id="pw" type="password" autocomplete="current-password" required>
        <label class="remember"><input type="checkbox" id="remember" checked> Remember me on this device</label>
        <button class="btn" type="submit">Open the book</button>
        <p class="gate-msg" id="gate-msg" role="alert"></p>
        <p class="gate-help">Don’t have the book yet? <a href="../">Get the digital edition</a></p>
      </form>`;
      const f = $('#gate'), msg = $('#gate-msg');
      $('#pw').focus();
      f.addEventListener('submit', async e => {
        e.preventDefault();
        msg.textContent = 'Opening…';
        const key = await deriveKey($('#pw').value);
        const text = await tryKey(key);
        if (!text) { msg.textContent = 'That password doesn’t match. Check the page in your PDF and try again.'; return; }
        if ($('#remember').checked) store.set('key', b64e(await crypto.subtle.exportKey('raw', key)));
        document.body.classList.remove('locked');
        resolve(text);
      });
    });
  }
  async function loadContent() {
    try { const r = await fetch('lock.json', { cache: 'no-cache' }); if (r.ok) LOCK = await r.json(); } catch {}
    if (!LOCK) {
      const res = await fetch('content.html');
      if (!res.ok) throw new Error('content ' + res.status);
      return res.text();
    }
    const savedKey = store.get('key', null);
    if (savedKey) {
      try {
        const key = await crypto.subtle.importKey('raw', b64d(savedKey), { name: 'AES-GCM' }, true, ['decrypt']);
        const text = await tryKey(key);
        if (text) return encPaths(text);
      } catch {}
    }
    return encPaths(await askPassword());
  }
  // media paths become encrypted lookups, filled in as they come into view
  const encPaths = text => text.replace(/ (src|srcset|href)="media\//g, ' data-enc-$1="media/');
  function setupEncryptedMedia() {
    if (!LOCK) return;
    const els = $$('[data-enc-src],[data-enc-srcset],[data-enc-href]', book);
    const load = el => {
      if (el.dataset.encSrc) mediaUrl(el.dataset.encSrc).then(u => { el.src = u; });
      if (el.dataset.encHref) mediaUrl(el.dataset.encHref).then(u => { el.href = u; });
      if (el.dataset.encSrcset) mediaUrl(el.dataset.encSrcset).then(u => { el.srcset = u; });
    };
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); load(e.target); } }), { rootMargin: '800px 0px' });
    els.forEach(el => io.observe(el));
  }

  // ---------- contents ----------
  function buildToc(items) {
    const list = $('#toc-list');
    list.innerHTML = items.map(it => {
      const ic = it.feats.filter(f => f === 'listen' || f === 'write' || f === 'watch').map(icon).join('');
      return `<li class="${it.kind}" data-feats="${esc(it.feats.join(' '))}" data-q="${esc(it.title.toLowerCase())}">` +
        `<a href="#${esc(it.id)}" data-id="${esc(it.id)}"><span class="t">${esc(it.title)}</span>` +
        (ic ? `<span class="ic">${ic}</span>` : '') + `</a></li>`;
    }).join('') + '<li class="empty" hidden>No poems match.</li>';
  }

  let filter = 'all';
  function applyFilter() {
    const q = $('#find').value.trim().toLowerCase();
    let shown = 0;
    for (const li of $$('#toc-list li[data-q]')) {
      const okQ = !q || li.dataset.q.includes(q);
      const okF = filter === 'all' || li.dataset.feats.split(' ').includes(filter);
      li.classList.toggle('hide', !(okQ && okF));
      if (okQ && okF) shown++;
    }
    $('#toc-list .empty').hidden = shown > 0;
  }

  // ---------- drawer (phones) ----------
  const toc = $('#toc-panel'), scrim = $('#scrim'), openBtn = $('#open-toc');
  const isNarrow = () => matchMedia('(max-width: 900px)').matches;
  function setDrawer(open) {
    toc.classList.toggle('open', open);
    scrim.hidden = !open;
    openBtn.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(() => $('#toc-list a[aria-current="true"]')?.scrollIntoView({ block: 'center' }), 50);
    else openBtn.focus({ preventScroll: true });
  }

  // ---------- where am I ----------
  function watchPosition() {
    const now = $('#now-reading');
    const secs = $$('.sec', book);
    let current = null;
    const io = new IntersectionObserver(entries => {
      for (const e of entries) e.target._vis = e.isIntersecting;
      const vis = secs.find(s => s._vis);
      if (!vis || vis === current) return;
      current = vis;
      for (const a of $$('#toc-list a')) a.setAttribute('aria-current', String(a.dataset.id === vis.id));
      now.textContent = vis.dataset.title || 'Fragments';
      if (vis.id !== 'start') store.set('last', vis.id);
    }, { rootMargin: '-20% 0px -60% 0px' });
    secs.forEach(s => io.observe(s));
  }

  // ---------- fill in the blanks ----------
  const saved = store.get('blanks', {});
  function sizeBlank(inp) {
    const base = Number(getComputedStyle(inp).getPropertyValue('--w')) || 6;
    const len = inp.value.length;
    inp.style.width = len ? `calc(${Math.max(base * .62, len * .5 + 1)}em)` : '';
  }
  // Walk a fragment's lines: fixed words go to onText, each blank to onBlank.
  function walkLines(sec, onText, onBlank) {
    // only the fragment itself: not the hidden easter egg (Fragment #7)
    return $$('.lines > .ln', sec).filter(ln => !ln.closest('.easter')).map(ln => {
      const parts = [];
      const walk = n => {
        if (n.nodeType === 3) parts.push(onText(n.textContent));
        else if (n.matches?.('input.blank')) parts.push(onBlank(n));
        else n.childNodes.forEach(walk);
      };
      ln.childNodes.forEach(walk);
      return parts;
    });
  }
  const tidy = s => s.replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim();
  function filledText(sec) {
    // The fragment's words with the reader's own words in place of the blanks.
    return walkLines(sec, t => t, b => ' ' + (b.value.trim() || '____') + ' ')
      .map(p => tidy(p.join(''))).join('\n');
  }
  // Show a shared response with the reader's own words in bold, by matching it
  // against the fragment's fixed words.
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function boldResponse(sec, text) {
    const BL = '\u0000';
    const tpl = walkLines(sec, t => t, () => ' ' + BL + ' ').map(p => tidy(p.join('')));
    let got = text.replace(/\r/g, '').split('\n');
    if (got.length > tpl.length) got = got.slice(0, tpl.length);   // older responses with extra lines
    if (got.length !== tpl.length) return esc(text).replace(/\n/g, '<br>');
    return tpl.map((line, i) => {
      const bits = line.split(BL);
      const re = new RegExp('^' + bits.map(b => reEsc(b).replace(/ /g, '\\s*')).join('(.*?)') + '$');
      const m = got[i].trim().match(re);
      if (!m) return esc(got[i]);
      return bits.map((b, k) => esc(b) + (k < bits.length - 1
        ? (m[k + 1].trim() && m[k + 1].trim() !== '____' ? `<strong>${esc(m[k + 1].trim())}</strong>` : esc(m[k + 1]))
        : '')).join('').replace(/\s+/g, ' ');
    }).join('<br>');
  }
  function setupBlanks() {
    for (const inp of $$('input.blank', book)) {
      const v = saved[inp.dataset.b];
      if (v) inp.value = v;
      sizeBlank(inp);
      inp.addEventListener('input', () => {
        sizeBlank(inp);
        saved[inp.dataset.b] = inp.value;
        const ok = store.set('blanks', saved);
        const st = inp.closest('.sec').querySelector('.saved');
        if (st) st.textContent = ok ? 'Saved on this device.' : 'This browser isn’t letting the page save, so copy your words somewhere safe.';
      });
    }
    for (const tools of $$('.write-tools', book)) {
      const sec = tools.closest('.sec');
      const anyFilled = $$('input.blank', sec).some(i => i.value.trim());
      tools.innerHTML =
        `<span class="saved">${anyFilled ? 'Your words are saved on this device.' : 'Type in the blanks. Your words are saved on this device.'}</span>` +
        `<button class="btn" data-act="share">${icon('write')}Share with Tatianna</button>` +
        `<button class="btn ghost" data-act="others" aria-expanded="false">Read other readers’ words</button>`;
    }
    book.addEventListener('click', e => {
      const b = e.target.closest('.write-tools button');
      if (!b) return;
      const sec = b.closest('.sec');
      if (b.dataset.act === 'share') openShare(sec);
      else toggleOthers(sec, b);
    });
  }

  // share dialog
  const dlg = $('#share');
  let shareSec = null;
  const shareReady = () => CFG.shareFormUrl && CFG.fields && CFG.fields.words;
  function openShare(sec) {
    const filled = $$('input.blank', sec).some(i => i.value.trim());
    if (!filled) { toast('Fill in at least one blank first.'); $('input.blank', sec)?.focus(); return; }
    shareSec = sec;
    $('#share-preview').textContent = filledText(sec);
    $('#share-name').value = store.get('name', '');
    $('#share-note').textContent = shareReady() ? '' : 'Preview: sending switches on once Tatianna’s Google Form is connected.';
    $('#share-send').disabled = false;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  $('#share-cancel').addEventListener('click', () => dlg.close());
  $('#share-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!shareSec) return;
    const name = $('#share-name').value.trim();
    store.set('name', name);
    if (!shareReady()) { dlg.close(); toast('Preview only: nothing was sent.'); return; }
    const f = CFG.fields, body = new URLSearchParams();
    if (f.fragment) body.set(f.fragment, shareSec.dataset.title);
    body.set(f.words, filledText(shareSec));
    if (f.name) body.set(f.name, name);
    if (f.showPublicly) body.set(f.showPublicly, $('#share-public').checked ? 'Yes' : 'No');
    $('#share-send').disabled = true;
    try {
      // Google Forms accepts the answer but doesn't let the page read its reply.
      await fetch(CFG.shareFormUrl, { method: 'POST', mode: 'no-cors', body });
      dlg.close(); toast('Sent. Thank you for writing with me.');
    } catch {
      $('#share-note').textContent = 'That didn’t go through. Check your connection and try again.';
      $('#share-send').disabled = false;
    }
  });

  // other readers' words
  let approved = null;
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  async function getApproved() {
    if (approved) return approved;
    const res = await fetch(CFG.approvedCsvUrl);
    if (!res.ok) throw new Error('csv ' + res.status);
    const rows = parseCsv(await res.text());
    if (!rows.length) return (approved = []);
    const head = rows.shift().map(h => h.trim().toLowerCase());
    if (!head.some(h => h.includes('word'))) return (approved = []);   // nothing approved yet
    const col = n => head.findIndex(h => h.includes(n));
    const [cf, cw, cn] = [col('fragment'), col('word'), col('name')];
    approved = rows.filter(r => r[cw]).map(r => ({ fragment: (r[cf] || '').trim(), words: r[cw], name: (r[cn] || '').trim() }));
    return approved;
  }
  async function toggleOthers(sec, btn) {
    let box = $('.others', sec);
    if (box) { box.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
    box = document.createElement('div'); box.className = 'others';
    btn.setAttribute('aria-expanded', 'true');
    btn.closest('.write-tools').append(box);
    if (!CFG.approvedCsvUrl) {
      box.innerHTML = '<p class="none">Preview: once sharing is connected, words that readers send and Tatianna approves appear here.</p>';
      return;
    }
    box.innerHTML = '<p class="none">Loading…</p>';
    try {
      const list = (await getApproved()).filter(r => r.fragment === sec.dataset.title);
      box.innerHTML = list.length
        ? list.map(r => `<p>${boldResponse(sec, r.words)}<span>${r.name ? '— ' + esc(r.name) : 'A reader'}</span></p>`).join('')
        : '<p class="none">No one has shared words here yet. Yours could be the first.</p>';
    } catch {
      box.innerHTML = '<p class="none">Other readers’ words couldn’t load right now.</p>';
    }
  }

  // ---------- Fragment #7 easter egg ----------
  function setupEaster() {
    const sec = $('#fragment-7'), egg = $('.easter', sec || document);
    if (!sec || !egg) return;
    const line = $('.lines > .ln', sec);
    line.innerHTML = `<span class="shatter" role="button" tabindex="0" aria-expanded="false" title="Shatter me">${line.innerHTML}</span>`;
    const btn = $('.shatter', line);
    const go = () => { egg.hidden = !egg.hidden; btn.setAttribute('aria-expanded', String(!egg.hidden)); };
    btn.addEventListener('click', go);
    btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  }

  // ---------- the reel ----------
  function setupReel() {
    for (const box of $$('.reel', book)) {
      const url = box.dataset.reel;
      box.innerHTML = `<a class="reel-card" href="${esc(url)}" target="_blank" rel="noopener">${icon('watch')}<span>Watch Tatianna perform “99¢ Store Universe”</span></a>` +
        `<blockquote class="instagram-media" data-instgrm-permalink="${esc(url)}?utm_source=ig_embed" data-instgrm-version="14"></blockquote>`;
      const io = new IntersectionObserver(es => {
        if (!es.some(e => e.isIntersecting)) return;
        io.disconnect();
        const s = document.createElement('script'); s.async = true; s.src = 'https://www.instagram.com/embed.js';
        s.onload = () => window.instgrm?.Embeds.process();
        document.body.append(s);
      }, { rootMargin: '600px 0px' });
      io.observe(box);
    }
  }

  // ---------- falling leaves for "I'm relearning how to speak" ----------
  function setupLeaves() {
    const sec = $('#relearning'), layer = $('#leaf-layer');
    if (!sec) return;
    if (reduceMotion) {
      sec.insertAdjacentHTML('beforeend', '<figure class="art art-after"><img alt="" style="max-width:90px"></figure>');
      mediaUrl('media/leaves/leaf1.png').then(u => { $('figure:last-child img', sec).src = u; });
      return;
    }
    const N = isNarrow() ? 9 : 14;
    const leaves = [];
    for (let i = 0; i < N; i++) {
      const el = document.createElement('div'); el.className = 'leaf';
      const size = 34 + Math.random() * 34;
      el.style.width = size + 'px';
      el.innerHTML = `<img alt="" style="--d:${(3.5 + Math.random() * 3).toFixed(1)}s;animation-delay:-${(Math.random() * 4).toFixed(1)}s">`;
      mediaUrl(`media/leaves/leaf${(i % 5) + 1}.png`).then(u => { el.firstChild.src = u; });
      layer.append(el);
      leaves.push({ el, x: Math.random(), speed: 1.5 + Math.random() * 1.4, phase: Math.random(), drift: (Math.random() - .5) * 120, spin: (Math.random() - .5) * 400 });
    }
    let active = false, raf = 0;
    function frame() {
      raf = 0;
      const r = sec.getBoundingClientRect(), vh = innerHeight, vw = book.getBoundingClientRect();
      const span = vh + 160;
      const scrolled = -r.top + vh;               // how far into the poem the reader has scrolled
      for (const l of leaves) {
        const y = ((scrolled * l.speed + l.phase * span) % span + span) % span - 120;
        const prog = y / span;
        let x = vw.left + l.x * vw.width + Math.sin(prog * Math.PI * 2) * 30 + prog * l.drift;
        l.el.style.transform = `translate(${x}px, ${y}px) rotate(${prog * l.spin}deg)`;
      }
    }
    const tick = () => { if (active && !raf) raf = requestAnimationFrame(frame); };
    new IntersectionObserver(es => {
      active = es[0].isIntersecting;
      layer.classList.toggle('on', active);
      tick();
    }, { rootMargin: '-10% 0px -10% 0px' }).observe(sec);
    addEventListener('scroll', tick, { passive: true });
    addEventListener('resize', tick);
  }

  // ---------- [english]: read it with or without the brackets ----------
  function setupBrackets() {
    const sec = $('#english'), btn = $('#br-toggle');
    if (!sec || !btn) return;
    btn.addEventListener('click', () => {
      const removing = !sec.classList.contains('br-fading');
      btn.setAttribute('aria-pressed', String(removing));
      btn.textContent = removing ? 'Bring the brackets back' : 'Read it without the brackets';
      if (removing) {
        sec.classList.add('br-fading');
        setTimeout(() => sec.classList.add('no-br'), reduceMotion ? 0 : 420);
      } else {
        sec.classList.remove('no-br');
        requestAnimationFrame(() => requestAnimationFrame(() => sec.classList.remove('br-fading')));
      }
    });
  }

  // ---------- Ranchers y poetas: English translation ----------
  function setupTranslation() {
    const sec = $('#ranchers-y-poetas'), btn = $('#tr-toggle');
    if (!sec || !btn) return;
    const tr = $('.translation', sec), orig = sec.querySelector(':scope > .lines');
    const title = $('.poem-title', sec), origTitle = title.innerHTML, trTitle = $('.tr-title', tr).innerHTML;
    $('.tr-title', tr).remove();
    orig.after(tr);
    btn.addEventListener('click', () => {
      const show = tr.hidden;
      tr.hidden = !show; orig.hidden = show;
      title.innerHTML = show ? trTitle : origTitle;
      btn.textContent = show ? 'Read the original' : 'Read the English translation';
      btn.setAttribute('aria-pressed', String(show));
      (show ? tr : orig).classList.add('fade-in');
      setTimeout(() => (show ? tr : orig).classList.remove('fade-in'), 500);
    });
  }

  // ---------- phones: keep Deep Threads' lines whole ----------
  function setupFitLines() {
    const fit = () => {
      for (const id of ['deep-threads']) {
        const lines = $(`#${id} .lines`); if (!lines) continue;
        lines.style.fontSize = '';
        lines.classList.remove('fit');
        if (!isNarrow()) continue;
        lines.classList.add('fit');                      // no wrapping while we measure
        const widest = Math.max(...$$('.ln', lines).map(l => l.scrollWidth));
        const room = lines.clientWidth;
        if (widest > room) lines.style.fontSize = (100 * room / widest * .98).toFixed(1) + '%';
      }
    };
    fit();
    addEventListener('resize', fit);
    document.fonts?.ready.then(fit);
  }

  // ---------- phones: the For my girl(s) drawing drifts down through the poem ----------
  function setupDrift() {
    const wrap = $('#for-my-girls .side-wrap'), fig = wrap && $('.art', wrap);
    if (!fig) return;
    let raf = 0;
    const place = () => {
      raf = 0;
      if (!matchMedia('(max-width: 560px)').matches) { fig.style.transform = ''; return; }
      const r = wrap.getBoundingClientRect(), vh = innerHeight;
      const room = Math.max(0, r.height - fig.offsetHeight);
      const p = Math.min(1, Math.max(0, (vh * .75 - r.top) / (r.height)));
      fig.style.transform = `translateY(${(p * room).toFixed(1)}px)`;
    };
    const tick = () => { if (!raf) raf = requestAnimationFrame(place); };
    addEventListener('scroll', tick, { passive: true });
    addEventListener('resize', tick);
    place();
  }

  // ---------- text size ----------
  function setupTextSize() {
    let step = store.get('size', 0);
    const apply = () => { document.documentElement.style.setProperty('--fs', `calc(${isNarrow() ? 18.5 : 20}px + ${step * 2}px)`); };
    if (step) apply();
    for (const b of $$('[data-size]')) b.addEventListener('click', () => {
      step = Math.max(-2, Math.min(5, step + Number(b.dataset.size)));
      store.set('size', step); apply();
    });
  }

  // ---------- start ----------
  async function start() {
    let htmlText;
    try { htmlText = await loadContent(); }
    catch { $('#loading').textContent = 'The book couldn’t open. Check your connection and refresh the page.'; return; }
    book.innerHTML = htmlText;
    setupEncryptedMedia();
    const items = JSON.parse($('#toc-data', book).textContent);
    buildToc(items);
    setupBlanks();
    setupEaster();
    setupReel();
    setupLeaves();
    setupBrackets();
    setupTranslation();
    setupFitLines();
    setupDrift();
    setupTextSize();
    watchPosition();

    $('#find').addEventListener('input', applyFilter);
    for (const c of $$('.chip')) c.addEventListener('click', () => {
      filter = c.dataset.filter;
      for (const o of $$('.chip')) { o.classList.toggle('on', o === c); o.setAttribute('aria-pressed', String(o === c)); }
      applyFilter();
    });
    openBtn.addEventListener('click', () => setDrawer(!toc.classList.contains('open')));
    $('#close-toc').addEventListener('click', () => setDrawer(false));
    scrim.addEventListener('click', () => setDrawer(false));
    addEventListener('keydown', e => { if (e.key === 'Escape' && toc.classList.contains('open')) setDrawer(false); });
    $('#toc-list').addEventListener('click', e => {
      const a = e.target.closest('a[data-id]'); if (!a) return;
      e.preventDefault();
      const target = document.getElementById(a.dataset.id);
      if (isNarrow()) setDrawer(false);
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
      try { history.replaceState(null, '', '#' + a.dataset.id); } catch {}
      target.setAttribute('tabindex', '-1'); target.focus({ preventScroll: true });
    });

    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash && document.getElementById(hash)) document.getElementById(hash).scrollIntoView();
    else {
      const last = store.get('last', null), el = last && document.getElementById(last);
      if (el) toast('Pick up where you left off?', { label: el.dataset.title.length > 28 ? 'Continue' : el.dataset.title, run: () => el.scrollIntoView({ behavior: 'smooth' }) });
    }
  }
  start();
}
