// ============================================================================
// ClearLedger — Slack-Style Emoji Picker
// Zero-dependency popover matching the 9-category monochrome icon tab bar,
// auto-focused "Search all emoji" input, scrollable 9-column categorized grid,
// localStorage Frequently Used + skin tone selector, live shortcode preview,
// viewport edge clamping, Escape/outside-click dismissal, and caret insertion.
// ============================================================================
import { escapeHtml } from './api.js';

const RECENT_KEY = 'cl_emoji_recent_v2';
const TONE_KEY = 'cl_emoji_tone_v2';
const MAX_RECENT = 27;

const SKIN_TONES = [
  { id: '', label: 'Default', swatch: '✋' },
  { id: '\u{1F3FB}', label: 'Light', swatch: '✋🏻' },
  { id: '\u{1F3FC}', label: 'Medium-Light', swatch: '✋🏼' },
  { id: '\u{1F3FD}', label: 'Medium', swatch: '✋🏽' },
  { id: '\u{1F3FE}', label: 'Medium-Dark', swatch: '✋🏾' },
  { id: '\u{1F3FF}', label: 'Dark', swatch: '✋🏿' },
];

const TAB_ICONS = {
  recent: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  smileys: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.3c.9 1.1 2 1.7 3.5 1.7s2.6-.6 3.5-1.7"/><path d="M9 9.5h.01M15 9.5h.01"/>',
  nature: '<path d="M19 5c-7 0-12 4.5-12 11 0 1.3.3 2.5.8 3.5 6.5 0 11.2-5 11.2-14.5z"/><path d="M7 19c2.5-3 5.5-5.5 9-8"/>',
  food: '<path d="M4 11h16a1 1 0 000-2c-.6-3-3.7-5-8-5S4.6 6 4 9a1 1 0 000 2z"/><path d="M4 14h16"/><path d="M5 17h14a1 1 0 001-1v-1H4v1a1 1 0 001 1z"/>',
  travel: '<path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/>',
  activities: '<circle cx="12" cy="12" r="9"/><path d="M5.5 7.5c2 2.5 2 6.5 0 9"/><path d="M18.5 7.5c-2 2.5-2 6.5 0 9"/><path d="M12 3v18"/>',
  objects: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 00-3.8 10.6c.7.6 1.2 1.4 1.3 2.4h5c.1-1 .6-1.8 1.3-2.4A6 6 0 0012 3z"/>',
  symbols: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 12l6.4 6.4"/><path d="M12 12L5.6 18.4"/>',
  flags: '<path d="M5 3v18"/><path d="M5 4h11l-2 4 2 4H5"/>',
};

function tabSvg(id) {
  return `<svg class="cl-ep-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICONS[id]}</svg>`;
}

