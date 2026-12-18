// ----------------------------------------------------------------------------
// 3. ICONS
// ----------------------------------------------------------------------------
const ICON_PATHS = {
  back: '<path d="M15 5l-7 7 7 7" />',
  search: '<circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />',
  smile: '<circle cx="12" cy="12" r="9" /><path d="M8.5 14.2c.9 1.1 2 1.6 3.5 1.6s2.6-.5 3.5-1.6" /><path d="M9 9.5h.01M15 9.5h.01" />',
  clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.6-8.6a3.3 3.3 0 014.7 4.7l-8.6 8.6a1.7 1.7 0 01-2.4-2.4l7.9-7.9" />',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" />',
  wallet: '<path d="M4 7h14a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2z" /><path d="M4 7l11-3v3" /><path d="M16 14h.01" />',
  file: '<path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" />',
  send: '<path d="M21 3L10 14" /><path d="M21 3l-7 18-4-8-8-4z" />',
  reply: '<path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 016 6v2" />',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />',
  edit: '<path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />',
  check: '<polyline points="20 6 9 17 4 12" />',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />',
  close: '<path d="M6 6l12 12M18 6L6 18" />',
  more: '<circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" />',
  down: '<path d="M6 9l6 6 6-6" />',
  up: '<path d="M18 15l-6-6-6 6" />',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />',
  zoom: '<circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M11 8v6M8 11h6" />',
  retry: '<polyline points="23 4 23 10 17 10" /><path d="M20.5 15a9 9 0 11-2.1-9.36L23 10" />',
};

export function icon(name) {
  return `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

