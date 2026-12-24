const COOLDOWN_MS = 1400;
const AFK_THRESHOLD_MS = 180000;
const AFK_TAKEOVER_CHANCE = 0.08;
const AXIS_DEADZONE = 0.25;
const WORLD = { w: 400, h: 260 };

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const buffer = document.createElement("canvas"); // kis felbontású pixelvilág
const px = buffer.getContext("2d");
const nickInput = document.getElementById("nickInput");

const params = new URLSearchParams(location.search);
if (params.has("vezerlo")) document.body.classList.add("vezerlo");
const onBot = location.protocol === "http:" && ["localhost", "127.0.0.1"].includes(location.hostname);

let isRunner = false;
const resources = { wood: 0, stone: 0, fish: 0, buildings: 0, mill: 0, farm: 0 };
let throneHolder = "Brigi";
let isNight = false;
let isProcessingQueue = false;
let activeDuel = null;
const cmdQueue = [], activeWorkers = [], bubbles = [], enemies = [], notices = [];

const throne = { x: 200, y: 138 };
const nodes = {
  tree: { x: 56, y: 62, label: "FA" },
  stone: { x: 122, y: 42, label: "KŐ" },
  build: { x: 248, y: 42, label: "ÉPÍT" },
  mill: { x: 326, y: 66, label: "MALOM" },
  fish: { x: 66, y: 218, label: "HAL" },
  farm: { x: 330, y: 214, label: "FARM" }
};
const BUILD_SPOTS = [[98, 108], [302, 108], [98, 150], [302, 150], [98, 192], [302, 192], [164, 236], [236, 236]];
const SLOTS = [
  [18, 56], [382, 56], [18, 102], [382, 102], [18, 148], [382, 148], [18, 194], [382, 194],
  [18, 240], [382, 240], [115, 244], [285, 244], [222, 244]
];
const houses = [[146, 100, "#a8453b"], [254, 100, "#3f6fa8"], [146, 188, "#6d8a3a"], [254, 188, "#8a5fa0"]];

// ---- Ruhák ----
let streamerOutfit = cleanOutfit(readStore(KEYS.streamerOutfit, STREAMER_DEFAULT));
let outfits = new Map(Object.entries(readStore(KEYS.outfits, {}) || {}));
const usedCodes = new Set(readStore(KEYS.usedCodes, []));
const nameKey = (name) => String(name || "").trim().toLowerCase() || "néző";
const isStreamer = (name) => nameKey(name) === "brigi";

const WORLD_KEY = "brigichips_world_v082";
function loadWorld() {
  const saved = readStore(WORLD_KEY, {}) || {};
  for (const key of Object.keys(resources)) {
    const value = saved.resources?.[key];
    resources[key] = Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }
  resources.buildings = Math.min(resources.buildings, BUILD_SPOTS.length);
  const holder = saved.throneHolder;
  throneHolder = typeof holder === "string" && holder.trim() ? holder.trim() : "Brigi";
}
const saveWorld = () => writeStore(WORLD_KEY, { resources, throneHolder });
loadWorld();
function outfitOf(name) {
  return isStreamer(name) ? streamerOutfit : cleanOutfit(outfits.get(nameKey(name)));
}
function setViewerOutfit(name, patch) {
  outfits.set(nameKey(name), { ...outfitOf(name), ...patch });
  writeStore(KEYS.outfits, Object.fromEntries(outfits));
}
function saveStreamerOutfit(patch) {
  streamerOutfit = cleanOutfit({ ...streamerOutfit, ...patch });
  writeStore(KEYS.streamerOutfit, streamerOutfit);
  if (onBot) {
    fetch("/api/outfit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(streamerOutfit) })
      .catch(() => {});
  }
}
window.addEventListener("storage", (e) => {
  if (e.key !== KEYS.streamerOutfit) return;
  streamerOutfit = cleanOutfit(readStore(KEYS.streamerOutfit, STREAMER_DEFAULT));
  syncGlassButtons();
});

let theme = readStore(KEYS.theme, "tel");
const THEMES = {
  tel: { ground: "#dbe8f2", spot: "#c7d9ea", path: "#c3a984", leaf: "#2f6b55", snow: true },
  erdo: { ground: "#6aa84f", spot: "#5c9845", path: "#c8a46e", leaf: "#2f7a3a" },
  sivatag: { ground: "#e0c27a", spot: "#d1b063", path: "#b88f55", leaf: "#6f8a3a" },
  lava: { ground: "#4a2b2a", spot: "#5c302a", path: "#7a5a50", leaf: "#8a4a2a" }
};
if (!THEMES[theme]) theme = "tel";
window.addEventListener("storage", (e) => {
  if (e.key !== KEYS.theme) return;
  const next = readStore(KEYS.theme, "tel");
  theme = THEMES[next] ? next : "tel";
  themeSelect.value = theme;
});

// ---- Játékosok ----
const players = new Map();
function savePlayers() { writeStore(KEYS.players, [...players.values()].map((p) => p.name).slice(-200)); }
function seatPlayer(name) {
  const key = nameKey(name);
  const player = players.get(key) || { name, slot: null };
  players.delete(key);
  players.set(key, player);
  if (player.slot === null) {
    const taken = new Set([...players.values()].map((p) => p.slot));
    let free = SLOTS.findIndex((_, i) => !taken.has(i));
    if (free === -1) {
      const oldest = [...players.values()].find((p) => p.slot !== null);
      free = oldest.slot;
      oldest.slot = null;
    }
    player.slot = free;
  }
}
function touchPlayer(name) {
  seatPlayer(name);
  savePlayers();
}
function loadPlayers() {
  players.clear();
  for (const name of readStore(KEYS.players, []) || []) if (!isStreamer(name)) seatPlayer(String(name));
}
loadPlayers();

// ---- Névsor: utolsó aktivitás és munka (mindig a tárhelyből olvasva, így a fülek nem írják felül egymást) ----
const ROSTER_KEY = "brigichips_roster_v078";
const JOBS = { fa: "Fa", "kő": "Kő", hal: "Hal", malom: "Malom", farm: "Farm", "épít": "Építés", "őr": "Őr" };
const readRoster = () => new Map(Object.entries(readStore(ROSTER_KEY, {}) || {}));
function updateRoster(name, patch) {
  const roster = readRoster(), key = nameKey(name);
  roster.set(key, { lastActiveAt: Date.now(), job: "", ...roster.get(key), ...patch });
  writeStore(ROSTER_KEY, Object.fromEntries(roster));
}
function removeFromRoster(name) {
  const roster = readRoster();
  if (roster.delete(nameKey(name))) writeStore(ROSTER_KEY, Object.fromEntries(roster));
}
const markActive = (name) => updateRoster(name, { lastActiveAt: Date.now() });
function addMissingRoster() {
  for (const [key, p] of players) if (!readRoster().has(key)) markActive(p.name);
}

// ---- XP, szint, képességfa (mindig a tárhelyből olvasva) ----
const SKILL_KEY = "brigichips_skills_v079";
const TREE = {
  gyujto: { label: "Gyűjtő", tiers: ["Fa: +1", "Kő és hal: +1", "Farm: +1 hal"] },
  epito: { label: "Építő", tiers: ["25%-kal gyorsabb építés", "35% esély: a fa megmarad", "Kétszer gyorsabb építés"] },
  harcos: { label: "Harcos", tiers: ["Párbajban +2 sebzés", "Párbajban +4 sebzés", "Védelem: 2 ellenség egyszerre"] }
};
const XP = { "!fa": 10, "!kő": 10, "!hal": 10, "!farm": 10, "!malom": 15, "!épít": 15, "!harc": 20, "!trón": 10, win: 30 };
const WOOD_SAVE_CHANCE = 0.35;
// az L. szinthez összesen 25·L·(L−1) XP kell: 50, 150, 300, 500…
const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + (4 * xp) / 25)) / 2);
const readSkills = () => new Map(Object.entries(readStore(SKILL_KEY, {}) || {}));
function skillOf(name, store = readSkills()) {
  const saved = store.get(nameKey(name)) || {};
  const xp = Math.max(0, Math.floor(Number(saved.xp)) || 0), level = levelOf(xp);
  const tree = {};
  for (const id of Object.keys(TREE)) tree[id] = Math.min(3, Math.max(0, Math.floor(Number(saved.tree?.[id])) || 0));
  const spent = Object.values(tree).reduce((a, b) => a + b, 0);
  return { xp, level, points: Math.max(0, level - 1 - spent), tree };
}
function saveSkill(name, skill) {
  const store = readSkills();
  store.set(nameKey(name), skill);
  store.set(nameKey(name), skillOf(name, store)); // a szint és a pont mindig az XP-ből következik
  writeStore(SKILL_KEY, Object.fromEntries(store));
}
function addXp(name, amount) {
  const skill = skillOf(name), xp = skill.xp + amount, newLevel = levelOf(xp);
  saveSkill(name, { ...skill, xp });
  if (newLevel <= skill.level) return;
  announce("SZINT", `${name} elérte a ${newLevel}. szintet!`);
  say(name, `${newLevel}. szint!`, true);
}
function spendPoint(name, branch) {
  const skill = skillOf(name);
  if (!Object.hasOwn(TREE, branch) || skill.points < 1 || skill.tree[branch] >= 3) return;
  skill.tree[branch] += 1;
  saveSkill(name, skill);
}

