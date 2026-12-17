// ============================================================================
// Reflect right rail — payroll calendar + Shared Records / Contacts switcher
//   • Data arrives through the `cl:data` event from app.js; when the workspace
//     starts on chat / timer / games no event fires, so the rail fetches
//     /api/salaries and /api/expenses itself after a short grace period.
//   • Shared Records groups salaries by pay_date into `.rf-pay` cards.
//   • Contacts come from GET /api/chat/friends and open Ledger Chat directly.
// ============================================================================
import { animate } from 'motion';
import { apiRequest, escapeHtml, formatDate, formatMoney, todayStr } from '../api.js';
import { avatarSVG } from '../avatars.js';
import { SPRING } from './nav.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const currentCurrency = () => window.ClearLedgerApp?.getState?.()?.user?.currency || 'PHP';
const isShellVisible = () => !$('#app-shell')?.classList.contains('hidden');

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const ICON_PREV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>';
const ICON_NEXT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>';

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
function partsOf(key) {
  const [y, m, d] = String(key || '').split('-').map(Number);
  return { y, m: m - 1, d };
}
function dayLabel(key) {
  const { y, m, d } = partsOf(key);
  return new Date(y, m, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
const dayKey = (iso) => String(iso || '').slice(0, 10);

function skeletonHTML() {
  return `<div class="rf-rail-skel" aria-hidden="true">
    <div class="rf-cal">
      <div class="rf-boot-row" style="margin-bottom:10px">
        <span class="rf-skel" style="width:44%;height:13px"></span>
        <span class="rf-skel" style="width:46px;height:20px;margin-left:auto"></span>
      </div>
      <div class="rf-rail-skel-grid">${'<span class="rf-skel"></span>'.repeat(35)}</div>
      <div class="rf-boot-row" style="margin-top:12px">
        <span class="rf-skel" style="width:34%;height:11px"></span>
        <span class="rf-skel" style="width:56px;height:20px;border-radius:9999px;margin-left:auto"></span>
      </div>
    </div>
    <div class="rf-boot-card">
      <div class="rf-boot-row">
        <span class="rf-skel" style="width:42%;height:12px"></span>
        <span class="rf-skel" style="width:58px;height:20px;border-radius:9999px;margin-left:auto"></span>
      </div>
      <div class="rf-boot-lines">
        <span class="rf-skel" style="width:100%;height:10px"></span>
        <span class="rf-skel" style="width:82%;height:10px"></span>
        <span class="rf-skel" style="width:64%;height:22px"></span>
      </div>
    </div>
    <div class="rf-boot-card">
      <div class="rf-boot-row">
        <span class="rf-skel" style="width:50%;height:12px"></span>
        <span class="rf-skel" style="width:50px;height:20px;border-radius:9999px;margin-left:auto"></span>
      </div>
      <span class="rf-skel" style="width:70%;height:10px"></span>
    </div>
  </div>`;
}

function bodyHTML() {
  return `<div class="rf-rail-body">
    <section class="rf-cal" aria-label="Payroll calendar">
      <div class="rf-cal-head">
        <span class="rf-cal-title" id="rf-cal-title"></span>
        <div class="rf-cal-nav">
          <button type="button" data-cal-nav="-1" aria-label="Previous month" title="Previous month">${ICON_PREV}</button>
          <button type="button" data-cal-nav="1" aria-label="Next month" title="Next month">${ICON_NEXT}</button>
        </div>
      </div>
      <div class="rf-cal-dow" aria-hidden="true">${DOW.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="rf-cal-grid" role="group" aria-label="Days of the month"></div>
      <div class="rf-cal-foot"><span id="rf-cal-foot-label"></span><b id="rf-cal-foot-count"></b></div>
    </section>
    <div class="rf-switch" role="tablist" aria-label="Rail panel">
      <span class="rf-switch-glider" aria-hidden="true"></span>
      <button type="button" role="tab" id="rf-tab-records" data-rail-tab="records" aria-selected="true" aria-controls="rf-rail-panel">Shared Records</button>
      <button type="button" role="tab" id="rf-tab-contacts" data-rail-tab="contacts" aria-selected="false" aria-controls="rf-rail-panel" tabindex="-1">Contacts</button>
    </div>
    <div class="rf-panel" id="rf-rail-panel" role="tabpanel" aria-labelledby="rf-tab-records"></div>
  </div>`;
}

function contactsSkeletonHTML() {
  return `<div class="rf-rail-skel" aria-hidden="true">
    ${[0, 1, 2].map((i) => `<div class="rf-boot-row" style="padding:5px 8px">
      <span class="rf-skel round" style="width:32px;height:32px;flex:none"></span>
      <span class="rf-boot-lines">
        <span class="rf-skel" style="width:${58 + i * 9}%;height:11px"></span>
        <span class="rf-skel" style="width:34%;height:9px"></span>
      </span>
    </div>`).join('')}
  </div>`;
}

export function initRail() {
  const railEl = $('#rf-rail');
  if (!railEl) return { beginHydration() {}, endHydration() {}, hasData: () => false };

  const now = new Date();
  let today = todayStr();
  let viewYear = now.getFullYear();
  let viewMonth = now.getMonth();
  let selectedDate = today;
  let tab = 'records';

  let salaries = [];
  let expenses = [];
  let currency = 'PHP';
  let hasData = false;
  let dataSeq = 0;
  let fallbackTimer = null;
  let epoch = 0;

  let friends = [];
  let friendsLoaded = false;
  let friendsLoading = false;
  let friendsError = false;

  railEl.classList.add('is-hydrating');
  railEl.innerHTML = `${skeletonHTML()}${bodyHTML()}`;
  const body = $('.rf-rail-body', railEl);
  const panel = $('#rf-rail-panel', railEl);
  const grid = $('.rf-cal-grid', railEl);

  const payDays = () => new Set(salaries.map((s) => dayKey(s.pay_date)).filter(Boolean));
  const expDays = () => new Set(expenses.map((e) => dayKey(e.expense_date)).filter(Boolean));

  // ---------------------------------------------------------------- Calendar
  function renderCalendar() {
    const title = $('#rf-cal-title', railEl);
    if (title) title.innerHTML = `${MONTHS[viewMonth]}<small>${viewYear}</small>`;
    if (!grid) return;

    const pays = payDays();
    const exps = expDays();
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const cells = [];

    for (let i = 0; i < 42; i++) {
      const dayNum = i - firstDow + 1;
      const d = new Date(viewYear, viewMonth, dayNum);
      const y = d.getFullYear();
      const m = d.getMonth();
      const dd = d.getDate();
      const key = keyOf(y, m, dd);
      const isPay = pays.has(key);
      const isExp = exps.has(key);
      const cls = ['rf-cal-day'];
      if (m !== viewMonth) cls.push('is-out');
      if (key === today) cls.push('is-today');
      if (key === selectedDate) cls.push('is-sel');
      if (isPay) cls.push('is-pay');
      if (isExp) cls.push('is-exp');
      const label = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      const notes = [isPay ? 'payday' : '', isExp ? 'expense recorded' : ''].filter(Boolean).join(', ');
      cells.push(`<button type="button" class="${cls.join(' ')}" data-cal-date="${key}" aria-pressed="${key === selectedDate}"${key === today ? ' aria-current="date"' : ''} aria-label="${label}${notes ? ` — ${notes}` : ''}">${dd}</button>`);
    }
    grid.innerHTML = cells.join('');

    const labelEl = $('#rf-cal-foot-label', railEl);
    const countEl = $('#rf-cal-foot-count', railEl);
    if (labelEl) labelEl.textContent = selectedDate === today ? `Today · ${dayLabel(selectedDate)}` : dayLabel(selectedDate);
    if (countEl) {
      const n = salaries.filter((s) => dayKey(s.pay_date) === selectedDate).length
        + expenses.filter((e) => dayKey(e.expense_date) === selectedDate).length;
      countEl.textContent = `${n} ${n === 1 ? 'entry' : 'entries'}`;
    }
  }

  function selectDate(key) {
    const p = partsOf(key);
    if (!Number.isFinite(p.y) || !Number.isFinite(p.m) || !Number.isFinite(p.d)) return;
    selectedDate = key;
    if (p.m !== viewMonth || p.y !== viewYear) {
      viewYear = p.y;
      viewMonth = p.m;
    }
    renderCalendar();
    if (tab === 'records') renderPanel(false);
  }

  function shiftMonth(delta) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) { m = 11; y -= 1; } else if (m > 11) { m = 0; y += 1; }
    viewMonth = m;
    viewYear = y;
    renderCalendar();
  }

  // ---------------------------------------------------------------- Records
  function groupSalaries() {
    const map = new Map();
    for (const s of salaries) {
      const date = dayKey(s.pay_date);
      if (!date) continue;
      if (!map.has(date)) map.set(date, { date, items: [] });
      map.get(date).items.push(s);
    }
    return [...map.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  function payCardHTML(group) {
    const items = group.items;
    const n = items.length;
    const first = items[0] || {};
    const freq = first.pay_frequency || 'Semi-Monthly';
    const period = first.period_label || 'Regular Cutoff';
    const employer = first.employer || freq;
    const total = items.reduce((sum, s) => sum + (Number(s.net_pay) || 0), 0);
    const dateText = escapeHtml(formatDate(group.date));
    const noun = n === 1 ? 'entry' : 'entries';
    return `<article class="rf-pay" data-pay-date="${escapeHtml(group.date)}" aria-label="Shared payroll record">
      <header class="rf-pay-top">
        <span class="rf-pay-date"><small>PAY DATE</small> ${dateText}</span>
        <span class="rf-pay-badge">${n} ${noun}</span>
      </header>
      <dl class="rf-pay-grid">
        <div><dt>Period</dt><dd>${escapeHtml(period)}<em>${escapeHtml(freq)}</em></dd></div>
        <div><dt>Employer / Type</dt><dd>${escapeHtml(employer)}</dd></div>
        <div><dt>Payroll Total</dt><dd class="rf-pay-total">${escapeHtml(formatMoney(total, currency))}</dd></div>
        <div><dt>Status</dt><dd><i class="rf-pay-status"></i>Recorded</dd></div>
      </dl>
      <footer class="rf-pay-foot">
        <button type="button" data-pay-action="view">View Details</button>
        <button type="button" class="danger" data-pay-action="delete">Delete</button>
        <span class="confirm">
          <span data-confirm-text>Delete ${n} ${noun}?</span>
          <button type="button" class="danger" data-pay-action="confirm-delete">Delete</button>
          <button type="button" data-pay-action="cancel-delete">Cancel</button>
        </span>
      </footer>
    </article>`;
  }

  function recordsHTML() {
    if (!salaries.length) return '<div class="rf-empty">No shared salary records yet.<br>Payslips you add show up here.</div>';
    const groups = groupSalaries();
    if (!groups.length) return '<div class="rf-empty">No shared salary records yet.<br>Payslips you add show up here.</div>';
    const onSelected = groups.filter((g) => g.date === selectedDate);
    const shown = onSelected.length ? onSelected : groups;
    return shown.map(payCardHTML).join('');
  }

  async function deleteGroup(card, dateKeyStr, btn) {
    const group = groupSalaries().find((g) => g.date === dateKeyStr);
    if (!group || !group.items.length) return;
    const confirmText = $('[data-confirm-text]', card);
    const confirmBtns = $$('[data-pay-action="confirm-delete"], [data-pay-action="cancel-delete"]', card);
    const ids = group.items.map((s) => s.id).filter((id) => id != null);
    if (!ids.length) return;
    confirmBtns.forEach((b) => { b.disabled = true; });
    const prevText = confirmText ? confirmText.textContent : '';
    if (confirmText) confirmText.textContent = 'Deleting…';
    if (btn) btn.setAttribute('aria-busy', 'true');
    try {
      await Promise.all(ids.map((id) => apiRequest(`/api/salaries/${encodeURIComponent(id)}`, { method: 'DELETE' })));
      const removed = new Set(ids.map(String));
      salaries = salaries.filter((s) => !removed.has(String(s.id)));
      renderCalendar();
      renderPanel(false);
      window.dispatchEvent(new CustomEvent('cl:data-changed'));
    } catch (err) {
      if (confirmText) confirmText.textContent = err?.message || 'Could not delete.';
      confirmBtns.forEach((b) => { b.disabled = false; });
      if (btn) btn.removeAttribute('aria-busy');
      window.setTimeout(() => {
        if (!card.isConnected || !card.classList.contains('is-confirming')) return;
        if (confirmText) confirmText.textContent = prevText;
        card.classList.remove('is-confirming');
      }, 2800);
    }
  }

  function onPayAction(btn) {
    const card = btn.closest('.rf-pay');
    if (!card) return;
    const action = btn.dataset.payAction;
    if (action === 'view') {
      window.dispatchEvent(new CustomEvent('cl:goto', { detail: { view: 'salary' } }));
      return;
    }
    if (action === 'delete') {
      card.classList.add('is-confirming');
      $('[data-pay-action="confirm-delete"]', card)?.focus({ preventScroll: true });
      return;
    }
    if (action === 'cancel-delete') {
      card.classList.remove('is-confirming');
      $('[data-pay-action="delete"]', card)?.focus({ preventScroll: true });
      return;
    }
    if (action === 'confirm-delete') {
      deleteGroup(card, card.dataset.payDate, btn);
    }
  }

  // ---------------------------------------------------------------- Contacts
  function contactsHTML() {
    if (friendsLoading && !friendsLoaded) {
      return `<div aria-busy="true" aria-label="Loading contacts">${contactsSkeletonHTML()}</div>`;
    }
    if (friendsError && !friendsLoaded) {
      return '<div class="rf-empty">Could not load contacts. <button type="button" class="rf-link-btn" data-contacts-retry>Try again</button></div>';
    }
    if (!friends.length) return '<div class="rf-empty">No contacts yet.<br>Add friends in Ledger Chat to see them here.</div>';
    return friends.map((f) => {
      const id = f.id;
      const name = f.full_name || 'Contact';
      const online = Number(f.online) === 1;
      return `<button type="button" class="rf-contact" data-contact-id="${escapeHtml(id)}" aria-label="Message ${escapeHtml(name)}">
        <span class="rf-contact-av"><span>${avatarSVG(f.avatar, id, escapeHtml(name))}</span><i class="${online ? 'on' : ''}"></i></span>
        <span class="rf-contact-text"><strong>${escapeHtml(name)}</strong><small>${online ? 'Online' : 'Offline'}</small></span>
      </button>`;
    }).join('');
  }

  async function loadFriends(force) {
    if (friendsLoading) return;
    if (friendsLoaded && !force) return;
    if (!isShellVisible()) return;
    const myEpoch = epoch;
    const silent = friendsLoaded;
    friendsLoading = true;
    friendsError = false;
    if (tab === 'contacts' && !silent) renderPanel(false);
    try {
      const res = await apiRequest('/api/chat/friends');
      if (myEpoch !== epoch) return;
      friends = Array.isArray(res?.items) ? res.items : [];
      friendsLoaded = true;
    } catch {
      if (myEpoch !== epoch) return;
      friendsError = true;
    } finally {
      if (myEpoch === epoch) {
        friendsLoading = false;
        if (tab === 'contacts') renderPanel(!silent);
      }
    }
  }

  function openContact(rawId) {
    const pid = Number.isFinite(Number(rawId)) && String(rawId).trim() !== '' ? Number(rawId) : rawId;
    window.dispatchEvent(new CustomEvent('cl:goto', { detail: { view: 'chat', partnerId: pid } }));
  }

  // ---------------------------------------------------------------- Panel
  function panelHTML() {
    return tab === 'records' ? recordsHTML() : contactsHTML();
  }

  function renderPanel(animateIn) {
    if (!panel) return;
    panel.innerHTML = panelHTML();
    if (animateIn && !reduced()) {
      animate(panel.children, { opacity: [0, 1], y: [6, 0] }, SPRING);
    }
  }

  function placeGlider(instant) {
    const glider = $('.rf-switch-glider', railEl);
    if (!glider) return;
    const w = glider.offsetWidth;
    const x = tab === 'contacts' ? w : 0;
    animate(glider, { x }, instant || reduced() ? { duration: 0 } : SPRING);
  }

  function setTab(next) {
    if (next !== 'records' && next !== 'contacts') return;
    const changed = tab !== next;
    tab = next;
    $$('[data-rail-tab]', railEl).forEach((b) => {
      const on = b.dataset.railTab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    if (panel) panel.setAttribute('aria-labelledby', tab === 'records' ? 'rf-tab-records' : 'rf-tab-contacts');
    placeGlider(!changed);
    if (changed) {
      if (panel) panel.scrollTop = 0;
      renderPanel(true);
    }
    if (tab === 'contacts') loadFriends(false);
  }

  // ---------------------------------------------------------------- Data
  function applyData(detail) {
    salaries = Array.isArray(detail.salaries) ? detail.salaries : [];
    expenses = Array.isArray(detail.expenses) ? detail.expenses : [];
    currency = detail.currency || currentCurrency() || 'PHP';
    hasData = true;
    renderCalendar();
    renderPanel(false);
    window.dispatchEvent(new CustomEvent('rf:rail-data'));
  }

  function onDataEvent(e) {
    const d = e.detail || {};
    dataSeq += 1;
    clearTimeout(fallbackTimer);
    applyData({
      salaries: d.salaries,
      expenses: d.expenses,
      currency: d.currency || currentCurrency(),
    });
    if (friendsLoaded) loadFriends(true);
  }

  function scheduleFallbackFetch() {
    window.clearTimeout(fallbackTimer);
    if (hasData || !isShellVisible()) return;
    fallbackTimer = window.setTimeout(async () => {
      if (hasData || !isShellVisible()) return;
      const seqAtStart = dataSeq;
      const myEpoch = epoch;
      try {
        const [sal, exp] = await Promise.all([apiRequest('/api/salaries'), apiRequest('/api/expenses')]);
        if (myEpoch !== epoch) return;
        if (seqAtStart !== dataSeq && hasData) return;
        applyData({
          salaries: Array.isArray(sal?.items) ? sal.items : [],
          expenses: Array.isArray(exp?.items) ? exp.items : [],
          currency: currentCurrency(),
        });
      } catch {
        // The views load their own data; leave the rail quiet on failure.
      }
    }, 1200);
  }

  function resetRail() {
    epoch += 1;
    window.clearTimeout(fallbackTimer);
    hasData = false;
    dataSeq = 0;
    salaries = [];
    expenses = [];
    friends = [];
    friendsLoaded = false;
    friendsLoading = false;
    friendsError = false;
    today = todayStr();
    const d = new Date();
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    selectedDate = today;
    renderCalendar();
    renderPanel(false);
  }

  function onShown() {
    scheduleFallbackFetch();
    loadFriends(false);
    placeGlider(true);
    requestAnimationFrame(() => placeGlider(true));
  }

  function onHidden() {
    resetRail();
  }

  // ---------------------------------------------------------------- Hydration
  function beginHydration() {
    if (!$('.rf-rail-skel', railEl)) {
      $('.rf-rail-body', railEl)?.insertAdjacentHTML('beforebegin', skeletonHTML());
    }
    railEl.classList.add('is-hydrating');
  }

  function endHydration() {
    if (!railEl.classList.contains('is-hydrating')) return;
    const skel = $('.rf-rail-skel', railEl);
    const live = $('.rf-rail-body', railEl);
    if (!live) {
      railEl.classList.remove('is-hydrating');
      skel?.remove();
      return;
    }
    if (!skel || reduced()) {
      railEl.classList.remove('is-hydrating');
      skel?.remove();
      return;
    }
    // Lift the skeleton out of flow so it can fade over the live content.
    skel.style.position = 'absolute';
    skel.style.inset = '14px 14px 12px';
    skel.style.zIndex = '2';
    skel.style.display = 'flex';
    skel.style.pointerEvents = 'none';
    railEl.classList.remove('is-hydrating');
    placeGlider(true);
    animate(live, { opacity: [0, 1] }, { duration: 0.3, ease: 'easeOut' });
    animate(skel, { opacity: [1, 0] }, { duration: 0.22, ease: 'easeOut' }).finished
      .then(() => {
        if (!railEl.classList.contains('is-hydrating')) skel.remove();
      })
      .catch(() => { skel.remove(); });
  }

  // ---------------------------------------------------------------- Wiring
  railEl.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const navBtn = target.closest('[data-cal-nav]');
    if (navBtn) { shiftMonth(Number(navBtn.dataset.calNav)); return; }
    const dayBtn = target.closest('[data-cal-date]');
    if (dayBtn) { selectDate(dayBtn.dataset.calDate); return; }
    const tabBtn = target.closest('[data-rail-tab]');
    if (tabBtn) { setTab(tabBtn.dataset.railTab); return; }
    const contact = target.closest('[data-contact-id]');
    if (contact) { openContact(contact.dataset.contactId); return; }
    if (target.closest('[data-contacts-retry]')) { loadFriends(false); return; }
    const payBtn = target.closest('[data-pay-action]');
    if (payBtn) onPayAction(payBtn);
  });

  railEl.addEventListener('keydown', (e) => {
    const tabBtn = e.target instanceof Element ? e.target.closest('[data-rail-tab]') : null;
    if (!tabBtn) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = tabBtn.dataset.railTab === 'records' ? 'contacts' : 'records';
    setTab(next);
    $(`[data-rail-tab="${next}"]`, railEl)?.focus();
  });

  window.addEventListener('cl:data', onDataEvent);
  window.addEventListener('resize', () => placeGlider(true), { passive: true });

  const shell = $('#app-shell');
  let wasVisible = isShellVisible();
  if (shell) {
    new MutationObserver(() => {
      const visible = !shell.classList.contains('hidden');
      if (visible === wasVisible) return;
      wasVisible = visible;
      if (visible) onShown(); else onHidden();
    }).observe(shell, { attributes: true, attributeFilter: ['class'] });
  }

  // Initial paint + any data that already exists.
  renderCalendar();
  renderPanel(false);
  const existing = window.ClearLedgerApp?.getState?.();
  if (existing?.user && (existing.dashboard || existing.salaries?.length || existing.expenses?.length)) {
    applyData({
      salaries: existing.salaries || [],
      expenses: existing.expenses || [],
      currency: existing.user.currency || 'PHP',
    });
  }
  if (wasVisible) onShown();

  return {
    beginHydration,
    endHydration,
    hasData: () => hasData,
  };
}
