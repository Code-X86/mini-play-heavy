// The rarer halls of the Poolrooms, and the light each hall is given: dark and sunlit halls,
// the spiral stair, the curved corridor, the night tunnel, the red hall and the giant duck.
// Layout, collisions, baked light and meshes read the same few functions defined here.
(function () {
  'use strict';

  const CELL = 1.2, N = 16, SPAN = CELL * N, MID = 8.5 * CELL, WATER = -0.15;
  const TAU = Math.PI * 2;
  const KINDS = ['spiral', 'bend', 'night', 'red'];
  const mod = (a, b) => ((a % b) + b) % b;
  const mix = (a, b, k) => a + (b - a) * k;

  // ---------------------------------------------------------------- where they are
  // Three of the new rooms, a sunlit pool and a dark one always lie around the first hall,
  // in a different order on every floor.
  const AROUND = [[-1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  const NEARBY = [['spiral'], ['bend'], ['night'], ['basin', 'sun'], ['basin', 'dark']];
  function nearby(cx, cz, hash) {
    const own = AROUND.findIndex(([x, z]) => x === cx && z === cz);
    if (own < 0) return null;
    const mine = hash(own, 0, 60);
    return NEARBY[AROUND.filter((_, k) => hash(k, 0, 60) < mine).length] || null;
  }

  // Elsewhere about one hall in six is one of them, and the red one is the rarest.
  const pick = h => h < .045 ? 'spiral' : h < .100 ? 'bend' : h < .150 ? 'night' : h < .175 ? 'red' : null;

  // Which arches lead into these rooms: the corridor and the tunnel only have middle ones.
  function slots(a, b, h) {
    if (a === 'night' || b === 'night') return h < .5 ? [1] : [2];
    if (a === 'bend' || b === 'bend') return h < .4 ? [1, 2] : h < .7 ? [1] : [2];
    return null;
  }

  // ---------------------------------------------------------------- spiral stair
  const WELL = { r: 4.8, shaft: 2.2, steps: 30, rise: .2, bed: -9, water: -2.4, roof: 7.2 };
  const turnOf = (round, u, v) => mod((Math.atan2(v, u) - round.start) * round.way, TAU) / TAU;
  function stair(round, x, z) {
    const u = x - round.x, v = z - round.z;
    if (Math.hypot(u, v) < WELL.shaft) return WELL.bed;
    return -(1 + Math.min(WELL.steps - 1, Math.floor(turnOf(round, u, v) * WELL.steps))) * WELL.rise;
  }

  // ---------------------------------------------------------------- curved corridor
  // A ring of water between two waving walls, with short passages out to the arches.
  const RING = { inner: 4.3, outer: 7.3, wave: .35, folds: 5, bed: -.65, roof: 3.6, near: 5, half: 1.8 };
  const sway = a => RING.wave * Math.sin(RING.folds * a);
  const inRing = (u, v) => {
    const r = Math.hypot(u, v), w = sway(Math.atan2(v, u));
    return Math.min(r - RING.inner - w, RING.outer + w - r);
  };
  // Distance to the nearest wall; negative inside one.
  function gap(p, x, z) {
    const u = x - p.ring.x, v = z - p.ring.z;
    let best = inRing(u, v);
    for (const door of p.ring.doors) {
      const beside = (door.across ? u : v) - door.mid, out = (door.across ? v : u) * door.sign;
      best = Math.max(best, Math.min(RING.half - Math.abs(beside), out - RING.near));
    }
    return best;
  }
  const ringFloor = (p, x, z) => inRing(x - p.ring.x, z - p.ring.z) > 0 ? RING.bed : 0;

  // ---------------------------------------------------------------- layout
  function lay(p, hash, { openArch, openings, column }) {
    const { cx, cz, x0, z0, kind } = p, at = (i, j) => j * N + i;
    if (kind === 'spiral') {
      p.roof.fill(WELL.roof);
      p.water = WELL.water;
      p.rounds.push({
        x: x0 + MID, z: z0 + MID, i: 8, j: 8, reach: 4, half: 4.5 * CELL, rings: [[WELL.r, 0]], use: 'spiral',
        start: Math.floor(hash(cx, cz, 61) * 8) * Math.PI / 4, way: hash(cx, cz, 62) < .5 ? 1 : -1
      });
      for (let k = 0; k < 8; k++) {
        const a = (k + .5) / 8 * TAU;
        p.columns.push({ x: x0 + MID + Math.cos(a) * 6.5, z: z0 + MID + Math.sin(a) * 6.5, r: .36, low: 0, high: WELL.roof });
      }
      p.sky = { x: x0 + MID, z: z0 + MID, r: 1.9, y: WELL.roof - .03, power: 2.7, tone: [.86, 1, .93], shine: 1.5 };
    } else if (kind === 'bend') {
      p.roof.fill(RING.roof);
      p.own = new Uint8Array(N * N);
      const doors = [];
      for (const [slotsOf, across, sign] of [
        [openings(cx, cz, true), 0, -1], [openings(cx + 1, cz, true), 0, 1], [openings(cx, cz, false), 1, -1], [openings(cx, cz + 1, false), 1, 1]
      ]) for (const slot of slotsOf) doors.push({ across, sign, mid: (slot * 4 + 2.5) * CELL - MID });
      p.ring = { x: x0 + MID, z: z0 + MID, doors, slit: hash(cx, cz, 63) < .5, night: hash(cx, cz, 64) < .4 };
      for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) p.own[at(i, j)] = 1;
    } else if (kind === 'night') {
      // Two flooded aisles under repeating arches. One of them ends in front of the light.
      const turned = p.turned = hash(cx, cz, 65) < .5, low = -.6;
      const cell = (a, d) => turned ? at(d, a) : at(a, d);
      const arch = (a, d, crosswise) => turned ? openArch(d, a, crosswise ? 1 : 0, low) : openArch(a, d, crosswise ? 0 : 1, low);
      p.roof.fill(3.6);
      for (let d = 1; d < N; d++) for (let a = 1; a < N; a++) p.solid[cell(a, d)] = 1;
      for (const lane of [5, 9]) for (let d = 1; d < N; d++) for (let k = 0; k < 3; k++) {
        p.solid[cell(lane + k, d)] = 0;
        p.floor[cell(lane + k, d)] = low;
      }
      for (const lane of [5, 9]) for (const d of [4, 8, 12]) arch(lane, d, true);
      for (const d of [1, 13]) arch(8, d, false);
      // Dry passages in from the sides.
      for (const [list, from, wall] of [[openings(cx, cz, !turned), 1, 4], [turned ? openings(cx, cz + 1, false) : openings(cx + 1, cz, true), 13, 12]]) {
        for (const slot of list) {
          const row = 1 + slot * 4;
          for (let k = 0; k < 3; k++) for (let a = from; a < from + 3; a++) p.solid[cell(a, row + k)] = 0;
          if (turned) openArch(row, wall, 0, 0); else openArch(wall, row, 1, 0);
        }
      }
      const ends = [openings(cx, cz, turned), turned ? openings(cx + 1, cz, true) : openings(cx, cz + 1, false)];
      const free = [0, 1].filter(k => ends[k].length === 1), end = free.length === 2 ? Math.floor(hash(cx, cz, 66) * 2) : free[0] ?? 1;
      const lane = ends[end][0] === 1 ? 10.5 : 6.5, down = end ? N * CELL - .02 : CELL + .02, inward = end ? -1 : 1;
      const [x, z] = turned ? [x0 + down, z0 + lane * CELL] : [x0 + lane * CELL, z0 + down];
      p.disc = { x, y: 1.55, z, r: 1.12, axis: turned ? [inward, 0, 0] : [0, 0, inward], tone: [1, .33, .05] };
    } else {
      p.roof.fill(4.8);
      for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
        const ring = Math.min(i, j, N - i, N - j);
        p.floor[at(i, j)] = ring === 1 ? 0 : ring === 2 ? -.45 : -.9;
      }
      for (const j of [4, 8, 12]) for (const i of [4, 8, 12]) column(p, i, j, .42);
    }
  }

  // ---------------------------------------------------------------- light
  // Lamps of each hall (strength and colour), the light that is everywhere, and the sun.
  const OUT = [[-1, 0], [0, -1], [1, 0], [0, 1]];
  function illuminate(p, hash, first, given) {
    const { cx, cz, kind, x0, z0 } = p;
    p.lit = new Float32Array(16).fill(1);
    p.tone = [1, 1, 1];
    p.haze = [1, 1, 1, 1];                    // colour and strength of the stray light
    p.glows = [];
    p.sun = null;
    p.mood = 'plain';
    const glow = (x, y, z, power, tone, fall = .42) => p.glows.push({ x, y, z, power, tone, fall });
    if (kind === 'spiral') { p.haze = [.80, 1, .93, .40]; p.lit.fill(0); return; }
    if (kind === 'bend') {
      const { x, z, night, slit } = p.ring, tone = night ? [.50, .72, 1] : [1, .89, .70];
      p.lit.fill(0);
      p.mood = night ? 'moon' : 'sun';
      p.haze = night ? [.42, .62, 1, .30] : [1, .96, .88, .50];
      for (let k = 0; k < 5; k++) {
        const a = (k + .5) / 5 * TAU;
        glow(x + Math.cos(a) * 5.9, 1.5, z + Math.sin(a) * 5.9, night ? .42 : .80, tone, .30);
      }
      p.sun = { mode: 2, tone: tone.map(c => c * (night ? 1.15 : 1.9)), size: slit ? [.15, 1.12, 0] : [.42, .42, 1], port: [slit ? 20 : 10, slit ? 1.74 : 1.55, 0], core: [x, 2.95, z, RING.inner] };
      return;
    }
    if (kind === 'night') {
      const { x, y, z, axis, tone } = p.disc;
      p.lit.fill(0);
      p.mood = 'dark';
      p.haze = [.26, .42, 1, .10];
      for (const [out, power] of [[.7, 1.25], [3.4, .50]]) glow(x + axis[0] * out, y + .3, z + axis[2] * out, power, tone, .16);
      return;
    }
    if (kind === 'red') {
      p.mood = 'red';
      p.tone = [1, .055, .035];
      for (let k = 0; k < 16; k++) p.lit[k] = hash(cx * 4 + k, cz, 67) < .5 ? .85 : 0;
      p.lit[5 + Math.floor(hash(cx, cz, 68) * 2) * 5] = .85;
      p.haze = [1, .09, .07, .34];
      return;
    }
    if (first || p.wet || kind === 'chambers' && !given && hash(cx, cz, 50) >= .20) return;
    const h = given === 'dark' ? 0 : given === 'sun' ? .3 : hash(cx, cz, 50);
    if (h < .20) {
      // A lamp or two left burning.
      p.mood = 'dark';
      p.lit.fill(0);
      p.tone = [.86, 1, .97];
      p.haze = [.66, .98, 1, .11];
      if (p.sky) Object.assign(p.sky, { power: .55, shine: .22, tone: [.62, .82, 1] });
      p.lit[[5, 6, 9, 10][Math.floor(hash(cx, cz, 51) * 4)]] = kind === 'basin' ? .62 : 1;
      if (kind === 'chambers' || hash(cx, cz, 52) < .4) p.lit[Math.floor(hash(cx, cz, 53) * 16)] = .8;
      return;
    }
    if (h < .48) return daylight(p, hash, glow);
    // Everywhere else the lamps differ a little from hall to hall.
    const tint = hash(cx, cz, 54);
    if (tint < .22) p.tone = [1, .93, .80];
    else if (tint < .38) p.tone = [.84, .96, 1];
    else if (tint < .50) { p.lit.fill(.72); p.haze = [1, 1, 1, .84]; }
  }

  // Hard sunlight through high windows or openings in the ceiling.
  function daylight(p, hash, glow) {
    const { cx, cz, kind, x0, z0 } = p, side = Math.floor(hash(cx, cz, 56) * 4), lean = (hash(cx, cz, 57) - .5) * .5;
    const [ox, oz] = OUT[side], rise = kind === 'basin' ? 1.02 : kind === 'atrium' ? 1.55 : 1.35;
    const long = Math.hypot(1, rise, lean), way = [(ox + oz * lean) / long, rise / long, (oz + ox * lean) / long];
    const sun = p.sun = { mode: 1, way, tone: [2.75, 2.18, 1.32], at: [], well: [-1e5, -1e5, 1e5, 1e5], eaves: -99, posts: p.columns.map(({ x, z, r }) => [x, z, r]) };
    p.mood = 'sun';
    p.lit.fill(0);
    p.haze = [.88, .96, 1, .30];
    if (kind === 'basin') {
      const y = 6.0, wall = x0 + (side === 2 ? 13 : 4) * CELL, back = z0 + (side === 3 ? 13 : 4) * CELL;
      for (const t of [5.2, 7.4, 9.6, 11.8]) sun.at.push(side & 1 ? [x0 + t * CELL, y, back] : [wall, y, z0 + t * CELL]);
      sun.u = side & 1 ? [1, 0, 0] : [0, 0, 1];
      sun.v = [0, 1, 0];
      sun.size = hash(cx, cz, 58) < .35 ? [.80, .80, 1] : [.78, .82, 0];
      sun.well = [x0 + 4 * CELL, z0 + 4 * CELL, x0 + 13 * CELL, z0 + 13 * CELL];
      sun.eaves = 4.8;
      sun.face = [-ox, 0, -oz];
    } else if (kind === 'atrium') {
      sun.at.push([p.sky.x, 9.58, p.sky.z]);
      sun.u = [1, 0, 0]; sun.v = [0, 0, 1];
      sun.size = [p.sky.r, p.sky.r, 1];
      Object.assign(p.sky, { power: 1.3, tone: [1, .95, .85] });
    } else {
      const turned = hash(cx, cz, 59) < .5;
      for (const a of [2.5, 6.5, 10.5, 14.5]) for (const b of [4.5, 12]) sun.at.push(turned ? [x0 + b * CELL, 4.78, z0 + a * CELL] : [x0 + a * CELL, 4.78, z0 + b * CELL]);
      sun.u = [1, 0, 0]; sun.v = [0, 0, 1];
      sun.size = turned ? [1.7, .42, 0] : [.42, 1.7, 0];
      sun.face = [0, -1, 0];
      for (let c = N + 1; c < N * N; c++) if (kind === 'canal' && c % N && p.solid[c]) sun.posts.push([x0 + (c % N + .5) * CELL, z0 + (Math.floor(c / N) + .5) * CELL, .62]);
      if (kind === 'canal') {
        const across = p.solid[4 * N + 5] === 1;
        sun.well = across ? [x0 + 6 * CELL, -1e5, x0 + 11 * CELL, 1e5] : [-1e5, z0 + 6 * CELL, 1e5, z0 + 11 * CELL];
      }
    }
    // What the lit patches throw back into the hall, and the sky itself.
    const places = sun.at.length > 4 ? [1, 4, 7].map(k => sun.at[k]) : sun.at.length > 1 ? [sun.at[0], sun.at[3]] : sun.at;
    for (const [x, y, z] of places) {
      const t = y / way[1];
      glow(x - way[0] * t, .35, z - way[2] * t, sun.at.length > 1 ? .50 : 1.1, [1, .90, .72], .22);
      if (sun.face) glow(x + sun.face[0] * .4, y + sun.face[1] * .4, z + sun.face[2] * .4, 1.0, [.86, .95, 1], .34);
    }
  }

  // ---------------------------------------------------------------- shading
  // Sunlight, worked out for every pixel by looking back towards the windows.
  const f = x => { const s = String(x); return s.includes('.') ? s : s + '.'; };
  const SUN = [
    'uniform int sunMode;', 'uniform vec3 sunWay, sunU, sunV, sunTone, sunSize, port;', 'uniform vec3 sunAt[8];', 'uniform vec3 sunPosts[9];',
    'uniform vec4 sunWell, core;', 'uniform float sunEaves;', 'uniform vec4 sunBox[6];', 'uniform float sunTop[6];',
    'float opening(vec2 d, float soft) {',
    '  if (sunSize.z > .5) return 1. - smoothstep(-soft, soft, length(d) - sunSize.x);',
    '  vec2 e = 1. - smoothstep(vec2(-soft), vec2(soft), abs(d) - sunSize.xy);',
    '  return e.x * e.y;',
    '}',
    'float throughWindow(vec3 p, vec3 way, float soft, float spread, out float t) {',
    '  vec3 plane = cross(sunU, sunV); float across = dot(way, plane); t = -1.;',
    '  if (abs(across) < .001) return 0.;',
    '  t = dot(sunAt[0] - p, plane) / across;',
    '  if (t <= .001) return 0.;',
    '  vec3 q = p + way * t; float on = 0.;',
    '  for (int i = 0; i < 8; i++) { vec3 d = q - sunAt[i]; on = max(on, opening(vec2(dot(d, sunU), dot(d, sunV)), soft + spread * t)); }',
    '  return on;',
    '}',
    'float throughPort(vec3 at, float r, float soft) {',
    '  float each = 6.2831853 / port.x, a = atan(at.z, at.x);',
    '  return opening(vec2((mod(a + each * .5, each) - each * .5) * r, at.y - port.y), soft);',
    '}',
    'float inWell(vec2 q) { vec4 e = smoothstep(vec4(-.02), vec4(.02), vec4(q - sunWell.xy, sunWell.zw - q)); return e.x * e.y * e.z * e.w; }',
    'float sunOn(vec3 p, vec3 n) {',
    '  if (sunMode == 1) {',
    '    float facing = dot(n, sunWay), t; if (facing <= 0.) return 0.;',
    '    float on = throughWindow(p, sunWay, .010, .0045, t);',
    '    if (on <= 0.) return 0.;',
    '    if (p.y < -.01) on *= inWell(p.xz - sunWay.xz * p.y / sunWay.y);',
    '    if (p.y < sunEaves) on *= inWell(p.xz + sunWay.xz * (sunEaves - p.y) / sunWay.y);',
    '    float flat_ = length(sunWay.xz); vec2 way = sunWay.xz / flat_;',
    '    for (int i = 0; i < 9; i++) {',
    '      vec2 w = sunPosts[i].xy - p.xz; float far = dot(w, way);',
    '      if (sunPosts[i].z > 0. && far > 0. && far < t * flat_) on *= smoothstep(-.015, .015 + far * .006, abs(w.x * way.y - w.y * way.x) - sunPosts[i].z);',
    '    }',
    // Blocks standing in the light: left, right, near and far side, and how high they are.
    '    for (int i = 0; i < 6; i++) if (sunTop[i] > 0.) {',
    '      vec2 inv = 1. / (sunWay.xz + vec2(.00001)), a = (sunBox[i].xy - sunBox[i].zw - p.xz) * inv, b = (sunBox[i].xy + sunBox[i].zw - p.xz) * inv;',
    '      vec2 from = min(a, b), to = max(a, b); float enter = max(max(from.x, from.y), 0.), leave = min(min(to.x, to.y), t);',
    '      if (p.y + sunWay.y * enter < sunTop[i]) on *= 1. - smoothstep(.02, .10, leave - enter);',
    '    }',
    '    return on * facing;',
    '  }',
    '  if (sunMode == 2) {',
    '    vec3 rel = p - core.xyz; float r = length(rel.xz), wall = core.w + ' + f(RING.wave) + ' * sin(' + f(RING.folds) + ' * atan(rel.z, rel.x));',
    '    float facing = -dot(n, normalize(rel));',
    '    if (facing <= 0. || r < wall + .02) return 0.;',
    '    return throughPort(vec3(rel.x, core.y + rel.y * wall / r, rel.z), wall, .012 + .012 * (r - wall)) * facing;',
    '  }',
    '  return 0.;',
    '}',
    // The windows themselves, along a ray leaving the water.
    'float sunSeen(vec3 p, vec3 way) {',
    '  float t;',
    '  if (sunMode == 1) return throughWindow(p, way, .04, .0, t);',
    '  if (sunMode == 2) {',
    '    vec2 rel = p.xz - core.xz; float a = dot(way.xz, way.xz), b = dot(rel, way.xz), d = b * b - a * (dot(rel, rel) - core.w * core.w);',
    '    if (d <= 0. || b >= 0.) return 0.;',
    '    vec3 at = p + way * ((-b - sqrt(d)) / a);',
    '    return throughPort(vec3(at.x - core.x, at.y, at.z - core.z), core.w, .05);',
    '  }',
    '  return 0.;',
    '}'
  ].join('\n');

  // Settings of one hall for the materials that need them.
  function settings(THREE) {
    const v3 = () => ({ value: new THREE.Vector3() }), v4 = () => ({ value: new THREE.Vector4() }), many = n => ({ value: Array.from({ length: n }, () => new THREE.Vector3()) });
    return {
      sunMode: { value: 0 }, sunWay: v3(), sunU: v3(), sunV: v3(), sunTone: v3(), sunSize: v3(), port: v3(), sunAt: many(8), sunPosts: many(9),
      sunWell: { value: new THREE.Vector4() }, core: { value: new THREE.Vector4() }, sunEaves: { value: -99 },
      sunBox: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, sunTop: { value: new Array(6).fill(0) },
      pond: { value: WATER }, gloom: { value: 0 }, course: { value: 1 }, grout: { value: 1 }, mirrorOn: { value: 0 },
      gridAt: v4(), gridUse: v4(), gridTurn: v4(), gridTone: v3(), portAt: v4(), portWay: v4(), portTone: v3(), portSize: { value: 0 },
      discAt: v3(), discAxis: { value: new THREE.Vector3(0, 1, 0) }, discTone: v3(), discSize: { value: 0 }
    };
  }
  function set(to, p) {
    const { sun, sky } = p, disc = p.disc || p.mirror, put = (name, list) => list && to[name].value.fromArray(list);
    to.sunMode.value = sun ? sun.mode : 0;
    to.pond.value = p.water;
    to.gloom.value = p.kind === 'spiral' ? .85 : 0;
    to.discSize.value = 0;
    to.course.value = p.course ?? 1;
    to.grout.value = p.great?.grout ?? 1;
    to.mirrorOn.value = 0;
    const { grid, ports } = p.great || {};
    to.gridAt.value.w = to.portAt.value.w = 0;
    if (grid) for (const key of ['gridAt', 'gridUse', 'gridTurn', 'gridTone']) put(key, grid[key]);
    if (ports) for (const key of ['portAt', 'portWay', 'portTone']) put(key, ports[key]);
    if (ports) to.portSize.value = ports.size;
    for (let k = 0; k < 6; k++) {
      const box = sun?.boxes?.[k];
      if (box) to.sunBox.value[k].fromArray(box);
      to.sunTop.value[k] = box ? box[4] : 0;
    }
    if (disc) {
      to.discAt.value.set(disc.x, disc.y, disc.z);
      to.discAxis.value.fromArray(disc.axis);
      to.discTone.value.fromArray(disc.tone).multiplyScalar(1.5);
      to.discSize.value = disc.r;
    } else if (sky) {
      to.discAt.value.set(sky.x, sky.y, sky.z);
      to.discAxis.value.set(0, 1, 0);
      to.discTone.value.fromArray(sky.tone).multiplyScalar(2.45 * sky.shine);
      to.discSize.value = sky.r;
    }
    if (!sun) return;
    for (const [name, key] of [['sunTone', 'tone'], ['sunSize', 'size'], ['sunWay', 'way'], ['sunU', 'u'], ['sunV', 'v'], ['port', 'port'], ['core', 'core'], ['sunWell', 'well']]) put(name, sun[key]);
    to.sunEaves.value = sun.eaves ?? -99;
    to.sunAt.value.forEach((v, k) => v.fromArray(sun.at?.[k] || [0, -999, 0]));
    to.sunPosts.value.forEach((v, k) => v.fromArray(sun.posts?.[k] || [0, 0, 0]));
  }

  // ---------------------------------------------------------------- meshes
  // Turns a quad so that it faces the way of its first normal.
  function facing(b, p, q, s, t) {
    const at = (i, k) => b.position[i * 3 + k], e = k => at(q, k) - at(p, k), g = k => at(s, k) - at(p, k);
    const turn = (e(1) * g(2) - e(2) * g(1)) * b.normal[p * 3] + (e(2) * g(0) - e(0) * g(2)) * b.normal[p * 3 + 1] + (e(0) * g(1) - e(1) * g(0)) * b.normal[p * 3 + 2];
    if (turn < 0) b.face(p, t, s, q); else b.face(p, q, s, t);
  }
  // A patch from two parameters. at(i, k) gives x, y, z, normal and tile coordinates.
  function patch(b, rows, cols, at) {
    let before = null;
    for (let i = 0; i <= rows; i++) {
      const line = [];
      for (let k = 0; k <= cols; k++) line.push(b.vertex(...at(i / rows, k / cols), 0));
      if (before) for (let k = 0; k < cols; k++) facing(b, before[k], line[k], line[k + 1], before[k + 1]);
      before = line;
    }
  }

  function* spiralMesh(p, b, round) {
    const { x, z, start, way } = round, { r, shaft, steps, rise, bed } = WELL;
    const angle = k => start + way * k / steps * TAU, high = k => -(k + 1) * rise;
    for (let k = 0; k < steps; k++) {
      const y = high(k), a = t => mix(angle(k), angle(k + 1), t);
      patch(b, 2, 2, (i, j) => { const c = Math.cos(a(i)), s = Math.sin(a(i)), d = mix(shaft, r, j); return [x + c * d, y, z + s * d, 0, 1, 0, x + c * d, z + s * d]; });
      patch(b, 2, Math.max(1, Math.round(-y / 1.2)), (i, j) => { const c = Math.cos(a(i)), s = Math.sin(a(i)), h = mix(y, 0, j); return [x + c * r, h, z + s * r, -c, 0, -s, (a(i) - start) * r, h]; });
      patch(b, 2, 3, (i, j) => { const c = Math.cos(a(i)), s = Math.sin(a(i)), h = y - (y - bed) * j * j; return [x + c * shaft, h, z + s * shaft, -c, 0, -s, (a(i) - start) * shaft, h]; });
      // The riser down to the next step; the last one looks up at the first.
      const last = k === steps - 1, c = Math.cos(angle(k + 1)), s = Math.sin(angle(k + 1)), sign = last ? -way : way, to = last ? high(0) : high(k + 1);
      patch(b, 2, last ? 5 : 1, (i, j) => { const d = mix(shaft, r, i), h = mix(y, to, j); return [x + c * d, h, z + s * d, -s * sign, 0, c * sign, d, h]; });
      yield;
    }
    patch(b, 1, steps * 2, (i, j) => { const c = Math.cos(start + j * TAU), s = Math.sin(start + j * TAU), d = shaft * i; return [x + c * d, bed, z + s * d, 0, 1, 0, x + c * d, z + s * d]; });
  }

  const RIBS = 120;
  function* bendMesh(p, b, light) {
    const { x, z, doors } = p.ring, { inner, outer, wave, folds, bed, roof, half } = RING;
    const wall = (a, base, h, out) => {
      const r = base + sway(a), slope = wave * folds * Math.cos(folds * a), c = Math.cos(a), s = Math.sin(a);
      const nx = r * c + slope * s, nz = r * s - slope * c, l = Math.hypot(nx, nz) * out;
      return [x + c * r, h, z + s * r, nx / l, 0, nz / l, a * base, h];
    };
    const rows = 4, high = k => k === 0 ? bed : k === .25 ? 0 : (k - .25) / .75 * roof;
    // Where each passage meets the ring.
    const cuts = doors.map(door => {
      const base = door.across ? door.sign * Math.PI / 2 : door.sign > 0 ? 0 : Math.PI, flip = door.across ? -door.sign : door.sign;
      const bearing = beside => {
        let low = -1.1, top = 1.1;
        for (let k = 0; k < 30; k++) { const m = (low + top) / 2; if ((outer + sway(base + m)) * Math.sin(m) < beside * flip) low = m; else top = m; }
        return base + (low + top) / 2;
      };
      const ends = [bearing(door.mid - half), bearing(door.mid + half)].sort((a, c) => a - c);
      return { door, bearing, from: mod(ends[0], TAU), length: ends[1] - ends[0] };
    }).sort((a, c) => a.from - c.from);
    const stretch = (from, length, low, top, count) => patch(b, Math.max(1, Math.ceil(length / TAU * RIBS)), count, (i, j) => wall(from + length * i, outer, count === rows ? high(j) : mix(low, top, j), -1));
    for (let k = 0; k < cuts.length; k++) {
      const cut = cuts[k], next = cuts[(k + 1) % cuts.length], end = cut.from + cut.length;
      stretch(cut.from, cut.length, bed, 0, 1);
      yield;
      stretch(end, mod(next.from - end, TAU) || TAU - cut.length, bed, roof, rows);
      yield;
      const { across, sign, mid } = cut.door, edge = SPAN - MID;
      const spot = (beside, out) => across ? [x + beside, z + out * sign] : [x + out * sign, z + beside];
      const meets = beside => { const a = cut.bearing(beside), r = outer + sway(a); return r * Math.abs(across ? Math.sin(a) : Math.cos(a)); };
      for (const [h, up] of [[0, 1], [roof, -1]]) patch(b, 8, 2, (i, j) => {
        const beside = mid - half + 2 * half * i, [px, pz] = spot(beside, mix(meets(beside), edge, j));
        return [px, h, pz, 0, up, 0, px, pz];
      });
      for (const s of [-1, 1]) patch(b, 2, 3, (i, j) => {
        const out = mix(meets(mid + s * half), edge, i), [px, pz] = spot(mid + s * half, out);
        return [px, roof * j, pz, across ? -s : 0, 0, across ? 0 : -s, out, roof * j];
      });
      yield;
    }
    for (let part = 0; part < 12; part++) {
      const a = i => (part + i) / 12 * TAU, n = RIBS / 12;
      patch(b, n, rows, (i, j) => wall(a(i), inner, high(j), 1));
      for (const [h, up] of [[bed, 1], [roof, -1]]) patch(b, n, 3, (i, j) => {
        const r = mix(inner, outer, j) + sway(a(i)), px = x + Math.cos(a(i)) * r, pz = z + Math.sin(a(i)) * r;
        return [px, h, pz, 0, up, 0, px, pz];
      });
      yield;
    }
    // The lit openings in the inner wall.
    const { port: [count, middle], size: [hu, hv, round], tone } = p.sun, bright = tone.map(c => c * 1.35);
    for (let k = 0; k < count; k++) {
      const a = k / count * TAU, at = (u, v, out) => { const t = a + u / inner, r = inner + sway(t) + out; return [x + Math.cos(t) * r, middle + v, z + Math.sin(t) * r]; };
      for (const [grow, out, shade] of [[.055, .012, p.ring.night ? [.05, .08, .12] : [.30, .33, .32]], [0, .02, bright]]) {
        if (round) disc(light, 28, t => at(Math.cos(t) * (hu + grow), Math.sin(t) * (hv + grow), out), at(0, 0, out), shade);
        else quad(light, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => at(u * (hu + grow), v * (hv + grow), out)), shade);
      }
    }
  }

  // Flat bright shapes. Drawn from both sides, so their winding does not matter.
  function quad(light, corners, tone) {
    const n = light.position.length / 3;
    for (const corner of corners) { light.position.push(...corner); light.color.push(...tone); }
    light.index.push(n, n + 1, n + 2, n, n + 2, n + 3, n, n + 2, n + 1, n, n + 3, n + 2);
  }
  function disc(light, parts, rim, centre, tone, edge = tone) {
    const n = light.position.length / 3;
    light.position.push(...centre);
    light.color.push(...tone);
    for (let k = 0; k <= parts; k++) {
      light.position.push(...rim(k / parts * TAU));
      light.color.push(...edge);
      if (k) light.index.push(n, n + k, n + k + 1, n, n + k + 1, n + k);
    }
  }

  // Windows of a sunlit hall and the round light of the tunnel.
  function panes(p, light) {
    const { sun, disc: lamp } = p;
    if (sun?.face) {
      const { u, v, size: [hu, hv, round], face } = sun;
      for (const [cx, cy, cz] of sun.at) {
        const at = (a, c, out) => [0, 1, 2].map(k => [cx, cy, cz][k] + u[k] * a + v[k] * c + face[k] * out);
        for (const [grow, out, shade] of [[.07, .010, [.42, .46, .45]], [0, .018, [2.5, 2.4, 2.15]]]) {
          if (round) disc(light, 32, t => at(Math.cos(t) * (hu + grow), Math.sin(t) * (hv + grow), out), at(0, 0, out), shade);
          else quad(light, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => at(a * (hu + grow), c * (hv + grow), out)), shade);
        }
        if (!round) {
          // One glazing bar across the middle.
          const long = hu > hv, w = .022;
          quad(light, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => at(a * (long ? w : hu), c * (long ? hv : w), .024)), [.42, .46, .45]);
        }
      }
    }
    if (lamp) {
      const { x, y, z, r, axis } = lamp, at = (t, s, out) => [x + axis[2] * Math.cos(t) * s + axis[0] * out, y + Math.sin(t) * s, z + axis[0] * Math.cos(t) * s + axis[2] * out];
      disc(light, 48, t => at(t, r + .09, .004), at(0, 0, .004), [.05, .035, .03]);
      disc(light, 48, t => at(t, r, .012), at(0, 0, .012), [1.55, .60, .10], [1.20, .34, .03]);
    }
  }

  // Slanted light below each window, as shells that fade towards the floor.
  function beams(p, to) {
    const { at, u, v, way, size: [hu, hv] } = p.sun, parts = 28;
    for (const [x, y, z] of at) {
      const long = (y - p.water) / way[1], from = to.position.length / 3;
      for (let k = 0; k <= parts; k++) {
        const c = Math.cos(k / parts * TAU), s = Math.sin(k / parts * TAU);
        const out = [0, 1, 2].map(i => u[i] * hu * c + v[i] * hv * s), along = [0, 1, 2].map(i => v[i] * hv * c - u[i] * hu * s);
        const n = [along[1] * way[2] - along[2] * way[1], along[2] * way[0] - along[0] * way[2], along[0] * way[1] - along[1] * way[0]], l = Math.hypot(...n) || 1;
        for (const end of [0, 1]) {
          to.position.push(x + out[0] - way[0] * long * end, y + out[1] - way[1] * long * end, z + out[2] - way[2] * long * end);
          to.normal.push(n[0] / l, n[1] / l, n[2] / l);
          to.uv.push(0, 1 - end);
          to.tone.push(.95, .84, .64);
        }
        if (k) {
          const q = from + k * 2;
          to.index.push(q - 2, q - 1, q + 1, q - 2, q + 1, q);
        }
      }
    }
  }

  // ---------------------------------------------------------------- models
  function models(define, { THREE, spot }) {
    // Origin on the water line, facing +z.
    define('giantDuck', t => {
      const blob = (r, x, y, z, sx, sy, sz, rx = 0, rz = 0) => t.add(new THREE.SphereGeometry(r, 40, 28), spot(x, y, z, rx, 0, rz).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)));
      t.paint(0xf2c014, 0, .85);
      blob(1.25, 0, .42, 0, 1, .80, 1.22);
      blob(.95, 0, .82, .52, .98, .92, .88);
      blob(.62, 0, .98, -1.22, .80, .62, 1.10, .75);
      blob(.80, 0, 2.02, .62, 1, .96, 1.02);
      for (const s of [-1, 1]) blob(.78, s * 1.08, .62, -.18, .30, .62, 1.10, .16, s * -.12);
      t.paint(0xe8641a, 0, .75);
      blob(.36, 0, 1.92, 1.42, 1.25, .30, 1.15, -.10);
      blob(.33, 0, 1.80, 1.36, 1.10, .24, 1.0, .12);
      for (const s of [-1, 1]) {
        t.paint(0xf4f2ea, 0, .9).ball(.150, spot(s * .36, 2.24, 1.23), 20, 14);
        t.paint(0x0b0d0e, 0, 1).ball(.105, spot(s * .385, 2.25, 1.305), 18, 12);
      }
      t.solid(0, 0, 1.05, 1.35, -1, 2.7, .30);
    });
  }

  window.PoolHalls = {
    KINDS: new Set(KINDS), WELL, RING, SUN, nearby, slots, lay, illuminate, stair, gap, ringFloor, sway,
    settings, set, spiralMesh, bendMesh, panes, beams, models, pick
  };
})();
