// Waterpark halls of the Poolrooms: wave pool, lazy river, splash ground, spa and slide tower.
// Each kind lays out its cells in the same grid as every other hall. Whatever moves here
// follows from the clock alone, so a hall can be dropped and built again at any moment.
(function () {
  'use strict';

  const CELL = 1.2, N = 16, SPAN = CELL * N, WATER = -0.15, MID = 8.5 * CELL;
  const KINDS = ['wave', 'river', 'splash', 'spa', 'flumes'];
  const TAU = Math.PI * 2;
  const mod = (a, b) => ((a % b) + b) % b;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (x, a, b) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

  // ---------------------------------------------------------------- layout
  // Wave pool, measured in metres from the wall behind the beach.
  const BEACH = { from: 4 * CELL, to: 12 * CELL, low: -1.7 };
  const SWELL = { high: .82, k: TAU / 6.4, turn: 2.35, cycle: 72 };
  const BUCKET = { cycle: 24, tips: 17, pours: 17.35, ends: 19.1, lands: .72 };
  const RIVER = { line: 5.5 * CELL, bend: 2, speed: .62 };
  const TUB = [[1.55, -.45], [1.08, -.9]], EDDY = [[2.8, -.45], [2.15, -1]];
  const DOWN = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  // Cell (across, down) seen from the side a hall faces; and how far down a point lies.
  const cellOf = (side, a, d) => side === 0 ? a * N + d : side === 1 ? d * N + a : side === 2 ? a * N + N - d : (N - d) * N + a;
  function downAt(p, x, z) {
    const u = x - p.x0, v = z - p.z0;
    return p.side === 0 ? u : p.side === 1 ? v : SPAN + CELL - (p.side === 2 ? u : v);
  }
  function rectOf(side, a0, d0, a1, d1) {
    // Bounds in cells, the far ones exclusive.
    if (side === 0) return [d0, a0, d1, a1];
    if (side === 1) return [a0, d0, a1, d1];
    return side === 2 ? [N + 1 - d1, a0, N + 1 - d0, a1] : [a0, N + 1 - d1, a1, N + 1 - d0];
  }

  function lay(p, hash) {
    const { cx, cz, kind, x0, z0 } = p, side = p.side = Math.floor(hash(cx, cz, 40) * 4);
    const set = (a0, d0, a1, d1, level) => {
      for (let d = d0; d < d1; d++) for (let a = a0; a < a1; a++) p.floor[cellOf(side, a, d)] = level;
    };
    p.clock = hash(cx, cz, 41) * 72;
    p.wet = [];
    if (kind === 'wave') {
      p.sloped = new Uint8Array(N * N);
      for (let d = 4; d < 14; d++) for (let a = 3; a < 14; a++) {
        const c = cellOf(side, a, d);
        p.sloped[c] = 1;
        p.floor[c] = beach((d + .5) * CELL);
      }
      // A broad ledge along both sides, and the housing of the wave machine at the deep end.
      set(2, 5, 3, 14, .6);
      set(14, 5, 15, 14, .6);
      set(2, 14, 15, 15, 1.2);
    } else if (kind === 'river') {
      for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
        const ring = Math.min(i, j, N - i, N - j);
        if (ring === 2 || ring === 3) p.floor[j * N + i] = -.65;
      }
      p.way = hash(cx, cz, 42) < .5 ? 1 : -1;
      p.island = hash(cx, cz, 43) < .6 ? 'tub' : 'deck';
      if (p.island === 'tub') p.rounds.push(basin(p, 8, 8, 1, TUB, 'tub'));
    } else if (kind === 'splash') {
      set(4, 4, 13, 13, -.3);
    } else if (kind === 'spa') {
      p.way = hash(cx, cz, 42) < .5 ? 1 : -1;
      p.rounds.push(basin(p, 8, 8, 2, EDDY, 'eddy'));
      for (const j of [3, 13]) for (const i of [3, 13]) p.rounds.push(basin(p, i, j, 1, TUB, 'tub'));
    } else {
      set(1, 9, N, 13, -1.6);
      set(1, 13, N, 14, -.9);
      set(1, 14, N, 15, -.45);
    }
  }
  const roofOf = kind => kind === 'spa' || kind === 'river' ? 4.8 : 7.2;
  const beach = far => BEACH.low * clamp((far - BEACH.from) / (BEACH.to - BEACH.from), 0, 1);

  // A round pool centred on a cell and reaching so many cells to every side.
  function basin(p, i, j, reach, rings, use) {
    return { x: p.x0 + (i + .5) * CELL, z: p.z0 + (j + .5) * CELL, i, j, reach, half: (reach + .5) * CELL, rings, use };
  }

  // ---------------------------------------------------------------- moving water
  // How hard the wave machine works, 0 to 1. A horn sounds at the start of each cycle.
  function power(p, time) {
    const t = mod(time + p.clock, SWELL.cycle);
    return .10 + .90 * ease(t, 3, 12) * (1 - ease(t, 50, 60));
  }
  const gainAt = far => ease(far, -.2, 4.2) * (1 - .30 * ease(far, 4, 9));
  const crest = (far, time) => Math.pow(.5 + .5 * Math.cos(SWELL.k * far + SWELL.turn * time), 1.7) - .37;

  // Height of the surface above the still water line.
  function surface(p, x, z, time) {
    if (p.kind === 'wave') {
      const far = downAt(p, x, z) - BEACH.from;
      return power(p, time) * SWELL.high * gainAt(far) * crest(far, time);
    }
    if (p.kind === 'spa') {
      const eddy = p.rounds[0], r = Math.hypot(x - eddy.x, z - eddy.z);
      if (r < 2.8) return dip(r);
    }
    return 0;
  }
  const dip = r => -.24 * Math.exp(-r * r / .42);

  // Which way the water carries things, in metres per second.
  const still = [0, 0];
  function current(p, x, z, time) {
    if (p.kind === 'river') {
      const u = x - p.x0 - MID, v = z - p.z0 - MID, b = RIVER.line - RIVER.bend;
      const qu = Math.abs(u) - b, qv = Math.abs(v) - b;
      if (Math.max(qu, qv) < RIVER.bend - CELL) return still;
      let nu = 0, nv = 0, off;
      if (qu > 0 && qv > 0) {
        const l = Math.hypot(qu, qv);
        nu = qu / l * Math.sign(u); nv = qv / l * Math.sign(v); off = l - RIVER.bend;
      } else if (qu > qv) { nu = Math.sign(u); off = qu - RIVER.bend; } else { nv = Math.sign(v); off = qv - RIVER.bend; }
      const fast = RIVER.speed * p.way, back = -off * .30;
      return [-nv * fast + nu * back, nu * fast + nv * back];
    }
    if (p.kind === 'spa') {
      const eddy = p.rounds[0], u = x - eddy.x, v = z - eddy.z, r = Math.hypot(u, v) || .01;
      if (r > 2.8) return still;
      const fast = p.way * 1.05 * ease(r, 0, .9), inward = -.10 * ease(r, .3, 1);
      return [-v / r * fast + u / r * inward, u / r * fast + v / r * inward];
    }
    if (p.kind === 'wave') {
      const far = downAt(p, x, z) - BEACH.from, push = -1.5 * power(p, time) * gainAt(far) * crest(far, time);
      return [DOWN[p.side][0] * push, DOWN[p.side][1] * push];
    }
    return still;
  }

  // For the water mesh: current (x, z), churning, foam.
  function motion(p, x, z) {
    const [u, v] = p.kind === 'wave' ? still : current(p, x, z, 0);
    let boil = 0, foam = 0;
    for (const spot of p.wet) {
      const r = spot.ring ? Math.abs(Math.hypot(x - spot.x, z - spot.z) - spot.ring) : spot.line
        ? Math.hypot(Math.max(0, Math.abs((x - spot.x) * spot.line[0] + (z - spot.z) * spot.line[1]) - 1.1), (x - spot.x) * spot.line[1] - (z - spot.z) * spot.line[0])
        : Math.hypot(x - spot.x, z - spot.z);
      const k = 1 - ease(r, spot.r * .4, spot.r);
      boil = Math.max(boil, k * spot.boil);
      foam = Math.max(foam, k * spot.foam);
    }
    for (const { x: a, z: b, use } of p.rounds) {
      const r = Math.hypot(x - a, z - b);
      if (use === 'tub' && r < 1.6) { boil = 1 - .55 * ease(r, .9, 1.5); foam = .75 * (1 - .6 * ease(r, .5, 1.4)); }
      if (use === 'eddy' && r < 2.9) { boil = .5 * (1 - ease(r, .2, .9)); foam = .62 + .30 * (1 - ease(r, .1, .8)) - .25 * ease(r, 2.2, 2.8); }
    }
    return [u, v, boil, foam];
  }

  // Seconds into the bucket's round, and how far it has tipped.
  const bucketTime = (p, time) => mod(time + p.clock, BUCKET.cycle);
  function tilt(t) {
    if (t < BUCKET.tips) return .10 * ease(t, 6, BUCKET.tips) + .012 * Math.sin(t * 2.1);
    if (t < BUCKET.ends) return .10 + 1.95 * ease(t, BUCKET.tips, BUCKET.tips + .75);
    const back = t - BUCKET.ends;
    return 2.05 * Math.exp(-back * 2.6) * Math.cos(back * 4.4);
  }

  // How wet it gets at a spot, 0 to 1: under a falling sheet, or below the bucket.
  function drench(p, x, z, time) {
    let wet = 0;
    for (const spot of p.wet) {
      if (spot.pour) {
        const t = bucketTime(p, time) - BUCKET.pours - BUCKET.lands + .3;
        if (t > 0 && t < 1.9) wet = Math.max(wet, 1 - ease(Math.hypot(x - spot.x, z - spot.z), .5, 1.5));
      } else if (spot.ring) wet = Math.max(wet, 1 - ease(Math.abs(Math.hypot(x - spot.x, z - spot.z) - spot.ring), .10, .30));
      else if (spot.line) {
        const along = Math.abs((x - spot.x) * spot.line[0] + (z - spot.z) * spot.line[1]), out = Math.abs((x - spot.x) * spot.line[1] - (z - spot.z) * spot.line[0]);
        if (along < 1.25) wet = Math.max(wet, 1 - ease(out, .10, .32));
      }
    }
    return wet;
  }

  // Loudness of moving water at a spot, 0 to 1.
  function roar(p, x, z, time) {
    let level = 0;
    const from = (a, b, loud, reach) => { level += loud / (1 + (Math.hypot(x - a, z - b) / reach) ** 2); };
    for (const spot of p.wet) from(spot.x, spot.z, spot.loud, 2.2);
    for (const spot of p.rounds) from(spot.x, spot.z, .22, 1.6);
    if (p.kind === 'wave') from(p.x0 + MID, p.z0 + MID, .15 + .65 * power(p, time) * (.75 + .25 * Math.sin(time * SWELL.turn)), 7);
    if (p.kind === 'river') from(p.x0 + MID, p.z0 + MID, .12, 9);
    return level;
  }

  // ---------------------------------------------------------------- furniture
  function furnish(p, tools) {
    const { add, stand, along, roll, pick, sump, signs, seating, bench, runs, outward } = tools;
    const { side, x0, z0 } = p, at = (a, d) => {
      const [i, j] = side === 0 ? [d, a] : side === 1 ? [a, d] : side === 2 ? [N + 1 - d, a] : [a, N + 1 - d];
      return [x0 + i * CELL, z0 + j * CELL];
    };
    const facing = [Math.PI / 2, 0, -Math.PI / 2, Math.PI][side];     // away from the wall behind
    const wet = (item, u, v, more) => { const [x, z] = outward(item, u, v); p.wet.push(Object.assign({ x, z, r: 1, boil: 0, foam: 0, loud: .3 }, more)); };
    const sunbed = (spot, turn) => {
      const bed = stand(roll() < .4 ? 'loungerTowel' : 'lounger', spot, turn);
      return bed;
    };

    if (p.kind === 'wave') {
      const pool = rectOf(side, 3, 4, 14, 14), front = (side + 2) & 3;
      for (const a of [5, 8.5, 12]) add('waveGate', along(pool, front, a));
      add('waveSign', [...at(8.5, 14.45), facing + Math.PI], 1.2);
      sump(...sumpAt(side, 8.5, 13));
      // Sunbeds in a row facing the water, a parasol between each pair.
      const beds = pick([[3.4, 5.2, 11.8, 13.6], [3.4, 5.2, 8.5], [8.5, 11.8, 13.6]]);
      for (const a of beds) sunbed([...at(a, 3.05), facing], (roll() - .5) * .1);
      for (const a of beds.includes(5.2) ? [4.3] : [12.7]) stand('parasol', [...at(a, 3.15), facing]);
      stand('lifeguard', [...at(beds.includes(11.8) && beds.includes(3.4) ? 8.5 : beds.includes(11.8) ? 4.3 : 12.7, 3.3), facing]);
      signs(runs, 1, ['rules', 'ringPost', 'clock']);
    } else if (p.kind === 'river') {
      // The channel runs around the hall; sheets of water fall across it at one or two places.
      const spots = [0, 1, 2, 3].map(k => [roll(), k]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]).slice(0, roll() < .5 ? 1 : 2);
      for (const k of spots) {
        const x = x0 + MID + (k === 0 ? -1 : k === 2 ? 1 : 0) * RIVER.line, z = z0 + MID + (k === 1 ? -1 : k === 3 ? 1 : 0) * RIVER.line;
        const item = add('waterfall', [x, z, k & 1 ? Math.PI / 2 : 0]);
        wet(item, 0, 0, { line: [item.cos, -item.sin], r: .95, boil: 1, foam: .95, loud: .75 });
      }
      const drain = pick([[3, 3], [14, 3], [3, 14], [14, 14]]);
      sump(...drain);
      add('riverSign', [x0 + MID, z0 + (p.way > 0 ? 4.6 : 12.4) * CELL, p.way > 0 ? Math.PI : 0]);
      const isle = [4, 4, 13, 13];
      if (p.island === 'tub') {
        sump(8.5, 8.5);
        add('tubRail', [x0 + MID, z0 + MID + 1.55, Math.PI]);
        const s = Math.floor(roll() * 4);
        sunbed(along(isle, s, 6, 1.35), 0);
        sunbed(along(isle, s, 11, 1.35), 0);
        stand('parasol', along(isle, (s + 2) & 3, 5.6, .9));
      } else {
        const s = Math.floor(roll() * 4);
        for (const t of [6.6, 8.5, 10.4]) sunbed(along(isle, s, t, 1.35), (roll() - .5) * .1);
        for (const t of [7.55, 9.45]) stand('parasol', along(isle, s, t, 1.3));
        bench(along(isle, (s + 2) & 3, 8.5, .6));
      }
    } else if (p.kind === 'splash') {
      const level = -.3, tower = add('bucketTower', [x0 + MID, z0 + MID, facing + Math.PI], level);
      add('bucket', [x0 + MID, z0 + MID, tower.yaw], level + 3.05).loose = true;
      wet(tower, 0, 1.15, { r: 1.7, boil: .35, foam: .25, loud: .25, pour: true });
      const places = [at(6, 6), at(11, 6), at(6, 11), at(11, 11)].map(place => [roll(), place]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]);
      const toys = [['mushroom'], ['jets'], ['hoops']].map(toy => [roll(), toy[0]]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]).slice(0, 2 + Math.floor(roll() * 1.6));
      toys.forEach((name, k) => {
        const [x, z] = places[k], item = add(name, [x, z, facing + (name === 'hoops' && roll() < .5 ? Math.PI / 2 : 0)], level);
        if (name === 'mushroom') wet(item, 0, 0, { ring: 1.32, r: .55, boil: .9, foam: .85, loud: .6 });
        if (name === 'jets') wet(item, 0, 0, { r: .8, boil: .8, foam: .7, loud: .35 });
        if (name === 'hoops') wet(item, 0, 0, { r: 1.5, boil: .45, foam: .30, loud: .35 });
      });
      signs(runs, 2, ['noRunning', 'rules', 'noDiving', 'ringPost']);
      seating(runs, 1);
    } else if (p.kind === 'spa') {
      sump(8.5, 8.5);
      p.rounds.slice(1).forEach((tub, k) => {
        if (roll() < .5) sump((tub.x - x0) / CELL, (tub.z - z0) / CELL);
        const inner = k < 2 ? 1 : -1;
        add('tubRail', [tub.x, tub.z + inner * 1.55, inner > 0 ? Math.PI : 0]);
      });
      add('spaSign', [x0 + MID, z0 + (roll() < .5 ? 5.2 : 11.8) * CELL, roll() * .3 - .15]);
      bench([x0 + 4 * CELL, z0 + MID, Math.PI / 2]);
      bench([x0 + 13 * CELL, z0 + MID, -Math.PI / 2]);
      signs(runs, 1, ['clock', 'hooks', 'rules']);
    } else {
      const pool = rectOf(side, 1, 9, N, 15), swap = roll() < .5;
      const racer = add('racer', along(pool, side, swap ? 11.8 : 5.2)), spiral = add('spiral', along(pool, side, swap ? 5 : 11.8));
      wet(racer, 0, 1.9, { r: 1.6, boil: .5, foam: .35, loud: .3 });
      wet(spiral, 0, 1.9, { r: 1, boil: .6, foam: .45, loud: .25 });
      sump(...sumpAt(side, 8.5, 11));
      stand('ladderDeep', along(pool, side, 8.5));
      signs(runs, 1, ['rules', 'ringPost']);
    }
  }
  // Grid coordinates of a point (across, down).
  const sumpAt = (side, a, d) => side === 0 ? [d, a] : side === 1 ? [a, d] : side === 2 ? [N + 1 - d, a] : [a, N + 1 - d];

  // What floats in a waterpark hall.
  function floats(kind, roll) {
    const rings = ['ring', 'ringBlue', 'donut'], other = ['lilo', 'duck', 'flamingo', 'beachBall'];
    const some = (list, count) => Array.from({ length: count }, () => list[Math.floor(roll() * list.length)]);
    if (kind === 'river') return some(rings, 4).concat(some(other, 1));
    if (kind === 'wave') return some(rings, 1).concat(some(other, 2));
    if (kind === 'spa') return some(['duck', 'ring'], 1);
    return kind === 'splash' && roll() < .6 ? ['beachBall'] : [];
  }

  // ---------------------------------------------------------------- shaders
  const NOISE = [
    'float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }',
    'float grain(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(hash21(i), hash21(i + vec2(1., 0.)), f.x), mix(hash21(i + vec2(0., 1.)), hash21(i + vec2(1., 1.)), f.x), f.y);',
    '}',
    'float ridge(vec2 p) { return 1. - abs(2. * grain(p) - 1.); }'
  ].join('\n');
  const num = x => { const s = String(+x.toFixed(4)); return s.includes('.') ? s : s + '.'; };

  function create(THREE, shared, { WAVES, PANELS }) {
    const fogged = more => Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), more, shared);

    // Water with currents, swell, bubbles and foam.
    const makeWater = () => new THREE.ShaderMaterial({
      uniforms: fogged({ swell: { value: new THREE.Vector4() }, reachDown: { value: new THREE.Vector2() }, eddy: { value: new THREE.Vector3() } }),
      fog: true, transparent: true, depthWrite: false,
      vertexShader: [
        'attribute vec2 bake;', 'attribute vec4 motion;', 'attribute float bed;',
        'uniform vec4 swell;',                       // direction (x, z), offset, power
        'uniform vec3 eddy;', 'uniform float time;',
        'varying vec2 vBake;', 'varying vec3 vPool;', 'varying vec4 vMotion;', 'varying vec3 vSwell;',
        '#include <fog_pars_vertex>',
        'void main() {',
        '  vBake = bake; vMotion = motion;',
        '  vPool = (modelMatrix * vec4(position, 1.)).xyz;',
        '  vec2 tip = vec2(0.); float wash = 0.;',
        '  if (swell.w > 0.) {',
        '    float far = dot(vPool.xz, swell.xy) - swell.z, a = ' + num(SWELL.k) + ' * far + ' + num(SWELL.turn) + ' * time, c = .5 + .5 * cos(a);',
        '    float gain = smoothstep(-.2, 4.2, far) * (1. - .30 * smoothstep(4., 9., far)) * swell.w * ' + num(SWELL.high) + ';',
        '    vPool.y += gain * (pow(c, 1.7) - .37);',
        '    tip = swell.xy * gain * 1.7 * pow(max(c, .0001), .7) * -.5 * sin(a) * ' + num(SWELL.k) + ';',
        '    wash = smoothstep(.60, .97, c) * (1. - .75 * smoothstep(2.5, 8., far)) * swell.w;',
        '    wash = max(wash, (1. - smoothstep(.015, .11, vPool.y - bed)) * (.35 + .65 * swell.w));',
        '  }',
        '  if (eddy.z > 0.) {',
        '    vec2 d = vPool.xz - eddy.xy; float r2 = dot(d, d);',
        '    if (r2 < eddy.z * eddy.z) { float low = -.24 * exp(-r2 / .42); vPool.y += low; tip += d * low * -2. / .42; }',
        '  }',
        '  vSwell = vec3(tip, wash);',
        '  vec4 mvPosition = viewMatrix * vec4(vPool, 1.);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '  #include <fog_vertex>',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec2 vBake;', 'varying vec3 vPool;', 'varying vec4 vMotion;', 'varying vec3 vSwell;',
        '#include <common>', '#include <fog_pars_fragment>', WAVES, PANELS, NOISE,
        // Two copies of a pattern carried along by the current, faded into one another.
        'float carried(vec2 p, vec2 flow, float size) {',
        '  float a = fract(time * .45), b = fract(a + .5);',
        '  return mix(grain((p - flow * (a - .5) * 2.2) * size), grain((p - flow * (b - .5) * 2.2) * size + 7.3), abs(a * 2. - 1.));',
        '}',
        'void main() {',
        '  vec3 eye = cameraPosition - vPool; float reach = length(eye); eye /= reach;',
        '  float fast = length(vMotion.xy), boil = vMotion.z; vec2 way = vMotion.xy;',
        '  vec2 slope = poolSlope(vPool.xz) * 1.35;',
        '  float e = .07, soft = 1. / (1. + reach * .12);',
        '  if (fast > .05) {',
        '    float h = carried(vPool.xz, way, 5.), hx = carried(vPool.xz + vec2(e, 0.), way, 5.), hz = carried(vPool.xz + vec2(0., e), way, 5.);',
        '    slope += vec2(hx - h, hz - h) / e * .035 * min(1.5, fast * 1.6) * soft;',
        '  }',
        '  if (boil > .01) {',
        '    vec2 q = vPool.xz * 6. + vec2(time * .7, -time * .9);',
        '    float h = grain(q) + grain(q * 2.1 - time * 2.3) * .5;',
        '    slope += (vec2(grain(q + vec2(.4, 0.)) + grain((q + vec2(.4, 0.)) * 2.1 - time * 2.3) * .5, grain(q + vec2(0., .4)) + grain((q + vec2(0., .4)) * 2.1 - time * 2.3) * .5) - h) * .85 * boil * soft;',
        '  }',
        '  slope = slope / (1. + reach * .05) + vSwell.xy;',
        '  vec3 n = normalize(vec3(-slope.x, 1., -slope.y));',
        '  float facing = max(0., dot(n, eye));',
        '  float fresnel = .022 + .70 * pow(1. - facing, 4.6);',
        '  vec3 r = reflect(-eye, n); r.y = abs(r.y);',
        '  vec3 room = mix(vec3(.20, .30, .30), vec3(.40, .48, .465), smoothstep(0., .7, r.y)) * (.35 + vBake.x);',
        '  float glow = panelGlow(vPool, r, vBake.y, .05);',
        '  vec3 col = room + vec3(2.5, 2.46, 2.35) * glow;',
        '  float alpha = clamp(fresnel + .02 + glow * .05, 0., .78);',
        // The thick of a wave carries the colour of the water.
        '  float high = vPool.y - ' + num(WATER) + ', lift = swellOn * clamp(.22 + high * 1.5 + length(vSwell.xy) * 1.3, 0., 1.);',
        '  vec3 thick = mix(vec3(.01, .15, .20), vec3(.14, .62, .60), clamp(.42 + high * 1.1 + dot(n.xz, eye.xz) * .9, 0., 1.)) * (.45 + vBake.x);',
        '  col = mix(col, thick + col * fresnel, lift * .85 * (1. - fresnel)); alpha = max(alpha, lift * .82);',
        // Foam: a net of bubbles that thins out into threads. In the whirlpool it winds inward.
        '  vec2 q = vPool.xz; float amount = clamp(max(vMotion.w, vSwell.z), 0., 1.), lace;',
        '  if (eddy.z > 0. && distance(q, eddy.xy) < eddy.z) {',
        '    vec2 d = q - eddy.xy; float r = length(d), a = atan(d.y, d.x) * sign(dot(way, vec2(-d.y, d.x))), turn = a - time * .85 + log(r + .12) * 2.6;',
        '    float arm = .5 + .5 * cos(turn * 3.);',
        '    lace = arm * .55 + .45 * ridge(vec2(cos(turn), sin(turn)) * (1.5 + r * 2.) + r * 3.) * (.7 + .3 * grain(q * 19.));',
        '    amount *= .55 + .45 * arm;',
        '  } else if (fast > .05) {',
        '    lace = ridge(vec2(carried(q, way, 2.6), carried(q + 3.1, way, 2.6)) * 3.6 + q * .6) * .55 + carried(q, way, 13.) * .45;',
        '  } else {',
        '    vec2 bend = vec2(grain(q * 1.7 + time * .21), grain(q * 1.7 + 9. - time * .17)) * 1.1;',
        '    lace = ridge(q * 2.6 + bend) * .42 + ridge(q * 6.3 - bend * 1.4 + time * .13) * .33 + grain(q * 21. + time * .6) * .25;',
        '  }',
        '  if (boil > .3) lace = mix(lace, ridge(q * 7. + vec2(time * .9, -time * .7)) * .55 + grain(q * 24. + vec2(-time * 2.6, time * 2.1)) * .45, .6);',
        '  float edge = mix(.96, .16, amount), foam = smoothstep(edge, edge + .34, lace) * step(.02, amount);',
        '  col = mix(col, vec3(.88, .97, .95) * (.30 + .72 * vBake.x), foam); alpha = mix(alpha, .86, foam);',
        '  gl_FragColor = vec4(col, alpha);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  #include <fog_fragment>',
        '}'
      ].join('\n').replace('#include <common>', '#include <common>\nuniform vec4 swell;\nuniform vec3 eddy;\n#define swellOn swell.w')
    });

    // Falling water. Every vertex knows how many seconds its water has been in the air.
    const makeSpray = () => new THREE.ShaderMaterial({
      uniforms: fogged({ gates: { value: [0, 1, 2, 3].map(() => new THREE.Vector2(99, -1)) } }),
      fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: [
        'attribute vec4 fall;',                      // seconds in the air, metres across, gate, density
        'attribute float bright;',
        'uniform vec2 gates[4];', 'uniform float time;',
        'varying vec3 vFall;', 'varying vec2 vGate;', 'varying float vBright;',
        '#include <fog_pars_vertex>',
        'void main() {',
        '  vFall = fall.xyw; vGate = gates[int(fall.z + .5)]; vBright = bright;',
        '  vec3 at = position; at.xz += vec2(sin(time * 9. + fall.y * 11. - fall.x * 8.), cos(time * 8. + fall.y * 9. - fall.x * 7.)) * .014 * fall.x;',
        '  vec4 mvPosition = modelViewMatrix * vec4(at, 1.);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '  #include <fog_vertex>',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float time;', 'varying vec3 vFall;', 'varying vec2 vGate;', 'varying float vBright;',
        '#include <common>', '#include <fog_pars_fragment>', NOISE,
        'void main() {',
        '  float age = vFall.x, run = age - time;',
        '  if (age > vGate.x || age < vGate.y) discard;',
        '  float n = grain(vec2(vFall.y * 8., run * 5.)) * .6 + grain(vec2(vFall.y * 23., run * 9.)) * .4;',
        // A smooth sheet at the lip, threads and drops further down.
        '  float torn = smoothstep(.05, .75, age);',
        '  float thread = smoothstep(.22 + .24 * torn, .78, n);',
        '  float sheen = pow(grain(vec2(vFall.y * 14. + 3., run * 3.)), 3.);',
        '  float alpha = vFall.z * mix(.30 + .35 * thread, .10 + .85 * thread, torn);',
        '  alpha *= smoothstep(0., .10, vGate.x - age) * smoothstep(0., .10, age - vGate.y);',
        '  vec3 col = mix(vec3(.30, .55, .56), vec3(.93, 1., .99), clamp(thread * .8 + sheen * .7, 0., 1.)) * (.28 + .80 * vBright);',
        '  gl_FragColor = vec4(col, clamp(alpha, 0., .92));',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  #include <fog_fragment>',
        '}'
      ].join('\n')
    });

    // Warm air over the hot tubs.
    const makeSteam = () => new THREE.ShaderMaterial({
      uniforms: fogged({}), fog: true, transparent: true, depthWrite: false,
      vertexShader: [
        'attribute vec3 puff;', 'uniform float time;', 'varying vec2 vAt;', 'varying float vLife;', 'varying float vSeed;',
        '#include <fog_pars_vertex>',
        'void main() {',
        '  float life = fract(time * .085 + puff.z); vAt = puff.xy; vLife = life; vSeed = puff.z;',
        '  vec3 at = position + vec3(sin(puff.z * 40. + life * 3.) * .35 * life, .10 + life * 1.55, cos(puff.z * 31. + life * 2.6) * .35 * life);',
        '  vec4 mvPosition = modelViewMatrix * vec4(at, 1.);',
        '  mvPosition.xy += puff.xy * (.34 + .55 * life);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '  #include <fog_vertex>',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float time;', 'varying vec2 vAt;', 'varying float vLife;', 'varying float vSeed;',
        '#include <common>', '#include <fog_pars_fragment>', NOISE,
        'void main() {',
        '  float r = length(vAt), wisp = grain(vAt * 1.9 + vSeed * 50. + vec2(0., -time * .25)) * .65 + grain(vAt * 4.3 + vSeed * 20. - time * .2) * .35;',
        '  float a = (1. - smoothstep(.1, 1., r)) * smoothstep(.25, .85, wisp) * sin(3.1416 * vLife) * .55;',
        '  gl_FragColor = vec4(vec3(.90, .97, .95), a);',
        '  #include <encodings_fragment>',
        '  #include <fog_fragment>',
        '}'
      ].join('\n')
    });

    // Materials carry the state of one hall and are handed on when it is dropped: a disposed
    // material would take its compiled program with it.
    const makers = { water: makeWater, spray: makeSpray, steam: makeSteam }, spare = { water: [], spray: [], steam: [] };
    const take = kind => Object.assign(spare[kind].pop() || makers[kind](), { userData: { kind } });
    const give = material => spare[material.userData.kind].push(material);

    // Something of each kind to draw once, before any of them is needed.
    function warm() {
      const group = new THREE.Group(), geometry = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['bake', 2], ['motion', 4], ['bed', 1], ['fall', 4], ['bright', 1], ['puff', 3]]) {
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(new Array(size * 3).fill(0), size));
      }
      for (const kind of Object.keys(makers)) {
        const mesh = new THREE.Mesh(geometry, take(kind));
        mesh.frustumCulled = false;
        group.add(mesh);
      }
      return group;
    }

    // Brings one built hall up to the given moment.
    function animate(p, part, time) {
      const { materials, movers } = part.userData;
      for (const material of materials) {
        if (material.userData.kind === 'water') {
          const { swell, eddy } = material.uniforms;
          if (p.kind === 'wave') {
            const [dx, dz] = DOWN[p.side], origin = p.side === 0 ? p.x0 : p.side === 1 ? p.z0 : p.side === 2 ? -(p.x0 + SPAN + CELL) : -(p.z0 + SPAN + CELL);
            swell.value.set(dx, dz, origin + BEACH.from, power(p, time));
          } else swell.value.set(0, 0, 0, 0);
          if (p.kind === 'spa') eddy.value.set(p.rounds[0].x, p.rounds[0].z, 2.8); else eddy.value.set(0, 0, 0);
        } else if (material.userData.kind === 'spray') {
          const gates = material.uniforms.gates.value, t = bucketTime(p, time), beat = mod(time + p.clock, 6.4);
          gates[1].set(t - BUCKET.pours, t - BUCKET.ends);
          // Two sets of jets take turns.
          gates[2].set(beat, beat - 3.4);
          gates[3].set(mod(beat - 3.2, 6.4), mod(beat - 3.2, 6.4) - 3.4);
        }
      }
      for (const item of movers) item.lid.rotation.set(tilt(bucketTime(p, time)), item.yaw, 0, 'YXZ');
    }

    // What has happened in a hall since the last frame.
    function events(p, before, now, tell) {
      const passed = (cycle, moment) => mod(before + p.clock - moment, cycle) > mod(now + p.clock - moment, cycle);
      if (p.kind === 'wave' && passed(SWELL.cycle, 0)) tell('horn', p.x0 + MID, p.z0 + MID);
      if (p.kind === 'splash') {
        const spot = p.wet.find(item => item.pour);
        if (spot && passed(BUCKET.cycle, BUCKET.tips)) tell('tip', spot.x, spot.z);
        if (spot && passed(BUCKET.cycle, BUCKET.pours + BUCKET.lands)) tell('dump', spot.x, spot.z);
      }
    }

    return { take, give, warm, animate, events };
  }

  // ---------------------------------------------------------------- models
  // Called by the catalogue of pool equipment, with its modelling tools.
  function models(define, { THREE, V, spot, steel, colors }) {
    const { WHITE, RED, BLUE, YELLOW } = colors, GREEN = 0x3fa66a, ORANGE = 0xf2862a, G = 9.8;

    // A sheet of water leaving a line at the given speed: from(c) gives a point, way(c) its velocity.
    const sheet = (t, gate, dense, seconds, rows, cols, width, from, way) => t.flow(rows, cols, (r, c) => {
      const s = r * seconds, [x, y, z] = from(c), [vx, vy, vz] = way(c);
      return [x + vx * s, y + vy * s - G / 2 * s * s, z + vz * s, s, c * width, gate, dense];
    });
    // A round jet, as two crossed ribbons that widen on the way.
    const jet = (t, gate, seconds, from, velocity, thin = .025, wide = .09, dense = .9) => {
      const flat = Math.hypot(velocity[0], velocity[2]) || 1, sx = -velocity[2] / flat, sz = velocity[0] / flat;
      for (const upright of [0, 1]) t.flow(14, 1, (r, c) => {
        const s = r * seconds, w = (thin + (wide - thin) * r) * (c - .5) * 2;
        return [from[0] + velocity[0] * s + (upright ? 0 : sx * w), from[1] + velocity[1] * s - G / 2 * s * s + (upright ? w : 0), from[2] + velocity[2] * s + (upright ? 0 : sz * w), s, c * .12 + upright, gate, dense];
      });
    };
    const lid = (t, region, w, h, matrix) => t.paint(0xffffff, 0, .45).picture(w, h, region, matrix);

    define('parasol', t => {
      steel(t).cylinder(.022, .022, 2.30, spot(0, 1.17, 0), 12);
      t.paint(0xd6d9d6, 0, .3).cylinder(.24, .27, .07, spot(0, .035, 0), 24).cylinder(.05, .06, .16, spot(0, .14, 0), 14);
      for (let k = 0; k < 8; k++) {
        t.paint(k & 1 ? WHITE : RED, 0, .15);
        for (const [flip, drop] of [[1, 0], [-1, .012]]) {
          const g = new THREE.ConeGeometry(1.22, .42, 3, 1, true, k * Math.PI / 4, Math.PI / 4);
          if (flip < 0) { const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); }
          t.add(g, spot(0, 2.16 - drop, 0));
        }
        const a = k * Math.PI / 4 + Math.PI / 8;
        t.box(.90, .11, .008, spot(Math.sin(a) * 1.127, 1.905, Math.cos(a) * 1.127, 0, a), .003);
      }
      steel(t).ball(.035, spot(0, 2.40, 0), 10, 8);
      t.solid(0, 0, .16, .16, 0, 2.2, .24).shadow(0, 0, .26, .26, .8);
    });

    // Opening of the wave machine, in the wall at the deep end. Origin on the wall, y = 0 at deck level.
    define('waveGate', t => {
      t.paint(0x0b1f22, 0, .15).box(2.5, 1.10, .02, spot(0, -.10, .012), .004);
      t.paint(0x2b6f86, 0, .4);
      for (const y of [-.67, .47]) t.box(2.66, .09, .09, spot(0, y, .045));
      for (const x of [-1.29, 1.29]) t.box(.09, 1.22, .09, spot(x, -.10, .045));
      steel(t);
      for (let k = 0; k < 13; k++) t.cylinder(.016, .016, 1.10, spot(-1.14 + k * .19, -.10, .055), 8);
      t.pipe([[-1.25, .12, .055], [1.25, .12, .055]], .014);
    });
    const board = (region, w, h, post) => t => {
      steel(t);
      for (const x of [-w * .36, w * .36]) t.pipe([[x, 0, -.02], [x, post + h, -.02]], .021).cylinder(.055, .06, .014, spot(x, .007, -.02), 14);
      t.paint(WHITE, 0, .5).box(w + .05, h + .05, .024, spot(0, post + h / 2, .012), .008);
      lid(t, region, w, h, spot(0, post + h / 2, .0255));
      t.paint(WHITE, 0, .5);
      t.solid(0, 0, w / 2, .06, 0, post + h, .25).shadow(0, -.02, w * .4, .05, .5);
    };
    define('waveSign', board('wavePool', 1.65, .60, .34));
    define('riverSign', board('lazyRiver', 1.10, .40, .95));
    define('spaSign', board('hotTub', .92, .34, .95));

    // Water falling across the river from a beam. Origin in mid-channel at deck level.
    define('waterfall', t => {
      for (const x of [-1.34, 1.34]) {
        t.paint(BLUE, 0, .6).cylinder(.075, .075, 2.30, spot(x, 1.15, 0), 18);
        t.paint(YELLOW, 0, .6).cylinder(.10, .10, .12, spot(x, .06, 0), 18).ball(.10, spot(x, 2.56, 0), 16, 10);
        t.solid(x, 0, .08, .08, 0, 2.3, .30);
      }
      t.paint(BLUE, 0, .6).box(2.86, .24, .30, spot(0, 2.38, 0), .06);
      t.paint(YELLOW, 0, .5).box(2.36, .035, .10, spot(0, 2.255, .06), .012);
      t.paint(0x12353c, 0, .3).box(2.28, .012, .035, spot(0, 2.235, .06), .003);
      sheet(t, 0, .95, .69, 16, 12, 2.26, c => [-1.13 + c * 2.26, 2.23, .06], () => [0, -.15, .10]);
      sheet(t, 0, .55, .69, 12, 12, 2.26, c => [-1.13 + c * 2.26, 2.23, .045], c => [.05 * Math.sin(c * 40), -.12, -.05 + .05 * Math.sin(c * 23)]);
    });

    // ---- Splash ground (origin on the floor of the pool, 15 cm under the surface) ----
    define('mushroom', t => {
      t.paint(WHITE, 0, .6).cylinder(.085, .12, 2.30, spot(0, 1.15, 0), 20).cylinder(.20, .24, .08, spot(0, .04, 0), 24);
      const cap = new THREE.SphereGeometry(1.28, 44, 14, 0, TAU, 0, Math.PI / 2), under = new THREE.CircleGeometry(1.26, 44);
      t.paint(RED, 0, .8).add(cap, spot(0, 2.24, 0).multiply(new THREE.Matrix4().makeScale(1, .46, 1)));
      t.paint(0xe9d9c4, 0, .4).add(under, spot(0, 2.24, 0, Math.PI / 2));
      t.paint(WHITE, 0, .7);
      for (let k = 0; k < 13; k++) {
        const a = k * 2.4, polar = .22 + Math.sqrt((k + .5) / 13) * 1.10, r = .10 + .05 * Math.sin(k * 3.1);
        const at = V(Math.sin(polar) * Math.cos(a) * 1.28, Math.cos(polar) * 1.28 * .46, Math.sin(polar) * Math.sin(a) * 1.28);
        const up = V(at.x, at.y / (.46 * .46), at.z).normalize();
        t.add(new THREE.CylinderGeometry(r, r * 1.06, .014, 18), new THREE.Matrix4().compose(at.add(V(0, 2.24, 0)), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), up), V(1, 1, 1)));
      }
      const round = (c, r) => [Math.cos(c * TAU) * r, Math.sin(c * TAU) * r];
      sheet(t, 0, .80, .64, 14, 56, 8, c => { const [x, z] = round(c, 1.285); return [x, 2.235, z]; }, c => { const [x, z] = round(c, .10 + .05 * Math.sin(c * 88)); return [x, 0, z]; });
      t.solid(0, 0, .10, .10, 0, 2.2, .26).shadow(0, 0, .12, .12, .5);
    });
    define('hoops', t => {
      [RED, YELLOW, BLUE].forEach((tone, k) => {
        const z = (k - 1) * 1.05, R = 1.12, path = [[-R, 0, z]];
        for (let i = 0; i <= 18; i++) { const a = Math.PI * (1 - i / 18); path.push([Math.cos(a) * R, 1.15 + Math.sin(a) * R, z]); }
        path.push([R, 0, z]);
        t.paint(tone, 0, .75).pipe(path, .060, .05, 12);
        for (const x of [-R, R]) { t.paint(WHITE, 0, .5).cylinder(.11, .12, .05, spot(x, .025, z), 18); t.solid(x, z, .06, .06, 0, 2, .28); }
        for (let i = 1; i < 8; i++) {
          const a = Math.PI * i / 8, x = Math.cos(a) * (R - .06), y = 1.15 + Math.sin(a) * (R - .06);
          steel(t).ball(.020, spot(x, y, z), 8, 6);
          jet(t, 0, .42 + .20 * Math.sin(a), [x, y, z], [-Math.cos(a) * 1.3, -Math.sin(a) * .8, .05], .010, .055, .75);
        }
      });
    });
    define('jets', t => {
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * TAU, x = Math.cos(a) * 1.55, z = Math.sin(a) * 1.55;
        steel(t).cylinder(.075, .09, .035, spot(x, .018, z), 20);
        t.paint([RED, YELLOW, BLUE, GREEN][k & 3], 0, .6).torus(.10, .022, spot(x, .02, z), 8, 24);
        jet(t, 2 + (k & 1), 1.10, [x, .05, z], [-Math.cos(a) * 1.28, 5.35, -Math.sin(a) * 1.28], .020, .11);
      }
    });
    define('bucketTower', t => {
      const high = 3.05;
      for (const x of [-1, 1]) {
        t.paint(BLUE, 0, .6);
        for (const z of [-1, 1]) {
          t.pipe([[x * 1.02, 0, z * .78], [x * .86, high + .02, z * .10]], .058, .02, 12);
          t.paint(YELLOW, 0, .6).cylinder(.10, .11, .07, spot(x * 1.02, .035, z * .78), 18).paint(BLUE, 0, .6);
          t.solid(x * 1.0, z * .72, .07, .10, 0, 2.0, .28);
        }
        t.pipe([[x * .94, 1.45, -.44], [x * .94, 1.45, .44]], .036);
        t.paint(YELLOW, 0, .6).ball(.105, spot(x * .85, high, 0), 18, 12);
        steel(t).cylinder(.034, .034, .26, spot(x * .73, high, 0, 0, 0, Math.PI / 2), 12);
      }
      // The pipe that keeps filling it.
      t.paint(ORANGE, 0, .7).pipe([[1.02, 0, -.98], [1.02, 4.22, -.98], [0, 4.34, -.98], [0, 4.34, -.12], [0, 4.14, -.12]], .050, .22, 12);
      t.pipe([[1.02, high - .1, -.98], [.86, high - .1, -.10]], .022);
      sheet(t, 0, .9, .42, 8, 10, .45, c => [Math.cos(c * TAU) * .042, 4.15, -.12 + Math.sin(c * TAU) * .042], c => [Math.cos(c * TAU) * .05, -.6, Math.sin(c * TAU) * .05]);
      // The whole load at once.
      for (const [back, dense, fast] of [[0, 1, 1.30], [.16, .95, 1.02], [.30, .85, .74], [.08, .7, 1.55]]) {
        sheet(t, 1, dense, .78, 14, 12, 1.1, c => [(-.5 + c) * .82, high + .02 - back * .7, .50 - back * .4], c => [(c - .5) * (.55 + back), .25, fast + .10 * Math.sin(c * 9)]);
      }
      t.shadow(0, 0, .9, .6, .35);
    });
    // Its origin is the axle.
    define('bucket', t => {
      const wall = (r0, r1, y0, y1, inside) => {
        const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, 36, 1, true);
        if (inside) { const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); }
        t.add(g, spot(0, (y0 + y1) / 2, 0));
      };
      t.paint(RED, 0, .8); wall(.45, .60, -.52, .52, false);
      t.paint(0x8f1f18, 0, .5); wall(.43, .575, -.50, .52, true);
      t.add(new THREE.CircleGeometry(.44, 36), spot(0, -.50, 0, -Math.PI / 2));
      t.paint(RED, 0, .8).add(new THREE.CircleGeometry(.45, 36), spot(0, -.52, 0, Math.PI / 2));
      t.paint(YELLOW, 0, .8).torus(.592, .036, spot(0, .52, 0), 10, 40).torus(.50, .020, spot(0, -.22, 0), 8, 40).torus(.535, .020, spot(0, .06, 0), 8, 40);
      t.paint(WHITE, 0, .7);
      for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; t.ball(.055, spot(Math.sin(a) * .555, .29, Math.cos(a) * .555), 10, 8); }
    });

    // ---- Spa ----
    // Origin on the rim, the water along +z.
    define('tubRail', t => {
      steel(t);
      for (const x of [-.30, .30]) {
        t.pipe([[x, 0, -.38], [x, .86, -.32], [x, .82, .16], [x, .42, .34], [x, -.45, .36]], .021, .16, 10).cylinder(.05, .055, .014, spot(x, .007, -.38), 14);
        t.solid(x, 0, .02, .32, 0, .9, .16);
      }
      t.shadow(0, -.36, .32, .04, .4);
    });

    // ---- Slide tower (origin on the pool edge, riding out along +z) ----
    // Cross-section of an open flume, as in the small slide but wider.
    const trough = (half, deep, rim) => {
      const outer = [], count = 12;
      for (let k = 0; k <= count; k++) { const a = Math.PI * (1 + k / count); outer.push([Math.cos(a) * half, Math.sin(a) * deep]); }
      const inner = outer.map(([u, v]) => [u * .93, v * .90]).reverse();
      return [[-half - rim, 0], ...outer, [half + rim, 0], [half + rim, .035], [half * .93 + .012, .035], ...inner, [-half * .93 - .012, .035], [-half - rim, .035]];
    };
    const smooth = (points, count) => new THREE.CatmullRomCurve3(points.map(p => V(...p)), false, 'centripetal').getSpacedPoints(count).map(p => [p.x, p.y, p.z]);
    // A film of water running down the bed.
    const film = (t, path, half, level) => {
      t.flow(path.length - 1, 6, (r, c) => {
        const i = Math.round(r * (path.length - 1)), [x, y, z] = path[i], a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
        const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, w = (c - .5) * 2 * half;
        return [x + (b[2] - a[2]) / l * w, y + level + .05 * (w / half) ** 2, z - (b[0] - a[0]) / l * w, r * path.length * .03, w + half, 0, .42];
      });
    };
    const stairs = (t, x, wide, back, front, top) => {
      const count = Math.round(top / .235);
      t.paint(WHITE, 0, .4);
      for (let k = 1; k <= count; k++) t.box(wide, .032, .22, spot(x, k * top / (count + 1), back + (front - back) * k / (count + 1)));
      steel(t);
      for (const s of [-1, 1]) {
        const u = x + s * (wide / 2 + .02);
        t.pipe([[u, 0, back - .06], [u, top, front]], .030);
        t.pipe([[u, 0, back - .14], [u, .95, back - .06], [u, top + .95, front], [u, top + .95, front + .95]], .020, .10);
        t.pipe([[u, .50, back - .08], [u, top + .50, front], [u, top + .50, front + .95]], .014, .08);
      }
    };

    define('racer', t => {
      const top = 3.40, lanes = [-.80, 0, .80];
      const profile = [[-6.10, 3.62], [-5.55, 3.58], [-4.45, 2.62], [-3.45, 2.36], [-2.15, 1.38], [-1.20, 1.16], [.15, .44], [1.0, .27], [1.65, .25]];
      const line = smooth(profile.map(([z, y]) => [0, y, z]), 46);
      lanes.forEach((x, k) => {
        const path = line.map(([, y, z]) => [x, y, z]);
        t.paint([RED, YELLOW, BLUE][k], 0, .85).extrude(path, trough(.345, .20, .055), 0);
        film(t, path, .26, -.165);
      });
      t.paint(WHITE, 0, .5).box(2.62, .06, .98, spot(0, top, -6.58), .015);
      stairs(t, 0, 1.10, -8.22, -7.05, top);
      steel(t);
      for (const x of [-1.27, 1.27]) {
        for (const z of [-7.02, -6.14]) t.pipe([[x, 0, z], [x, top + .95, z]], .034, .02, 10).cylinder(.075, .08, .016, spot(x, .008, z), 16);
        for (const h of [.50, .95]) t.pipe([[x, top + h, -7.02], [x, top + h, -6.14]], .018);
        t.pipe([[x, .2, -7.02], [x, top - .2, -6.14]], .015);
        for (const h of [.50, .95]) t.pipe([[x, top + h, -7.02], [Math.sign(x) * .57, top + h, -7.02]], .018);
      }
      // Frames under the lanes.
      for (const [z, y] of [[-4.45, 2.62], [-2.55, 1.66], [-.55, .84]]) {
        t.pipe([[-1.10, y - .24, z], [1.10, y - .24, z]], .034, 0, 10);
        for (const x of [-.95, .95]) t.pipe([[x, 0, z], [x, y - .24, z]], .034, 0, 10).cylinder(.075, .08, .016, spot(x, .008, z), 16);
      }
      t.solid(0, -7.22, 1.30, 1.10, 0, 4.4).solid(0, -3.0, 1.22, 3.12, 0, 3.4).solid(0, .8, 1.22, .90, -.4, 1.2);
      t.shadow(0, -7.30, .60, .95, .5).shadow(0, -3.1, 1.15, 3.05, .7);
      t.track({
        from: { u: 0, hu: 1.0, v0: -9.4, v1: -8.1 }, lanes,
        climb: [[0, 1.66, -8.45], [0, top + 1.55, -7.05], [0, top + 1.45, -6.6]], run: line.map(([, y, z]) => [0, y + .58, z])
      });
    });

    define('spiral', t => {
      // One and a quarter turns around a mast, then straight out over the water.
      const R = 1.30, cx = R, cz = -2.55, start = 3.5 * Math.PI, end = Math.PI, raw = [[cx + 1.35, 3.72, cz - R], [cx + .70, 3.70, cz - R]];
      const steps = 30;
      for (let k = 0; k <= steps; k++) {
        const a = start + (end - start) * k / steps;
        raw.push([cx + Math.cos(a) * R, 3.62 - 2.72 * k / steps, cz + Math.sin(a) * R]);
      }
      raw.push([0, .66, -1.55], [0, .44, -.55], [0, .30, .55], [0, .26, 1.50]);
      const line = smooth(raw, 96), top = 3.48, px = cx + 1.80, pz = cz - R;
      t.paint(GREEN, 0, .85).extrude(line, trough(.40, .28, .05), 0);
      film(t, line, .30, -.235);
      steel(t).cylinder(.075, .075, 4.3, spot(cx, 2.15, cz), 18).ball(.10, spot(cx, 4.32, cz), 14, 10).cylinder(.17, .18, .02, spot(cx, .01, cz), 22);
      for (let k = 2; k < steps; k += 5) {
        const a = start + (end - start) * k / steps, y = 3.62 - 2.72 * k / steps - .31;
        t.pipe([[cx, y, cz], [cx + Math.cos(a) * R, y, cz + Math.sin(a) * R]], .026, 0, 8);
      }
      t.pipe([[0, 0, -.45], [0, .13, -.45]], .034);
      t.paint(WHITE, 0, .5).box(.92, .06, .96, spot(px, top, pz), .015);
      stairs(t, px, .78, pz - 2.02, pz - .48, top);
      steel(t);
      for (const [x, z] of [[px - .42, pz - .46], [px + .42, pz - .46], [px + .42, pz + .46], [px - .42, pz + .46]]) {
        t.pipe([[x, 0, z], [x, top + .95, z]], .030, 0, 10).cylinder(.07, .075, .016, spot(x, .008, z), 16);
      }
      for (const h of [.50, .95]) t.pipe([[px + .42, top + h, pz - .46], [px + .42, top + h, pz + .46], [px - .42, top + h, pz + .46]], .018, .04);
      t.solid(cx, cz, R + .42, R + .42, 0, 3.6).solid(px, pz - .75, .46, 1.24, 0, 4.4).solid(0, .1, .44, 1.60, -.4, 1.3);
      t.shadow(cx, cz, R + .30, R + .30, .55).shadow(px, pz - .8, .44, 1.15, .5).shadow(0, -.62, .36, .55, .6);
      t.track({
        from: { u: px, hu: .75, v0: pz - 3.35, v1: pz - 1.95 }, lanes: [0],
        climb: [[px, 1.66, pz - 2.25], [px, top + 1.55, pz - .45], [px - .15, top + 1.10, pz]], run: line.map(([x, y, z]) => [x, y + .58, z])
      });
    });
  }

  window.WaterPark = { KINDS: new Set(KINDS), pick: k => KINDS[Math.min(KINDS.length - 1, Math.floor(k * KINDS.length))], lay, roofOf, beach, downAt, surface, current, motion, drench, roar, furnish, floats, models, create };
})();
