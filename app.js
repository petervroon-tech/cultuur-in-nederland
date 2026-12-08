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

let sector = 'musea', yearF = 'alle', q = '';
const TODAY = new Date().toISOString().slice(0, 10);
const fmt = d => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });

function render() {
  const rows = window.CULTUUR_DATA.sectors[sector]
    .map(([inst, titel, s, e, z]) => ({ inst, titel, s, e, z, st: e < TODAY ? 'verleden' : (s > TODAY ? 'komend' : 'lopend') }))
    .sort((a, b) => a.s.localeCompare(b.s));
  const years = [...new Set(rows.map(r => r.s.slice(0, 4)))];
  const f = document.getElementById('filters');
  f.innerHTML = ['alle', ...years].map(y => `<button type="button" class="chip ${y === yearF ? 'on' : ''}" data-y="${y}">${y === 'alle' ? 'Alle jaren' : y}</button>`).join('');
  const vis = rows.filter(r => (yearF === 'alle' || r.s.slice(0, 4) === yearF) && (r.titel + ' ' + r.inst).toLowerCase().includes(q));
  document.getElementById('count').textContent = `${vis.length} items`;
  let last = '', html = '';
  for (const r of vis) {
    const y = r.s.slice(0, 4);
    if (y !== last) { html += `<div class="yr">${y}</div>`; last = y; }
    const per = r.s === r.e ? fmt(r.s) : `${fmt(r.s)} – ${fmt(r.e)}`;
    html += `<div class="item"><h3>${r.titel}</h3><div class="meta"><span>${r.inst}</span><span>${per}</span><span class="st ${r.st}">${r.st}</span><span>${r.z === 'b' ? '✓' : '≈'}</span></div></div>`;
  }
  document.getElementById('list').innerHTML = html;
}

document.addEventListener('DOMContentLoaded', () => {
  loadVersion();
  document.getElementById('tabs').addEventListener('click', e => {
    const b = e.target.closest('.tab'); if (!b) return;
    sector = b.dataset.sector; yearF = 'alle';
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === b));
    render();
  });
  document.getElementById('filters').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    yearF = b.dataset.y; render();
  });
  document.getElementById('q').addEventListener('input', e => { q = e.target.value.toLowerCase(); render(); });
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
