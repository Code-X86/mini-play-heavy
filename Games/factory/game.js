'use strict';
// Counterfeit Tycoon — all art is pre-rendered PNGs in /assets (see tools/make_assets.py).

const T = 64;
const FRAMES = 6; // animation frames per machine sprite
const FPS = 8; // pixels per tile (assets are 32px art scaled x2)
const SAVE_KEY = 'counterfeit-tycoon-v1';

// ------------------------------------------------------------------ data
const RES = {
  paper:   { name: 'Blank Paper',     icon: 'paper' },
  ink:     { name: 'Ink',             icon: 'ink' },
  sheet:   { name: 'Printed Sheets',  icon: 'sheet' },
  colored: { name: 'Colored Sheets',  icon: 'colored' },
  bills:   { name: 'Fake Bills',      icon: 'bills', capMul: 5 },
  premium: { name: 'Premium Bills',   icon: 'premium', capMul: 5 },
  stack:   { name: 'Cash Stacks',     icon: 'stack', stack: true },
  pstack:  { name: 'Premium Stacks',  icon: 'pstack', stack: true },
};

const PROPS = [
  { id: 'van', name: 'Rusty Van', tier: 1, w: 6, h: 3, cost: 0, power: 6, storage: 40,
    story: [0, 400, 900, 1800, 3500], stories: ['Cargo Bay', 'Roof Rack', 'Tow Trailer', 'Box Trailer', 'Semi Trailer'] },
  { id: 'apt', name: 'Apartment', tier: 2, w: 8, h: 5, cost: 6000, power: 10, storage: 100,
    story: [0, 3000, 6000, 10000, 16000], stories: ['Ground Floor', '2nd Floor', '3rd Floor', '4th Floor', 'Penthouse'] },
  { id: 'twh', name: 'Tiny Warehouse', tier: 3, w: 10, h: 6, cost: 45000, power: 16, storage: 250,
    story: [0, 18000, 30000, 50000, 80000], stories: ['Ground Level', 'Level 2', 'Level 3', 'Level 4', 'Level 5'] },
  { id: 'bwh', name: 'Big Warehouse', tier: 4, w: 14, h: 8, cost: 300000, power: 30, storage: 700,
    story: [0, 100000, 170000, 260000, 400000], stories: ['Loading Floor', 'Level 2', 'Level 3', 'Level 4', 'Level 5'] },
  { id: 'fac', name: 'Factory', tier: 5, w: 18, h: 10, cost: 2000000, power: 60, storage: 2000,
    story: [0, 600000, 900000, 1400000, 2000000], stories: ['Production Floor', 'Level 2', 'Level 3', 'Level 4', 'Executive Level'] },
];
const PROP = Object.fromEntries(PROPS.map(p => [p.id, p]));

// power < 0 means it produces power. fee = cash per cycle (buying supplies).
const M = {
  paper_crate:  { name: 'Paper Crate', tier: 1, w: 1, h: 1, cost: 40, power: 0, time: 2, fee: 1,
    rec: [{ in: {}, out: { paper: 1 } }], desc: 'Buys blank cotton-blend paper from a guy who knows a guy.' },
  ink_barrel:   { name: 'Ink Barrel', tier: 1, w: 1, h: 1, cost: 50, power: 0, time: 2, fee: 2,
    rec: [{ in: {}, out: { ink: 1 } }], desc: 'A drum of CMYK ink that "fell off a truck".' },
  inkjet:       { name: 'Inkjet Printer', tier: 1, w: 1, h: 1, cost: 100, power: 1, time: 3,
    rec: [{ in: { paper: 1, ink: 1 }, out: { sheet: 1 } }], desc: 'Slow, noisy, gets the job done.' },
  color_press:  { name: 'Money Color Press', tier: 1, w: 2, h: 1, cost: 180, power: 2, time: 2.5,
    rec: [{ in: { sheet: 1 }, out: { colored: 1 } }], desc: 'Rolls that familiar green onto printed sheets.' },
  cutter:       { name: 'Paper Cutter', tier: 1, w: 1, h: 1, cost: 90, power: 1, time: 2,
    rec: [{ in: { colored: 1 }, out: { bills: 5 } }], desc: 'Chops colored sheets into 5 bills each.' },
  counter:      { name: 'Money Counter', tier: 1, w: 1, h: 1, cost: 120, power: 1, time: 1.5,
    rec: [{ in: { premium: 10 }, out: { pstack: 1 } }, { in: { bills: 10 }, out: { stack: 1 } }],
    desc: 'Counts and bands 10 bills into a stack. Prefers premium bills.' },
  generator:    { name: 'Gas Generator', tier: 1, w: 1, h: 1, cost: 250, power: -5, desc: 'Adds 5 power.' },
  shelf:        { name: 'Storage Shelf', tier: 1, w: 1, h: 1, cost: 80, storage: 60, desc: '+60 storage for materials (x5 for bills).' },
  laser:        { name: 'Laser Printer', tier: 2, w: 1, h: 1, cost: 900, power: 2, time: 1.2,
    rec: [{ in: { paper: 1, ink: 1 }, out: { sheet: 1 } }], desc: 'Crisp prints, 2.5x faster than an inkjet.' },
  uv_stamper:   { name: 'UV Stamper', tier: 2, w: 1, h: 1, cost: 1400, power: 2, time: 2,
    rec: [{ in: { bills: 5 }, out: { premium: 5 } }], desc: 'Adds UV strips so bills pass the pen test. Makes premium bills.' },
  safe:         { name: 'Safe', tier: 2, w: 1, h: 1, cost: 1000, safe: 25, desc: '+25 stack storage. Stacks in safes survive raids.' },
  cctv:         { name: 'CCTV Desk', tier: 2, w: 1, h: 1, cost: 1800, power: 1, cool: 0.35, desc: 'Lookouts see cops coming. Heat cools faster.' },
  paper_pallet: { name: 'Paper Pallet', tier: 3, w: 2, h: 2, cost: 6000, power: 0, time: 1, fee: 3,
    rec: [{ in: {}, out: { paper: 3 } }], desc: 'Bulk paper supply, delivered weekly.' },
  ink_tank:     { name: 'Ink Tank', tier: 3, w: 2, h: 1, cost: 7000, power: 0, time: 1, fee: 5,
    rec: [{ in: {}, out: { ink: 3 } }], desc: 'Industrial ink reservoir.' },
  offset_press: { name: 'Offset Press', tier: 3, w: 2, h: 2, cost: 15000, power: 5, time: 2,
    rec: [{ in: { paper: 3, ink: 3 }, out: { colored: 3 } }], desc: 'Prints AND colors in one pass. 3 sheets at a time.' },
  guillotine:   { name: 'Industrial Guillotine', tier: 3, w: 2, h: 1, cost: 9000, power: 3, time: 1.5,
    rec: [{ in: { colored: 3 }, out: { bills: 15 } }], desc: 'Cuts 3 sheets into 15 bills per chop.' },
  diesel:       { name: 'Diesel Generator', tier: 4, w: 2, h: 1, cost: 20000, power: -18, desc: 'Adds 18 power.' },
  bundler:      { name: 'Auto Bundler', tier: 4, w: 2, h: 1, cost: 25000, power: 3, time: 1,
    rec: [{ in: { premium: 50 }, out: { pstack: 5 } }, { in: { bills: 50 }, out: { stack: 5 } }], desc: 'Counts and bands 5 stacks at once.' },
  informant:    { name: 'Informant Desk', tier: 4, w: 2, h: 1, cost: 30000, power: 0, cool: 1.5, desc: 'A detective on the payroll. Heat drops much faster.' },
  vault:        { name: 'Vault', tier: 5, w: 2, h: 2, cost: 150000, safe: 300, desc: '+300 stack storage, raid-proof.' },
  mint_line:    { name: 'Automated Mint Line', tier: 5, w: 3, h: 2, cost: 400000, power: 12, time: 1.5,
    rec: [{ in: { paper: 6, ink: 6 }, out: { pstack: 3 } }], desc: 'Paper and ink in, premium stacks out. The dream.' },
};

