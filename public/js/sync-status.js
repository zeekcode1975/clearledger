// Sidebar "Synced" indicator: reflects whether the browser is online.
(function () {
  const el = document.getElementById('sidebar-sync');
  if (!el) return;
  const label = el.querySelector('span');
  function update() {
    const online = navigator.onLine !== false;
    el.classList.toggle('is-offline', !online);
    label.textContent = online ? 'Synced' : 'Offline';
  }
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
})();
