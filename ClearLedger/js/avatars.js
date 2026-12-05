// ============================================================================
// ClearLedger — 10 Collectible Cartoon PFP Avatars
// Clean PFP bust-portrait style: bold ink outlines, 2-tone cel shading,
// crisp accessories (shades, hats, hoodies, visors) & color-block backdrops.
// ============================================================================

const INK = '#141418';

export const DEFAULT_AVATARS = [
  {
    id: 'mochi',
    name: 'Kong',
    bg: '#d7efe4',
    svg: `
      <rect width="64" height="64" fill="#d7efe4"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.28"/>
      <!-- Streetwear Bomber Jacket -->
      <path d="M10 64 C11 52 19 48 32 48 C45 48 53 52 54 64 Z" fill="#059669" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M25 49 L32 58 L39 49" fill="#18181b" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <line x1="32" y1="58" x2="32" y2="64" stroke="${INK}" stroke-width="2"/>
      <!-- Neck -->
      <rect x="26" y="43" width="12" height="9" rx="4" fill="#6b442a" stroke="${INK}" stroke-width="2.2"/>
      <!-- Ape Ears -->
      <circle cx="14" cy="34" r="6" fill="#7c4f31" stroke="${INK}" stroke-width="2.4"/>
      <circle cx="50" cy="34" r="6" fill="#7c4f31" stroke="${INK}" stroke-width="2.4"/>
      <circle cx="14.5" cy="34" r="2.8" fill="#dfb38c"/>
      <circle cx="49.5" cy="34" r="2.8" fill="#dfb38c"/>
      <!-- Ape Head -->
      <ellipse cx="32" cy="33" rx="17" ry="16" fill="#7c4f31" stroke="${INK}" stroke-width="2.4"/>
      <!-- Face Mask & Muzzle -->
      <path d="M19 31 C19 25 25 23 32 25 C39 23 45 25 45 31 C45 35 43 37 42 38 C44 42 40 48 32 48 C24 48 20 42 22 38 C21 37 19 35 19 31 Z" fill="#e6be9a" stroke="${INK}" stroke-width="2"/>
      <!-- Chill Half-Lidded Eyes -->
      <ellipse cx="25.5" cy="31.5" rx="3.4" ry="3.2" fill="#ffffff" stroke="${INK}" stroke-width="1.8"/>
      <ellipse cx="38.5" cy="31.5" rx="3.4" ry="3.2" fill="#ffffff" stroke="${INK}" stroke-width="1.8"/>
      <circle cx="26" cy="32.2" r="1.6" fill="${INK}"/>
      <circle cx="39" cy="32.2" r="1.6" fill="${INK}"/>
      <path d="M21.5 29.8 H29.5 M34.5 29.8 H42.5" stroke="#7c4f31" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M21.8 30.8 H29.2 M34.8 30.8 H42.2" stroke="${INK}" stroke-width="1.9" stroke-linecap="round"/>
      <!-- Nostrils & Cool Smirk -->
      <circle cx="30" cy="37.5" r="1.1" fill="${INK}"/>
      <circle cx="34" cy="37.5" r="1.1" fill="${INK}"/>
      <path d="M26.5 42.5 Q32 44.5 38 41.2" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round"/>
      <!-- Bucket Hat -->
      <path d="M16 23 C17 13 23 9 32 9 C41 9 47 13 48 23 Z" fill="#18181b" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M10 24.5 Q32 20 54 24.5 Q52 27.5 32 25.5 Q12 27.5 10 24.5 Z" fill="#27272a" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <rect x="17" y="19" width="30" height="3.2" fill="#10b981"/>
    `,
  },
  {
    id: 'koda',
    name: 'Shiba',
    bg: '#f5e7cf',
    svg: `
      <rect width="64" height="64" fill="#f5e7cf"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.3"/>
      <!-- Cobalt Hoodie -->
      <path d="M10 64 C11 52 19 48 32 48 C45 48 53 52 54 64 Z" fill="#2563eb" stroke="${INK}" stroke-width="2.4"/>
      <path d="M24 50 Q32 56 40 50" fill="none" stroke="${INK}" stroke-width="2"/>
      <line x1="27" y1="53" x2="27" y2="62" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
      <line x1="37" y1="53" x2="37" y2="62" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>
      <!-- Ears -->
      <path d="M16 28 L13 10 L29 19 Z" fill="#d9823b" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M48 28 L51 10 L35 19 Z" fill="#d9823b" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M18 23 L16.8 14.5 L24.5 19 Z" fill="#fef3e2"/>
      <path d="M46 23 L47.2 14.5 L39.5 19 Z" fill="#fef3e2"/>
      <!-- Head -->
      <ellipse cx="32" cy="35" rx="18.5" ry="16.5" fill="#d9823b" stroke="${INK}" stroke-width="2.4"/>
      <!-- Cream Cheeks & Chin -->
      <path d="M14.5 38 C17 32 24 34 32 33 C40 34 47 32 49.5 38 C47.5 47 41 51 32 51 C23 51 16.5 47 14.5 38 Z" fill="#fff7eb"/>
      <!-- Cool Street Shades -->
      <rect x="16.5" y="27.5" width="13.5" height="8.5" rx="3" fill="#18181b" stroke="${INK}" stroke-width="2"/>
      <rect x="34" y="27.5" width="13.5" height="8.5" rx="3" fill="#18181b" stroke="${INK}" stroke-width="2"/>
      <line x1="30" y1="30.5" x2="34" y2="30.5" stroke="${INK}" stroke-width="2.2"/>
      <line x1="19.5" y1="30" x2="23.5" y2="33.5" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.6"/>
      <line x1="37" y1="30" x2="41" y2="33.5" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.6"/>
      <!-- Nose & Confident Smirk -->
      <ellipse cx="32" cy="39.5" rx="3.2" ry="2.2" fill="${INK}"/>
      <path d="M27.5 44 Q32.5 46.8 37.5 43.2" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round"/>
    `,
  },
  {
    id: 'pebble',
    name: 'Pudgy',
    bg: '#dceaf7',
    svg: `
      <rect width="64" height="64" fill="#dceaf7"/>
      <circle cx="32" cy="35" r="25" fill="#ffffff" opacity="0.32"/>
      <!-- Penguin Body -->
      <path d="M12 64 C12 45 16 17 32 17 C48 17 52 45 52 64 Z" fill="#1e293b" stroke="${INK}" stroke-width="2.4"/>
      <path d="M18 64 C18 47 21 31 32 31 C43 31 46 47 46 64 Z" fill="#ffffff"/>
      <circle cx="25" cy="34" r="7.5" fill="#ffffff"/>
      <circle cx="39" cy="34" r="7.5" fill="#ffffff"/>
      <!-- Knit Beanie -->
      <path d="M16 25 C17 13 23 9 32 9 C41 9 47 13 48 25 Z" fill="#c25e34" stroke="${INK}" stroke-width="2.4"/>
      <circle cx="32" cy="8.5" r="3.5" fill="#e68a5c" stroke="${INK}" stroke-width="2"/>
      <rect x="14.5" y="21.5" width="35" height="6.5" rx="3.2" fill="#a64d27" stroke="${INK}" stroke-width="2.2"/>
      <!-- Chill Eyes -->
      <circle cx="24.5" cy="34.5" r="2.4" fill="${INK}"/>
      <circle cx="39.5" cy="34.5" r="2.4" fill="${INK}"/>
      <circle cx="25.3" cy="33.7" r="0.8" fill="#ffffff"/>
      <circle cx="40.3" cy="33.7" r="0.8" fill="#ffffff"/>
      <!-- Beak -->
      <path d="M27.5 38 Q32 35.5 36.5 38 Q32 44 27.5 38 Z" fill="#f59e0b" stroke="${INK}" stroke-width="2.1" stroke-linejoin="round"/>
      <!-- Cozy Puffer Scarf -->
      <path d="M15 49 Q32 54.5 49 49 L50 56 Q32 61.5 14 56 Z" fill="#0f766e" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <rect x="37" y="53" width="7" height="11" rx="2" fill="#14b8a6" stroke="${INK}" stroke-width="2"/>
    `,
  },
  {
    id: 'pip',
    name: 'Kitsune',
    bg: '#f7e4da',
    svg: `
      <rect width="64" height="64" fill="#f7e4da"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.28"/>
      <!-- Collar Jacket -->
      <path d="M10 64 C11 52 19 48 32 48 C45 48 53 52 54 64 Z" fill="#18181b" stroke="${INK}" stroke-width="2.4"/>
      <path d="M22 49 L32 59 L42 49" fill="#cf5c36" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <!-- Sharp Fox Ears -->
      <path d="M15 29 L11 9 L29 19 Z" fill="#cf5c36" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M49 29 L53 9 L35 19 Z" fill="#cf5c36" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M17 23 L15 13.5 L24 19 Z" fill="#fff5eb"/>
      <path d="M47 23 L49 13.5 L40 19 Z" fill="#fff5eb"/>
      <!-- Fox Head -->
      <path d="M13 35 C13 23 21 17 32 17 C43 17 51 23 51 35 C51 44 41 52 32 52 C23 52 13 44 13 35 Z" fill="#cf5c36" stroke="${INK}" stroke-width="2.4"/>
      <path d="M14 37 Q23 35 32 43 Q41 35 50 37 C49 45 40 51 32 51 C24 51 15 45 14 37 Z" fill="#fff8f0"/>
      <!-- Aviator Tinted Frames -->
      <path d="M17 29.5 H29.5 V34 C29.5 37 26.5 38.5 23 38.5 C19.5 38.5 17 36.5 17 33.5 Z" fill="#f59e0b" fill-opacity="0.45" stroke="${INK}" stroke-width="2"/>
      <path d="M34.5 29.5 H47 V33.5 C47 36.5 44.5 38.5 41 38.5 C37.5 38.5 34.5 37 34.5 34 Z" fill="#f59e0b" fill-opacity="0.45" stroke="${INK}" stroke-width="2"/>
      <line x1="29.5" y1="31" x2="34.5" y2="31" stroke="${INK}" stroke-width="2"/>
      <circle cx="23.5" cy="33.5" r="2" fill="${INK}"/>
      <circle cx="40.5" cy="33.5" r="2" fill="${INK}"/>
      <!-- Nose & Sly Grin -->
      <ellipse cx="32" cy="42.5" rx="2.8" ry="2" fill="${INK}"/>
      <path d="M28 46 Q33 48.2 37 45" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'boba',
    name: 'Mochi',
    bg: '#f2e2e8',
    svg: `
      <rect width="64" height="64" fill="#f2e2e8"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.3"/>
      <!-- Crisp Turtleneck -->
      <path d="M11 64 C12 53 20 49 32 49 C44 49 52 53 53 64 Z" fill="#9f1239" stroke="${INK}" stroke-width="2.4"/>
      <rect x="24" y="45" width="16" height="8" rx="3" fill="#881337" stroke="${INK}" stroke-width="2.2"/>
      <!-- Cat Ears + Gold Earring -->
      <path d="M16 28 L14 11 L28 19 Z" fill="#f8fafc" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M48 28 L50 11 L36 19 Z" fill="#f8fafc" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M18 23 L17 15.5 L24 19.5 Z" fill="#f4b5c2"/>
      <path d="M46 23 L47 15.5 L40 19.5 Z" fill="#f4b5c2"/>
      <circle cx="15" cy="20" r="2.2" fill="none" stroke="#f59e0b" stroke-width="2"/>
      <!-- Head -->
      <ellipse cx="32" cy="34" rx="18" ry="15.5" fill="#f8fafc" stroke="${INK}" stroke-width="2.4"/>
      <!-- Round Tinted Shades -->
      <circle cx="24" cy="33.5" r="6" fill="#be123c" fill-opacity="0.32" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="40" cy="33.5" r="6" fill="#be123c" fill-opacity="0.32" stroke="${INK}" stroke-width="2.2"/>
      <line x1="30" y1="33.5" x2="34" y2="33.5" stroke="${INK}" stroke-width="2.2"/>
      <circle cx="24" cy="33.5" r="2.1" fill="${INK}"/>
      <circle cx="40" cy="33.5" r="2.1" fill="${INK}"/>
      <!-- Nose & Cat Smile -->
      <polygon points="32,40 29.8,38 34.2,38" fill="#e14968"/>
      <path d="M27.5 42.5 Q30 44.8 32 42.5 Q34 44.8 36.5 42.5" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'nori',
    name: 'Kuma',
    bg: '#e5efe4',
    svg: `
      <rect width="64" height="64" fill="#e5efe4"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.28"/>
      <!-- Varsity Sweater -->
      <path d="M10 64 C11 52 19 48 32 48 C45 48 53 52 54 64 Z" fill="#2f6f5e" stroke="${INK}" stroke-width="2.4"/>
      <path d="M25 49 Q32 55 39 49" fill="#ffffff" stroke="${INK}" stroke-width="2"/>
      <!-- Bear Ears -->
      <circle cx="16.5" cy="23" r="6" fill="#7c5640" stroke="${INK}" stroke-width="2.4"/>
      <circle cx="47.5" cy="23" r="6" fill="#7c5640" stroke="${INK}" stroke-width="2.4"/>
      <!-- Backwards Cap -->
      <path d="M16 25 C17 14 23 10 32 10 C41 10 47 14 48 25 Z" fill="#18181b" stroke="${INK}" stroke-width="2.4"/>
      <path d="M44 21 H54 C55.5 21 56 24.5 54 25 H44 Z" fill="#18181b" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Bear Head -->
      <ellipse cx="32" cy="36" rx="18" ry="15.5" fill="#7c5640" stroke="${INK}" stroke-width="2.4"/>
      <!-- Snout -->
      <ellipse cx="32" cy="41.5" rx="8.5" ry="6.2" fill="#f3dcc4" stroke="${INK}" stroke-width="1.8"/>
      <!-- Calm Eyes -->
      <circle cx="24" cy="34" r="2.3" fill="${INK}"/>
      <circle cx="40" cy="34" r="2.3" fill="${INK}"/>
      <circle cx="24.8" cy="33.2" r="0.8" fill="#ffffff"/>
      <circle cx="40.8" cy="33.2" r="0.8" fill="#ffffff"/>
      <path d="M20.5 30.2 L27 31 M43.5 30.2 L37 31" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
      <!-- Nose & Grin -->
      <ellipse cx="32" cy="39.5" rx="3.1" ry="2.1" fill="${INK}"/>
      <path d="M28.5 43.8 Q32 46.2 35.5 43.8" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'taro',
    name: 'Unit-07',
    bg: '#e1e8f7',
    svg: `
      <rect width="64" height="64" fill="#e1e8f7"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.3"/>
      <!-- Chassis Shoulders -->
      <path d="M11 64 L14 51 H50 L53 64 Z" fill="#334155" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <rect x="25" y="54.5" width="14" height="5.5" rx="2" fill="#0f172a" stroke="${INK}" stroke-width="1.8"/>
      <circle cx="29" cy="57.2" r="1.3" fill="#34d399"/>
      <circle cx="35" cy="57.2" r="1.3" fill="#38bdf8"/>
      <!-- Antenna -->
      <line x1="32" y1="15" x2="32" y2="8.5" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="32" cy="7.5" r="3" fill="#10b981" stroke="${INK}" stroke-width="2"/>
      <!-- Side Ear Bolts -->
      <rect x="10" y="29" width="5.5" height="12" rx="2.5" fill="#64748b" stroke="${INK}" stroke-width="2.2"/>
      <rect x="48.5" y="29" width="5.5" height="12" rx="2.5" fill="#64748b" stroke="${INK}" stroke-width="2.2"/>
      <!-- Robot Head -->
      <rect x="14.5" y="16" width="35" height="33" rx="10" fill="#cbd5e1" stroke="${INK}" stroke-width="2.4"/>
      <path d="M42 17 H44 C47 17 48.5 19 48.5 22 V44 C48.5 47 47 48 44 48 H42 Z" fill="#94a3b8" opacity="0.55"/>
      <!-- Glowing Visor Screen -->
      <rect x="19" y="23.5" width="26" height="16" rx="5.5" fill="#0f172a" stroke="${INK}" stroke-width="2.2"/>
      <!-- LED Eyes -->
      <rect x="23.5" y="28.5" width="5" height="6" rx="2.2" fill="#34d399"/>
      <rect x="35.5" y="28.5" width="5" height="6" rx="2.2" fill="#34d399"/>
      <!-- Speaker Mouth -->
      <line x1="25" y1="43.5" x2="39" y2="43.5" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'milo',
    name: 'Milo',
    bg: '#dff0eb',
    svg: `
      <rect width="64" height="64" fill="#dff0eb"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.3"/>
      <!-- Dark Street Hoodie -->
      <path d="M10 64 C11 52 19 48 32 48 C45 48 53 52 54 64 Z" fill="#18181b" stroke="${INK}" stroke-width="2.4"/>
      <path d="M25 49 L32 56 L39 49" fill="#059669" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <!-- Headphone Band -->
      <path d="M14 35 C14 16 21 11 32 11 C43 11 50 16 50 35" fill="none" stroke="#059669" stroke-width="4.8" stroke-linecap="round"/>
      <path d="M14 35 C14 16 21 11 32 11 C43 11 50 16 50 35" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>
      <!-- Neck & Stylized Face -->
      <rect x="27" y="43" width="10" height="8" rx="3" fill="#e8be9e" stroke="${INK}" stroke-width="2"/>
      <path d="M18 33 C18 22 24 18 32 18 C40 18 46 22 46 33 C46 42 40 48 32 48 C24 48 18 42 18 33 Z" fill="#f7d4b6" stroke="${INK}" stroke-width="2.4"/>
      <!-- Stylized Messy Hair -->
      <path d="M17 31 C17 19 24 14 33 14 C42 14 47.5 20 47.5 30 C43 24 37 23 31 26 C26 23 21 26 17 31 Z" fill="#1f242d" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Headphones Cups -->
      <rect x="11" y="29" width="6.5" height="12.5" rx="3.2" fill="#10b981" stroke="${INK}" stroke-width="2.2"/>
      <rect x="46.5" y="29" width="6.5" height="12.5" rx="3.2" fill="#10b981" stroke="${INK}" stroke-width="2.2"/>
      <!-- Expressive Eyes & Confident Smirk -->
      <circle cx="26.5" cy="34.5" r="2.1" fill="${INK}"/>
      <circle cx="37.5" cy="34.5" r="2.1" fill="${INK}"/>
      <path d="M23.5 30.8 H29 M35 30.8 H40.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
      <path d="M27.5 41.5 Q32.5 44.5 37 40.8" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linecap="round"/>
    `,
  },
  {
    id: 'sora',
    name: 'Sora',
    bg: '#f5e6e0',
    svg: `
      <rect width="64" height="64" fill="#f5e6e0"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.3"/>
      <!-- Jacket & Collar -->
      <path d="M11 64 C12 52 20 48 32 48 C44 48 52 52 53 64 Z" fill="#9d435b" stroke="${INK}" stroke-width="2.4"/>
      <path d="M26 49 L32 57 L38 49" fill="#ffffff" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
      <!-- Sharp Bob Hair -->
      <path d="M14.5 35 C14.5 20 22 16 32 16 C42 16 49.5 20 49.5 35 L48 48 C42 50 22 50 16 48 Z" fill="#231c1b" stroke="${INK}" stroke-width="2.4"/>
      <!-- Face -->
      <path d="M19 34 C19 24 24.5 20 32 20 C39.5 20 45 24 45 34 C45 42.5 39.5 47.5 32 47.5 C24.5 47.5 19 42.5 19 34 Z" fill="#fae0c8" stroke="${INK}" stroke-width="2.2"/>
      <!-- Bangs -->
      <path d="M18.5 30 C21 21 27 19 32 20.5 C37 19 43 21 45.5 30 C40.5 26 36 26 32 28 C28 26 23.5 26 18.5 30 Z" fill="#231c1b"/>
      <!-- Stylized Beret -->
      <path d="M14 23 C15 12 27 8.5 42 11.5 C49.5 13 52 17.5 48 23 C39 20.5 23 20.5 14 23 Z" fill="#c25e34" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M32 9.5 L34 6.5" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
      <!-- Stylish Square Glasses -->
      <rect x="20.5" y="31.5" width="9.5" height="6.8" rx="2.2" fill="#ffffff" fill-opacity="0.5" stroke="${INK}" stroke-width="2"/>
      <rect x="34" y="31.5" width="9.5" height="6.8" rx="2.2" fill="#ffffff" fill-opacity="0.5" stroke="${INK}" stroke-width="2"/>
      <line x1="30" y1="34.8" x2="34" y2="34.8" stroke="${INK}" stroke-width="2"/>
      <circle cx="25.2" cy="34.9" r="1.8" fill="${INK}"/>
      <circle cx="38.8" cy="34.9" r="1.8" fill="${INK}"/>
      <path d="M28.5 41.8 Q32 44.5 35.5 41.8" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'zuri',
    name: 'Astro',
    bg: '#dce3f4',
    svg: `
      <rect width="64" height="64" fill="#dce3f4"/>
      <circle cx="32" cy="34" r="25" fill="#ffffff" opacity="0.28"/>
      <!-- Flight Suit -->
      <path d="M10 64 C11 52 19 48 32 48 C45 48 53 52 54 64 Z" fill="#f8fafc" stroke="${INK}" stroke-width="2.4"/>
      <path d="M20 50 Q32 55 44 50" fill="none" stroke="#4f46e5" stroke-width="3.2" stroke-linecap="round"/>
      <rect x="25" y="55" width="14" height="6" rx="2" fill="#e2e8f0" stroke="${INK}" stroke-width="1.8"/>
      <circle cx="29" cy="58" r="1.3" fill="#4f46e5"/>
      <circle cx="35" cy="58" r="1.3" fill="#f59e0b"/>
      <!-- Helmet Ear Pods -->
      <rect x="10.5" y="27.5" width="5" height="12" rx="2.5" fill="#4f46e5" stroke="${INK}" stroke-width="2.2"/>
      <rect x="48.5" y="27.5" width="5" height="12" rx="2.5" fill="#4f46e5" stroke="${INK}" stroke-width="2.2"/>
      <!-- Helmet Shell -->
      <circle cx="32" cy="32.5" r="19" fill="#ffffff" stroke="${INK}" stroke-width="2.4"/>
      <!-- Reflective Gold-Dark Cyber Visor -->
      <rect x="17" y="21.5" width="30" height="20.5" rx="9.5" fill="#1e1b4b" stroke="${INK}" stroke-width="2.2"/>
      <path d="M22 26.5 Q27 23.8 34 25" fill="none" stroke="#818cf8" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>
      <!-- Cool Cyber Eyes -->
      <path d="M23 32.5 Q26 29.5 29 32.5" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M35 32.5 Q38 29.5 41 32.5" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M29.5 36.8 Q32 39 34.5 36.8" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>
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