// One contact per level (5 properties x 5 stories). Unlocking a level makes its contact
// available; you pay to hire them before you can sell to them.
const CONTACTS = [
  ['kid', 'Jaylen', 'Street Corner Kid'], ['dee', 'Dee', 'Corner Store Clerk'], ['rico', 'Rico', 'Car Wash Owner'],
  ['bar', 'Big Sal', 'Bar Owner'], ['tasha', 'Tasha', 'Nail Salon Owner'],
  ['pawn', 'Morty', 'Pawn Shop'], ['lenny', 'Lenny', 'Bookie'], ['gloria', 'Gloria', 'Laundromat Owner'],
  ['marco', 'Chef Marco', 'Restaurant Owner'], ['nikki', 'Nikki', 'Nightclub Promoter'],
  ['casino', 'Vince', 'Casino Launderer'], ['hector', 'Hector', 'Used Car Dealer'], ['finn', 'Finn', 'Dock Smuggler'],
  ['rose', 'Madame Rose', 'Card Room Boss'], ['otis', 'Otis', 'Trucking Company Boss'],
  ['cartel', 'Don Ramón', 'Cartel Broker'], ['silvio', 'Silvio', 'Mob Capo'], ['nadia', 'Nadia', 'Syndicate Accountant'],
  ['pike', 'Councilman Pike', 'City Councilman'], ['harlan', 'Judge Harlan', 'Corrupt Judge'],
  ['banker', 'Mr. Albrecht', 'Offshore Banker'], ['kyle', 'Kyle', 'Crypto Exchange CEO'], ['preston', 'Preston', 'Hedge Fund Manager'],
  ['vance', 'Mrs. Vance', 'Shipping Magnate'], ['architect', 'The Architect', 'Shadow Broker'],
];
const niceRound = n => { if (n < 100) return Math.round(n); const m = 10 ** (Math.floor(Math.log10(n)) - 1); return Math.round(n / m) * m; };
let spentToReach = 0; // total cost of every level up to this one, so hire prices always climb
const BUYERS = CONTACTS.map(([id, name, role], i) => {
  const t = i / (CONTACTS.length - 1);
  const prop = PROPS[Math.floor(i / 5)], story = i % 5;
  spentToReach += story === 0 ? prop.cost : prop.story[story];
  return {
    id, name, role, level: i, prop: prop.id, story,
    hire: i === 0 ? 0 : niceRound(Math.max(150, spentToReach * 0.15)),
    base: Math.round(28 + 57 * t), pbase: Math.round(52 + 178 * t),
    max: Math.round(6 * 220 ** t), regen: 0.12 * 170 ** t, heat: +(2.0 * 0.07 ** t).toFixed(2),
  };
});
const LEGACY_BUYERS = ['kid', 'bar', 'pawn', 'casino', 'cartel', 'banker'];

// ------------------------------------------------------------------ assets
const IMG = {};
function loadAssets() {
  const list = [];
  for (let i = 1; i <= 5; i++) list.push(`tiles/floor_${i}`, `tiles/wall_${i}`);
  list.push('tiles/place_ok', 'tiles/place_bad', 'tiles/hover', 'tiles/grid', 'tiles/select');
  for (const id in M) for (let f = 0; f < FRAMES; f++) list.push(`machines/${id}_${f}`);
  for (const n of ['nopower', 'noinput', 'full', 'nocash']) list.push(`icons/${n}`);
  list.push('ui/bubble_small', 'ui/bubble_alert', 'ui/bubble_typing');
  return Promise.all(list.map(k => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => { IMG[k] = im; res(); };
    im.onerror = () => rej(new Error('missing asset ' + k));
    im.src = `assets/${k}.png`;
  })));
}

// ------------------------------------------------------------------ state
let S;
function freshState() {
  const props = {};
  for (const p of PROPS) props[p.id] = { owned: p.id === 'van', stories: p.id === 'van' ? 1 : 0 };
  const buyers = {};
  for (const b of BUYERS) buyers[b.id] = { demand: b.max, mult: 1, trend: 0, hired: b.level === 0 };
  return {
    cash: 750, heat: 0, props, buyers, machines: [], nextId: 1,
    inv: Object.fromEntries(Object.keys(RES).map(k => [k, 0])),
    view: { prop: 'van', story: 0 }, earned: 0, raids: 0,
  };
}
function hydrate(s) {
  const f = freshState();
  const st = Object.assign(f, s);
  st.inv = Object.assign(freshState().inv, s.inv);
  st.props = Object.assign(freshState().props, s.props);
  st.buyers = Object.assign({}, s.buyers);
  // saves from before hiring existed: keep the old buyers you already had access to
  const legacy = !Object.values(st.buyers).some(b => b && 'hired' in b);
  for (const b of BUYERS) {
    const bs = st.buyers[b.id] = Object.assign({ demand: b.max, mult: 1, trend: 0 }, st.buyers[b.id]);
    if (legacy) bs.hired = b.level === 0 || (LEGACY_BUYERS.includes(b.id) && levelOwnedIn(st, b));
    bs.hired = !!bs.hired || b.level === 0;
  }
  st.machines = (Array.isArray(s.machines) ? s.machines : []).filter(m => M[m.type]);
  if (!PROP[st.view?.prop]) st.view = { prop: 'van', story: 0 };
  return st;
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) { S = hydrate(JSON.parse(raw)); return; }
  } catch (e) { /* ignore corrupt or blocked storage */ }
  S = freshState();
}
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { } }

