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

let sector = 'musea';
let yearF = 'alle';
let statusF = 'komend';
let cityF = 'alle';
let q = '';
let limit = 80;
let liveConcerts = null; // geladen uit concerts.json

const TODAY = new Date().toISOString().slice(0, 10);
const fmt = d => {
  const dt = new Date(d + 'T12:00:00');
  return isNaN(dt) ? d : dt.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
};
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SRC_LABEL = {
  thelist: 'The List',
  bluescafe: 'Bluescafe API',
  podiuminfo: 'Podiuminfo RSS',
  curated: 'Uitgelicht',
};

async function loadConcerts(checkUpstream = false) {
  const info = document.getElementById('liveInfo');
  try {
    const res = await fetch(`./concerts.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      liveConcerts = await res.json();
      populateCities();
      const dt = liveConcerts.updated_at ? new Date(liveConcerts.updated_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'recent';
      let msg = `<strong>● Live</strong> · ${liveConcerts.events_count.toLocaleString('nl-NL')} concerten · ${liveConcerts.venues_count.toLocaleString('nl-NL')} podia · ${liveConcerts.cities_count} steden (bijgewerkt ${dt})`;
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
      if (info) info.innerHTML = msg;
    }
  } catch (e) {
    if (info) info.textContent = 'Kon live concertdata niet laden; toont basislijst.';
  }
  if (sector === 'muziek') render();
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
    return window.CULTUUR_DATA.sectors.musea.map(([inst, titel, s, e, z]) => ({
      inst,
      city: '',
      titel,
      s,
      e,
      url: '',
      src: z === 'b' ? '✓' : '≈',
      st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
    }));
  }
  const base = liveConcerts && liveConcerts.events
    ? liveConcerts.events.map(([titel, inst, city, d, url, src]) => ({
        inst,
        city,
        titel,
        s: d,
        e: d,
        url,
        src: SRC_LABEL[src] || src,
        st: d < TODAY ? 'verleden' : (d === TODAY ? 'lopend' : 'komend'),
      }))
    : window.CULTUUR_DATA.sectors.muziek.map(([inst, titel, s, e, z]) => ({
        inst,
        city: '',
        titel,
        s,
        e,
        url: '',
        src: z === 'b' ? '✓' : '≈',
        st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend'),
      }));
  return base;
}

function render() {
  const isMuziek = sector === 'muziek';
  document.getElementById('liveBar').classList.toggle('hidden', !isMuziek);
  document.getElementById('citySelect').classList.toggle('hidden', !isMuziek);

  const sf = document.getElementById('statusFilters');
  if (isMuziek) {
    const opts = [['komend', 'Komend'], ['lopend', 'Vandaag'], ['verleden', 'Verleden'], ['alle', 'Alles']];
    sf.innerHTML = opts.map(([k, lbl]) => `<button type="button" class="chip ${k === statusF ? 'on' : ''}" data-st="${k}">${lbl}</button>`).join('');
  } else {
    sf.innerHTML = '';
  }

  let rows = getRows();
  if (isMuziek && statusF !== 'alle') {
    rows = rows.filter(r => r.st === statusF);
  }
  if (isMuziek && cityF !== 'alle') {
    rows = rows.filter(r => r.city === cityF);
  }

  const years = [...new Set(rows.map(r => r.s.slice(0, 4)))].sort();
  const f = document.getElementById('filters');
  f.innerHTML = ['alle', ...years].map(y => `<button type="button" class="chip ${y === yearF ? 'on' : ''}" data-y="${y}">${y === 'alle' ? 'Alle jaren' : y}</button>`).join('');

  if (yearF !== 'alle') rows = rows.filter(r => r.s.slice(0, 4) === yearF);
  if (q) {
    rows = rows.filter(r => `${r.titel} ${r.inst} ${r.city}`.toLowerCase().includes(q));
  }

  rows.sort((a, b) => (isMuziek && statusF === 'verleden') ? b.s.localeCompare(a.s) : a.s.localeCompare(b.s));

  const total = rows.length;
  const shown = rows.slice(0, limit);
  document.getElementById('count').textContent = `${total.toLocaleString('nl-NL')} items${total > shown.length ? ` (toont eerste ${shown.length})` : ''}`;

  let last = '', html = '';
  for (const r of shown) {
    const y = r.s.slice(0, 4);
    if (y !== last) { html += `<div class="yr">${y}</div>`; last = y; }
    const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
    const titleHtml = r.url
      ? `<a class="item-link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.titel)} ↗</a>`
      : esc(r.titel);
    const loc = r.city ? `${esc(r.inst)} · ${esc(r.city)}` : esc(r.inst);
    html += `<div class="item"><h3>${titleHtml}</h3><div class="meta"><span>${loc}</span><span>${per}</span><span class="st ${r.st}">${r.st === 'lopend' && isMuziek ? 'vandaag' : r.st}</span><span class="src-badge">${esc(r.src)}</span></div></div>`;
  }
  document.getElementById('list').innerHTML = html || '<p class="count">Geen resultaten gevonden voor dit filter.</p>';
  document.getElementById('btnMore').classList.toggle('hidden', shown.length >= total);
}

document.addEventListener('DOMContentLoaded', () => {
  loadVersion();
  loadConcerts(false);

  document.getElementById('tabs').addEventListener('click', e => {
    const b = e.target.closest('.tab'); if (!b) return;
    sector = b.dataset.sector;
    yearF = 'alle';
    limit = 80;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === b));
    render();
  });

  document.getElementById('statusFilters').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    statusF = b.dataset.st; yearF = 'alle'; limit = 80; render();
  });

  document.getElementById('filters').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    yearF = b.dataset.y; limit = 80; render();
  });

  document.getElementById('citySelect').addEventListener('change', e => {
    cityF = e.target.value; limit = 80; render();
  });

  document.getElementById('q').addEventListener('input', e => {
    q = e.target.value.trim().toLowerCase(); limit = 80; render();
  });

  document.getElementById('btnMore').addEventListener('click', () => {
    limit += 80; render();
  });

  document.getElementById('btnSyncLive').addEventListener('click', () => {
    loadConcerts(true);
  });

  render();

  const helpModal = document.getElementById('helpModal');
  document.getElementById('btnOpenHelp').addEventListener('click', () => {
    helpModal.classList.add('open');
  });
  document.getElementById('btnCloseHelp').addEventListener('click', () => {
    helpModal.classList.remove('open');
  });
  helpModal.addEventListener('click', (e) => {
    if (e.target === helpModal) helpModal.classList.remove('open');
  });
  document.getElementById('btnRefreshApp').addEventListener('click', () => {
    window.location.replace(`./?t=${Date.now()}`);
  });
});