// Each item: [emoji, shortcode, keywords, supportsSkinTone?]
const CATEGORIES = [
  {
    id: 'smileys',
    label: 'Smileys & People',
    items: [
      ['😀', 'grinning', 'happy smile face joy'],
      ['😃', 'smiley', 'happy smile open'],
      ['😄', 'smile', 'happy laugh'],
      ['😁', 'grin', 'teeth happy beam'],
      ['😆', 'laughing', 'haha lol xD'],
      ['😅', 'sweat_smile', 'relief nervous laugh'],
      ['🤣', 'rofl', 'laugh floor hilarious'],
      ['😂', 'joy', 'tears laugh lol'],
      ['🙂', 'slightly_smiling_face', 'smile okay'],
      ['🙃', 'upside_down_face', 'sarcasm silly'],
      ['😉', 'wink', 'flirt play'],
      ['😊', 'blush', 'warm happy cute'],
      ['😇', 'innocent', 'angel halo good'],
      ['🥰', 'smiling_face_with_3_hearts', 'love adore'],
      ['😍', 'heart_eyes', 'love crush'],
      ['🤩', 'star_struck', 'wow amazed'],
      ['😘', 'kissing_heart', 'kiss love'],
      ['😋', 'yum', 'food delicious tasty'],
      ['😛', 'stuck_out_tongue', 'playful silly'],
      ['😜', 'stuck_out_tongue_winking_eye', 'silly joke'],
      ['🤪', 'zany_face', 'crazy goofy'],
      ['🤨', 'raised_eyebrow', 'skeptical doubt'],
      ['🧐', 'monocle_face', 'inspect curious'],
      ['🤓', 'nerd_face', 'glasses smart'],
      ['😎', 'sunglasses', 'cool shades'],
      ['🥳', 'partying_face', 'celebrate birthday party'],
      ['😏', 'smirk', 'smug'],
      ['😒', 'unamused', 'annoyed meh'],
      ['😞', 'disappointed', 'sad'],
      ['😔', 'pensive', 'sad thoughtful'],
      ['😟', 'worried', 'anxious concern'],
      ['😕', 'confused', 'unsure'],
      ['🥺', 'pleading_face', 'please puppy eyes'],
      ['😢', 'cry', 'sad tear'],
      ['😭', 'sob', 'crying bawling'],
      ['😤', 'triumph', 'frustrated huff'],
      ['😠', 'angry', 'mad'],
      ['😡', 'rage', 'furious mad red'],
      ['🤬', 'cursing_face', 'swear angry'],
      ['🤯', 'exploding_head', 'mind blown shocked'],
      ['😳', 'flushed', 'embarrassed shy'],
      ['🥵', 'hot_face', 'heat sweat'],
      ['🥶', 'cold_face', 'freezing'],
      ['😱', 'scream', 'fear shock omg'],
      ['🤔', 'thinking', 'hmm wonder idea'],
      ['🫡', 'saluting_face', 'respect yes sir'],
      ['🤫', 'shushing_face', 'quiet secret'],
      ['🫢', 'face_with_open_eyes_and_hand_over_mouth', 'oops gasp'],
      ['😐', 'neutral_face', 'meh blank'],
      ['😑', 'expressionless', 'blank'],
      ['🙄', 'roll_eyes', 'sigh whatever'],
      ['😬', 'grimacing', 'awkward yikes'],
      ['😌', 'relieved', 'calm peace'],
      ['😴', 'sleeping', 'tired sleep zzz'],
      ['😷', 'mask', 'sick'],
      ['🤒', 'thermometer_face', 'fever sick'],
      ['💀', 'skull', 'dead lmao'],
      ['👋', 'wave', 'hello hi bye hand', true],
      ['🤚', 'raised_back_of_hand', 'stop hand', true],
      ['✋', 'raised_hand', 'high five stop', true],
      ['👌', 'ok_hand', 'perfect nice ok', true],
      ['🤌', 'pinched_fingers', 'chef kiss', true],
      ['✌️', 'v', 'peace victory', true],
      ['🤞', 'crossed_fingers', 'luck hope', true],
      ['🤟', 'love_you_gesture', 'rock love', true],
      ['👍', 'thumbsup', 'yes approve like +1', true],
      ['👎', 'thumbsdown', 'no dislike -1', true],
      ['✊', 'fist', 'power solidarity', true],
      ['👊', 'facepunch', 'fistbump bro', true],
      ['👏', 'clap', 'applause bravo', true],
      ['🙌', 'raised_hands', 'hooray praise yay', true],
      ['🫶', 'heart_hands', 'love thanks', true],
      ['🤝', 'handshake', 'deal agree'],
      ['🙏', 'pray', 'please thanks hope', true],
      ['✍️', 'writing_hand', 'write note', true],
      ['💪', 'muscle', 'strong gym flex', true],
      ['👀', 'eyes', 'look watching'],
      ['🧠', 'brain', 'smart think'],
      ['🤷', 'shrug', 'idk dunno', true],
      ['🤦', 'facepalm', 'smh sigh', true],
      ['🙋', 'raising_hand', 'question me', true],
    ],
  },
  {
    id: 'nature',
    label: 'Animals & Nature',
    items: [
      ['🐶', 'dog', 'puppy pet'],
      ['🐱', 'cat', 'kitty pet'],
      ['🐭', 'mouse', 'animal'],
      ['🐹', 'hamster', 'cute pet'],
      ['🐰', 'rabbit', 'bunny'],
      ['🦊', 'fox', 'animal'],
      ['🐻', 'bear', 'animal'],
      ['🐼', 'panda_face', 'bear cute'],
      ['🐨', 'koala', 'animal'],
      ['🐯', 'tiger', 'cat wild'],
      ['🦁', 'lion', 'king wild'],
      ['🐸', 'frog', 'amphibian'],
      ['🐵', 'monkey_face', 'animal'],
      ['🐔', 'chicken', 'bird'],
      ['🐧', 'penguin', 'bird cold'],
      ['🦉', 'owl', 'bird night'],
      ['🐝', 'bee', 'honey insect'],
      ['🦋', 'butterfly', 'insect'],
      ['🐢', 'turtle', 'slow'],
      ['🐙', 'octopus', 'sea'],
      ['🐬', 'dolphin', 'ocean'],
      ['🐳', 'whale', 'ocean'],
      ['🌸', 'cherry_blossom', 'flower spring'],
      ['🌹', 'rose', 'flower love'],
      ['🌻', 'sunflower', 'flower'],
      ['🌱', 'seedling', 'grow plant'],
      ['🌿', 'herb', 'leaf green plant'],
      ['🍀', 'four_leaf_clover', 'luck green'],
      ['🌳', 'deciduous_tree', 'tree nature'],
      ['🌵', 'cactus', 'desert plant'],
      ['☀️', 'sunny', 'sun bright weather'],
      ['🌤️', 'mostly_sunny', 'weather cloud'],
      ['⛅', 'partly_sunny', 'weather'],
      ['🌧️', 'rain_cloud', 'rain weather'],
      ['⛈️', 'thunder_cloud_and_rain', 'storm'],
      ['🌈', 'rainbow', 'color sky'],
      ['🌙', 'crescent_moon', 'night'],
      ['⭐', 'star', 'favorite night'],
      ['🔥', 'fire', 'hot lit flame'],
      ['💧', 'droplet', 'water'],
      ['⚡', 'zap', 'lightning fast energy'],
      ['❄️', 'snowflake', 'winter cold'],
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    items: [
      ['🍎', 'apple', 'fruit red'],
      ['🍊', 'tangerine', 'orange fruit'],
      ['🍋', 'lemon', 'citrus'],
      ['🍌', 'banana', 'fruit'],
      ['🍉', 'watermelon', 'summer fruit'],
      ['🍇', 'grapes', 'fruit'],
      ['🍓', 'strawberry', 'berry fruit'],
      ['🥑', 'avocado', 'guac toast'],
      ['🥐', 'croissant', 'bread bakery'],
      ['🍞', 'bread', 'toast'],
      ['🧀', 'cheese', 'dairy'],
      ['🥚', 'egg', 'breakfast'],
      ['🍳', 'fried_egg', 'breakfast'],
      ['🥞', 'pancakes', 'breakfast'],
      ['🍔', 'hamburger', 'burger lunch'],
      ['🍟', 'fries', 'snack'],
      ['🍕', 'pizza', 'slice food'],
      ['🌮', 'taco', 'mexican'],
      ['🌯', 'burrito', 'wrap'],
      ['🥗', 'green_salad', 'healthy'],
      ['🍜', 'ramen', 'noodles soup'],
      ['🍝', 'spaghetti', 'pasta'],
      ['🍣', 'sushi', 'japanese'],
      ['🍱', 'bento', 'lunch box'],
      ['🍚', 'rice', 'meal'],
      ['🍛', 'curry', 'meal'],
      ['🍩', 'doughnut', 'donut sweet'],
      ['🍪', 'cookie', 'snack'],
      ['🎂', 'birthday', 'cake party'],
      ['🍰', 'cake', 'dessert'],
      ['🍫', 'chocolate_bar', 'sweet'],
      ['🍦', 'icecream', 'dessert'],
      ['☕', 'coffee', 'cafe morning espresso'],
      ['🍵', 'tea', 'matcha drink'],
      ['🧋', 'bubble_tea', 'boba milktea'],
      ['🥤', 'cup_with_straw', 'soda drink'],
      ['🍺', 'beer', 'cheers drink'],
      ['🍻', 'beers', 'cheers party'],
      ['🥂', 'clinking_glasses', 'toast celebrate'],
      ['🍷', 'wine_glass', 'drink'],
    ],
  },
  {
    id: 'travel',
    label: 'Travel & Places',
    items: [
      ['🚗', 'car', 'drive commute'],
      ['🚕', 'taxi', 'cab'],
      ['🚌', 'bus', 'commute transit'],
      ['🚆', 'train', 'rail commute'],
      ['🚲', 'bike', 'bicycle'],
      ['🛵', 'motor_scooter', 'ride'],
      ['✈️', 'airplane', 'flight travel'],
      ['🚀', 'rocket', 'launch ship fast'],
      ['⛵', 'boat', 'sail'],
      ['🏠', 'house', 'home'],
      ['🏢', 'office', 'building work'],
      ['🏦', 'bank', 'finance money'],
      ['🏥', 'hospital', 'health'],
      ['🏪', 'convenience_store', 'shop'],
      ['🏫', 'school', 'education'],
      ['🏖️', 'beach_with_umbrella', 'vacation'],
      ['🏔️', 'snow_capped_mountain', 'nature hike'],
      ['🗺️', 'world_map', 'travel'],
      ['🧭', 'compass', 'direction'],
      ['🧳', 'luggage', 'trip travel'],
      ['⛽', 'fuelpump', 'gas'],
      ['🚦', 'vertical_traffic_light', 'traffic'],
      ['🌍', 'earth_africa', 'globe world'],
      ['🌃', 'night_with_stars', 'city'],
    ],
  },
  {
    id: 'activities',
    label: 'Activities',
    items: [
      ['🎉', 'tada', 'party celebrate congrats'],
      ['🎊', 'confetti_ball', 'party celebrate'],
      ['🎈', 'balloon', 'birthday'],
      ['🎁', 'gift', 'present'],
      ['🏆', 'trophy', 'win award'],
      ['🥇', 'first_place_medal', 'gold top win'],
      ['🎯', 'dart', 'goal target'],
      ['⚽', 'soccer', 'football sport'],
      ['🏀', 'basketball', 'sport'],
      ['🏈', 'football', 'sport'],
      ['🎾', 'tennis', 'sport'],
      ['🏐', 'volleyball', 'sport'],
      ['🎳', 'bowling', 'game'],
      ['🎮', 'video_game', 'gaming controller'],
      ['🎲', 'game_die', 'dice boardgame'],
      ['🧩', 'jigsaw', 'puzzle'],
      ['🎨', 'art', 'paint design'],
      ['🎬', 'clapper', 'movie film'],
      ['🎤', 'microphone', 'sing karaoke'],
      ['🎧', 'headphones', 'music audio'],
      ['🎵', 'musical_note', 'music'],
      ['🎸', 'guitar', 'music'],
      ['🏋️', 'weight_lifter', 'gym workout'],
      ['🧘', 'person_in_lotus_position', 'yoga calm'],
    ],
  },
  {
    id: 'objects',
    label: 'Objects',
    items: [
      ['💰', 'moneybag', 'cash salary wealth money'],
      ['💵', 'dollar', 'money cash bill'],
      ['💴', 'yen', 'money currency'],
      ['💶', 'euro', 'money currency'],
      ['💷', 'pound', 'money currency'],
      ['💸', 'money_with_wings', 'expense spend'],
      ['💳', 'credit_card', 'payment card'],
      ['🪙', 'coin', 'money savings'],
      ['🧾', 'receipt', 'bill invoice expense'],
      ['📊', 'bar_chart', 'analytics report'],
      ['📈', 'chart_with_upwards_trend', 'growth profit'],
      ['📉', 'chart_with_downwards_trend', 'loss drop'],
      ['💼', 'briefcase', 'work job'],
      ['📅', 'date', 'calendar schedule'],
      ['⏰', 'alarm_clock', 'timer reminder'],
      ['⏳', 'hourglass_flowing_sand', 'time wait'],
      ['💻', 'computer', 'laptop work'],
      ['📱', 'iphone', 'mobile phone'],
      ['⌨️', 'keyboard', 'type'],
      ['🖥️', 'desktop_computer', 'monitor'],
      ['📌', 'pushpin', 'pin important'],
      ['📎', 'paperclip', 'attach file'],
      ['📝', 'memo', 'note edit'],
      ['📁', 'file_folder', 'files'],
      ['📚', 'books', 'study read'],
      ['💡', 'bulb', 'idea light tip'],
      ['🔑', 'key', 'password access'],
      ['🔒', 'lock', 'private secure'],
      ['🔓', 'unlock', 'open'],
      ['🔔', 'bell', 'notification alert'],
      ['📦', 'package', 'delivery box'],
      ['🛠️', 'hammer_and_wrench', 'tools fix'],
      ['⚙️', 'gear', 'settings config'],
      ['🔗', 'link', 'url'],
      ['✉️', 'envelope', 'email mail'],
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
      ['✨', 'sparkles', 'magic shiny'],
      ['✅', 'white_check_mark', 'done check ok'],
      ['☑️', 'ballot_box_with_check', 'check task'],
      ['✔️', 'heavy_check_mark', 'check'],
      ['❌', 'x', 'no cancel error'],
      ['⚠️', 'warning', 'alert caution'],
      ['❗', 'exclamation', 'urgent important'],
      ['❓', 'question', 'help'],
      ['💬', 'speech_balloon', 'chat message'],
      ['💭', 'thought_balloon', 'think'],
      ['➕', 'heavy_plus_sign', 'add plus'],
      ['➖', 'heavy_minus_sign', 'minus remove'],
      ['🔄', 'arrows_counterclockwise', 'refresh sync'],
      ['➡️', 'arrow_right', 'next'],
      ['⬆️', 'arrow_up', 'up'],
      ['⬇️', 'arrow_down', 'down'],
      ['🔴', 'red_circle', 'dot'],
      ['🟢', 'large_green_circle', 'online dot'],
      ['🟡', 'large_yellow_circle', 'dot'],
      ['🔵', 'large_blue_circle', 'dot'],
      ['☮️', 'peace_symbol', 'peace'],
      ['♾️', 'infinity', 'forever'],
    ],
  },
  {
    id: 'flags',
    label: 'Flags',
    items: [
      ['🇵🇭', 'flag_ph', 'philippines ph'],
      ['🇺🇸', 'flag_us', 'united states usa america'],
      ['🇬🇧', 'flag_gb', 'uk united kingdom britain'],
      ['🇪🇺', 'flag_eu', 'europe eu'],
      ['🇸🇬', 'flag_sg', 'singapore sg'],
      ['🇦🇺', 'flag_au', 'australia au'],
      ['🇨🇦', 'flag_ca', 'canada ca'],
      ['🇯🇵', 'flag_jp', 'japan jp'],
      ['🇰🇷', 'flag_kr', 'south korea kr'],
      ['🇩🇪', 'flag_de', 'germany de'],
      ['🇫🇷', 'flag_fr', 'france fr'],
      ['🇮🇹', 'flag_it', 'italy it'],
      ['🇪🇸', 'flag_es', 'spain es'],
      ['🇮🇳', 'flag_in', 'india in'],
      ['🇧🇷', 'flag_br', 'brazil br'],
      ['🇲🇽', 'flag_mx', 'mexico mx'],
      ['🏁', 'checkered_flag', 'finish race'],
      ['🚩', 'triangular_flag_on_post', 'flag alert'],
    ],
  },
];

const DEFAULT_FREQUENT = [
  { char: '👍', shortcode: 'thumbsup' },
  { char: '❤️', shortcode: 'heart' },
  { char: '😂', shortcode: 'joy' },
  { char: '🔥', shortcode: 'fire' },
  { char: '✅', shortcode: 'white_check_mark' },
  { char: '🎉', shortcode: 'tada' },
  { char: '🙏', shortcode: 'pray' },
  { char: '💰', shortcode: 'moneybag' },
  { char: '👀', shortcode: 'eyes' },
];

let activePopover = null;
let activeCleanup = null;

function readRecent() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || 'null');
    if (Array.isArray(raw) && raw.length) return raw.slice(0, MAX_RECENT);
  } catch { /* storage blocked */ }
  return DEFAULT_FREQUENT.slice();
}

