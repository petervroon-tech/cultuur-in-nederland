async function loadVersion() {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const badge = document.getElementById('versionBadge');
      const helpBadge = document.getElementById('helpVersionBadge');
      const helpMeta = document.getElementById('helpBuildMeta');
      const helpLog = document.getElementById('helpChangelog');
      if (badge) badge.textContent = `v${data.version} (#${data.build})`;
      if (helpBadge) helpBadge.textContent = `v${data.version} Build ${data.build}`;
      if (helpMeta) {
        const dt = data.timestamp ? new Date(data.timestamp).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        helpMeta.textContent = `Build #${data.build} · Commit ${data.git_hash || '-'} · Bijgewerkt ${dt}`;
      }
      if (helpLog && Array.isArray(data.features)) {
        helpLog.innerHTML = data.features.map(f => `<li>${esc(f)}</li>`).join('');
      }
    }
  } catch (e) {}
}

const CURRENT_YEAR = String(new Date().getFullYear());
const TODAY = new Date().toISOString().slice(0, 10);

let sector = 'musea';
let yearF = 'alle';
let showPast = false; // Standaard ALLEEN heden en toekomst; verleden onder 1 knop
let cityF = 'alle';
let q = '';
let limit = 80;
let liveConcerts = null;
let liveApeldoorn = null;
let liveMusea = null;
let liveMuseaExpos = null;
let liveRegio = null;
let currentShown = [];
let activeDetailIdx = -1;

