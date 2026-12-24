// Közös a játéknak és az öltözőnek: ruhatár, pixelfigura, egyszer használatos kód
// Twitch: a nyilvános oldal névtelenül, csak olvasásra csatlakozik (nincs token)
const TWITCH_CHANNEL = "brigichips";
const IGNORE_USERS = ["bgm965"];

const KEYS = {
  streamerLogin: "brigichips_streamer_v070",
  streamerOutfit: "brigichips_streamer_outfit_v070",
  outfits: "brigichips_outfits_v070",
  usedCodes: "brigichips_used_codes_v070",
  lock: "brigichips_chips_locked_v060",
  players: "brigichips_players_v063",
  theme: "brigichips_theme_v070"
};

function readStore(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
  catch { return fallback; }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* tárhely tiltva */ }
}

// A sorrend a kód része: új elemet csak a lista végére szabad tenni
const SKINS = [
  { id: "klasszikus", label: "Klasszikus", shirt: "#3f7fd1", hair: "#6b3f22" },
  { id: "lovag", label: "Lovag", shirt: "#9aa4b2", hair: "#4a3020", hat: "sisak" },
  { id: "halasz", label: "Halász", shirt: "#2e9c84", hair: "#8a5a2b", hat: "kalap" },
  { id: "varazslo", label: "Varázsló", shirt: "#7a4fd0", hair: "#d8d8e0", hat: "csucsos" },
  { id: "ninja", label: "Ninja", shirt: "#2b2f38", hair: "#1c1c22", hat: "kendo" },
  { id: "macska", label: "Macska", shirt: "#e08a35", hair: "#b35f1e", hat: "fulek" },
  { id: "mikulas", label: "Mikulás", shirt: "#c92f36", hair: "#f2f2f2", hat: "mikulas", trim: "#ffffff", beard: true, xmas: true },
  { id: "mano", label: "Manó", shirt: "#2f9a4a", hair: "#a8561f", hat: "mano", trim: "#d8333a", xmas: true },
  { id: "renszarvas", label: "Rénszarvas", shirt: "#8a5a34", hair: "#5a3820", hat: "agancs", nose: "#e23b3b", xmas: true },
  { id: "hoember", label: "Hóember", shirt: "#eef4fb", hair: "#eef4fb", skinColor: "#f7fbff", hat: "cilinder", trim: "#d8333a", nose: "#ef8a2b", xmas: true },
  { id: "karacsonyfa", label: "Karácsonyfa", shirt: "#1f7a3d", hair: "#1f7a3d", hat: "fa", trim: "#ffd23f", xmas: true },
  { id: "mezes", label: "Mézeskalács", shirt: "#b9712f", hair: "#8d4f1d", skinColor: "#c9853f", trim: "#ffffff", xmas: true }
];
const GLASSES = [
  { id: "nincs", label: "Nincs" },
  { id: "szemuveg", label: "Szemüveg" },
  { id: "napszemuveg", label: "Napszemüveg" }
];
const PANTS = [
  { id: "farmer", label: "Farmer", color: "#33548a" },
  { id: "piros", label: "Piros", color: "#a8323a" },
  { id: "zold", label: "Zöld", color: "#2f6b45" },
  { id: "fekete", label: "Fekete", color: "#26262e" },
  { id: "barna", label: "Barna", color: "#6e4a2c" },
  { id: "kockas", label: "Kockás", color: "#8c2f39", check: "#e9d8a6" }
];
const byId = (list, id) => list.find((item) => item.id === id) || list[0];

function cleanOutfit(o) {
  const src = o || {};
  return {
    skin: byId(SKINS, src.skin).id,
    glasses: byId(GLASSES, src.glasses).id,
    pants: byId(PANTS, src.pants).id,
    headphones: src.headphones === true,
    tiara: src.tiara === true
  };
}
const STREAMER_DEFAULT = { skin: "klasszikus", tiara: true, headphones: false };

// ---- 16 karakteres kód: ruha + véletlen + ellenőrző ----
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const checksum = (values, salt) =>
  values.reduce((sum, v, i) => (sum * 7 + v * (i + salt) + salt) % 1021, salt) % 32;

