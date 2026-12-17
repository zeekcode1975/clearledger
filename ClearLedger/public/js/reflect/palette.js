// ============================================================================
// Reflect command palette — ⌘/Ctrl+K search, Quick Entry and navigation
//   • Full mode: Navigate (views, Profile, Settings), Quick Entry, People and
//     Records. `#quick-add-btn` opens "entry" mode (Quick Entry only).
//   • Fuzzy filter, ↑/↓/Home/End/Enter/Esc, focus restore, spring open/close.
// ============================================================================
import { animate, stagger } from 'motion';
import { apiRequest, escapeHtml, formatDate, formatMoney } from '../api.js';
import { SPRING } from './nav.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isShellVisible = () => !$('#app-shell')?.classList.contains('hidden');

const svg = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  dashboard: svg('<rect x="3.5" y="3.5" width="7" height="9" rx="1.6" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.6" /><rect x="13.5" y="12.5" width="7" height="8" rx="1.6" /><rect x="3.5" y="16.5" width="7" height="4" rx="1.6" />'),
  salary: svg('<rect x="2.5" y="6" width="19" height="12" rx="2.2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 12h.01M18 12h.01" />'),
  expenses: svg('<path d="M6 2.8L3.5 6.2V19a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V6.2L18 2.8z" /><path d="M3.5 6.2h17" /><path d="M15.5 10a3.5 3.5 0 0 1-7 0" />'),
  timer: svg('<path d="M10 2.5h4" /><path d="M12 14l3-3" /><circle cx="12" cy="14" r="7.5" />'),
  games: svg('<path d="M7 6.5h10a4 4 0 0 1 4 4l.8 5.4a2.4 2.4 0 0 1-4.2 1.5L16 15.5H8l-1.6 1.9a2.4 2.4 0 0 1-4.2-1.5L3 10.5a4 4 0 0 1 4-4z" /><path d="M8 9.5v3M6.5 11h3" />'),
  chat: svg('<path d="M4 5h16v11H9.5L4 20z" /><path d="M8 9h8M8 12h5" />'),
  profile: svg('<circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />'),
  settings: svg('<circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />'),
  plus: svg('<circle cx="12" cy="12" r="8.5" /><path d="M12 8v8M8 12h8" />'),
  receipt: svg('<path d="M6 3h12v18l-2.5-1.6L13 21l-1-1.7L11 21l-2.5-1.6L6 21z" /><path d="M9 8h6M9 12h6M9 16h4" />'),
  user: svg('<circle cx="12" cy="8" r="3.6" /><path d="M5 20a7 7 0 0 1 14 0" />'),
  search: svg('<circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />'),
};

const NAV_ITEMS = [
  { view: 'dashboard', title: 'Dashboard', meta: 'Overview', keywords: 'home overview summary kpi cash flow', icon: 'dashboard' },
  { view: 'salary', title: 'Salary & Basic Pay', meta: 'Cash Flow', keywords: 'salary payslip basic pay income payroll', icon: 'salary' },
  { view: 'expenses', title: 'Monthly Expenses', meta: 'Cash Flow', keywords: 'expenses spending bills receipts budget', icon: 'expenses' },
  { view: 'timer', title: 'Focus Timer', meta: 'Productivity', keywords: 'timer pomodoro stopwatch focus countdown', icon: 'timer' },
  { view: 'games', title: 'Games', meta: 'Arcade', keywords: 'games play arcade', icon: 'games' },
  { view: 'chat', title: 'Ledger Chat', meta: 'Messages', keywords: 'chat messages friends share ledger', icon: 'chat' },
  { view: 'profile', title: 'Profile', meta: 'Account', keywords: 'profile account avatar name email password', icon: 'profile' },
  { view: 'settings', title: 'Settings', meta: 'Preferences', keywords: 'settings preferences currency frequency savings goal backup export', icon: 'settings' },
];

const QUICK_ITEMS = [
  { kind: 'salary', title: 'Add Salary / Payslip', meta: 'Quick Entry', keywords: 'add new salary payslip income payroll record', icon: 'plus' },
  { kind: 'expense', title: 'Log Expense', meta: 'Quick Entry', keywords: 'add new log expense spend bill receipt', icon: 'receipt' },
];

