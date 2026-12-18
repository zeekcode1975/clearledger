// ----------------------------------------------------------------------------
// 1. SETTINGS & DATA
// ----------------------------------------------------------------------------
export const CHAT_VERSION = 'Chat version 9';
export const POLL_MS = 4000;
export const FILE_MAX = 1000000;
export const MAX_MESSAGE_CHARS = 1000;
export const GROUP_GAP_MS = 5 * 60 * 1000;
const QUICK_REACTIONS_KEY = 'cl_chat_quick_reactions_v1';
export const DEFAULT_REACTIONS = ['👍', '❤️', '😂', '😮', '😢'];

export function readQuickReactions() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUICK_REACTIONS_KEY) || 'null');
    if (Array.isArray(saved) && saved.length === 5 && saved.every((x) => typeof x === 'string' && x.trim())) {
      return saved;
    }
  } catch { /* storage blocked */ }
  return DEFAULT_REACTIONS.slice();
}

export function saveQuickReactions(list) {
  try {
    localStorage.setItem(QUICK_REACTIONS_KEY, JSON.stringify(list.slice(0, 5)));
  } catch { /* storage blocked */ }
}

export const FILE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// Emoji catalog & popover are provided by ./emoji-picker.js

