// ----------------------------------------------------------------------------
// 6. IN-MEMORY SESSION CACHE (never paints unverified sessionStorage lists)
// ----------------------------------------------------------------------------
const remembered = new Map();
export const KEEP_CONVERSATIONS = 20;

const hintKey = (userId) => `cl_chat_has_${userId}`;
export function readHint(userId) {
  try { return JSON.parse(localStorage.getItem(hintKey(userId))) || {}; } catch { return {}; }
}
export function saveHint(userId, part) {
  try { localStorage.setItem(hintKey(userId), JSON.stringify({ ...readHint(userId), ...part })); } catch { /* blocked */ }
}

const partnerKey = (userId) => `cl_chat_partner_${userId}`;
function readLastPartners(userId) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(partnerKey(userId)));
    return saved && typeof saved === 'object' ? saved : {};
  } catch { return {}; }
}
export function saveLastPartners(userId, map) {
  try { sessionStorage.setItem(partnerKey(userId), JSON.stringify(map)); } catch { /* blocked */ }
}

export function memoryFor(userId) {
  if (!remembered.has(userId)) {
    remembered.set(userId, {
      threads: [],
      friends: [],
      incoming: [],
      outgoing: [],
      loaded: false,
      threadsLoaded: false,
      conversations: new Map(),
      lastPartner: readLastPartners(userId),
    });
  }
  return remembered.get(userId);
}