const streamerSpot = () => (isStreamer(throneHolder) ? { x: throne.x, y: throne.y - 4 } : { x: throne.x + 30, y: throne.y + 26 });
function footOf(name) {
  if (nameKey(name) === nameKey(throneHolder)) return { x: throne.x, y: throne.y - 4 };
  if (isStreamer(name)) return streamerSpot();
  const player = players.get(nameKey(name));
  if (!player || player.slot === null) return null;
  return { x: SLOTS[player.slot][0], y: SLOTS[player.slot][1] };
}

// ---- Üzenetek ----
const hideCommands = (text) => String(text).replace(/![\p{L}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim();
function announce(source, text) {
  notices.push({ text: `${source}: ${hideCommands(text)}`, ttl: 7000 });
  if (notices.length > 3) notices.shift();
}
function spawnBubble(user, text, x, y, chat) {
  const shown = hideCommands(text);
  if (!shown) return;
  bubbles.push({ user, text: shown.slice(0, 60), x, y, ttl: 4200, chat });
  if (bubbles.length > 40) bubbles.shift();
}
// Összkorlát a buborékba kerülő sima üzenetekre: csak a belépett játékosoké számít
const CHAT_WINDOW_MS = 10000, CHAT_WINDOW_MAX = 20;
let chatTimes = [];
function say(name, text, system = false) {
  const at = footOf(name);
  if (!at || !hideCommands(text)) return;
  if (!system) {
    const now = performance.now();
    chatTimes = chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
    if (chatTimes.length >= CHAT_WINDOW_MAX) return;
    chatTimes.push(now);
  }
  const old = bubbles.findIndex((b) => b.chat && nameKey(b.user) === nameKey(name));
  if (old !== -1) bubbles.splice(old, 1);
  spawnBubble(name, text, at.x, at.y - 34, true);
}

const HELP = [
  "Chat parancsok (felkiáltójellel)",
  "join – beszállás   leave – kiszállás",
  "verify + kód – öltözködés",
  "fa, kő, hal – gyűjtés",
  "malom, épít (1 fa) – építkezés",
  "farm – gazdálkodás",
  "harc – ellenség elűzése",
  "trón – trónharc",
  "skill – szint és XP",
  "alvás, nappal – napszak",
  "skin klasszikus, lovag, halasz,",
  "          varazslo, ninja, macska"
];
let helpTtl = 0;

// ---- AFK ----
let lastStreamerInputAt = Date.now(), afkCheckRolled = false, guardTakeoverActive = false;
function registerStreamerActivity() {
  lastStreamerInputAt = Date.now();
  afkCheckRolled = false;
  guardTakeoverActive = false;
}
function pollGamepad() {
  for (const pad of navigator.getGamepads ? navigator.getGamepads() : []) {
    if (pad && (pad.buttons.some((b) => b && b.pressed) || pad.axes.some((a) => Math.abs(a) > AXIS_DEADZONE))) {
      registerStreamerActivity();
    }
  }
}
window.addEventListener("gamepadconnected", registerStreamerActivity);
window.addEventListener("mousemove", registerStreamerActivity);
window.addEventListener("keydown", (e) => {
  if (!["Shift", "Control", "Alt"].includes(e.key)) registerStreamerActivity();
});

const isChipsLocked = () => {
  try { return localStorage.getItem(KEYS.lock) !== "0"; } catch { return true; }
};

// ---- Parancssor ----
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const NODE_OF = { "!fa": "tree", "!kő": "stone", "!hal": "fish", "!malom": "mill", "!farm": "farm", "!épít": "build" };
function payWood(tree) {
  if (tree.epito >= 2 && Math.random() < WOOD_SAVE_CHANCE) return;
  resources.wood -= 1;
}
const RESULT = {
  "!fa": (tree) => { const n = tree.gyujto >= 1 ? 2 : 1; resources.wood += n; return `+${n} fa`; },
  "!kő": (tree) => { const n = tree.gyujto >= 2 ? 2 : 1; resources.stone += n; return `+${n} kő`; },
  "!hal": (tree) => { const n = tree.gyujto >= 2 ? 2 : 1; resources.fish += n; return `+${n} hal`; },
  "!malom": (tree) => {
    if (resources.wood < 1) return "Nincs elég fa";
    payWood(tree); resources.mill += 1; return "Malom +1";
  },
  "!farm": (tree) => { resources.farm += 1; resources.fish += tree.gyujto >= 3 ? 2 : 1; return "Farm +1"; },
  "!épít": (tree) => {
    if (resources.buildings >= BUILD_SPOTS.length) return "Nincs több hely";
    if (resources.wood < 1) return "Nincs elég fa";
    payWood(tree); resources.buildings += 1; return "Építve!";
  }
};
function workSpeed(cmd, tree) {
  if (cmd !== "!épít" && cmd !== "!malom") return 1;
  return tree.epito >= 3 ? 0.5 : tree.epito >= 1 ? 0.75 : 1;
}
function enqueueCmd(user, cmd, earnsXp = true) {
  if (cmdQueue.length >= 30) return;
  cmdQueue.push({ user, cmd, earnsXp });
  if (!isProcessingQueue) processNextCmd();
}
async function processNextCmd() {
  const item = cmdQueue.shift();
  isProcessingQueue = Boolean(item);
  if (!item) return;
  let worker;
  try {
    const target = nodes[NODE_OF[item.cmd]];
    worker = { user: item.user, x: 150 + Math.random() * 100, y: WORLD.h + 10, tx: target.x, ty: target.y + 26 };
    activeWorkers.push(worker);
    const { tree } = skillOf(item.user), speed = workSpeed(item.cmd, tree);
    await sleep(1200 * speed);
    const result = RESULT[item.cmd](tree);
    if (!result.startsWith("Nincs")) saveWorld();
    if (item.earnsXp && !result.startsWith("Nincs")) addXp(item.user, XP[item.cmd]);
    spawnBubble(item.user, result, target.x, target.y - 6);
    await sleep(COOLDOWN_MS * speed);
  } finally {
    const index = activeWorkers.indexOf(worker);
    if (index !== -1) activeWorkers.splice(index, 1);
    processNextCmd();
  }
}

// ---- Harc ----
function spawnEnemy() {
  enemies.push({ x: -10, y: 70 + Math.random() * 150 });
  announce("RIADÓ", "Ellenség közeledik a városhoz!");
}
function triggerCombat(user, earnsXp = true) {
  if (!enemies.length) return announce("RENDSZER", "Nincs ellenség a város közelében.");
  enemies.splice(0, skillOf(user).tree.harcos >= 3 ? 2 : 1);
  if (earnsXp) addXp(user, XP["!harc"]);
  announce("HARC", `${user} visszaverte az ellenséget!`);
  spawnBubble(user, "Visszaverve!", throne.x - 50, throne.y - 20);
}
function tryThroneChallenge(user) {
  if (isChipsLocked()) return announce("RENDSZER", "A trónharc most szünetel.");
  const defender = throneHolder;
  if (nameKey(user) === nameKey(defender)) return announce("RENDSZER", `${defender} már a trónon ül.`);
  if (activeDuel) return announce("RENDSZER", `Már zajlik egy trónharc ${activeDuel.defender} ellen!`);
  activeDuel = { challenger: user, defender, challengerHp: 100, defenderHp: 100, ticks: 0 };
  addXp(user, XP["!trón"]);
  announce("ARÉNA", `${user} kihívta ${defender} játékost a trónért!`);
}
const duelBonus = (name) => Math.min(skillOf(name).tree.harcos, 2) * 2;
function updateDuel(dt) {
  if (!activeDuel) return;
  activeDuel.ticks += dt;
  if (activeDuel.ticks < 450) return;
  activeDuel.ticks -= 450;
  const roll = () => 10 + Math.random() * 13;
  let defenderDmg = roll(), challengerDmg = roll();
  // ugyanaz a tartomány mindig; védelemnél csak a kisebb ütés jut a védőnek
  if (guardTakeoverActive && defenderDmg > challengerDmg) [defenderDmg, challengerDmg] = [challengerDmg, defenderDmg];
  // a képesség a csere UTÁN adódik hozzá: az őrség nem mozgatja át egyik fél bónuszát sem
  activeDuel.defenderHp = Math.max(0, activeDuel.defenderHp - defenderDmg - duelBonus(activeDuel.challenger));
  activeDuel.challengerHp = Math.max(0, activeDuel.challengerHp - challengerDmg - duelBonus(activeDuel.defender));
  if (activeDuel.defenderHp > 0 && activeDuel.challengerHp > 0) return;
  if (activeDuel.challengerHp > activeDuel.defenderHp) {
    throneHolder = activeDuel.challenger;
    saveWorld();
    guardTakeoverActive = false;
    announce("ARÉNA", `${activeDuel.challenger} elfoglalta a trónt!`);
  } else {
    announce("ARÉNA", `${activeDuel.defender} megvédte a trónt!`);
  }
  addXp(throneHolder, XP.win);
  activeDuel = null;
}

// ---- Szemüveg-kapcsolók (?vezerlo=1) ----
const GLASS_BUTTONS = { sunBtn: "napszemuveg", glassBtn: "szemuveg" };
function syncGlassButtons() {
  for (const [id, glasses] of Object.entries(GLASS_BUTTONS)) {
    document.getElementById(id).setAttribute("aria-pressed", String(streamerOutfit.glasses === glasses));
  }
}
function toggleGlasses(glasses) {
  saveStreamerOutfit({ glasses: streamerOutfit.glasses === glasses ? "nincs" : glasses });
  syncGlassButtons();
}

// ---- Kiosztott munkák: ritkán, egyszerre egy, és csak üres sornál ----
const JOB_TICK_MS = 8000;
const lastTurn = new Map();
let turn = 0;
function canWork(job) {
  if (job === "malom") return resources.wood >= 1;
  if (job === "épít") return resources.wood >= 1 && resources.buildings < BUILD_SPOTS.length;
  return true;
}
function jobTick() {
  const roster = readRoster();
  const assigned = [...players]
    .map(([key, p]) => ({ key, name: p.name, job: roster.get(key)?.job }))
    .filter((w) => Object.hasOwn(JOBS, w.job))
    .sort((a, b) => (lastTurn.get(a.key) || 0) - (lastTurn.get(b.key) || 0));
  const guard = assigned.find((w) => w.job === "őr");
  if (guard && enemies.length) {
    lastTurn.set(guard.key, ++turn);
    triggerCombat(guard.name, false);
  }
  if (isProcessingQueue || cmdQueue.length) return; // a chat parancsai elsőbbséget kapnak
  const next = assigned.find((w) => w.job !== "őr" && canWork(w.job));
  if (!next) return;
  lastTurn.set(next.key, ++turn);
  enqueueCmd(next.name, "!" + next.job, false); // magától végzett munka nem ad XP-t
}

// ---- Chat ----
function handleChatMessage(user, text, fromStreamer = false, remote = false) {
  if (!isRunner) return;
  let name = String(user || "Néző").trim() || "Néző";
  if (fromStreamer) name = "Brigi";
  else if (remote && isStreamer(name)) name += "_";
  const clean = String(text || "").trim();
  if (!clean) return;
  const [first, arg = ""] = clean.split(/\s+/);
  const cmd = first.toLowerCase().normalize("NFC");
  const joined = isStreamer(name) || players.has(nameKey(name));
  if (joined) {
    if (!isStreamer(name)) { touchPlayer(name); markActive(name); }
    if (!clean.startsWith("!")) say(name, clean);
  }
  const work = { "!ko": "!kő", "!epit": "!épít" }[cmd] || cmd;
  if (NODE_OF[work]) enqueueCmd(name, work);
  else if (cmd === "!join") {
    if (!joined) { touchPlayer(name); markActive(name); say(name, "Itt vagyok!", true); }
  } else if (cmd === "!leave") {
    if (players.delete(nameKey(name))) { savePlayers(); removeFromRoster(name); }
  } else if (cmd === "!verify") {
    const code = arg.toUpperCase();
    const outfit = decodeOutfit(code);
    if (isStreamer(name)) return;
    if (!outfit) return announce("RENDSZER", `${name}: ez a kód nem érvényes.`);
    if (usedCodes.has(code)) return announce("RENDSZER", `${name}: ezt a kódot már felhasználták.`);
    usedCodes.add(code);
    writeStore(KEYS.usedCodes, [...usedCodes]);
    touchPlayer(name);
    markActive(name);
    setViewerOutfit(name, outfit);
    say(name, "Ellenőrizve ✔", true);
  } else if (cmd === "!skin") {
    const id = arg.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const skin = SKINS.find((s) => s.id === id && !s.xmas);
    if (skin && !isStreamer(name)) setViewerOutfit(name, { skin: skin.id });
  } else if (cmd === "!parancs" || cmd === "!parancsok") helpTtl = 15000;
  else if (cmd === "!harc") triggerCombat(name);
  else if (cmd === "!skill") {
    const s = skillOf(name);
    const info = `${s.level}. szint · ${s.xp} XP · ${s.points} pont`;
    if (footOf(name)) say(name, info, true);
    else announce("SKILL", `${name}: ${info}`);
  }
  else if (cmd === "!alvás" || cmd === "!alvas") { isNight = true; announce("VÁROS", "Este lett, a város aludni tér."); }
  else if (cmd === "!nappal") isNight = false;
  else if (cmd === "!trón" || cmd === "!tron") tryThroneChallenge(name);
}

// ---- Vezérlők (?vezerlo=1) ----
const on = (id, event, fn) => document.getElementById(id).addEventListener(event, fn);
const ACTIONS = {
  faBtn: "!fa", koBtn: "!kő", halBtn: "!hal", epitBtn: "!épít", harcBtn: "!harc", tronBtn: "!trón", enemyBtn: null
};
const channel = "BroadcastChannel" in window ? new BroadcastChannel("brigichips-arena") : null;
function runAction(id, name) {
  if (!isRunner || !Object.hasOwn(ACTIONS, id)) return;
  if (ACTIONS[id]) handleChatMessage(name, ACTIONS[id]);
  else spawnEnemy();
}
channel?.addEventListener("message", (e) => runAction(e.data?.id, String(e.data?.name || "")));
for (const id of Object.keys(ACTIONS)) {
  on(id, "click", () => {
    if (isRunner) runAction(id, nickInput.value);
    else channel?.postMessage({ id, name: nickInput.value });
  });
}
for (const [id, glasses] of Object.entries(GLASS_BUTTONS)) on(id, "click", () => toggleGlasses(glasses));
syncGlassButtons();
const themeSelect = document.getElementById("themeSelect");
themeSelect.value = theme;
on("themeSelect", "change", () => { theme = themeSelect.value; writeStore(KEYS.theme, theme); });
const loginBtn = document.getElementById("loginBtn");
const loggedIn = () => readStore(KEYS.streamerLogin, false) === true;
const renderLogin = () => { loginBtn.textContent = loggedIn() ? "Streamer: bejelentkezve ✔" : "Streamer bejelentkezés"; };
on("loginBtn", "click", () => { writeStore(KEYS.streamerLogin, !loggedIn()); renderLogin(); });
renderLogin();

const lockBtn = document.getElementById("lockBtn");
function renderLock() {
  const locked = isChipsLocked();
  lockBtn.textContent = locked ? "🔒 Trónharc: zárva" : "🔓 Trónharc: nyitva";
  lockBtn.setAttribute("aria-pressed", String(locked));
}
on("lockBtn", "click", () => {
  try { localStorage.setItem(KEYS.lock, isChipsLocked() ? "0" : "1"); } catch {}
  renderLock();
});
window.addEventListener("storage", (e) => {
  if (e.key === KEYS.lock || e.key === null) renderLock();
});
renderLock();

// ---- Játékoslista (?vezerlo=1) ----
const IDLE_HIGHLIGHT_MS = 120000;
const rosterPanel = document.getElementById("rosterPanel");
const rosterList = document.getElementById("rosterList");
const rosterRows = new Map();

function rosterRow(key, name) {
  const row = document.createElement("div"), label = document.createElement("span"),
    idle = document.createElement("small"), select = document.createElement("select");
  row.className = "roster-row";
  label.textContent = hideCommands(name);
  select.setAttribute("aria-label", "Munka: " + label.textContent);
  select.add(new Option("–", ""));
  for (const [value, text] of Object.entries(JOBS)) select.add(new Option(text, value));
  select.addEventListener("change", () => {
    updateRoster(name, { job: select.value });
    select.blur();
    renderRoster();
  });
  row.append(label, idle, select);
  return { row, idle, select };
}

function renderRoster() {
  if (!params.has("vezerlo")) return;
  if (!isRunner) loadPlayers();
  document.getElementById("rosterCount").textContent = String(players.size);
  // nyitott választó alatt nem rendezünk át
  if (!rosterPanel.open || rosterList.contains(document.activeElement)) return;
  const roster = readRoster(), now = Date.now();
  const list = [...players]
    .map(([key, p]) => ({ key, name: p.name, ...roster.get(key) }))
    .sort((a, b) => (a.lastActiveAt || 0) - (b.lastActiveAt || 0));
  for (const [key, item] of rosterRows) {
    if (!players.has(key)) { item.row.remove(); rosterRows.delete(key); }
  }
  for (const p of list) {
    if (!rosterRows.has(p.key)) rosterRows.set(p.key, rosterRow(p.key, p.name));
    const item = rosterRows.get(p.key);
    const idleMs = Math.max(0, now - (p.lastActiveAt || now));
    const seconds = Math.floor(idleMs / 1000);
    item.idle.textContent = seconds < 60 ? `${seconds} mp` : `${Math.floor(seconds / 60)} perc`;
    item.row.classList.toggle("idle", idleMs > IDLE_HIGHLIGHT_MS);
    item.select.value = p.job || "";
    rosterList.appendChild(item.row);
  }
}
rosterPanel.addEventListener("toggle", renderRoster);
setInterval(renderRoster, 1000);
renderRoster();

// ---- Képességfa (?vezerlo=1) ----
const skillPanel = document.getElementById("skillPanel");
const skillPlayer = document.getElementById("skillPlayer");
const skillInfo = document.getElementById("skillInfo");
const skillTree = document.getElementById("skillTree");
let skillShown = "";

const skillBranches = Object.entries(TREE).map(([id, branch]) => {
  const box = document.createElement("div"), head = document.createElement("div"),
    title = document.createElement("strong"), button = document.createElement("button"),
    list = document.createElement("ol");
  box.className = "skill-branch";
  title.textContent = branch.label;
  button.type = "button";
  button.textContent = "+1";
  button.setAttribute("aria-label", `${branch.label}: következő szint`);
  button.addEventListener("click", () => { spendPoint(skillPlayer.value, id); renderSkills(); });
  const items = branch.tiers.map((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    list.appendChild(li);
    return li;
  });
  head.append(title, button);
  box.append(head, list);
  skillTree.appendChild(box);
  return { id, button, items };
});

function renderSkills() {
  if (!params.has("vezerlo") || !skillPanel.open) return;
  if (!isRunner) loadPlayers();
  const known = new Map();
  for (const name of ["Brigi", ...[...players.values()].map((p) => p.name), ...readSkills().keys()]) {
    if (!known.has(nameKey(name))) known.set(nameKey(name), name);
  }
  // csak változáskor építjük újra, hogy a nyitott lista ne ugráljon
  const signature = [...known.values()].join("\n");
  if (signature !== skillShown) {
    const selected = skillPlayer.value;
    skillPlayer.replaceChildren(...[...known].map(([key, name]) => new Option(hideCommands(name), key)));
    if (known.has(selected)) skillPlayer.value = selected;
    skillShown = signature;
  }
  const s = skillOf(skillPlayer.value);
  skillInfo.textContent = `${s.level}. szint · ${s.xp} XP · ${s.points} elkölthető pont`;
  for (const { id, button, items } of skillBranches) {
    items.forEach((li, i) => li.classList.toggle("owned", i < s.tree[id]));
    button.disabled = s.points < 1 || s.tree[id] >= 3;
  }
}
skillPanel.addEventListener("toggle", renderSkills);
skillPlayer.addEventListener("change", renderSkills);
setInterval(renderSkills, 1000);
renderSkills();

// ---- Bot-híd ----
function connectBot() {
  const ws = new WebSocket(`ws://${location.host}/ws`);
  ws.addEventListener("message", (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === "outfit") {
        streamerOutfit = cleanOutfit(msg.outfit);
        writeStore(KEYS.streamerOutfit, streamerOutfit);
        syncGlassButtons();
      } else handleChatMessage(String(msg.user), String(msg.text), msg.streamer === true, true);
    } catch { /* hibás üzenet */ }
  });
  ws.addEventListener("close", () => setTimeout(connectBot, 3000));
}
// ---- Közvetlen Twitch chat (csak ha nem a helyi bot szolgálja ki az oldalt) ----
const CHAT_COMMANDS = new Set(["!fa", "!kő", "!ko", "!hal", "!malom", "!farm", "!épít", "!epit", "!harc",
  "!alvás", "!alvas", "!nappal", "!trón", "!tron", "!skill", "!skin", "!join", "!leave", "!parancs", "!parancsok", "!verify"]);
