// Still Water: eight flooded halls, crossed by jumping. Whoever falls in is heard by the Listener.
// It offers the same hooks as the Poolrooms, so everything else in the game works in it unchanged.
// What moves by itself follows a clock all players share; what players cause is sent by the page.
(function () {
  'use strict';
  const CELL = 1.2, WATER = -.30, BED = -3.6, TREAD = -1.4, STEP = .40, GRAVITY = 14, LEAP = 5.3;
  const X0 = -6, X1 = 7.2, MID = .6, BACK = 4.8, EDGE = -1.2, DOOR = 1.8, LINTEL = 2.4, PORCH = 3.6;
  const TONES = { white: [.845, .875, .845], rose: [.88, .66, .60], teal: [.42, .72, .70], sand: [.86, .78, .60], slate: [.52, .60, .68], moss: [.62, .76, .58], plum: [.52, .44, .60], ink: [.10, .30, .42], coral: [.86, .36, .26], sun: [.92, .72, .22], black: [.10, .12, .13] };
  const EASE = [
    { name: 'EASY', size: 1.16, hold: .75, hunters: () => 1, pace: 2.1, ears: 15 },
    { name: 'NORMAL', size: 1, hold: .50, hunters: level => level < 5 ? 1 : 2, pace: 2.9, ears: 22 },
    { name: 'HARD', size: .86, hold: .34, hunters: level => level < 3 ? 1 : level < 6 ? 2 : 3, pace: 3.7, ears: 30 }
  ];
  const PEBBLES = 5, HOP = 1.05;       // pebbles carried; the length of a turn of the show in SEQUENCE

  // A row: gap to the row before, distance from the middle, width, length, kind. gap null: beside the last one.
  const rest = gap => [gap, 0, 6, 3.6, 'rest'];
  const LEVELS = [
    { name: 'STEPPING STONES', tone: 'white', roof: 4.8, lit: .95, haze: [1, 1, 1], rows: [
      [1.0, 0, 3, 2.4], [1.2, -.9, 2.4, 2.4], [1.4, .9, 2.4, 2.4], [1.5, 2.4, 2.2, 2.2], [1.6, .6, 2.2, 2.2], rest(1.2),
      [1.8, -1.8, 2, 2], [1.9, -.6, 2, 2], [2.0, 1.0, 1.9, 1.9], [2.1, .2, 1.9, 1.9], [1.9, -1.0, 2, 2]] },
    { name: 'SOFT TILES', tone: 'rose', roof: 4.8, lit: .85, haze: [1.05, .92, .88], rows: [
      [1.0, 0, 3, 2.4], [1.2, 0, 2.2, 2.2, 'sink'], [1.3, .8, 2.2, 2.2, 'sink'], [1.4, -.6, 2.2, 2.2], [1.3, -1.6, 2, 2, 'sink'], [1.4, -.4, 2, 2, 'sink'], [1.4, 1.0, 2, 2, 'sink'], rest(1.3),
      [1.4, 1.4, 2, 2, 'sink'], [1.5, .2, 2, 2, 'sink'], [1.5, -1.2, 2, 2, 'sink'], [1.6, 0, 1.8, 1.8], [1.5, .8, 1.9, 1.9, 'sink'], [1.6, -.4, 1.9, 1.9, 'sink'], [1.6, .6, 1.9, 1.9, 'sink']] },
    { name: 'FERRIES', tone: 'teal', roof: 6, lit: .85, haze: [.80, 1.02, 1.0], rows: [
      [1.0, 0, 3, 2.4], [1.3, 0, 2.4, 2.4, 'move', { ax: 2.2, T: 7 }], [1.3, 0, 2.4, 2.4], [2.6, 0, 2.4, 2.4, 'move', { az: 1.5, T: 6 }], [2.6, .4, 2.4, 2.4], rest(1.6),
      [1.3, 0, 2.2, 2.2, 'move', { ax: 2.4, T: 6, ph: 1 }], [1.3, 0, 2.2, 2.2, 'move', { ax: -2.4, T: 6, ph: 1.6 }], [1.4, 0, 2, 2], [1.4, 0, 2.2, 2.2, 'move', { ay: .55, up: .55, T: 5 }], [1.4, .8, 2, 2, null, { y: .9 }], [2.4, 0, 2.2, 2.2, 'move', { az: 1.4, T: 5.4 }], [2.4, 0, 2.2, 2.2]] },
    { name: 'CLOCKWORK', tone: 'sand', roof: 6, lit: .9, haze: [1.08, 1.0, .84], rows: [
      [1.0, 0, 3, 2.4], [.9, 0, 1.3, 6, 'spin', { rate: .55 }], [.9, 0, 2.4, 2.4], [.9, 0, 1.3, 6, 'spin', { rate: -.65 }], rest(.9),
      [1.6, -.8, 2, 2], [1.4, 0, 1.3, 5.6, 'spin', { rate: .70 }], [.9, .6, 2.2, 2.2], [1.5, 1.4, 2, 2, 'sink'], [1.4, 0, 1.3, 5.6, 'spin', { rate: -.75 }], [.9, 0, 2.2, 2.2]] },
    { name: 'PISTONS', tone: 'slate', roof: 4.8, lit: .75, haze: [.88, .96, 1.06], rows: [
      [1.0, 0, 3, 2.4], [1.2, 0, 1.9, 11, 'deck', { rams: [[2.4, -1, 3.8, 0], [5.4, 1, 3.8, 1.3], [8.4, -1, 3.8, 2.6]] }], [1.4, 0, 2.2, 2.2], rest(1.5),
      [1.4, -1.2, 1.9, 8, 'deck', { rams: [[2.2, 1, 3.4, .4], [5.6, 1, 3.4, 2.1]] }], [1.4, .6, 2, 2], [1.4, 1.4, 1.9, 8, 'deck', { rams: [[2.0, -1, 3.2, 0], [4.2, 1, 3.2, 1.6], [6.4, -1, 3.2, .8]] }], [1.5, 0, 2, 2]] },
    { name: 'SEQUENCE', tone: 'moss', roof: 4.8, lit: .55, haze: [.86, 1.0, .82], rows: [
      [1.0, 0, 3, 2.4], [.5, 0, 2, 2, 'choice', { across: 2, count: 5 }], rest(.5), [.5, 0, 1.8, 1.8, 'choice', { across: 3, count: 6 }], [.5, 0, 3, 2.4], [1.6, .6, 2, 2, 'sink'], [1.6, -.6, 2, 2]] },
    { name: 'DRIFT', tone: 'plum', roof: 6, lit: .28, haze: [.62, .60, .80], rows: [
      [1.0, 0, 3, 2.4], [1.2, 0, 3.2, 3, 'belt', { bx: 1.3 }], [1.3, .4, 3.2, 3, 'belt', { bx: -1.5 }], [1.4, 0, 2.2, 2.2], [1.4, -1, 2.6, 4.4, 'belt', { bz: 1.7 }], [1.5, .2, 2, 2, 'sink'], rest(1.4),
      [1.4, 0, 3, 2.6, 'belt', { bx: 1.8 }], [1.4, .6, 3, 2.6, 'belt', { bx: -1.8 }], [1.4, 0, 2.2, 2.2, 'move', { ax: 2.4, T: 6.4 }], [1.4, 0, 2.6, 4.4, 'belt', { bz: 1.9 }], [1.6, 0, 2, 2]] },
    { name: 'THE PUMP ROOM', tone: 'slate', roof: 7.2, lit: .40, haze: [.92, .82, .66], rows: [
      [1.0, 0, 3, 2.6], [null, -4.6, 2, 2, null, { valve: 1 }], [1.3, 0, 2.2, 2.2, 'sink'], [1.3, .4, 2.2, 2.2, 'sink'], [.9, 0, 1.3, 5.6, 'spin', { rate: .60 }], rest(.9), [null, 5.0, 2, 2, null, { valve: 1 }],
      [1.4, 0, 1.9, 8, 'deck', { rams: [[2.2, -1, 3.4, 0], [5.4, 1, 3.4, 1.7]] }], [1.4, 0, 2.2, 2.2, 'move', { ax: 2.4, T: 6 }], [1.4, 0, 3, 2.6], [null, -4.6, 2, 2, null, { valve: 1 }], [1.4, .6, 2.6, 3, 'belt', { bx: -1.6 }], [1.5, 0, 2, 2]] }
  ];

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (v, a, b) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const turn = (x, z, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
  function dice(seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  // The number that stands for a place also says which level it is and how hard.
  const seedOf = (level, ease, random = Math.floor(Math.random() * 1e6) + 1) => random * 100 + ease * 10 + level;
  const read = seed => ({ level: Math.min(LEVELS.length - 1, seed % 10), ease: Math.min(2, Math.floor(seed / 10) % 10), random: Math.floor(seed / 100) });

  // From the rows to a list of pads, rams and valves.
  function lay(seed) {
    const { level, ease, random } = read(seed), spec = LEVELS[level], { size } = EASE[ease], roll = dice(random + level);
    const pads = [], rams = [], valves = [];
    const add = pad => { pad.i = pads.length; pad.now = { x: pad.x, y: pad.y, z: pad.z, a: 0 }; pad.old = { ...pad.now }; pads.push(pad); return pad; };
    add({ k: 'shore', x: MID, z: (BACK + EDGE) / 2, y: 0, w: X1 - X0, d: BACK - EDGE, h: 3.6 });
    let cursor = EDGE, last = null;
    for (const [gap, x, w, d, kind, more = {}] of spec.rows) {
      const k = kind || 'solid', fixed = ['rest', 'deck', 'spin', 'choice'].includes(k), fit = fixed ? 1 : size, y = more.y || 0;
      if (k === 'choice') {
        const tiles = [];
        let from = -1;
        for (let n = 0; n < more.count; n++) {
          cursor -= gap;
          // The way moves by one place at most, so that every hop can be made.
          let safe;
          do safe = Math.floor(roll() * more.across); while (from >= 0 && Math.abs(safe - from) > 1);
          from = safe;
          for (let c = 0; c < more.across; c++) tiles.push(add({ k: 'choice', safe: c === safe, turn: n, of: more.count, show: tiles, x: MID + (c - (more.across - 1) / 2) * (w + .5), z: cursor - d / 2, y, w, d, h: .22 }));
          cursor -= d;
        }
        last = tiles[tiles.length - 1];
        continue;
      }
      const z = gap === null ? last.z : cursor - gap - d / 2;
      const pad = add({ ...more, k, x: MID + x, z, y, w: w * fit, d: d * fit, h: ['solid', 'rest'].includes(k) ? 3.6 + y : k === 'deck' ? .35 : .26 });
      if (gap === null) { if (more.valve) valves.push({ i: valves.length, pad, x: pad.x + Math.sign(x) * .55, z, turned: false, spin: 0 }); continue; }
      for (const [at, side, T, ph] of more.rams || []) rams.push({ side, T, ph, z: cursor - gap - at, d: 1.1, h: 1.7, edge: pad.x, out: 0, was: 0 });
      cursor -= gap + d;
      last = pad;
    }
    const front = cursor - 1.6, end = -Math.ceil((-front + 3.4) / CELL) * CELL;
    add({ k: 'shore', x: MID, z: (front + end) / 2, y: 0, w: X1 - X0, d: front - end, h: 3.6 });
    add({ k: 'porch', x: MID, z: end - PORCH / 2, y: 0, w: DOOR * 2, d: PORCH, h: .3 });
    return { spec, level, ease, pads, rams, valves, front, end, roll };
  }

  function create(THREE) {
    const { tile, water, caustic } = Poolrooms.materials, group = new THREE.Group();
    group.name = 'still-water';
    group.visible = false;
    const shared = {
      time: { value: 0 }, ripples: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) }, causticMap: { value: caustic(THREE) },
      openDrain: { value: new THREE.Vector4(0, 0, 0, 0) }, mirrorMap: { value: null }, mirrorAt: { value: new THREE.Matrix4() }
    };
    const own = PoolHalls.settings(THREE);
    own.pond.value = WATER;
    const tiles = tile(THREE, shared, own), surface = water(THREE, shared, own), glare = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb23a24, roughness: .45, metalness: .3 }), stone = new THREE.MeshStandardMaterial({ color: 0x8a8d88, roughness: .85 });
    const kin = Listener.create(THREE, WATER), beasts = [];
    let plan = null, built = null, t = 0, pace = 0, nextRipple = 0, lamps = [];
    const heard = [], events = [], hunters = [], pebbles = [];
    const me = { x: 0, z: 0, feet: 0, vy: 0, on: null, coyote: 0, buffer: 0, wet: false, climb: null, stroke: 0, air: 0, mark: null, carried: PEBBLES };
    const rules = { lead: true, spared: false };

    // ---- What moves -------------------------------------------------------------
    function place(pad) {
      const { now } = pad;
      now.x = pad.x; now.y = pad.y; now.z = pad.z;
      if (pad.k === 'move') {
        const s = Math.sin(t / pad.T * Math.PI * 2 + (pad.ph || 0));
        now.x += (pad.ax || 0) * s; now.z += (pad.az || 0) * s; now.y += (pad.up || 0) + (pad.ay || 0) * s;
      } else if (pad.k === 'spin') now.a = (t * pad.rate + pad.i) % (Math.PI * 2);
      else if (pad.sunkAt != null) {
        const s = t - pad.sunkAt, hold = pad.k === 'choice' ? .06 : EASE[plan.ease].hold;
        if (s > 5.4 || s < -1) pad.sunkAt = null;
        else {
          const down = s < hold ? .03 * smooth(s, 0, hold) : Math.min(1.7, .03 + (s - hold) ** 2 * (pad.k === 'choice' ? 5 : 1.5));
          now.y -= down * (1 - smooth(s, 4.5, 5.4));
        }
      }
    }
    // Out from the wall across the walkway with a push, and slowly back.
    function stretch(ram) {
      const s = ((t + ram.ph) / ram.T % 1 + 1) % 1, far = (ram.side < 0 ? ram.edge - X0 : X1 - ram.edge) + 1.15;
      ram.out = .12 + (far - .12) * (s < .46 ? 0 : s < .54 ? smooth(s, .46, .54) : s < .66 ? 1 : 1 - smooth(s, .66, .96));
      ram.hint = s > .34 && s < .46;
    }
    const front = ram => ram.side < 0 ? X0 + ram.out : X1 - ram.out;

    // Moves everything on by dt; shared is the clock of all players, if there are others.
    function advance(dt, common, pos, riding) {
      if (!plan) return;
      pace = dt;
      t = common ?? t + dt;
      for (const pad of plan.pads) {
        if (pad.k === 'solid' || pad.k === 'shore') continue;
        Object.assign(pad.old, pad.now);
        place(pad);
      }
      for (const ram of plan.rams) {
        ram.was = ram.out;
        stretch(ram);
        if (ram.out - ram.was > .02 && !ram.loud) { ram.loud = true; heard.push({ kind: 'slam', x: front(ram), z: ram.z }); }
        if (ram.out < .2) ram.loud = false;
      }
      if (!riding || !me.on) return;
      const { old, now } = me.on, [u, v] = turn(pos.x - old.x, pos.z - old.z, -old.a), [x, z] = turn(u, v, now.a);
      pos.x = now.x + x + (me.on.bx || 0) * dt;
      pos.z = now.z + z + (me.on.bz || 0) * dt;
      me.feet += now.y - old.y;
    }

    // ---- Standing, jumping, swimming ---------------------------------------------
    const local = (pad, x, z) => turn(x - pad.now.x, z - pad.now.z, -pad.now.a);
    function support(x, z, reach, slack = .14) {
      let best = null;
      for (const pad of plan.pads) {
        if (pad.now.y > reach || best && pad.now.y <= best.now.y) continue;
        const [u, v] = local(pad, x, z);
        if (Math.abs(u) < pad.w / 2 + slack && Math.abs(v) < pad.d / 2 + slack) best = pad;
      }
      return best;
    }
    // The nearest edge that can be climbed from the water, on the side the player looks to.
    function ledge(pos, yaw) {
      let best = null, least = .95;
      for (const pad of plan.pads) {
        if (pad.now.y < WATER + .02 || pad.now.y > 1.2 || pad.sunkAt != null) continue;
        const [u, v] = local(pad, pos.x, pos.z), cu = clamp(u, -pad.w / 2, pad.w / 2), cv = clamp(v, -pad.d / 2, pad.d / 2);
        const [dx, dz] = turn(cu - u, cv - v, pad.now.a), far = Math.hypot(dx, dz), facing = far > .01 ? (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / far : 1;
        if (far > .95 || far + (1 - facing) * .3 > least) continue;
        least = far + (1 - facing) * .3;
        best = { pad, u: clamp(u, .38 - pad.w / 2, pad.w / 2 - .38), v: clamp(v, .38 - pad.d / 2, pad.d / 2 - .38) };
      }
      return best;
    }
    function noise(x, z, v, kind) { events.push({ k: 'noise', x, z, v, kind }); }

    // One step of the player: pos has been moved by the keys already. Returns the height of the feet.
    function move(pos, dt, yaw, { jump, held }) {
      me.buffer = jump ? .14 : Math.max(0, me.buffer - dt);
      if (me.climb) {
        const { climb } = me, { pad } = climb, [x, z] = turn(climb.u, climb.v, pad.now.a);
        climb.t += dt / .62;
        const k = smooth(climb.t, .35, 1);
        pos.x = climb.x + (pad.now.x + x - climb.x) * k;
        pos.z = climb.z + (pad.now.z + z - climb.z) * k;
        me.feet = climb.y + (pad.now.y - climb.y) * smooth(climb.t, 0, .75);
        if (climb.t >= 1) { me.climb = null; me.wet = false; me.on = pad; me.vy = 0; me.feet = pad.now.y; }
        return finish(pos);
      }
      const before = me.feet;
      if (!me.wet) {
        const pad = support(pos.x, pos.z, me.feet + STEP);
        if (pad && me.vy <= 0 && me.feet <= pad.now.y + (me.on ? .22 : .001)) {
          me.on = pad; me.vy = 0; me.air = 0; me.coyote = .11;
          me.feet += (pad.now.y - me.feet) * Math.min(1, dt * 18);
          if (Math.abs(me.feet - pad.now.y) < .004) me.feet = pad.now.y;
          tread(pad);
        } else { me.on = null; me.coyote -= dt; }
        if (me.buffer > 0 && me.coyote > 0) {
          me.vy = LEAP; me.on = null; me.buffer = me.coyote = 0; me.air = .001;
          events.push({ k: 'leap' });
        }
        if (!me.on) {
          me.air += dt;
          me.vy -= GRAVITY * dt;
          me.feet += me.vy * dt;
          const under = me.vy < 0 && support(pos.x, pos.z, Math.max(before, me.feet) + .16);
          if (under && me.feet <= under.now.y && before > under.now.y - .45) {
            events.push({ k: 'land', v: -me.vy });
            me.feet = under.now.y; me.on = under; me.vy = 0; me.air = 0; me.coyote = .11;
            tread(under);
          }
        }
        if (me.feet < WATER - .22) {
          me.wet = true; me.on = null;
          const v = clamp(.30 + Math.abs(me.vy) * .12, .35, 1);
          noise(pos.x, pos.z, v, 'splash');
          me.vy = Math.max(me.vy, -4.5);
          me.stroke = 0;
        }
      } else {
        me.vy += ((TREAD + .05 * Math.sin(t * 2) - me.feet) * 26 - me.vy * 7) * dt;
        me.feet += me.vy * dt;
        me.stroke += Math.hypot(pos.x - me.x, pos.z - me.z);
        if (me.stroke > .85) { me.stroke = 0; noise(pos.x, pos.z, held ? .62 : .36, 'stroke'); }
        const edge = (me.buffer > 0) && ledge(pos, yaw);
        if (edge) { me.climb = { ...edge, x: pos.x, z: pos.z, y: me.feet, t: 0 }; me.buffer = 0; noise(pos.x, pos.z, .45, 'climb'); }
      }
      return finish(pos);
    }
    function finish(pos) { me.x = pos.x; me.z = pos.z; return me.feet; }
    function tread(pad) {
      if (pad.sunkAt == null && (pad.k === 'sink' || pad.k === 'choice' && !pad.safe)) { pad.sunkAt = t; events.push({ k: 'sink', i: pad.i, at: t }); }
      if ((pad.k === 'rest' || pad.i === 0) && me.mark !== pad) {
        const first = me.mark && pad.i > me.mark.i;
        if (!me.mark || first) { me.mark = pad; me.carried = PEBBLES; if (first) events.push({ k: 'mark' }); }
      }
    }

    // Walls, the sides of the pads, and the rams, which push whatever stands in their way.
    function collide(pos, r) {
      if (!plan) return;
      const { end } = plan, inDoor = Math.abs(pos.x - MID) < DOOR - r * .3, shut = plan.valves.some(v => !v.turned);
      if (pos.z > BACK - r) pos.z = BACK - r;
      if (pos.z < end + r && (!inDoor || shut && pos.z > end - 1)) pos.z = end + r;
      if (pos.z < end) { pos.x = clamp(pos.x, MID - DOOR + r, MID + DOOR - r); pos.z = Math.max(pos.z, end - PORCH + r); }
      else pos.x = clamp(pos.x, X0 + r, X1 - r);
      const feet = me.feet;
      if (!me.climb) for (const pad of plan.pads) {
        if (pad.now.y <= feet + STEP || pad.now.y - pad.h > feet + 1.7) continue;
        const [u, v] = local(pad, pos.x, pos.z), cu = clamp(u, -pad.w / 2, pad.w / 2), cv = clamp(v, -pad.d / 2, pad.d / 2);
        let du = u - cu, dv = v - cv;
        const far = Math.hypot(du, dv);
        if (far >= r) continue;
        let nu, nv;
        if (far > .0001) { nu = cu + du / far * r; nv = cv + dv / far * r; }
        else if (pad.w / 2 - Math.abs(u) < pad.d / 2 - Math.abs(v)) { nu = (u < 0 ? -1 : 1) * (pad.w / 2 + r); nv = v; }
        else { nu = u; nv = (v < 0 ? -1 : 1) * (pad.d / 2 + r); }
        const [x, z] = turn(nu, nv, pad.now.a);
        pos.x = pad.now.x + x; pos.z = pad.now.z + z;
      }
      for (const post of plan.posts) {
        const dx = pos.x - post.x, dz = pos.z - post.z, far = Math.hypot(dx, dz) || .001;
        if (far < post.r + r) { pos.x = post.x + dx / far * (post.r + r); pos.z = post.z + dz / far * (post.r + r); }
      }
      if (feet > -.6) for (const ram of plan.rams) {
        const dz = pos.z - ram.z, side = Math.abs(dz) - ram.d / 2 - r, face = front(ram), deep = ram.side < 0 ? face + r - pos.x : pos.x - face + r;
        if (side >= 0 || deep <= 0 || feet > ram.h) continue;
        // Walking against its side stops there; its end carries one along.
        if (-side < deep && ram.out - ram.was < .004) pos.z = ram.z + Math.sign(dz || 1) * (ram.d / 2 + r);
        else { pos.x -= ram.side * deep; if (ram.out - ram.was > .02 && !me.shoved) { me.shoved = true; events.push({ k: 'shove' }); } }
      }
      if (me.shoved && !plan.rams.some(ram => Math.abs(pos.z - ram.z) < 1.2)) me.shoved = false;
    }

    // ---- Rays ---------------------------------------------------------------------
    const planes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    function box(o, d, low, high, inside) {
      let near = -Infinity, far = Infinity, at = 0, to = 0;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]) < 1e-9) { if (o[k] < low[k] || o[k] > high[k]) return null; continue; }
        const a = (low[k] - o[k]) / d[k], b = (high[k] - o[k]) / d[k], n = Math.min(a, b), f = Math.max(a, b);
        if (n > near) { near = n; at = k; }
        if (f < far) { far = f; to = k; }
      }
      if (near > far || far < 0) return null;
      const hit = inside ? far : near, k = inside ? to : at;
      return hit < 0 ? null : { distance: hit, normal: planes[k].map(v => -v * Math.sign(d[k])) };
    }
    function trace(origin, direction, range) {
      if (!plan) return null;
      const o = [origin.x, origin.y, origin.z], d = [direction.x, direction.y, direction.z];
      let best = null;
      const take = (hit, wet, a = 0) => {
        if (!hit || hit.distance > range || best && hit.distance >= best.distance) return;
        const [x, z] = turn(hit.normal[0], hit.normal[2], a);
        best = { distance: hit.distance, normal: new THREE.Vector3(x, hit.normal[1], z), water: wet };
      };
      const porch = origin.z < plan.end;
      take(box(o, d, porch ? [MID - DOOR, 0, plan.end - PORCH] : [X0, BED, plan.end], porch ? [MID + DOOR, LINTEL, plan.end] : [X1, plan.spec.roof, BACK], true), false);
      for (const pad of plan.pads) {
        const [x, z] = local(pad, origin.x, origin.z), [u, v] = turn(direction.x, direction.z, -pad.now.a);
        take(box([x, origin.y, z], [u, direction.y, v], [-pad.w / 2, pad.now.y - pad.h, -pad.d / 2], [pad.w / 2, pad.now.y, pad.d / 2]), false, pad.now.a);
      }
      for (const ram of plan.rams) take(box(o, d, [ram.side < 0 ? X0 : front(ram), 0, ram.z - ram.d / 2], [ram.side < 0 ? front(ram) : X1, ram.h, ram.z + ram.d / 2]), false);
      if (d[1] < -.001 && o[1] > WATER) take({ distance: (WATER - o[1]) / d[1], normal: [0, 1, 0] }, true);
      return best;
    }

    // ---- The Listener ----------------------------------------------------------------
    const roam = h => { h.tx = X0 + 1.5 + Math.random() * (X1 - X0 - 3); h.tz = clamp(h.z + (Math.random() - .5) * 26, plan.end + 5, EDGE - 1.5); h.until = t + 14; };
    // A sound in the water at x, z. How far it carries depends on how loud it was.
    function hear(x, z, v) {
      ripple(x, z, .5 + v);
      if (!rules.lead || !plan) return;
      for (const h of hunters) {
        const far = Math.hypot(h.x - x, h.z - z), sure = v * (1.2 - far / (EASE[plan.ease].ears * (.35 + v)));
        if (h.mode === 'seize' || sure <= 0 || h.mode === 'hunt' && sure < h.sure * .6) continue;
        if (h.mode !== 'hunt') heard.push({ kind: 'slither', x: h.x, z: h.z });
        Object.assign(h, { mode: 'hunt', tx: x, tz: z, sure, until: t + 16 });
      }
    }
    function think(h, dt) {
      if (h.mode === 'seize') { if (t > h.until) { h.mode = 'roam'; roam(h); } return; }
      const { pace } = EASE[plan.ease];
      h.sure = Math.max(0, (h.sure || 0) - dt * .12);
      const dx = h.tx - h.x, dz = h.tz - h.z, far = Math.hypot(dx, dz);
      if (h.mode === 'hunt' && far < .7) Object.assign(h, { mode: 'search', until: t + 5.5, cx: h.tx, cz: h.tz });
      if (h.mode === 'search') {
        if (t > h.until) { h.mode = 'roam'; roam(h); }
        else if (far < .8) { const a = Math.random() * 6.28, r = .8 + Math.random() * 1.8; h.tx = clamp(h.cx + Math.cos(a) * r, X0 + .7, X1 - .7); h.tz = clamp(h.cz + Math.sin(a) * r, plan.end + 4, EDGE - .8); }
      } else if (far < 1 || t > h.until) { if (h.mode === 'roam' || t > h.until) { h.mode = 'roam'; roam(h); } }
      const want = h.mode === 'hunt' ? pace : h.mode === 'search' ? pace * .55 : .95;
      h.pace += (want - h.pace) * (1 - Math.exp(-dt * 2.2));
      // Around the pillars: they push it aside, and on past them.
      let wx = dx / (far || 1), wz = dz / (far || 1);
      for (const pad of plan.pads) {
        if (pad.k !== 'solid' && pad.k !== 'rest') continue;
        const px = clamp(h.x, pad.x - pad.w / 2, pad.x + pad.w / 2), pz = clamp(h.z, pad.z - pad.d / 2, pad.z + pad.d / 2), ax = h.x - px, az = h.z - pz, gap = Math.hypot(ax, az);
        if (gap > 1.5) continue;
        const k = (1.5 - gap) * 1.5 / (gap || .1), along = Math.sign(wx * -az + wz * ax || h.i - .5);
        wx += ax * k + -az * k * along * .9; wz += az * k + ax * k * along * .9;
      }
      const aim = Math.atan2(-wx, -wz), off = Math.atan2(Math.sin(aim - h.yaw), Math.cos(aim - h.yaw));
      h.yaw += clamp(off, -dt * 3.4, dt * 3.4);
      const go = h.pace * (.35 + .65 * Math.max(0, Math.cos(off))) * dt;
      h.x -= Math.sin(h.yaw) * go; h.z -= Math.cos(h.yaw) * go;
      for (const pad of plan.pads) {
        if (pad.k !== 'solid' && pad.k !== 'rest' && pad.k !== 'shore') continue;
        const px = clamp(h.x, pad.x - pad.w / 2, pad.x + pad.w / 2), pz = clamp(h.z, pad.z - pad.d / 2, pad.z + pad.d / 2), ax = h.x - px, az = h.z - pz, gap = Math.hypot(ax, az);
        if (gap < .42) { if (gap > .001) { h.x = px + ax / gap * .42; h.z = pz + az / gap * .42; } else if (pad.w - 2 * Math.abs(h.x - pad.x) < pad.d - 2 * Math.abs(h.z - pad.z)) h.x = pad.x + Math.sign(h.x - pad.x || 1) * (pad.w / 2 + .42); else h.z = pad.z + Math.sign(h.z - pad.z || 1) * (pad.d / 2 + .42); }
      }
      h.x = clamp(h.x, X0 + .6, X1 - .6);
      const deep = h.mode === 'roam' ? -2.1 : h.mode === 'hunt' ? -.62 : -.85;
      h.y += (deep - h.y) * (1 - Math.exp(-dt * 1.4));
    }
    // What the others need to know of each: place, heading and what it is doing.
    const MODES = ['roam', 'hunt', 'search', 'seize'];
    const report = () => hunters.map(h => [h.x, h.y, h.z, h.yaw, h.pace].map(v => +v.toFixed(3)).concat(MODES.indexOf(h.mode)));
    function follow(list) {
      list.forEach((v, i) => { const h = hunters[i]; if (h && h.mode !== 'seize' || h && t > h.until) h.to = v; });
    }
    function trail(h, dt) {
      if (!h.to || h.mode === 'seize' && t < h.until) return;
      const [x, y, z, yaw, pace, mode] = h.to, k = 1 - Math.exp(-dt * 9);
      if (Math.hypot(x - h.x, z - h.z) > 5) { h.x = x; h.z = z; }
      // Ahead of the last word by as much as it has swum since.
      h.x += (x - h.x) * k - Math.sin(h.yaw) * pace * dt * .5; h.z += (z - h.z) * k - Math.cos(h.yaw) * pace * dt * .5; h.y += (y - h.y) * k;
      h.yaw += Math.atan2(Math.sin(yaw - h.yaw), Math.cos(yaw - h.yaw)) * k;
      h.pace = pace;
      if (MODES[mode] !== 'seize') { if (h.mode === 'roam' && mode === 1) heard.push({ kind: 'slither', x: h.x, z: h.z }); h.mode = MODES[mode]; }
    }
    // Close enough to a swimmer: the player's own game decides this.
    function catching(pos) {
      if (!plan || rules.spared || !me.wet || me.climb?.t > .45) return null;
      return hunters.find(h => h.mode !== 'seize' && Math.hypot(h.x - pos.x, h.z - pos.z) < (h.mode === 'roam' ? .8 : 1.35)) || null;
    }
    // It has hold of someone at x, z, who is looking along yaw.
    function seize(i, x, z, yaw) {
      const h = hunters[i];
      if (!h) return;
      Object.assign(h, { mode: 'seize', until: t + 3.4, since: t, x: x - Math.sin(yaw) * 1.15, z: z - Math.cos(yaw) * 1.15, yaw: yaw + Math.PI, y: -1.3, sure: 0, pace: .4 });
    }

    // Where the one it caught at x, z is being held, if anywhere: in its hands, on the way down.
    function holding(x, z) {
      const h = hunters.find(h => h.mode === 'seize' && t - h.since > .45 && Math.hypot(h.x - x, h.z - z) < 2.4);
      return h ? [h.x - Math.sin(h.yaw) * .8, h.y + .12, h.z - Math.cos(h.yaw) * .8] : null;
    }

    // ---- Pebbles -----------------------------------------------------------------------
    function toss(from, way, mine) {
      const mesh = new THREE.Mesh(built.pebble, stone);
      mesh.position.copy(from);
      built.group.add(mesh);
      pebbles.push({ mesh, v: way.clone(), mine, skips: 0, age: 0 });
    }
    function fly(p, dt) {
      const { mesh: { position: at, rotation }, v } = p;
      p.age += dt;
      v.y -= 9.8 * dt;
      const pad = support(at.x, at.z, Math.max(at.y, at.y + v.y * dt) + .02, 0), high = at.y;
      at.addScaledVector(v, dt);
      rotation.x += dt * 9; rotation.z += dt * 6;
      if (at.x < X0 + .05 || at.x > X1 - .05) { v.x *= -.4; at.x = clamp(at.x, X0 + .05, X1 - .05); }
      if (at.z < plan.end + .05 || at.z > BACK - .05) { v.z *= -.4; at.z = clamp(at.z, plan.end + .05, BACK - .05); }
      if (pad && v.y < 0 && high >= pad.now.y && at.y <= pad.now.y + .03) {
        at.y = pad.now.y + .03;
        heard.push({ kind: 'rap', x: at.x, z: at.z });
        v.set(v.x * .5, -v.y * .35, v.z * .5);
        if (v.length() < .6) return false;
      } else if (at.y < WATER) {
        if (p.mine) noise(at.x, at.z, .95 - .2 * p.skips, 'pebble');
        const flat = Math.hypot(v.x, v.z);
        // Thrown low and fast it skips on, and is heard again further away.
        if (p.skips++ < 2 && flat > 6 && -v.y < flat * .42) { at.y = WATER + .02; v.set(v.x * .66, Math.abs(v.y) * .55 + .7, v.z * .66); }
        else return false;
      }
      return p.age < 6;
    }

    // ---- Light and mesh -----------------------------------------------------------------
    function lightAt(x, y, z, nx, ny, nz) {
      let sum = 0;
      for (const [lx, ly, lz, power] of lamps) {
        const dx = lx - x, dy = ly - y, dz = lz - z, d2 = dx * dx + dy * dy + dz * dz;
        if (dy <= .02 || d2 > 150) continue;
        const d = Math.sqrt(d2), facing = (dx * nx + dy * ny + dz * nz) / d;
        if (facing > .01) sum += power * facing * (dy / d) / (1.4 + d2 * .42);
      }
      return Math.min(1.6, sum);
    }
    const near = v => .42 + .58 * Math.min(1, v / 1.1);
    function openness(x, y, z, nx, ny, nz) {
      const { end, spec: { roof } } = plan;
      let open = 1;
      if (z < end - .01) return .30 * (1 - (end - z) / PORCH) + .06;
      if (!nx) open *= near(Math.min(x - X0, X1 - x) + .001);
      if (!nz) open *= near(Math.min(z - end, BACK - z) + .001);
      if (!ny) open *= Math.min(near(roof - y), y < WATER ? near(y - BED) : 1);
      return clamp(open, .22, 1);
    }
    function sheet() {
      const b = { position: [], normal: [], tile: [], bake: [], tint: [], stray: [], glazed: [], index: [], tone: TONES.white, dx: 0, dy: 0, dz: 0, wet: null };
      b.vertex = (x, y, z, nx, ny, nz, u, v) => {
        const wx = x + b.dx, wy = y + b.dy, wz = z + b.dz, inside = wz < plan.end - .01, light = inside ? 0 : lightAt(wx, wy, wz, nx, ny, nz);
        b.position.push(x, y, z); b.normal.push(nx, ny, nz); b.tile.push(u, v); b.glazed.push(...b.tone);
        b.bake.push(light, openness(wx, wy, wz, nx, ny, nz), b.wet ?? (wy < WATER ? 1 : Math.max(0, 1 - wy / 7)), wy > -.5 && !inside ? plan.spec.roof : 0);
        b.tint.push(...plan.spec.haze.map(k => k ** .5 * light)); b.stray.push(...plan.spec.haze);
        return b.position.length / 3 - 1;
      };
      // A flat patch: corner, and two edges cut into cells; n is their cross product.
      b.patch = (o, e, f, n, step = CELL, tu = 0, tv = 0) => {
        const le = Math.hypot(...e), lf = Math.hypot(...f), a = Math.max(1, Math.round(le / step)), c = Math.max(1, Math.round(lf / step)), first = b.position.length / 3;
        for (let i = 0; i <= a; i++) for (let j = 0; j <= c; j++) b.vertex(...[0, 1, 2].map(k => o[k] + e[k] * i / a + f[k] * j / c), ...n, tu + le * i / a, tv + lf * j / c);
        for (let i = 0; i < a; i++) for (let j = 0; j < c; j++) { const p = first + i * (c + 1) + j, q = p + c + 1; b.index.push(p, q, q + 1, p, q + 1, p + 1); }
      };
      // A slab with its top at y1 and a border of another colour.
      b.slab = (x, z, w, d, y0, y1, tone, edge, rim = .15) => {
        const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, r = edge ? rim : 0;
        b.tone = tone;
        b.patch([x0 + r, y1, z1 - r], [w - 2 * r, 0, 0], [0, 0, 2 * r - d], [0, 1, 0]);
        if (edge) {
          b.tone = edge;
          b.patch([x0, y1, z1], [w, 0, 0], [0, 0, -r], [0, 1, 0]); b.patch([x0, y1, z0 + r], [w, 0, 0], [0, 0, -r], [0, 1, 0]);
          b.patch([x0, y1, z1 - r], [r, 0, 0], [0, 0, 2 * r - d], [0, 1, 0]); b.patch([x1 - r, y1, z1 - r], [r, 0, 0], [0, 0, 2 * r - d], [0, 1, 0]);
        }
        const side = (low, high) => {
          b.patch([x0, low, z1], [w, 0, 0], [0, high - low, 0], [0, 0, 1]); b.patch([x1, low, z0], [-w, 0, 0], [0, high - low, 0], [0, 0, -1]);
          b.patch([x1, low, z1], [0, 0, -d], [0, high - low, 0], [1, 0, 0]); b.patch([x0, low, z0], [0, 0, d], [0, high - low, 0], [-1, 0, 0]);
        };
        if (edge) side(Math.max(y0, y1 - .15), y1);
        b.tone = tone;
        if (!edge || y1 - y0 > .151) side(y0, edge ? y1 - .15 : y1);
        if (y0 > BED + .1) b.patch([x0, y0, z0], [w, 0, 0], [0, 0, d], [0, -1, 0]);
      };
      b.arrow = (x, z, size, ax, az, y, tone) => {
        b.tone = tone;
        const p = [[-.5, -.5], [0, .15], [.5, -.5], [.5, -.15], [0, .5], [-.5, -.15]].map(([u, v]) => b.vertex(x + (ax * v + az * u) * size, y, z + (az * v - ax * u) * size, 0, 1, 0, 0, 0));
        b.index.push(p[0], p[4], p[5], p[0], p[1], p[4], p[1], p[2], p[4], p[2], p[3], p[4]);
        // Seen from above whichever way it points.
        b.index.push(p[0], p[5], p[4], p[0], p[4], p[1], p[1], p[4], p[2], p[2], p[4], p[3]);
      };
      b.mesh = (parent, material = tiles) => {
        const geometry = new THREE.BufferGeometry();
        for (const [name, size] of [['position', 3], ['normal', 3], ['tile', 2], ['bake', 4], ['tint', 3], ['stray', 3], ['glazed', 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(b[name], size));
        geometry.setIndex(b.index);
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        parent.add(mesh);
        return mesh;
      };
      return b;
    }
    function board(text, wide, high, paint) {
      const canvas = document.createElement('canvas'), c = canvas.getContext('2d');
      canvas.width = 512; canvas.height = Math.round(512 * high / wide);
      paint(c, canvas.width, canvas.height, text);
      const map = new THREE.CanvasTexture(canvas);
      map.encoding = THREE.sRGBEncoding;
      map.anisotropy = 4;
      return new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
    }
    const PADS = {
      solid: ['white', 'ink'], rest: ['white', 'ink'], shore: ['white', 'ink'], porch: ['white', null], deck: ['white', 'ink'],
      sink: ['rose', null], move: ['white', 'moss'], spin: ['white', 'sun'], belt: ['slate', 'black'], choice: ['white', null]
    };

    function build() {
      const { spec, pads, rams, end, valves } = plan, { roof } = spec, wall = TONES[spec.tone], out = { group: new THREE.Group(), moving: [], shown: [], pebble: new THREE.DodecahedronGeometry(.055, 0), gate: null };
      const roll = dice(plan.level * 77 + 5), panels = { position: [], color: [], index: [] };
      lamps = [];
      for (let b = Math.floor(end / CELL / 4) - 1; b * 4 * CELL < BACK; b++) for (let a = -3; a <= 3; a++) {
        const x = (a * 4 + 2.5) * CELL, z = (b * 4 + 2.5) * CELL;
        if (x < X0 + .5 || x > X1 - .5 || z < end + .5 || z > BACK - .5) continue;
        const on = roll() < spec.lit, power = on ? (roof > 5 ? 3.6 : 2.5) : 0, m = panels.position.length / 3;
        if (on) lamps.push([x, roof - .04, z, power]);
        for (const [u, v] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) { panels.position.push(x + u, roof - .012, z + v); panels.color.push(...(on ? spec.haze.map(k => 2.1 * k ** .5) : [.12, .13, .13])); }
        panels.index.push(m, m + 1, m + 2, m, m + 2, m + 3);
      }
      const b = sheet(), L = BACK - end, W = X1 - X0, H = roof - BED;
      b.tone = wall;
      b.patch([X0, BED, BACK], [0, 0, -L], [0, H, 0], [1, 0, 0]);
      b.patch([X1, BED, end], [0, 0, L], [0, H, 0], [-1, 0, 0]);
      b.patch([X1, BED, BACK], [-W, 0, 0], [0, H, 0], [0, 0, -1]);
      b.patch([X0, BED, end], [MID - DOOR - X0, 0, 0], [0, H, 0], [0, 0, 1]);
      b.patch([MID + DOOR, BED, end], [X1 - MID - DOOR, 0, 0], [0, H, 0], [0, 0, 1]);
      b.patch([MID - DOOR, LINTEL, end], [2 * DOOR, 0, 0], [0, roof - LINTEL, 0], [0, 0, 1]);
      b.tone = TONES.white;
      b.patch([X0, BED, BACK], [W, 0, 0], [0, 0, -L], [0, 1, 0]);
      b.patch([X0, roof, end], [W, 0, 0], [0, 0, L], [0, -1, 0]);
      // The passage behind the door, into the dark.
      b.patch([MID - DOOR, 0, end], [0, 0, -PORCH], [0, LINTEL, 0], [1, 0, 0]);
      b.patch([MID + DOOR, 0, end - PORCH], [0, 0, PORCH], [0, LINTEL, 0], [-1, 0, 0]);
      b.patch([MID - DOOR, LINTEL, end - PORCH], [2 * DOOR, 0, 0], [0, 0, PORCH], [0, -1, 0]);
      b.patch([MID - DOOR, 0, end - PORCH], [2 * DOOR, 0, 0], [0, LINTEL, 0], [0, 0, 1]);
      // Pillars along both walls.
      plan.posts = [];
      for (let z = EDGE - 4.8; z > plan.front + 1; z -= 7.2) for (const x of [X0 + .75, X1 - .75]) {
        if (pads.some(p => Math.abs(p.x - x) < p.w / 2 + 1 && Math.abs(p.z - z) < p.d / 2 + 1) || rams.some(r => Math.abs(r.z - z) < 1.4)) continue;
        plan.posts.push({ x, z, r: .34 });
        const parts = 16;
        b.tone = wall;
        for (let k = 0; k < parts; k++) for (let y = BED; y < roof - .01; y += CELL) {
          const corner = (n, h) => { const a = n / parts * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return b.vertex(x + c * .34, h, z + s * .34, c, 0, s, n / parts * 2.1, h); };
          const p = corner(k, y), q = corner(k + 1, y), r = corner(k + 1, y + CELL), s = corner(k, y + CELL);
          b.index.push(p, s, r, p, r, q);
        }
      }
      for (const pad of pads) {
        const [tone, edge] = PADS[pad.k].map(name => TONES[name]), still = ['solid', 'rest', 'shore', 'porch', 'deck'].includes(pad.k), s = still ? b : sheet();
        if (!still) { s.dx = pad.x; s.dy = pad.y; s.dz = pad.z; s.wet = .12; }
        const [x, y, z] = still ? [pad.x, pad.y, pad.z] : [0, 0, 0];
        s.slab(x, z, pad.w, pad.d, y - pad.h, y, tone, edge);
        if (pad.k === 'spin') s.slab(x, z, .5, .5, y - 3.6, y - pad.h, TONES.sun, null);
        if (pad.k === 'belt') for (let k = 0; k < 3; k++) { const way = pad.bx ? [Math.sign(pad.bx), 0] : [0, Math.sign(pad.bz)], o = (k - 1) * .85; s.arrow(way[0] * o, way[1] * o, .62, way[0], way[1], .004, TONES.sun); }
        if (pad.k === 'choice' && pad.safe) {
          const glow = new THREE.Mesh(new THREE.PlaneGeometry(pad.w - .1, pad.d - .1), new THREE.MeshBasicMaterial({ color: 0x6fe6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
          glow.rotation.x = -Math.PI / 2;
          glow.position.set(pad.x, .012, pad.z);
          out.group.add(glow);
          out.shown.push({ pad, glow });
        }
        if (!still) out.moving.push({ pad, mesh: s.mesh(out.group) });
      }
      for (const ram of rams) {
        const s = sheet(), long = X1 - X0 + 2;
        Object.assign(s, { dx: MID, dz: ram.z, wet: .1 });
        s.slab(0, 0, long, ram.d, .02, ram.h, TONES.coral, TONES.black, .12);
        out.moving.push({ ram, long, mesh: s.mesh(out.group) });
      }
      out.fixed = b.mesh(out.group);
      const wet = { position: [], bake: [], tint: [], index: [] }, nx = Math.round(W / CELL), nz = Math.round((EDGE - plan.front) / CELL) + 1;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = X0 + W * i / nx, z = EDGE + (plan.front - EDGE) * j / nz, light = lightAt(x, WATER, z, 0, 1, 0);
        wet.position.push(x, WATER, z); wet.bake.push(light, roof); wet.tint.push(...spec.haze.map(k => k * .35 + light * k ** .5));
        if (i && j) { const q = wet.position.length / 3 - 1, o = q - nx - 1; wet.index.push(o - 1, o, q, o - 1, q, q - 1); }
      }
      const plane = (from, sizes, material) => {
        const g = new THREE.BufferGeometry();
        for (const [name, size] of sizes) g.setAttribute(name, new THREE.Float32BufferAttribute(from[name], size));
        g.setIndex(from.index);
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, material);
        out.group.add(mesh);
        return mesh;
      };
      material2side(surface); material2side(glare);
      plane(wet, [['position', 3], ['bake', 2], ['tint', 3]], surface).renderOrder = 2;
      plane(panels, [['position', 3], ['color', 3]], glare);

      // Signs: the name of the hall behind the start and over the way ahead, the way out, and what the tiles mean.
      const exit = board('EXIT', 1.5, .5, (c, w, h, text) => { c.fillStyle = '#0c7a45'; c.fillRect(0, 0, w, h); c.fillStyle = '#eafff0'; c.font = 'bold ' + h * .72 + 'px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h * .54); });
      exit.position.set(MID, LINTEL + .42, end + .02);
      const plate = board(spec.name, 2.6, .95, (c, w, h, text) => {
        c.fillStyle = '#e9ece6'; c.fillRect(0, 0, w, h); c.fillStyle = '#14506b'; c.fillRect(0, 0, w, h * .34); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = '#eef4f2'; c.font = 'bold ' + h * .22 + 'px Arial'; c.fillText('HALL ' + (plan.level + 1), w / 2, h * .18);
        c.fillStyle = '#14506b'; c.font = 'bold ' + h * .22 + 'px Arial'; c.fillText(text, w / 2, h * .54); c.font = h * .14 + 'px Arial'; c.fillText('NO SPLASHING', w / 2, h * .82);
      });
      plate.position.set(X0 + .02, 1.75, EDGE + 1.3); plate.rotation.y = Math.PI / 2;
      out.group.add(exit, plate);
      for (const mesh of [exit, plate]) mesh.material.color.setScalar(mesh === exit ? 1 : .55 + .3 * spec.lit);

      // Small heaps of stones where pebbles are picked up.
      for (const pad of pads) if (pad.k === 'rest' || pad.i === 0) for (let k = 0; k < 9; k++) {
        const heap = new THREE.Mesh(out.pebble, stone), a = k * 2.4, r = .05 * Math.sqrt(k);
        heap.position.set(pad.x - Math.min(pad.w / 2, 3) + .55 + Math.cos(a) * r * 1.6, .035 + (k < 4 ? .06 : 0), (pad.i ? pad.z : EDGE + .6) + Math.sin(a) * r * 1.6);
        heap.rotation.set(k, k * 2, 0);
        out.group.add(heap);
      }
      for (const valve of valves) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(.06, .08, .95, 12), steel), wheel = new THREE.Group(), rim = new THREE.Mesh(new THREE.TorusGeometry(.24, .028, 8, 24), steel);
        post.position.set(valve.x, .47, valve.z);
        wheel.add(rim);
        for (let k = 0; k < 3; k++) { const bar = new THREE.Mesh(new THREE.CylinderGeometry(.016, .016, .46, 6), steel); bar.rotation.z = k * Math.PI / 3; wheel.add(bar); }
        wheel.position.set(valve.x, 1.0, valve.z);
        wheel.rotation.x = -Math.PI / 2;
        valve.wheel = wheel;
        out.group.add(post, wheel);
      }
      if (valves.length) {
        out.gate = new THREE.Group();
        for (let k = 0; k <= 9; k++) { const bar = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, LINTEL, 8), steel); bar.position.set(MID - DOOR + .12 + k * (2 * DOOR - .24) / 9, LINTEL / 2, end - .12); out.gate.add(bar); }
        for (const y of [.35, LINTEL - .3]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * DOOR, .07, .05), steel); bar.position.set(MID, y, end - .12); out.gate.add(bar); }
        out.group.add(out.gate);
      }
      return out;
    }
    function material2side(material) { material.side = THREE.DoubleSide; }
    function clear() {
      if (!built) return;
      group.remove(built.group);
      built.group.traverse(part => {
        part.geometry?.dispose();
        if (part.material && ![tiles, surface, glare, steel, stone].includes(part.material)) { part.material.map?.dispose(); part.material.dispose(); }
      });
      built = null;
      pebbles.length = 0;
    }

    function enter(seed) {
      clear();
      plan = lay(seed);
      plan.posts = [];
      own.course.value = 1;
      built = build();
      group.add(built.group);
      for (const pad of plan.pads) { place(pad); Object.assign(pad.old, pad.now); }
      hunters.length = 0;
      const roll = dice(plan.level * 13 + plan.ease + 3);
      for (let i = 0; i < EASE[plan.ease].hunters(plan.level); i++) {
        const beast = beasts[i] ||= kin.one();
        if (!beast.group.parent) group.add(beast.group);
        beast.lay();
        const h = { i, x: MID + (roll() - .5) * 7, z: EDGE - 9 - (plan.front ? (EDGE - plan.front) * (.25 + .6 * (i + roll() * .5) / 3) : 0), y: -2.1, yaw: roll() * 6, pace: .9, mode: 'roam', sure: 0, beast };
        roam(h);
        hunters.push(h);
      }
      beasts.forEach((beast, i) => { beast.group.visible = i < hunters.length; });
      heard.length = events.length = 0;
      group.visible = true;
      Object.assign(me, { on: null, vy: 0, wet: false, climb: null, mark: plan.pads[0], carried: PEBBLES, feet: 0, buffer: 0, coyote: 0 });
      return { x: MID, z: 2.2, yaw: 0 };
    }
    function ripple(x, z, strength) { shared.ripples.value[nextRipple++ % 8].set(x, z, shared.time.value, Math.min(1.6, strength)); }

    function update() {
      if (!plan || !group.visible) return;
      // By the clock of the game, which stands still while the menu is open.
      const dt = pace;
      shared.time.value = t;
      for (const { pad, ram, long, mesh } of built.moving) {
        if (pad) { mesh.position.set(pad.now.x, pad.now.y, pad.now.z); mesh.rotation.y = pad.now.a; }
        else mesh.position.set(ram.side < 0 ? front(ram) - long / 2 : front(ram) + long / 2, 0, ram.z + (ram.hint ? .012 * Math.sin(t * 70) : 0));
      }
      for (const { pad, glow } of built.shown) {
        // The way lights up tile by tile, then stays dark for as long again.
        const round = (pad.of + 2.5) * HOP / 1.7, s = (t % round) - pad.turn * HOP / 1.7;
        glow.material.opacity = .85 * smooth(s, 0, .12) * (1 - smooth(s, .55, 1.05));
        glow.position.y = pad.now.y + .012;
      }
      for (const valve of plan.valves) { valve.spin += ((valve.turned ? 1 : 0) - valve.spin) * (1 - Math.exp(-dt * 2.5)); valve.wheel.rotation.z = valve.spin * 9; }
      if (built.gate) { const up = plan.valves.every(v => v.turned) ? 1 : 0; built.gate.position.y += (up * (LINTEL - .12) - built.gate.position.y) * (1 - Math.exp(-dt * 1.6)); }
      for (const h of hunters) {
        if (rules.lead) think(h, dt); else trail(h, dt);
        const hunting = h.mode === 'hunt', held = h.mode === 'seize', s = held ? t - h.since : 0;
        if (held) h.y = s < .7 ? -1.3 + 1.75 * smooth(s, 0, .55) : .45 - 2.9 * smooth(s, .95, 2.1);
        h.beast.pose({ x: h.x, y: h.y, z: h.z, yaw: h.yaw, pitch: held ? .10 : hunting ? .06 : 0, pace: h.pace, ears: h.mode === 'roam' ? .25 + .2 * Math.sin(t * .6 + h.i) : 1, jaw: held ? 1 : hunting ? .25 : 0, reach: held ? 1 : 0 }, dt, t);
        h.wake = (h.wake || 0) - dt * (hunting ? 2.6 : h.mode === 'search' ? 1.6 : .5);
        if (h.wake < 0) { h.wake = 1; ripple(h.x, h.z, hunting ? 1.1 : h.mode === 'roam' ? .22 : .6); }
      }
      for (let i = pebbles.length - 1; i >= 0; i--) if (!fly(pebbles[i], Math.min(dt, .03))) { built.group.remove(pebbles[i].mesh); pebbles.splice(i, 1); }
    }

    const footAt = (x, z, reach) => support(x, z, reach)?.now.y ?? TREAD;
    return {
      group, enter, update, advance, move, collide, trace, ripple, hear, report, follow, catching, seize, holding, toss, events, heard, hunters, me, rules,
      leave() { group.visible = false; heard.length = events.length = 0; },
      ready: () => !!plan, reflect() {},
      footing: (x, z, height) => plan ? footAt(x, z, height + STEP) : height,
      ground: () => me.feet, level: () => WATER, waterLevel: WATER, pending: 0,
      bottom: (x, z) => support(x, z, 9, 0)?.now.y ?? BED,
      depth: (x, z) => support(x, z, 9) && !(me.wet && Math.hypot(x - me.x, z - me.z) < .5) ? 0 : WATER - TREAD,
      settle(x, z, height) {
        if (!plan) return 0;
        const y = footAt(x, z, (height ?? 0) + STEP);
        Object.assign(me, { x, z, feet: y, vy: 0, on: null, climb: null, wet: y <= TREAD, air: 0, coyote: 0, buffer: 0 });
        return y;
      },
      sink(i, at) { const pad = plan?.pads[i]; if (pad && pad.sunkAt == null) pad.sunkAt = at; },
      valve(i) {
        const valve = plan?.valves[i];
        if (!valve || valve.turned) return 0;
        valve.turned = true;
        hear(valve.x, valve.z, .9);
        return plan.valves.filter(v => !v.turned).length;
      },
      // The valve in reach, in the words of the interaction prompt.
      reach(pos, yaw) {
        for (const valve of plan?.valves || []) {
          const dx = valve.x - pos.x, dz = valve.z - pos.z, far = Math.hypot(dx, dz);
          if (valve.turned || far > 1.5 || me.wet || (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (far || 1) < .55) continue;
          return { key: valve, label: 'VALVE', hint: 'Hold E to open the valve', hold: 1.3, act: () => { events.push({ k: 'valve', i: valve.i }); } };
        }
        return null;
      },
      // Where a player starts again: the last wide platform reached.
      start() { const mark = me.mark || plan.pads[0]; return mark.i ? { x: mark.x, z: mark.z + mark.d / 2 - .9, yaw: 0 } : { x: MID, z: 2.2, yaw: 0 }; },
      get done() { return !!plan && me.z < plan.end - 1.1; },
      get valvesLeft() { return plan ? plan.valves.filter(v => !v.turned).length : 0; },
      get valvesTurned() { return plan ? plan.valves.filter(v => v.turned).map(v => v.i) : []; },
      get plan() { return plan; }, get wet() { return me.wet; }, get clock() { return t; }, set clock(value) { t = value; },
      // How near the closest one is that is after something; 0 far away, 1 on top of the player.
      get dread() { return hunters.reduce((most, h) => h.mode === 'roam' ? most : Math.max(most, clamp(1 - Math.hypot(h.x - me.x, h.z - me.z) / 16, .12, 1)), 0); },
      mood() { const { haze, lit } = plan.spec, k = .45 + .55 * lit; return { name: 'game', red: 0, density: .020, stray: haze.map(v => v * k), light: haze.map(v => v * (.18 + .42 * lit)) }; },
      flow: () => [0, 0], drench: () => 0, roar: () => 0, swims: () => false, slideNear: () => null, denNear: () => null, shaftNear: () => null, whirlAt: () => null,
      findHall: () => null, conjure: () => false, stir() {}, watch() {}, openDrain() {}, strike() {}, afloatNear: () => [], floatOf: () => null, order() {}, vanish() {},
      set crowd(list) {}, set onRift(call) {}, set onGone(call) {}
    };
  }
  window.StillWater = { create, LEVELS, EASE, PEBBLES, seedOf, read, lay };
})();