// ------------------------------------------------------------------ derived
function levelOwnedIn(st, b) { const ps = st.props[b.prop]; return !!ps && ps.owned && ps.stories > b.story; }
const levelOwned = b => levelOwnedIn(S, b);
const levelName = b => `${PROP[b.prop].name} — ${PROP[b.prop].stories[b.story]}`;
function announceContact(prop, story) {
  const b = BUYERS.find(x => x.prop === prop && x.story === story);
  if (b && !S.buyers[b.id].hired) toast(`New contact: ${b.name} (${b.role}) can be hired at the Street Market.`, 'good');
}
function hire(bid) {
  const b = BUYERS.find(x => x.id === bid), st = S.buyers[bid];
  if (st.hired || !levelOwned(b) || S.cash < b.hire) return false;
  S.cash -= b.hire; st.hired = true; st.demand = b.max;
  toast(`${b.name} is now buying from you.`, 'good');
  save();
  return true;
}
function count(type) { let n = 0; for (const m of S.machines) if (m.type === type) n++; return n; }
function rawCap() {
  let c = 0;
  for (const p of PROPS) if (S.props[p.id].owned) c += p.storage;
  return c + count('shelf') * M.shelf.storage;
}
function safeCap() { return count('safe') * M.safe.safe + count('vault') * M.vault.safe; }
function stackCap() { return 20 + Math.floor(rawCap() / 4) + safeCap(); }
function cap(r) { return RES[r].stack ? stackCap() : rawCap() * (RES[r].capMul || 1); }
function room(r, n) {
  if (RES[r].stack) return S.inv.stack + S.inv.pstack + n <= stackCap();
  return S.inv[r] + n <= cap(r);
}
function powerCap() {
  let c = 0;
  for (const p of PROPS) if (S.props[p.id].owned) c += p.power;
  for (const m of S.machines) if (M[m.type].power < 0) c -= M[m.type].power;
  return c;
}
function powerUse() {
  let u = 0;
  for (const m of S.machines) if (M[m.type].power > 0) u += M[m.type].power;
  return u;
}
function cooling() {
  let c = 0.25;
  for (const m of S.machines) if (M[m.type].cool) c += M[m.type].cool;
  return c;
}
const fmt = n => '$' + Math.floor(n).toLocaleString('en-US');
const fmtK = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(n % 1e6 ? 2 : 0) + 'M' : n >= 1e4 ? '$' + Math.round(n / 1e3) + 'K' : fmt(n);

// ------------------------------------------------------------------ simulation
function tick(dt) {
  const use = powerUse(), pc = powerCap();
  const pRatio = use === 0 ? 1 : Math.min(1, pc / use);

  for (const m of S.machines) {
    const d = M[m.type];
    if (!d.rec) continue;
    if (!m.busy) {
      m.status = null;
      if (d.power > 0 && pc <= 0) { m.status = 'nopower'; continue; }
      if (d.fee && S.cash < d.fee) { m.status = 'nocash'; continue; }
      let pick = -1, full = false;
      for (let i = 0; i < d.rec.length; i++) {
        const r = d.rec[i];
        if (!Object.entries(r.in).every(([k, v]) => S.inv[k] >= v)) continue;
        if (!Object.entries(r.out).every(([k, v]) => room(k, v))) { full = true; continue; }
        pick = i; break;
      }
      if (pick < 0) { m.status = full ? 'full' : 'noinput'; continue; }
      for (const [k, v] of Object.entries(d.rec[pick].in)) S.inv[k] -= v;
      if (d.fee) S.cash -= d.fee;
      m.busy = true; m.rec = pick; m.prog = 0;
    }
    const pr = d.power > 0 ? pRatio : 1;
    if (pr < 1) m.status = 'nopower';
    m.prog += dt * pr / d.time;
    if (m.prog >= 1) {
      for (const [k, v] of Object.entries(d.rec[m.rec].out)) S.inv[k] = Math.min(S.inv[k] + v, RES[k].stack ? S.inv[k] + v : cap(k));
      m.busy = false; m.prog = 0;
    }
  }

  // heat: running machines make noise, lookouts cool it off
  const noise = use * 0.012;
  S.heat = Math.max(0, S.heat + (noise - cooling()) * dt);
  if (S.heat >= 100) raid();

  // buyers regenerate demand, prices drift
  for (const b of BUYERS) {
    const st = S.buyers[b.id];
    st.demand = Math.min(b.max, st.demand + b.regen * dt);
    if (Math.random() < dt / 4) st.trend = (Math.random() - 0.5) * 0.08;
    st.mult = Math.max(0.7, Math.min(1.35, st.mult + st.trend * dt + (1 - st.mult) * 0.01 * dt));
  }
}

function raid() {
  const total = S.inv.stack + S.inv.pstack;
  const protectedN = Math.min(total, safeCap());
  const exposed = total - protectedN;
  const lostN = Math.floor(exposed * 0.6);
  const share = total ? S.inv.pstack / total : 0;
  const lp = Math.round(lostN * share), ls = lostN - lp;
  S.inv.pstack -= lp; S.inv.stack -= ls;
  for (const k of ['sheet', 'colored', 'bills', 'premium']) S.inv[k] = Math.floor(S.inv[k] * 0.5);
  if (offer) closeOffer();
  const fine = Math.floor(S.cash * 0.15);
  S.cash -= fine; S.heat = 25; S.raids++;
  showModal('POLICE RAID!',
    `The cops kicked in the door. They seized ${lostN} stacks, half your loose bills and sheets, and you paid ${fmt(fine)} in "legal fees". ` +
    (protectedN ? `${protectedN} stacks were hidden in safes.` : 'Build safes to protect your stacks!'));
  save();
}

function sell(bid, kind, n) {
  const b = BUYERS.find(x => x.id === bid), st = S.buyers[bid];
  if (!st.hired) return 0;
  const qty = Math.min(n, Math.floor(st.demand), S.inv[kind]);
  if (qty <= 0) return 0;
  const price = Math.round((kind === 'pstack' ? b.pbase : b.base) * st.mult);
  S.inv[kind] -= qty; st.demand -= qty;
  S.cash += qty * price; S.earned += qty * price;
  S.heat += qty * b.heat;
  st.mult = Math.max(0.7, st.mult - qty * 0.004); // flooding a buyer lowers the price
  if (S.heat >= 100) raid();
  return qty * price;
}

// After every sale, each stack still in the stash adds a 2% chance that the buyer
// offers to take everything at 80-110% of their current price.
const SELLOUT_CHANCE_PER_STACK = 0.02;
const SELLOUT_MIN = 0.8, SELLOUT_MAX = 1.1;
let offer = null;
function maybeSellout(bid) {
  if (offer) return;
  const left = S.inv.stack + S.inv.pstack;
  if (left <= 0) return;
  if (Math.random() >= Math.min(1, left * SELLOUT_CHANCE_PER_STACK)) return;
  const b = BUYERS.find(x => x.id === bid), st = S.buyers[bid];
  const pct = SELLOUT_MIN + Math.random() * (SELLOUT_MAX - SELLOUT_MIN);
  offer = {
    bid, pct,
    ps: Math.round(b.base * st.mult * pct), pp: Math.round(b.pbase * st.mult * pct),
    stack: S.inv.stack, pstack: S.inv.pstack,
  };
  showOffer();
}
function showOffer() {
  const b = BUYERS.find(x => x.id === offer.bid);
  const total = offer.stack * offer.ps + offer.pstack * offer.pp;
  const heat = (offer.stack + offer.pstack) * b.heat;
  const pctTxt = Math.round(offer.pct * 100);
  $('offerImg').src = `assets/buyers/${b.id}.png`;
  $('offerTitle').textContent = `${b.name} wants it all!`;
  $('offerText').textContent = `"I'll take your whole stash off your hands. Every last stack." — ${b.role}`;
  let rows = '';
  if (offer.stack) rows += `<div class="row">${icon('stack')} ${offer.stack} × ${fmt(offer.ps)}</div>`;
  if (offer.pstack) rows += `<div class="row">${icon('pstack')} ${offer.pstack} × ${fmt(offer.pp)}</div>`;
  $('offerRows').innerHTML = rows;
  $('offerPct').textContent = `${pctTxt}% of market price`;
  $('offerPct').className = pctTxt >= 100 ? 'good' : 'meh';
  $('offerTotal').textContent = fmt(total);
  $('offerHeat').textContent = `+${Math.round(heat)}% heat` + (S.heat + heat >= 100 ? ' — this WILL trigger a raid!' : '');
  $('offerHeat').className = S.heat + heat >= 100 ? 'bad' : '';
  $('offerModal').hidden = false;
}
function closeOffer() { offer = null; $('offerModal').hidden = true; }