const COOLDOWNS = { command: 2000, verify: 10000, chat: 1500 };
const lastSeen = { command: new Map(), verify: new Map(), chat: new Map() };

function allowMessage(login, text) {
  const first = text.split(/\s+/)[0].toLowerCase().normalize("NFC");
  const kind = first === "!verify" ? "verify" : CHAT_COMMANDS.has(first) ? "command" : "chat";
  const table = lastSeen[kind], now = performance.now();
  if (table.has(login) && now - table.get(login) < COOLDOWNS[kind]) return false;
  if (table.size > 5000) table.clear();
  table.set(login, now);
  return true;
}

function parsePrivmsg(line) {
  const match = /^(?:@(\S+) )?:([^!\s]+)![^\s]+ PRIVMSG #\S+ :(.*)$/.exec(line);
  if (!match) return null;
  const [, rawTags = "", prefixLogin, rawText] = match;
  const tags = Object.fromEntries(rawTags.split(";").map((part) => {
    const at = part.indexOf("=");
    return at < 0 ? [part, ""] : [part.slice(0, at), part.slice(at + 1)];
  }));
  const login = (tags.login || prefixLogin).toLowerCase();
  // /me üzenet burkolója és a láthatatlan ismétlés-jelölő eltávolítása
  const text = rawText.replace(/^\u0001ACTION |\u0001$/g, "").replace(/\u{E0000}/gu, "").trim();
  return { login, name: tags["display-name"] || login, streamer: /(^|,)broadcaster\//.test(tags.badges || ""), text };
}

let retryDelay = 1000;
function connectTwitch() {
  const ws = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
  ws.addEventListener("open", () => {
    ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
    ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 90000)}`);
    ws.send(`JOIN #${TWITCH_CHANNEL}`);
  });
  ws.addEventListener("message", (e) => {
    for (const line of String(e.data).split("\r\n")) {
      if (line.startsWith("PING")) ws.send(line.replace("PING", "PONG"));
      else if (/^(:\S+ )?RECONNECT\b/.test(line)) ws.close();
      else if (/^:\S+ 001 /.test(line)) retryDelay = 1000;
      else {
        const msg = parsePrivmsg(line);
        if (!msg || !msg.text || IGNORE_USERS.includes(msg.login) || !allowMessage(msg.login, msg.text)) continue;
        handleChatMessage(msg.name, msg.text, msg.streamer, true);
      }
    }
  });
  // hibánál is "close" következik, ezért csak itt indul újra (egyetlen kapcsolat él)
  ws.addEventListener("close", () => {
    setTimeout(connectTwitch, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  });
}


