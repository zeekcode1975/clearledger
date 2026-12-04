// ============================================================================
// ClearLedger — Universal Custom Select, Date & Month Picker Engine
// Replaces native OS <select>, <input type="date">, and <input type="month">
// with cohesive, cross-browser (Chrome/Edge/Firefox/Safari) frosted popovers.
// ============================================================================

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const CHEVRON_SVG = '<svg class="cl-picker-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>';
const CALENDAR_SVG = '<svg class="cl-picker-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
const CHECK_SVG = '<svg class="cl-opt-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
const PREV_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"/></svg>';
const NEXT_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>';

let activePortal = null;
let activeTrigger = null;
let initialized = false;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function currentMonthIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function formatDateDisplay(iso) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 'Select date';
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  if (m < 0 || m > 11 || d < 1 || d > 31) return iso;
  return `${SHORT_MONTHS[m]} ${pad2(d)}, ${y}`;
}

function formatMonthDisplay(iso) {
  const match = String(iso || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return 'Select month';
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  if (m < 0 || m > 11) return iso;
  return `${FULL_MONTHS[m]} ${y}`;
}

export function closeActivePicker() {
  if (activePortal) {
    activePortal.remove();
    activePortal = null;
  }
  if (activeTrigger) {
    activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger.classList.remove('is-open');
    activeTrigger = null;
  }
}

function positionPortal(portal, trigger, { matchWidth = false, minWidth = 220 } = {}) {
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (matchWidth) {
    portal.style.width = `${Math.max(rect.width, minWidth)}px`;
  } else {
    portal.style.minWidth = `${minWidth}px`;
  }

  portal.style.visibility = 'hidden';
  document.body.appendChild(portal);

  const pRect = portal.getBoundingClientRect();
  const spaceBelow = vh - rect.bottom - 10;
  const spaceAbove = rect.top - 10;

  let top = rect.bottom + 6;
  if (spaceBelow < pRect.height && spaceAbove > spaceBelow) {
    top = Math.max(8, rect.top - pRect.height - 6);
  } else if (top + pRect.height > vh - 8) {
    top = Math.max(8, vh - pRect.height - 8);
  }

  let left = rect.left;
  if (left + pRect.width > vw - 10) {
    left = Math.max(10, vw - pRect.width - 10);
  }
  if (left < 10) left = 10;

  portal.style.top = `${Math.round(top)}px`;
  portal.style.left = `${Math.round(left)}px`;
  portal.style.visibility = 'visible';
}

function hookValueProperty(el, proto, onSync) {
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (!desc || !desc.get || !desc.set) return;
  Object.defineProperty(el, 'value', {
    configurable: true,
    get() {
      return desc.get.call(this);
    },
    set(v) {
      desc.set.call(this, v);
      onSync();
    },
  });
}

function triggerFieldEvents(el) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// ==================== 1. CUSTOM SELECT ENHANCER ====================
function enhanceSelect(selectEl) {
  if (!selectEl || selectEl.dataset.clEnhanced === '1' || selectEl.dataset.native === 'true') return;
  selectEl.dataset.clEnhanced = '1';

  const wrap = document.createElement('div');
  wrap.className = 'cl-picker cl-select-picker';
  if (selectEl.classList.contains('select-auto')) wrap.classList.add('is-auto');

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cl-picker-btn';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');

  const labelSpan = document.createElement('span');
  labelSpan.className = 'cl-picker-label';
  btn.appendChild(labelSpan);
  btn.insertAdjacentHTML('beforeend', CHEVRON_SVG);

  selectEl.parentNode.insertBefore(wrap, selectEl);
  wrap.appendChild(selectEl);
  wrap.appendChild(btn);
  selectEl.classList.add('cl-native-hidden');
  selectEl.tabIndex = -1;
  selectEl.setAttribute('aria-hidden', 'true');

  const sync = () => {
    const opt = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
    labelSpan.textContent = opt ? opt.textContent : 'Select...';
    btn.disabled = selectEl.disabled;
  };

  sync();
  hookValueProperty(selectEl, HTMLSelectElement.prototype, sync);
  selectEl.addEventListener('change', sync);
  selectEl.form?.addEventListener('reset', () => setTimeout(sync, 0));

  // Sync if <option> children or disabled attribute change dynamically
  const mo = new MutationObserver(sync);
  mo.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });

  // Clicking the associated <label for="..."> focuses the custom trigger
  if (selectEl.id) {
    const assocLabel = document.querySelector(`label[for="${CSS.escape(selectEl.id)}"]`);
    if (assocLabel) {
      assocLabel.addEventListener('click', (e) => {
        e.preventDefault();
        if (!btn.disabled) btn.click();
      });
    }
  }

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled) return;
    const isSame = activeTrigger === btn;
    closeActivePicker();
    if (isSame) return;

    const portal = document.createElement('div');
    portal.className = 'cl-popover cl-select-popover';
    portal.setAttribute('role', 'listbox');

    const list = document.createElement('div');
    list.className = 'cl-select-list';

    Array.from(selectEl.options).forEach((opt) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `cl-select-opt ${opt.value === selectEl.value ? 'active' : ''}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', opt.value === selectEl.value ? 'true' : 'false');
      item.disabled = opt.disabled;

      const txt = document.createElement('span');
      txt.textContent = opt.textContent;
      item.appendChild(txt);
      if (opt.value === selectEl.value) {
        item.insertAdjacentHTML('beforeend', CHECK_SVG);
      }

      item.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const changed = selectEl.value !== opt.value;
        selectEl.value = opt.value;
        sync();
        closeActivePicker();
        if (changed) triggerFieldEvents(selectEl);
        btn.focus();
      });
      list.appendChild(item);
    });

    portal.appendChild(list);
    portal.addEventListener('click', (ev) => ev.stopPropagation());

    activePortal = portal;
    activeTrigger = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('is-open');
    positionPortal(portal, btn, { matchWidth: true, minWidth: 168 });

    const activeOpt = portal.querySelector('.cl-select-opt.active');
    if (activeOpt) activeOpt.scrollIntoView({ block: 'nearest' });
  });
}

// ==================== 2. CUSTOM DATE PICKER ENHANCER ====================
function enhanceDateInput(inputEl) {
  if (!inputEl || inputEl.dataset.clEnhanced === '1' || inputEl.dataset.native === 'true') return;
  inputEl.dataset.clEnhanced = '1';

  const initialVal = inputEl.value || '';
  inputEl.type = 'text';
  inputEl.value = initialVal;

  const wrap = document.createElement('div');
  wrap.className = 'cl-picker cl-date-picker';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cl-picker-btn';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');

  const labelSpan = document.createElement('span');
  labelSpan.className = 'cl-picker-label cl-picker-mono';
  btn.appendChild(labelSpan);
  btn.insertAdjacentHTML('beforeend', CALENDAR_SVG);

  inputEl.parentNode.insertBefore(wrap, inputEl);
  wrap.appendChild(inputEl);
  wrap.appendChild(btn);
  inputEl.classList.add('cl-native-hidden');
  inputEl.tabIndex = -1;
  inputEl.setAttribute('aria-hidden', 'true');

  const sync = () => {
    const val = inputEl.value;
    labelSpan.textContent = formatDateDisplay(val);
    labelSpan.classList.toggle('is-placeholder', !val);
    btn.disabled = inputEl.disabled;
  };

  sync();
  hookValueProperty(inputEl, HTMLInputElement.prototype, sync);
  inputEl.addEventListener('change', sync);
  inputEl.form?.addEventListener('reset', () => setTimeout(sync, 0));

  if (inputEl.id) {
    const assocLabel = document.querySelector(`label[for="${CSS.escape(inputEl.id)}"]`);
    if (assocLabel) {
      assocLabel.addEventListener('click', (e) => {
        e.preventDefault();
        if (!btn.disabled) btn.click();
      });
    }
  }

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled) return;
    const isSame = activeTrigger === btn;
    closeActivePicker();
    if (isSame) return;

    const portal = document.createElement('div');
    portal.className = 'cl-popover cl-cal-popover';
    portal.setAttribute('role', 'dialog');
    portal.setAttribute('aria-label', 'Choose date');
    portal.addEventListener('click', (ev) => ev.stopPropagation());

    const nowKey = todayIso();
    const parsed = String(inputEl.value || nowKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    let viewYear = parsed ? Number(parsed[1]) : new Date().getFullYear();
    let viewMonth = parsed ? Number(parsed[2]) - 1 : new Date().getMonth();
    let mode = 'days'; // 'days' | 'months'

    const renderCalendar = () => {
      if (mode === 'months') {
        const mCells = SHORT_MONTHS.map((mName, idx) => {
          const isCur = idx === viewMonth;
          return `<button type="button" class="mp-cell ${isCur ? 'active' : ''}" data-cal-pick-month="${idx}">${mName}</button>`;
        }).join('');

        portal.innerHTML = `
          <div class="mp-head">
            <button type="button" class="mp-year-btn" data-cal-year="-1" aria-label="Previous year">${PREV_SVG}</button>
            <button type="button" class="cl-cal-title-btn" data-cal-toggle-mode>${viewYear}</button>
            <button type="button" class="mp-year-btn" data-cal-year="1" aria-label="Next year">${NEXT_SVG}</button>
          </div>
          <div class="mp-grid">${mCells}</div>
        `;

        portal.querySelectorAll('[data-cal-year]').forEach((b) => {
          b.addEventListener('click', () => {
            viewYear += Number(b.dataset.calYear);
            renderCalendar();
          });
        });
        portal.querySelector('[data-cal-toggle-mode]')?.addEventListener('click', () => {
          mode = 'days';
          renderCalendar();
        });
        portal.querySelectorAll('[data-cal-pick-month]').forEach((b) => {
          b.addEventListener('click', () => {
            viewMonth = Number(b.dataset.calPickMonth);
            mode = 'days';
            renderCalendar();
          });
        });
        return;
      }

      const firstDow = new Date(viewYear, viewMonth, 1).getDay();
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
      const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
      const selectedVal = inputEl.value;

      const dayCells = [];
      for (let i = firstDow - 1; i >= 0; i--) {
        const d = prevMonthDays - i;
        const dt = new Date(viewYear, viewMonth - 1, d);
        const key = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
        dayCells.push(`<button type="button" class="cl-day is-out ${key === selectedVal ? 'active' : ''}" data-cal-day="${key}">${d}</button>`);
      }
      for (let d = 1; d <= daysInMonth; d++) {
        const key = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
        const cls = ['cl-day'];
        if (key === selectedVal) cls.push('active');
        if (key === nowKey) cls.push('is-today');
        dayCells.push(`<button type="button" class="${cls.join(' ')}" data-cal-day="${key}">${d}</button>`);
      }
      const trailing = (7 - (dayCells.length % 7)) % 7;
      for (let d = 1; d <= trailing; d++) {
        const dt = new Date(viewYear, viewMonth + 1, d);
        const key = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
        dayCells.push(`<button type="button" class="cl-day is-out ${key === selectedVal ? 'active' : ''}" data-cal-day="${key}">${d}</button>`);
      }

      portal.innerHTML = `
        <div class="mp-head">
          <button type="button" class="mp-year-btn" data-cal-nav="-1" aria-label="Previous month">${PREV_SVG}</button>
          <button type="button" class="cl-cal-title-btn" data-cal-toggle-mode title="Switch month or year">${FULL_MONTHS[viewMonth]} ${viewYear}</button>
          <button type="button" class="mp-year-btn" data-cal-nav="1" aria-label="Next month">${NEXT_SVG}</button>
        </div>
        <div class="cl-cal-dow">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="cl-cal-grid">${dayCells.join('')}</div>
        <div class="mp-footer">
          <span class="mp-legend">${formatDateDisplay(selectedVal || nowKey)}</span>
          <button type="button" class="btn-inline-nav" data-cal-today>Today</button>
        </div>
      `;

      portal.querySelectorAll('[data-cal-nav]').forEach((b) => {
        b.addEventListener('click', () => {
          const dt = new Date(viewYear, viewMonth + Number(b.dataset.calNav), 1);
          viewYear = dt.getFullYear();
          viewMonth = dt.getMonth();
          renderCalendar();
        });
      });

      portal.querySelector('[data-cal-toggle-mode]')?.addEventListener('click', () => {
        mode = 'months';
        renderCalendar();
      });

      portal.querySelectorAll('[data-cal-day]').forEach((b) => {
        b.addEventListener('click', () => {
          const val = b.dataset.calDay;
          inputEl.value = val;
          sync();
          closeActivePicker();
          triggerFieldEvents(inputEl);
          btn.focus();
        });
      });

      portal.querySelector('[data-cal-today]')?.addEventListener('click', () => {
        inputEl.value = nowKey;
        sync();
        closeActivePicker();
        triggerFieldEvents(inputEl);
        btn.focus();
      });
    };

    renderCalendar();
    activePortal = portal;
    activeTrigger = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('is-open');
    positionPortal(portal, btn, { minWidth: 274 });
  });
}

// ==================== 3. CUSTOM MONTH PICKER ENHANCER ====================
function enhanceMonthInput(inputEl) {
  if (!inputEl || inputEl.dataset.clEnhanced === '1' || inputEl.dataset.native === 'true') return;
  inputEl.dataset.clEnhanced = '1';

  const initialVal = inputEl.value || currentMonthIso();
  inputEl.type = 'text';
  inputEl.value = initialVal;

  const wrap = document.createElement('div');
  wrap.className = 'cl-picker cl-month-picker';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cl-picker-btn';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');

  const labelSpan = document.createElement('span');
  labelSpan.className = 'cl-picker-label';
  btn.appendChild(labelSpan);
  btn.insertAdjacentHTML('beforeend', CALENDAR_SVG);

  inputEl.parentNode.insertBefore(wrap, inputEl);
  wrap.appendChild(inputEl);
  wrap.appendChild(btn);
  inputEl.classList.add('cl-native-hidden');
  inputEl.tabIndex = -1;
  inputEl.setAttribute('aria-hidden', 'true');

  const sync = () => {
    const val = inputEl.value;
    labelSpan.textContent = formatMonthDisplay(val);
    labelSpan.classList.toggle('is-placeholder', !val);
    btn.disabled = inputEl.disabled;
  };

  sync();
  hookValueProperty(inputEl, HTMLInputElement.prototype, sync);
  inputEl.addEventListener('change', sync);
  inputEl.form?.addEventListener('reset', () => setTimeout(sync, 0));

  if (inputEl.id) {
    const assocLabel = document.querySelector(`label[for="${CSS.escape(inputEl.id)}"]`);
    if (assocLabel) {
      assocLabel.addEventListener('click', (e) => {
        e.preventDefault();
        if (!btn.disabled) btn.click();
      });
    }
  }

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled) return;
    const isSame = activeTrigger === btn;
    closeActivePicker();
    if (isSame) return;

    const portal = document.createElement('div');
    portal.className = 'cl-popover cl-month-popover';
    portal.setAttribute('role', 'dialog');
    portal.setAttribute('aria-label', 'Choose month');
    portal.addEventListener('click', (ev) => ev.stopPropagation());

    const nowMonth = currentMonthIso();
    let pickerYear = Number(String(inputEl.value || nowMonth).slice(0, 4)) || new Date().getFullYear();

    const renderMonths = () => {
      const selected = inputEl.value;
      const cells = SHORT_MONTHS.map((label, idx) => {
        const key = `${pickerYear}-${pad2(idx + 1)}`;
        const cls = ['mp-cell'];
        if (key === selected) cls.push('active');
        if (key === nowMonth) cls.push('is-current');
        return `<button type="button" class="${cls.join(' ')}" data-mp-pick="${key}">${label}</button>`;
      }).join('');

      portal.innerHTML = `
        <div class="mp-head">
          <button type="button" class="mp-year-btn" data-mp-yr="-1" aria-label="Previous year">${PREV_SVG}</button>
          <span class="mp-year-label">${pickerYear}</span>
          <button type="button" class="mp-year-btn" data-mp-yr="1" aria-label="Next year">${NEXT_SVG}</button>
        </div>
        <div class="mp-grid">${cells}</div>
        <div class="mp-footer">
          <span class="mp-legend">${formatMonthDisplay(selected || nowMonth)}</span>
          <button type="button" class="btn-inline-nav" data-mp-now>This Month</button>
        </div>
      `;

      portal.querySelectorAll('[data-mp-yr]').forEach((b) => {
        b.addEventListener('click', () => {
          pickerYear += Number(b.dataset.mpYr);
          renderMonths();
        });
      });
      portal.querySelectorAll('[data-mp-pick]').forEach((b) => {
        b.addEventListener('click', () => {
          inputEl.value = b.dataset.mpPick;
          sync();
          closeActivePicker();
          triggerFieldEvents(inputEl);
          btn.focus();
        });
      });
      portal.querySelector('[data-mp-now]')?.addEventListener('click', () => {
        inputEl.value = nowMonth;
        sync();
        closeActivePicker();
        triggerFieldEvents(inputEl);
        btn.focus();
      });
    };

    renderMonths();
    activePortal = portal;
    activeTrigger = btn;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('is-open');
    positionPortal(portal, btn, { minWidth: 256 });
  });
}

// ==================== 4. AUTO-SCANNER & GLOBAL LISTENERS ====================
export function enhancePickers(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('select:not([data-cl-enhanced="1"])').forEach(enhanceSelect);
  root.querySelectorAll('input[type="date"]:not([data-cl-enhanced="1"])').forEach(enhanceDateInput);
  root.querySelectorAll('input[type="month"]:not([data-cl-enhanced="1"])').forEach(enhanceMonthInput);
}

export function initCustomPickers() {
  if (initialized) return;
  initialized = true;

  enhancePickers(document.body);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches?.('select')) enhanceSelect(node);
        else if (node.matches?.('input[type="date"]')) enhanceDateInput(node);
        else if (node.matches?.('input[type="month"]')) enhanceMonthInput(node);
        if (node.querySelectorAll) enhancePickers(node);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener('click', closeActivePicker);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeActivePicker();
  });
  window.addEventListener('resize', closeActivePicker);
  window.addEventListener('scroll', (e) => {
    // Allow scrolling inside the popover list itself without closing it
    if (activePortal && e.target && activePortal.contains(e.target)) return;
    closeActivePicker();
  }, true);
}