function hiResUrl(url) {
  if (!url) return '';
  return url.replace(/\/thumb\/(.+?)\/(\d+)px-([^/?]+)/, '/thumb/$1/1280px-$3');
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeUniqueArtwork(r) {
  const seed = hashStr(`${r.titel}|${r.inst}|${r.s}`);
  const palettes = [
    ['#0f172a', '#d97706', '#fbbf24'],
    ['#1e1b4b', '#7c3aed', '#ec4899'],
    ['#064e3b', '#059669', '#38bdf8'],
    ['#3b0764', '#db2777', '#fb923c'],
    ['#0c4a6e', '#0284c7', '#2dd4bf'],
    ['#451a03', '#b45309', '#fde047'],
    ['#172554', '#2563eb', '#a78bfa'],
    ['#4c0519', '#e11d48', '#fda4af'],
  ];
  const [bg, c1, c2] = palettes[seed % palettes.length];
  const cx1 = 40 + (seed % 240);
  const cy1 = 20 + ((seed >> 4) % 120);
  const cx2 = 120 + ((seed >> 8) % 220);
  const cy2 = 30 + ((seed >> 12) % 110);
  const rot = (seed % 60) - 30;
  const initials = (r.titel || r.inst || 'NL').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'NL';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="g${seed}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="60%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="200" fill="url(#g${seed})"/>
    <circle cx="${cx1}" cy="${cy1}" r="${55 + (seed % 45)}" fill="${c2}" fill-opacity="0.24"/>
    <circle cx="${cx2}" cy="${cy2}" r="${40 + ((seed >> 3) % 50)}" fill="#ffffff" fill-opacity="0.12"/>
    <rect x="${60 + (seed % 140)}" y="${25 + ((seed >> 5) % 60)}" width="130" height="130" rx="28" transform="rotate(${rot} 200 100)" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="3"/>
    <text x="200" y="114" text-anchor="middle" font-family="Georgia,serif" font-size="56" font-weight="700" fill="#ffffff" fill-opacity="0.26">${initials}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function openLightbox(src, title, credit) {
  if (!src) return;
  const lb = document.getElementById('photoLightbox');
  const img = document.getElementById('lightboxImg');
  img.classList.remove('zoomed');
  img.referrerPolicy = 'no-referrer';
  img.src = hiResUrl(src);
  img.alt = title || '';
  document.getElementById('lightboxCaption').textContent = `${title || ''}${credit ? ` · 📸 ${credit}` : ''} (tik op foto om te zoomen)`;
  lb.classList.add('open');
}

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
    const [mRes, meRes, rRes, cRes, aRes] = await Promise.all([
      fetch(`./musea.json?t=${Date.now()}`, { cache: 'no-store' }),
      fetch(`./musea_expos.json?t=${Date.now()}`, { cache: 'no-store' }),
      fetch(`./regio.json?t=${Date.now()}`, { cache: 'no-store' }),
      fetch(`./concerts.json?t=${Date.now()}`, { cache: 'no-store' }),
      fetch(`./apeldoorn.json?t=${Date.now()}`, { cache: 'no-store' }),
    ]);
    if (mRes.ok) {
      liveMusea = await mRes.json();
    }
    if (meRes.ok) {
      liveMuseaExpos = await meRes.json();
    }
    if (rRes.ok) {
      liveRegio = await rRes.json();
    }
    if (cRes.ok) {
      liveConcerts = await cRes.json();
    }
    if (aRes.ok) {
      liveApeldoorn = await aRes.json();
    }
    populateCities();
    updateLiveBanner(checkUpstream);
  } catch (e) {
    if (info) info.textContent = 'Kon live data niet laden.';
  }
  render();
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
  if (!sel) return;
  let cities = [];
  if (sector === 'musea') {
    const mCities = (liveMusea?.museums || []).map(r => r[1]).filter(Boolean);
    const cCities = Object.values(window.CULTUUR_DATA.museumMeta || {}).map(m => m.city).filter(Boolean);
    cities = [...new Set([...mCities, ...cCities])].sort((a, b) => a.localeCompare(b, 'nl'));
  } else if (sector === 'regio') {
    const r1 = (window.CULTUUR_DATA.sectors.regio || []).map(r => r[2]);
    const r2 = (liveRegio?.events || []).map(r => r[2]);
    cities = [...new Set([...r1, ...r2].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl'));
  } else if (liveConcerts) {
    cities = [...new Set(liveConcerts.events.map(r => r[2]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'nl'));
  }
  sel.innerHTML = '<option value="alle">Alle steden / plaatsen</option>' + cities.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  sel.value = cities.includes(cityF) ? cityF : 'alle';
}

function getRows() {
  if (sector === 'musea') {
    const meta = window.CULTUUR_DATA.museumMeta || {};
    const curated = window.CULTUUR_DATA.sectors.musea.map(([inst, titel, s, e, z, info]) => {
      const m = meta[inst] || {};
      return {
        inst,
        city: m.city || '',
        titel,
        s,
        e,
        url: m.url || '',
        src: z === 'b' ? 'Bevestigd' : 'Verwacht',
        srcKey: 'musea',
        info: info || '',
        prijs: m.prijs || '',
        foto: m.foto || '',
        fotoCredit: m.fotoCredit || inst,
        st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
      };
    });
    const curatedNames = new Set(curated.map(x => x.inst.toLowerCase()));
    const extra = [];
    for (const [naam, stad, prov, info, foto, url] of (liveMusea?.museums || [])) {
      if (curatedNames.has(naam.toLowerCase())) continue;
      const exps = liveMuseaExpos?.[naam];
      if (exps && exps.length) {
        for (const [etitel, es, ee, edesc, eurl, efoto] of exps) {
          const s = es || `${CURRENT_YEAR}-01-01`;
          const e = ee || `${Number(CURRENT_YEAR) + 1}-12-31`;
          extra.push({
            inst: naam,
            city: stad || prov || 'Nederland',
            titel: etitel,
            s,
            e,
            url: eurl || url || '',
            src: prov || 'Nederland',
            srcKey: 'musea',
            info: edesc || info || `Tentoonstelling bij ${naam}.`,
            prijs: 'Zie museumwebsite / Museumkaart',
            foto: foto || efoto || '',
            expoFoto: efoto || '',
            fotoCredit: foto ? 'Wikimedia Commons / Wikipedia' : naam,
            st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
          });
        }
      } else {
        extra.push({
          inst: naam,
          city: stad || prov || 'Nederland',
          titel: `Vaste collectie & actuele exposities — ${naam}`,
          s: `${CURRENT_YEAR}-01-01`,
          e: `${Number(CURRENT_YEAR) + 1}-12-31`,
          url: url || '',
          src: prov || 'Nederland',
          srcKey: 'musea',
          info: info || `Museum in ${stad || prov || 'Nederland'}.`,
          prijs: 'Zie museumwebsite / Museumkaart',
          foto: foto || '',
          fotoCredit: foto ? 'Wikimedia Commons / Wikipedia' : '',
          st: 'lopend',
        });
      }
    }
    return [...curated, ...extra];
  }
  if (sector === 'regio') {
    const curated = (window.CULTUUR_DATA.sectors.regio || []).map(([titel, inst, city, s, e, z, info, prijs, url, foto, credit]) => ({
      inst,
      city,
      titel,
      s,
      e,
      url: url || '',
      src: city || 'Regio & tradities',
      srcKey: 'regio',
      info: info || '',
      prijs: prijs || '',
      foto: foto || '',
      fotoCredit: credit || '',
      st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
    }));
    const seen = new Set(curated.map(x => x.titel.toLowerCase().slice(0, 22)));
    const extra = (liveRegio?.events || [])
      .filter(([titel]) => !seen.has(titel.toLowerCase().slice(0, 22)))
      .map(([titel, inst, city, s, e, info, foto, credit, url]) => ({
        inst,
        city,
        titel,
        s,
        e,
        url: url || '',
        src: 'Jaarlijks / Erfgoed',
        srcKey: 'regio',
        info: info || '',
        prijs: 'Zie officiële informatie',
        foto: foto || '',
        fotoCredit: credit || 'Wikimedia Commons / Wikipedia',
        st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
      }));
    return [...curated, ...extra];
  }
  const sourceArr = sector === 'apeldoorn'
    ? (liveApeldoorn?.events || [])
    : (liveConcerts?.events || []);
  const vPhotos = window.CULTUUR_DATA.venuePhotos || {};
  const vCredits = window.CULTUUR_DATA.venuePhotoCredits || {};

  return sourceArr.map(([titel, inst, city, d, url, src, info, prijs, foto]) => {
    const resolvedFoto = foto || vPhotos[inst] || '';
    const resolvedCredit = foto ? (SRC_LABEL[src] || inst) : (vCredits[inst] || '');
    return {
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
      foto: resolvedFoto,
      fotoCredit: resolvedCredit,
      st: d < TODAY ? 'verleden' : (d === TODAY ? 'lopend' : 'komend'),
    };
  });
}

function renderYearMenu(allRows) {
  const btn = document.getElementById('btnYear');
  const menu = document.getElementById('yearMenu');
  const years = [...new Set(allRows.map(r => r.s.slice(0, 4)))].sort((a, b) => b.localeCompare(a));

  btn.textContent = yearF === 'alle'
    ? (showPast ? '📅 Alle voorgaande jaren ▾' : '📅 Heden & Toekomst ▾')
    : `📅 ${yearF} ▾`;

  const opts = [
    { v: 'alle', lbl: showPast ? 'Alle voorgaande jaren' : 'Heden & Toekomst (alle)' },
    ...years.map(y => ({
      v: y,
      lbl: y === CURRENT_YEAR ? `${y} — Lopend jaar` : y,
    })),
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
    const imgUrl = d.thumbnail?.source || d.originalimage?.source || '';
    let imgCredit = imgUrl ? 'Wikimedia Commons / Wikipedia' : '';
    const rawFile = d.originalimage?.source?.split('/').pop() || '';
    if (rawFile) {
      try {
        const cr = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&origin=*&prop=imageinfo&iiprop=extmetadata&format=json&titles=File:${encodeURIComponent(decodeURIComponent(rawFile))}`);
        if (cr.ok) {
          const cd = await cr.json();
          const pg = Object.values(cd.query?.pages || {})[0];
          const meta = pg?.imageinfo?.[0]?.extmetadata;
          const artist = meta?.Artist?.value?.replace(/<[^>]+>/g, '').trim();
          const lic = meta?.LicenseShortName?.value || '';
          if (artist) imgCredit = lic ? `${artist} (${lic})` : artist;
        }
      } catch (e) {}
    }
    const res = {
      title: d.title,
      extract: d.extract,
      img: imgUrl,
      imgCredit,
      url: d.content_urls?.desktop?.page || '',
    };
    wikiCache.set(clean, res);
    return res;
  } catch (e) {
    wikiCache.set(clean, null);
    return null;
  }
}

const usedPhotos = new Set();

async function hydrateMissingCardMedia() {
  const cards = document.querySelectorAll('#list article.item[data-idx]');
  let count = 0;
  for (const card of cards) {
    const idx = Number(card.dataset.idx);
    const r = currentShown[idx];
    if (!r || !r.isArtwork) continue;
    if (count >= 16) break;
    count++;
    const wiki = (await fetchWikiSummary(r.titel)) || (await fetchWikiSummary(r.inst));
    if (wiki?.img && !usedPhotos.has(wiki.img)) {
      usedPhotos.add(wiki.img);
      r.foto = wiki.img;
      r.isArtwork = false;
      r.fotoCredit = wiki.imgCredit || 'Wikimedia Commons / Wikipedia';
      const media = card.querySelector('.card-media');
      if (media) {
        const imgEl = media.querySelector('img');
        if (imgEl) {
          imgEl.src = wiki.img;
          imgEl.alt = r.titel;
        }
        let cr = media.querySelector('.photo-credit');
        if (!cr) {
          cr = document.createElement('div');
          cr.className = 'photo-credit';
          media.appendChild(cr);
        }
        cr.textContent = `📸 ${r.fotoCredit}`;
      }
    }
  }
}

async function openDetail(idx) {
  const r = currentShown[idx];
  if (!r) return;
  activeDetailIdx = idx;
  const posEl = document.getElementById('detailPos');
  if (posEl) posEl.textContent = `${idx + 1} / ${currentShown.length}`;
  document.getElementById('detailTitle').textContent = r.titel;
  const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
  const loc = r.city ? `${r.inst} · ${r.city}` : r.inst;
  document.getElementById('detailBadges').innerHTML = [
    `<span class="pill-tag cyan">${esc(loc)}</span>`,
    `<span class="pill-tag green">${esc(per)}</span>`,
    r.prijs ? `<span class="price-pill">${esc(r.prijs)}</span>` : '',
  ].join('');

  const mMeta = window.CULTUUR_DATA.museumMeta?.[r.inst];
  const vFact = mMeta?.weetje || window.CULTUUR_DATA.venueFacts?.[r.inst] || '';
  const ytQuery = encodeURIComponent(`${r.titel} ${r.inst}`);
  const ytUrl = `https://www.youtube.com/results?search_query=${ytQuery}`;

  const renderBody = (wiki) => {
    const photo = r.foto || wiki?.img || '';
    const credit = r.foto ? (r.fotoCredit || r.src) : (wiki?.imgCredit || '');
    const parts = [];
    if (photo) {
      parts.push(`<div class="info-hero-wrap" id="detailPhotoWrap"><img class="detail-photo" src="${esc(photo)}" alt="${esc(r.titel)}" loading="lazy" referrerpolicy="no-referrer" /><span class="zoom-hint">🔍 Vergroten</span>${credit ? `<div class="info-hero-credit">📸 Fotograaf / maker: ${esc(credit)}</div>` : ''}</div>`);
    }
    parts.push(`<div class="info-tiles">
      <div class="info-tile teal"><div class="info-tile-lbl">📅 Periode</div><div class="info-tile-val">${esc(per)}</div></div>
      <div class="info-tile gold"><div class="info-tile-lbl">🎟️ Entree &amp; Tickets</div><div class="info-tile-val">${esc(r.prijs || 'Zie officiële website')}</div></div>
    </div>`);
    if (r.expos && r.expos.length) {
      parts.push(`<div class="expo-list" id="expoList">${r.expos.map((x, ei) => `<div class="expo-card" data-ei="${ei}">${x.expoFoto ? `<img class="expo-thumb" src="${esc(x.expoFoto)}" alt="${esc(x.titel)}" loading="lazy" referrerpolicy="no-referrer" />` : ''}<div class="expo-card-title">${esc(x.titel)}</div><span class="expo-card-date">📅 ${esc(x.s === x.e ? fmt(x.s) : `${fmt(x.s)} – ${fmt(x.e)}`)}</span><p class="expo-card-desc">${esc(x.info)}</p></div>`).join('')}</div>`);
    } else if (r.info) {
      parts.push(`<div class="expo-card"><div class="expo-card-title">✨ Over dit programma</div><p class="expo-card-desc">${esc(r.info)}</p></div>`);
    }
    if (vFact) parts.push(`<div class="fact-box vivid"><h4>💡 Wist je dat? — ${esc(r.inst)}</h4><p>${esc(vFact)}</p></div>`);
    if (wiki) {
      parts.push(`<div class="fact-box vivid"><h4>📖 Verhaal &amp; Achtergrond (${esc(wiki.title)})</h4><p>${esc(wiki.extract)}</p></div>`);
    } else {
      parts.push(`<div id="wikiSlot" class="fact-box vivid"><h4>📖 Verhaal &amp; Achtergrond</h4><p>Achtergrond &amp; foto ophalen…</p></div>`);
    }
    parts.push(`<div class="detail-actions">
      ${r.url ? `<a class="detail-cta vivid" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Officiële pagina / Tickets ↗</a>` : ''}
      <a class="detail-cta secondary" href="${ytUrl}" target="_blank" rel="noopener noreferrer">🎬 Films &amp; video's (YouTube) ↗</a>
      ${wiki?.url ? `<a class="detail-cta secondary" href="${esc(wiki.url)}" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>` : ''}
    </div>`);
    document.getElementById('detailBody').innerHTML = parts.join('');
    document.getElementById('detailPhotoWrap')?.addEventListener('click', () => openLightbox(photo, r.titel, credit));
  };

  renderBody(null);
  document.getElementById('detailModal').classList.add('open');

  const wiki = (await fetchWikiSummary(r.titel)) || (await fetchWikiSummary(r.inst));
  if (r.expos && r.expos.length) {
    for (const x of r.expos.slice(0, 6)) {
      if (!x.expoFoto) {
        const xw = await fetchWikiSummary(x.titel);
        if (xw?.img && xw.img !== r.foto) x.expoFoto = xw.img;
      }
    }
  }
  if (document.getElementById('detailModal').classList.contains('open')) {
    if (wiki) {
      renderBody(wiki);
    } else {
      document.getElementById('wikiSlot')?.remove();
      if (r.expos && r.expos.some(x => x.expoFoto)) renderBody(null);
    }
  }
}

function render() {
  document.body.dataset.sector = sector;
  const isLiveTab = sector === 'muziek' || sector === 'apeldoorn';
  document.getElementById('liveBar').classList.toggle('hidden', !isLiveTab);
  document.getElementById('citySelect').classList.toggle('hidden', sector === 'apeldoorn');
  if (isLiveTab) updateLiveBanner(false);

  const sf = document.getElementById('statusFilters');
  sf.innerHTML = `<button type="button" id="btnPastToggle" class="chip btn-past ${showPast ? 'on' : ''}">${showPast ? '✨ Terug naar Heden & Toekomst' : '🕰️ Verleden (Archief)'}</button>`;

  const allRows = getRows().filter(r => (showPast ? r.st === 'verleden' : (r.st === 'lopend' || r.st === 'komend')));
  renderYearMenu(allRows);

  let rows = allRows;
  if (yearF !== 'alle') rows = rows.filter(r => r.s.slice(0, 4) === yearF || (r.e && r.e.slice(0, 4) === yearF));
  if (sector !== 'apeldoorn' && cityF !== 'alle') rows = rows.filter(r => r.city === cityF);
  if (q) rows = rows.filter(r => `${r.titel} ${r.inst} ${r.city} ${r.info}`.toLowerCase().includes(q));

  rows.sort((a, b) => (showPast ? b.s.localeCompare(a.s) : a.s.localeCompare(b.s)));

  // Groepeer bij Musea zodat elk museum precies 1 keer voorkomt met eigen foto + alle exposities
  if (sector === 'musea') {
    const byMuseum = new Map();
    for (const r of rows) {
      if (!byMuseum.has(r.inst)) byMuseum.set(r.inst, []);
      byMuseum.get(r.inst).push(r);
    }
    const grouped = [];
    for (const [inst, exps] of byMuseum.entries()) {
      const first = exps[0];
      const expoLines = exps.map(x => `• ${x.titel} (${x.s === x.e ? fmt(x.s) : `${fmt(x.s)} – ${fmt(x.e)}`})`).join('\n');
      grouped.push({
        ...first,
        titel: inst,
        expos: exps,
        info: expoLines,
        src: `${exps.length} ${exps.length === 1 ? 'tentoonstelling' : 'tentoonstellingen'}`,
      });
    }
    rows = grouped;
  }

  const total = rows.length;
  currentShown = rows.slice(0, limit);
  document.getElementById('count').textContent = `${total.toLocaleString('nl-NL')} ${sector === 'musea' ? 'musea' : 'items'}${total > currentShown.length ? ` (toont eerste ${currentShown.length})` : ''}`;

  usedPhotos.clear();
  let last = '', html = '';
  currentShown.forEach((r, idx) => {
    if (sector !== 'musea') {
      const y = r.s.slice(0, 4);
      if (y !== last) { html += `<div class="yr">${y}</div>`; last = y; }
    }
    const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
    const loc = sector === 'musea'
      ? (r.city || 'Nederland')
      : (r.city ? `${esc(r.inst)} · ${esc(r.city)}` : esc(r.inst));
    const isFilm = r.srcKey === 'gigantfilm';
    const grad = isFilm ? 'g-film' : (sector === 'musea' ? 'g-musea' : (sector === 'apeldoorn' ? 'g-apeldoorn' : (sector === 'regio' ? 'g-regio' : 'g-muziek')));

    // Garandeer dat elke foto maar 1 keer voorkomt; maak anders een uniek eigen beeld
    if (r.foto && !usedPhotos.has(r.foto)) {
      usedPhotos.add(r.foto);
      r.isArtwork = false;
    } else {
      r.foto = makeUniqueArtwork(r);
      r.isArtwork = true;
      r.fotoCredit = 'Eigen beeld · Cultuur in Nederland';
    }
    const mediaInner = `<img src="${r.foto}" alt="${esc(r.titel)}" loading="lazy" referrerpolicy="no-referrer" />`;
    const stLbl = r.st === 'lopend' && isLiveTab ? 'vandaag' : r.st;
    const price = r.prijs ? `<span class="price-pill">${esc(r.prijs)}</span>` : '';
    const vFact = window.CULTUUR_DATA.venueFacts?.[r.inst] || '';
    const infoText = r.info || vFact || `Programma bij ${r.inst}${r.city ? ' in ' + r.city : ''}. Tik voor foto's, video's & weetjes.`;
    const desc = `<p class="item-desc">${esc(infoText)}</p>`;
    const creditHtml = r.foto && r.fotoCredit ? `<div class="photo-credit">📸 ${esc(r.fotoCredit)}</div>` : '';
    html += `<article class="item" data-idx="${idx}">
      <div class="card-media ${grad}">
        ${mediaInner}
        <div class="card-media-overlay"></div>
        <div class="card-badges-top">
          <span class="st ${r.st}">${stLbl}</span>
          ${price}
        </div>
        ${creditHtml}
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
    yearF = 'alle';
    cityF = 'alle';
    limit = 80;
    populateCities();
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
    if (!e.target.closest('#btnPastToggle')) return;
    showPast = !showPast;
    yearF = 'alle';
    limit = 80;
    render();
  });

  document.getElementById('citySelect').addEventListener('change', e => {
    cityF = e.target.value; limit = 80; render();
  });

  document.getElementById('q').addEventListener('input', e => {
    q = e.target.value.trim().toLowerCase(); limit = 80; render();
  });

  document.getElementById('list').addEventListener('error', e => {
    const img = e.target;
    if (img.tagName !== 'IMG' || img.dataset.fb) return;
    img.dataset.fb = '1';
    const card = img.closest('article.item[data-idx]');
    const r = card ? currentShown[Number(card.dataset.idx)] : null;
    if (r) {
      img.src = makeUniqueArtwork(r);
      const cr = card.querySelector('.photo-credit');
      if (cr) cr.textContent = '📸 Eigen beeld · Cultuur in Nederland';
    }
  }, true);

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

  const stepDetail = dir => {
    if (!currentShown.length) return;
    const next = (activeDetailIdx + dir + currentShown.length) % currentShown.length;
    openDetail(next);
  };
  document.getElementById('btnPrevItem').addEventListener('click', () => stepDetail(-1));
  document.getElementById('btnNextItem').addEventListener('click', () => stepDetail(1));

  // Swipe links/rechts in detailmodal (vorig/volgend item)
  let dTouchX = 0, dTouchY = 0;
  detailModal.addEventListener('touchstart', e => {
    dTouchX = e.touches[0].clientX;
    dTouchY = e.touches[0].clientY;
  }, { passive: true });
  detailModal.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - dTouchX;
    const dy = e.changedTouches[0].clientY - dTouchY;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      stepDetail(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  // Swipe links/rechts op hoofdpagina tussen sectoren (Musea <-> Muziek <-> Apeldoorn)
  const sectorOrder = ['musea', 'muziek', 'apeldoorn', 'regio'];
  const mainEl = document.getElementById('programma');
  let mTouchX = 0, mTouchY = 0;
  mainEl.addEventListener('touchstart', e => {
    mTouchX = e.touches[0].clientX;
    mTouchY = e.touches[0].clientY;
  }, { passive: true });
  mainEl.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - mTouchX;
    const dy = e.changedTouches[0].clientY - mTouchY;
    if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      const i = sectorOrder.indexOf(sector);
      const ni = dx < 0 ? Math.min(sectorOrder.length - 1, i + 1) : Math.max(0, i - 1);
      if (ni !== i) {
        sector = sectorOrder[ni];
        yearF = 'alle';
        limit = 80;
        document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.sector === sector));
        render();
      }
    }
  }, { passive: true });

  // Lightbox sluiten en in-/uitzoomen
  const lb = document.getElementById('photoLightbox');
  const lbImg = document.getElementById('lightboxImg');
  document.getElementById('btnCloseLightbox').addEventListener('click', () => lb.classList.remove('open'));
  lb.addEventListener('click', e => { if (e.target === lb) lb.classList.remove('open'); });
  lbImg.addEventListener('click', () => lbImg.classList.toggle('zoomed'));

  const helpModal = document.getElementById('helpModal');
  document.getElementById('btnOpenHelp').addEventListener('click', () => helpModal.classList.add('open'));
  document.getElementById('btnCloseHelp').addEventListener('click', () => helpModal.classList.remove('open'));
  helpModal.addEventListener('click', e => { if (e.target === helpModal) helpModal.classList.remove('open'); });
  document.getElementById('btnRefreshApp').addEventListener('click', () => window.location.replace(`./?t=${Date.now()}`));

  render();
});