// Case-insensitive subsequence match with word-boundary / streak bonuses. -1 = no match.
function fuzzyScore(token, text) {
  if (!token) return 0;
  let qi = 0;
  let score = 0;
  let streak = 0;
  let first = -1;
  for (let ti = 0; ti < text.length && qi < token.length; ti++) {
    if (text[ti] === token[qi]) {
      if (first < 0) first = ti;
      streak += 1;
      score += 1 + streak * 2;
      if (ti === 0 || /[\s·/\-_(.,]/.test(text[ti - 1])) score += 4;
      qi += 1;
    } else {
      streak = 0;
    }
  }
  if (qi < token.length) return -1;
  return score - first * 0.12 - (text.length - token.length) * 0.01;
}

function scoreItem(item, tokens) {
  if (!tokens.length) return 1;
  let total = 0;
  for (const tok of tokens) {
    const s = fuzzyScore(tok, item.hay);
    if (s < 0) return -1;
    total += s;
  }
  return total;
}

function filterGroup(items, tokens) {
  const scored = items.map((it) => ({ it, s: scoreItem(it, tokens) })).filter((x) => x.s >= 0);
  if (tokens.length) scored.sort((a, b) => b.s - a.s);
  return scored.map((x) => x.it);
}

function go(view) {
  window.dispatchEvent(new CustomEvent('cl:goto', { detail: { view } }));
}

function makeItem({ group, title, meta = '', keywords = '', icon = 'search', run }) {
  const hay = `${title} ${meta} ${keywords} ${group}`.toLowerCase();
  return { group, title, meta, icon: ICONS[icon] || ICONS.search, hay, run };
}

export function initPalette() {
  if ($('#rf-palette-root')) return;

  const root = document.createElement('div');
  root.className = 'rf-palette-root';
  root.id = 'rf-palette-root';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = `
    <div class="rf-palette-backdrop"></div>
    <div class="rf-palette" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="rf-palette-head">
        ${ICONS.search}
        <input id="rf-palette-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
          placeholder="Search views, actions, people, and records…" aria-label="Search commands" aria-controls="rf-palette-list" />
        <kbd class="rf-kbd">Esc</kbd>
      </div>
      <div class="rf-palette-list" id="rf-palette-list" role="listbox" aria-label="Results"></div>
      <div class="rf-palette-foot">
        <span><kbd class="rf-kbd">↑</kbd><kbd class="rf-kbd">↓</kbd> Navigate</span>
        <span><kbd class="rf-kbd">↵</kbd> Select</span>
        <span><kbd class="rf-kbd">Esc</kbd> Close</span>
      </div>
    </div>`;
  document.body.appendChild(root);

  const backdrop = $('.rf-palette-backdrop', root);
  const box = $('.rf-palette', root);
  const input = $('#rf-palette-input', root);
  const list = $('#rf-palette-list', root);
  const quickBtn = $('#quick-add-btn');
  const searchBtn = $('#rf-search-btn');

  let isOpen = false;
  let mode = 'full';
  let opener = null;
  let activeIndex = 0;
  let rendered = [];
  let animSeq = 0;

  let friends = [];
  let friendsLoaded = false;
  let friendsLoading = false;
  let friendsFetchedAt = 0;

  // ---------------------------------------------------------------- Data
  async function loadFriends() {
    if (friendsLoading || !isShellVisible()) return;
    friendsLoading = true;
    try {
      const res = await apiRequest('/api/chat/friends');
      friends = Array.isArray(res?.items) ? res.items : [];
      friendsLoaded = true;
      friendsFetchedAt = Date.now();
      if (isOpen) render();
    } catch {
      // People simply stay empty; other groups still work.
    } finally {
      friendsLoading = false;
    }
  }

  function peopleItems() {
    return friends.map((f) => {
      const name = f.full_name || 'Contact';
      const online = Number(f.online) === 1;
      const pid = Number.isFinite(Number(f.id)) && String(f.id).trim() !== '' ? Number(f.id) : f.id;
      return makeItem({
        group: 'People',
        title: name,
        meta: online ? 'Online' : 'Offline',
        keywords: `friend contact people message chat ${online ? 'online' : 'offline'}`,
        icon: 'user',
        run: () => window.dispatchEvent(new CustomEvent('cl:goto', { detail: { view: 'chat', partnerId: pid } })),
      });
    });
  }

  function recordItems() {
    const st = window.ClearLedgerApp?.getState?.() || {};
    const currency = st.user?.currency || 'PHP';
    const items = [];
    for (const s of Array.isArray(st.salaries) ? st.salaries : []) {
      const title = `${s.period_label || 'Payslip'}${s.employer ? ` — ${s.employer}` : ''}`;
      const date = formatDate(s.pay_date);
      items.push(makeItem({
        group: 'Records',
        title,
        meta: formatMoney(s.net_pay, currency),
        keywords: `${date} ${s.pay_frequency || ''} ${s.employer || ''} salary payslip payroll record`,
        icon: 'salary',
        run: () => go('salary'),
      }));
    }
    for (const e of Array.isArray(st.expenses) ? st.expenses : []) {
      const title = e.description || e.category || 'Expense';
      const date = formatDate(e.expense_date);
      items.push(makeItem({
        group: 'Records',
        title,
        meta: formatMoney(e.amount, currency),
        keywords: `${date} ${e.category || ''} ${e.merchant || ''} expense record`,
        icon: 'receipt',
        run: () => go('expenses'),
      }));
    }
    return items;
  }

  // ---------------------------------------------------------------- Model
  function collect() {
    const raw = input.value.trim().toLowerCase();
    const tokens = raw ? raw.split(/\s+/).filter(Boolean) : [];
    const groups = [];

    const nav = NAV_ITEMS.map((n) => makeItem({
      group: 'Navigate',
      title: n.title,
      meta: n.meta,
      keywords: n.keywords,
      icon: n.icon,
      run: () => go(n.view),
    }));
    groups.push({ name: 'Navigate', items: filterGroup(nav, tokens).slice(0, tokens.length ? 12 : nav.length) });

    const quick = QUICK_ITEMS.map((q) => makeItem({
      group: 'Quick Entry',
      title: q.title,
      meta: q.meta,
      keywords: q.keywords,
      icon: q.icon,
      run: () => window.dispatchEvent(new CustomEvent('cl:quick', { detail: { kind: q.kind } })),
    }));
    const quickFiltered = filterGroup(quick, tokens);
    if (mode === 'entry') {
      return quickFiltered.length ? [{ name: 'Quick Entry', items: quickFiltered }] : [];
    }
    groups.push({ name: 'Quick Entry', items: quickFiltered });

    const people = filterGroup(peopleItems(), tokens);
    groups.push({ name: 'People', items: people.slice(0, tokens.length ? 8 : 6) });

    const recordsAll = recordItems();
    let records = filterGroup(recordsAll, tokens);
    if (tokens.length) {
      records = records.slice(0, 14);
    } else {
      // Keep the resting list light: latest 4 payslips + latest 4 expenses.
      const sal = [];
      const exp = [];
      for (const r of records) {
        if (sal.length >= 4 && exp.length >= 4) break;
        if (r.icon === ICONS.salary) { if (sal.length < 4) sal.push(r); }
        else if (r.icon === ICONS.receipt) { if (exp.length < 4) exp.push(r); }
      }
      records = [...sal, ...exp];
    }
    groups.push({ name: 'Records', items: records });

    return groups.filter((g) => g.items.length);
  }

  // ---------------------------------------------------------------- Render
  function itemHTML(it, idx) {
    return `<button type="button" class="rf-palette-item" role="option" id="rf-pi-${idx}" data-idx="${idx}" tabindex="-1" aria-selected="false">
      ${it.icon}
      <span class="rf-pi-text">${escapeHtml(it.title)}</span>
      ${it.meta ? `<em>${escapeHtml(it.meta)}</em>` : ''}
    </button>`;
  }

  function render() {
    const groups = collect();
    rendered = [];
    let html = '';
    for (const g of groups) {
      html += `<div class="rf-palette-group" role="presentation">${escapeHtml(g.name)}</div>`;
      for (const it of g.items) {
        html += itemHTML(it, rendered.length);
        rendered.push(it);
      }
    }
    if (!rendered.length) {
      const q = input.value.trim();
      html = `<div class="rf-palette-empty">${q ? `No results for “${escapeHtml(q)}”` : 'Start typing to search views, actions, people, and records.'}</div>`;
    }
    list.innerHTML = html;
    list.scrollTop = 0;
    const els = $$('.rf-palette-item', list);
    if (els.length && !reduced()) {
      animate(els, { opacity: [0, 1], y: [4, 0] }, { ...SPRING, delay: stagger(0.03) });
    }
    activeIndex = rendered.length ? Math.max(0, Math.min(activeIndex, rendered.length - 1)) : -1;
    paintActive(false);
  }

  function paintActive(scroll) {
    const els = $$('.rf-palette-item', list);
    els.forEach((el, i) => {
      const on = i === activeIndex;
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', String(on));
    });
    if (activeIndex < 0 || !rendered.length) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    input.setAttribute('aria-activedescendant', `rf-pi-${activeIndex}`);
    if (scroll) {
      const el = els[activeIndex];
      if (el) el.scrollIntoView({ block: 'nearest' });
    }
  }

  function setActive(next, scroll = true) {
    if (!rendered.length) return;
    const n = rendered.length;
    activeIndex = ((next % n) + n) % n;
    paintActive(scroll);
  }

  // ---------------------------------------------------------------- Open / close
  function open(nextMode = 'full') {
    if (!isShellVisible()) return;
    const wantEntry = nextMode === 'entry';
    if (isOpen) {
      if (wantEntry !== (mode === 'entry')) {
        mode = wantEntry ? 'entry' : 'full';
        input.value = '';
        input.placeholder = mode === 'entry'
          ? 'Quick entry — add a salary or log an expense…'
          : 'Search views, actions, people, and records…';
        activeIndex = 0;
        render();
        input.focus();
      }
      return;
    }
    const my = ++animSeq;
    const drawer = $('#sidebar');
    const fromDrawer = Boolean(drawer?.classList.contains('open'));
    if (fromDrawer) {
      drawer.classList.remove('open');
      $('#sidebar-backdrop')?.classList.add('hidden');
    }
    opener = !fromDrawer && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    mode = wantEntry ? 'entry' : 'full';
    isOpen = true;
    activeIndex = 0;
    input.value = '';
    input.placeholder = mode === 'entry'
      ? 'Quick entry — add a salary or log an expense…'
      : 'Search views, actions, people, and records…';
    root.classList.add('is-open');
    root.removeAttribute('aria-hidden');
    quickBtn?.setAttribute('aria-expanded', 'true');
    render();
    input.focus({ preventScroll: true });

    if (reduced()) {
      backdrop.style.opacity = '1';
      box.style.opacity = '1';
    } else {
      animate(backdrop, { opacity: [0, 1] }, { duration: 0.2, ease: 'easeOut' });
      animate(box, { opacity: [0, 1], scale: [0.96, 1], y: [-6, 0] }, SPRING);
    }

    if (!friendsLoaded || Date.now() - friendsFetchedAt > 60000) loadFriends();
    if (isOpen && my !== animSeq) return;
  }

  function restoreFocus() {
    if (opener && opener.isConnected && typeof opener.focus === 'function') {
      opener.focus({ preventScroll: true });
    }
    opener = null;
  }

  function close(restore = true) {
    if (!isOpen) return;
    isOpen = false;
    const my = ++animSeq;
    quickBtn?.setAttribute('aria-expanded', 'false');
    const finish = () => {
      if (my !== animSeq) return;
      root.classList.remove('is-open');
      root.setAttribute('aria-hidden', 'true');
      backdrop.style.opacity = '';
      box.style.opacity = '';
      box.style.transform = '';
      if (restore) restoreFocus();
      else opener = null;
    };
    if (reduced()) { finish(); return; }
    Promise.all([
      animate(backdrop, { opacity: 0 }, { duration: 0.14, ease: 'easeIn' }).finished,
      animate(box, { opacity: 0, scale: 0.97, y: -4 }, { duration: 0.14, ease: 'easeIn' }).finished,
    ]).then(finish).catch(finish);
  }

  function run(item) {
    if (!item) return;
    const action = item.run;
    close(false);
    action();
  }

  // ---------------------------------------------------------------- Wiring
  input.addEventListener('input', () => {
    activeIndex = 0;
    render();
    paintActive(false);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIndex + 1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIndex - 1); return; }
    if (e.key === 'Home') { e.preventDefault(); setActive(0); return; }
    if (e.key === 'End') { e.preventDefault(); setActive(rendered.length - 1); return; }
    if (e.key === 'Enter') { e.preventDefault(); run(rendered[activeIndex]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === 'Tab') { e.preventDefault(); }
  });

  list.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('.rf-palette-item') : null;
    if (!el) return;
    run(rendered[Number(el.dataset.idx)]);
  });

  list.addEventListener('pointermove', (e) => {
    const el = e.target instanceof Element ? e.target.closest('.rf-palette-item') : null;
    if (!el) return;
    const idx = Number(el.dataset.idx);
    if (Number.isFinite(idx) && idx !== activeIndex) {
      activeIndex = idx;
      paintActive(false);
    }
  });

  root.addEventListener('mousedown', (e) => {
    // Keep focus on the search input while clicking items or empty space.
    if (e.target !== input) e.preventDefault();
  });

  root.addEventListener('click', (e) => {
    if (e.target === root || (e.target instanceof Element && e.target.closest('.rf-palette-backdrop'))) {
      close(true);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (String(e.key).toLowerCase() !== 'k') return;
    if (!isShellVisible()) return;
    e.preventDefault();
    if (isOpen) close(true);
    else open('full');
  });

  searchBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    open('full');
  });

  quickBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOpen && mode === 'entry') close(true);
    else open('entry');
  });

  // Keep the entry-mode switcher in sync if the shell is hidden (sign-out).
  const shell = $('#app-shell');
  if (shell) {
    let wasHidden = shell.classList.contains('hidden');
    new MutationObserver(() => {
      const hidden = shell.classList.contains('hidden');
      if (hidden && !wasHidden) {
        if (isOpen) close(false);
        friends = [];
        friendsLoaded = false;
        friendsFetchedAt = 0;
      }
      wasHidden = hidden;
    }).observe(shell, { attributes: true, attributeFilter: ['class'] });
  }
}