// ---- Rajzolás ----
const rect = (x, y, w, h, color) => { px.fillStyle = color; px.fillRect(Math.round(x), Math.round(y), w, h); };
const noise = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };

function drawTree(x, y, t) {
  rect(x - 7, y - 1, 14, 3, "rgba(0,0,0,0.2)");
  rect(x - 2, y - 8, 4, 9, "#7a4a26");
  [[18, -12], [14, -19], [10, -26], [6, -31]].forEach(([w, dy]) => {
    rect(x - w / 2 - 1, y + dy - 1, w + 2, 9, "#1d3a30");
    rect(x - w / 2, y + dy, w, 7, t.leaf);
    if (t.snow) rect(x - w / 2, y + dy, w, 2, "#f6fbff");
  });
}
function drawHouse(x, y, roof, t) {
  rect(x - 17, y - 1, 34, 3, "rgba(0,0,0,0.2)");
  rect(x - 15, y - 18, 30, 19, "#4a2c1d");
  rect(x - 14, y - 17, 28, 17, "#c98f58");
  for (let i = -14; i < 14; i += 7) rect(x + i, y - 17, 1, 17, "#a8703f");
  for (let i = 0; i < 9; i++) rect(x - 19 + i * 2, y - 18 - i, 38 - i * 4, 2, i % 2 ? roof : "#4a2c1d");
  if (t.snow) rect(x - 5, y - 28, 10, 3, "#f6fbff");
  rect(x - 4, y - 10, 8, 10, "#6b4126");
  rect(x + 1, y - 5, 1, 2, "#ffd23f");
  for (const wx of [-12, 6]) {
    rect(x + wx, y - 13, 7, 7, "#4a2c1d");
    rect(x + wx + 1, y - 12, 5, 5, isNight ? "#ffd86b" : "#9fd4f0");
    rect(x + wx + 3, y - 12, 1, 5, "#4a2c1d");
  }
}
function drawNode(key, n, time) {
  const { x, y } = n;
  const t = THEMES[theme];
  if (key === "tree") { drawTree(x - 9, y + 8, t); drawTree(x + 9, y + 12, t); }
  if (key === "stone") {
    [[-12, 2, 14, 9], [0, -3, 12, 13], [9, 4, 9, 7]].forEach(([dx, dy, w, h]) => {
      rect(x + dx - 1, y + dy - 1, w + 2, h + 2, "#3d4250"); rect(x + dx, y + dy, w, h, "#8b93a5"); rect(x + dx + 2, y + dy + 1, w - 6, 2, "#c3cadb");
    });
  }
  if (key === "fish") {
    rect(x - 24, y - 6, 48, 22, "#2e6aa0"); rect(x - 20, y - 10, 40, 30, "#2e6aa0"); rect(x - 19, y - 7, 38, 24, "#4f9bd1");
    const s = Math.floor(time / 500) % 2;
    rect(x - 10 + s * 2, y - 1, 7, 1, "#bfe4fa"); rect(x + 4 - s * 2, y + 9, 8, 1, "#bfe4fa"); rect(x + 3, y + 2, 6, 3, "#f08a3c");
  }
  if (key === "mill") {
    rect(x - 9, y - 14, 18, 28, "#4a2c1d"); rect(x - 8, y - 13, 16, 26, "#d9c3a0"); rect(x - 11, y - 19, 22, 6, "#a8453b"); rect(x - 3, y + 4, 6, 9, "#6b4126");
    px.save(); px.translate(x, y - 12); px.rotate(time / 1400);
    for (let i = 0; i < 4; i++) { px.rotate(Math.PI / 2); rect(-1, 0, 2, 19, "#6b4126"); rect(1, 5, 5, 13, "#f0e6d2"); }
    px.restore();
  }
  if (key === "farm") {
    rect(x - 24, y - 12, 48, 30, "#6e4527");
    for (let row = 0; row < 3; row++) for (let col = 0; col < 6; col++) {
      rect(x - 21 + col * 8, y - 8 + row * 10, 3, 4, "#4f9a3f"); rect(x - 20 + col * 8, y - 10 + row * 10, 1, 2, row === 1 ? "#e2623b" : "#f0c23b");
    }
  }
  if (key === "build") {
    rect(x - 16, y + 2, 32, 10, "#4a2c1d");
    for (let i = 0; i < 3; i++) rect(x - 15, y + 3 + i * 3, 30, 2, "#c98f58");
    rect(x - 2, y - 12, 3, 14, "#6b4126"); rect(x - 7, y - 14, 13, 6, "#8b93a5");
  }
}