function pushRecent(entry) {
  try {
    const base = readRecent().filter((item) => item.char !== entry.char);
    base.unshift({ char: entry.char, shortcode: entry.shortcode });
    localStorage.setItem(RECENT_KEY, JSON.stringify(base.slice(0, MAX_RECENT)));
  } catch { /* storage blocked */ }
}

function readTone() {
  try {
    const t = localStorage.getItem(TONE_KEY) || '';
    return SKIN_TONES.some((s) => s.id === t) ? t : '';
  } catch {
    return '';
  }
}

function saveTone(tone) {
  try { localStorage.setItem(TONE_KEY, tone); } catch { /* storage blocked */ }
}

function applyTone(char, supportsTone, tone) {
  if (!supportsTone || !tone) return char;
  return char.replace(/\uFE0F/g, '') + tone;
}

function positionPopover(popover, anchor) {
  const rect = anchor.getBoundingClientRect();
  const popW = popover.offsetWidth || 348;
  const popH = popover.offsetHeight || 410;
  const margin = 10;

  let top = rect.top - popH - 10;
  if (top < margin) {
    top = rect.bottom + 10;
  }
  if (top + popH > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - popH - margin);
  }

  let left = rect.left - 8;
  if (left + popW > window.innerWidth - margin) {
    left = window.innerWidth - popW - margin;
  }
  if (left < margin) {
    left = margin;
  }

  popover.style.top = `${Math.round(top)}px`;
  popover.style.left = `${Math.round(left)}px`;
}

