/** Local development realm. This ledger has no monetary value or chain authority. */
export const SAVE_KEY = 'veilfall.realm.v1';
const clone = value => structuredClone(value);
const safeInt = (n, max = 1_000_000_000) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const CATALOG = {
  dawnblade: { name: 'Dawnkeeper', type: 'weapon', rarity: 'epic', power: 24, armor: 0, value: 320, icon: 'sword', description: 'A blade that remembers the first sunrise.' },
  'warden-coat': { name: 'Warden’s Mantle', type: 'armor', rarity: 'rare', power: 0, armor: 22, value: 180, icon: 'shield', description: 'Darksteel plate beneath weathered emerald cloth.' },
  'ember-sigil': { name: 'Ember Sigil', type: 'trinket', rarity: 'rare', power: 4, armor: 4, value: 110, icon: 'gem', description: 'A warm fragment of a world that no longer exists.' },
  'iron-blade': { name: 'Wayfarer’s Blade', type: 'weapon', rarity: 'common', power: 12, armor: 0, value: 65, icon: 'sword', description: 'Honest steel, awaiting a story.' },
  'riftblade': { name: 'Riftforged Edge', type: 'weapon', rarity: 'epic', power: 36, armor: 0, value: 470, icon: 'sword', description: 'Veilstone folded into silver. The edge hums between worlds.' },
  'hollow-mail': { name: 'Hollowguard Mail', type: 'armor', rarity: 'epic', power: 0, armor: 36, value: 390, icon: 'shield', description: 'Layered black iron, tempered in riftfire.' },
  'moon-sigil': { name: 'Moonlit Signet', type: 'trinket', rarity: 'epic', power: 10, armor: 8, value: 260, icon: 'ring', description: 'Its pale light steadies the hand and quiets the mind.' },
  'verdant-cloak': { name: 'Verdant Cloak', type: 'armor', rarity: 'rare', power: 4, armor: 25, value: 220, icon: 'cloak', description: 'Woven for those who walk the old forest roads.' },
  'starfall-blade': { name: 'Starfall', type: 'weapon', rarity: 'legendary', power: 45, armor: 0, value: 900, icon: 'sword', description: 'A fallen star made into a promise.' },
};
const item = (templateId, id = templateId) => ({ id, templateId, ...CATALOG[templateId], provenance: 'Local development realm' });
export const RECIPES = [
  { id: 'riftblade', name: 'Riftforged Edge', description: 'Forge an epic weapon from the valley’s living stone.', cost: { gold: 180, ore: 6, wood: 2, essence: 2 }, item: item('riftblade') },
  { id: 'hollow-mail', name: 'Hollowguard Mail', description: 'Temper a suit of armor against the Hollow.', cost: { gold: 140, ore: 5, wood: 2, essence: 1 }, item: item('hollow-mail') },
  { id: 'moon-sigil', name: 'Moonlit Signet', description: 'Bind moonlight into a protective signet.', cost: { gold: 90, ore: 2, wood: 1, essence: 3 }, item: item('moon-sigil') },
];
export const MARKET_LISTINGS = [
  { id: 'merchant-cloak', item: item('verdant-cloak'), price: 330, stock: 2 },
  { id: 'merchant-starfall', item: item('starfall-blade'), price: 1450, stock: 1 },
  { id: 'merchant-sigil', item: item('moon-sigil'), price: 410, stock: 3 },
  { id: 'merchant-blade', item: item('iron-blade'), price: 110, stock: 4 },
];
export const SEASONS = [
  { name: 'The Verdant Eclipse', subtitle: 'The forest remembers', description: 'An impossible spring consumes the ruins of the old world. Follow its roots to the heart of the Veil.', theme: 'verdant' },
  { name: 'The Ashen Tide', subtitle: 'From embers, a reckoning', description: 'The sealed rifts awaken beneath a sky of cinders. Recover the relics before the Hollow claims them.', theme: 'ashen' },
  { name: 'The Astral Bloom', subtitle: 'Beyond the last horizon', description: 'A river of stars changes the valley. New constellations mark a path to the next world.', theme: 'astral' },
];
const SKILLS = [
  { id: 'rift-cleave', name: 'Rift Cleave', description: 'Channel the Veil through your blade. Each rank adds 4 power.', rank: 1, maxRank: 5, cost: 160, icon: 'sword' },
  { id: 'veil-step', name: 'Veil Step', description: 'Step between shadows. Each rank adds 3 armor.', rank: 1, maxRank: 5, cost: 140, icon: 'wind' },
  { id: 'renewal', name: 'Verdant Renewal', description: 'Draw strength from the wild. Each rank adds 8 maximum health.', rank: 1, maxRank: 5, cost: 120, icon: 'leaf' },
];
function quests(chapter) {
  return [
    { id: 'hollow', title: 'Silence the Hollow', description: 'Clear the creatures gathering around the old watchtower.', objective: 'kill', target: 3 + Math.min(chapter - 1, 3), progress: 0, rewardGold: 100, rewardXp: 180, claimed: false },
    { id: 'veilstones', title: 'What the Earth Remembers', description: 'Gather the luminous ore growing along the broken road.', objective: 'ore', target: 2 + Math.min(chapter - 1, 3), progress: 0, rewardGold: 70, rewardXp: 120, claimed: false },
    { id: 'seal', title: 'A Stitch in the Veil', description: 'Defeat three Hollow, gather two crystals, and seal the rift.', objective: 'rift', target: 1, progress: 0, rewardGold: 160, rewardXp: 260, claimed: false },
  ];
}
function initialState() {
  return {
    version: 1, realm: 'local-development',
    character: { name: 'Aelric', class: 'Riftwarden', level: 12, xp: 340, nextLevelXp: 1000, power: 56, armor: 41, maxHp: 128 },
    gold: 1240, materials: { ore: 4, wood: 5, essence: 1 },
    inventory: ['dawnblade', 'warden-coat', 'ember-sigil', 'iron-blade'].map(id => item(id)),
    equipped: { weapon: 'dawnblade', armor: 'warden-coat', trinket: 'ember-sigil' },
    quests: quests(1), skills: clone(SKILLS),
    season: { chapter: 1, contribution: 0, target: 3 },
    market: { treasury: 4000, stock: Object.fromEntries(MARKET_LISTINGS.map(l => [l.id, l.stock])) },
    economy: { rewardTreasury: 20000, sinks: 0, initialSupply: 25240, tradeFees: 0 },
    expedition: { kills: 0, ore: 0 },
    totals: { kills: 0, gathered: 0, rifts: 0, crafted: 0, sales: 0 },
    journal: [{ id: 1, text: 'You arrived at the edge of the Verdant Eclipse.', kind: 'story' }],
    nextId: 2,
  };
}
function recalculate(s) {
  const gear = Object.values(s.equipped).map(id => s.inventory.find(i => i.id === id)).filter(Boolean);
  s.character.power = 20 + (s.character.level - 12) * 2 + gear.reduce((n, i) => n + i.power, 0) + s.skills[0].rank * 4;
  s.character.armor = 12 + gear.reduce((n, i) => n + i.armor, 0) + s.skills[1].rank * 3;
  s.character.maxHp = 120 + (s.character.level - 12) * 5 + s.skills[2].rank * 8;
  s.character.nextLevelXp = 1000 + (s.character.level - 12) * 150;
}
function hydrate(raw) {
  if (!raw || raw.version !== 1 || raw.realm !== 'local-development') throw Error('Unknown save');
  const s = initialState();
  for (const key of ['gold', 'nextId']) if (!safeInt(raw[key])) throw Error('Invalid number');
  s.gold = raw.gold; s.nextId = raw.nextId;
  if (s.nextId < 2) throw Error('Invalid identifier');
  for (const k of Object.keys(s.materials)) { if (!safeInt(raw.materials?.[k])) throw Error('Invalid materials'); s.materials[k] = raw.materials[k]; }
  if (!safeInt(raw.character?.level, 60) || raw.character.level < 12 || !safeInt(raw.character.xp)) throw Error('Invalid level');
  s.character.level = raw.character.level; s.character.xp = raw.character.xp;
  if (!Array.isArray(raw.inventory) || raw.inventory.length > 2000) throw Error('Invalid inventory');
  s.inventory = raw.inventory.map(i => {
    if (!CATALOG[i.templateId] || typeof i.id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(i.id)) throw Error('Invalid item');
    return item(i.templateId, i.id);
  });
  if (new Set(s.inventory.map(i => i.id)).size !== s.inventory.length) throw Error('Duplicate items');
  for (const slot of Object.keys(s.equipped)) {
    if (raw.equipped?.[slot] === null) { s.equipped[slot] = null; continue; }
    const gear = s.inventory.find(i => i.id === raw.equipped?.[slot] && i.type === slot);
    if (!gear) throw Error('Invalid equipment');
    s.equipped[slot] = gear.id;
  }
  s.skills.forEach((skill, index) => {
    const rank = raw.skills?.[index]?.rank;
    if (raw.skills?.[index]?.id !== skill.id || !safeInt(rank, skill.maxRank) || rank < 1) throw Error('Invalid skill');
    skill.rank = rank; skill.cost = SKILLS[index].cost * rank;
  });
  if (!safeInt(raw.season?.chapter, 100000) || raw.season.chapter < 1 || !safeInt(raw.season.contribution, 3)) throw Error('Invalid chapter');
  s.season.chapter = raw.season.chapter; s.season.contribution = raw.season.contribution;
  s.quests = quests(s.season.chapter).map(q => {
    const old = raw.quests?.find(v => v.id === q.id);
    if (!old || !safeInt(old.progress, q.target) || typeof old.claimed !== 'boolean' || (old.claimed && old.progress < q.target)) throw Error('Invalid quest');
    return { ...q, progress: old.progress, claimed: old.claimed };
  });
  for (const listing of MARKET_LISTINGS) {
    if (!safeInt(raw.market?.stock?.[listing.id], listing.stock)) throw Error('Invalid stock');
    s.market.stock[listing.id] = raw.market.stock[listing.id];
  }
  if (!safeInt(raw.market?.treasury)) throw Error('Invalid treasury');
  s.market.treasury = raw.market.treasury;
  for (const k of ['rewardTreasury', 'sinks', 'tradeFees']) {
    if (!safeInt(raw.economy?.[k])) throw Error('Invalid economy'); s.economy[k] = raw.economy[k];
  }
  if (s.gold + s.market.treasury + s.economy.rewardTreasury + s.economy.sinks !== s.economy.initialSupply) throw Error('Unbalanced ledger');
  for (const k of Object.keys(s.totals)) { if (!safeInt(raw.totals?.[k])) throw Error('Invalid totals'); s.totals[k] = raw.totals[k]; }
  for (const k of ['kills', 'ore']) { if (!safeInt(raw.expedition?.[k])) throw Error('Invalid expedition'); s.expedition[k] = raw.expedition[k]; }
  if (Array.isArray(raw.journal)) s.journal = raw.journal.filter(j => safeInt(j.id) && typeof j.text === 'string' && j.text.length < 250 && /^[a-z]+$/.test(j.kind)).slice(0, 40).map(j => ({ id: j.id, text: j.text, kind: j.kind }));
  recalculate(s);
  if (s.character.xp >= s.character.nextLevelXp) throw Error('Invalid experience');
  return s;
}

