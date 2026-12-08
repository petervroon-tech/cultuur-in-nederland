document.addEventListener('DOMContentLoaded', async () => {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const badge = document.getElementById('versionBadge');
      if (badge) badge.textContent = `v${data.version} (#${data.build})`;
    }
  } catch (e) {}
});
