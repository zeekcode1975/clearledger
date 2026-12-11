// ============================================================================
// ClearLedger — Slack-Style Emoji Picker Popover
// Features: 9 category tabs, live search, Frequently Used (localStorage),
// hover shortcode preview, keyboard navigation, default skin tone only.
// ============================================================================
import { escapeHtml } from './api.js';

const RECENT_KEY = 'cl_emoji_recent_v1';
const MAX_RECENT = 27;

const DEFAULT_RECENT = [
  { char: '👍', shortcode: 'thumbsup' },
  { char: '❤️', shortcode: 'heart' },
  { char: '😂', shortcode: 'joy' },
  { char: '😊', shortcode: 'blush' },
  { char: '🎉', shortcode: 'tada' },
  { char: '🔥', shortcode: 'fire' },
  { char: '🙏', shortcode: 'pray' },
  { char: '✅', shortcode: 'white_check_mark' },
  { char: '👀', shortcode: 'eyes' },
];

// Each item: [baseChar, shortcode, keywords]
const CATEGORIES = [
  {
    id: 'smileys',
    label: 'Smileys & People',
    items: [
      ['😀', 'grinning', 'smile happy'],
      ['😃', 'smiley', 'happy joy'],
      ['😄', 'smile', 'happy laugh'],
      ['😁', 'grin', 'smile teeth'],
      ['😆', 'laughing', 'haha lol'],
      ['😅', 'sweat_smile', 'nervous relief'],
      ['🤣', 'rofl', 'laugh floor'],
      ['😂', 'joy', 'tears laugh lol'],
      ['🙂', 'slightly_smiling_face', 'smile'],
      ['😉', 'wink', 'flirt'],
      ['😊', 'blush', 'warm happy'],
      ['😇', 'innocent', 'angel'],
      ['🥰', 'smiling_face_with_3_hearts', 'love adore'],
      ['😍', 'heart_eyes', 'love crush'],
      ['🤩', 'star_struck', 'wow amazed'],
      ['😘', 'kissing_heart', 'kiss love'],
      ['😋', 'yum', 'delicious food'],
      ['😜', 'stuck_out_tongue_winking_eye', 'playful silly'],
      ['🤪', 'zany_face', 'crazy goofy'],
      ['🤔', 'thinking', 'hmm wonder'],
      ['🤨', 'raised_eyebrow', 'skeptical'],
      ['😐', 'neutral_face', 'meh'],
      ['🙄', 'rolling_eyes', 'annoyed'],
      ['😏', 'smirk', 'smug'],
      ['😌', 'relieved', 'calm'],
      ['😴', 'sleeping', 'tired zzz'],
      ['🤤', 'drooling_face', 'hungry'],
      ['😷', 'mask', 'sick'],
      ['🤒', 'thermometer_face', 'fever sick'],
      ['🤕', 'head_bandage', 'hurt'],
      ['🥳', 'partying_face', 'celebrate birthday'],
      ['😎', 'sunglasses', 'cool'],
      ['🤓', 'nerd_face', 'glasses smart'],
      ['🧐', 'monocle_face', 'inspect'],
      ['😕', 'confused', 'unsure'],
      ['😟', 'worried', 'anxious'],
      ['😮', 'open_mouth', 'wow surprised'],
      ['😲', 'astonished', 'shocked'],
      ['😳', 'flushed', 'embarrassed'],
      ['🥺', 'pleading_face', 'puppy eyes please'],
      ['😢', 'cry', 'sad tear'],
      ['😭', 'sob', 'crying loud'],
      ['😤', 'triumph', 'frustrated'],
      ['😠', 'angry', 'mad'],
      ['😡', 'rage', 'furious'],
      ['🤬', 'cursing_face', 'swear angry'],
      ['🤯', 'exploding_head', 'mind blown'],
      ['😱', 'scream', 'scared'],
      ['🤗', 'hugging_face', 'hug warm'],
      ['🤭', 'hand_over_mouth', 'oops giggle'],
      ['🤫', 'shushing_face', 'quiet secret'],
      ['🫠', 'melting_face', 'awkward heat'],
      ['🫡', 'saluting_face', 'respect yes sir'],
      ['👍', 'thumbsup', 'yes ok approve'],
      ['👎', 'thumbsdown', 'no disapprove'],
      ['👏', 'clap', 'applause bravo'],
      ['🙌', 'raised_hands', 'hooray celebrate'],
      ['🙏', 'pray', 'please thanks'],
      ['🤝', 'handshake', 'deal agree'],
      ['💪', 'muscle', 'strong gym'],
      ['✌️', 'v', 'peace victory'],
      ['👌', 'ok_hand', 'perfect'],
      ['👋', 'wave', 'hello bye'],
      ['🤚', 'raised_back_of_hand', 'stop'],
      ['✋', 'hand', 'high five stop'],
      ['🤙', 'call_me_hand', 'shaka phone'],
      ['🤞', 'crossed_fingers', 'luck hope'],
      ['🤟', 'love_you_gesture', 'ily'],
      ['🫶', 'heart_hands', 'love'],
      ['👀', 'eyes', 'look watch'],
      ['🧠', 'brain', 'smart think'],
      ['💀', 'skull', 'dead lol'],
    ],
  },
  {
    id: 'nature',
    label: 'Animals & Nature',
    items: [
      ['🐶', 'dog', 'puppy pet'],
      ['🐱', 'cat', 'kitty pet'],
      ['🐭', 'mouse', 'rodent'],
      ['🐹', 'hamster', 'cute'],
      ['🐰', 'rabbit', 'bunny'],
      ['🦊', 'fox', 'clever'],
      ['🐻', 'bear', 'animal'],
      ['🐼', 'panda', 'cute'],
      ['🐨', 'koala', 'australia'],
      ['🐯', 'tiger', 'wild'],
      ['🦁', 'lion', 'king'],
      ['🐮', 'cow', 'farm'],
      ['🐷', 'pig', 'farm'],
      ['🐸', 'frog', 'ribbit'],
      ['🐵', 'monkey_face', 'animal'],
      ['🐔', 'chicken', 'bird'],
      ['🐧', 'penguin', 'cold'],
      ['🦅', 'eagle', 'bird'],
      ['🦉', 'owl', 'night'],
      ['🦋', 'butterfly', 'insect'],
      ['🐝', 'bee', 'honey'],
      ['🐢', 'turtle', 'slow'],
      ['🐙', 'octopus', 'sea'],
      ['🐬', 'dolphin', 'ocean'],
      ['🐳', 'whale', 'ocean'],
      ['🦄', 'unicorn', 'magic'],
      ['🌸', 'cherry_blossom', 'flower spring'],
      ['🌹', 'rose', 'flower love'],
      ['🌻', 'sunflower', 'flower sun'],
      ['🍀', 'four_leaf_clover', 'luck'],
      ['🌿', 'herb', 'plant green'],
      ['🌱', 'seedling', 'grow'],
      ['🌲', 'evergreen_tree', 'pine'],
      ['🌴', 'palm_tree', 'beach'],
      ['🌵', 'cactus', 'desert'],
      ['☀️', 'sunny', 'sun weather'],
      ['🌤️', 'partly_sunny', 'weather'],
      ['🌧️', 'rain_cloud', 'weather'],
      ['⛈️', 'thunder_cloud_rain', 'storm'],
      ['🌈', 'rainbow', 'color'],
      ['⭐', 'star', 'shine'],
      ['✨', 'sparkles', 'magic shiny'],
      ['⚡', 'zap', 'lightning fast'],
      ['🔥', 'fire', 'hot lit'],
      ['💧', 'droplet', 'water'],
      ['🌊', 'ocean', 'wave'],
      ['🌙', 'crescent_moon', 'night'],
      ['🌍', 'earth_africa', 'world globe'],
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    items: [
      ['🍎', 'apple', 'fruit'],
      ['🍌', 'banana', 'fruit'],
      ['🍉', 'watermelon', 'summer'],
      ['🍇', 'grapes', 'fruit'],
      ['🍓', 'strawberry', 'berry'],
      ['🥭', 'mango', 'tropical'],
      ['🥑', 'avocado', 'healthy'],
      ['🍔', 'hamburger', 'burger'],
      ['🍟', 'fries', 'fast food'],
      ['🍕', 'pizza', 'slice'],
      ['🌮', 'taco', 'mexican'],
      ['🍜', 'ramen', 'noodles soup'],
      ['🍣', 'sushi', 'japanese'],
      ['🍱', 'bento', 'lunch'],
      ['🍚', 'rice', 'meal'],
      ['🍗', 'poultry_leg', 'chicken'],
      ['🥩', 'cut_of_meat', 'steak'],
      ['🥗', 'green_salad', 'healthy'],
      ['🥪', 'sandwich', 'lunch'],
      ['🥐', 'croissant', 'bakery'],
      ['🍩', 'doughnut', 'sweet'],
      ['🍪', 'cookie', 'snack'],
      ['🎂', 'birthday', 'cake'],
      ['🍰', 'cake', 'dessert'],
      ['🍫', 'chocolate_bar', 'sweet'],
      ['🍦', 'icecream', 'dessert'],
      ['☕', 'coffee', 'morning cafe'],
      ['🍵', 'tea', 'matcha'],
      ['🧋', 'bubble_tea', 'boba milktea'],
      ['🥤', 'cup_with_straw', 'soda drink'],
      ['🍺', 'beer', 'cheers'],
      ['🍻', 'beers', 'cheers party'],
      ['🥂', 'clinking_glasses', 'toast champagne'],
      ['🍷', 'wine_glass', 'drink'],
      ['🍽️', 'fork_and_knife_plate', 'dinner'],
    ],
  },
  {
    id: 'activity',
    label: 'Activity',
    items: [
      ['⚽', 'soccer', 'football sport'],
      ['🏀', 'basketball', 'sport'],
      ['🏐', 'volleyball', 'sport'],
      ['🎾', 'tennis', 'sport'],
      ['🏸', 'badminton', 'sport'],
      ['🎳', 'bowling', 'game'],
      ['🎮', 'video_game', 'gaming controller'],
      ['🕹️', 'joystick', 'arcade'],
      ['🎲', 'game_die', 'board game'],
      ['♟️', 'chess_pawn', 'strategy'],
      ['🎯', 'dart', 'target goal'],
      ['🏆', 'trophy', 'winner prize'],
      ['🥇', 'first_place_medal', 'gold win'],
      ['🥈', 'second_place_medal', 'silver'],
      ['🥉', 'third_place_medal', 'bronze'],
      ['🎖️', 'medal', 'award'],
      ['🎸', 'guitar', 'music'],
      ['🎧', 'headphones', 'music audio'],
      ['🎤', 'microphone', 'sing karaoke'],
      ['🎬', 'clapper', 'movie film'],
      ['🎨', 'art', 'paint draw'],
      ['🧩', 'jigsaw', 'puzzle'],
      ['🏋️', 'weight_lifting', 'gym workout'],
      ['🚴', 'biking', 'cycling'],
      ['🏃', 'running', 'jog'],
      ['🧘', 'lotus_position', 'yoga calm'],
      ['🎉', 'tada', 'party celebrate'],
      ['🎊', 'confetti_ball', 'celebrate'],
      ['🎈', 'balloon', 'birthday'],
      ['🎁', 'gift', 'present'],
    ],
  },
  {
    id: 'travel',
    label: 'Travel & Places',
    items: [
      ['🚗', 'car', 'drive'],
      ['🚕', 'taxi', 'cab'],
      ['🚌', 'bus', 'commute'],
      ['🚆', 'train', 'rail'],
      ['✈️', 'airplane', 'flight travel'],
      ['🚀', 'rocket', 'launch fast'],
      ['🚢', 'ship', 'cruise'],
      ['🛵', 'motor_scooter', 'delivery'],
      ['🚲', 'bike', 'bicycle'],
      ['⛽', 'fuelpump', 'gas'],
      ['🏠', 'house', 'home'],
      ['🏢', 'office', 'work building'],
      ['🏦', 'bank', 'money finance'],
      ['🏥', 'hospital', 'health'],
      ['🏫', 'school', 'study'],
      ['🏪', 'convenience_store', 'shop'],
      ['🏖️', 'beach_with_umbrella', 'vacation'],
      ['🏔️', 'snow_capped_mountain', 'hike'],
      ['🏕️', 'camping', 'tent'],
      ['🗺️', 'world_map', 'travel'],
      ['🧭', 'compass', 'direction'],
      ['🧳', 'luggage', 'trip'],
      ['🚦', 'vertical_traffic_light', 'road'],
      ['⛽', 'gas_pump', 'fuel'],
    ],
  },
  {
    id: 'objects',
    label: 'Objects & Finance',
    items: [
      ['💰', 'moneybag', 'cash salary rich'],
      ['💵', 'dollar', 'cash bill'],
      ['💴', 'yen', 'currency'],
      ['💶', 'euro', 'currency'],
      ['💷', 'pound', 'currency'],
      ['💸', 'money_with_wings', 'spend expense'],
      ['💳', 'credit_card', 'payment'],
      ['🧾', 'receipt', 'bill invoice'],
      ['📊', 'bar_chart', 'analytics report'],
      ['📈', 'chart_with_upwards_trend', 'growth profit'],
      ['📉', 'chart_with_downwards_trend', 'loss drop'],
      ['🧮', 'abacus', 'calculate math'],
      ['💼', 'briefcase', 'work job'],
      ['📁', 'file_folder', 'files'],
      ['📅', 'date', 'calendar schedule'],
      ['📌', 'pushpin', 'pin note'],
      ['📎', 'paperclip', 'attach'],
      ['✏️', 'pencil2', 'edit write'],
      ['📝', 'memo', 'note write'],
      ['📚', 'books', 'study read'],
      ['💻', 'computer', 'laptop work'],
      ['📱', 'iphone', 'phone mobile'],
      ['⌨️', 'keyboard', 'type'],
      ['🖥️', 'desktop_computer', 'screen'],
      ['📧', 'e_mail', 'mail inbox'],
      ['🔔', 'bell', 'notification alert'],
      ['🔕', 'no_bell', 'mute'],
      ['🔑', 'key', 'access login'],
      ['🔒', 'lock', 'secure private'],
      ['🔓', 'unlock', 'open'],
      ['💡', 'bulb', 'idea tip'],
      ['🛠️', 'hammer_and_wrench', 'fix settings'],
      ['⚙️', 'gear', 'settings config'],
      ['📦', 'package', 'delivery box'],
      ['🛒', 'shopping_cart', 'buy store'],
      ['⏰', 'alarm_clock', 'time reminder'],
      ['⏳', 'hourglass_flowing_sand', 'wait loading'],
      ['🗑️', 'wastebasket', 'delete trash'],
    ],
  },
  {
    id: 'symbols',
    label: 'Symbols',
    items: [
      ['❤️', 'heart', 'love red'],
      ['🧡', 'orange_heart', 'love'],
      ['💛', 'yellow_heart', 'love'],
      ['💚', 'green_heart', 'love'],
      ['💙', 'blue_heart', 'love'],
      ['💜', 'purple_heart', 'love'],
      ['🖤', 'black_heart', 'love'],
      ['🤍', 'white_heart', 'love'],
      ['💔', 'broken_heart', 'sad'],
      ['💯', '100', 'perfect score'],
      ['✅', 'white_check_mark', 'done yes check'],
      ['☑️', 'ballot_box_with_check', 'check'],
      ['❌', 'x', 'no cancel wrong'],
      ['⚠️', 'warning', 'alert caution'],
      ['❗', 'exclamation', 'important'],
      ['❓', 'question', 'help'],
      ['➕', 'heavy_plus_sign', 'add'],
      ['➖', 'heavy_minus_sign', 'subtract'],
      ['🔄', 'arrows_counterclockwise', 'sync refresh'],
      ['➡️', 'arrow_right', 'next'],
      ['⬆️', 'arrow_up', 'up'],
      ['⬇️', 'arrow_down', 'down'],
      ['🔴', 'red_circle', 'dot'],
      ['🟢', 'green_circle', 'online dot'],
      ['🔵', 'blue_circle', 'dot'],
      ['🟡', 'yellow_circle', 'dot'],
      ['ℹ️', 'information_source', 'info'],
      ['🆕', 'new', 'fresh'],
      ['🆙', 'up', 'level'],
      ['🆗', 'ok', 'good'],
    ],
  },
  {
    id: 'flags',
    label: 'Flags',
    items: [
      ['🇵🇭', 'flag_ph', 'philippines'],
      ['🇺🇸', 'flag_us', 'usa united states america'],
      ['🇬🇧', 'flag_gb', 'uk united kingdom britain'],
      ['🇨🇦', 'flag_ca', 'canada'],
      ['🇦🇺', 'flag_au', 'australia'],
      ['🇯🇵', 'flag_jp', 'japan'],
      ['🇰🇷', 'flag_kr', 'south korea'],
      ['🇸🇬', 'flag_sg', 'singapore'],
      ['🇩🇪', 'flag_de', 'germany'],
      ['🇫🇷', 'flag_fr', 'france'],
      ['🇪🇸', 'flag_es', 'spain'],
      ['🇮🇹', 'flag_it', 'italy'],
      ['🇧🇷', 'flag_br', 'brazil'],
      ['🇲🇽', 'flag_mx', 'mexico'],
      ['🇮🇳', 'flag_in', 'india'],
      ['🇦🇪', 'flag_ae', 'uae dubai'],
      ['🇳🇿', 'flag_nz', 'new zealand'],
      ['🇪🇺', 'flag_eu', 'europe'],
      ['🏁', 'checkered_flag', 'finish race'],
      ['🚩', 'triangular_flag_on_post', 'red flag'],
    ],
  },
];

// Clean outline SVG icons for the 9 category tabs (Slack-style)
const TAB_ICONS = {
  recent: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  smileys: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/>',
  nature: '<path d="M12 20V11"/><path d="M12 11c0-4 3-7 7-7 0 4-3 7-7 7z"/><path d="M12 14c0-3.5-2.8-6-6.5-6 0 3.5 2.8 6 6.5 6z"/>',
  food: '<path d="M4 11h16a6 6 0 01-6 6h-4a6 6 0 01-6-6z"/><path d="M6 11c0-3 2.7-5 6-5s6 2 6 5"/><path d="M4 14h16"/>',
  activity: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 000 18M3 12h18M5.6 5.6c2.5 2 2.5 10.8 0 12.8M18.4 5.6c-2.5 2-2.5 10.8 0 12.8"/>',
  travel: '<path d="M5 14l1.5-5A2 2 0 018.4 7.5h7.2a2 2 0 011.9 1.5L19 14"/><rect x="3" y="13" width="18" height="5" rx="2"/><circle cx="7" cy="18.5" r="1.2"/><circle cx="17" cy="18.5" r="1.2"/>',
  objects: '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.7.5 1 1.3 1 2.1h5c0-.8.3-1.6 1-2.1A6 6 0 0012 3z"/>',
  symbols: '<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/>',
  flags: '<path d="M5 21V4"/><path d="M5 5h12l-2.5 4L17 13H5"/>',
};

const TABS = [
  { id: 'recent', label: 'Frequently Used' },
  ...CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
];

let activePopover = null;
let activeCleanup = null;

function flagCodePoints(str) {
  return Array.from(str)
    .map((ch) => ch.codePointAt(0).toString(16))
    .join('-');
}

function isFlagEmoji(char) {
  const pts = Array.from(char).map((ch) => ch.codePointAt(0));
  return pts.length === 2 && pts.every((cp) => cp >= 0x1f1e6 && cp <= 0x1f1ff);
}

function renderGlyphHtml(char) {
  if (isFlagEmoji(char)) {
    const hex = flagCodePoints(char);
    const url = `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/${hex}.svg`;
    return `<img class="cl-ep-flag-img" src="${url}" alt="${escapeHtml(char)}" loading="lazy" decoding="async" />`;
  }
  return escapeHtml(char);
}

function readRecent() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || 'null');
    if (Array.isArray(raw) && raw.length) return raw.slice(0, MAX_RECENT);
  } catch { /* ignore */ }
  return DEFAULT_RECENT.slice();
}