function drawWorld(time, dt) {
  const t = THEMES[theme];
  const scale = Math.max(1, Math.min(canvas.width / WORLD.w, canvas.height / WORLD.h));
  buffer.width = Math.ceil(canvas.width / scale);
  buffer.height = Math.ceil(canvas.height / scale);
  const ox = Math.floor((buffer.width - WORLD.w) / 2), oy = Math.floor((buffer.height - WORLD.h) / 2);
  rect(0, 0, buffer.width, buffer.height, t.ground);
  for (let gx = -Math.ceil(ox / 8) * 8; gx < buffer.width - ox; gx += 8) {
    for (let gy = -Math.ceil(oy / 8) * 8; gy < buffer.height - oy; gy += 8) {
      const n = noise(gx, gy);
      if (n > 0.72) rect(gx + ox + 2, gy + oy + 3, 3, 1, t.spot);
      if (n > 0.93) rect(gx + ox + 3, gy + oy + 1, 1, 3, t.spot);
      if (!t.snow && n < 0.025) rect(gx + ox + 4, gy + oy + 4, 2, 2, "#f7e26b");
    }
  }
  px.save();
  px.translate(ox, oy);
  // utak és tér
  rect(56, 132, 288, 12, t.path); rect(194, 42, 12, 218, t.path); rect(166, 112, 68, 52, t.path); rect(122, 62, 154, 8, t.path);
  // erdősáv
  for (let x = -ox; x < WORLD.w + ox; x += 26) drawTree(x + noise(x, 1) * 8, 14 + noise(x, 2) * 6, t);

  const things = []; // alulról felfelé rajzolva
  const add = (y, fn) => things.push({ y, fn });
  for (const [key, n] of Object.entries(nodes)) add(n.y + 12, () => drawNode(key, n, time));
  for (const [x, y, roof] of houses) add(y, () => drawHouse(x, y, roof, t));
  BUILD_SPOTS.slice(0, resources.buildings).forEach(([x, y], i) => add(y, () => {
    drawHouse(x, y, ["#a8453b", "#3f6fa8", "#6d8a3a"][i % 3], t);
  }));
  // trón
  add(throne.y - 6, () => {
    rect(throne.x - 13, throne.y - 30, 26, 30, "#5a3a12"); rect(throne.x - 11, throne.y - 28, 22, 26, isChipsLocked() ? "#a8323a" : "#e3b341");
    rect(throne.x - 8, throne.y - 24, 16, 18, "#8c2f39"); rect(throne.x - 17, throne.y - 4, 34, 7, "#9aa0ae");
  });
  // karácsonyfa
  if (t.snow) add(212, () => {
    drawTree(172, 214, t);
    [[168, 205], [176, 199], [170, 193], [174, 188]].forEach(([x, y], i) => rect(x, y, 2, 2, (Math.floor(time / 400) + i) % 2 ? "#ff4d5a" : "#ffd23f"));
    rect(171, 179, 3, 3, "#ffd23f");
  });
  for (const [key, p] of players) {
    if (p.slot === null || key === nameKey(throneHolder)) continue;
    const [x, y] = SLOTS[p.slot];
    add(y, () => drawCharacter(px, x, y, outfitOf(p.name)));
  }
  const holder = { x: throne.x, y: throne.y - 4 };
  if (!isStreamer(throneHolder)) add(holder.y, () => drawCharacter(px, holder.x, holder.y, outfitOf(throneHolder)));
  const me = streamerSpot();
  add(me.y, () => drawCharacter(px, me.x, me.y, streamerOutfit));
  for (const w of activeWorkers) {
    const dx = w.tx - w.x, dy = w.ty - w.y, moving = Math.hypot(dx, dy) > 1.5;
    const k = 1 - Math.pow(0.996, dt);
    w.x += dx * k; w.y += dy * k;
    const face = !moving ? 2 : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2);
    add(w.y, () => drawCharacter(px, w.x, w.y, outfitOf(w.user), face, moving ? (Math.floor(time / 140) % 2 ? 1 : -1) : 0));
  }
  for (const e of enemies) add(e.y, () => {
    const b = Math.floor(time / 250) % 2;
    rect(e.x - 8, e.y - 9 + b, 16, 10 - b, "#2f5a2a"); rect(e.x - 7, e.y - 10 + b, 14, 10 - b, "#7ad151");
    rect(e.x - 4, e.y - 6 + b, 2, 3, "#14240f"); rect(e.x + 2, e.y - 6 + b, 2, 3, "#14240f");
  });
  things.sort((a, b) => a.y - b.y).forEach((thing) => thing.fn());
  px.restore();

  if (isNight) {
    rect(0, 0, buffer.width, buffer.height, "rgba(10, 18, 55, 0.5)");
    for (const [x, y] of houses) { rect(x + ox - 11, y + oy - 12, 5, 5, "#ffd86b"); rect(x + ox + 7, y + oy - 12, 5, 5, "#ffd86b"); }
  }
  if (t.snow) for (let i = 0; i < 90; i++) {
    const y = (noise(i, 5) * buffer.height + time * (0.008 + noise(i, 7) * 0.012)) % buffer.height;
    const x = noise(i, 9) * buffer.width + Math.sin(time / 900 + i) * 4;
    rect(x, y, noise(i, 3) > 0.8 ? 2 : 1, 1, "#ffffff");
  }

  const view = { s: scale, x: canvas.width / 2 - (buffer.width / 2) * scale, y: canvas.height / 2 - (buffer.height / 2) * scale };
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(buffer, view.x, view.y, buffer.width * scale, buffer.height * scale);
  return { sx: (x) => view.x + (x + ox) * scale, sy: (y) => view.y + (y + oy) * scale, s: scale };
}

