import { todayStr, formatDate, escapeHtml } from '../api.js';
import { FILE_MAX } from './data.js';

// ----------------------------------------------------------------------------
// 2. SMALL HELPERS
// ----------------------------------------------------------------------------
export const toDate = (iso) => {
  const s = String(iso ?? '').trim();
  const hasZone = /T.*([zZ]|[+-]\d{2}(:?\d{2})?)$/.test(s);
  return new Date(hasZone ? s : `${s.replace(' ', 'T')}Z`);
};
export const clock = (iso) => toDate(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const localDay = (iso) => todayStr(toDate(iso));

export function fullTimestamp(iso) {
  const d = toDate(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function parseJson(text) {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

export function niceSize(bytes) {
  return bytes >= 1048576
    ? `${(bytes / 1048576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function dayLabel(day) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayStr()) return 'Today';
  if (day === todayStr(yesterday)) return 'Yesterday';
  return formatDate(day);
}

export function listTime(iso) {
  const day = localDay(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayStr()) return clock(iso);
  if (day === todayStr(yesterday)) return 'Yesterday';
  return toDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode image.')); };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// Automatically compresses oversized JPEG/PNG/WebP photos client-side to fit <= 1 MB
export async function compressImageIfNeeded(file, mimeType) {
  if (file.size <= FILE_MAX || mimeType === 'image/gif') {
    return { file, mimeType, compressed: false };
  }
  const img = await loadImageFromFile(file);
  const targetMime = mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const maxDims = [1920, 1440, 1080, 800];
  const qualities = [0.84, 0.72, 0.6, 0.48];

  for (const maxDim of maxDims) {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualities) {
      const blob = await canvasToBlob(canvas, targetMime, q);
      if (blob && blob.size <= FILE_MAX) {
        const ext = targetMime === 'image/webp' ? 'webp' : 'jpg';
        const baseName = file.name.replace(/\.[^.]+$/, '');
        return {
          file: new File([blob], `${baseName}.${ext}`, { type: targetMime }),
          mimeType: targetMime,
          compressed: true,
        };
      }
    }
  }
  throw new Error('That image is still over 1 MB after compression. Try a smaller photo.');
}

// Safely linkifies http(s):// URLs inside plain text (escapes everything first)
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
export function linkifyText(raw) {
  const text = String(raw ?? '');
  let out = '';
  let last = 0;
  URL_RE.lastIndex = 0;
  let match;
  while ((match = URL_RE.exec(text)) !== null) {
    out += escapeHtml(text.slice(last, match.index));
    let url = match[0];
    let trailing = '';
    while (/[.,!?;:)\]]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    const safeHref = escapeHtml(url);
    out += `<a class="msg-link" href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeHref}</a>${escapeHtml(trailing)}`;
    last = match.index + match[0].length;
  }
  out += escapeHtml(text.slice(last));
  return out;
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

