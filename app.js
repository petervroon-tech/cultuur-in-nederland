async function loadVersion() {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const badge = document.getElementById('versionBadge');
      const helpBadge = document.getElementById('helpVersionBadge');
      if (badge) badge.textContent = `v${data.version} (#${data.build})`;
      if (helpBadge) helpBadge.textContent = `v${data.version} Build ${data.build}`;
    }
  } catch (e) {}
}

const CURRENT_YEAR = String(new Date().getFullYear());
const TODAY = new Date().toISOString().slice(0, 10);

let sector = 'musea';
let yearF = CURRENT_YEAR; // Start altijd op lopend jaar
let statusF = 'alle';
let cityF = 'alle';
let q = '';
let limit = 80;
let liveConcerts = null;
let liveApeldoorn = null;
let currentShown = [];

const fmt = d => {
  const dt = new Date(d + 'T12:00:00');
  return isNaN(dt) ? d : dt.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
};
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SRC_LABEL = {
  thelist: 'The List',
  bluescafe: 'Bluescafe API',
  grotekerk: 'Grote Kerk API',
  gigant: 'GIGANT',
  flierefluiter: 'De Flierefluiter',
  puik: 'Puik Bieren',
  kroeg: 'Apeldoorn Kroegen',
  podiuminfo: 'Podiuminfo RSS',
  uitinapeldoorn: 'Uit in Apeldoorn',
};

async function loadLiveFeeds(checkUpstream = false) {
  const info = document.getElementById('liveInfo');
  try {
    const [cRes, aRes] = await Promise.all([
      fetch(`./concerts.json?t=${Date.now()}`, { cache: 'no-store' }),
      fetch(`./apeldoorn.json?t=${Date.now()}`, { cache: 'no-store' }),
    ]);
    if (cRes.ok) {
      liveConcerts = await cRes.json();
      populateCities();
    }
    if (aRes.ok) {
      liveApeldoorn = await aRes.json();
    }
    updateLiveBanner(checkUpstream);
  } catch (e) {
    if (info) info.textContent = 'Kon live data niet laden.';
  }
  if (sector === 'muziek' || sector === 'apeldoorn') render();
}

