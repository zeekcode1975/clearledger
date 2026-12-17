// ClearLedger — Achievement catalog (server + Worker copy).
// Keep in sync with public/js/achievements.js. Only ids in this catalog can be unlocked
// or shared as a chat attachment.

export const ACHIEVEMENTS = [
  { id: 'coin_first_drop', game: 'Coin Stack', game_id: 'coin-stack', name: 'First Drop', description: 'Drop your first coin on the pedestal.', tier: 'starter' },
  { id: 'coin_height_5', game: 'Coin Stack', game_id: 'coin-stack', name: 'Getting Stacked', description: 'Reach a height of 5 coins.', tier: 'starter' },
  { id: 'coin_height_10', game: 'Coin Stack', game_id: 'coin-stack', name: 'Ten High', description: 'Reach a height of 10 coins.', tier: 'builder' },
  { id: 'coin_height_20', game: 'Coin Stack', game_id: 'coin-stack', name: 'Tower Builder', description: 'Reach a height of 20 coins.', tier: 'builder' },
  { id: 'coin_height_30', game: 'Coin Stack', game_id: 'coin-stack', name: 'Skyscraper', description: 'Reach a height of 30 coins.', tier: 'master' },
  { id: 'coin_clean_run', game: 'Coin Stack', game_id: 'coin-stack', name: 'Steady Hands', description: 'Finish a run of 5 or more coins without losing a life.', tier: 'master' },
  { id: 'coin_record', game: 'Coin Stack', game_id: 'coin-stack', name: 'Personal Best', description: 'Beat your personal best height.', tier: 'builder' },
];

export const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map((item) => item.id));

export function findAchievement(id) {
  return ACHIEVEMENTS.find((item) => item.id === id) || null;
}
