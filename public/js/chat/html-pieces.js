import { escapeHtml } from '../api.js';
import { avatarSVG } from '../avatars.js';
import { niceSize } from './helpers.js';
import { icon } from './icons.js';

// ----------------------------------------------------------------------------
// 4. HTML PIECES
// ----------------------------------------------------------------------------
export function avatarHTML(person) {
  const online = Number(person.online) === 1;
  return `<span class="chat-avatar-wrap">
    <span class="chat-avatar">${avatarSVG(person.avatar, person.id, person.full_name)}</span>
    <span class="chat-presence ${online ? 'online' : 'offline'}" title="${online ? 'Online' : 'Offline'}"></span>
  </span>`;
}

export function recordCardHTML(record) {
  if (!record) return '';
  if (record.kind === 'gif' && record.url) {
    const safeUrl = escapeHtml(record.url);
    const safePreview = escapeHtml(record.preview || record.url);
    const title = escapeHtml(record.title || 'GIF');
    return `<div class="chat-gif-wrap">
      <a class="chat-img-link" href="${safeUrl}" target="_blank" rel="noopener">
        <img class="chat-img" src="${safePreview}" alt="${title}" loading="lazy" onerror="this.style.display='none'; this.parentElement.innerHTML='<div class=\'chat-media-fallback\'>GIF unavailable</div>';" />
      </a>
      <span class="chat-gif-badge">GIF</span>
    </div>`;
  }
  const isSalary = record.kind === 'salary';
  return `<div class="chat-record ${isSalary ? 'salary' : 'expense'}">
    <span class="chat-record-icon">${icon(isSalary ? 'wallet' : 'receipt')}</span>
    <span class="chat-record-text">
      <strong>${escapeHtml(record.title)}</strong>
      <small>${isSalary ? 'Payslip' : 'Expense'} · ${escapeHtml(record.date)}</small>
    </span>
    <span class="chat-record-amount">${escapeHtml(record.amount)}</span>
  </div>`;
}

export function fileInnerHTML(file, hint) {
  const ext = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
  const thumb = file.previewUrl
    ? `<img class="chat-pending-thumb" src="${escapeHtml(file.previewUrl)}" alt="${escapeHtml(file.name)}" />`
    : `<span class="chat-file-icon">${escapeHtml(ext)}</span>`;
  return `${thumb}
    <span class="chat-file-text"><strong>${escapeHtml(file.name)}</strong><small>${niceSize(file.size)}${hint ? ` · ${hint}` : ''}</small></span>`;
}

export function fileHTML(file) {
  if (!file) return '';
  const url = escapeHtml(file.url);
  if (file.type && file.type.startsWith('image/')) {
    const editable = file.type !== 'image/svg+xml';
    const editBtn = editable
      ? `<button type="button" class="chat-img-edit" data-edit-image title="Edit image" aria-label="Edit image">${icon('edit')}</button>`
      : '';
    return `<span class="chat-img-wrap"><a class="chat-img-link" href="${url}" target="_blank" rel="noopener"><img class="chat-img" src="${url}" alt="${escapeHtml(file.name)}" loading="lazy" onerror="this.closest('.chat-img-wrap')?.querySelector('[data-edit-image]')?.remove(); this.style.display='none'; this.parentElement.innerHTML='<div class=\\'chat-media-fallback\\'>Image unavailable</div>';" /></a>${editBtn}</span>`;
  }
  return `<a class="chat-file" href="${url}" target="_blank" rel="noopener" download="${escapeHtml(file.name)}">${fileInnerHTML(file, 'Download')}</a>`;
}

export function emptyHTML(title, hint) {
  return `<div class="chat-empty"><strong>${escapeHtml(title)}</strong>${hint ? `<p>${escapeHtml(hint)}</p>` : ''}</div>`;
}

export function errorCardHTML(title, detail, actionAttr) {
  return `<div class="chat-error" role="alert">
    <strong>${escapeHtml(title)}</strong>
    <p>${escapeHtml(detail || 'Check your connection and try again.')}</p>
    <button type="button" class="chat-pill accept" ${actionAttr}>${icon('retry')}<span>Try again</span></button>
  </div>`;
}

export function threadsSkeletonHTML(count = 5) {
  return `<div class="chat-skel-list" aria-busy="true" aria-label="Loading conversations">
    ${Array.from({ length: count }, (_, i) => `
      <div class="chat-skel-row">
        <span class="chat-skel chat-skel-avatar"></span>
        <span class="chat-skel-lines">
          <span class="chat-skel chat-skel-line" style="width:${62 + (i % 3) * 10}%"></span>
          <span class="chat-skel chat-skel-line short" style="width:${42 + (i % 2) * 24}%"></span>
        </span>
      </div>`).join('')}
  </div>`;
}

export function messagesSkeletonHTML() {
  const shapes = [
    { side: 'theirs', w: '56%' },
    { side: 'theirs', w: '38%' },
    { side: 'mine', w: '48%' },
    { side: 'theirs', w: '64%' },
    { side: 'mine', w: '34%' },
  ];
  return `<div class="chat-skel-log" aria-busy="true" aria-label="Loading messages">
    ${shapes.map((s) => `<div class="chat-skel-msg ${s.side}"><span class="chat-skel chat-skel-bubble" style="width:${s.w}"></span></div>`).join('')}
  </div>`;
}

