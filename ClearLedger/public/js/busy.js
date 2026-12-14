// ============================================================================
// ClearLedger — Button busy state
// One shared way to show "this is working" on any button: a small spinner plus
// a short label, the button locked to its current width so nothing jumps.
// ============================================================================

export function setBusy(btn, text = '') {
  if (!btn || btn.dataset.clBusy === '1') return () => {};
  const originalHTML = btn.innerHTML;
  const originalMinWidth = btn.style.minWidth;
  const originalDisabled = btn.disabled;
  const width = btn.getBoundingClientRect().width;

  btn.dataset.clBusy = '1';
  if (width) btn.style.minWidth = `${Math.ceil(width)}px`;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');

  const spin = document.createElement('span');
  spin.className = 'cl-btn-spin';
  spin.setAttribute('aria-hidden', 'true');
  btn.replaceChildren(spin);
  if (text) {
    const label = document.createElement('span');
    label.textContent = text;
    btn.appendChild(label);
  }

  return () => {
    if (btn.dataset.clBusy !== '1') return;
    delete btn.dataset.clBusy;
    btn.removeAttribute('aria-busy');
    btn.style.minWidth = originalMinWidth;
    btn.innerHTML = originalHTML;
    btn.disabled = originalDisabled;
  };
}

export async function withBusy(btn, text, task) {
  if (!btn) return task();
  if (btn.disabled) return undefined;
  const restore = setBusy(btn, text);
  try {
    return await task();
  } finally {
    restore();
  }
}