function plate(text, x, y, size, color = "#4a2c1d", bg = "#f6e3b4") {
  ctx.font = `bold ${size}px "Trebuchet MS", system-ui`;
  const w = Math.min(canvas.width - 8, ctx.measureText(text).width + size);
  const left = Math.max(4, Math.min(canvas.width - w - 4, x - w / 2));
  const h = size * 1.6;
  ctx.fillStyle = "#6b3f1f"; ctx.fillRect(left - 2, y - h - 2, w + 4, h + 4);
  ctx.fillStyle = bg; ctx.fillRect(left, y - h, w, h);
  ctx.fillStyle = color; ctx.textAlign = "center";
  ctx.fillText(text, left + w / 2, y - h * 0.3, w - 6);
}

function drawLabels(view, dt) {
  const size = Math.max(10, Math.min(22, view.s * 4));
  const name = (text, x, y) => plate(text, view.sx(x), view.sy(y) + size * 1.8, size);
  for (const n of Object.values(nodes)) plate(n.label, view.sx(n.x), view.sy(n.y + 22) + size, size * 0.8);
  for (const [key, p] of players) if (p.slot !== null && key !== nameKey(throneHolder)) name(p.name, ...SLOTS[p.slot]);
  for (const w of activeWorkers) name(w.user, w.x, w.y);
  plate(`👑 ${throneHolder}`, view.sx(throne.x), view.sy(throne.y - 36), size);
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    b.ttl -= dt;
    if (b.ttl <= 0) { bubbles.splice(i, 1); continue; }
    ctx.globalAlpha = Math.min(1, b.ttl / 900);
    plate(`${b.user}: ${b.text}`, view.sx(b.x), view.sy(b.y), size, "#2a1b1a", "#fffaf0");
    ctx.globalAlpha = 1;
  }
}