// ------------------------------------------------------------------ placement
let tool = null; // machine type | 'demolish' | null
let hover = null; // {x,y}
let selected = null; // machine id
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');

function curProp() { return PROP[S.view.prop]; }
function floorMachines() { return S.machines.filter(m => m.prop === S.view.prop && m.story === S.view.story); }
function machineAt(x, y) {
  return floorMachines().find(m => x >= m.x && x < m.x + M[m.type].w && y >= m.y && y < m.y + M[m.type].h);
}
function canPlace(type, x, y) {
  const d = M[type], p = curProp();
  if (x < 0 || y < 0 || x + d.w > p.w || y + d.h > p.h) return false;
  for (let i = 0; i < d.w; i++) for (let j = 0; j < d.h; j++) if (machineAt(x + i, y + j)) return false;
  return true;
}
function storyOwned() { return S.view.story < S.props[S.view.prop].stories; }

function place(x, y) {
  const d = M[tool], p = curProp();
  if (d.tier > p.tier) return toast(`${d.name} needs a bigger operation (${PROPS[d.tier - 1].name}+).`, 'bad');
  if (!canPlace(tool, x, y)) return;
  if (S.cash < d.cost) return toast('Not enough cash.', 'bad');
  S.cash -= d.cost;
  S.machines.push({ id: S.nextId++, type: tool, prop: p.id, story: S.view.story, x, y, prog: 0, busy: false });
  refreshAll();
}
function demolish(m) {
  const d = M[m.type];
  S.cash += Math.floor(d.cost / 2);
  S.machines = S.machines.filter(q => q !== m);
  if (selected === m.id) selected = null;
  toast(`Sold ${d.name} for ${fmt(d.cost / 2)}`, 'good');
  refreshAll();
}

function tileFromEvent(e) {
  const r = cv.getBoundingClientRect();
  const px = (e.clientX - r.left) * cv.width / r.width;
  const py = (e.clientY - r.top) * cv.height / r.height;
  return { x: Math.floor(px / T) - 1, y: Math.floor(py / T) - 1 };
}
function anchorFor(t) {
  // center multi-tile machines on the cursor
  if (!tool || tool === 'demolish') return t;
  const d = M[tool];
  return { x: t.x - Math.floor((d.w - 1) / 2), y: t.y - Math.floor((d.h - 1) / 2) };
}

cv.addEventListener('mousemove', e => {
  hover = tileFromEvent(e);
  updateTip(e);
});
cv.addEventListener('mouseleave', () => { hover = null; tipEl.hidden = true; });
cv.addEventListener('contextmenu', e => { e.preventDefault(); setTool(null); });
cv.addEventListener('mousedown', e => {
  if (e.button !== 0 || !storyOwned()) return;
  const t = tileFromEvent(e);
  if (tool === 'demolish') { const m = machineAt(t.x, t.y); if (m) demolish(m); return; }
  if (tool) { const a = anchorFor(t); place(a.x, a.y); return; }
  const m = machineAt(t.x, t.y);
  selected = m ? m.id : null;
  renderInfo();
});
window.addEventListener('keydown', e => {
  if (e.target.closest('textarea, input')) { if (e.key === 'Escape') closeImport(); return; }
  if (e.key === 'Escape') setTool(null);
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= 5) { S.view.story = n - 1; refreshAll(); }
});

const tipEl = document.getElementById('tip');
const STATUS_TXT = { nopower: 'Not enough power!', noinput: 'Waiting for materials', full: 'Storage full', nocash: 'Out of cash for supplies' };
function updateTip(e) {
  if (!hover || !storyOwned()) { tipEl.hidden = true; return; }
  const m = machineAt(hover.x, hover.y);
  if (!m) { tipEl.hidden = true; return; }
  const d = M[m.type];
  tipEl.textContent = d.name + (m.status ? ' — ' + STATUS_TXT[m.status] : m.busy ? ' — working' : '');
  const wr = document.getElementById('canvasWrap').getBoundingClientRect();
  tipEl.style.left = ((e.clientX - wr.left) / uiScale + 16) + 'px';
  tipEl.style.top = ((e.clientY - wr.top) / uiScale + 12) + 'px';
  tipEl.hidden = false;
}

