// ClearLedger — Achievements (client catalog + API cache).
// Keep the catalog in sync with src/achievements.js; the server validates every unlock/share.
import { apiRequest } from './api.js';

export const ACHIEVEMENTS = [
  { id: 'coin_first_drop', game: 'Coin Stack', game_id: 'coin-stack', name: 'First Drop', description: 'Drop your first coin on the pedestal.', tier: 'starter' },
  { id: 'coin_height_5', game: 'Coin Stack', game_id: 'coin-stack', name: 'Getting Stacked', description: 'Reach a height of 5 coins.', tier: 'starter' },
  { id: 'coin_height_10', game: 'Coin Stack', game_id: 'coin-stack', name: 'Ten High', description: 'Reach a height of 10 coins.', tier: 'builder' },
  { id: 'coin_height_20', game: 'Coin Stack', game_id: 'coin-stack', name: 'Tower Builder', description: 'Reach a height of 20 coins.', tier: 'builder' },
  { id: 'coin_height_30', game: 'Coin Stack', game_id: 'coin-stack', name: 'Skyscraper', description: 'Reach a height of 30 coins.', tier: 'master' },
  { id: 'coin_clean_run', game: 'Coin Stack', game_id: 'coin-stack', name: 'Steady Hands', description: 'Finish a run of 5 or more coins without losing a life.', tier: 'master' },
  { id: 'coin_record', game: 'Coin Stack', game_id: 'coin-stack', name: 'Personal Best', description: 'Beat your personal best height.', tier: 'builder' },
];

const BY_ID = new Map(ACHIEVEMENTS.map((item) => [item.id, item]));
export function getAchievement(id) {
  return BY_ID.get(id) || null;
}

export function achievementIcon(id) {
  switch (id) {
    case 'coin_first_drop': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="6" rx="6.5" ry="2.8"/><path d="M5.5 6v5c0 1.5 2.9 2.8 6.5 2.8s6.5-1.3 6.5-2.8V6"/><path d="M12 14v7m-3-3l3 3 3-3"/></svg>';
    case 'coin_height_5': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="17.5" rx="6" ry="2.4"/><path d="M6 13.5c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4M6 9.5c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4M6 5.5C6 6.8 8.7 8 12 8s6-1.2 6-2.5S15.3 3 12 3 6 4.2 6 5.5z"/></svg>';
    case 'coin_height_10': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16"/><path d="M8 20V9m0 0l-2.5 2.5M8 9l2.5 2.5M16 20V4m0 0l-2.5 2.5M16 4l2.5 2.5"/></svg>';
    case 'coin_height_20': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V8l5-4v17M14 21V11l5-3v13M3 21h18"/><path d="M8 8h2M8 12h2M8 16h2M15 12h2M15 16h2"/></svg>';
    case 'coin_height_30': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l2.4 5.8L20 10l-5.6 2.2L12 18l-2.4-5.8L4 10l5.6-2.2z"/><path d="M18.5 16.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/></svg>';
    case 'coin_clean_run': return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-2.9 8.3-7 10-4.1-1.7-7-5.4-7-10V6z"/><path d="M9 12l2.2 2.2L15.2 10"/></svg>';
    default: return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4.5a2.5 2.5 0 0 0 2.5 4M17 6h2.5a2.5 2.5 0 0 1-2.5 4M12 14v4m-3 2h6"/></svg>';
  }
}

let cache = null;
let inflight = null;

export function getCachedAchievements() {
  return cache;
}

export async function loadAchievements(force = false) {
  if (cache && !force) return cache;
  if (inflight) return inflight;
  inflight = apiRequest('/api/achievements')
    .then((data) => {
      const items = Array.isArray(data?.items) ? data.items : [];
      cache = { items, byId: new Map(items.map((item) => [item.id, item])) };
      return cache;
    })
    .finally(() => { inflight = null; });
  return inflight;
}

export function applyUnlocked(id, unlockedAt = new Date().toISOString()) {
  if (!cache) return;
  const item = cache.byId.get(id);
  if (item && !item.unlocked) {
    item.unlocked = true;
    item.unlocked_at = unlockedAt;
  }
}

export async function unlockAchievement(id) {
  const res = await apiRequest('/api/achievements/unlock', {
    method: 'POST',
    body: { achievement_id: id },
  });
  if (res?.newly_unlocked) applyUnlocked(id, res.unlocked_at);
  return res;
}

export function showAchievementToast(name, id = '') {
  const toast = document.createElement('div');
  toast.className = 'cg-ach-toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = `<span class="cg-ach-toast-icon">${achievementIcon(id)}</span><span><small>Achievement unlocked</small><strong>${String(name || 'Achievement').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</strong></span>`;
  const root = document.querySelector('.cg-root');
  (root || document.body).appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 260);
  }, 3200);
}
