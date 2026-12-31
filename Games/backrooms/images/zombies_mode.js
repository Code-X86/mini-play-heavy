// The zombies game: rounds, points, everything that can be bought, going down and being revived, the
// screen, and what the players tell one another about it. The places are in images/zombies.js.
// One player's game leads: it moves the zombies, takes the damage off them and counts the rounds.
const Rounds = (() => {
  'use strict';
  const { PRICES, PLANKS, ROOMS } = Zombies, KEY = 'backrooms.zombies', $ = id => document.getElementById(id);
  const RULES = { points: 500, full: 100, bite: 40, rest: 4, heal: 28, break: 9, first: 5, bleed: 45, drops: 4, dropLife: 26, power: 30, reach: 1.75 };
  // Damage to the body and to the head, for each round or pellet, and the most spare rounds.
  const HURT = { pistol: [14, 38, 90], m4a1: [13, 32, 210], shotgun: [7, 11, 54] };
  const POWERS = { ammo: ['MAX AMMO', '#8fe3ff'], insta: ['INSTA KILL', '#ff6f5a'], double: ['DOUBLE POINTS', '#ffd35a'], nuke: ['NUKE', '#ffb067'], boards: ['CARPENTER', '#b6e08a'] };
  const COUNTS = [6, 8, 13, 18, 24, 27, 28, 28, 29, 33];
  const best = [0, 0];
  try { const saved = JSON.parse(localStorage.getItem(KEY)); for (const i of [0, 1]) if (Number.isInteger(saved?.[i]) && saved[i] > 0) best[i] = saved[i]; } catch (e) {}

  let game = null, world = null, tellAt = 0, shownScore = '', lastHud = '';
  const blank = map => ({
    map, round: 0, phase: 'break', left: RULES.first, toCome: 0, spawnAt: 0, over: false, points: RULES.points, kills: 0, heads: 0, downs: 0, earned: 0,
    full: RULES.full, water: false, hurtAt: -99, drops: new Map(), dropped: 0, dropCount: 0, power: { insta: 0, double: 0 }, boarded: 0, knifeAt: 0, scores: new Map(), down: new Set(), sinceTold: 0, stings: []
  });
  const on = () => inZombies() && !!game;
  const leads = () => !Net.live || Net.host === Net.id;
  const still = () => paused() || !game || game.over;
  const team = () => [...Net.players.values()].filter(p => p.playing && !p.away && p.w === Net.here);
  const money = n => n.toLocaleString('en-US');
  const cue = (name, level = 1) => soundEngine.playEffect(name, (soundEngine.effectLevels[name] ?? 1) * level);
  // A sound at a place, quieter further off.
  function at(name, x, z, level = 1, y = 1.2) {
    const far = Math.hypot(x - state.pos.x, z - state.pos.z), k = level / (1 + (far / 6) ** 2);
    if (k > .03) soundEngine.playEffect(name, (soundEngine.effectLevels[name] ?? 1) * k, { from: { x, y, z } });
  }

  // ------------------------------------------------------------ beginning and end
  function start(seed) {
    const { map } = Zombies.read(seed);
    game = blank(map);
    world = poolrooms.world;
    world.reach = reach;
    const pistol = newGun('pistol');
    pistol.spare = 60;
    Object.assign(state, { health: RULES.full, hydration: 100, inventory: [pistol, null, null], selectedSlot: 0 });
    for (const drop of drawn.values()) scene.remove(drop);
    drawn.clear();
    lastHud = shownScore = '';
    $('zombie-feed').replaceChildren();
    $('zombie-round').className = '';
    updateSurvivalHud();
    draw();
  }
  function finish() {
    if (!game || game.over) return;
    game.over = true;
    // Still in the menu, only looking on.
    if (Net.absent) return;
    const { map, round, kills, heads, downs, earned } = game, fresh = round > best[map];
    if (fresh) { best[map] = round; try { localStorage.setItem(KEY, JSON.stringify(best)); } catch (e) {} }
    cue('roundEnd');
    const result = $('game-result');
    result.textContent = `GAME OVER // ${Zombies.MAPS[map].name} // ROUND ${round}${fresh ? ' // NEW BEST' : ''} // ${kills} KILLS, ${heads} HEADSHOTS // ${money(earned)} POINTS EARNED${team().length ? ` // DOWN ${downs} ${downs === 1 ? 'TIME' : 'TIMES'}` : ''}`;
    result.hidden = false;
    setMenuOpen(true);
    showGames();
    Menu.show('games');
  }
  // Everybody is down.
  function lost() {
    if (!game || game.over || game.ending) return;
    game.ending = 2.6;
    if (leads()) Net.game('over', {});
  }

  // ------------------------------------------------------------ rounds
  const players = () => 1 + (Net.live ? team().length : 0);
  function countFor(round) {
    const alone = COUNTS[round - 1] ?? Math.round(.09 * round * round - .0029 * round + 23.9580);
    return Math.round(alone * (1 + .5 * (players() - 1)));
  }
  const healthFor = round => round < 10 ? 40 + 14 * (round - 1) : 152 * 1.08 ** (round - 9);
  function speedFor(round) {
    const k = Math.random(), fast = Math.min(.92, Math.max(0, (round - 3) * .16)), quick = Math.min(1, .12 + round * .16);
    return k < fast ? 2.7 + Math.random() * .7 + Math.min(.7, round * .035) : k < quick ? 1.35 + Math.random() * .75 : .75 + Math.random() * .35;
  }
  function newRound(round, toCome) {
    Object.assign(game, { round, toCome, phase: 'fight', spawnAt: 1.2, dropCount: 0, boarded: 0 });
    world.rules.round = round;
    cue('roundStart');
    world.blink();
    pulse('begins');
    getUp('NEW ROUND');
  }
  function roundOver() {
    Object.assign(game, { phase: 'break', left: RULES.break, toCome: 0 });
    cue('roundEnd');
    pulse('over');
  }
  function pulse(name) {
    const mark = $('zombie-round');
    mark.className = '';
    void mark.offsetWidth;
    mark.className = name;
  }
  function lead(dt) {
    if (game.phase === 'break') {
      game.left -= dt;
      if (game.left <= 0) { const next = game.round + 1, n = countFor(next); newRound(next, n); Net.game('round', { r: next, p: 1, n }, 'round'); }
      return;
    }
    const living = world.zombies.filter(o => o.fallen === null).length;
    if (game.toCome <= 0 && !living) { roundOver(); Net.game('round', { r: game.round, p: 0, n: 0 }, 'round'); return; }
    game.spawnAt -= dt;
    if (game.toCome > 0 && game.spawnAt <= 0 && living < Math.min(world.MOST, 8 + game.round * 2 + players() * 2)) {
      game.spawnAt = Math.max(.35, 2.1 * .93 ** game.round) * (.7 + Math.random() * .6);
      if (world.spawn(targets(), { hp: healthFor(game.round), speed: speedFor(game.round) })) game.toCome--;
    }
  }
  function targets() {
    const list = [];
    if (!state.fall && !state.adminGodMode && !state.adminNoclip && !Net.absent) list.push({ id: Net.live ? Net.id : 0, x: state.pos.x, z: state.pos.z });
    if (Net.live) for (const p of team()) if (!game.down.has(p.id) && p.mode !== 'dead' && p.mode !== 'gone') list.push({ id: p.id, x: p.eye.x, z: p.eye.z });
    return list;
  }

  // ------------------------------------------------------------ points
  function earn(points, plain) {
    if (!plain && game.power.double > 0) points *= 2;
    game.points += points;
    if (points > 0) game.earned += points;
    popup(points);
    draw();
  }
  function popup(points) {
    const feed = $('zombie-feed'), one = document.createElement('span');
    one.textContent = (points > 0 ? '+' : '−') + money(Math.abs(points));
    one.className = points > 0 ? '' : 'spent';
    const drift = options.bob / 100;
    one.style.setProperty('--dx', -30 - Math.random() * 60 * drift + 'px');
    one.style.setProperty('--dy', (Math.random() - .5) * 70 * drift + 'px');
    one.addEventListener('animationend', () => one.remove());
    feed.append(one);
    if (feed.children.length > 14) feed.firstChild.remove();
  }
  function pay(price) {
    if (game.points < price) { cue('deny'); showToast('NOT ENOUGH POINTS // ' + money(price) + ' NEEDED'); return false; }
    game.points -= price;
    popup(-price);
    cue('buy');
    draw();
    return true;
  }

  // ------------------------------------------------------------ hitting them
  function damageOf(shot, type) {
    const [body, head] = HURT[type], item = state.inventory[state.selectedSlot], more = item?.plus ? 2.5 : 1;
    if (!shot.pellets) return (shot.head ? head : body) * more;
    return ((shot.pellets - shot.heads) * body + shot.heads * head) * shot.force * more;
  }
  // A shot of this player has met a zombie.
  function hit(shot, type, way, point) {
    if (still()) return;
    const o = shot.zombie, away = new THREE.Vector3();
    for (let i = 0; i < (shot.head ? 7 : 4); i++) {
      away.set(Math.random() - .5, Math.random() * .8, Math.random() - .5).multiplyScalar(1.5).addScaledVector(way, i % 2 ? 1.2 : -.5);
      spawnPuff(scene, point, away, .05 + Math.random() * .06, .25 + Math.random() * .25, 0x5a0d0a, false, .85);
    }
    showHitMarker(shot.head);
    at('flesh', o.x, o.z, .8);
    strike(o, damageOf(shot, type), !!shot.head, 'shot', way.x, way.z);
  }
  function strike(o, damage, head, how, x, z) {
    if (o.fallen !== null) return;
    earn(10);
    if (game.power.insta > 0) damage = 1e6;
    o.hurt = 1;
    if (leads()) wound(o, damage, Net.live ? Net.id : 0, head, how, x, z);
    else Net.game('hit', { i: o.id, d: Math.round(damage * 10) / 10, h: head ? 1 : 0, b: how, x: +x.toFixed(2), z: +z.toFixed(2) });
  }
  // Only in the game that leads.
  function wound(o, damage, by, head, how, x, z) {
    if (o.fallen !== null) return;
    o.hp -= damage;
    o.hurt = 1;
    if (o.hp > 0) return;
    dead(o.id, by, head, how, x, z);
    Net.game('dead', { i: o.id, by, h: head ? 1 : 0, b: how, x: +x.toFixed(2), z: +z.toFixed(2) });
    if (how !== 'nuke' && game.dropCount < RULES.drops && Math.random() < .035 + game.dropped * .004) {
      const inside = o.x > .6 && o.x < 23.4 && o.z > -13.8 && o.z < 13.8;
      if (inside) {
        const kinds = ['ammo', 'insta', 'double', 'nuke', ...(world.entries.some(e => e.left < PLANKS) ? ['boards'] : [])], kind = kinds[Math.floor(Math.random() * kinds.length)];
        const drop = { i: o.id, c: kind, x: +o.x.toFixed(2), z: +o.z.toFixed(2) };
        game.dropped = 0; game.dropCount++;
        putDrop(drop);
        Net.game('drop', drop);
      }
    } else game.dropped++;
  }
  function dead(id, by, head, how, x, z) {
    const o = world.fell(id, x, z);
    if (!o) return;
    at('zombieDeath', o.x, o.z);
    if (by !== (Net.live ? Net.id : 0) || how === 'nuke') return;
    game.kills++;
    if (head) game.heads++;
    earn(how === 'knife' ? 120 : head ? 90 : 50);
  }

  // The gun butt, at arm's length.
  function knife() {
    const now = state.elapsedSeconds;
    if (still() || handsOccupied() || now < game.knifeAt) return;
    game.knifeAt = now + .75;
    motionRig.bash = 1;
    const item = state.inventory[state.selectedSlot];
    if (item?.reloadUntil) { item.reloadUntil = 0; updateSurvivalHud(); }
    cue('swing');
    Net.cue('swing', .6);
    let met = null, least = RULES.reach;
    const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    for (const o of world.zombies) {
      if (o.fallen !== null) continue;
      const dx = o.x - state.pos.x, dz = o.z - state.pos.z, far = Math.hypot(dx, dz);
      if (far < least && (dx * fx + dz * fz) / Math.max(.01, far) > .62) { least = far; met = o; }
    }
    if (!met) return;
    const spot = world.crowd.spots[met.slot], point = spot.head.clone();
    point.y -= .25;
    for (let i = 0; i < 5; i++) spawnPuff(scene, point, new THREE.Vector3(fx + Math.random() - .5, Math.random(), fz + Math.random() - .5), .06, .3, 0x5a0d0a, false, .85);
    showHitMarker(false);
    at('flesh', met.x, met.z, 1.2);
    motionRig.punchV += .5;
    strike(met, 48, false, 'knife', fx, fz);
  }

  // ------------------------------------------------------------ being hit, going down
  function hurt(amount, x, z) {
    if (still() || state.adminGodMode || state.adminNoclip || state.fall || Net.absent) return;
    state.health = Math.max(0, state.health - amount);
    game.hurtAt = state.elapsedSeconds;
    cue('hit');
    Net.cue('hit', .7);
    const comfort = options.bob / 100;
    state.pitch += .035 * comfort;
    state.yaw += (Math.random() - .5) * .08 * comfort;
    document.getElementById('impact').animate([{ opacity: .8 }, { opacity: 0 }], 520);
    if (state.health <= 0) goDown();
    updateSurvivalHud();
  }
  function goDown() {
    freeHands();
    endDoorCinematic();
    game.downs++;
    state.fall = { down: true, phase: 'struck', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0, yaw: state.yaw, pitch: state.pitch, from: state.pos.clone(), way: Math.random() < .5 ? 1 : -1, counter: '', left: RULES.bleed };
    Net.fell();
    game.down.add(Net.id);
    Net.game('down', { v: 1, of: Net.id }, 'down:' + Net.id);
    if (!Net.live) lost();
    checkTeam();
  }
  function fallen(dt) {
    const { fall } = state, { smoothstep, lerp } = THREE.MathUtils;
    fall.time += dt;
    const k = smoothstep(fall.time, 0, .8) ** 1.5;
    state.pos.y = lerp(fall.from.y, state.floorY + .34, k);
    if (fall.time < 1) { state.pitch = lerp(fall.pitch, .22, k); fall.roll = fall.way * .55 * k; }
    if (Net.live && !game.over && !game.ending && fall.left > 0) {
      fall.left = Math.max(0, fall.left - dt);
      if (!fall.left) showToast('YOU WILL BE BACK NEXT ROUND');
    }
  }
  function getUp(why, by) {
    if (!state.fall?.down || game.over || game.ending) return;
    const late = state.fall.left <= 0;
    cancelFall();
    clearPlayerInput();
    state.pitch = -.04;
    if (late) {
      const spot = world.start();
      state.pos.set(spot.x + (Net.id % 4 - 1.5) * .8, 0, spot.z);
      const pistol = newGun('pistol');
      pistol.spare = 60;
      Object.assign(state, { inventory: [pistol, null, null], selectedSlot: 0 });
      Object.assign(game, { water: false, full: RULES.full });
    }
    state.floorY = world.floorAt(state.pos.x, state.pos.z);
    state.pos.y = standHeight();
    state.health = game.full;
    game.hurtAt = state.elapsedSeconds;
    game.down.delete(Net.id);
    Net.game('down', { v: 0, of: Net.id }, 'down:' + Net.id);
    showToast(by ? 'REVIVED BY ' + by : why);
    updateSurvivalHud();
  }
  // With nobody left standing it is over.
  function checkTeam() {
    if (!Net.live || !leads() || game.over || game.ending) return;
    const me = Net.absent || !!state.fall?.down, rest = team();
    if (me && rest.every(p => game.down.has(p.id))) lost();
  }

  // ------------------------------------------------------------ what is left behind
  const drawn = new Map(), icons = {};
  function icon(kind) {
    if (icons[kind]) return icons[kind];
    const canvas = document.createElement('canvas'), [, color] = POWERS[kind];
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d'), light = c.createRadialGradient(128, 128, 20, 128, 128, 126);
    light.addColorStop(0, color + 'cc'); light.addColorStop(.55, color + '55'); light.addColorStop(1, color + '00');
    c.fillStyle = light; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = c.fillStyle = '#fffbe9'; c.lineWidth = 11; c.lineJoin = c.lineCap = 'round'; c.shadowColor = '#000'; c.shadowBlur = 8;
    c.beginPath(); c.arc(128, 128, 78, 0, 7); c.stroke();
    if (kind === 'ammo') for (const x of [100, 128, 156]) { c.fillRect(x - 9, 112, 18, 56); c.beginPath(); c.moveTo(x - 9, 108); c.quadraticCurveTo(x, 74, x + 9, 108); c.fill(); }
    else if (kind === 'double') { c.font = 'bold 86px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('×2', 126, 134); }
    else if (kind === 'insta') { c.beginPath(); c.arc(128, 116, 38, 0, 7); c.fill(); c.fillRect(107, 142, 42, 28); c.shadowBlur = 0; c.fillStyle = '#3a0f08'; for (const x of [113, 143]) { c.beginPath(); c.arc(x, 118, 10, 0, 7); c.fill(); } for (const x of [118, 128, 138]) c.fillRect(x - 2, 152, 4, 18); }
    else if (kind === 'nuke') for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(128, 128); c.arc(128, 128, 56, i * 2.0944 - .52, i * 2.0944 + .52); c.fill(); }
    else { c.save(); c.translate(128, 128); c.rotate(.7); c.fillRect(-7, -26, 14, 78); c.fillRect(-32, -46, 64, 24); c.restore(); }
    const map = new THREE.CanvasTexture(canvas);
    map.encoding = THREE.sRGBEncoding;
    return icons[kind] = map;
  }
  function putDrop({ i, c, x, z }) {
    if (!Object.hasOwn(POWERS, c) || game.drops.has(i)) return;
    game.drops.set(i, { c, x, z, left: RULES.dropLife });
    const group = new THREE.Group(), face = new THREE.Sprite(new THREE.SpriteMaterial({ map: icon(c), transparent: true, depthWrite: false, toneMapped: false })), pool = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), new THREE.MeshBasicMaterial({ map: materials.lightGlow.map, color: POWERS[c][1], transparent: true, opacity: .8, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = .02;
    group.add(face, pool);
    group.userData.face = face;
    group.position.set(x, world.floorAt(x, z), z);
    scene.add(group);
    drawn.set(i, group);
    at('powerDrop', x, z);
  }
  function takeDrop(i, by) {
    const drop = game.drops.get(i);
    if (!drop) return;
    clearDrop(i);
    const { c } = drop, now = POWERS[c][0];
    cue('powerUp');
    showToast(now + (by ? ' // ' + by : ''));
    if (c === 'ammo') { for (const item of state.inventory) if (isGun(item?.type)) { item.spare = HURT[item.type][2]; item.ammo = Math.max(item.ammo, item.reloadUntil ? item.ammo : item.magSize); } updateSurvivalHud(); }
    else if (c === 'insta' || c === 'double') game.power[c] = RULES.power;
    else if (c === 'boards') { for (const e of world.entries) world.setBoards(e.i, PLANKS); cue('hammer'); earn(200); }
    else {
      document.getElementById('impact').animate([{ opacity: .7, background: '#fff3d0' }, { opacity: 0, background: '#fff3d0' }], 900);
      cue('burst');
      if (leads()) for (const o of world.zombies.slice()) if (o.fallen === null) wound(o, 1e9, 0, false, 'nuke', Math.random() - .5, Math.random() - .5);
      earn(400);
    }
    draw();
  }
  function clearDrop(i) {
    game.drops.delete(i);
    const group = drawn.get(i);
    if (group) { scene.remove(group); group.userData.face.material.dispose(); drawn.delete(i); }
  }
  function tendDrops(dt) {
    for (const [i, drop] of game.drops) {
      drop.left -= dt;
      const group = drawn.get(i), { left } = drop;
      if (left <= 0) { clearDrop(i); continue; }
      const { face } = group.userData, size = .62 + .05 * Math.sin(world.clock * 3.1);
      face.position.y = .95 + .07 * Math.sin(world.clock * 1.9);
      face.scale.set(size, size, size);
      group.visible = left > 8 || Math.sin(left * (left < 3 ? 22 : 11)) > -.35;
      if (!state.fall && Math.hypot(drop.x - state.pos.x, drop.z - state.pos.z) < .95) { Net.game('take', { i }); takeDrop(i); }
    }
  }

  // ------------------------------------------------------------ within reach
  const facing = (yaw, dx, dz, least) => (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / Math.max(.05, Math.hypot(dx, dz)) > least;
  const planks = new Map(), lying = new Map();
  const keyFor = (map, name) => { if (!map.has(name)) map.set(name, {}); return map.get(name); };
  function reach(pos, yaw) {
    if (still()) return null;
    const { x, z } = pos;
    for (const p of team()) {
      if (!game.down.has(p.id) || Math.hypot(p.eye.x - x, p.eye.z - z) > 1.7) continue;
      return { key: keyFor(lying, p.id), label: 'REVIVE ' + p.name, hint: 'Hold E to get them back on their feet', hold: 2.2, act() { Net.game('revive', { to: p.id }); game.down.delete(p.id); earn(100); cue('powerUp', .6); } };
    }
    for (const door of world.doors) {
      if (door.open) continue;
      const dx = door.x - x, dz = door.z - z;
      if (Math.hypot(dx, dz) > 1.7 || !facing(yaw, dx, dz, .5)) continue;
      const beyond = door.rooms.find(room => !world.kit.rooms[room]) ?? door.rooms[1];
      return { key: door, label: `OPEN ${world.map.rooms[beyond]} // ${door.price}`, hint: 'Hold E to open the shutter', hold: .55, act() { if (!door.open && pay(door.price)) { Net.game('door', { i: door.i }, 'd:' + door.i); openDoor(door.i); } } };
    }
    for (const e of world.entries) {
      if (e.left >= PLANKS) continue;
      const dx = e.x - x, dz = e.z - z;
      if (Math.hypot(dx, dz) > 1.75 || !facing(yaw, dx, dz, .3)) continue;
      // Nobody boards up an entryway with a zombie standing in it.
      if (world.zombies.some(o => o.fallen === null && o.mode === 'pass' && o.e === e.i)) return null;
      return { key: keyFor(planks, e.i * 10 + e.left), label: `BOARD UP // ${e.left} OF ${PLANKS}`, hint: 'Hold E to nail up boards', hold: .62, act: () => board(e) };
    }
    for (const ware of world.wares) {
      const dx = ware.x - x, dz = ware.z - z;
      if (Math.hypot(dx, dz) > (ware.deep ? 1.6 + ware.deep : 1.75) || !facing(yaw, dx, dz, .55)) continue;
      const offer = offerOf(ware);
      return offer && { key: ware, hold: .45, ...offer };
    }
    return null;
  }
  function board(e) {
    if (e.left >= PLANKS) return;
    world.setBoards(e.i, e.left + 1);
    Net.game('board', { e: e.i, n: e.left, a: 1 }, 'b:' + e.i);
    motionRig.bash = .6;
    at('hammer', e.x, e.z, 1.2);
    if (game.boarded++ < 5 + game.round * 5) earn(10);
  }
  function openDoor(i, by, late) {
    const door = world.doors[i];
    if (!door || !world.openDoor(i, late) || late) return;
    at('shutter', door.x, door.z, 1.6);
    if (by) showToast(by + ' OPENED ' + world.map.rooms[door.rooms[1]]);
  }
  function offerOf({ what }) {
    const item = state.inventory.find(one => one?.type === what), [first, again] = PRICES[what];
    if (HURT[what]) {
      const { name } = GUNS[what], most = HURT[what][2];
      if (!item) return { label: `${name} // ${first || again}`, hint: `Hold E to buy the ${name.toLowerCase()}`, act() { if (pay(first || again)) give(what); } };
      if (item.spare >= most) return { label: name + ' AMMO // FULL', hint: 'Nothing to buy', act: () => cue('deny') };
      return { label: `${name} AMMO // ${again}`, hint: 'Hold E to fill up the spare rounds', act() { if (item.spare < most && pay(again)) { item.spare = most; if (!item.ammo) startReload(item); updateSurvivalHud(); } } };
    }
    if (what === 'water') return game.water ? { label: 'ALMOND WATER // HAD ONE', hint: 'Health is already doubled', act: () => cue('deny') } : {
      label: 'ALMOND WATER // ' + first, hint: 'Hold E to double your health', act() { if (!game.water && !(motionRig.sip > 0) && pay(first)) { game.water = true; game.full = state.health = RULES.full * 2; motionRig.sip = 1; soundEngine.playCue('drink'); updateSurvivalHud(); showToast('ALMOND WATER // HEALTH DOUBLED'); } }
    };
    const held = state.inventory[state.selectedSlot];
    if (!isGun(held?.type)) return { label: 'GUN BENCH // ' + first, hint: 'Hold the gun to be worked on', act: () => cue('deny') };
    if (held.plus) return { label: `GUN BENCH // ${GUNS[held.type].name} IS DONE`, hint: 'Hold another gun', act: () => cue('deny') };
    return { label: `REWORK ${GUNS[held.type].name} // ${first}`, hint: 'Hold E for two and a half times the damage', act() { if (!held.plus && pay(first)) { held.plus = true; held.spare = HURT[held.type][2]; held.ammo = held.magSize; held.reloadUntil = 0; cue('rebuild'); updateSurvivalHud(); showToast(GUNS[held.type].name + ' REWORKED'); } } };
  }
  function give(type) {
    const gun = newGun(type);
    gun.spare = HURT[type][2];
    let slot = state.inventory.findIndex(item => !item);
    if (slot < 0) slot = Math.max(0, state.selectedSlot);
    state.inventory[slot] = gun;
    state.selectedSlot = slot;
    updateSurvivalHud();
    showToast(GUNS[type].name + ' // SLOT ' + (slot + 1));
  }

  // ------------------------------------------------------------ every frame
  function update(dt) {
    if (!on()) return;
    const step = paused() ? 0 : dt, main = leads();
    world.rules.lead = main;
    // With the menu closed again after the end, a new game begins.
    if (game.over) { if (!state.menuOpen) restartZombies(Zombies.seedOf(game.map)); return; }
    if (game.ending) { game.ending -= step; if (game.ending <= 0) { game.ending = 0; finish(); return; } }
    if (main && step && !game.ending) lead(step);
    if (step) world.play(step, targets());
    for (const event of world.events.splice(0)) {
      const { k, o } = event;
      if (k === 'groan') at(o.speed > 2.6 ? 'zombieRun' : 'zombieGroan', o.x, o.z, .8 + Math.random() * .4);
      else if (k === 'swing') at('zombieAttack', o.x, o.z);
      else if (k === 'bite') { if (event.to === (Net.live ? Net.id : 0)) hurt(RULES.bite, o.x, o.z); else Net.game('bite', { to: event.to, x: +o.x.toFixed(2), z: +o.z.toFixed(2) }); }
      else if (k === 'board') { world.setBoards(event.e, event.n); Net.game('board', { e: event.e, n: event.n }, 'b:' + event.e); const e = world.entries[event.e]; at('plank', e.x, e.z, 1.3); }
    }
    if (!step) return;
    for (const kind of ['insta', 'double']) if (game.power[kind] > 0) game.power[kind] = Math.max(0, game.power[kind] - step);
    tendDrops(step);
    if (!state.fall && state.health < game.full && state.elapsedSeconds - game.hurtAt > RULES.rest) {
      const before = Math.ceil(state.health);
      state.health = Math.min(game.full, state.health + RULES.heal * step);
      if (Math.ceil(state.health) !== before) updateSurvivalHud();
    }
    if (Net.live) {
      if (main && world.clock > tellAt || world.clock < tellAt - 1) { tellAt = world.clock + .1; if (main) Net.game('z', { v: world.report(), n: game.toCome }); }
      game.sinceTold += step;
      const score = [game.points, game.kills].join();
      if (score !== shownScore && game.sinceTold > .4 || game.sinceTold > 4) { shownScore = score; game.sinceTold = 0; Net.game('score', { p: game.points, k: game.kills }); checkTeam(); }
    }
    draw();
  }
  const fine = v => Number.isFinite(v);
  // What the others report.
  function hear(m, p, late) {
    if (!on()) return;
    const from = p?.name || '';
    if (m.g === 'z' && !leads() && Array.isArray(m.v) && m.v.every(one => Array.isArray(one) && one.length === 11 && one.every(fine))) { world.follow(m.v); game.toCome = m.n; }
    else if (m.g === 'round') { if (m.p) { if (late) Object.assign(game, { round: m.r, phase: 'fight', toCome: m.n }); else newRound(m.r, m.n); } else if (late) Object.assign(game, { round: m.r, phase: 'break', left: RULES.break }); else { game.round = m.r; roundOver(); } world.rules.round = m.r; }
    else if (m.g === 'hit') { const o = world.zombies.find(one => one.id === m.i); if (o && leads() && fine(m.d)) wound(o, Math.max(0, m.d), p.id, !!m.h, m.b === 'knife' ? 'knife' : 'shot', m.x, m.z); else if (o) o.hurt = 1; }
    else if (m.g === 'dead') dead(m.i, m.by, !!m.h, m.b, m.x, m.z);
    else if (m.g === 'bite') hurt(RULES.bite, m.x, m.z);
    else if (m.g === 'board') { const e = world.entries[m.e]; if (e) { const more = m.n > e.left; world.setBoards(m.e, m.n, late); if (!late) at(more ? 'hammer' : 'plank', e.x, e.z, 1.2); } }
    else if (m.g === 'door') openDoor(m.i, from, late);
    else if (m.g === 'drop') { if (fine(m.x) && fine(m.z)) putDrop(m); }
    else if (m.g === 'take') takeDrop(m.i, from);
    else if (m.g === 'down' && Number.isInteger(m.of) && m.of !== Net.id) { if (m.v) { game.down.add(m.of); if (!late) showToast(from + ' IS DOWN'); } else game.down.delete(m.of); if (!late) checkTeam(); }
    else if (m.g === 'revive') getUp('', from);
    else if (m.g === 'score' && p && fine(m.p) && fine(m.k)) { game.scores.set(p.id, { points: m.p, kills: m.k }); draw(); }
    else if (m.g === 'over') lost();
  }
  // Everything that differs from the beginning, for someone who joins later or a new server.
  function tell() {
    if (!on() || !leads()) return;
    for (const door of world.doors) if (door.open) Net.game('door', { i: door.i }, 'd:' + door.i);
    for (const e of world.entries) if (e.left < PLANKS) Net.game('board', { e: e.i, n: e.left }, 'b:' + e.i);
    if (game.round) Net.game('round', { r: game.round, p: game.phase === 'fight' ? 1 : 0, n: game.toCome }, 'round');
  }

  // ------------------------------------------------------------ the screen
  function draw() {
    if (!game) return;
    const { round, points, power, phase, left, scores, down } = game, fall = state.fall?.down ? state.fall : null;
    const others = Net.live ? team().map(p => [p.id, p.name, scores.get(p.id)?.points ?? RULES.points, down.has(p.id)]) : [];
    const note = game.ending || game.over ? 'GAME OVER' : fall ? fall.left > 0 ? 'DOWN // ' + Math.ceil(fall.left) + ' SECONDS TO BE REVIVED' : 'OUT UNTIL THE NEXT ROUND' : phase === 'break' && !round ? 'THEY ARE COMING // ' + Math.max(1, Math.ceil(left)) : '';
    const text = JSON.stringify([round, points, Math.ceil(power.insta), Math.ceil(power.double), note, others]);
    if (text === lastHud) return;
    lastHud = text;
    $('zombie-round').textContent = round || '';
    $('zombie-points').textContent = money(points);
    $('zombie-note').textContent = note;
    $('zombie-team').replaceChildren(...others.map(([, name, sum, out]) => { const line = document.createElement('li'); line.textContent = name + '  ' + money(sum); line.className = out ? 'out' : ''; return line; }));
    $('zombie-power').replaceChildren(...['insta', 'double'].filter(kind => power[kind] > 0).map(kind => { const one = document.createElement('span'); one.textContent = POWERS[kind][0] + ' ' + Math.ceil(power[kind]); one.style.color = POWERS[kind][1]; one.className = power[kind] < 6 ? 'ending' : ''; return one; }));
  }

  return {
    start, update, hear, hit, knife, fallen, tell, reach, leave() { for (const i of [...drawn.keys()]) { scene.remove(drawn.get(i)); drawn.delete(i); } },
    skip() { if (still() || !leads()) return; game.toCome = 0; for (const o of world.zombies.slice()) if (o.fallen === null) wound(o, 1e9, -1, false, 'nuke', 0, 1); game.left = Math.min(game.left, .5); },
    earn, best, get game() { return game; }, get full() { return on() ? game.full : 100; }, RULES, HURT, countFor, healthFor
  };
})();