// ------------------------------------------------------------------ render canvas
let animT = 0;
function resizeCanvas() {
  const p = curProp();
  const w = (p.w + 2) * T, h = (p.h + 2) * T;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const wrap = document.getElementById('canvasWrap');
  const s = Math.min((wrap.clientWidth - 20) / w, (wrap.clientHeight - 20) / h, 1.5);
  cv.style.width = Math.floor(w * s) + 'px';
  cv.style.height = Math.floor(h * s) + 'px';
}
function draw() {
  const p = curProp();
  resizeCanvas();
  ctx.imageSmoothingEnabled = false;
  const fl = IMG[`tiles/floor_${p.tier}`], wl = IMG[`tiles/wall_${p.tier}`];
  for (let x = 0; x < p.w + 2; x++) for (let y = 0; y < p.h + 2; y++) {
    const wall = x === 0 || y === 0 || x === p.w + 1 || y === p.h + 1;
    ctx.drawImage(wall ? wl : fl, x * T, y * T);
    if (!wall && (tool || !floorMachines().length)) ctx.drawImage(IMG['tiles/grid'], x * T, y * T);
  }
  if (!storyOwned()) return;

  const ms = floorMachines().sort((a, b) => (a.y + M[a.type].h) - (b.y + M[b.type].h));
  const tickN = Math.floor(animT * FPS);
  const frame = tickN % 2;
  for (const m of ms) {
    const d = M[m.type];
    const active = m.busy && m.status !== 'nopower';
    // producers animate while working; generators, storage and lookouts always do.
    // offset by id so identical machines don't move in lockstep
    const animating = active || !d.rec;
    const img = IMG[`machines/${m.type}_${animating ? (tickN + m.id) % FRAMES : 0}`];
    const px = (m.x + 1) * T, py = (m.y + 1) * T;
    ctx.drawImage(img, px, py);
    if (d.rec && m.busy) {
      ctx.fillStyle = '#000a'; ctx.fillRect(px + 8, py + d.h * T - 7, d.w * T - 16, 5);
      ctx.fillStyle = '#7fc46a'; ctx.fillRect(px + 9, py + d.h * T - 6, (d.w * T - 18) * m.prog, 3);
    }
    if (m.status) {
      // small corner bubble so the machine underneath stays visible
      const bx = px + d.w * T - 26, by = py - 4 + (frame ? 0 : 1);
      ctx.drawImage(IMG[m.status === 'nopower' || m.status === 'nocash' ? 'ui/bubble_alert' : 'ui/bubble_small'], bx, by, 24, 24);
      ctx.drawImage(IMG[`icons/${m.status}`], bx + 4, by + 1, 16, 16);
    } else if (m.type === 'cctv' || m.type === 'informant') {
      if (Math.floor(animT / 2 + m.id) % 3 === 0) ctx.drawImage(IMG['ui/bubble_typing'], px + d.w * T - 26, py - 4, 24, 19);
    }
    if (selected === m.id) {
      for (let i = 0; i < d.w; i++) for (let j = 0; j < d.h; j++) {
        if (i === 0 && j === 0) ctx.drawImage(IMG['tiles/select'], px, py, d.w * T, d.h * T);
      }
    }
  }

  if (hover) {
    if (tool && tool !== 'demolish') {
      const d = M[tool], a = anchorFor(hover);
      const ok = canPlace(tool, a.x, a.y) && S.cash >= d.cost && d.tier <= p.tier;
      ctx.globalAlpha = 0.6;
      ctx.drawImage(IMG[`machines/${tool}_0`], (a.x + 1) * T, (a.y + 1) * T);
      ctx.globalAlpha = 1;
      for (let i = 0; i < d.w; i++) for (let j = 0; j < d.h; j++) {
        const tx = a.x + i, ty = a.y + j;
        if (tx >= 0 && ty >= 0 && tx < p.w && ty < p.h) ctx.drawImage(IMG[ok ? 'tiles/place_ok' : 'tiles/place_bad'], (tx + 1) * T, (ty + 1) * T);
      }
    } else if (hover.x >= 0 && hover.y >= 0 && hover.x < p.w && hover.y < p.h) {
      const m = machineAt(hover.x, hover.y);
      if (m) {
        const d = M[m.type];
        for (let i = 0; i < d.w; i++) for (let j = 0; j < d.h; j++)
          ctx.drawImage(IMG[tool === 'demolish' ? 'tiles/place_bad' : 'tiles/hover'], (m.x + i + 1) * T, (m.y + j + 1) * T);
      } else if (!tool) ctx.drawImage(IMG['tiles/hover'], (hover.x + 1) * T, (hover.y + 1) * T);
    }
  }
}

