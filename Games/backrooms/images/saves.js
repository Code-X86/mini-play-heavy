// The saved games: three of them, kept by the browser, each also available as a file. A save holds
// no world, only the seeds it is built from and what has been changed in it since. Whatever is read,
// from the browser or from a file, is checked piece by piece, and what does not fit is left out.
const Saves = (() => {
  'use strict';
  const COUNT = 3, MARK = 'backrooms-save', LONGEST = 1024 * 1024, ZONES = { level: 'LEVEL 0', pool: 'POOLROOMS', court: 'LEVEL 188' };
  const keyOf = slot => 'backrooms.save.' + (slot + 1);
  const number = (value, low, high, fallback = low) => typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
  const whole = (...all) => Math.round(number(...all));
  const words = (value, most) => typeof value === 'string' && value.length > 0 && value.length <= most && !/[<>\u0000-\u001f]/.test(value);
  const FAR = 1e6, near = value => typeof value === 'number' && Math.abs(value) <= FAR;

  const ITEMS = {
    taser: item => ({ type: 'taser', rest: number(item.rest, 0, 120) }),
    pistol: item => ({ type: 'pistol', ammo: whole(item.ammo, 0, 15) }),
    m4a1: item => ({ type: 'm4a1', ammo: whole(item.ammo, 0, 30) }),
    shotgun: item => ({ type: 'shotgun', ammo: whole(item.ammo, 0, 6) }),
    water: item => ({ type: 'water', count: whole(item.count, 1, 99) })
  };
  // What can have changed in a place. Each returns the change with nothing else in it, or nothing.
  const CHANGES = {
    take: d => words(d.key, 120) && { key: d.key },
    door: d => words(String(d.id), 120) && Number.isFinite(d.a) && { id: d.id, a: number(d.a, -4, 4), o: d.o ? 1 : 0 },
    survey: d => words(String(d.id), 120) && words(d.c, 60) && { id: d.id, c: d.c },
    hole: d => near(d.x) && near(d.z) && d.o && { x: d.x, z: d.z, o: 1 },
    clear: () => ({}),
    rift: d => Number.isInteger(d.cx) && Number.isInteger(d.cz) && near(d.cx) && near(d.cz) && { cx: d.cx, cz: d.cz },
    gone: d => words(d.c, 120) && { c: d.c },
    court: d => /^[a-z]\d{0,5}$/.test(d.c) && Array.isArray(d.v) && d.v.length <= 12 && d.v.every(v => typeof v === 'number' && Number.isFinite(v)) && { c: d.c, v: d.v }
  };

  function clean(raw) {
    if (!raw || typeof raw !== 'object' || raw.v !== 1 || !Object.hasOwn(ZONES, raw.zone)) return null;
    const seed = value => Number.isInteger(value) && value >= 0 && value <= 4294967295;
    if (!seed(raw.seed) || !seed(raw.level) || !near(raw.x) || !near(raw.z)) return null;
    const changes = [];
    for (const change of Array.isArray(raw.changes) ? raw.changes.slice(0, 6000) : []) {
      if (!Array.isArray(change)) continue;
      const [kind, data, place] = change;
      if (!Object.hasOwn(CHANGES, kind) || !data || typeof data !== 'object' || place !== 'level' && place !== raw.zone) continue;
      const kept = CHANGES[kind](data);
      if (kept) changes.push([kind, kept, place]);
    }
    const inventory = [0, 1, 2].map(i => {
      const item = Array.isArray(raw.inventory) ? raw.inventory[i] : null;
      return item && typeof item === 'object' && Object.hasOwn(ITEMS, item.type) ? ITEMS[item.type](item) : null;
    });
    const slot = whole(raw.slot, -1, 2), stats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {}, latest = Date.now() + 864e5;
    return {
      v: 1, id: words(raw.id, 40) ? raw.id : fresh(), made: number(raw.made, 0, latest), saved: number(raw.saved, 0, latest), seconds: number(raw.seconds, 0, 3.6e7),
      zone: raw.zone, seed: raw.seed, level: raw.level, changes,
      x: raw.x, z: raw.z, yaw: number(raw.yaw, -1e4, 1e4, 0), floorY: number(raw.floorY, -500, 500, 0), floor: whole(raw.floor, 0, 9999),
      health: number(raw.health, 1, 100, 100), hydration: number(raw.hydration, 0, 100, 100), inventory, slot: inventory[slot] ? slot : -1,
      steps: whole(raw.steps, 0, 1e8), trail: whole(raw.trail, 0, 1e6), clips: (Array.isArray(raw.clips) ? raw.clips : []).filter(clip => words(clip, 60)).slice(0, 3),
      stats: Object.fromEntries(['distance', 'rewinds', 'stuns', 'pistolHits'].map(name => [name, number(stats[name], 0, 1e9)])),
      picture: typeof raw.picture === 'string' && raw.picture.length < 90000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(raw.picture) ? raw.picture : ''
    };
  }
  const fresh = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  function read(slot) {
    try { return clean(JSON.parse(localStorage.getItem(keyOf(slot)))); } catch { return null; }
  }
  // False when the browser has no room for it or keeps nothing.
  function write(slot, save) {
    try { localStorage.setItem(keyOf(slot), JSON.stringify(save)); return true; } catch { return false; }
  }
  function remove(slot) { try { localStorage.removeItem(keyOf(slot)); } catch {} }
  const all = () => Array.from({ length: COUNT }, (_, slot) => read(slot));

  const clock = seconds => [seconds / 3600, seconds / 60 % 60, seconds % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
  const place = save => ZONES[save.zone] + (save.zone === 'pool' && save.floor ? ' // FLOOR ' + (save.floor + 1) : '');

  function toFile(slot) {
    const save = read(slot);
    if (!save) return '';
    const day = new Date(save.saved || Date.now()), two = v => String(v).padStart(2, '0');
    const name = ['backrooms', ZONES[save.zone].toLowerCase().replace(' ', '-'), day.getFullYear() + '-' + two(day.getMonth() + 1) + '-' + two(day.getDate()), two(day.getHours()) + two(day.getMinutes())].join('_') + '.json';
    const link = document.createElement('a'), address = URL.createObjectURL(new Blob([JSON.stringify({ kind: MARK, save })], { type: 'application/json' }));
    Object.assign(link, { href: address, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address), 10000);
    return name;
  }
  // The save in a file, or an error that says what is wrong with it.
  async function fromFile(file) {
    if (file.size > LONGEST) throw new Error('THE FILE IS TOO LARGE FOR A SAVED GAME');
    let content = null;
    try { content = JSON.parse(await file.text()); } catch {}
    const save = content?.kind === MARK ? clean(content.save) : null;
    if (!save) throw new Error('THE FILE DOES NOT CONTAIN A SAVED GAME');
    save.id = fresh();
    return save;
  }

  return { COUNT, all, read, write, remove, clean, fresh, clock, place, toFile, fromFile };
})();