function encodeOutfit(outfit) {
  const o = cleanOutfit(outfit);
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(11)), (b) => b % 32);
  const data = [
    SKINS.findIndex((s) => s.id === o.skin),
    GLASSES.findIndex((s) => s.id === o.glasses),
    PANTS.findIndex((s) => s.id === o.pants)
  ].map((v, i) => (v + rnd[i]) % 32);
  const body = [...data, ...rnd];
  return [...body, checksum(body, 3), checksum(body, 11)].map((v) => ALPHABET[v]).join("");
}
function decodeOutfit(code) {
  const values = [...String(code || "").toUpperCase()].map((c) => ALPHABET.indexOf(c));
  if (values.length !== 16 || values.includes(-1)) return null;
  const body = values.slice(0, 14);
  if (values[14] !== checksum(body, 3) || values[15] !== checksum(body, 11)) return null;
  const [s, g, p] = [0, 1, 2].map((i) => (body[i] - body[i + 3] + 32) % 32);
  if (!SKINS[s] || !GLASSES[g] || !PANTS[p]) return null;
  return { skin: SKINS[s].id, glasses: GLASSES[g].id, pants: PANTS[p].id };
}

// ---- Pixelfigura: 16x24-es rács, (x, y) a talp közepe. dir: 0 elöl, 1 jobbra, 2 hátul, 3 balra ----
function drawCharacter(ctx, x, y, outfit, dir = 0, step = 0) {
  const o = cleanOutfit(outfit);
  const skin = byId(SKINS, o.skin);
  const pants = byId(PANTS, o.pants);
  const face = skin.skinColor || "#f1c39a";
  const ink = "#2a1b1a";
  const side = dir === 1 || dir === 3;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(-6, -1, 12, 2);
  if (dir === 3) ctx.scale(-1, 1);
  const p = (px, py, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(px - 8, py - 24, w, h); };

  // lábak
  const lift = step ? (step > 0 ? [1, 0] : [0, 1]) : [0, 0];
  const legs = side ? [6, 8] : [5, 9];
  legs.forEach((lx, i) => {
    p(lx, 17, side ? 3 : 2, 5 - lift[i], pants.color);
    if (pants.check) { p(lx, 18, 1, 1, pants.check); p(lx + 1, 20, 1, 1, pants.check); }
    p(lx, 22 - lift[i], 3, 2, ink);
  });
  // törzs és karok
  if (side) {
    p(5, 11, 7, 7, ink); p(6, 11, 5, 6, skin.shirt);
    p(7, 12, 3, 5, skin.shirt); p(7, 17, 3, 1, face);
  } else {
    p(3, 11, 10, 7, ink); p(5, 11, 6, 6, skin.shirt);
    p(3, 12, 2, 4, skin.shirt); p(11, 12, 2, 4, skin.shirt);
    p(3, 16, 2, 1, face); p(11, 16, 2, 1, face);
  }
  if (skin.trim) { p(side ? 6 : 5, 15, side ? 5 : 6, 1, skin.trim); if (dir === 0) { p(7, 12, 1, 1, skin.trim); p(8, 14, 1, 1, skin.trim); } }
  // fej
  p(3, 2, 10, 10, ink);
  p(4, 3, 8, 8, face);
  p(4, 2, 8, 3, skin.hair);
  if (dir === 2) {
    p(4, 3, 8, 8, skin.hair);
  } else if (side) {
    p(4, 4, 3, 6, skin.hair);
    p(10, 7, 1, 2, ink);
    p(12, 8, 1, 1, face);
  } else {
    p(4, 5, 1, 4, skin.hair); p(11, 5, 1, 4, skin.hair);
    p(6, 7, 1, 2, ink); p(9, 7, 1, 2, ink);
    p(5, 9, 1, 1, "#ee9c94"); p(10, 9, 1, 1, "#ee9c94");
  }
  if (skin.beard && dir !== 2) p(side ? 8 : 5, 9, side ? 4 : 6, 4, "#f4f4f4");
  if (skin.nose && dir !== 2) p(side ? 12 : 7, 8, side ? 2 : 2, 2, skin.nose);
  // szemüveg
  if (o.glasses !== "nincs" && dir !== 2) {
    const sun = o.glasses === "napszemuveg";
    const lens = (lx) => {
      p(lx, 6, 3, 4, sun ? "#101018" : "#3a2a22");
      if (sun) p(lx, 7, 1, 1, "#8fb7ff");
      else { p(lx + 1, 7, 1, 2, "#cfeaff"); p(lx + 1, 8, 1, 1, ink); }
    };
    if (side) { lens(9); p(6, 7, 3, 1, ink); }
    else { lens(5); lens(8); }
  }
  // fejfedők
  const hat = skin.hat;
  if (hat === "mikulas") { p(4, 0, 8, 3, "#c92f36"); p(10, -2, 3, 3, "#c92f36"); p(12, -3, 2, 2, "#fff"); p(3, 3, 10, 2, "#fff"); }
  if (hat === "mano") { p(4, 1, 8, 3, "#2f9a4a"); p(6, -2, 4, 3, "#2f9a4a"); p(7, -4, 2, 2, "#ffd23f"); }
  if (hat === "agancs") { [[2, -2], [12, -2]].forEach(([hx, hy]) => { p(hx, hy, 2, 5, "#c9a06a"); p(hx - 1, hy, 4, 1, "#c9a06a"); }); }
  if (hat === "cilinder") { p(3, 2, 10, 1, ink); p(5, -3, 6, 5, ink); p(5, 0, 6, 1, "#d8333a"); }
  if (hat === "fa") { p(3, 1, 10, 3, "#1f7a3d"); p(5, -2, 6, 3, "#1f7a3d"); p(7, -4, 2, 2, "#ffd23f"); p(5, 0, 1, 1, "#e23b3b"); p(10, 2, 1, 1, "#4aa8ff"); }
  if (hat === "sisak") { p(3, 1, 10, 4, "#b7c0cc"); p(7, -1, 2, 2, "#d8333a"); }
  if (hat === "kalap") { p(2, 3, 12, 2, "#c8a45c"); p(4, 0, 8, 3, "#c8a45c"); }
  if (hat === "csucsos") { p(2, 3, 12, 2, "#5b36a8"); p(4, 0, 8, 3, "#5b36a8"); p(6, -3, 4, 3, "#5b36a8"); p(7, -5, 2, 2, "#ffd23f"); }
  if (hat === "kendo") { p(4, 2, 8, 2, "#d8333a"); if (dir !== 2) p(4, 9, 8, 2, "#2b2f38"); }
  if (hat === "fulek") { p(3, 0, 3, 3, skin.hair); p(10, 0, 3, 3, skin.hair); p(4, 1, 1, 1, "#ff9ec4"); p(11, 1, 1, 1, "#ff9ec4"); }
  // tiara
  if (o.tiara) {
    p(4, 2, 8, 1, "#ffd23f"); p(5, 0, 1, 2, "#ffd23f"); p(10, 0, 1, 2, "#ffd23f"); p(7, -2, 2, 4, "#ffd23f");
    if (dir !== 2) { p(7, -1, 2, 1, "#ff5fa8"); p(5, 0, 1, 1, "#ff5fa8"); p(10, 0, 1, 1, "#ff5fa8"); }
  }
  // fehér fejhallgató
  if (o.headphones) {
    if (side) { p(5, 1, 4, 1, "#fff"); p(5, 2, 2, 4, "#fff"); p(4, 6, 4, 4, "#fff"); p(5, 7, 2, 2, "#b9c2d0"); }
    else {
      p(3, 1, 10, 1, "#fff"); p(2, 2, 2, 4, "#fff"); p(12, 2, 2, 4, "#fff");
      p(1, 6, 3, 4, "#fff"); p(12, 6, 3, 4, "#fff"); p(2, 7, 1, 2, "#b9c2d0"); p(13, 7, 1, 2, "#b9c2d0");
    }
  }
  ctx.restore();
}