// ------------------------------------------------------------------ DOM UI
const $ = id => document.getElementById(id);
function setHTML(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
const icon = (n, cls = 'i') => `<img class="${cls}" src="assets/icons/${n}.png" alt="">`;
const mImg = t => `assets/machines/${t}_0.png`;
const ARROW = '<img class="i arrow" src="assets/icons/flow.png" alt="to">';

function setTool(t) {
  tool = t;
  $('toolDemolish').classList.toggle('active', t === 'demolish');
  if (t && t !== 'demolish') selected = null;
  renderPalette(); renderInfo();
}

const HINT = 'Pick a machine on the right, then click the floor to place it. Right-click or Esc cancels. Keys 1–5 switch stories.';
function renderHint() {
  let msg = HINT, warn = true;
  const stacks = S.inv.stack + S.inv.pstack;
  if (S.machines.length && stacks >= stackCap()) msg = `Your stash is full (${stacks}/${stackCap()} stacks) — production has stopped. Sell stacks at the Street Market!`;
  else if (S.machines.some(m => m.status === 'nocash')) msg = 'Out of cash to buy paper and ink — sell some stacks at the Street Market.';
  else if (S.machines.some(m => m.status === 'nopower')) msg = 'Not enough power — build a generator or remove some machines.';
  else warn = false;
  const el = $('hint');
  if (el.textContent !== msg) el.textContent = msg;
  el.classList.toggle('warn', warn);
}
function renderTop() {
  renderHint();
  $('cash').textContent = fmt(S.cash);
  $('heatFill').style.width = Math.min(100, S.heat) + '%';
  $('heatTxt').textContent = Math.floor(S.heat) + '%';
  const u = powerUse(), c = powerCap();
  $('powerTxt').textContent = `${u}/${c}`;
  $('powerTxt').style.color = u > c ? 'var(--red)' : '';
  let h = '';
  for (const [k, r] of Object.entries(RES)) {
    if (k === 'pstack') continue;
    if (k === 'stack') {
      h += `<span class="it" title="Cash stacks / Premium stacks">${icon('stack', '')}${S.inv.stack} ${icon('pstack', '')}${S.inv.pstack}<span class="cap">/${stackCap()}</span></span>`;
    } else {
      h += `<span class="it" title="${r.name}">${icon(r.icon, '')}${Math.floor(S.inv[k])}<span class="cap">/${cap(k)}</span></span>`;
    }
  }
  setHTML($('inv'), h);
}

function renderProps() {
  let h = '';
  PROPS.forEach((p, i) => {
    const st = S.props[p.id];
    const prevOwned = i === 0 || S.props[PROPS[i - 1].id].owned;
    const cur = S.view.prop === p.id;
    if (st.owned) {
      h += `<div class="prop ${cur ? 'cur' : ''}" data-view="${p.id}"><img src="assets/ui/ext_${p.tier}.png" alt=""><div><div class="nm">${p.name}</div><div class="sub">${p.w}×${p.h} · ${st.stories}/5 stories</div></div></div>`;
    } else {
      h += `<div class="prop locked"><img src="assets/ui/ext_${p.tier}.png" alt=""><div><div class="nm">${p.name}</div><div class="sub">${p.w}×${p.h} · +${p.power} power</div>` +
        (prevOwned ? `<button class="btn gold" data-buyprop="${p.id}">Buy ${fmtK(p.cost)}</button>` : `<div class="sub">${icon('lock', '')} Own ${PROPS[i - 1].name}</div>`) +
        `</div></div>`;
    }
  });
  setHTML($('props'), h);
  for (const b of $('props').querySelectorAll('[data-buyprop]')) b.disabled = S.cash < PROP[b.dataset.buyprop].cost;
}

function renderStories() {
  const p = curProp(), st = S.props[p.id];
  $('extImg').src = `assets/ui/ext_${p.tier}.png`;
  $('storyTitle').textContent = p.id === 'van' ? 'Van Upgrades' : 'Stories';
  let h = '';
  for (let i = 4; i >= 0; i--) {
    const owned = i < st.stories;
    const cur = S.view.story === i;
    const n = S.machines.filter(m => m.prop === p.id && m.story === i).length;
    h += `<div class="story ${cur ? 'cur' : ''} ${owned ? '' : 'locked'}" data-story="${i}"><span>${i + 1}. ${p.stories[i]}</span>` +
      (owned ? `<span class="n">${n} mach.</span>` : `<span>${icon('lock', '')} ${fmtK(p.story[i])}</span>`) + `</div>`;
  }
  setHTML($('stories'), h);
  $('floorName').textContent = `${p.name.toUpperCase()} — ${p.stories[S.view.story].toUpperCase()}`;
  $('storyDown').disabled = S.view.story === 0;
  $('storyUp').disabled = S.view.story === 4;

  const lo = $('lockedOverlay');
  if (!storyOwned()) {
    lo.hidden = false;
    const next = st.stories;
    if (S.view.story === next) {
      $('lockedMsg').textContent = `${p.stories[S.view.story]} is locked.`;
      $('lockedBuy').hidden = false;
      $('lockedBuy').textContent = `Unlock for ${fmt(p.story[next])}`;
      $('lockedBuy').disabled = S.cash < p.story[next];
    } else {
      $('lockedMsg').textContent = `Unlock ${p.stories[next]} first.`;
      $('lockedBuy').hidden = true;
    }
  } else lo.hidden = true;
}

function renderPalette() {
  const p = curProp();
  let h = '';
  for (const [id, d] of Object.entries(M)) {
    const locked = d.tier > p.tier;
    h += `<div class="pal ${tool === id ? 'sel' : ''} ${locked ? 'locked' : ''}" data-tool="${id}" title="${d.name}">` +
      (locked ? icon('lock', 'lk') : '') +
      `<div class="thumb"><img src="${mImg(id)}" style="width:${d.w * 36}px" alt=""></div><div class="nm">${d.name}</div>` +
      `<div class="cost">${locked ? PROPS[d.tier - 1].name : fmtK(d.cost)}</div></div>`;
  }
  setHTML($('palette'), h);
  // affordability changes constantly; patch it in place so clicks aren't lost to a rebuild
  for (const el of $('palette').children) {
    el.lastElementChild.classList.toggle('no', S.cash < M[el.dataset.tool].cost);
  }
}

function recipeHtml(d) {
  if (!d.rec) return '';
  return d.rec.map(r => {
    const ins = Object.entries(r.in).map(([k, v]) => `${v}${icon(RES[k].icon)}`).join(' + ') || (d.fee ? `${fmt(d.fee)}${icon('cash')}` : '');
    const outs = Object.entries(r.out).map(([k, v]) => `${v}${icon(RES[k].icon)}`).join(' + ');
    return `<div class="row">${ins}${ARROW}${outs}<span class="desc" style="margin:0 0 0 6px">${d.time}s</span></div>`;
  }).join('');
}
function machineInfo(d) {
  let h = `<h3>${d.name}</h3><div class="desc">${d.desc}</div>${recipeHtml(d)}`;
  h += `<div class="row">Size ${d.w}×${d.h} · `;
  if (d.power > 0) h += `${icon('power')} uses ${d.power}`;
  else if (d.power < 0) h += `${icon('power')} +${-d.power}`;
  else h += 'no power';
  h += `</div>`;
  if (d.cool) h += `<div class="row">${icon('heat')} −${d.cool} heat/s</div>`;
  if (d.safe) h += `<div class="row">${icon('stack')} +${d.safe} protected stacks</div>`;
  if (d.storage) h += `<div class="row">${icon('storage')} +${d.storage} storage</div>`;
  h += `<div class="row">Needs: ${PROPS[d.tier - 1].name} or better</div>`;
  return h;
}
function renderInfo() {
  let h;
  const m = selected && S.machines.find(q => q.id === selected);
  if (tool && tool !== 'demolish') h = machineInfo(M[tool]) + `<div class="row">Cost ${fmt(M[tool].cost)}</div>`;
  else if (tool === 'demolish') h = `<h3>Demolish</h3><div class="desc">Click a machine to sell it for half its price.</div>`;
  else if (m) {
    const d = M[m.type];
    h = machineInfo(d) + `<div class="row">Status: <span id="selStatus"></span></div>` +
      `<div class="row"><button class="btn small" id="sellSel">Sell for ${fmt(d.cost / 2)}</button></div>`;
  } else {
    h = `<h3>Production chain</h3><div class="desc">Machines pull from and push to your shared stash across every property.</div>` +
      `<div class="row">${icon('paper')}+${icon('ink')}${ARROW}Printer${ARROW}${icon('sheet')}</div>` +
      `<div class="row">${icon('sheet')}${ARROW}Color Press${ARROW}${icon('colored')}</div>` +
      `<div class="row">${icon('colored')}${ARROW}Cutter${ARROW}${icon('bills')}×5</div>` +
      `<div class="row">${icon('bills')}${ARROW}UV Stamper${ARROW}${icon('premium')}</div>` +
      `<div class="row">10${icon('bills')}${ARROW}Counter${ARROW}${icon('stack')}</div>` +
      `<div class="row">Sell stacks at the <b>Street Market</b>. Watch the heat!</div>`;
  }
  setHTML($('info'), h);
  if (m && $('selStatus')) $('selStatus').textContent = m.status ? STATUS_TXT[m.status] : m.busy ? 'Working' : M[m.type].rec ? 'Idle' : 'Active';
  const sb = $('sellSel');
  if (sb) sb.onclick = () => demolish(m);
}

let marketBuilt = false;
const LINES = {
  locked: ["Who are you? Beat it.", "I don't deal with small fries.", "Come back when you're somebody."],
  hot: ["Paying top dollar today!", "My guys are hungry. Bring it.", "Business is booming, friend."],
  ok: ["What've you got for me?", "Fresh ones? Let's see 'em.", "Keep it quiet and we're good."],
  cold: ["Market's flooded. Low offers.", "I've got plenty right now...", "Eh. Prices are down this week."],
  empty: ["I'm stocked up. Come back later.", "Nothing today, kid."],
  pitch: ["Make it worth my while and I'm in.", "I hear you've got product. Let's talk.", "Grease my palm and we'll do business."],
};
function buyerLine(b, st, mood) {
  if (!mood) mood = st.demand < 1 ? 'empty' : st.mult > 1.1 ? 'hot' : st.mult < 0.9 ? 'cold' : 'ok';
  const arr = LINES[mood];
  return arr[(Math.floor(Date.now() / 9000) + b.level) % arr.length];
}
function buyerCard(b) {
  const st = S.buyers[b.id];
  const owned = levelOwned(b);
  const state = st.hired ? 'hired' : owned ? 'available' : 'locked';
  const cls = st.mult >= 1 ? 'up' : 'down';
  const ps = Math.round(b.base * st.mult), pp = Math.round(b.pbase * st.mult);
  let h = `<div class="buyer ${state}"><img class="por" src="assets/buyers/${b.id}.png" alt=""><div class="bd">` +
    `<div class="bn">${b.name}</div><div class="bq">${b.role} · Lvl ${b.level + 1} · ${icon('heat', '')} ${b.heat}/stack</div>` +
    `<div class="say"><img class="tail" src="assets/ui/bubble_tail_left.png" alt="">` +
    `${buyerLine(b, st, state === 'hired' ? null : state === 'available' ? 'pitch' : 'locked')}</div>`;
  if (state === 'hired') {
    h += `<div class="pr">${icon('stack', '')}<span class="${cls}">${fmt(ps)}</span> &nbsp; ${icon('pstack', '')}<span class="${cls}">${fmt(pp)}</span> <span class="bq" style="margin:0">(${Math.round(st.mult * 100)}%)</span></div>` +
      `<div class="bq" style="margin:0">Wants ${Math.floor(st.demand)}/${b.max} stacks</div><div class="dem"><div style="width:${st.demand / b.max * 100}%"></div></div>` +
      `<div class="acts">` +
      `<button class="btn" data-sell="${b.id}" data-kind="stack" data-n="1" ${S.inv.stack < 1 || st.demand < 1 ? 'disabled' : ''}>Sell 1 ${icon('stack', '')}</button>` +
      `<button class="btn" data-sell="${b.id}" data-kind="stack" data-n="1e9" ${S.inv.stack < 1 || st.demand < 1 ? 'disabled' : ''}>Sell max</button>` +
      `<button class="btn" data-sell="${b.id}" data-kind="pstack" data-n="1" ${S.inv.pstack < 1 || st.demand < 1 ? 'disabled' : ''}>Sell 1 ${icon('pstack', '')}</button>` +
      `<button class="btn" data-sell="${b.id}" data-kind="pstack" data-n="1e9" ${S.inv.pstack < 1 || st.demand < 1 ? 'disabled' : ''}>Sell max</button>` +
      `</div>`;
  } else if (state === 'available') {
    h += `<div class="pr">Pays ${icon('stack', '')}~${fmt(b.base)} &nbsp; ${icon('pstack', '')}~${fmt(b.pbase)}</div>` +
      `<div class="bq" style="margin:0">Buys up to ${b.max} stacks, restocks ${b.regen >= 1 ? b.regen.toFixed(1) + '/s' : '1 every ' + Math.round(1 / b.regen) + 's'}</div>` +
      `<div class="acts"><button class="btn gold" data-hire="${b.id}" ${S.cash < b.hire ? 'disabled' : ''}>Hire for ${fmtK(b.hire)}</button></div>`;
  } else {
    h += `<div class="bq">${icon('lock', '')} Unlock ${levelName(b)} to meet them.</div>`;
  }
  return h + `</div></div>`;
}
function renderMarket() {
  const hired = BUYERS.filter(b => S.buyers[b.id].hired);
  const avail = BUYERS.filter(b => !S.buyers[b.id].hired && levelOwned(b));
  const locked = BUYERS.filter(b => !S.buyers[b.id].hired && !levelOwned(b));
  let h = `<h3 class="grp">Your contacts (${hired.length}/${BUYERS.length})</h3>` + hired.map(buyerCard).join('');
  if (avail.length) h += `<h3 class="grp">Available to hire</h3>` + avail.map(buyerCard).join('');
  if (locked.length) h += `<h3 class="grp">Locked — unlock more levels to meet them</h3>` + locked.map(buyerCard).join('');
  setHTML($('buyers'), h);
}

function refreshAll() {
  renderTop(); renderProps(); renderStories(); renderPalette(); renderInfo();
  if (!$('marketView').hidden) renderMarket();
}

// event delegation
document.addEventListener('click', e => {
  const t = e.target.closest('[data-view],[data-buyprop],[data-story],[data-tool]');
  if (!t) return;
  if (t.dataset.buyprop) {
    const p = PROP[t.dataset.buyprop];
    if (S.cash < p.cost) return;
    S.cash -= p.cost; S.props[p.id].owned = true; S.props[p.id].stories = 1;
    S.view = { prop: p.id, story: 0 };
    toast(`You bought the ${p.name}! New machines unlocked.`, 'good');
    announceContact(p.id, 0);
    setTool(null); refreshAll(); save();
  } else if (t.dataset.view) {
    S.view = { prop: t.dataset.view, story: 0 }; selected = null; refreshAll();
  } else if (t.dataset.story) {
    S.view.story = +t.dataset.story; selected = null; refreshAll();
  } else if (t.dataset.tool) {
    const d = M[t.dataset.tool];
    if (d.tier > curProp().tier) { toast(`${d.name} needs the ${PROPS[d.tier - 1].name} or better.`, 'bad'); return; }
    setTool(tool === t.dataset.tool ? null : t.dataset.tool);
  }
});
document.addEventListener('pointerdown', e => {
  const hb = e.target.closest('[data-hire]');
  if (hb && !hb.disabled && e.button === 0) { if (hire(hb.dataset.hire)) { renderMarket(); renderTop(); } return; }
  const t = e.target.closest('[data-sell]');
  if (!t || t.disabled || e.button !== 0) return;
  const got = sell(t.dataset.sell, t.dataset.kind, +t.dataset.n);
  if (got) floatText('+' + fmt(got), e.clientX, e.clientY);
  renderMarket(); renderTop();
  if (got) maybeSellout(t.dataset.sell);
});
$('lockedBuy').onclick = () => {
  const p = curProp(), st = S.props[p.id], cost = p.story[st.stories];
  if (S.cash < cost) return;
  S.cash -= cost; st.stories++;
  toast(`${p.stories[st.stories - 1]} unlocked!`, 'good');
  announceContact(p.id, st.stories - 1);
  refreshAll(); save();
};
$('storyDown').onclick = () => { if (S.view.story > 0) { S.view.story--; selected = null; refreshAll(); } };
$('storyUp').onclick = () => { if (S.view.story < 4) { S.view.story++; selected = null; refreshAll(); } };
$('propPrev').onclick = () => cycleProp(-1);
$('propNext').onclick = () => cycleProp(1);
function cycleProp(dir) {
  const owned = PROPS.filter(p => S.props[p.id].owned);
  const i = owned.findIndex(p => p.id === S.view.prop);
  S.view = { prop: owned[(i + dir + owned.length) % owned.length].id, story: 0 };
  selected = null; refreshAll();
}
$('offerDecline').onclick = () => { toast('You turned the deal down.'); closeOffer(); };
$('offerAccept').onclick = () => {
  if (!offer) return;
  const b = BUYERS.find(x => x.id === offer.bid), st = S.buyers[offer.bid];
  // production may have used or added stacks since the offer: sell what's actually there, up to the offer
  const ns = Math.min(offer.stack, S.inv.stack), np = Math.min(offer.pstack, S.inv.pstack);
  const got = ns * offer.ps + np * offer.pp;
  S.inv.stack -= ns; S.inv.pstack -= np;
  S.cash += got; S.earned += got;
  st.demand = Math.max(0, st.demand - ns - np);
  S.heat += (ns + np) * b.heat;
  closeOffer();
  toast(`Sold out to ${b.name}: ${ns + np} stacks for ${fmt(got)}!`, 'good');
  const r = $('offerAccept').getBoundingClientRect();
  floatText('+' + fmt(got), r.left, r.top);
  if (S.heat >= 100) raid();
  save(); renderMarket(); renderTop();
};
$('toolDemolish').onclick = () => setTool(tool === 'demolish' ? null : 'demolish');
$('tabHideout').onclick = () => switchTab(false);
$('tabMarket').onclick = () => switchTab(true);
// export the whole game state as a base64 string (downloaded as .txt and copied to clipboard)
function exportSave() {
  save();
  const payload = JSON.stringify({ game: 'counterfeit-tycoon', version: 1, exported: new Date().toISOString(), state: S });
  const bytes = new TextEncoder().encode(payload);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([b64], { type: 'text/plain' }));
  a.download = `counterfeit-tycoon-save-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.txt`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const done = copied => toast(`Save exported as .txt${copied ? ' and copied to clipboard' : ''} (${b64.length.toLocaleString()} chars)`, 'good');
  try { navigator.clipboard.writeText(b64).then(() => done(true), () => done(false)); } catch (e) { done(false); }
  return b64;
}
$('exportBtn').onclick = exportSave;

