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
  gigantfilm: '🎬 GIGANT Film',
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
    msg = `<strong>✨ Apeldoorn Actueel</strong> · ${liveApeldoorn.events_count} cultuur, muziek &amp; films op ${liveApeldoorn.venues_count} plekken`;
  } else if (liveConcerts) {
    msg = `<strong>✨ Vandaag bijgewerkt</strong> · ${liveConcerts.events_count.toLocaleString('nl-NL')} concerten in ${liveConcerts.cities_count} steden`;
  }
  if (checkUpstream) {
    try {
      const up = await fetch(`https://thelistaccess.nl/api/entity-map?t=${Date.now()}`, { cache: 'no-store' });
      if (up.ok) {
        const upData = await up.json();
        msg += ` · Bron actief (${upData.counts?.upcomingEvents || ''} komend)`;
      }
    } catch (e) {}
  }
  info.innerHTML = msg || 'Cultuuroverzicht laden…';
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
        src: z === 'b' ? 'Bevestigd' : 'Verwacht',
        srcKey: 'musea',
        info: info || '',
        prijs: m.prijs || '',
        foto: m.foto || '',
        st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
      };
    });
  }
  const sourceArr = sector === 'apeldoorn'
    ? (liveApeldoorn?.events || [])
    : (liveConcerts?.events || []);
  const vPhotos = window.CULTUUR_DATA.venuePhotos || {};

  return sourceArr.map(([titel, inst, city, d, url, src, info, prijs, foto]) => ({
    inst,
    city,
    titel,
    s: d,
    e: d,
    url: url || '',
    src: SRC_LABEL[src] || src,
    srcKey: src,
    info: info || '',
    prijs: prijs || '',
    foto: foto || vPhotos[inst] || '',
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

const wikiCache = new Map();
async function fetchWikiSummary(query) {
  if (!query) return null;
  const clean = query.replace(/\(.*?\)|[–—].*$/g, '').trim();
  if (!clean || clean.length < 3) return null;
  if (wikiCache.has(clean)) return wikiCache.get(clean);
  try {
    const r = await fetch(`https://nl.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(clean)}`);
    if (!r.ok) { wikiCache.set(clean, null); return null; }
    const d = await r.json();
    if (d.type === 'disambiguation' || !d.extract) { wikiCache.set(clean, null); return null; }
    const res = {
      title: d.title,
      extract: d.extract,
      img: d.thumbnail?.source || d.originalimage?.source || '',
      url: d.content_urls?.desktop?.page || '',
    };
    wikiCache.set(clean, res);
    return res;
  } catch (e) {
    wikiCache.set(clean, null);
    return null;
  }
}

async function hydrateMissingCardMedia() {
  const cards = document.querySelectorAll('#list article.item[data-idx]');
  let count = 0;
  for (const card of cards) {
    const idx = Number(card.dataset.idx);
    const r = currentShown[idx];
    if (!r || r.foto) continue;
    if (count >= 16) break;
    count++;
    const wiki = (await fetchWikiSummary(r.titel)) || (await fetchWikiSummary(r.inst));
    if (wiki?.img) {
      r.foto = wiki.img;
      const media = card.querySelector('.card-media');
      if (media) {
        const old = media.querySelector('.card-media-emoji');
        if (old) {
          const img = document.createElement('img');
          img.src = wiki.img;
          img.alt = r.titel;
          img.loading = 'lazy';
          old.replaceWith(img);
        }
      }
    }
  }
}

async function openDetail(idx) {
  const r = currentShown[idx];
  if (!r) return;
  const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
  const loc = r.city ? `${r.inst} · ${r.city}` : r.inst;
  const mMeta = window.CULTUUR_DATA.museumMeta?.[r.inst];
  const vFact = mMeta?.weetje || window.CULTUUR_DATA.venueFacts?.[r.inst] || '';
  const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${r.titel} ${r.inst}`)}`;

  const renderShowcase = (wiki) => {
    const photo = r.foto || wiki?.img || '';
    const heroImg = photo ? `<img src="${esc(photo)}" alt="${esc(r.titel)}" />` : '';
    const statusTxt = r.st === 'lopend' ? 'Nu te zien / Vandaag' : (r.st === 'komend' ? 'Binnenkort' : 'Afgelopen');

    document.getElementById('detailBody').innerHTML = `
      <div class="apple-hero">
        ${heroImg}
        <div class="apple-hero-scrim"></div>
        <button id="btnCloseDetailInner" class="apple-close" type="button" aria-label="Sluiten">✕</button>
        <div class="apple-hero-content">
          <span class="apple-kicker">${esc(loc)}</span>
          <h2 id="detailTitle" class="apple-title">${esc(r.titel)}</h2>
        </div>
      </div>
      <div class="apple-content">
        <div class="bento-grid">
          <div class="bento-tile">
            <div class="bento-label">📅 Periode &amp; Status</div>
            <div class="bento-val">${esc(per)} · ${statusTxt}</div>
          </div>
          <div class="bento-tile">
            <div class="bento-label">🎟️ Entree &amp; Tickets</div>
            <div class="bento-val">${esc(r.prijs || 'Zie officiële website')}</div>
          </div>
          ${r.info ? `<div class="bento-tile wide"><div class="bento-label">✨ Over deze gelegenheid</div><div class="bento-val lead">${esc(r.info)}</div></div>` : ''}
          ${vFact ? `<div class="bento-tile wide"><div class="bento-label">🏛️ Over ${esc(r.inst)}</div><div class="bento-val lead">${esc(vFact)}</div></div>` : ''}
          ${wiki ? `<div class="bento-tile wide"><div class="bento-label">💡 Wetenswaardigheid (${esc(wiki.title)})</div><div class="bento-val lead">${esc(wiki.extract)}</div></div>` : `<div id="wikiSlot" class="bento-tile wide"><div class="bento-label">💡 Wetenswaardigheden</div><div class="bento-val lead">Achtergrondverhaal ophalen…</div></div>`}
        </div>
        <div class="apple-dock">
          ${r.url ? `<a class="apple-btn primary" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Bekijk &amp; Tickets ↗</a>` : ''}
          <a class="apple-btn glass" href="${ytUrl}" target="_blank" rel="noopener noreferrer">🎬 Video's &amp; Trailers ↗</a>
          ${wiki?.url ? `<a class="apple-btn glass" href="${esc(wiki.url)}" target="_blank" rel="noopener noreferrer">📖 Wikipedia ↗</a>` : ''}
        </div>
      </div>`;
    document.getElementById('btnCloseDetailInner')?.addEventListener('click', () => {
      document.getElementById('detailModal').classList.remove('open');
    });
  };

  renderShowcase(null);
  document.getElementById('detailModal').classList.add('open');

  const wiki = (await fetchWikiSummary(r.titel)) || (await fetchWikiSummary(r.inst));
  if (document.getElementById('detailModal').classList.contains('open')) {
    if (wiki) {
      renderShowcase(wiki);
    } else {
      document.getElementById('wikiSlot')?.remove();
    }
  }
}

function render() {
  document.body.dataset.sector = sector;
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
    const isFilm = r.srcKey === 'gigantfilm';
    const grad = isFilm ? 'g-film' : (sector === 'musea' ? 'g-musea' : (sector === 'apeldoorn' ? 'g-apeldoorn' : 'g-muziek'));
    const emoji = isFilm ? '🎬' : (sector === 'musea' ? '🏛️' : (sector === 'apeldoorn' ? '🎭' : '🎵'));
    const mediaInner = r.foto
      ? `<img src="${esc(r.foto)}" alt="${esc(r.titel)}" loading="lazy" />`
      : `<span class="card-media-emoji">${emoji}</span>`;
    const stLbl = r.st === 'lopend' && isLiveTab ? 'vandaag' : r.st;
    const price = r.prijs ? `<span class="price-pill">${esc(r.prijs)}</span>` : '';
    const vFact = window.CULTUUR_DATA.venueFacts?.[r.inst] || '';
    const infoText = r.info || vFact || `Programma bij ${r.inst}${r.city ? ' in ' + r.city : ''}. Tik voor foto's, video's & weetjes.`;
    const desc = `<p class="item-desc">${esc(infoText)}</p>`;
    html += `<article class="item" data-idx="${idx}">
      <div class="card-media ${grad}">
        ${mediaInner}
        <div class="card-media-overlay"></div>
        <div class="card-badges-top">
          <span class="st ${r.st}">${stLbl}</span>
          ${price}
        </div>
      </div>
      <div class="card-body">
        <h3>${esc(r.titel)}</h3>
        ${desc}
        <div class="meta"><span>📍 ${loc}</span><span>📅 ${per}</span></div>
        <div class="card-footer">
          <span class="src-badge">${esc(r.src)}</span>
          <button type="button" class="btn-info-sm" data-idx="${idx}">Ontdek meer →</button>
        </div>
      </div>
    </article>`;
  });
  document.getElementById('list').innerHTML = html || '<p class="count">Geen items voor dit jaar/filter. Tik op de jaarknop (📅) om een ander jaar te kiezen.</p>';
  document.getElementById('btnMore').classList.toggle('hidden', currentShown.length >= total);
  hydrateMissingCardMedia();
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
  detailModal.addEventListener('click', e => { if (e.target === detailModal) detailModal.classList.remove('open'); });

  const helpModal = document.getElementById('helpModal');
  document.getElementById('btnOpenHelp').addEventListener('click', () => helpModal.classList.add('open'));
  document.getElementById('btnCloseHelp').addEventListener('click', () => helpModal.classList.remove('open'));
  helpModal.addEventListener('click', e => { if (e.target === helpModal) helpModal.classList.remove('open'); });
  document.getElementById('btnRefreshApp').addEventListener('click', () => window.location.replace(`./?t=${Date.now()}`));

  render();
});