export class GameStore {
  constructor(storage) {
    if (storage === undefined) { try { storage = globalThis.localStorage; } catch { storage = null; } }
    this.storage = storage; this.listeners = new Set(); this.persistenceAvailable = Boolean(storage); this.recoveredSave = false;
    this.state = initialState(); recalculate(this.state);
    try { const save = storage?.getItem(SAVE_KEY); if (save) this.state = hydrate(JSON.parse(save)); }
    catch { this.recoveredSave = true; }
  }
  getState() { return clone(this.state); }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  action(type, payload = {}) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { ok: false, message: 'Invalid action.' };
    const s = clone(this.state);
    const fail = message => ({ ok: false, message });
    const log = (text, kind = 'progress') => { s.journal.unshift({ id: s.nextId++, text, kind }); s.journal = s.journal.slice(0, 40); };
    const xp = amount => {
      s.character.xp += amount;
      while (s.character.xp >= s.character.nextLevelXp && s.character.level < 60) {
        s.character.xp -= s.character.nextLevelXp; s.character.level++; recalculate(s); log(`You reached level ${s.character.level}.`, 'level');
      }
      if (s.character.level === 60) s.character.xp = Math.min(s.character.xp, s.character.nextLevelXp - 1);
    };
    const progress = objective => s.quests.forEach(q => { if (q.objective === objective && !q.claimed) q.progress = Math.min(q.target, q.progress + 1); });
    const award = amount => { if (s.economy.rewardTreasury < amount) return false; s.economy.rewardTreasury -= amount; s.gold += amount; return true; };
    const sink = amount => { s.gold -= amount; s.economy.sinks += amount; };
    let message;
    switch (type) {
      case 'beginExpedition': s.expedition = { kills: 0, ore: 0 }; message = 'The valley awaits.'; break;
      case 'gather': {
        const resource = payload.resource;
        if (!['ore', 'wood', 'essence'].includes(resource)) return fail('Unknown resource.');
        s.materials[resource]++; s.totals.gathered++; if (resource === 'ore') s.expedition.ore++;
        progress(resource); xp(20); message = `Gathered 1 ${resource === 'ore' ? 'veilstone ore' : resource}.`; break;
      }
      case 'kill': s.totals.kills++; s.expedition.kills++; s.materials.wood++; progress('kill'); xp(45); message = 'Hollow defeated. +45 XP · +1 heartwood'; break;
      case 'rift':
        if (s.expedition.kills < 3 || s.expedition.ore < 2) return fail('Defeat 3 Hollow and gather 2 crystals before sealing the rift.');
        s.expedition = { kills: 0, ore: 0 }; s.totals.rifts++; s.materials.essence += 2;
        s.season.contribution = Math.min(s.season.target, s.season.contribution + 1);
        progress('rift'); xp(200); message = 'Rift sealed. +200 XP · +2 astral essence'; log(message, 'world'); break;
      case 'claimQuest': {
        const q = s.quests.find(q => q.id === payload.id);
        if (!q) return fail('Quest not found.');
        if (q.claimed) return fail('This reward has already been claimed.');
        if (q.progress < q.target) return fail('Complete the objective first.');
        if (!award(q.rewardGold)) return fail('The development realm’s finite quest treasury is empty.');
        q.claimed = true; xp(q.rewardXp); message = `${q.title}: +${q.rewardGold} gold · +${q.rewardXp} XP`; log(message, 'quest'); break;
      }
      case 'craft': {
        const recipe = RECIPES.find(r => r.id === payload.recipeId);
        if (!recipe) return fail('Unknown recipe.');
        if (s.inventory.length >= 2000) return fail('Your inventory is full.');
        if (s.gold < recipe.cost.gold || ['ore', 'wood', 'essence'].some(k => s.materials[k] < recipe.cost[k])) return fail('You need more materials or gold to forge this item.');
        sink(recipe.cost.gold); for (const k of ['ore', 'wood', 'essence']) s.materials[k] -= recipe.cost[k];
        s.inventory.push(item(recipe.item.templateId, `${recipe.id}-${s.nextId++}`)); s.totals.crafted++; xp(80);
        message = `${recipe.name} forged. Find it in your inventory.`; log(message, 'craft'); break;
      }
      case 'equip': {
        const gear = s.inventory.find(i => i.id === payload.id);
        if (!gear) return fail('Item not found.');
        if (s.equipped[gear.type] === gear.id) return fail('This item is already equipped.');
        s.equipped[gear.type] = gear.id; message = `${gear.name} equipped.`; break;
      }
      case 'unequip': {
        if (!Object.hasOwn(s.equipped, payload.slot)) return fail('Unknown equipment slot.');
        if (s.equipped[payload.slot] === null) return fail('That slot is already empty.');
        s.equipped[payload.slot] = null; message = 'Equipment removed. Your character is saved.'; break;
      }
      case 'upgradeSkill': {
        const skill = s.skills.find(i => i.id === payload.id);
        if (!skill) return fail('Skill not found.');
        if (skill.rank >= skill.maxRank) return fail('This skill is fully mastered.');
        if (s.gold < skill.cost) return fail('Not enough gold to train this skill.');
        sink(skill.cost); skill.rank++; skill.cost = SKILLS.find(v => v.id === skill.id).cost * skill.rank;
        message = `${skill.name} advanced to rank ${skill.rank}.`; log(message, 'skill'); break;
      }
      case 'buy': {
        const listing = MARKET_LISTINGS.find(l => l.id === payload.listingId);
        if (!listing) return fail('Listing not found.');
        if (s.market.stock[listing.id] < 1) return fail('The merchant has sold out.');
        if (s.gold < listing.price) return fail('Not enough gold.');
        if (s.inventory.length >= 2000) return fail('Your inventory is full.');
        s.gold -= listing.price; s.market.treasury += listing.price; s.market.stock[listing.id]--;
        s.inventory.push(item(listing.item.templateId, `${listing.item.templateId}-${s.nextId++}`));
        message = `${listing.item.name} purchased from the realm merchant.`; log(message, 'trade'); break;
      }
      case 'sell': {
        const gear = s.inventory.find(i => i.id === payload.itemId);
        if (!gear) return fail('Item not found.');
        if (Object.values(s.equipped).includes(gear.id)) return fail('Equip another item before selling this one.');
        if (s.market.treasury < gear.value) return fail('The merchant cannot afford this item.');
        const proceeds = gear.value;
        s.market.treasury -= gear.value; s.gold += proceeds;
        s.inventory = s.inventory.filter(i => i.id !== gear.id); s.totals.sales++;
        message = `${gear.name} sold for ${proceeds} gold.`; log(message, 'trade'); break;
      }
      case 'advanceChapter':
        if (s.season.contribution < s.season.target) return fail('Seal three rifts to bring this chapter to a close.');
        if (s.quests.some(q => !q.claimed && q.progress >= q.target && q.rewardGold <= s.economy.rewardTreasury)) return fail('Claim your completed quest rewards before entering the next chapter.');
        s.season.chapter++; s.season.contribution = 0; s.quests = quests(s.season.chapter);
        s.expedition = { kills: 0, ore: 0 };
        message = `Chapter ${s.season.chapter}: ${SEASONS[(s.season.chapter - 1) % SEASONS.length].name}. Your character and equipment endure.`;
        log(message, 'world'); break;
      default: return fail('Unknown action.');
    }
    recalculate(s);
    if (s.gold + s.market.treasury + s.economy.rewardTreasury + s.economy.sinks !== s.economy.initialSupply) throw Error('Ledger invariant failed');
    this.state = s;
    try { this.storage?.setItem(SAVE_KEY, JSON.stringify(s)); } catch { this.persistenceAvailable = false; }
    for (const fn of this.listeners) fn(this.getState());
    return { ok: true, message };
  }
}
