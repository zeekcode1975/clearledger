// ============================================================================
// ClearLedger — Upgraded Slack-Style Emoji Picker
// 612 cross-platform verified emojis (exact multiples of 9 per category so
// zero empty column slots appear), Windows-safe flag rendering, skin tone
// support, localStorage Frequently Used, search, and keyboard navigation.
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
  recent: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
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

function isRegionalFlag(char) {
  const cps = Array.from(char).map((c) => c.codePointAt(0));
  return cps.length === 2 && cps.every((cp) => cp >= 0x1f1e6 && cp <= 0x1f1ff);
}

function renderGlyphHtml(char) {
  if (!isRegionalFlag(char)) return escapeHtml(char);
  const codepoints = Array.from(char)
    .map((c) => c.codePointAt(0).toString(16))
    .join('-');
  const url = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/svg/${codepoints}.svg`;
  return `<img class="cl-ep-flag-img" src="${url}" alt="${escapeHtml(char)}" loading="lazy" decoding="async" onerror="this.replaceWith(document.createTextNode('${escapeHtml(char)}'))" />`;
}

const CATEGORIES = [
  {
    id: 'smileys',
    label: 'Smileys & People',
    items: [
      ['😀', 'grinning', 'happy smile face joy'],
      ['😃', 'smiley', 'happy smile open'],
      ['😄', 'smile', 'happy laugh'],
      ['😁', 'grin', 'teeth happy beam'],
      ['😆', 'laughing', 'haha lol xd'],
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
      ['😗', 'kissing', 'kiss affection'],

      ['😚', 'kissing_closed_eyes', 'kiss blush'],
      ['😙', 'kissing_smiling_eyes', 'kiss smile'],
      ['😋', 'yum', 'food delicious tasty'],
      ['😛', 'stuck_out_tongue', 'playful silly'],
      ['😜', 'stuck_out_tongue_winking_eye', 'silly joke'],
      ['🤪', 'zany_face', 'crazy goofy'],
      ['😝', 'stuck_out_tongue_closed_eyes', 'prank silly'],
      ['🤑', 'money_mouth_face', 'rich cash salary'],
      ['🤗', 'hugging_face', 'hug warm'],

      ['🤭', 'hand_over_mouth', 'oops giggle secret'],
      ['🤫', 'shushing_face', 'quiet secret shh'],
      ['🤔', 'thinking', 'hmm wonder idea'],
      ['🤐', 'zipper_mouth_face', 'quiet sealed'],
      ['🤨', 'raised_eyebrow', 'skeptical doubt'],
      ['😐', 'neutral_face', 'meh blank'],
      ['😑', 'expressionless', 'blank deadpan'],
      ['😶', 'no_mouth', 'speechless silent'],
      ['😏', 'smirk', 'smug'],

      ['😒', 'unamused', 'annoyed meh'],
      ['🙄', 'roll_eyes', 'sigh whatever'],
      ['😬', 'grimacing', 'awkward yikes'],
      ['🤥', 'lying_face', 'pinocchio lie'],
      ['😌', 'relieved', 'calm peace'],
      ['😔', 'pensive', 'sad thoughtful'],
      ['😪', 'sleepy', 'tired drowsy'],
      ['🤤', 'drooling_face', 'hungry yum'],
      ['😴', 'sleeping', 'tired sleep zzz'],

      ['😷', 'mask', 'sick health'],
      ['🤒', 'thermometer_face', 'fever sick'],
      ['🤕', 'head_bandage', 'hurt injured'],
      ['🤢', 'nauseated_face', 'sick gross'],
      ['🤮', 'vomiting_face', 'sick ew'],
      ['🤧', 'sneezing_face', 'achoo cold'],
      ['🥵', 'hot_face', 'heat sweat'],
      ['🥶', 'cold_face', 'freezing chill'],
      ['🥴', 'woozy_face', 'dizzy tipsy'],

      ['😵', 'dizzy_face', 'knocked out'],
      ['🤯', 'exploding_head', 'mind blown shocked'],
      ['🤠', 'cowboy_hat_face', 'howdy western'],
      ['🥳', 'partying_face', 'celebrate birthday party'],
      ['😎', 'sunglasses', 'cool shades'],
      ['🤓', 'nerd_face', 'glasses smart'],
      ['🧐', 'monocle_face', 'inspect curious'],
      ['😕', 'confused', 'unsure puzzled'],
      ['😟', 'worried', 'anxious concern'],

      ['🙁', 'slightly_frowning_face', 'sad frown'],
      ['😮', 'open_mouth', 'surprised wow'],
      ['😯', 'hushed', 'quiet surprised'],
      ['😲', 'astonished', 'amazed gasp'],
      ['😳', 'flushed', 'embarrassed shy'],
      ['🥺', 'pleading_face', 'please puppy eyes'],
      ['😦', 'frowning', 'aw sad'],
      ['😧', 'anguished', 'stunned worried'],
      ['😨', 'fearful', 'scared nervous'],

      ['😰', 'cold_sweat', 'nervous stressed'],
      ['😥', 'disappointed_relieved', 'phew sad'],
      ['😢', 'cry', 'sad tear'],
      ['😭', 'sob', 'crying bawling'],
      ['😱', 'scream', 'fear shock omg'],
      ['😖', 'confounded', 'frustrated'],
      ['😣', 'persevere', 'struggle'],
      ['😞', 'disappointed', 'sad down'],
      ['😓', 'sweat', 'hard work tired'],

      ['😫', 'tired_face', 'exhausted groan'],
      ['🥱', 'yawning_face', 'bored sleepy'],
      ['😤', 'triumph', 'frustrated huff'],
      ['😡', 'rage', 'furious mad red'],
      ['😠', 'angry', 'mad'],
      ['🤬', 'cursing_face', 'swear angry'],
      ['😈', 'smiling_imp', 'devil mischievous'],
      ['👿', 'imp', 'angry devil'],
      ['💀', 'skull', 'dead lmao'],

      ['💩', 'poop', 'funny crap'],
      ['🤡', 'clown_face', 'silly joke'],
      ['👻', 'ghost', 'boo spooky'],
      ['👽', 'alien', 'ufo space'],
      ['🤖', 'robot', 'bot ai tech'],
      ['👋', 'wave', 'hello hi bye hand', true],
      ['🤚', 'raised_back_of_hand', 'stop hand', true],
      ['✋', 'raised_hand', 'high five stop', true],
      ['🖖', 'vulcan_salute', 'spock live long', true],

      ['👌', 'ok_hand', 'perfect nice ok', true],
      ['✌️', 'v', 'peace victory', true],
      ['🤞', 'crossed_fingers', 'luck hope', true],
      ['🤟', 'love_you_gesture', 'rock love', true],
      ['🤘', 'sign_of_the_horns', 'rock metal', true],
      ['🤙', 'call_me_hand', 'shaka hang loose', true],
      ['👈', 'point_left', 'left back', true],
      ['👉', 'point_right', 'right next', true],
      ['👆', 'point_up_2', 'up above', true],

      ['👇', 'point_down', 'down below', true],
      ['☝️', 'point_up', 'one idea', true],
      ['👍', 'thumbsup', 'yes approve like +1', true],
      ['👎', 'thumbsdown', 'no dislike -1', true],
      ['✊', 'fist', 'power solidarity', true],
      ['👊', 'facepunch', 'fistbump bro', true],
      ['🤛', 'left_facing_fist', 'bump fist', true],
      ['🤜', 'right_facing_fist', 'bump fist', true],
      ['👏', 'clap', 'applause bravo', true],

      ['🙌', 'raised_hands', 'hooray praise yay', true],
      ['👐', 'open_hands', 'hug open', true],
      ['🤲', 'palms_up_together', 'pray offer', true],
      ['🤝', 'handshake', 'deal agree'],
      ['🙏', 'pray', 'please thanks hope', true],
      ['✍️', 'writing_hand', 'write note', true],
      ['💅', 'nail_care', 'sassy fab', true],
      ['💪', 'muscle', 'strong gym flex', true],
      ['👀', 'eyes', 'look watching'],

      ['🧠', 'brain', 'smart think'],
      ['💃', 'dancer', 'party dance', true],
      ['🕺', 'man_dancing', 'disco dance', true],
      ['🤷', 'shrug', 'idk dunno', true],
      ['🤦', 'facepalm', 'smh sigh', true],
      ['🙋', 'raising_hand', 'question me', true],
      ['💁', 'tipping_hand', 'help sassy', true],
      ['🙅', 'no_good', 'nope stop', true],
      ['🙆', 'ok_woman', 'yes approve', true],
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
      ['🐮', 'cow', 'farm milk'],
      ['🐷', 'pig', 'farm oink'],
      ['🐸', 'frog', 'amphibian'],
      ['🐵', 'monkey_face', 'animal'],
      ['🙈', 'see_no_evil', 'monkey shy'],
      ['🙉', 'hear_no_evil', 'monkey'],
      ['🙊', 'speak_no_evil', 'monkey oops'],

      ['🐔', 'chicken', 'bird farm'],
      ['🐧', 'penguin', 'bird cold'],
      ['🐦', 'bird', 'fly tweet'],
      ['🐤', 'baby_chick', 'cute bird'],
      ['🦆', 'duck', 'quack bird'],
      ['🦅', 'eagle', 'bird fly'],
      ['🦉', 'owl', 'bird night'],
      ['🦇', 'bat', 'night spooky'],
      ['🐺', 'wolf', 'wild howl'],

      ['🐴', 'horse', 'ride pony'],
      ['🦄', 'unicorn', 'magic fantasy'],
      ['🐝', 'bee', 'honey insect'],
      ['🐛', 'bug', 'insect code'],
      ['🦋', 'butterfly', 'insect pretty'],
      ['🐌', 'snail', 'slow'],
      ['🐞', 'beetle', 'ladybug insect'],
      ['🐢', 'turtle', 'slow'],
      ['🐍', 'snake', 'reptile python'],

      ['🐙', 'octopus', 'sea ocean'],
      ['🦑', 'squid', 'sea ocean'],
      ['🦀', 'crab', 'sea beach'],
      ['🐡', 'blowfish', 'sea fish'],
      ['🐠', 'tropical_fish', 'sea ocean'],
      ['🐟', 'fish', 'sea swim'],
      ['🐬', 'dolphin', 'ocean'],
      ['🐳', 'whale', 'ocean'],
      ['🦈', 'shark', 'ocean jaws'],

      ['🌸', 'cherry_blossom', 'flower spring'],
      ['💮', 'white_flower', 'flower'],
      ['🌹', 'rose', 'flower love'],
      ['🌺', 'hibiscus', 'flower tropical'],
      ['🌻', 'sunflower', 'flower'],
      ['🌼', 'blossom', 'flower'],
      ['🌷', 'tulip', 'flower spring'],
      ['🌱', 'seedling', 'grow plant'],
      ['🌲', 'evergreen_tree', 'pine forest'],

      ['🌳', 'deciduous_tree', 'tree nature'],
      ['🌴', 'palm_tree', 'beach tropical'],
      ['🌵', 'cactus', 'desert plant'],
      ['🌿', 'herb', 'leaf green plant'],
      ['☘️', 'shamrock', 'clover green'],
      ['🍀', 'four_leaf_clover', 'luck green'],
      ['🍁', 'maple_leaf', 'autumn fall'],
      ['🍂', 'fallen_leaf', 'autumn'],
      ['🍃', 'leaves', 'wind nature'],

      ['☀️', 'sunny', 'sun bright weather'],
      ['🌤️', 'mostly_sunny', 'weather cloud'],
      ['⛅', 'partly_sunny', 'weather'],
      ['🌥️', 'barely_sunny', 'cloudy weather'],
      ['🌧️', 'rain_cloud', 'rain weather'],
      ['⛈️', 'thunder_cloud_and_rain', 'storm'],
      ['🌈', 'rainbow', 'color sky'],
      ['🌙', 'crescent_moon', 'night'],
      ['⭐', 'star', 'favorite night'],

      ['🌟', 'star2', 'glow bright'],
      ['✨', 'sparkles', 'magic shiny'],
      ['⚡', 'zap', 'lightning fast energy'],
      ['🔥', 'fire', 'hot lit flame'],
      ['💧', 'droplet', 'water'],
      ['🌊', 'ocean', 'wave sea'],
      ['❄️', 'snowflake', 'winter cold'],
      ['⛄', 'snowman', 'winter snow'],
      ['🌍', 'earth_africa', 'globe world'],
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    items: [
      ['🍏', 'green_apple', 'fruit'],
      ['🍎', 'apple', 'fruit red'],
      ['🍐', 'pear', 'fruit'],
      ['🍊', 'tangerine', 'orange fruit'],
      ['🍋', 'lemon', 'citrus'],
      ['🍌', 'banana', 'fruit'],
      ['🍉', 'watermelon', 'summer fruit'],
      ['🍇', 'grapes', 'fruit'],
      ['🍓', 'strawberry', 'berry fruit'],

      ['🍈', 'melon', 'fruit'],
      ['🍒', 'cherries', 'fruit'],
      ['🍑', 'peach', 'fruit'],
      ['🥭', 'mango', 'tropical fruit'],
      ['🍍', 'pineapple', 'tropical fruit'],
      ['🥥', 'coconut', 'tropical'],
      ['🥝', 'kiwi_fruit', 'fruit'],
      ['🍅', 'tomato', 'vegetable'],
      ['🥑', 'avocado', 'guac toast'],

      ['🥦', 'broccoli', 'veggie healthy'],
      ['🥬', 'leafy_green', 'salad veggie'],
      ['🥒', 'cucumber', 'veggie'],
      ['🌶️', 'hot_pepper', 'spicy chili'],
      ['🌽', 'corn', 'veggie'],
      ['🥕', 'carrot', 'veggie'],
      ['🥔', 'potato', 'starch'],
      ['🍠', 'sweet_potato', 'food'],
      ['🥐', 'croissant', 'bread bakery'],

      ['🍞', 'bread', 'toast'],
      ['🥖', 'baguette_bread', 'french bread'],
      ['🥨', 'pretzel', 'snack'],
      ['🧀', 'cheese', 'dairy'],
      ['🥚', 'egg', 'breakfast'],
      ['🍳', 'fried_egg', 'breakfast'],
      ['🥞', 'pancakes', 'breakfast'],
      ['🧇', 'waffle', 'breakfast'],
      ['🥓', 'bacon', 'breakfast meat'],

      ['🥩', 'cut_of_meat', 'steak dinner'],
      ['🍗', 'poultry_leg', 'chicken food'],
      ['🍖', 'meat_on_bone', 'bbq food'],
      ['🌭', 'hotdog', 'snack'],
      ['🍔', 'hamburger', 'burger lunch'],
      ['🍟', 'fries', 'snack'],
      ['🍕', 'pizza', 'slice food'],
      ['🥪', 'sandwich', 'lunch'],
      ['🌮', 'taco', 'mexican'],

      ['🌯', 'burrito', 'wrap'],
      ['🥗', 'green_salad', 'healthy'],
      ['🥘', 'shallow_pan_of_food', 'paella meal'],
      ['🍝', 'spaghetti', 'pasta'],
      ['🍜', 'ramen', 'noodles soup'],
      ['🍲', 'stew', 'soup hotpot'],
      ['🍛', 'curry', 'meal'],
      ['🍣', 'sushi', 'japanese'],
      ['🍱', 'bento', 'lunch box'],

      ['🥟', 'dumpling', 'dimsum gyoza'],
      ['🍤', 'fried_shrimp', 'tempura seafood'],
      ['🍙', 'rice_ball', 'onigiri'],
      ['🍚', 'rice', 'meal'],
      ['🍘', 'rice_cracker', 'snack'],
      ['🍥', 'fish_cake', 'ramen'],
      ['🍦', 'icecream', 'dessert'],
      ['🍧', 'shaved_ice', 'halo dessert'],
      ['🍨', 'ice_cream', 'dessert'],

      ['🍩', 'doughnut', 'donut sweet'],
      ['🍪', 'cookie', 'snack'],
      ['🎂', 'birthday', 'cake party'],
      ['🍰', 'cake', 'dessert'],
      ['🧁', 'cupcake', 'sweet'],
      ['🥧', 'pie', 'dessert'],
      ['🍫', 'chocolate_bar', 'sweet'],
      ['🍬', 'candy', 'sweet'],
      ['🍭', 'lollipop', 'sweet'],

      ['☕', 'coffee', 'cafe morning espresso'],
      ['🍵', 'tea', 'matcha drink'],
      ['🧃', 'beverage_box', 'juice drink'],
      ['🥤', 'cup_with_straw', 'soda drink'],
      ['🍶', 'sake', 'drink'],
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
      ['🚙', 'blue_car', 'suv drive'],
      ['🚌', 'bus', 'commute transit'],
      ['🚎', 'trolleybus', 'transit'],
      ['🏎️', 'racing_car', 'fast f1'],
      ['🚓', 'police_car', 'cop siren'],
      ['🚑', 'ambulance', 'emergency'],
      ['🚒', 'fire_engine', 'emergency'],

      ['🚐', 'minibus', 'van'],
      ['🚚', 'truck', 'delivery shipping'],
      ['🚛', 'articulated_lorry', 'freight'],
      ['🚜', 'tractor', 'farm'],
      ['🛵', 'motor_scooter', 'ride'],
      ['🚲', 'bike', 'bicycle'],
      ['🛴', 'scooter', 'ride'],
      ['🚏', 'busstop', 'commute'],
      ['🛣️', 'motorway', 'highway road'],

      ['⛽', 'fuelpump', 'gas'],
      ['🚨', 'rotating_light', 'alert siren'],
      ['🚦', 'vertical_traffic_light', 'traffic'],
      ['🚧', 'construction', 'wip caution'],
      ['⚓', 'anchor', 'ship sea'],
      ['⛵', 'boat', 'sail'],
      ['🚤', 'speedboat', 'water'],
      ['🛳️', 'passenger_ship', 'cruise'],
      ['⛴️', 'ferry', 'boat travel'],

      ['✈️', 'airplane', 'flight travel'],
      ['🛫', 'airplane_departure', 'takeoff'],
      ['🛬', 'airplane_arriving', 'landing'],
      ['🚀', 'rocket', 'launch ship fast'],
      ['🛸', 'flying_saucer', 'ufo space'],
      ['🚁', 'helicopter', 'chopper'],
      ['🚆', 'train', 'rail commute'],
      ['🚇', 'metro', 'subway'],
      ['🚊', 'tram', 'rail'],

      ['🏠', 'house', 'home'],
      ['🏡', 'house_with_garden', 'home'],
      ['🏢', 'office', 'building work'],
      ['🏣', 'post_office', 'mail'],
      ['🏥', 'hospital', 'health'],
      ['🏦', 'bank', 'finance money'],
      ['🏨', 'hotel', 'stay travel'],
      ['🏪', 'convenience_store', 'shop'],
      ['🏫', 'school', 'education'],

      ['🏬', 'department_store', 'mall shop'],
      ['🏭', 'factory', 'industry'],
      ['🏯', 'japanese_castle', 'landmark'],
      ['🏰', 'european_castle', 'landmark'],
      ['🗼', 'tokyo_tower', 'landmark'],
      ['🗽', 'statue_of_liberty', 'nyc'],
      ['⛪', 'church', 'landmark'],
      ['🏖️', 'beach_with_umbrella', 'vacation'],
      ['🏝️', 'desert_island', 'vacation'],

      ['🏔️', 'snow_capped_mountain', 'nature hike'],
      ['🌋', 'volcano', 'eruption'],
      ['🏕️', 'camping', 'tent outdoors'],
      ['🗺️', 'world_map', 'travel'],
      ['🧭', 'compass', 'direction'],
      ['🧳', 'luggage', 'trip travel'],
      ['🌅', 'sunrise', 'morning'],
      ['🌆', 'city_sunset', 'evening'],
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
      ['🎀', 'ribbon', 'bow gift'],
      ['🎗️', 'reminder_ribbon', 'awareness'],
      ['🎟️', 'admission_tickets', 'event pass'],
      ['🎫', 'ticket', 'concert movie'],
      ['🏆', 'trophy', 'win award'],

      ['🥇', 'first_place_medal', 'gold top win'],
      ['🥈', 'second_place_medal', 'silver'],
      ['🥉', 'third_place_medal', 'bronze'],
      ['🏅', 'sports_medal', 'award'],
      ['🎖️', 'medal', 'honor'],
      ['🎯', 'dart', 'goal target'],
      ['🎱', '8ball', 'billiards pool'],
      ['🎳', 'bowling', 'game'],
      ['🎮', 'video_game', 'gaming controller'],

      ['🕹️', 'joystick', 'arcade game'],
      ['🎰', 'slot_machine', 'casino jackpot'],
      ['🎲', 'game_die', 'dice boardgame'],
      ['🧩', 'jigsaw', 'puzzle'],
      ['♟️', 'chess_pawn', 'strategy'],
      ['🎭', 'performing_arts', 'drama theater'],
      ['🎨', 'art', 'paint design'],
      ['🎬', 'clapper', 'movie film'],
      ['🎤', 'microphone', 'sing karaoke'],

      ['🎧', 'headphones', 'music audio'],
      ['🎼', 'musical_score', 'music'],
      ['🎹', 'musical_keyboard', 'piano'],
      ['🥁', 'drum', 'music beat'],
      ['🎷', 'saxophone', 'jazz'],
      ['🎺', 'trumpet', 'brass'],
      ['🎸', 'guitar', 'music rock'],
      ['🎻', 'violin', 'classical'],
      ['🎵', 'musical_note', 'music'],

      ['⚽', 'soccer', 'football sport'],
      ['🏀', 'basketball', 'sport'],
      ['🏈', 'football', 'sport'],
      ['⚾', 'baseball', 'sport'],
      ['🥎', 'softball', 'sport'],
      ['🎾', 'tennis', 'sport'],
      ['🏐', 'volleyball', 'sport'],
      ['🏉', 'rugby_football', 'sport'],
      ['🏓', 'ping_pong', 'table tennis'],

      ['🏸', 'badminton', 'sport'],
      ['🥊', 'boxing_glove', 'fight sport'],
      ['🥋', 'martial_arts_uniform', 'karate judo'],
      ['⛳', 'golf', 'sport'],
      ['⛸️', 'ice_skate', 'winter'],
      ['🎿', 'ski', 'winter snow'],
      ['🏋️', 'weight_lifter', 'gym workout', true],
      ['🚴', 'bicyclist', 'cycling', true],
      ['🧘', 'person_in_lotus_position', 'yoga calm', true],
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
      ['🧾', 'receipt', 'bill invoice expense'],
      ['📊', 'bar_chart', 'analytics report'],

      ['📈', 'chart_with_upwards_trend', 'growth profit'],
      ['📉', 'chart_with_downwards_trend', 'loss drop'],
      ['💼', 'briefcase', 'work job'],
      ['📅', 'date', 'calendar schedule'],
      ['📆', 'calendar', 'schedule'],
      ['🗓️', 'spiral_calendar', 'plan'],
      ['⏰', 'alarm_clock', 'timer reminder'],
      ['⏱️', 'stopwatch', 'timer focus'],
      ['⏳', 'hourglass_flowing_sand', 'time wait'],

      ['⌚', 'watch', 'time'],
      ['📱', 'iphone', 'mobile phone'],
      ['📲', 'calling', 'phone'],
      ['💻', 'computer', 'laptop work'],
      ['⌨️', 'keyboard', 'type'],
      ['🖥️', 'desktop_computer', 'monitor'],
      ['🖨️', 'printer', 'print'],
      ['🖱️', 'computer_mouse', 'click'],
      ['💾', 'floppy_disk', 'save'],

      ['💿', 'cd', 'disc'],
      ['📀', 'dvd', 'disc'],
      ['📷', 'camera', 'photo'],
      ['📸', 'camera_flash', 'photo'],
      ['📹', 'video_camera', 'record'],
      ['🎥', 'movie_camera', 'film'],
      ['📞', 'telephone_receiver', 'call'],
      ['☎️', 'phone', 'call'],
      ['📺', 'tv', 'watch'],

      ['💡', 'bulb', 'idea light tip'],
      ['🔦', 'flashlight', 'light'],
      ['🕯️', 'candle', 'light'],
      ['🔋', 'battery', 'power charge'],
      ['🔌', 'electric_plug', 'power'],
      ['🧲', 'magnet', 'attract'],
      ['🔧', 'wrench', 'fix tool'],
      ['🔨', 'hammer', 'build tool'],
      ['🛠️', 'hammer_and_wrench', 'tools fix'],

      ['⚙️', 'gear', 'settings config'],
      ['⛓️', 'chains', 'link'],
      ['🔗', 'link', 'url'],
      ['📎', 'paperclip', 'attach file'],
      ['🖇️', 'linked_paperclips', 'attach'],
      ['📌', 'pushpin', 'pin important'],
      ['📍', 'round_pushpin', 'location pin'],
      ['✂️', 'scissors', 'cut'],
      ['📏', 'straight_ruler', 'measure'],

      ['📝', 'memo', 'note edit'],
      ['✏️', 'pencil2', 'write edit'],
      ['🖊️', 'pen', 'write sign'],
      ['📁', 'file_folder', 'files'],
      ['📂', 'open_file_folder', 'files'],
      ['🗂️', 'card_index_dividers', 'organize'],
      ['📚', 'books', 'study read'],
      ['📖', 'book', 'read'],
      ['🔖', 'bookmark', 'save'],

      ['🔑', 'key', 'password access'],
      ['🗝️', 'old_key', 'unlock'],
      ['🔒', 'lock', 'private secure'],
      ['🔓', 'unlock', 'open'],
      ['🔔', 'bell', 'notification alert'],
      ['🔕', 'no_bell', 'mute silent'],
      ['📣', 'mega', 'announce'],
      ['📢', 'loudspeaker', 'broadcast'],
      ['📦', 'package', 'delivery box'],

      ['✉️', 'envelope', 'email mail'],
      ['📧', 'e-mail', 'mail'],
      ['📨', 'incoming_envelope', 'mail'],
      ['📩', 'envelope_with_arrow', 'send'],
      ['📤', 'outbox_tray', 'upload'],
      ['📥', 'inbox_tray', 'download'],
      ['🏷️', 'label', 'tag price'],
      ['🗑️', 'wastebasket', 'delete trash'],
      ['🛒', 'shopping_cart', 'shop buy'],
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
      ['🤎', 'brown_heart', 'love'],

      ['💔', 'broken_heart', 'sad'],
      ['❣️', 'heavy_heart_exclamation', 'love'],
      ['💕', 'two_hearts', 'love'],
      ['💞', 'revolving_hearts', 'love'],
      ['💓', 'heartbeat', 'love'],
      ['💗', 'heartpulse', 'love'],
      ['💖', 'sparkling_heart', 'love'],
      ['💘', 'cupid', 'love arrow'],
      ['💝', 'gift_heart', 'love'],

      ['💯', '100', 'perfect score'],
      ['💢', 'anger', 'mad comic'],
      ['💥', 'boom', 'explosion impact'],
      ['💫', 'dizzy', 'star'],
      ['💦', 'sweat_drops', 'water'],
      ['💨', 'dash', 'fast wind'],
      ['💬', 'speech_balloon', 'chat message'],
      ['💭', 'thought_balloon', 'think'],
      ['💤', 'zzz', 'sleep'],

      ['✅', 'white_check_mark', 'done check ok'],
      ['☑️', 'ballot_box_with_check', 'check task'],
      ['✔️', 'heavy_check_mark', 'check'],
      ['❌', 'x', 'no cancel error'],
      ['❎', 'negative_squared_cross_mark', 'no'],
      ['➕', 'heavy_plus_sign', 'add plus'],
      ['➖', 'heavy_minus_sign', 'minus remove'],
      ['✖️', 'heavy_multiplication_x', 'multiply'],
      ['➗', 'heavy_division_sign', 'divide'],

      ['⚠️', 'warning', 'alert caution'],
      ['🚫', 'no_entry_sign', 'ban block'],
      ['⛔', 'no_entry', 'stop'],
      ['📛', 'name_badge', 'id'],
      ['❗', 'exclamation', 'urgent important'],
      ['❓', 'question', 'help'],
      ['‼️', 'bangbang', 'urgent'],
      ['⁉️', 'interrobang', 'what'],
      ['♻️', 'recycle', 'green eco'],

      ['🔄', 'arrows_counterclockwise', 'refresh sync'],
      ['🔃', 'arrows_clockwise', 'reload'],
      ['🔀', 'twisted_rightwards_arrows', 'shuffle'],
      ['🔁', 'repeat', 'loop'],
      ['🔂', 'repeat_one', 'loop'],
      ['▶️', 'arrow_forward', 'play'],
      ['⏸️', 'pause_button', 'pause'],
      ['⏹️', 'stop_button', 'stop'],
      ['⏺️', 'record_button', 'record'],

      ['⬆️', 'arrow_up', 'up'],
      ['↗️', 'arrow_upper_right', 'growth'],
      ['➡️', 'arrow_right', 'next'],
      ['↘️', 'arrow_lower_right', 'down'],
      ['⬇️', 'arrow_down', 'down'],
      ['↙️', 'arrow_lower_left', 'down'],
      ['⬅️', 'arrow_left', 'back'],
      ['↖️', 'arrow_upper_left', 'up'],
      ['↕️', 'arrow_up_down', 'sort'],

      ['🔴', 'red_circle', 'dot'],
      ['🟠', 'orange_circle', 'dot'],
      ['🟡', 'large_yellow_circle', 'dot'],
      ['🟢', 'large_green_circle', 'online dot'],
      ['🔵', 'large_blue_circle', 'dot'],
      ['🟣', 'purple_circle', 'dot'],
      ['⚫', 'black_circle', 'dot'],
      ['⚪', 'white_circle', 'dot'],
      ['🟤', 'brown_circle', 'dot'],

      ['🔺', 'small_red_triangle', 'up'],
      ['🔻', 'small_red_triangle_down', 'down'],
      ['🔹', 'small_blue_diamond', 'bullet'],
      ['🔸', 'small_orange_diamond', 'bullet'],
      ['🔷', 'large_blue_diamond', 'shape'],
      ['🔶', 'large_orange_diamond', 'shape'],
      ['☮️', 'peace_symbol', 'peace'],
      ['♾️', 'infinity', 'forever'],
      ['©️', 'copyright', 'legal'],
    ],
  },
  {
    id: 'flags',
    label: 'Flags',
    items: [
      ['🇵🇭', 'flag_ph', 'philippines ph manila davao'],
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
      ['🇨🇳', 'flag_cn', 'china cn'],
      ['🇹🇼', 'flag_tw', 'taiwan tw'],

      ['🇭🇰', 'flag_hk', 'hong kong hk'],
      ['🇹🇭', 'flag_th', 'thailand th'],
      ['🇻🇳', 'flag_vn', 'vietnam vn'],
      ['🇮🇩', 'flag_id', 'indonesia id'],
      ['🇲🇾', 'flag_my', 'malaysia my'],
      ['🇳🇿', 'flag_nz', 'new zealand nz'],
      ['🇳🇱', 'flag_nl', 'netherlands nl'],
      ['🇸🇪', 'flag_se', 'sweden se'],
      ['🇨🇭', 'flag_ch', 'switzerland ch'],

      ['🇦🇪', 'flag_ae', 'uae dubai'],
      ['🇸🇦', 'flag_sa', 'saudi arabia'],
      ['🇿🇦', 'flag_za', 'south africa'],
      ['🇳🇬', 'flag_ng', 'nigeria'],
      ['🏁', 'checkered_flag', 'finish race'],
      ['🚩', 'triangular_flag_on_post', 'flag alert red'],
      ['🎌', 'crossed_flags', 'celebrate'],
      ['🏴', 'black_flag', 'flag'],
      ['🏳️', 'white_flag', 'surrender truce'],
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
  const popW = popover.offsetWidth || 352;
  const popH = popover.offsetHeight || 414;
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
      <input type="search" class="cl-ep-search" placeholder="Search 600+ emoji" aria-label="Search all emoji" autocomplete="off" />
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
    previewGlyph.innerHTML = renderGlyphHtml(char);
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
            <button type="button" class="cl-ep-item" data-char="${escapeHtml(item.char)}" data-code="${escapeHtml(item.shortcode)}" title=":${escapeHtml(item.shortcode)}:" aria-label="${escapeHtml(item.shortcode.replace(/_/g, ' '))}">${renderGlyphHtml(item.char)}</button>
          `).join('')}
        </div>
      </section>`).join('');
  }

  updateToneButton();
  renderGrid();
  positionPopover(popover, anchor);
  searchEl.focus({ preventScroll: true });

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