// import a save exported above (pasted base64 string or the .txt file)
function decodeSave(text) {
  const clean = text.replace(/\s+/g, '');
  if (!clean) throw new Error('Paste a save string or choose a .txt file first.');
  let json;
  try {
    const bin = atob(clean);
    json = new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  } catch (e) { throw new Error("That isn't valid base64."); }
  let data;
  try { data = JSON.parse(json); } catch (e) { throw new Error("That doesn't decode to a save file."); }
  const s = data && data.game === 'counterfeit-tycoon' ? data.state : null;
  if (!s || typeof s.cash !== 'number' || !Array.isArray(s.machines) || typeof s.props !== 'object')
    throw new Error("That's not a Counterfeit Tycoon save.");
  return { state: s, exported: data.exported };
}
function openImport() {
  $('importText').value = ''; $('importErr').textContent = ''; $('importFile').value = '';
  $('importModal').hidden = false; $('importText').focus();
}
function closeImport() { $('importModal').hidden = true; }
$('importBtn').onclick = openImport;
$('importCancel').onclick = closeImport;
$('importPick').onclick = () => $('importFile').click();
$('importFile').onchange = () => {
  const file = $('importFile').files[0];
  if (!file) return;
  file.text().then(t => { $('importText').value = t.trim(); $('importErr').textContent = ''; });
};
$('importLoad').onclick = () => {
  let res;
  try { res = decodeSave($('importText').value); } catch (e) { $('importErr').textContent = e.message; return; }
  S = hydrate(res.state);
  tool = null; selected = null; hover = null;
  save(); closeImport(); setTool(null); refreshAll();
  toast(`Save loaded${res.exported ? ' (exported ' + new Date(res.exported).toLocaleString() + ')' : ''}.`, 'good');
};
$('resetBtn').onclick = () => {
  if (!confirm('Wipe your save and start over from the van?')) return;
  S = freshState(); save(); setTool(null); refreshAll();
};
$('modalOk').onclick = () => { $('modal').hidden = true; };
function switchTab(market) {
  $('marketView').hidden = !market; $('hideoutView').hidden = market;
  $('tabMarket').classList.toggle('active', market); $('tabHideout').classList.toggle('active', !market);
  if (market) renderMarket();
}