function saveRecent(char, shortcode) {
  const list = readRecent().filter((item) => item.char !== char);
  list.unshift({ char, shortcode });
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch { /* ignore */ }
}

function positionPopover(popover, anchor) {
  const rect = anchor.getBoundingClientRect();
  const popW = popover.offsetWidth || 352;
  const popH = popover.offsetHeight || 412;
  const margin = 10;

  let top = rect.top - popH - 10;
  if (top < margin) top = rect.bottom + 10;
  if (top + popH > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - popH - margin);
  }

  let left = rect.left - 8;
  if (left + popW > window.innerWidth - margin) {
    left = window.innerWidth - popW - margin;
  }
  if (left < margin) left = margin;

  popover.style.top = `${Math.round(top)}px`;
  popover.style.left = `${Math.round(left)}px`;
}

export function isEmojiPickerOpen() {
  return Boolean(activePopover && activePopover.isConnected);
}

export function closeEmojiPicker() {
  if (activeCleanup) {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
  if (activePopover) {
    activePopover.remove();
    activePopover = null;
  }
}

export function openEmojiPicker({ anchor, onSelect, onClose } = {}) {
  if (!anchor) return false;
  if (activePopover && activePopover._anchor === anchor) {
    closeEmojiPicker();
    return false;
  }
  closeEmojiPicker();

  let activeTab = 'recent';
  let searchQuery = '';

  const popover = document.createElement('div');
  popover.className = 'cl-emoji-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Emoji picker');
  popover._anchor = anchor;

  popover.innerHTML = `
    <div class="cl-ep-tabs" role="tablist" aria-label="Emoji categories">
      ${TABS.map((t) => `
        <button type="button" class="cl-ep-tab${t.id === activeTab ? ' is-active' : ''}" data-tab="${t.id}" role="tab" aria-selected="${t.id === activeTab}" title="${escapeHtml(t.label)}" aria-label="${escapeHtml(t.label)}">
          <svg class="cl-ep-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICONS[t.id]}</svg>
        </button>`).join('')}
    </div>
    <div class="cl-ep-search-wrap">
      <input type="search" class="cl-ep-search" placeholder="Search" aria-label="Search emoji" autocomplete="off" />
    </div>
    <div class="cl-ep-body" tabindex="-1"></div>
    <div class="cl-ep-footer">
      <div class="cl-ep-preview">
        <span class="cl-ep-preview-glyph">☝️</span>
        <span class="cl-ep-preview-code">Pick an emoji</span>
      </div>
    </div>
  `;

  document.body.appendChild(popover);
  activePopover = popover;

  const bodyEl = popover.querySelector('.cl-ep-body');
  const searchEl = popover.querySelector('.cl-ep-search');
  const previewGlyph = popover.querySelector('.cl-ep-preview-glyph');
  const previewCode = popover.querySelector('.cl-ep-preview-code');
  const tabBtns = Array.from(popover.querySelectorAll('.cl-ep-tab'));

  function setActiveTabUI(id) {
    activeTab = id;
    tabBtns.forEach((btn) => {
      const on = btn.dataset.tab === id;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
  }

  function renderGrid() {
    const q = searchQuery.trim().toLowerCase();
    const sections = [];

    if (q) {
      const matches = [];
      for (const cat of CATEGORIES) {
        for (const [base, shortcode, kw] of cat.items) {
          if (shortcode.includes(q) || kw.includes(q) || base === q) {
            matches.push({ char: base, shortcode });
          }
        }
      }
      if (!matches.length) {
        bodyEl.innerHTML = `<div class="cl-ep-empty">No emoji matching "${escapeHtml(searchQuery)}"</div>`;
        return;
      }
      sections.push({ id: 'recent', label: `Search Results (${matches.length})`, items: matches });
    } else {
      const recent = readRecent();
      if (recent.length) {
        sections.push({ id: 'recent', label: 'Frequently Used', items: recent });
      }
      for (const cat of CATEGORIES) {
        sections.push({
          id: cat.id,
          label: cat.label,
          items: cat.items.map(([base, shortcode]) => ({ char: base, shortcode })),
        });
      }
    }

    bodyEl.innerHTML = sections.map((sec) => `
      <section class="cl-ep-section" data-section="${sec.id}">
        <div class="cl-ep-sec-title">${escapeHtml(sec.label)}</div>
        <div class="cl-ep-grid" role="grid">
          ${sec.items.map((item) => `
            <button type="button" class="cl-ep-item" data-char="${escapeHtml(item.char)}" data-code="${escapeHtml(item.shortcode)}" title=":${escapeHtml(item.shortcode)}:" aria-label="${escapeHtml(item.shortcode.replace(/_/g, ' '))}">${renderGlyphHtml(item.char)}</button>
          `).join('')}
        </div>
      </section>`).join('');
  }

  renderGrid();
  positionPopover(popover, anchor);
  searchEl.focus({ preventScroll: true });

  popover.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('.cl-ep-tab');
    if (tabBtn) {
      const id = tabBtn.dataset.tab;
      if (searchQuery) {
        searchQuery = '';
        searchEl.value = '';
        renderGrid();
      }
      setActiveTabUI(id);
      const sec = bodyEl.querySelector(`[data-section="${id}"]`);
      if (sec) sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    const emojiBtn = e.target.closest('.cl-ep-item');
    if (emojiBtn) {
      const char = emojiBtn.dataset.char;
      const code = emojiBtn.dataset.code;
      saveRecent(char, code);
      onSelect?.(char, code);
      closeEmojiPicker();
    }
  });

  bodyEl.addEventListener('pointerover', (e) => {
    const btn = e.target.closest('.cl-ep-item');
    if (!btn) return;
    previewGlyph.innerHTML = renderGlyphHtml(btn.dataset.char);
    previewCode.textContent = `:${btn.dataset.code}:`;
  });

  bodyEl.addEventListener('scroll', () => {
    if (searchQuery) return;
    const sections = Array.from(bodyEl.querySelectorAll('.cl-ep-section'));
    let current = sections[0]?.dataset.section || 'recent';
    const scrollTop = bodyEl.scrollTop + 28;
    for (const sec of sections) {
      if (sec.offsetTop <= scrollTop) current = sec.dataset.section;
    }
    if (current !== activeTab) setActiveTabUI(current);
  }, { passive: true });

  searchEl.addEventListener('input', () => {
    searchQuery = searchEl.value;
    renderGrid();
    bodyEl.scrollTop = 0;
  });

  const onOutside = (e) => {
    if (!popover.contains(e.target) && !anchor.contains(e.target)) {
      closeEmojiPicker();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeEmojiPicker();
      anchor.focus();
    }
  };

  const onReposition = () => {
    if (!anchor.isConnected) {
      closeEmojiPicker();
      return;
    }
    positionPopover(popover, anchor);
  };

  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onReposition);
  window.addEventListener('scroll', onReposition, true);

  activeCleanup = () => {
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, true);
    onClose?.();
  };

  return true;
}

export function insertAtCursor(input, text) {
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  const pos = start + text.length;
  input.focus();
  try { input.setSelectionRange(pos, pos); } catch { /* ignore */ }
}