function drawHud(dt) {
  const size = Math.max(12, Math.min(20, canvas.width / 80));
  ctx.textAlign = "left";
  const line = (text, y) => {
    ctx.font = `bold ${size}px "Trebuchet MS", system-ui`;
    const w = Math.min(canvas.width - 20, ctx.measureText(text).width + 16);
    plate(text, 12 + w / 2, y, size);
  };
  line(`🪵 ${resources.wood}  🪨 ${resources.stone}  🐟 ${resources.fish}  🏠 ${resources.buildings}  ${isNight ? "🌙" : "☀️"}`, size * 1.6 + 10);
  if (activeDuel) line(`⚔️ ${activeDuel.challenger} ${Math.ceil(activeDuel.challengerHp)} – ${Math.ceil(activeDuel.defenderHp)} ${activeDuel.defender}`, size * 3.6 + 14);
  for (let i = notices.length - 1; i >= 0; i--) {
    notices[i].ttl -= dt;
    if (notices[i].ttl <= 0) notices.splice(i, 1);
  }
  notices.forEach((n, i) => line(n.text, canvas.height - 10 - (notices.length - 1 - i) * (size * 1.9)));
  if (helpTtl > 0) {
    helpTtl -= dt;
    const fs = Math.max(11, Math.min(20, canvas.width / 70)), lh = fs * 1.45;
    ctx.font = `bold ${fs}px "Trebuchet MS", system-ui`;
    const w = Math.min(canvas.width - 16, Math.max(...HELP.map((t) => ctx.measureText(t).width)) + 24);
    const h = HELP.length * lh + 16, x = canvas.width - w - 8, y = canvas.height - h - 8;
    ctx.fillStyle = "#6b3f1f"; ctx.fillRect(x - 3, y - 3, w + 6, h + 6);
    ctx.fillStyle = "#f6e3b4"; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#4a2c1d"; ctx.textAlign = "left";
    HELP.forEach((t, i) => ctx.fillText(t, x + 12, y + 8 + lh * (i + 0.7), w - 24));
  }
}