function toast(msg, cls = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + cls; el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3300);
}
function floatText(txt, x, y) {
  const el = document.createElement('div');
  el.className = 'float'; el.textContent = txt;
  el.style.left = x + 'px'; el.style.top = (y - 20) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}
function showModal(title, text) {
  $('modalTitle').textContent = title; $('modalText').textContent = text; $('modal').hidden = false;
}

// ------------------------------------------------------------------ music
const MUSIC_VOLUME = 0.05;
const MUSIC_KEY = 'counterfeit-tycoon-music';
const PLAYLIST = ['01_van_life', '02_night_shift', '03_wet_ink', '04_green_paper', '05_heat_rising',
  '06_night_drive', '07_smoke_and_mirrors', '08_cold_cash', '09_laundromat', '10_empire']
  .map(f => `assets/audio/music/${f}.mp3`);
const music = new Audio();
music.volume = MUSIC_VOLUME;
let musicIdx = Math.floor(Math.random() * PLAYLIST.length);
let musicOn = true;
try { musicOn = localStorage.getItem(MUSIC_KEY) !== 'off'; } catch (e) { }
function playNextTrack() {
  music.src = PLAYLIST[musicIdx];
  musicIdx = (musicIdx + 1) % PLAYLIST.length;
  if (musicOn) music.play().catch(() => { });
}
music.addEventListener('ended', playNextTrack);
function setMusic(on) {
  musicOn = on;
  try { localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off'); } catch (e) { }
  $('musicIcon').src = `assets/icons/music_${on ? 'on' : 'off'}.png`;
  if (!on) music.pause();
  else if (music.src) music.play().catch(() => { });
  else playNextTrack();
}
$('musicBtn').onclick = () => setMusic(!musicOn);
// browsers block audio until the player interacts with the page
function startMusicOnce() {
  window.removeEventListener('pointerdown', startMusicOnce);
  window.removeEventListener('keydown', startMusicOnce);
  if (musicOn && !music.src) playNextTrack();
}
window.addEventListener('pointerdown', startMusicOnce);
window.addEventListener('keydown', startMusicOnce);
$('musicIcon').src = `assets/icons/music_${musicOn ? 'on' : 'off'}.png`;

// ------------------------------------------------------------------ loops
function start() {
  load();
  refreshAll();
  let last = performance.now(), uiT = 0, saveT = 0;
  let lastErr = '';
  function frame(now) {
    // schedule first so one bad frame can never freeze the game
    requestAnimationFrame(frame);
    try {
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      animT += dt;
      tick(dt);
      uiT += dt; saveT += dt;
      if (uiT > 0.25) {
        uiT = 0; renderTop();
        if (!$('marketView').hidden) renderMarket(); else { renderProps(); renderPalette(); }
        if (selected) renderInfo();
      }
      if (saveT > 5) { saveT = 0; save(); }
      if (!$('hideoutView').hidden) draw();
    } catch (err) {
      if (err.message !== lastErr) { lastErr = err.message; console.error(err); }
    }
  }
  requestAnimationFrame(frame);
  if (!S.machines.length) toast('Start by placing a Paper Crate, Ink Barrel, Inkjet Printer, Color Press, Cutter and Money Counter in the van.', 'good');
}
window.addEventListener('beforeunload', save);
// The whole UI (splash, top bar, side panels, floor, dialogs) is laid out at a 1280x720 design
// size and scaled uniformly to the window, so every part shrinks and grows together.
const BASE_W = 1280, BASE_H = 720;
let uiScale = 1;
function fitApp() {
  const app = $('app');
  const w = document.documentElement.clientWidth || innerWidth;
  const h = document.documentElement.clientHeight || innerHeight;
  if (!w || !h) return; // hidden iframe: wait until it gets a size
  uiScale = Math.min(w / BASE_W, h / BASE_H);
  app.style.transform = `scale(${uiScale})`;
  app.style.width = w / uiScale + 'px';
  app.style.height = h / uiScale + 'px';
  if (S) resizeCanvas();
}
window.addEventListener('resize', fitApp);
// iframes can be resized or un-hidden by the host page without a window resize event
if (window.ResizeObserver) new ResizeObserver(fitApp).observe(document.documentElement);
fitApp();

loadAssets().then(() => {
  const sp = $('loading');
  sp.classList.add('ready');
  $('loadMsg').textContent = 'CLICK TO START';
  const go = () => { window.removeEventListener('keydown', go); sp.remove(); start(); };
  sp.addEventListener('pointerdown', go, { once: true });
  window.addEventListener('keydown', go);
}).catch(err => { $('loadMsg').textContent = err.message; });