/**
 * Caret-aware insertion into any textarea or text input.
 */
export function insertAtCursor(inputEl, text) {
  if (!inputEl) return;
  const start = inputEl.selectionStart ?? inputEl.value.length;
  const end = inputEl.selectionEnd ?? inputEl.value.length;
  if (typeof inputEl.setRangeText === 'function') {
    inputEl.setRangeText(text, start, end, 'end');
  } else {
    inputEl.value = inputEl.value.slice(0, start) + text + inputEl.value.slice(end);
    const caret = start + text.length;
    try { inputEl.setSelectionRange(caret, caret); } catch { /* ignore */ }
  }
  inputEl.focus();
  inputEl.dispatchEvent(new Event('input', { bubbles: true }));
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

/**
 * Open (or toggle) the Slack-style Emoji Picker anchored to a trigger button.
 */
export function openEmojiPicker({ anchor, onSelect, onClose } = {}) {
  if (!anchor) return false;
  if (activePopover && activePopover._anchor === anchor) {
    closeEmojiPicker();
    return false;
  }
  closeEmojiPicker();

  let currentTone = readTone();
  let toneOpen = false;
  let searchQuery = '';

  const popover = document.createElement('div');
  popover.className = 'cl-emoji-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Emoji picker');
  popover._anchor = anchor;

  popover.innerHTML = `
    <div class="cl-ep-tabs" role="tablist" aria-label="Emoji categories">
      <button type="button" class="cl-ep-tab is-active" data-cat="recent" role="tab" aria-selected="true" title="Frequently Used" aria-label="Frequently Used">${tabSvg('recent')}</button>
      ${CATEGORIES.map((c) => `
        <button type="button" class="cl-ep-tab" data-cat="${c.id}" role="tab" aria-selected="false" title="${escapeHtml(c.label)}" aria-label="${escapeHtml(c.label)}">${tabSvg(c.id)}</button>
      `).join('')}
    </div>
    <div class="cl-ep-search-wrap">
      <input type="search" class="cl-ep-search" placeholder="Search all emoji" aria-label="Search all emoji" autocomplete="off" />
    </div>
    <div class="cl-ep-body" tabindex="-1"></div>
    <div class="cl-ep-footer">
      <div class="cl-ep-preview">
        <span class="cl-ep-preview-glyph">😀</span>
        <span class="cl-ep-preview-code">:grinning:</span>
      </div>
      <div class="cl-ep-tone-wrap">
        <button type="button" class="cl-ep-tone-btn" aria-haspopup="true" aria-expanded="false" title="Choose skin tone" aria-label="Choose skin tone"></button>
        <div class="cl-ep-tone-menu" hidden role="menu" aria-label="Skin tone options">
          ${SKIN_TONES.map((t) => `<button type="button" class="cl-ep-tone-opt" role="menuitem" data-tone="${t.id}" title="${escapeHtml(t.label)}" aria-label="${escapeHtml(t.label)}">${t.swatch}</button>`).join('')}
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(popover);
  activePopover = popover;

  const bodyEl = popover.querySelector('.cl-ep-body');
  const searchEl = popover.querySelector('.cl-ep-search');
  const previewGlyph = popover.querySelector('.cl-ep-preview-glyph');
  const previewCode = popover.querySelector('.cl-ep-preview-code');
  const toneBtn = popover.querySelector('.cl-ep-tone-btn');
  const toneMenu = popover.querySelector('.cl-ep-tone-menu');
  const tabs = Array.from(popover.querySelectorAll('.cl-ep-tab'));

  function setActiveTab(catId) {
    tabs.forEach((t) => {
      const on = t.dataset.cat === catId;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
  }

  function updateToneButton() {
    const found = SKIN_TONES.find((t) => t.id === currentTone) || SKIN_TONES[0];
    toneBtn.textContent = found.swatch;
  }

  function setPreview(char, shortcode) {
    previewGlyph.textContent = char;
    previewCode.textContent = `:${shortcode}:`;
  }

  function renderGrid() {
    const q = searchQuery.trim().toLowerCase();
    const sections = [];

    if (q) {
      const matches = [];
      for (const cat of CATEGORIES) {
        for (const [base, shortcode, kw, supportsTone] of cat.items) {
          if (shortcode.includes(q) || kw.includes(q) || base === q) {
            matches.push({ char: applyTone(base, supportsTone, currentTone), shortcode });
          }
        }
      }
      if (!matches.length) {
        bodyEl.innerHTML = `<div class="cl-ep-empty">No emoji matching "${escapeHtml(searchQuery)}"</div>`;
        return;
      }
      sections.push({ id: 'recent', label: 'Search Results', items: matches });
    } else {
      const recent = readRecent();
      if (recent.length) {
        sections.push({ id: 'recent', label: 'Frequently Used', items: recent });
      }
      for (const cat of CATEGORIES) {
        sections.push({
          id: cat.id,
          label: cat.label,
          items: cat.items.map(([base, shortcode, , supportsTone]) => ({
            char: applyTone(base, supportsTone, currentTone),
            shortcode,
          })),
        });
      }
    }

    bodyEl.innerHTML = sections.map((sec) => `
      <section class="cl-ep-section" data-section="${sec.id}">
        <div class="cl-ep-sec-title">${escapeHtml(sec.label)}</div>
        <div class="cl-ep-grid" role="grid">
          ${sec.items.map((item) => `
            <button type="button" class="cl-ep-item" data-char="${escapeHtml(item.char)}" data-code="${escapeHtml(item.shortcode)}" title=":${escapeHtml(item.shortcode)}:" aria-label="${escapeHtml(item.shortcode.replace(/_/g, ' '))}">${item.char}</button>
          `).join('')}
        </div>
      </section>`).join('');
  }

  updateToneButton();
  renderGrid();
  positionPopover(popover, anchor);
  searchEl.focus({ preventScroll: true });

  // Sync active category tab while scrolling
  let scrollRaf = 0;
  bodyEl.addEventListener('scroll', () => {
    if (searchQuery.trim() || scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      const scrollTop = bodyEl.scrollTop + 26;
      const secs = bodyEl.querySelectorAll('.cl-ep-section');
      let currentId = 'recent';
      for (const sec of secs) {
        if (sec.offsetTop <= scrollTop) currentId = sec.dataset.section;
        else break;
      }
      setActiveTab(currentId);
    });
  });

  searchEl.addEventListener('input', () => {
    searchQuery = searchEl.value;
    setActiveTab('recent');
    renderGrid();
    bodyEl.scrollTop = 0;
  });

  popover.addEventListener('click', (e) => {
    const tab = e.target.closest('.cl-ep-tab');
    if (tab) {
      const catId = tab.dataset.cat;
      setActiveTab(catId);
      if (searchEl.value) {
        searchEl.value = '';
        searchQuery = '';
        renderGrid();
      }
      const targetSec = bodyEl.querySelector(`[data-section="${catId}"]`);
      if (targetSec) targetSec.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    const itemBtn = e.target.closest('.cl-ep-item');
    if (itemBtn) {
      const char = itemBtn.dataset.char;
      const shortcode = itemBtn.dataset.code;
      pushRecent({ char, shortcode });
      onSelect?.(char, { shortcode });
      closeEmojiPicker();
      return;
    }

    if (e.target.closest('.cl-ep-tone-btn')) {
      toneOpen = !toneOpen;
      toneMenu.hidden = !toneOpen;
      toneBtn.setAttribute('aria-expanded', String(toneOpen));
      return;
    }

    const toneOpt = e.target.closest('.cl-ep-tone-opt');
    if (toneOpt) {
      currentTone = toneOpt.dataset.tone || '';
      saveTone(currentTone);
      toneOpen = false;
      toneMenu.hidden = true;
      toneBtn.setAttribute('aria-expanded', 'false');
      updateToneButton();
      renderGrid();
    }
  });

  bodyEl.addEventListener('mouseover', (e) => {
    const btn = e.target.closest('.cl-ep-item');
    if (btn) setPreview(btn.dataset.char, btn.dataset.code);
  });
  bodyEl.addEventListener('focusin', (e) => {
    const btn = e.target.closest('.cl-ep-item');
    if (btn) setPreview(btn.dataset.char, btn.dataset.code);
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
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, true);
    onClose?.();
  };

  return true;
}
