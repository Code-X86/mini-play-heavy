// Several players in one world. The game calls Net.* wherever something happens that the others
// have to know about; what arrives from them is played back here. The server (server.js) only
// passes messages on and decides the order of moves from place to place.
//
// Every place is built from a seed, so the same number gives everybody the same place. Whatever
// changes in it afterwards is sent as a message tagged with the place it belongs to.
const Net = (() => {
  'use strict';
  const COLORS = ['#e8b04a', '#5fb8e8', '#e06a5a', '#7fcf72', '#c58be0', '#e88fb4', '#58cfc0', '#d8d36a'];
  const RATE = 1 / 15, others = new Map();
  let socket = null, me = 0, on = false, joined = false, host = 0, rules = { friendly: true }, retry = 0, addresses = [];
  let n = 0, pending = null, applying = null, here = '', arrival = null, replay = false, acting = 0, prey = null;
  // sink: collects what has changed in the world instead of sending it. telling: what is sent now is
  // nothing new, only the state of a world that has been loaded. loading: a save is being put back.
  let sink = null, telling = false, loading = false;
  let clock = 0, sent = 0, slowUntil = 0, hushed = false, light = null, count = 0;
  const color = id => COLORS[(id - 1) % COLORS.length];
  const round = (v, k = 1000) => Math.round(v * k) / k;
  const key = (zone, seed) => zone + ':' + seed;
  const zoneNow = () => inGame() ? 'game' : inZombies() ? 'zombies' : inCourtyard() ? 'court' : inPoolrooms() ? 'pool' : 'level';
  const live = () => on && (joined || [...others.values()].some(p => p.playing));
  const near = p => p.body && p.shown;
  const active = p => p.playing && !p.away && p.w === here;
  // Plays back what someone else did, without reporting it again.
  function quietly(run) { const before = replay; replay = true; try { return run(); } finally { replay = before; } }
  function post(message) { if (on && socket.readyState === 1) socket.send(JSON.stringify(message)); }
  // keep: the name under which the server remembers the latest message for those who join later.
  function say(k, data, keep, place = zoneNow()) {
    if (sink) { if (place !== 'all') sink.push([k, data, place]); return; }
    if (!on || replay) return;
    const message = { t: 'do', k, z: round(real()), w: place === 'level' ? key('level', worldSeed) : place === 'all' ? 'all' : here, ...data };
    if (keep) message.keep = [place, keep];
    if (telling) message.old = 1;
    post(message);
  }

  // ------------------------------------------------------------ connection and lobby
  const $ = id => document.getElementById(id);
  const saved = (name, value) => { try { if (value === undefined) return localStorage.getItem(name); localStorage.setItem(name, value); } catch (e) { return null; } };

  // How this player is connected. server: the page came from server.js. host: this browser is the
  // server. join: connected to someone else's browser. null: playing alone.
  let line = null;
  const MISSED = { host: 0, join: 4, server: Infinity };

  function attach(next, how) {
    socket = next;
    line = how;
    next.onmessage = event => {
      if (socket !== next) return;
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      try { hear(m); } catch (error) { console.error('multiplayer: ' + (m.k || m.t), error); }
    };
    next.onclose = () => {
      if (socket !== next) return;
      const was = on;
      alone();
      if (was) { how.tries = 0; how.met = true; showToast('CONNECTION LOST'); }
      // A room that has been found once is tried again for a while; a wrong code is not.
      if (how.met && how.tries++ < MISSED[how.kind]) {
        note = 'RECONNECTING…';
        retry = setTimeout(how.open, how.kind === 'join' ? 3000 : 2000);
      } else { line = null; note = how.kind === 'server' ? '' : next.reason || (was ? 'CONNECTION LOST' : 'COULD NOT CONNECT'); }
      lobby();
    };
  }
  // The world stays as it is; the others are gone from it.
  function alone() {
    on = false;
    n = 0;
    host = 0;
    pending = null;
    socket = null;
    clearTimeout(retry);
    for (const id of [...others.keys()]) forget(id);
    if (light) light.intensity = 0;
    squad();
  }

  function toServer() {
    const how = line?.kind === 'server' ? line : { kind: 'server', tries: 0 };
    how.open = toServer;
    attach(new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play'), how);
  }
  let hosting = null, note = '';
  function startServer() {
    if (line) return;
    note = '';
    const how = line = { kind: 'host', tries: 0, code: '' };
    hosting = Direct.host({
      ready(code, own, relayed) { how.code = code; how.relayed = relayed; attach(own, how); lobby(); },
      failed(why) { if (line === how) { line = hosting = null; note = why; lobby(); } },
      reachable(yes) { how.hidden = !yes; lobby(); }
    });
    lobby();
  }
  function joinRoom(code) {
    if (line && line.code !== code) return;
    note = '';
    const how = line || { kind: 'join', tries: 0, code };
    how.open = () => joinRoom(code);
    attach(Direct.join(code), how);
    lobby();
  }
  // The address of a server.js in the local network, as its window shows it. Private addresses only.
  function networkAddress(text) {
    const found = /^(?:http:\/\/)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?\/?$/i.exec(text.trim());
    if (!found) return null;
    const [a, b, c, d] = found.slice(1, 5).map(Number), port = Number(found[5] || 8188);
    if (Math.max(a, b, c, d) > 255 || port < 1 || port > 65535) return null;
    const near = a === 10 || a === 127 || a === 192 && b === 168 || a === 172 && b >= 16 && b < 32 || a === 169 && b === 254 || a === 100 && b >= 64 && b < 128;
    return near ? 'http://' + [a, b, c, d].join('.') + ':' + port + '/' : null;
  }
  // What to do next, below the status line.
  function advice() {
    if (on && line.kind === 'server') return addresses.length ? 'JOIN FROM ANOTHER COMPUTER: ' + addresses[0].replace('http://', '') : '';
    if (on && line.hidden) return line.relayed ? 'CONNECTION TO THE WEBSITE LOST. TRYING AGAIN…' : 'MATCHMAKING SERVICE NOT REACHABLE. NEW PLAYERS HAVE TO WAIT.';
    if (on && line.kind === 'host' && !line.relayed && !others.size) return 'SOME NETWORKS STOP DEVICES FROM CONNECTING TO EACH OTHER. IF THE CODE FAILS, OPEN THE GAME ON ITS WEBSITE ON BOTH DEVICES.';
    if (!line && note === 'COULD NOT CONNECT') return 'THIS DEVICE CANNOT REACH THE HOST DIRECTLY. OPEN THE GAME ON ITS WEBSITE ON BOTH DEVICES, OR ENTER THE ADDRESS OF A GAME SERVER.';
    return '';
  }
  function disconnect() {
    const old = socket;
    line = null;
    note = '';
    alone();
    hosting?.stop();
    hosting = null;
    old?.close();
    lobby();
  }

  function hear(m) {
    if (m.t === 'welcome') {
      me = m.id;
      on = true;
      addresses = m.addresses || [];
      light ||= lampFor();
      loadVoices();
      post({ t: 'me', name: saved('backrooms.name') || '', playing: joined, away: document.hidden });
      if (!m.world) { propose('init'); announce(); }
      else {
        n = m.world.n;
        const kept = new Map(m.kept);
        // Somebody else's world: this player's own run ends with its last save.
        if (worldSeed !== m.world.level) run.slot = -1;
        run.first = '';
        // Level 0 first, with everything that has happened in it: it is still there underneath.
        if (worldSeed !== m.world.level || m.world.zone === 'level') follow({ ...m.world, zone: 'level', seed: m.world.level }, 'init', {}, 0);
        for (const place of ['all', 'level']) for (const old of kept.get(place) || []) act(old, true);
        if (m.world.zone !== 'level') {
          follow(m.world, 'init', {}, 0);
          for (const old of kept.get(m.world.zone) || []) act(old, true);
        }
        if (joined) joinIn();
      }
    } else if (m.t === 'players') roster(m);
    else if (m.t === 'left') { const p = others.get(m.id); if (p) { if (p.playing) showToast(p.name + ' HAS LEFT'); forget(m.id); } }
    else if (m.t === 'move') moved(m);
    else if (m.t === 's') state_(m);
    else if (m.t === 'do') act(m, !!m.old);
  }

  // A server that starts while a game is on, or comes back, knows nothing about it yet.
  function announce() {
    const creatures = inPoolrooms() && poolrooms.kept ? poolrooms.kept.lists[2][1] : rebarMonsters;
    for (const creature of creatures) {
      const d = creature.userData;
      d.owner = me;
      if (d.netId === 'home') continue;
      d.netId = me + '-' + ++count;
      tellBorn(creature);
    }
    tellChanges();
  }
  // Everything that is no longer as the seeds have made it.
  function tellChanges() {
    if (monsterRoomKey === null) say('clear', {}, 'clear', 'level');
    for (const name of collectedPickupKeys) say('take', { key: name, label: '' }, 't:' + name, 'level');
    for (const [id, { angle, open }] of roomDoorStates) say('door', { id, a: round(angle), o: open ? 1 : 0 }, 'd:' + id, 'level');
    for (const [id, label] of roomSurvey.entries) say('survey', { id, c: label }, 's:' + id, 'level');
    for (const hole of holes.list) sayHole(hole, true);
    say('events', { v: { ...eventRules } }, 'events', 'all');
    if (inCourtyard()) for (const [name, value] of poolrooms.court.shared.read([])) say('court', { c: name, v: value }, 'c:' + name);
    else if (inGame()) for (const i of poolrooms.world.valvesTurned) say('game', { g: 'valve', i }, 'v:' + i);
    else if (inZombies()) Rounds.tell();
    else if (inPoolrooms()) {
      for (const [cx, cz] of rifts) say('rift', { cx, cz }, 'rift:' + cx + ',' + cz);
      for (const name of vanished) say('gone', { c: name }, 'gone:' + name);
    }
  }
  const rifts = [], vanished = [];
  function changes() {
    sink = [];
    try { tellChanges(); return sink; } finally { sink = null; }
  }
  function redo(list, where) {
    quietly(() => {
      for (const [k, data, place] of list) if (place === where) try { ACTS[k](null, { ...data, from: 0 }, true); } catch (error) { console.error('save: ' + k, error); }
    });
  }
  function retell() {
    telling = true;
    try { announce(); } finally { telling = false; }
  }
  // Back in a place that has been left, with what had been changed in it.
  function rebuild(zone, seed, build, list) {
    loading = true;
    applying = { zone, seed };
    try { build(); redo(list, zone); } finally { applying = null; loading = false; }
    propose('cut', {}, [zone], retell);
  }
  // Puts a saved world back: Level 0 first, then the place the player was in, each with its changes.
  // Everybody in the room comes along.
  function load(saved, settle) {
    const { zone, seed, level, changes: list } = saved;
    loading = true;
    applying = { zone: 'level', seed: level };
    try {
      leavePoolrooms();
      generateBackroomsLevel();
      redo(list, 'level');
      if (zone !== 'level') {
        applying = { zone, seed };
        if (zone === 'court') restartCourtyard(); else restartPoolrooms();
        redo(list, zone);
      }
      settle();
    } finally { applying = null; loading = false; }
    Object.assign(arrival, { x: state.pos.x, z: state.pos.z, yaw: state.yaw });
    propose('cut', { load: 1 }, ['level', zone], () => { retell(); gather(); });
  }

  function roster(m) {
    host = m.host;
    rules = m.rules;
    const ids = new Set();
    for (const entry of m.list) {
      if (entry.id === me) { mine = entry; continue; }
      ids.add(entry.id);
      let p = others.get(entry.id);
      if (!p) {
        p = { id: entry.id, name: entry.name, past: [], eye: new THREE.Vector3(0, -99, 0), mode: 'gone', health: 100, w: '', at: null, shown: false };
        others.set(entry.id, p);
        PlayerAvatar.load(THREE).catch(error => console.error('multiplayer: ' + error.message));
      }
      if (p.body && p.name !== entry.name) p.body.rename(entry.name.toUpperCase());
      if (entry.playing && !p.playing && joined) showToast(entry.name + ' HAS JOINED');
      Object.assign(p, { name: entry.name.toUpperCase(), playing: entry.playing, away: entry.away });
    }
    for (const id of [...others.keys()]) if (!ids.has(id)) forget(id);
    lobby();
  }
  let mine = null;

  function forget(id) {
    const p = others.get(id);
    if (!p) return;
    others.delete(id);
    p.body?.dispose();
    if (p.beam) for (const part of [p.beam.line, p.beam.dot]) { scene.remove(part); part.geometry.dispose(); part.material.dispose(); }
    hush(p);
    if (p.den) loosen(p);
  }

  function lobby() {
    Menu.sync();
    const box = $('lobby');
    if (!box) return;
    box.hidden = false;
    const waiting = line && !on, state = $('lobby-state');
    state.textContent = on ? 1 + others.size + (others.size ? ' PLAYERS' : ' PLAYER') :
      waiting ? note || (line.kind === 'host' ? 'STARTING…' : line.kind === 'join' ? 'JOINING…' : 'CONNECTING…') : note || 'NOT CONNECTED';
    for (const id of ['lobby-list', 'lobby-fire-row']) $(id).hidden = !on;
    $('lobby-start').hidden = !!line;
    $('lobby-stop').hidden = !line || line.kind === 'server';
    $('lobby-stop').textContent = !on ? 'CANCEL' : line.kind === 'host' ? 'STOP SERVER' : 'LEAVE';
    $('lobby-room').hidden = !on || !line.code;
    $('lobby-code').textContent = line?.code || '';
    $('lobby-address').textContent = advice();
    $('lobby-address').hidden = !$('lobby-address').textContent;
    const field = $('lobby-name');
    if (document.activeElement !== field) field.value = on && mine ? mine.name : saved('backrooms.name') || '';
    if (!on) return;
    const list = [{ ...mine, id: me }, ...others.values()].sort((a, b) => a.id - b.id);
    $('lobby-list').replaceChildren(...list.map(p => {
      const row = document.createElement('li'), who = document.createElement('span'), dot = document.createElement('i'), what = document.createElement('span');
      dot.style.setProperty('--own', color(p.id));
      who.append(dot, (p.name || '').toUpperCase());
      what.textContent = [p.id === me ? 'YOU' : '', p.id === host ? 'HOST' : '', p.away ? 'AWAY' : p.playing ? 'PLAYING' : 'IN THE MENU'].filter(Boolean).join(' · ');
      row.append(who, what);
      return row;
    }));
    const fire = $('lobby-fire');
    fire.checked = rules.friendly;
    fire.disabled = me !== host;
    $('lobby-fire-value').textContent = rules.friendly ? 'ON' : 'OFF';
  }

  // The names and the health of the others, below the status line.
  let squadText = '';
  function squad() {
    const list = $('squad'), all = [...others.values()].filter(p => p.playing).sort((a, b) => a.id - b.id);
    const lines = all.map(p => [p.id, p.name, p.away ? 'AWAY' : p.mode === 'gone' || p.mode === 'dead' ? '--' : Math.ceil(p.health) + '%']);
    const text = JSON.stringify(lines);
    if (text === squadText) return;
    squadText = text;
    list.hidden = !all.length;
    list.replaceChildren(...lines.map(([id, name, health]) => {
      const row = document.createElement('li'), dot = document.createElement('i');
      dot.style.setProperty('--own', color(id));
      row.classList.toggle('lost', health === '--');
      row.append(dot, name + '  ' + health);
      return row;
    }));
  }

  function setUp() {
    lobby();
    $('lobby-name').addEventListener('change', event => { saved('backrooms.name', event.target.value.trim()); post({ t: 'me', name: event.target.value }); });
    $('lobby-name').addEventListener('keydown', event => { if (event.key === 'Enter') event.target.blur(); });
    $('lobby-fire').addEventListener('change', event => post({ t: 'rules', friendly: event.target.checked }));
    document.addEventListener('visibilitychange', () => post({ t: 'me', away: document.hidden }));
    $('lobby-host').addEventListener('click', startServer);
    $('lobby-stop').addEventListener('click', disconnect);
    $('lobby-join').addEventListener('submit', event => {
      event.preventDefault();
      const text = $('lobby-enter').value, address = networkAddress(text), code = Direct.tidy(text);
      if (address) { note = 'OPENING ' + address.slice(7, -1); lobby(); location.href = address; }
      else if (/[.:]/.test(text)) { note = 'NOT A NETWORK ADDRESS'; lobby(); }
      else if (code.length === Direct.LENGTH) joinRoom(code); else { note = 'THE CODE HAS ' + Direct.LENGTH + ' CHARACTERS'; lobby(); }
    });
    // Closing the page ends the connection at once instead of after a wait.
    window.addEventListener('pagehide', () => { if (line && line.kind !== 'server') disconnect(); });
    if (location.protocol.startsWith('http')) { toServer(); lobby(); }
  }

  // ------------------------------------------------------------ from place to place
  // The first move out of a place counts for everybody. Until the server has confirmed it, this
  // player is already there; if someone else was faster, their move is followed instead.
  function propose(how, extra, places, after) {
    if (!on) return;
    const [zone, seed] = here.split(':');
    const world = { zone, seed: Number(seed), level: worldSeed, floor: poolrooms.floor, below: arrival.below };
    if (pending) { pending.again = { how, extra, places, after }; return; }
    pending = { here };
    post({ t: 'move', n, how, extra, world, fresh: places || (zone === 'level' ? arrival.fresh ? ['level'] : [] : [zone]) });
    after?.();
  }

  function entered(zone, seed, how, below = false) {
    const next = key(zone, seed), fresh = next !== here && next !== home;
    if (zone === 'level') home = next;
    here = next;
    arrival = { below, fresh, x: state.pos.x, z: state.pos.z, yaw: state.yaw };
    known.clear();
    takers.clear();
    lastDoors.clear();
    rifts.length = vanished.length = 0;
    for (const p of others.values()) if (p.den) loosen(p);
    if (applying) return;
    const slide = state.fall?.slide;
    propose(how, slide ? { side: slide.side } : {});
  }
  let home = '';

  function moved(m) {
    n = m.world.n;
    const own = m.from === me, again = pending?.again;
    if (own) pending = null;
    if (own && key(m.world.zone, m.world.seed) === here && !again) return;
    if (own && again) { propose(again.how, again.extra, again.places, again.after); return; }
    pending = null;
    if (m.extra?.load && m.world.zone !== 'level' && worldSeed !== m.world.level) follow({ ...m.world, zone: 'level', seed: m.world.level }, 'init', {}, 0);
    follow(m.world, m.how, m.extra || {}, m.from);
  }

  const dying = fall => fall && (fall.killed || fall.drain || fall.cause || fall.slide?.mouth && fall.slide.below);

  // One of the others has gone somewhere: along with them.
  function follow(world, how, extra, from) {
    const who = others.get(from), quick = !joined || how === 'init' || how === 'cut';
    applying = world;
    try {
      if (dying(state.fall)) { loseRun(); updateSurvivalHud(); }
      cancelFall();
      endDoorCinematic();
      if (world.zone === 'level') {
        leavePoolrooms();
        if (worldSeed !== world.seed) generateBackroomsLevel();
        else entered('level', worldSeed, how);
        state.pos.set(0, CONFIG.eyeHeight, .8);
        state.yaw = 0;
        state.pitch = -.04;
        beside({ x: 0, z: .8, yaw: 0, floor: 0 }, from);
        updateCameraTransform();
      } else if (quick) {
        if (world.zone === 'court') restartCourtyard(); else if (world.zone === 'game') restartGame(world.seed); else if (world.zone === 'zombies') restartZombies(world.seed); else restartPoolrooms();
        beside({ x: state.pos.x, z: state.pos.z, yaw: state.yaw, floor: state.floorY }, from);
      } else if (world.zone === 'court') {
        freeHands();
        beginWaking();
        beside({ x: state.pos.x, z: state.pos.z, yaw: state.yaw, floor: 0 }, from);
        state.fall.yaw = state.yaw;
        soundEngine.playCue('tapeStop');
      } else if (how === 'slide') ride(extra, from);
      else if (how === 'dive') {
        freeHands();
        state.fall = {
          dive: { x: state.pos.x, z: state.pos.z, water: 0 }, phase: 'under', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0,
          yaw: state.yaw, pitch: state.pitch, from: state.pos.clone(), counter: ''
        };
        sinkBelow();
        beside({ x: state.pos.x, z: state.pos.z, yaw: state.yaw, floor: poolrooms.world.settle(state.pos.x, state.pos.z) }, from);
        state.pos.y = -2.35;
        soundEngine.playPoolCue('under');
      } else {
        // The recording breaks off for everybody at the same moment.
        freeHands();
        const counter = $('hud-clock').textContent;
        state.fall = { phase: 'cut', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0, yaw: state.yaw, pitch: state.pitch, counter };
        tapeCut.counter.textContent = counter;
        soundEngine.playCue('tapeStop');
        setTapeCut('static');
        landPlayer();
        beside({ x: state.pos.x, z: state.pos.z, yaw: state.yaw, floor: 0 }, from);
        state.pos.y = state.floorY + .3;
        state.fall.yaw = motionRig.lastYaw = state.yaw;
      }
      if (world.zone !== 'level') poolrooms.floor = world.floor || 0;
    } finally { applying = null; }
    if (quick && joined) { jolt(); if (who) showToast('MOVED WITH ' + who.name); }
  }
  function jolt() {
    if (options.flicker !== 'OFF') glitchBurstTimer = options.flicker === 'REDUCED' ? .12 : .35;
    soundEngine.playCue('tapeStop');
  }

  // Down the same slide as the one ahead, a little later.
  function ride(extra, from) {
    freeHands();
    poolrooms.tube ||= PoolSlide.create(THREE);
    scene.add(poolrooms.tube.group);
    const { tube } = poolrooms, end = enterPoolrooms(true), side = extra.side < 0 ? -1 : 1;
    poolrooms.world.group.visible = false;
    tube.begin(side, false);
    tube.lay(tube.length, end.x, end.y, end.z, end.yaw);
    const wait = .7 + .8 * place(from), slide = {
      item: { model: {} }, tube: true, s: .4, joint: 0, below: true, growled: false, bitten: false, mouth: false, side,
      hall: { x: end.x, z: end.z }, velocity: new THREE.Vector3(), length: tube.length, yaw: end.yaw, wait, blank: wait - .3
    };
    const at = slidePoint(slide, slide.s);
    state.pos.set(at.x, at.y + .08, at.z);
    state.yaw = motionRig.lastYaw = at.yaw;
    state.pitch = -.3;
    state.fall = { slide, phase: 'ride', time: 0, speed: 1.3, roll: 0, shakeX: 0, shakeY: 0, yaw: state.yaw, pitch: state.pitch, counter: $('hud-clock').textContent };
    soundEngine.playPoolCue('under');
  }

  // 0, 1, 2 …: this player's turn among those who come after someone.
  const place = from => [me, ...others.keys()].filter(id => id !== from).sort((a, b) => a - b).indexOf(me);

  // Next to a spot, on the same floor, where nothing is in the way and nobody else will be put.
  function beside(base, from, last = false) {
    const slot = from === me ? -1 : place(from), test = new THREE.Vector3(), floorAt = (x, z) => inPoolrooms() ? poolrooms.world.settle(x, z, base.floor) : 0;
    const level = floorAt(base.x, base.z), mates = [...others.values()].filter(p => p.shown);
    let best = null;
    if (slot >= 0) for (let i = 0; i < 40 && !best; i++) {
      const angle = base.yaw + (slot + i) * 2.4, far = .95 + .14 * i, x = base.x + Math.sin(angle) * far, z = base.z + Math.cos(angle) * far;
      test.set(x, level + CONFIG.eyeHeight, z);
      resolvePlayerCollisions(test);
      if (Math.hypot(test.x - x, test.z - z) > .04 || Math.abs(floorAt(x, z) - level) > .35) continue;
      if (blocked(base, x, z, level) || mates.some(p => Math.hypot(p.eye.x - x, p.eye.z - z) < .7)) continue;
      best = { x, z };
    }
    // Wedged into a corner with no room for two: where everybody came in, rather than inside each other.
    if (!best && slot >= 0 && !last && arrival && Math.hypot(arrival.x - base.x, arrival.z - base.z) > 2) { beside({ ...arrival, floor: 0 }, 0, true); return; }
    best ||= base;
    state.pos.x = best.x;
    state.pos.z = best.z;
    state.yaw = base.yaw;
    state.floorY = floorAt(best.x, best.z);
    motionRig.lastYaw = state.yaw;
  }
  const sight = { ray: null };
  function blocked(base, x, z, level) {
    const ray = sight.ray ||= new THREE.Ray(), far = Math.hypot(x - base.x, z - base.z);
    ray.origin.set(base.x, level + 1.2, base.z);
    ray.direction.set((x - base.x) / far, 0, (z - base.z) / far);
    if (inPoolrooms()) return (poolrooms.world.trace(ray.origin, ray.direction, far)?.distance ?? far) < far - .05;
    return blockedByWall(ray, far);
  }

  function settleIn() {
    if (inPoolrooms()) {
      const { world } = poolrooms;
      for (let i = 0; i < 400 && !world.ready(state.pos.x, state.pos.z); i++) world.update(0, state.pos, 50);
    }
    state.pos.y = standHeight();
    resolvePlayerCollisions(state.pos);
    updateCameraTransform();
  }

  // Someone on their feet to be put next to.
  function mate() {
    const all = [...others.values()].filter(p => active(p) && p.shown && (p.mode === 'walk' || p.mode === 'swim'));
    return all.sort((a, b) => a.id - b.id)[0];
  }
  function joinIn() {
    const p = mate();
    if (!p || state.fall) return;
    beside({ x: p.eye.x, z: p.eye.z, yaw: p.pose.yaw, floor: p.pose.floor }, p.id);
    settleIn();
  }

  // After a death: the same place, next to one of the others, or where everybody came in.
  function comeBack() {
    if (!live()) return false;
    if (inPoolrooms()) {
      calmDrain();
      setUnderwater(0);
      poolrooms.world.group.visible = true;
    }
    const p = inPoolrooms() && mate();
    if (p) beside({ x: p.eye.x, z: p.eye.z, yaw: p.pose.yaw, floor: p.pose.floor }, p.id);
    else if (inPoolrooms()) beside({ x: arrival.x, z: arrival.z, yaw: arrival.yaw, floor: 0 }, me);
    else beside({ x: 0, z: .8, yaw: 0, floor: 0 }, 0);
    state.pos.y = dry(state.floorY + .3);
    state.stepTimer = 0;
    motionRig.stride = motionRig.weight = 0;
    state.pitch = motionRig.lastPitch = .2;
    state.fall.yaw = state.yaw;
    return true;
  }
  // Nobody wakes up below the surface.
  function dry(y) {
    if (!on || !inPoolrooms() || inCourtyard()) return y;
    const { world } = poolrooms;
    return world.depth(state.pos.x, state.pos.z) > 0 ? Math.max(y, world.level(state.pos.x, state.pos.z) + .14) : y;
  }

  function gather() {
    say('gather', { x: round(state.pos.x), z: round(state.pos.z), yaw: round(state.yaw), floor: round(state.floorY) });
  }

  // ------------------------------------------------------------ the players
  function modeNow() {
    const fall = state.fall;
    if (!fall && inGame()) return poolrooms.world.wet && !state.adminNoclip ? 'swim' : 'walk';
    if (!fall) return inPoolrooms() && !state.adminNoclip && poolrooms.world.depth(state.pos.x, state.pos.z) > .98 ? 'swim' : 'walk';
    const { phase } = fall;
    if (phase === 'cut') return 'gone';
    if (fall.down || fall.killed || fall.grabbed != null && phase !== 'dead') return 'dead';
    if (phase === 'dead' || phase === 'dark') return 'gone';
    if (fall.waking || phase === 'wake') return 'lie';
    if (fall.slide) return fall.slide.wait > 0 ? 'gone' : phase === 'mount' ? 'climb' : phase === 'ride' ? 'slide' : phase === 'surface' ? 'swim' : 'fall';
    if (fall.drain) return 'drag';
    if (fall.vault) return 'climb';
    if (fall.dive) return 'swim';
    return 'fall';
  }

  function report() {
    const drinking = motionRig.sip > 0, item = drinking ? { type: 'water' } : state.inventory[state.selectedSlot], creatures = [], message = {
      t: 's', z: round(real()), w: here, p: [round(state.pos.x), round(state.pos.y), round(state.pos.z)], r: [round(state.yaw), round(state.pitch)],
      g: round(state.floorY), m: modeNow(), h: Math.round(state.health)
    };
    if (state.crouchAmount > .02) message.c = round(state.crouchAmount, 100);
    if (item && !state.fall) { message.i = item.type; const aim = arms.state.aim; if (aim > .02) message.a = round(aim, 100); }
    if (state.flashlightOn) message.l = 1;
    // What the hands are busy with, and how far it is to the next footstep.
    if (message.m === 'walk') message.f = round(state.stepTimer, 100);
    const busy = (state.watchInspect ? 1 : 0) + (state.doorCinematic ? 2 : 0) + (state.interactionHeld && state.interactionTarget && !state.interactionTarget.hint && !state.doorCinematic ? 4 : 0) + (clock < slowUntil ? 8 : 0);
    if (busy) message.b = busy;
    if (drinking) message.u = round(motionRig.sip, 100);
    else if (item?.reloadUntil > state.elapsedSeconds) message.o = [round(state.elapsedSeconds - item.reloadStart, 100), item.reloadEmpty ? 1 : 0, item.reloadCount || 1];
    if (laserFx?.dot.visible) message.j = round(laserFx.reach);
    if (state.fall?.killed && myBlow) message.d = myBlow;
    if (state.adminNoclip) message.x = 1;
    if (state.fall?.drain) { const { wrap, squeeze, close } = poolrooms.monster.grip; message.k = [round(wrap), round(squeeze), round(close)]; }
    for (const creature of rebarMonsters) {
      const d = creature.userData, p = creature.position, now = state.elapsedSeconds;
      if (!creature.parent || !d.netId || mirrors(creature)) continue;
      creatures.push([d.netId, round(p.x), round(p.y), round(p.z), round(creature.rotation.y), MODES.indexOf(d.mode || 'idle'), round(d.moveSpeed || 0, 10000),
        round(Math.max(0, (d.stunnedUntil || 0) - now)), round(Math.max(0, (d.downUntil || 0) - now)), round(Math.min(9, now - (d.downAt || -9))),
        round(d.phase), round(d.jumpProgress ?? -1), round(d.jumpDuration)]);
    }
    if (creatures.length) message.q = creatures;
    if (inCourtyard()) {
      const { company, visitor } = poolrooms.court;
      if (visitor.on && company.owner) message.v = [round(visitor.x), round(visitor.y), round(visitor.z), round(visitor.burn, 100)];
      if (visitor.on && !company.owner && company.sees) message.e = company.burns ? 2 : 1;
    }
    post(message);
  }
  const MODES = ['idle', 'roaming', 'chasing', 'stunned'];

  function state_(m) {
    const p = others.get(m.from);
    if (!p) return;
    if (p.w !== m.w) p.past.length = 0;
    p.w = m.w;
    p.health = m.h;
    const at = stamp(p, m.z);
    p.past.push({
      at, q: m.q, x: m.p[0], y: m.p[1], z: m.p[2], yaw: m.r[0], pitch: m.r[1], floor: m.g, mode: m.m, crouch: m.c || 0, aim: m.a || 0,
      item: m.i || null, light: !!m.l, ghost: !!m.x, grip: m.k || null,
      beat: m.f, busy: m.b || 0, sip: m.u || 0, reload: m.o || null, blow: m.d || null, beam: m.j || 0
    });
    if (p.past.length > 24) p.past.shift();
    if (m.w !== here) return;
    if (inCourtyard()) {
      const { court } = poolrooms, { company } = court;
      if (m.v) { p.visits = true; quietly(() => court.guest(m.v)); }
      else if (p.visits) { p.visits = false; court.guest(null); }
      if (m.e && company.owner) { company.seenBy = court.clock + .3; if (m.e === 2) company.burnBy = court.clock + .3; }
    }
  }

  // Reports carry the time at which they were made. Everyone else is shown on that time line, a little
  // behind, so it does not matter that one report takes longer than the next. How far behind follows
  // from how unevenly they have been coming in.
  const real = () => performance.now() / 1000;
  function stamp(p, sentAt) {
    const off = real() - sentAt;
    if (p.off === undefined || Math.abs(off - p.off) > 2) Object.assign(p, { off, late: 0, play: undefined, past: [] });
    p.off = off < p.off ? off : p.off + (off - p.off) * .004;
    p.late = Math.max(off - p.off, p.late - .004);
    return sentAt;
  }
  // One clock for everything that should happen at the same moment everywhere: the host's.
  const time = () => real() - (host === me ? 0 : others.get(host)?.off || 0);
  const behind = p => Math.min(.40, .085 + (p.late || 0) * 1.05);
  function runOn(p, dt) {
    const want = real() - p.off - behind(p), gap = want - p.play;
    if (!(Math.abs(gap) < .6)) { p.play = want; return; }
    // Never stops or leaps to make up for something, only goes a little faster or slower.
    p.play += dt + Math.max(-.12 * dt, Math.min((gap > .2 ? .5 : .12) * dt, gap));
  }
  // Runs something once that player's figure has got to where it happened.
  const queue = [];
  function later(p, m, run) {
    const at = m.z === undefined || p.play === undefined ? -1 : m.z;
    queue.push({ p, at, limit: clock + .6, w: here, run });
  }
  function catchUp() {
    for (let i = 0; i < queue.length; i++) {
      const { p, at, limit, w, run } = queue[i];
      if (p.play < at && clock < limit) continue;
      queue.splice(i--, 1);
      if (w === here && others.get(p.id) === p) quietly(run);
    }
  }
  // Rate of change at the middle of three reports, such that the curve through them never overshoots.
  function rate(a, b, c, name) {
    if (!a || !c || b.at <= a.at || c.at <= b.at) return a && b.at > a.at ? (b[name] - a[name]) / (b.at - a.at) : c && c.at > b.at ? (c[name] - b[name]) / (c.at - b.at) : 0;
    const u = (b[name] - a[name]) / (b.at - a.at), v = (c[name] - b[name]) / (c.at - b.at);
    return u * v <= 0 ? 0 : 2 * u * v / (u + v);
  }
  function curve(name, a, from, to, d, k) {
    const time = to.at - from.at, u = rate(a, from, to, name) * time, v = rate(from, to, d, name) * time, k2 = k * k, k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * from[name] + (k3 - 2 * k2 + k) * u + (3 * k2 - 2 * k3) * to[name] + (k3 - k2) * v;
  }

  // Where the player was a moment ago, between two reports.
  function between(p, time) {
    const { past } = p;
    let b = past.findIndex(s => s.at >= time);
    if (b < 0) b = past.length - 1;
    const to = past[b], from = past[Math.max(0, b - 1)], k = to.at > from.at ? Math.min(1, Math.max(0, (time - from.at) / (to.at - from.at))) : 1, out = p.pose ||= { speed: 0 };
    p.span = { from, to, k };
    const index = past.indexOf(from), a = past[index - 1], d = past[index + 2], far = (u, v) => !u || !v || Math.hypot(u.x - v.x, u.z - v.z) > 2;
    const jump = Math.hypot(to.x - from.x, to.z - from.z) > 5 || (from.mode === 'gone') !== (to.mode === 'gone') ? 1 : k, mix = (u, v) => u + (v - u) * jump;
    Object.assign(out, k < .5 ? from : to, {
      x: jump === k && from !== to && !far(from, to) ? curve('x', far(a, from) ? null : a, from, to, far(to, d) ? null : d, k) : mix(from.x, to.x), y: mix(from.y, to.y),
      z: jump === k && from !== to && !far(from, to) ? curve('z', far(a, from) ? null : a, from, to, far(to, d) ? null : d, k) : mix(from.z, to.z), floor: mix(from.floor, to.floor), pitch: mix(from.pitch, to.pitch),
      yaw: from.yaw + Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw)) * jump, crouch: mix(from.crouch, to.crouch), aim: mix(from.aim, to.aim),
      beat: from.beat === undefined || to.beat === undefined ? undefined : (from.beat + (to.beat - from.beat + 1) % 1 * jump) % 1,
      beam: from.beam && to.beam && Math.abs(from.beam - to.beam) < 1 ? mix(from.beam, to.beam) : k < .5 ? from.beam : to.beam,
      sip: from.sip && to.sip ? mix(from.sip, to.sip) : k < .5 ? from.sip : to.sip,
      reload: from.reload && to.reload && to.reload[0] > from.reload[0] ? [mix(from.reload[0], to.reload[0]), to.reload[1], to.reload[2]] : k < .5 ? from.reload : to.reload,
      grip: from.grip && to.grip ? from.grip.map((v, i) => mix(v, to.grip[i])) : k < .5 ? from.grip : to.grip
    });
    // Nothing new has come in: a walking player goes on for a moment, and then eases over to where it really was.
    const over = Math.min(.14, time - to.at), before = past[past.length - 2];
    if (over > 0 && to === past[past.length - 1] && before && to.mode === 'walk' && !far(before, to) && to.at > before.at) {
      const left = over - over * over / .28, vx = (to.x - before.x) / (to.at - before.at), vz = (to.z - before.z) / (to.at - before.at);
      if (!blocked({ x: to.x, z: to.z }, to.x + vx * left, to.z + vz * left, to.floor)) { out.x += vx * left; out.z += vz * left; }
      p.ahead = true;
    } else if (p.ahead) {
      p.ahead = false;
      if (p.at && Math.hypot(p.at.x - out.x, p.at.z - out.z) < 1.5) p.slack = [p.at.x - out.x, p.at.z - out.z];
    }
    if (p.slack) { out.x += p.slack[0]; out.z += p.slack[1]; }
    return out;
  }

  // The things themselves, as the player's own hands hold them.
  function makeItem(type) {
    if (type === 'pistol') return createPlayerPistolViewmodel();
    if (type === 'm4a1') return createPlayerRifleViewmodel();
    if (type === 'shotgun') return createPlayerShotgunViewmodel();
    if (type === 'taser') return createPlayerTaserViewmodel();
    const bottle = makeBottle(), holder = new THREE.Group();
    bottle.scale.setScalar(.5);
    bottle.position.y = -.095;
    holder.add(bottle);
    return holder;
  }

  // Seen, or seen in the water of the Poolrooms (its surface is at -0.15).
  const inView = ball => {
    if (seen.intersectsSphere(ball)) return true;
    if (!inPoolrooms()) return false;
    ball.center.y = 2 * -0.15 - ball.center.y;
    return seen.intersectsSphere(ball);
  };
  // With room for the beam of the lamp.
  const crowd = [], V = new THREE.Vector3(), seen = new THREE.Frustum(), projected = new THREE.Matrix4(), around = new THREE.Sphere(new THREE.Vector3(), 4.2);
  function show(dt) {
    let lit = null, best = 1e9;
    crowd.length = 0;
    camera.updateMatrixWorld();
    seen.setFromProjectionMatrix(projected.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const p of others.values()) {
      if (!p.body && PlayerAvatar.ready) {
        p.body = PlayerAvatar.create(THREE, p.name, color(p.id), makeItem);
        scene.add(p.body.group);
      }
      const was = p.shown;
      p.shown = !!p.past.length && p.playing && p.w === here;
      if (p.past.length) {
        runOn(p, dt);
        if (p.slack) { const k = Math.exp(-dt * 9); p.slack[0] *= k; p.slack[1] *= k; if (Math.hypot(...p.slack) < .002) p.slack = null; }
        const s = between(p, p.play);
        const moved = p.at ? Math.hypot(s.x - p.at.x, s.z - p.at.z) : 0;
        if (dt > 0) s.speed += ((moved > 2 ? 0 : moved / dt) - s.speed) * (1 - Math.exp(-dt * 10));
        (p.at ||= {}).x = s.x;
        p.at.z = s.z;
        p.eye.set(s.x, s.y, s.z);
        p.mode = s.mode;
        if (s.mode === 'gone') p.shown = false;
        if (p.shown && p.body) {
          // Something with claws rather than a shot: away from the nearest creature.
          if (p.felt - p.health >= 4 && clock - (p.hitAt ?? -9) > .8) {
            const by = rebarMonsters.find(c => c.parent && Math.hypot(c.position.x - s.x, c.position.z - s.z) < 2.6);
            if (by && !inPoolrooms()) struck(p, V.set(s.x - by.position.x, 0, s.z - by.position.z).normalize());
          }
          p.felt = p.health;
          Object.assign(s, { id: p.id, time: time(), talk: p.voice ? p.voice.level > .02 && p.voice.quiet === 1 : false, health: p.health, watch: s.busy & 1, push: s.busy & 2, reach: s.busy & 4, shock: s.busy & 8 });
          s.ground ||= (x, z) => inPoolrooms() ? poolrooms.world.footing(x, z, s.floor) : 0;
          // Word of it comes ahead of the moment that is being shown.
          if (p.fell && (clock - p.fell.at > 1.5 || s.mode === 'dead')) { if (s.mode !== 'dead') p.fell = null; }
          else if (p.fell && (s.mode === 'walk' || s.mode === 'swim')) s.mode = 'dead';
          if (s.mode === 'dead') { s.blow = blowOf(p.fell?.blow || s.blow); s.around = p.around ||= surroundings(s); } else p.around = null;
          const pool = inPoolrooms() && s.mode !== 'slide' && s.mode !== 'climb' && poolrooms.world;
          p.body.pond.value = pool && pool.depth(s.x, s.z) > 0 ? pool.level(s.x, s.z) : -99;
          p.body.update(dt, s, camera);
          if (s.mode === 'dead') { if (inGame()) p.body.doll?.haul(poolrooms.world.holding(s.x, s.z)); lead(p); }
          if (inPoolrooms()) p.body.stray.copy(poolrooms.haze).multiplyScalar(.35).addScalar(.30 * Math.min(1, poolrooms.armLight || 0)); else p.body.stray.setScalar(0);
        }
        if (p.shown) {
          crowd.push({ x: s.x, y: s.y, z: s.z, yaw: s.yaw, floor: s.floor });
          const far = camera.position.distanceTo(p.eye);
          if (s.light && s.mode !== 'dead' && far < best && far < 30) { best = far; lit = p; }
        }
      }
      // Someone behind the camera is not drawn at all.
      if (p.body) { around.center.copy(p.body.lying || p.eye).y -= p.body.lying ? 0 : .7; p.body.group.visible = p.shown && inView(around); }
      beam(p);
      if (was && !p.shown && p.den && p.mode !== 'drag') loosen(p);
      if (p.voice) carry(p);
      if (p.den) hold(p, dt);
    }
    if (light) {
      light.intensity += ((lit ? 1.35 : 0) - light.intensity) * (1 - Math.exp(-dt * 12));
      if (lit) {
        const s = lit.pose, flat = Math.cos(s.pitch);
        light.position.set(s.x - Math.sin(s.yaw) * .3, s.y, s.z - Math.cos(s.yaw) * .3);
        light.target.position.set(s.x - Math.sin(s.yaw) * flat * 5, s.y + Math.sin(s.pitch) * 5, s.z - Math.cos(s.yaw) * flat * 5);
        light.target.updateMatrixWorld();
      }
    }
  }
  // The laser of the pistol: the spot wherever it points, the beam once the weapon is up.
  function beam(p) {
    const reach = p.shown && p.body ? p.pose.beam : 0;
    if (!reach && !p.beam) return;
    if (!p.beam) {
      const geometry = new THREE.BufferGeometry(), look = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false };
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      p.beam = { line: new THREE.Line(geometry, new THREE.LineBasicMaterial({ ...look, color: 0x8c1a10 })), dot: new THREE.Mesh(new THREE.CircleGeometry(.5, 14), new THREE.MeshBasicMaterial({ ...look, color: 0xff2c1c, opacity: .95, side: THREE.DoubleSide })) };
      p.beam.line.frustumCulled = p.beam.dot.frustumCulled = false;
      scene.add(p.beam.line, p.beam.dot);
    }
    const { line, dot } = p.beam;
    dot.visible = reach > 0;
    line.visible = reach > 0 && p.pose.aim > .35;
    if (!reach) return;
    const { yaw, pitch, aim } = p.pose, flat = Math.cos(pitch) * reach;
    dot.position.set(p.eye.x - Math.sin(yaw) * flat, p.eye.y + Math.sin(pitch) * reach, p.eye.z - Math.cos(yaw) * flat);
    dot.scale.setScalar(.012 + camera.position.distanceTo(dot.position) * .0032);
    dot.lookAt(camera.position);
    if (!line.visible) return;
    const start = p.body.barrel(new THREE.Vector3()), { position } = line.geometry.attributes;
    position.setXYZ(0, start.x, start.y, start.z);
    position.setXYZ(1, dot.position.x, dot.position.y, dot.position.z);
    position.needsUpdate = true;
    line.material.opacity = .4 * Math.min(1, (aim - .35) * 2.5);
  }
  // A dead body goes over to the side the player went, or to the nearest one with room for it.
  // What a falling body meets: floors, walls, steps, and water that carries it.
  const bodyAt = new THREE.Vector3(), bodyWay = new THREE.Vector3();
  function surroundings(s) {
    if (!inPoolrooms()) {
      const near = b => b.minX < s.x + 5 && b.maxX > s.x - 5 && b.minZ < s.z + 5 && b.maxZ > s.z - 5;
      // The body falls into an opened hole in the floor as well.
      return { floor: (x, z) => holeAt(x, z) ? -9 : 0, boxes: state.colliders.filter(near) };
    }
    const { world } = poolrooms;
    return {
      floor(x, z, y) {
        // The footing of a swimmer is the surface; a body goes by the bottom.
        if (world.bottom && world.level) { const top = world.level(x, z), bed = world.bottom(x, z); if (bed < top && y < top + .5) return bed; }
        return world.footing(x, z, y);
      },
      water: (x, z) => world.level && world.bottom && world.bottom(x, z) < world.level(x, z) ? world.level(x, z) : -99,
      hit(origin, way, range) {
        const found = world.trace(bodyAt.fromArray(origin), bodyWay.fromArray(way), range);
        return found && !found.water && !found.float && found.normal ? { distance: found.distance, normal: found.normal.toArray() } : null;
      }
    };
  }
  // One lamp for whichever of the others is nearest. It is always there: adding a light later
  // would make the browser build every material again.
  function lampFor() {
    const lamp = new THREE.SpotLight(0xfff6dc, 0, 20, Math.PI / 5.4, .5, 1.3);
    lamp.position.set(0, -50, 0);
    scene.add(lamp, lamp.target);
    return lamp;
  }

  // Bodies are solid, softly.
  function elbow(dt) {
    if (!live() || state.fall || state.adminNoclip) return;
    for (const p of others.values()) {
      if (!p.shown || p.pose.ghost || Math.abs(p.eye.y - state.pos.y) > 1.3 || p.mode !== 'walk' && p.mode !== 'swim') continue;
      const dx = state.pos.x - p.eye.x, dz = state.pos.z - p.eye.z, d = Math.hypot(dx, dz);
      if (d >= .52) continue;
      const push = Math.min(.52 - d, dt * 2.4), side = me > p.id ? 1 : -1;
      state.pos.x += (d > .01 ? dx / d : side) * push;
      state.pos.z += (d > .01 ? dz / d : 0) * push;
    }
  }

  // ------------------------------------------------------------ sounds
  // How far each of them carries. Anything not listed is meant for the player alone.
  const REACH = {
    drink: 6, swing: 8, hit: 12, magOut: 9, magIn: 9, slideForward: 9, rifleOut: 10, rifleIn: 10, boltHome: 11, shellIn: 9, pumpBack: 14, pumpHome: 14, hull: 6, empty: 8, casing: 6, click: 5,
    splash: 24, under: 8, gurgle: 9, seize: 20, bite: 22, joint: 16, growl: 24, page: 5,
    slither: 12, land: 14, pry: 18, wrench: 18, burst: 24, retreat: 14, breath: 8, dump: 24
  };
  const heardFrom = (p, reach) => p.w !== here || !p.past.length ? 0 : 1 / (1 + (Math.hypot(p.eye.x - state.pos.x, p.eye.y - state.pos.y, p.eye.z - state.pos.z) / reach * 2.2) ** 2);
  const from = p => ({ x: p.eye.x, y: p.eye.y - .3, z: p.eye.z });
  function cue(kind, strength = 1) {
    if (replay || !on || !joined || !REACH[kind] || kind === 'click' && state.menuOpen) return;
    say('cue', { c: kind, s: round(strength) });
  }
  function foot(run, depth) {
    if (replay || !on) return;
    if (hushed) { hushed = false; return; }
    say('foot', { r: run ? 1 : 0, d: depth === null ? -1 : round(depth, 100) });
  }
  function stepOf(p, run, depth) {
    const level = heardFrom(p, 13), e = soundEngine, { ctx } = e;
    if (level < .03 || !ctx || !e.initialized || e.muted) return;
    const panned = out => {
      const gain = ctx.createGain(), place = ctx.createPanner(), at = from(p);
      gain.gain.value = level;
      place.panningModel = 'HRTF';
      place.rolloffFactor = 0;
      if (place.positionX) { place.positionX.value = at.x; place.positionY.value = p.pose.floor; place.positionZ.value = at.z; } else place.setPosition(at.x, p.pose.floor, at.z);
      gain.connect(place);
      place.connect(out);
      return gain;
    };
    if (depth >= 0) { e.playPoolStep(depth, run, panned); return; }
    const all = Object.keys(e.footstepBuffers).filter(name => /^footstep_\d+$/.test(name) && e.footstepBuffers[name]);
    if (!all.length) return;
    let pick = Math.floor(Math.random() * all.length);
    if (all[pick] === p.lastStep) pick = (pick + 1) % all.length;
    p.lastStep = all[pick];
    const source = ctx.createBufferSource();
    source.buffer = e.footstepBuffers[all[pick]];
    source.playbackRate.value = (run ? 1.07 : .97) + Math.random() * .05;
    source.connect(panned(e.masterGain));
    source.start();
  }
  // Voices come from where the player stands, dull and faint through a wall.
  const voices = new Map(), through = new THREE.Ray();
  let voicesAsked = false;
  function loadVoices() {
    if (voicesAsked) return;
    voicesAsked = true;
    const script = document.createElement('script');
    script.src = 'sounds/player_voices.js';
    script.onerror = () => { voicesAsked = false; };
    document.head.appendChild(script);
  }
  async function voiceOf(id) {
    if (!voices.has(id)) {
      const text = window.playerVoices?.[id];
      if (!text || !soundEngine.ctx) return null;
      voices.set(id, soundEngine.ctx.decodeAudioData(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer).catch(() => null));
    }
    return voices.get(id);
  }
  function walled(p) {
    through.origin.copy(state.pos);
    through.direction.copy(p.eye).sub(state.pos);
    const far = through.direction.length();
    if (far < .6 || p.mode === 'gone') return false;
    through.direction.divideScalar(far);
    return blockedByWall(through, far);
  }
  async function talk(p, id) {
    const buffer = await voiceOf(id), e = soundEngine, { ctx } = e;
    hush(p);
    if (!buffer || !e.initialized || e.muted || others.get(p.id) !== p) return;
    const source = ctx.createBufferSource(), dull = ctx.createBiquadFilter(), gain = ctx.createGain(), place = ctx.createPanner();
    source.buffer = buffer;
    dull.type = 'lowpass';
    place.panningModel = 'HRTF';
    place.rolloffFactor = 0;
    gain.gain.value = 0;
    [source, dull, gain, place, e.masterGain].reduce((a, b) => (a.connect(b), b));
    const voice = p.voice = { id, source, dull, gain, place, quiet: id.startsWith('breathing') ? .4 : 1, at: 0, walled: false };
    source.onended = () => { for (const node of [source, dull, gain, place]) node.disconnect(); if (p.voice === voice) p.voice = null; };
    carry(p);
    source.start();
  }
  function hush(p) { const { voice } = p; p.voice = null; try { voice?.source.stop(); } catch (e) { /* had not begun */ } }
  function carry(p) {
    const { voice } = p, { currentTime: now } = soundEngine.ctx, { place } = voice, at = from(p);
    if (clock > voice.at) { voice.at = clock + .12; voice.walled = walled(p); }
    voice.level = heardFrom(p, 14) * voice.quiet * (voice.walled ? .5 : 1) * 1.15;
    if (place.positionX) { place.positionX.value = at.x; place.positionY.value = p.eye.y - .1; place.positionZ.value = at.z; } else place.setPosition(at.x, p.eye.y - .1, at.z);
    voice.gain.gain.setTargetAtTime(voice.level, now, .03);
    voice.dull.frequency.setTargetAtTime(voice.walled ? 620 : 9000 / (1 + (Math.hypot(at.x - state.pos.x, at.z - state.pos.z) / 16) ** 2), now, .05);
  }
  function voice(id) { if (!replay) say('voice', { id }); }
  // A line that belongs to the player a creature has just seen is spoken by them.
  function divert(id) {
    if (!prey) return false;
    say('speak', { to: prey.id, id });
    return true;
  }

  // ------------------------------------------------------------ creatures
  // Each is moved by the game of one player: the nearest one, who can hand it on.
  function owner(creature) {
    const id = creature.userData.owner, p = others.get(id);
    return id === me && joined || p && p.playing && !p.away ? id : host;
  }
  const mirrors = creature => live() && !!creature.userData.netId && owner(creature) !== me;

  function born(creature, id) {
    const d = creature.userData;
    d.netId = id || (replay ? null : me + '-' + ++count);
    if (id === 'home') { if (waiting.has('home')) d.owner = waiting.get('home'); return creature; }
    d.owner = me;
    tellBorn(creature);
    return creature;
  }
  function tellBorn(creature) {
    const { netId } = creature.userData, p = creature.position;
    say('born', { id: netId, x: round(p.x), z: round(p.z), r: round(creature.rotation.y), owner: me }, 'm:' + netId, 'level');
  }
  const waiting = new Map();

  // The one this creature is after, if that is someone else.
  function target(creature) {
    if (!live()) return null;
    const p = creature.position, away = eye => Math.hypot(eye.x - p.x, eye.z - p.z);
    let best = joined && !state.fall ? away(state.pos) : 1e6, found = null;
    for (const other of others.values()) {
      if (!active(other) || !other.shown || other.mode !== 'walk' || other.pose.ghost) continue;
      const d = away(other.eye);
      if (d < best) { best = d; found = other; }
    }
    return found;
  }
  // Runs a piece of the game as if the player stood where the other one is.
  function as(who, run) {
    if (!who) return run();
    const { pos, fall } = state, before = prey;
    prey = who;
    state.pos = who.eye;
    state.fall = null;
    try { return run(); } finally { state.pos = pos; state.fall = fall; prey = before; }
  }

  // The same moment of the same player's game as is shown of that player.
  function steer(creature, dt) {
    const d = creature.userData, p = creature.position, now = state.elapsedSeconds, span = others.get(owner(creature))?.span, of = one => one?.q?.find(data => data[0] === d.netId);
    d.seesPlayer = false;
    const from = of(span?.from) || of(span?.to), to = of(span?.to) || from;
    if (!from) { d.moveSpeed = 0; return 'idle'; }
    const { k } = span, late = k < .5 ? from : to, mix = i => from[i] + (to[i] - from[i]) * k, turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
    const x = mix(1), z = mix(3), far = Math.hypot(x - p.x, z - p.z), ease = far > 4 ? 1 : 1 - Math.exp(-dt * 30);
    p.x += (x - p.x) * ease;
    p.z += (z - p.z) * ease;
    creature.rotation.y += turn(creature.rotation.y, from[4] + turn(from[4], to[4]) * k) * ease;
    d.moveSpeed = late[6];
    d.wasChasing = late[5] === 2;
    d.stunnedUntil = late[7] > 0 ? now + late[7] : 0;
    d.downUntil = late[8] > 0 ? now + late[8] : 0;
    if (late[8] > 0) d.downAt = now - late[9];
    // In step with the game that moves it; it never hops of its own accord.
    const step = mix(10) - d.phase;
    d.phase += Math.abs(step) > .5 ? step : step * (1 - Math.exp(-dt * 24)) - dt;
    d.jumpRequested = false;
    d.jumpTimer = 9;
    const hop = from[11] >= 0 && to[11] >= from[11] ? mix(11) : late[11];
    if (hop >= 0) {
      d.jumpDuration = late[12];
      d.jumpProgress = Math.max(0, Math.min(.999, hop) - dt / d.jumpDuration);
    }
    const box = d.bodyCollider;
    box.minX = p.x - .42; box.maxX = p.x + .42; box.minZ = p.z - .42; box.maxZ = p.z + .42;
    // A hop once begun is finished, also when the report falls between two strides.
    return d.jumpProgress != null && late[5] !== 3 ? 'chasing' : MODES[late[5]] || 'idle';
  }

  let handAt = 0;
  function handOver() {
    if (clock < handAt || !live()) return;
    handAt = clock + 1;
    for (const creature of rebarMonsters) {
      const d = creature.userData, p = creature.position;
      if (!d.netId || owner(creature) !== me) continue;
      let best = joined ? Math.hypot(state.pos.x - p.x, state.pos.z - p.z) * .7 - 2 : 1e6, to = null;
      for (const other of others.values()) {
        const far = Math.hypot(other.eye.x - p.x, other.eye.z - p.z);
        if (active(other) && far < best) { best = far; to = other; }
      }
      if (!to) { if (d.owner !== me) { d.owner = me; say('own', { id: d.netId, owner: me }, 'o:' + d.netId, 'level'); } continue; }
      d.owner = to.id;
      say('own', { id: d.netId, owner: to.id }, 'o:' + d.netId, 'level');
    }
  }

  // Which recording it was goes along, so that everyone hears it say the same.
  function growl(creature, kind, variant, take) {
    if (!live() || !creature.userData.netId || replay) return false;
    if (mirrors(creature)) return 'elsewhere';
    say('growl', { id: creature.userData.netId, c: kind, v: variant, n: take });
    return true;
  }
  const creatureOf = id => rebarMonsters.find(c => c.userData.netId === id);
  // Hits on a creature that another game moves are passed on to it.
  function reportHit(creature, what) {
    if (!mirrors(creature)) return false;
    say('strike', { to: owner(creature), id: creature.userData.netId, ...what });
    return true;
  }

  // ------------------------------------------------------------ shots
  // To the body and to the head. The shotgun's is for each pellet.
  const HURT = { pistol: [25, 60], m4a1: [17, 42], shotgun: [9, 15], taser: [10, 10] };
  const forceOf = f => Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 1;
  const few = (value, most) => Number.isInteger(value) ? Math.max(0, Math.min(most, value)) : 0;
  const low = new THREE.Vector3(), high = new THREE.Vector3(), onBody = new THREE.Vector3(), onRay = new THREE.Vector3();
  function meet(ray, shot) {
    for (const p of others.values()) {
      if (!p.shown || !p.body || p.pose.ghost || p.mode === 'dead') continue;
      // The body as it is seen: head to hips, hips to feet.
      const { top, hips, feet } = p.body.spots();
      let gap = ray.distanceSqToSegment(hips, top, onRay, onBody), head = onBody.distanceTo(top) < .23;
      const lower = ray.distanceSqToSegment(feet, hips, low, high);
      if (lower < gap) { gap = lower; onRay.copy(low); head = false; }
      if (gap > .28 ** 2) continue;
      const distance = Math.max(0, ray.origin.distanceTo(onRay) - .2);
      if (distance >= shot.distance) continue;
      Object.assign(shot, { distance, player: p, head, monster: null, door: false, water: false, float: null, normal: null, metal: false });
    }
    return shot;
  }
  function shotFired(kind, ray, shot, point, others = []) {
    if (!on) return;
    const end = point || ray.at(shot.distance, new THREE.Vector3()), mark = shot.normal && !shot.door && !shot.water && !shot.float && !shot.monster && !shot.player;
    const message = { c: kind, p: end.toArray().map(v => round(v)), d: ray.direction.toArray().map(v => round(v)) };
    if (mark && isGun(kind)) message.n = shot.normal.toArray().map(v => round(v));
    if (shot.monster || shot.player) message.hit = 1;
    if (shot.metal || shot.monster) message.metal = 1;
    if (shot.water) message.wet = 1;
    if (shot.player) { message.on = shot.player.id; if (rules.friendly) struck(shot.player, ray.direction, shot.head); }
    if (shot.float) message.float = poolrooms.world.afloatNear?.(end.x, end.z, 5).find(found => found.float === shot.float)?.id;
    if (others.length) message.more = others.map(([at, normal]) => [...at.toArray(), ...(normal ? normal.toArray() : [])].map(v => round(v)));
    say('shot', message);
  }
  // A hit throws the body the way the shot was going.
  function struck(p, way, head) {
    p.hitAt = clock;
    p.body?.flinch(head ? 1 : .75, way);
  }
  // Spent cases of the others: they fall, bounce once and stay for a while.
  const cases = [];
  function eject(p, gun) {
    const from = p.body?.ejection(new THREE.Vector3());
    if (!from) return;
    let one = cases.length < 40 ? null : cases.shift();
    if (!one) {
      const { geometry, material } = casings.list[0];
      one = new THREE.Mesh(geometry, material);
      one.userData = { v: new THREE.Vector3() };
      scene.add(one);
    }
    cases.push(one);
    Object.assign(one, gun.hull ? casings.hull : casings.brass);
    one.scale.fromArray(gun.shell);
    const { yaw, floor } = p.pose, side = 1.5 + Math.random() * .6;
    one.position.copy(from);
    one.rotation.set(Math.PI / 2, yaw, 0);
    one.visible = true;
    Object.assign(one.userData, { left: 6, floor, spin: 14 + Math.random() * 12 });
    one.userData.v.set(Math.cos(yaw) * side + Math.sin(yaw) * .3, 1.3 + Math.random() * .5, -Math.sin(yaw) * side + Math.cos(yaw) * .3);
  }
  function dropCases(dt) {
    for (const one of cases) {
      const d = one.userData;
      if (!one.visible) continue;
      if ((d.left -= dt) < 0) { one.visible = false; continue; }
      if (!d.spin) continue;
      d.v.y -= 9.8 * dt;
      one.position.addScaledVector(d.v, dt);
      one.rotation.x += d.spin * dt;
      one.rotation.z += d.spin * .6 * dt;
      if (one.position.y > d.floor + .008) continue;
      one.position.y = d.floor + .008;
      if (d.v.y < -.9) { d.v.y *= -.32; d.v.x *= .5; d.v.z *= .5; d.spin *= .6; }
      else { d.spin = 0; one.rotation.x = Math.PI / 2; one.rotation.z = 0; }
    }
  }
  const trails = [];
  function trail(start, end, taser) {
    let one = trails.find(t => t.left <= 0);
    if (!one) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(17 * 3), 3));
      one = { line: new THREE.Line(geometry, new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })), left: 0 };
      one.line.frustumCulled = false;
      scene.add(one.line);
      trails.push(one);
    }
    const { position } = one.line.geometry.attributes, rough = taser ? .09 : 0;
    for (let i = 0; i <= 16; i++) {
      const k = i / 16, r = i && i < 16 ? rough : 0, off = () => (Math.random() - .5) * 2 * r;
      position.setXYZ(i, start.x + (end.x - start.x) * k + off(), start.y + (end.y - start.y) * k + off(), start.z + (end.z - start.z) * k + off());
    }
    position.needsUpdate = true;
    one.line.material.color.setHex(taser ? 0x8bdeff : 0xffe4a8);
    one.left = one.full = taser ? .3 : .09;
    one.line.visible = true;
  }
  function seeShot(p, m) {
    if (!p.shown) return;
    const end = new THREE.Vector3(...m.p), way = new THREE.Vector3(...m.d), gun = isGun(m.c) ? GUNS[m.c] : null, taser = !gun, sound = gun ? gun.shot : 'zap';
    const start = p.body ? p.body.barrel(new THREE.Vector3()) : p.eye.clone();
    p.body?.kick();
    // A pump gun throws its hull out when the pump comes back.
    if (gun?.pumpBack) p.pumped = { gun, at: clock + FieldArms.items[m.c].gun.pump[1] };
    else if (gun) eject(p, gun);
    if (m.on && m.on !== me && rules.friendly && others.has(m.on)) struck(others.get(m.on), way);
    trail(start, end, taser);
    if (gun?.pellets && Array.isArray(m.more)) for (const one of m.more.slice(0, gun.pellets - 1)) {
      if (!Array.isArray(one) || !one.every(Number.isFinite) || one.length < 3) continue;
      const at = new THREE.Vector3(...one.slice(0, 3));
      trail(start, at, false);
      if (one.length < 6) continue;
      const normal = new THREE.Vector3(...one.slice(3, 6));
      spawnBulletDecal(at, normal);
      showImpact(at, normal, false, 2);
    }
    const level = heardFrom(p, taser ? 16 : 60);
    soundEngine.playEffect(sound, soundEngine.effectLevels[sound] * level, { from: from(p) });
    if (m.n) { spawnBulletDecal(end, new THREE.Vector3(...m.n)); showImpact(end, new THREE.Vector3(...m.n), !!m.metal); }
    else if (!taser && !m.wet && !m.float) showImpact(end, way.clone().negate(), !!m.metal);
    if (m.float && poolrooms.world?.floatOf) { const float = poolrooms.world.floatOf(m.float); if (float) poolrooms.world.strike(float, way); }
  }
  function hitPlayer(shot, kind) {
    showToast((shot.head ? 'HEAD HIT // ' : 'HIT // ') + shot.player.name);
    if (rules.friendly) say('wound', { to: shot.player.id, c: kind, head: shot.head ? 1 : 0, ...(shot.pellets ? { n: shot.pellets, h: shot.heads, f: round(shot.force) } : {}) });
  }
  // Of all who see a body fall, the first in the room says where it goes, so that it ends up in one place.
  const LEAD = ['waist', 'head', 'handL', 'handR', 'footL', 'footR'], ledAt = new THREE.Vector3();
  function lead(p) {
    const { doll } = p.body;
    if (!doll || !joined || clock < (p.leadAt || 0) || p.settled === doll) return;
    let more = false;
    for (const one of others.values()) if (one !== p && one.playing && one.w === here) { more = true; if (one.id < me) return; }
    if (!more) return;
    p.leadAt = clock + .1;
    if (doll.still) p.settled = doll;
    say('body', { of: p.id, p: LEAD.flatMap(name => doll.get(name, ledAt).toArray().map(v => round(v))) });
  }

  // The blow that killed this player: [way x, y, z, m/s, head, side]. Everyone's picture of the fall starts from it.
  let myBlow = null, lastWound = null;
  function fell() {
    if (!on) return;
    const { pos } = state;
    if (lastWound && clock - lastWound.at < .1) {
      const { from, head, kind } = lastWound, x = pos.x - from.x, z = pos.z - from.z, far = Math.hypot(x, z) || 1;
      // To which side of the middle it struck, from where the two are standing.
      myBlow = [round(x / far), .12, round(z / far), kind === 'taser' ? 1.1 : head ? 2.9 : 2.5, head ? 1 : 0, round(Math.sin((x + z) * 7))];
    } else {
      const by = inPoolrooms() ? null : rebarMonsters.filter(c => c.parent).map(c => [Math.hypot(c.position.x - pos.x, c.position.z - pos.z), c]).sort((a, b) => a[0] - b[0])[0];
      if (by && by[0] < 3.5) { const x = pos.x - by[1].position.x, z = pos.z - by[1].position.z, far = by[0] || 1; myBlow = [round(x / far), .30, round(z / far), 3.6, 0, round(Math.sin((x + z) * 7))]; }
      else myBlow = [round(-Math.sin(state.yaw)), 0, round(-Math.cos(state.yaw)), .7, 0, .3];
    }
    lastWound = null;
    say('fell', { b: myBlow });
  }
  const blowOf = b => Array.isArray(b) && b.length === 6 && b.every(Number.isFinite) ? { way: b.slice(0, 3).map(v => Math.max(-1, Math.min(1, v))), force: Math.max(0, Math.min(5, b[3])), zone: b[4] ? 'head' : 'body', side: Math.max(-1, Math.min(1, b[5])) } : null;
  function wounded(p, m) {
    if (!rules.friendly || !Object.hasOwn(HURT, m.c) || state.adminGodMode || state.fall || !joined) return;
    if (m.c === 'taser') slowUntil = clock + 2.5;
    const [body, head] = HURT[m.c], most = GUNS[m.c]?.pellets, struckBy = few(m.n, most), heads = few(m.h, struckBy);
    state.health = Math.max(0, state.health - (most ? Math.round(((struckBy - heads) * body + heads * head) * forceOf(m.f)) : m.head ? head : body));
    soundEngine.playCue('hit');
    glitchBurstTimer = .115;
    $('impact').animate([{ opacity: .84 }, { opacity: 0 }], 570);
    updateSurvivalHud();
    lastWound = { at: clock, from: p.pose ? { x: p.pose.x, z: p.pose.z } : p.eye, head: m.head, kind: m.c };
    if (state.health <= 0) beginDeath('SHOT BY ' + p.name);
    else { showToast(p.name + ' HIT YOU // HEALTH ' + state.health + '%'); speakPlayerLine('hurt'); }
  }

  // ------------------------------------------------------------ doors, things, drains, windows
  const lastDoors = new Map(), easing = new Map(), known = new Map(), takers = new Map();
  function door(id, angle, open, final) {
    if (!on || replay) return;
    const text = angle.toFixed(3) + open, last = lastDoors.get(id) || { text: '', at: -1 };
    if (last.text === text) return;
    // While it is moving ten times a second will do; where it comes to rest is always sent.
    lastDoors.set(id, last);
    if (!final && clock - last.at < .1) { last.late = [id, angle, open]; return; }
    Object.assign(last, { text, at: clock, late: null });
    say('door', { id, a: round(angle), o: open ? 1 : 0 }, 'd:' + id, 'level');
  }
  function flushDoors() {
    for (const last of lastDoors.values()) if (last.late && clock - last.at >= .1) { const [id, angle, open] = last.late; last.late = null; door(id, angle, open, true); }
  }
  function setDoor(id, angle, open, late) {
    roomDoorStates.set(id, { angle, open });
    for (const { label, object } of interactionTargets) {
      if (label !== 'ROOM DOOR' || object?.userData.roomId !== id || state.doorCinematic?.door === object) continue;
      object.userData.isOpen = open;
      object.userData.monsterAutoOpening = false;
      if (late) { object.userData.hinge.rotation.y = angle; object.userData.doorCollider.enabled = Math.abs(angle) < .93; }
      else easing.set(object, angle);
    }
  }
  function easeDoors(dt) {
    for (const [object, angle] of easing) {
      const { hinge, doorCollider } = object.userData;
      if (!object.parent || state.doorCinematic?.door === object || object.userData.monsterAutoOpening) { easing.delete(object); continue; }
      hinge.rotation.y += (angle - hinge.rotation.y) * (1 - Math.exp(-dt * 10));
      if (Math.abs(angle - hinge.rotation.y) < .004) { hinge.rotation.y = angle; easing.delete(object); }
      doorCollider.enabled = Math.abs(hinge.rotation.y) < .93;
    }
  }

  function sayHole(hole, open) {
    if (applying) return;
    const name = 'h:' + round(hole.x, 10) + ',' + round(hole.z, 10);
    say('hole', { x: round(hole.x), z: round(hole.z), o: open ? 1 : 0, ...(open ? {} : { drop: true }) }, name, 'level');
  }

  const itemOf = label => /TASER/.test(label) ? 'taser' : /PISTOL/.test(label) ? 'pistol' : /M4A1/.test(label) ? 'm4a1' : /SHOTGUN/.test(label) ? 'shotgun' : /WATER/.test(label) ? 'water' : null;
  function took(m, late) {
    const first = !takers.has(m.key);
    if (first) takers.set(m.key, m.from);
    if (m.from === me && !late) {
      if (first) return;
      // Two hands on it at once, and the other one was faster.
      const type = itemOf(m.label), at = type ? state.inventory.findIndex(item => item?.type === type) : -1;
      if (at < 0) return;
      const item = state.inventory[at];
      if (item.count > 1) item.count--;
      else { state.inventory[at] = null; if (state.selectedSlot === at) state.selectedSlot = -1; }
      updateSurvivalHud();
      showToast((others.get(takers.get(m.key))?.name || 'SOMEONE') + ' WAS FASTER');
      return;
    }
    if (collectedPickupKeys.has(m.key)) return;
    collectedPickupKeys.add(m.key);
    for (const { object } of interactionTargets) if (object?.userData.pickupKey === m.key) object.visible = false;
    if (!late && others.has(m.from)) showToast(others.get(m.from).name + ' TOOK ' + (m.label || 'SOMETHING'));
  }

  function den(what, item) {
    say('den', { c: what, x: round(item.x), z: round(item.z) });
  }
  const denBusy = item => [...others.values()].some(p => p.den && Math.hypot(p.den.item.x - item.x, p.den.item.z - item.z) < .5);
  function loosen(p) {
    p.den.monster.rest();
    scene.remove(p.den.monster.group);
    p.den = null;
    if (poolrooms.monster && !poolrooms.monster.item) poolrooms.world.openDrain(null);
  }
  function seeDen(p, m) {
    if (!inPoolrooms() || inCourtyard()) return;
    if (m.c === 'rest') { if (p.den) loosen(p); return; }
    if (!p.den) {
      const { world } = poolrooms, found = world.denNear(m.x, m.z, 1.5);
      if (!found) return;
      // It makes its sounds in the game of the player it is after, and they are sent from there.
      const monster = p.monster ||= DrainMonster.create(THREE, world.bottom, () => {}, true);
      scene.add(monster.group);
      monster.wake(found.item, p.eye);
      p.den = { monster, item: found.item, seized: false };
      if (!poolrooms.monster.item) world.openDrain(found.item, DrainMonster.HOLE);
    }
    if (m.c === 'seize') { p.den.seized = true; p.den.monster.seize(); }
  }
  const lens = new THREE.PerspectiveCamera(75, 1.6, .08, 60);
  lens.rotation.order = 'YXZ';
  function hold(p, dt) {
    const { monster } = p.den, s = p.pose;
    lens.position.copy(p.eye);
    lens.rotation.set(s.pitch, s.yaw, 0);
    lens.updateMatrixWorld(true);
    if (s.grip) [monster.grip.wrap, monster.grip.squeeze, monster.grip.close] = s.grip;
    monster.update(dt, p.eye, true, lens, scene.fog, renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)));
  }

  // Level 188: every player's game runs its share of the events and tells the others what changed.
  let gameAt = 0, courtAt = 0, floatAt = 0, clockAt = 0;
  const plainWindow = (name, value) => JSON.stringify(name[0] === 'w' ? value.map((v, i) => i === 5 ? 0 : v) : value);
  function watchPlace(dt) {
    const { world, pools, court } = poolrooms;
    // A game: the host's page moves its creatures and says where they are.
    if (inGame()) {
      world.rules.lead = !live() || host === me;
      if (live() && host === me && clock > gameAt) { gameAt = clock + .1; say('game', { g: 'hunters', v: world.report() }); }
      return;
    }
    if (inZombies()) return;
    pools.onRift = (cx, cz) => { rifts.push([cx, cz]); say('rift', { cx, cz }, 'rift:' + cx + ',' + cz); };
    pools.onGone = name => { vanished.push(name); say('gone', { c: name }, 'gone:' + name); };
    if (!live()) {
      // Alone again: all of it is this player's own.
      crowd.length = 0;
      if (!inCourtyard()) world.crowd = crowd;
      else Object.assign(court.company, { lead: true, share: 1 });
      return;
    }
    const playing = [...others.values()].filter(active);
    if (inCourtyard()) {
      Object.assign(court.company, { lead: host === me, share: playing.length + 1 });
      for (const { kind, x, z } of court.heard) if (kind !== 'ring') say('heard', { c: kind, x: round(x), z: round(z) });
      if (clock < courtAt) return;
      courtAt = clock + .15;
      const all = court.shared.read([]), first = !known.size;
      for (const [name, value] of all) {
        const text = plainWindow(name, value);
        if (known.get(name) === text) continue;
        known.set(name, text);
        if (!first) say('court', { c: name, v: value }, 'c:' + name);
      }
      return;
    }
    world.crowd = crowd;
    if (host === me && clock > clockAt) { clockAt = clock + 2; say('clock', { v: round(pools.clock) }); }
    // Whatever floats is moved by whoever is closest to it.
    if (clock > floatAt && playing.length) {
      floatAt = clock + .35;
      const { x, z } = state.pos, list = [];
      for (const { id, float } of pools.afloatNear(x, z, 9)) {
        const { x: a, z: b } = float.position, d = Math.hypot(a - x, b - z);
        if (crowd.some(other => Math.hypot(a - other.x, b - other.z) < d)) continue;
        list.push([id, round(a), round(b), round(float.rotation.y), round(float.userData.vx || 0), round(float.userData.vz || 0)]);
        if (list.length > 14) break;
      }
      if (list.length) say('floats', { v: list });
    }
    for (const [float, to] of drifting) {
      const k = 1 - Math.exp(-dt * 7);
      float.position.x += (to.x - float.position.x) * k;
      float.position.z += (to.z - float.position.z) * k;
      if ((to.left -= dt) < 0) drifting.delete(float);
    }
  }
  const drifting = new Map();

  // ------------------------------------------------------------ what the others do
  const ACTS = {
    // Heard when the foot is seen to come down; so are reloading, creatures and the rest.
    foot(p, m) { later(p, m, () => stepOf(p, !!m.r, m.d)); },
    cue(p, m) { later(p, m, () => ACTS.sound(p, m)); },
    sound(p, m) {
      const reach = REACH[m.c], level = reach ? heardFrom(p, reach) * m.s : 0;
      if (level > .03) {
        const e = soundEngine, wet = e.ctx && ['splash', 'dump', 'gurgle', 'under', 'slither'].includes(m.c) ? { out: e.waterBus() } : {};
        e.playEffect(m.c, (m.c === 'click' ? .14 : e.effectLevels[m.c]) * level, { from: from(p), ...wet });
      }
    },
    voice(p, m) {
      if (/^[a-z0-9/-]{1,40}$/.test(m.id) && soundEngine.initialized) later(p, m, () => { talk(p, m.id); });
    },
    speak(p, m) { replay = false; speakPlayerLine(m.id); },
    splash(p, m) { showSplash(new THREE.Vector3(...m.p)); },
    shot: seeShot,
    wound(p, m) { replay = false; wounded(p, m); },
    bite(p, m) { replay = false; damagePlayer(Math.min(40, m.v)); },
    body(p, m) {
      const doll = others.get(m.of)?.body?.doll;
      if (doll && Array.isArray(m.p) && m.p.length === LEAD.length * 3 && m.p.every(Number.isFinite)) doll.follow(Object.fromEntries(LEAD.map((name, i) => [name, m.p.slice(i * 3, i * 3 + 3)])));
    },
    fell(p, m, late) { if (!late) p.fell = { at: clock, blow: m.b }; },
    died(p, m) { showToast(p.name + ' // ' + m.c); },
    growl(p, m) { later(p, m, () => { const creature = creatureOf(m.id); if (creature) soundEngine.playRebarSound(creature, m.c, m.v, m.n); }); },
    noise(p, m) {
      const at = { id: p.id, eye: new THREE.Vector3(m.x, m.y, m.z) };
      as(at, () => emitPlayerNoise(m.r, !!m.g));
    },
    strike(p, m) {
      const creature = creatureOf(m.id);
      if (!creature || owner(creature) !== me) return;
      replay = false;
      const d = creature.userData;
      if (m.stun) {
        d.stunnedUntil = state.elapsedSeconds + Math.min(8, m.stun);
        d.recoveryVoicePending = true;
        d.jumpRequested = false;
        soundEngine.playRebarSound(creature, 'stun');
        return;
      }
      acting = p.id;
      const gun = isGun(m.c) ? m.c : 'pistol', { pellets, body, head } = GUNS[gun], count = few(m.n, pellets), heads = few(m.h, count);
      const damage = pellets ? ((count - heads) * body + heads * head) * forceOf(m.f) : undefined;
      try { as(p, () => hitCreature(creature, { monster: creature, head: !!m.head, gun, damage }, { direction: new THREE.Vector3(m.x, 0, m.z) }, creature.position)); } finally { acting = 0; }
    },
    downed() { replay = false; showToast('TARGET DOWN // MOVE'); speakPlayerLine('stun'); },
    born(p, m) {
      if (inPoolrooms() || creatureOf(m.id)) return;
      const creature = createRebarMonster(m.x, m.z, m.r);
      Object.assign(creature.userData, { netId: m.id, owner: waiting.get(m.id) || m.owner });
    },
    own(p, m) { waiting.set(m.id, m.owner); const creature = creatureOf(m.id); if (creature) creature.userData.owner = m.owner; },
    clear() { if (inPoolrooms()) return; adminClearMonsters(); monsterRoomKey = null; },
    door(p, m, late) { setDoor(m.id, m.a, !!m.o, late); },
    take: (p, m, late) => took(m, late),
    survey(p, m, late) {
      if (roomSurvey.entries.has(m.id)) return;
      roomSurvey.entries.set(m.id, m.c);
      if (late) return;
      const size = roomSurvey.entries.size;
      showToast(size === 3 ? 'SURVEY COMPLETE // HOLD Q FOR LOBBY BEARING' : m.c + ' LOGGED BY ' + (p?.name || 'SOMEONE') + (size < 3 ? ' // SURVEY ' + size + '/3' : ''));
    },
    hole(p, m) {
      if (inPoolrooms()) return;
      const old = holes.list.find(hole => Math.hypot(hole.x - m.x, hole.z - m.z) < .1);
      if (!m.o) { if (old && state.fall?.hole !== old) closeHole(old); } else if (!old) openHole({ x: m.x, z: m.z });
    },
    record(p, m, late) {
      soundEngine.gramophoneTrackIndex = m.v;
      if (m.court) poolrooms.music = true;
      else if (m.id) { const entry = gramophones.find(one => one.roomKey === m.id); if (entry) activateGramophone(entry, true); }
      if (!late && soundEngine.initialized && soundEngine.gramophoneStarted) soundEngine.changeGramophoneTrack();
    },
    screen(p, m, late) {
      const at = new THREE.Vector3();
      for (const tv of anomalyTVs) {
        tv.screen.getWorldPosition(at);
        if (tv.triggered || Math.hypot(at.x - m.x, at.z - m.z) > .4) continue;
        tv.triggered = true;
        drawAnomalyTV(tv);
        if (!late && at.distanceTo(state.pos) < 10) speakTVMessage();
      }
    },
    tape(p, m) {
      if (Math.hypot(m.x - state.pos.x, m.z - state.pos.z) > 11) return;
      if (m.v < 0) { stopArchiveTape(); return; }
      const at = new THREE.Vector3(), deck = [archive.defaultDeck, ...interactionTargets.map(t => t.object)].find(one => one?.userData.tapeLamp && one.getWorldPosition(at) && Math.hypot(at.x - m.x, at.z - m.z) < .5);
      if (deck) playArchiveTape(deck, m.v);
    },
    events(p, m, late) {
      for (const name of Object.keys(eventRules)) if (typeof m.v[name] === 'boolean') eventRules[name] = m.v[name];
      if (!eventRules.holes) holes.due = false;
      if (!eventRules.drains && inPoolrooms() && !state.fall) calmDrain();
      syncAdminUi();
      if (!late && p) showToast('EVENTS CHANGED BY ' + p.name);
    },
    den: seeDen,
    rift(p, m) { if (inPoolrooms() && !inCourtyard()) { poolrooms.pools.order(m.cx, m.cz); rifts.push([m.cx, m.cz]); } },
    gone(p, m) { if (inPoolrooms() && !inCourtyard()) { poolrooms.pools.vanish(m.c); vanished.push(m.c); } },
    clock(p, m) { if (inPoolrooms() && !inCourtyard()) { const { pools } = poolrooms, off = m.v - pools.clock; pools.clock += Math.abs(off) > .5 ? off : off * .3; } },
    floats(p, m) {
      if (!inPoolrooms() || inCourtyard()) return;
      for (const [id, x, z, turn, vx, vz] of m.v) {
        const float = poolrooms.pools.floatOf(id);
        if (!float) continue;
        drifting.set(float, { x, z, left: .5 });
        Object.assign(float.userData, { vx, vz });
        if (Math.abs(float.rotation.y - turn) > .6) float.rotation.y = turn;
      }
    },
    court(p, m, late) {
      if (!inCourtyard()) return;
      const { shared } = poolrooms.court;
      shared.write(m.c, m.v, late);
      const now = shared.read([]).find(([name]) => name === m.c);
      if (now && known.size) known.set(m.c, plainWindow(m.c, now[1]));
    },
    heard(p, m) {
      if (!inCourtyard() || state.fall) return;
      const strength = Math.max(.25, 1 / (1 + (Math.hypot(m.x - state.pos.x, m.z - state.pos.z) / 9) ** 2));
      soundEngine.playPoolCue(m.c, strength, { x: m.x, z: m.z });
    },
    game(p, m, late) { if (inGame()) fromGame(m, p); else if (inZombies()) { replay = false; Rounds.hear(m, p, late); } },
    gather(p, m) {
      if (dying(state.fall)) { loseRun(); updateSurvivalHud(); }
      cancelFall();
      endDoorCinematic();
      if (inPoolrooms()) calmDrain();
      state.pos.set(m.x, state.pos.y, m.z);
      state.pitch = -.05;
      poolrooms.plunge = 0;
      poolrooms.mood = null;
      beside({ x: m.x, z: m.z, yaw: m.yaw, floor: m.floor }, p.id);
      settleIn();
      if (joined) { jolt(); showToast('MOVED WITH ' + p.name); }
    }
  };
  function act(m, late) {
    const p = others.get(m.from);
    if (!ACTS[m.k] || !p && !late && !(m.k === 'take' && m.from === me)) return;
    // Meant for a place that has been left behind.
    if (m.w !== here && m.w !== 'all' && m.w !== key('level', worldSeed)) return;
    if (m.w !== here && m.w !== 'all' && !late && !['door', 'take', 'survey'].includes(m.k)) return;
    quietly(() => ACTS[m.k](p, m, late));
  }

  // ------------------------------------------------------------ every frame
  let squadAt = 0;
  function update(dt) {
    clock += dt;
    for (const one of trails) {
      if (one.left <= 0) continue;
      one.left -= dt;
      one.line.material.opacity = Math.max(0, one.left / one.full);
      one.line.visible = one.left > 0;
    }
    if (!on) return;
    show(dt);
    catchUp();
    for (const p of others.values()) if (p.pumped && clock >= p.pumped.at) { if (p.mode !== 'dead') eject(p, p.pumped.gun); p.pumped = null; }
    dropCases(dt);
    easeDoors(dt);
    flushDoors();
    handOver();
    if (clock > squadAt) { squadAt = clock + .25; squad(); }
    if (joined && clock - sent >= RATE) { sent = clock; report(); }
  }

  return {
    get live() { return live(); },
    get absent() { return on && !joined; },
    get acting() { return acting; },
    // Lights flicker by the same clock on every screen.
    get time() { return live() ? time() : state.elapsedSeconds; },
    // Others are at it already, or it is for someone else to choose what is played.
    get choice() { return !on || host === me && ![...others.values()].some(p => p.playing) ? 'own' : [...others.values()].some(p => p.playing) ? 'join' : 'wait'; },
    get hostName() { return others.get(host)?.name || ''; },
    get loading() { return loading; }, begin: setUp, changes, load, rebuild,
    get id() { return me; }, get host() { return host; }, get here() { return here; }, get players() { return others; }, get online() { return on; },
    seed: zone => applying && applying.zone === zone ? applying.seed : undefined,
    entered, comeBack, dry, gather, update, watchPlace, elbow, cue, foot, voice, divert, born, prey: target, as, steer, mirrors, growl, reportHit,
    meet, shot: shotFired, hitPlayer, door, den, denBusy, makeItem,
    menu(open) {
      if (open || joined) return;
      joined = true;
      post({ t: 'me', playing: true });
      if (on) joinIn();
      lobby();
    },
    pace: () => clock < slowUntil ? .35 : 1,
    noise(radius, gunshot) {
      if (radius > 1 && live()) say('noise', { x: round(state.pos.x), y: round(state.pos.y), z: round(state.pos.z), r: radius, g: gunshot ? 1 : 0 });
    },
    bite(who, amount) {
      if (clock < (who.bitten || 0)) return;
      who.bitten = clock + 1.15;
      say('bite', { to: who.id, v: amount });
    },
    downed(run) { if (acting) say('downed', { to: acting }); else run(); },
    cleared() { monsterRoomKey = null; say('clear', {}, 'clear', 'level'); },
    splash(point) {
      if (replay) {
        const far = point.distanceTo(state.pos), level = 1 / (1 + (far / 9) ** 2);
        if (level > .04) soundEngine.playEffect('splash', .6 * level, { from: point, ...(soundEngine.ctx ? { out: soundEngine.waterBus() } : {}) });
        return true;
      }
      if (on) { say('splash', { p: point.toArray().map(v => round(v)) }); hushed = true; }
      return false;
    },
    fell,
    game(g, data, keep) { say('game', { g, ...data }, keep); },
    died(cause) { say('died', { c: cause }); },
    survey(id, label) { say('survey', { id, c: label }, 's:' + id, 'level'); },
    record(entry) { say('record', { v: soundEngine.gramophoneTrackIndex, id: entry?.roomKey || null, court: !entry }, 'record'); },
    screen(tv) { const at = tv.screen.getWorldPosition(new THREE.Vector3()); say('screen', { x: round(at.x), z: round(at.z) }, 'tv:' + round(at.x, 10) + ',' + round(at.z, 10)); },
    tape(index) { if (replay) return; const at = (archive.deck || { getWorldPosition: v => v.copy(state.pos) }).getWorldPosition(new THREE.Vector3()); say('tape', { v: index, x: round(at.x), z: round(at.z) }); },
    take(name, label) { say('take', { key: name, label, echo: true }, 't:' + name, 'level'); },
    hole: sayHole,
    events() { say('events', { v: { ...eventRules } }, 'events', 'all'); }
  };
})();
