// ============================================================================
// ClearLedger — 10 Curated Cartoon Vector Avatars
// Crisp editorial ink outlines + muted architectural backdrops (Light & Dark safe)
// ============================================================================

const INK = '#18181b';

export const DEFAULT_AVATARS = [
  {
    id: 'mochi',
    name: 'Mochi',
    bg: '#dff3ea',
    svg: `
      <rect width="64" height="64" fill="#dff3ea"/>
      <circle cx="32" cy="58" r="20" fill="#18181b" opacity="0.08"/>
      <!-- Cat Ears -->
      <path d="M16 28 L14 12 L27 20 Z" fill="#fffaf0" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M48 28 L50 12 L37 20 Z" fill="#fffaf0" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M18 23 L17 16 L24 20 Z" fill="#f4b5b5"/>
      <path d="M46 23 L47 16 L40 20 Z" fill="#f4b5b5"/>
      <!-- Head -->
      <ellipse cx="32" cy="37" rx="20" ry="18" fill="#fffaf0" stroke="${INK}" stroke-width="2.2"/>
      <!-- Forehead stripes -->
      <path d="M29 19.5 V24 M32 19 V25 M35 19.5 V24" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
      <!-- Round Glasses -->
      <circle cx="24" cy="36" r="6" fill="#ffffff" fill-opacity="0.55" stroke="${INK}" stroke-width="2"/>
      <circle cx="40" cy="36" r="6" fill="#ffffff" fill-opacity="0.55" stroke="${INK}" stroke-width="2"/>
      <line x1="30" y1="36" x2="34" y2="36" stroke="${INK}" stroke-width="2"/>
      <!-- Eyes -->
      <circle cx="24" cy="36" r="2.1" fill="${INK}"/>
      <circle cx="40" cy="36" r="2.1" fill="${INK}"/>
      <circle cx="24.8" cy="35.2" r="0.7" fill="#ffffff"/>
      <circle cx="40.8" cy="35.2" r="0.7" fill="#ffffff"/>
      <!-- Cheeks & Mouth -->
      <ellipse cx="17.5" cy="41.5" rx="2.8" ry="1.6" fill="#f5a3a3" opacity="0.7"/>
      <ellipse cx="46.5" cy="41.5" rx="2.8" ry="1.6" fill="#f5a3a3" opacity="0.7"/>
      <polygon points="32,41.5 30,39.5 34,39.5" fill="#e58c8a"/>
      <path d="M29 43.2 Q32 46 35 43.2" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'koda',
    name: 'Koda',
    bg: '#f4ebd9',
    svg: `
      <rect width="64" height="64" fill="#f4ebd9"/>
      <!-- Neckerchief -->
      <path d="M16 54 Q32 62 48 54 L52 64 H12 Z" fill="#0f766e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Shiba Ears -->
      <path d="M16 27 L14 11 L28 19 Z" fill="#d98a4e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M48 27 L50 11 L36 19 Z" fill="#d98a4e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M18 22 L17.5 15 L24 19 Z" fill="#fdebd3"/>
      <path d="M46 22 L46.5 15 L40 19 Z" fill="#fdebd3"/>
      <!-- Head -->
      <ellipse cx="32" cy="36" rx="20" ry="18" fill="#d98a4e" stroke="${INK}" stroke-width="2.2"/>
      <!-- Cream Mask -->
      <path d="M14 40 C16 33 23 35 32 34 C41 35 48 33 50 40 C48 49 41 53 32 53 C23 53 16 49 14 40 Z" fill="#fff7eb"/>
      <!-- Eyebrows -->
      <ellipse cx="24.5" cy="29.5" rx="2.6" ry="1.4" fill="#fff7eb"/>
      <ellipse cx="39.5" cy="29.5" rx="2.6" ry="1.4" fill="#fff7eb"/>
      <!-- Eyes -->
      <circle cx="24" cy="35.5" r="2.3" fill="${INK}"/>
      <circle cx="40" cy="35.5" r="2.3" fill="${INK}"/>
      <circle cx="24.8" cy="34.7" r="0.8" fill="#ffffff"/>
      <circle cx="40.8" cy="34.7" r="0.8" fill="#ffffff"/>
      <!-- Nose & Happy Smile -->
      <ellipse cx="32" cy="40" rx="3.2" ry="2.2" fill="${INK}"/>
      <path d="M27.5 43.5 Q32 47.5 36.5 43.5" fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round"/>
      <ellipse cx="18.5" cy="41" rx="2.5" ry="1.5" fill="#f29b88" opacity="0.65"/>
      <ellipse cx="45.5" cy="41" rx="2.5" ry="1.5" fill="#f29b88" opacity="0.65"/>
    `,
  },
  {
    id: 'pebble',
    name: 'Pebble',
    bg: '#e2eef8',
    svg: `
      <rect width="64" height="64" fill="#e2eef8"/>
      <!-- Body -->
      <path d="M12 64 C12 48 16 14 32 14 C48 14 52 48 52 64 Z" fill="#273649" stroke="${INK}" stroke-width="2.2"/>
      <!-- White Face & Belly -->
      <path d="M18 64 C18 46 21 30 32 30 C43 30 46 46 46 64 Z" fill="#ffffff"/>
      <circle cx="24.5" cy="33" r="8.5" fill="#ffffff"/>
      <circle cx="39.5" cy="33" r="8.5" fill="#ffffff"/>
      <!-- Eyes -->
      <circle cx="24" cy="33.5" r="2.4" fill="${INK}"/>
      <circle cx="40" cy="33.5" r="2.4" fill="${INK}"/>
      <circle cx="24.8" cy="32.7" r="0.8" fill="#ffffff"/>
      <circle cx="40.8" cy="32.7" r="0.8" fill="#ffffff"/>
      <!-- Cheeks -->
      <ellipse cx="19" cy="38.5" rx="2.8" ry="1.6" fill="#f7a8a8" opacity="0.7"/>
      <ellipse cx="45" cy="38.5" rx="2.8" ry="1.6" fill="#f7a8a8" opacity="0.7"/>
      <!-- Beak -->
      <path d="M27.5 37 Q32 34.5 36.5 37 Q32 43.5 27.5 37 Z" fill="#f59e0b" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <!-- Scarf -->
      <path d="M16 49 Q32 54 48 49 L49 55 Q32 60 15 55 Z" fill="#c25e34" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'pip',
    name: 'Pip',
    bg: '#f8e7de',
    svg: `
      <rect width="64" height="64" fill="#f8e7de"/>
      <!-- Fox Ears -->
      <path d="M15 30 L12 10 L29 19 Z" fill="#cf5c36" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M49 30 L52 10 L35 19 Z" fill="#cf5c36" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M17 24 L15.5 14.5 L24.5 19.5 Z" fill="#fff5eb"/>
      <path d="M47 24 L48.5 14.5 L39.5 19.5 Z" fill="#fff5eb"/>
      <!-- Fox Head -->
      <path d="M12 36 C12 24 21 18 32 18 C43 18 52 24 52 36 C52 46 42 54 32 54 C22 54 12 46 12 36 Z" fill="#cf5c36" stroke="${INK}" stroke-width="2.2"/>
      <!-- White Cheeks -->
      <path d="M13 38 Q22 36 32 45 Q42 36 51 38 C50 47 41 53 32 53 C23 53 14 47 13 38 Z" fill="#fff8f1"/>
      <!-- Eyes -->
      <path d="M21 34.5 Q24 31.5 27 34.5" fill="none" stroke="${INK}" stroke-width="2.3" stroke-linecap="round"/>
      <path d="M37 34.5 Q40 31.5 43 34.5" fill="none" stroke="${INK}" stroke-width="2.3" stroke-linecap="round"/>
      <!-- Nose & Smile -->
      <ellipse cx="32" cy="43" rx="3" ry="2.2" fill="${INK}"/>
      <path d="M29 46.5 Q32 49 35 46.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
      <ellipse cx="19" cy="41.5" rx="2.5" ry="1.4" fill="#f39c88" opacity="0.6"/>
      <ellipse cx="45" cy="41.5" rx="2.5" ry="1.4" fill="#f39c88" opacity="0.6"/>
    `,
  },
  {
    id: 'boba',
    name: 'Boba',
    bg: '#f3e4e8',
    svg: `
      <rect width="64" height="64" fill="#f3e4e8"/>
      <!-- Round Panda Ears -->
      <circle cx="17" cy="21" r="7.5" fill="#9c422c" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="47" cy="21" r="7.5" fill="#9c422c" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="17" cy="21" r="3.6" fill="#fff3e6"/>
      <circle cx="47" cy="21" r="3.6" fill="#fff3e6"/>
      <!-- Head -->
      <ellipse cx="32" cy="37" rx="20.5" ry="17.5" fill="#b45333" stroke="${INK}" stroke-width="2.2"/>
      <!-- Cream Cheek Patches -->
      <ellipse cx="20" cy="42" rx="7.5" ry="5.5" fill="#fff5eb"/>
      <ellipse cx="44" cy="42" rx="7.5" ry="5.5" fill="#fff5eb"/>
      <ellipse cx="32" cy="44" rx="7" ry="6" fill="#fff5eb"/>
      <!-- Eyebrows -->
      <ellipse cx="24" cy="29.5" rx="3" ry="1.6" fill="#fff5eb"/>
      <ellipse cx="40" cy="29.5" rx="3" ry="1.6" fill="#fff5eb"/>
      <!-- Eyes -->
      <circle cx="24" cy="36" r="2.3" fill="${INK}"/>
      <circle cx="40" cy="36" r="2.3" fill="${INK}"/>
      <circle cx="24.8" cy="35.2" r="0.8" fill="#ffffff"/>
      <circle cx="40.8" cy="35.2" r="0.8" fill="#ffffff"/>
      <!-- Nose & Mouth -->
      <ellipse cx="32" cy="41" rx="3" ry="2" fill="${INK}"/>
      <path d="M29 44.5 Q32 47 35 44.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'nori',
    name: 'Nori',
    bg: '#e9efe4',
    svg: `
      <rect width="64" height="64" fill="#e9efe4"/>
      <!-- Owl Body -->
      <path d="M13 64 C13 44 15 16 32 16 C49 16 51 44 51 64 Z" fill="#6b5b4e" stroke="${INK}" stroke-width="2.2"/>
      <!-- Ear Tufts -->
      <path d="M17 22 L13 12 L24 17 Z" fill="#6b5b4e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M47 22 L51 12 L40 17 Z" fill="#6b5b4e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Belly -->
      <ellipse cx="32" cy="54" rx="13" ry="11" fill="#e7dfd5"/>
      <path d="M25 51 Q27.5 53 30 51 M34 51 Q36.5 53 39 51 M29.5 56 Q32 58 34.5 56" fill="none" stroke="#9e8f80" stroke-width="1.6" stroke-linecap="round"/>
      <!-- Facial Discs -->
      <circle cx="24" cy="34" r="8.5" fill="#f7f3ed" stroke="${INK}" stroke-width="2"/>
      <circle cx="40" cy="34" r="8.5" fill="#f7f3ed" stroke="${INK}" stroke-width="2"/>
      <!-- Eyes -->
      <circle cx="24" cy="34" r="3" fill="${INK}"/>
      <circle cx="40" cy="34" r="3" fill="${INK}"/>
      <circle cx="25" cy="33" r="1" fill="#ffffff"/>
      <circle cx="41" cy="33" r="1" fill="#ffffff"/>
      <!-- Beak -->
      <polygon points="32,43 28.5,37.5 35.5,37.5" fill="#d97706" stroke="${INK}" stroke-width="1.9" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'taro',
    name: 'Taro',
    bg: '#e4e8f7',
    svg: `
      <rect width="64" height="64" fill="#e4e8f7"/>
      <!-- Bear Ears -->
      <circle cx="17" cy="24" r="6.5" fill="#8b6248" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="47" cy="24" r="6.5" fill="#8b6248" stroke="${INK}" stroke-width="2.2"/>
      <!-- Head -->
      <ellipse cx="32" cy="39" rx="19.5" ry="17" fill="#8b6248" stroke="${INK}" stroke-width="2.2"/>
      <!-- Ribbed Beanie -->
      <path d="M14 29 C15 16 23 11 32 11 C41 11 49 16 50 29 Z" fill="#2563eb" stroke="${INK}" stroke-width="2.2"/>
      <rect x="12.5" y="25" width="39" height="7" rx="3.5" fill="#1d4ed8" stroke="${INK}" stroke-width="2.2"/>
      <line x1="22" y1="26" x2="22" y2="31" stroke="#93c5fd" stroke-width="1.4" opacity="0.6"/>
      <line x1="32" y1="26" x2="32" y2="31" stroke="#93c5fd" stroke-width="1.4" opacity="0.6"/>
      <line x1="42" y1="26" x2="42" y2="31" stroke="#93c5fd" stroke-width="1.4" opacity="0.6"/>
      <!-- Snout -->
      <ellipse cx="32" cy="44.5" rx="8.5" ry="6.5" fill="#f3dec8"/>
      <!-- Eyes -->
      <circle cx="24" cy="39" r="2.2" fill="${INK}"/>
      <circle cx="40" cy="39" r="2.2" fill="${INK}"/>
      <circle cx="24.7" cy="38.2" r="0.7" fill="#ffffff"/>
      <circle cx="40.7" cy="38.2" r="0.7" fill="#ffffff"/>
      <!-- Nose & Smile -->
      <ellipse cx="32" cy="42.5" rx="3.1" ry="2.1" fill="${INK}"/>
      <path d="M29 46 Q32 48.5 35 46" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'milo',
    name: 'Milo',
    bg: '#e2f1ec',
    svg: `
      <rect width="64" height="64" fill="#e2f1ec"/>
      <!-- Hoodie -->
      <path d="M13 64 C14 53 21 49 32 49 C43 49 50 53 51 64 Z" fill="#27272a" stroke="${INK}" stroke-width="2.2"/>
      <!-- Headphone Band -->
      <path d="M14 35 C14 17 22 12 32 12 C42 12 50 17 50 35" fill="none" stroke="#059669" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M14 35 C14 17 22 12 32 12 C42 12 50 17 50 35" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>
      <!-- Face -->
      <circle cx="32" cy="35" r="15.5" fill="#f7d7be" stroke="${INK}" stroke-width="2.2"/>
      <!-- Hair -->
      <path d="M16.5 32 C17 20 24 16 33 16 C42 16 47.5 22 47.5 31 C43 26 37 25 31 27 C26 24 20 27 16.5 32 Z" fill="#27272a" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <!-- Ear Cups -->
      <rect x="11" y="30" width="6.5" height="12" rx="3.2" fill="#059669" stroke="${INK}" stroke-width="2"/>
      <rect x="46.5" y="30" width="6.5" height="12" rx="3.2" fill="#059669" stroke="${INK}" stroke-width="2"/>
      <!-- Eyes & Grin -->
      <circle cx="26.5" cy="35.5" r="2" fill="${INK}"/>
      <circle cx="37.5" cy="35.5" r="2" fill="${INK}"/>
      <path d="M27.5 41.5 Q32 45 36.5 41.5" fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round"/>
      <ellipse cx="22.5" cy="39.5" rx="2.2" ry="1.2" fill="#ee9b8c" opacity="0.6"/>
      <ellipse cx="41.5" cy="39.5" rx="2.2" ry="1.2" fill="#ee9b8c" opacity="0.6"/>
    `,
  },
  {
    id: 'sora',
    name: 'Sora',
    bg: '#f6e8e2',
    svg: `
      <rect width="64" height="64" fill="#f6e8e2"/>
      <!-- Sweater -->
      <path d="M14 64 C15 53 22 49 32 49 C42 49 49 53 50 64 Z" fill="#9d435b" stroke="${INK}" stroke-width="2.2"/>
      <!-- Hair Back -->
      <path d="M15 35 C15 21 22 17 32 17 C42 17 49 21 49 35 L48 48 C43 50 21 50 16 48 Z" fill="#2b211f" stroke="${INK}" stroke-width="2.2"/>
      <!-- Face -->
      <circle cx="32" cy="36" r="14.5" fill="#fae0c8" stroke="${INK}" stroke-width="2.2"/>
      <!-- Bangs -->
      <path d="M18 31 C20 22 26 20 32 21 C38 20 44 22 46 31 C41 27 36 27 32 29 C28 27 23 27 18 31 Z" fill="#2b211f"/>
      <!-- Beret -->
      <path d="M15 24 C16 14 27 10 41 13 C48 15 51 19 47 24 C39 22 23 22 15 24 Z" fill="#c25e34" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M32 11 L34 8" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
      <!-- Glasses -->
      <rect x="21" y="33" width="9" height="6.5" rx="2.5" fill="#ffffff" fill-opacity="0.45" stroke="${INK}" stroke-width="1.8"/>
      <rect x="34" y="33" width="9" height="6.5" rx="2.5" fill="#ffffff" fill-opacity="0.45" stroke="${INK}" stroke-width="1.8"/>
      <line x1="30" y1="36" x2="34" y2="36" stroke="${INK}" stroke-width="1.8"/>
      <!-- Eyes & Smile -->
      <circle cx="25.5" cy="36.2" r="1.7" fill="${INK}"/>
      <circle cx="38.5" cy="36.2" r="1.7" fill="${INK}"/>
      <path d="M28.5 42.5 Q32 45.2 35.5 42.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'zuri',
    name: 'Zuri',
    bg: '#dfe6f3',
    svg: `
      <rect width="64" height="64" fill="#dfe6f3"/>
      <!-- Spacesuit Shoulders -->
      <path d="M12 64 C13 52 20 48 32 48 C44 48 51 52 52 64 Z" fill="#f8fafc" stroke="${INK}" stroke-width="2.2"/>
      <rect x="25" y="54" width="14" height="6" rx="2" fill="#e2e8f0" stroke="${INK}" stroke-width="1.6"/>
      <circle cx="29" cy="57" r="1.3" fill="#059669"/>
      <circle cx="35" cy="57" r="1.3" fill="#f59e0b"/>
      <!-- Antenna -->
      <line x1="32" y1="13" x2="32" y2="7" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="32" cy="6.5" r="2.8" fill="#059669" stroke="${INK}" stroke-width="1.8"/>
      <!-- Helmet -->
      <circle cx="32" cy="33" r="19" fill="#ffffff" stroke="${INK}" stroke-width="2.2"/>
      <!-- Dark Visor -->
      <rect x="17.5" y="22.5" width="29" height="19.5" rx="9.5" fill="#1e293b" stroke="${INK}" stroke-width="2"/>
      <!-- Visor Gloss -->
      <path d="M22 27.5 Q26 25 31 26" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" opacity="0.65"/>
      <!-- Happy LED Eyes -->
      <path d="M23.5 33 Q26 30 28.5 33" fill="none" stroke="#34d399" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M35.5 33 Q38 30 40.5 33" fill="none" stroke="#34d399" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M29.5 36.8 Q32 38.8 34.5 36.8" fill="none" stroke="#34d399" stroke-width="1.9" stroke-linecap="round"/>
    `,
  },
];

export function resolveAvatar(avatarId, fallbackSeed = 0) {
  const found = DEFAULT_AVATARS.find((a) => a.id === avatarId);
  if (found) return found;
  const idx = Math.abs(Number(fallbackSeed) || 0) % DEFAULT_AVATARS.length;
  return DEFAULT_AVATARS[idx];
}

export function avatarSVG(avatarId, fallbackSeed = 0, label = '') {
  const av = resolveAvatar(avatarId, fallbackSeed);
  const aria = label ? `aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="avatar-svg" viewBox="0 0 64 64" ${aria}>${av.svg}</svg>`;
}

export function pickOtherRandomAvatar(currentId) {
  const pool = DEFAULT_AVATARS.filter((a) => a.id !== currentId);
  return pool[Math.floor(Math.random() * pool.length)].id;
}