async function updateLiveBanner(checkUpstream = false) {
  const info = document.getElementById('liveInfo');
  if (!info) return;
  let msg = '';
  if (sector === 'apeldoorn' && liveApeldoorn) {
    const dt = liveApeldoorn.updated_at ? new Date(liveApeldoorn.updated_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    msg = `<strong>● Live Apeldoorn</strong> · ${liveApeldoorn.events_count} cultuuritems · ${liveApeldoorn.venues_count} locaties (Uit in Apeldoorn, Bluescafe, GIGANT · ${dt})`;
  } else if (liveConcerts) {
    const dt = liveConcerts.updated_at ? new Date(liveConcerts.updated_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    msg = `<strong>● Live NL</strong> · ${liveConcerts.events_count.toLocaleString('nl-NL')} concerten · ${liveConcerts.venues_count.toLocaleString('nl-NL')} podia · ${liveConcerts.cities_count} steden (${dt})`;
  }
  if (checkUpstream) {
    try {
      const up = await fetch(`https://thelistaccess.nl/api/entity-map?t=${Date.now()}`, { cache: 'no-store' });
      if (up.ok) {
        const upData = await up.json();
        const upDt = upData.observedAt ? new Date(upData.observedAt).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
        msg += ` · Bron live (${upData.counts?.upcomingEvents || ''} komend, ${upDt})`;
      }
    } catch (e) {}
  }
  info.innerHTML = msg || 'Live data laden…';
}

function populateCities() {
  const sel = document.getElementById('citySelect');
  if (!sel || !liveConcerts) return;
  const cities = [...new Set(liveConcerts.events.map(r => r[2]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl'));
  sel.innerHTML = '<option value="alle">Alle steden</option>' + cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  sel.value = cityF;
}

function getRows() {
  if (sector === 'musea') {
    const meta = window.CULTUUR_DATA.museumMeta || {};
    return window.CULTUUR_DATA.sectors.musea.map(([inst, titel, s, e, z, info]) => {
      const m = meta[inst] || {};
      return {
        inst,
        city: '',
        titel,
        s,
        e,
        url: m.url || '',
        src: z === 'b' ? '✓ Bevestigd' : '≈ Indicatief',
        info: info || '',
        prijs: m.prijs || '',
        foto: '',
        st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
      };
    });
  }
  const sourceArr = sector === 'apeldoorn'
    ? (liveApeldoorn?.events || [])
    : (liveConcerts?.events || []);

  return sourceArr.map(([titel, inst, city, d, url, src, info, prijs, foto]) => ({
    inst,
    city,
    titel,
    s: d,
    e: d,
    url: url || '',
    src: SRC_LABEL[src] || src,
    info: info || '',
    prijs: prijs || '',
    foto: foto || '',
    st: d < TODAY ? 'verleden' : (d === TODAY ? 'lopend' : 'komend'),
  }));
}

function renderYearMenu(allRows) {
  const btn = document.getElementById('btnYear');
  const menu = document.getElementById('yearMenu');
  const years = [...new Set(allRows.map(r => r.s.slice(0, 4)))].sort((a, b) => b.localeCompare(a));
  if (!years.includes(CURRENT_YEAR)) years.unshift(CURRENT_YEAR);

  btn.textContent = yearF === 'alle'
    ? '📅 Alle jaren ▾'
    : `📅 ${yearF}${yearF === CURRENT_YEAR ? ' (Lopend)' : ''} ▾`;

  const opts = [
    ...years.map(y => ({
      v: y,
      lbl: y === CURRENT_YEAR ? `${y} — Lopend jaar` : (y < CURRENT_YEAR ? `${y} (voorgaand)` : `${y} (komend)`),
    })),
    { v: 'alle', lbl: 'Alle jaren' },
  ];
  menu.innerHTML = opts.map(o => `<button type="button" class="year-opt ${o.v === yearF ? 'on' : ''}" data-y="${o.v}">${o.lbl}</button>`).join('');
}

function openDetail(idx) {
  const r = currentShown[idx];
  if (!r) return;
  document.getElementById('detailTitle').textContent = r.titel;
  const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
  const loc = r.city ? `${r.inst} · ${r.city}` : r.inst;
  document.getElementById('detailBadges').innerHTML = [
    `<span class="pill-tag cyan">${esc(loc)}</span>`,
    `<span class="pill-tag green">${esc(per)}</span>`,
    r.prijs ? `<span class="price-pill">${esc(r.prijs)}</span>` : '',
  ].join('');

  const parts = [];
  if (r.foto) parts.push(`<img class="detail-photo" src="${esc(r.foto)}" alt="${esc(r.titel)}" loading="lazy" />`);
  if (r.info) parts.push(`<p>${esc(r.info)}</p>`);
  if (r.prijs) parts.push(`<p><strong>Prijs / Tickets:</strong> ${esc(r.prijs)}</p>`);
  parts.push(`<p><strong>Bron:</strong> ${esc(r.src)} · <strong>Status:</strong> ${esc(r.st)}</p>`);
  if (r.url) parts.push(`<a class="detail-cta" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Officiële pagina / Tickets ↗</a>`);

  document.getElementById('detailBody').innerHTML = parts.join('');
  document.getElementById('detailModal').classList.add('open');
}

function render() {
  const isLiveTab = sector === 'muziek' || sector === 'apeldoorn';
  document.getElementById('liveBar').classList.toggle('hidden', !isLiveTab);
  document.getElementById('citySelect').classList.toggle('hidden', sector !== 'muziek');
  if (isLiveTab) updateLiveBanner(false);

  const sf = document.getElementById('statusFilters');
  const opts = [['alle', 'Alles'], ['komend', 'Komend'], ['lopend', isLiveTab ? 'Vandaag' : 'Lopend'], ['verleden', 'Verleden']];
  sf.innerHTML = opts.map(([k, lbl]) => `<button type="button" class="chip ${k === statusF ? 'on' : ''}" data-st="${k}">${lbl}</button>`).join('');

  const allRows = getRows();
  renderYearMenu(allRows);

  let rows = allRows;
  if (yearF !== 'alle') rows = rows.filter(r => r.s.slice(0, 4) === yearF || (r.e && r.e.slice(0, 4) === yearF));
  if (statusF !== 'alle') rows = rows.filter(r => r.st === statusF);
  if (sector === 'muziek' && cityF !== 'alle') rows = rows.filter(r => r.city === cityF);
  if (q) rows = rows.filter(r => `${r.titel} ${r.inst} ${r.city} ${r.info}`.toLowerCase().includes(q));

  rows.sort((a, b) => (statusF === 'verleden' ? b.s.localeCompare(a.s) : a.s.localeCompare(b.s)));

  const total = rows.length;
  currentShown = rows.slice(0, limit);
  document.getElementById('count').textContent = `${total.toLocaleString('nl-NL')} items${total > currentShown.length ? ` (toont eerste ${currentShown.length})` : ''}`;

  let last = '', html = '';
  currentShown.forEach((r, idx) => {
    const y = r.s.slice(0, 4);
    if (y !== last) { html += `<div class="yr">${y}</div>`; last = y; }
    const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
    const loc = r.city ? `${esc(r.inst)} · ${esc(r.city)}` : esc(r.inst);
    const thumb = r.foto ? `<img class="item-thumb" src="${esc(r.foto)}" alt="" loading="lazy" />` : '';
    const desc = r.info ? `<p class="item-desc">${esc(r.info)}</p>` : '';
    const price = r.prijs ? `<span class="price-pill">${esc(r.prijs)}</span>` : '';
    html += `<div class="item" data-idx="${idx}"><div class="item-row">${thumb}<div class="item-main"><h3>${esc(r.titel)}</h3>${desc}<div class="meta"><span>${loc}</span><span>${per}</span><span class="st ${r.st}">${r.st === 'lopend' && isLiveTab ? 'vandaag' : r.st}</span>${price}<button type="button" class="btn-info-sm" data-idx="${idx}">ℹ️ Meer info</button></div></div></div></div>`;
  });
  document.getElementById('list').innerHTML = html || '<p class="count">Geen items voor dit jaar/filter. Tik op de jaarknop (📅) om een ander jaar te kiezen.</p>';
  document.getElementById('btnMore').classList.toggle('hidden', currentShown.length >= total);
}

document.addEventListener('DOMContentLoaded', () => {
  loadVersion();
  loadLiveFeeds(false);

  document.getElementById('tabs').addEventListener('click', e => {
    const b = e.target.closest('.tab'); if (!b) return;
    sector = b.dataset.sector;
    limit = 80;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === b));
    render();
  });

  const btnYear = document.getElementById('btnYear');
  const yearMenu = document.getElementById('yearMenu');
  btnYear.addEventListener('click', e => {
    e.stopPropagation();
    const open = yearMenu.classList.toggle('hidden');
    btnYear.setAttribute('aria-expanded', String(!open));
  });
  yearMenu.addEventListener('click', e => {
    const b = e.target.closest('.year-opt'); if (!b) return;
    yearF = b.dataset.y;
    limit = 80;
    yearMenu.classList.add('hidden');
    btnYear.setAttribute('aria-expanded', 'false');
    render();
  });
  document.addEventListener('click', () => yearMenu.classList.add('hidden'));

  document.getElementById('statusFilters').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    statusF = b.dataset.st; limit = 80; render();
  });

  document.getElementById('citySelect').addEventListener('change', e => {
    cityF = e.target.value; limit = 80; render();
  });

  document.getElementById('q').addEventListener('input', e => {
    q = e.target.value.trim().toLowerCase(); limit = 80; render();
  });

  document.getElementById('list').addEventListener('click', e => {
    const el = e.target.closest('[data-idx]');
    if (el) openDetail(Number(el.dataset.idx));
  });

  document.getElementById('btnMore').addEventListener('click', () => {
    limit += 80; render();
  });

  document.getElementById('btnSyncLive').addEventListener('click', () => {
    loadLiveFeeds(true);
  });

  const detailModal = document.getElementById('detailModal');
  document.getElementById('btnCloseDetail').addEventListener('click', () => detailModal.classList.remove('open'));
  detailModal.addEventListener('click', e => { if (e.target === detailModal) detailModal.classList.remove('open'); });

  const helpModal = document.getElementById('helpModal');
  document.getElementById('btnOpenHelp').addEventListener('click', () => helpModal.classList.add('open'));
  document.getElementById('btnCloseHelp').addEventListener('click', () => helpModal.classList.remove('open'));
  helpModal.addEventListener('click', e => { if (e.target === helpModal) helpModal.classList.remove('open'); });
  document.getElementById('btnRefreshApp').addEventListener('click', () => window.location.replace(`./?t=${Date.now()}`));

  render();
});