let lastFrame = performance.now();
function loop(now) {
  const dt = Math.max(0, Math.min(100, now - lastFrame));
  lastFrame = now;
  if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
  }
  pollGamepad();
  if (Date.now() - lastStreamerInputAt >= AFK_THRESHOLD_MS && !afkCheckRolled && isStreamer(throneHolder)) {
    afkCheckRolled = true;
    guardTakeoverActive = Math.random() < AFK_TAKEOVER_CHANCE;
  }
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    const k = 1 - Math.pow(0.99976, dt);
    e.x += (throne.x - e.x) * k;
    e.y += (throne.y - e.y) * k;
    if (Math.hypot(throne.x - e.x, throne.y - e.y) < 30) {
      enemies.splice(i, 1);
      announce("RIADÓ", "Az ellenség megütötte a várost!");
    }
  }
  updateDuel(dt);
  if (canvas.width && canvas.height) {
    const view = drawWorld(now, dt);
    drawLabels(view, dt);
    drawHud(dt);
  }
  requestAnimationFrame(loop);
}

const standbyBanner = document.getElementById("standbyBanner");
if (!params.has("vezerlo")) standbyBanner.textContent = "A játék egy másik fülön fut.";
function reloadSharedState() {
  loadWorld();
  loadPlayers();
  outfits = new Map(Object.entries(readStore(KEYS.outfits, {}) || {}));
  usedCodes.clear();
  for (const code of readStore(KEYS.usedCodes, []) || []) usedCodes.add(code);
  streamerOutfit = cleanOutfit(readStore(KEYS.streamerOutfit, STREAMER_DEFAULT));
  syncGlassButtons();
  const savedTheme = readStore(KEYS.theme, "tel");
  theme = THEMES[savedTheme] ? savedTheme : "tel";
  themeSelect.value = theme;
}
function startRunner() {
  if (isRunner) return;
  reloadSharedState();
  isRunner = true;
  standbyBanner.hidden = true;
  addMissingRoster();
  if (onBot) connectBot();
  else connectTwitch();
  setInterval(jobTick, JOB_TICK_MS);
  lastStreamerInputAt = Date.now();
  lastFrame = performance.now();
  requestAnimationFrame(loop);
}
function holdRunnerLock() {
  startRunner();
  return new Promise(() => {});
}
if (navigator.locks) {
  const LOCK_NAME = "brigichips-arena-runner";
  navigator.locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => {
    if (lock) return holdRunnerLock();
    standbyBanner.hidden = false;
    navigator.locks.request(LOCK_NAME, holdRunnerLock).catch(() => {});
  }).catch(startRunner);
} else startRunner();
