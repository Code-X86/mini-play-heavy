// A body without anyone in it: sixteen points held together by bones, with the limits of real joints.
//
// Points remember where they were (Verlet); lengths, limits and contacts then move them to where they
// may be. There is no chance in it and the steps are of equal length, so the same start gives the same
// fall. It knows nothing of the figure or the level: images/player_avatar.js hands over the joints and
// turns the points into a pose again, images/multiplayer.js describes the surroundings.
(function () {
  'use strict';
  const NAMES = ['hipL', 'hipR', 'waist', 'armL', 'armR', 'head', 'kneeL', 'kneeR', 'footL', 'footR', 'toeL', 'toeR', 'elbowL', 'elbowR', 'handL', 'handR'];
  // Half the thickness, kilograms, and how much it floats (1: just).
  const POINTS = {
    hip: [.115, 9, 1.08], waist: [.125, 13, 1.16], arm: [.095, 7, 1.16], head: [.135, 5, 1.03], knee: [.092, 4.5, 1.0],
    foot: [.075, 3.2, .93], toe: [.042, 2, .93], elbow: [.082, 2.8, .97], hand: [.062, 1.9, .97]
  };
  const STEP = 1 / 120, ROUNDS = 10, GRAVITY = 9.8, GRIP = .62;
  // The most a limit corrects at a time, so that a limb never snaps back.
  const QUICK = .010, SOFT = .014;
  const id = Object.fromEntries(NAMES.map((name, i) => [name, i]));

  // Bones: from, to, length.
  const BONES = [['hipL', 'hipR', .200], ['hipL', 'waist', .335], ['hipR', 'waist', .335], ['waist', 'armL', .359], ['waist', 'armR', .359], ['armL', 'armR', .510]];
  // Anything from the first to the second length is allowed.
  const RANGES = [
    ['head', 'armL', .25, .355], ['head', 'armR', .25, .355], ['head', 'waist', .36, .465],
    ['armL', 'hipL', .45, .625], ['armR', 'hipR', .45, .625], ['armL', 'hipR', .52, .735], ['armR', 'hipL', .52, .735],
    ['kneeL', 'kneeR', .135, .95], ['footL', 'footR', .125, 1.5], ['kneeL', 'footR', .13, 9], ['kneeR', 'footL', .13, 9], ['toeL', 'toeR', .09, 9]
  ];
  for (const T of 'LR') {
    const other = T === 'L' ? 'R' : 'L';
    BONES.push(['arm' + T, 'elbow' + T, .283], ['elbow' + T, 'hand' + T, .236], ['hip' + T, 'knee' + T, .413], ['knee' + T, 'foot' + T, .362], ['foot' + T, 'toe' + T, .161]);
    RANGES.push(['hip' + T, 'foot' + T, .33, .772], ['arm' + T, 'hand' + T, .17, .512], ['knee' + T, 'toe' + T, .37, .478], ['knee' + T, 'arm' + T, .24, 9], ['foot' + T, 'hip' + other, .28, 9],
      ['elbow' + T, 'waist', .20, 9], ['elbow' + T, 'head', .20, 9], ['elbow' + T, 'hip' + T, .15, 9], ['hand' + T, 'waist', .185, 9], ['hand' + T, 'head', .185, 9],
      ['hand' + T, 'hip' + T, .155, 9], ['hand' + T, 'hip' + other, .155, 9], ['hand' + T, 'arm' + other, .15, 9], ['hand' + T, 'knee' + T, .11, 9], ['elbow' + T, 'arm' + other, .22, 9]);
  }
  const compile = list => list.map(([a, b, ...rest]) => [id[a], id[b], ...rest]), bones = compile(BONES), ranges = compile(RANGES);

  // start: { name: [x, y, z] }, speed: [x, y, z] of the body in m/s,
  // blow: { way: [x, y, z], force: m/s, zone: 'head' | 'body', side: which shoulder takes more of it, -1 to 1 } or null
  // world: { floor(x, z, y): height, boxes: [{ minX, maxX, minZ, maxZ, enabled }],
  //          hit(origin, way, range): { distance, normal: [x, y, z] } or null, water(x, z): height }
  function create({ start, speed = [0, 0, 0], blow = null, world }) {
    const n = NAMES.length, at = new Float64Array(n * 3), was = new Float64Array(n * 3), radius = [], light = [], floats = [];
    const ground = new Float64Array(n), level = new Float64Array(n).fill(-Infinity), pond = new Float64Array(n).fill(-99), depth = new Float64Array(n), plane = new Array(n).fill(null), edge = new Array(n).fill(null);
    NAMES.forEach((name, i) => {
      const [r, mass, lift] = POINTS[name.replace(/[LR]$/, '')];
      radius.push(r); light.push(1 / mass); floats.push(lift);
      at.set(start[name], i * 3);
    });
    const push = NAMES.map(name => {
      if (!blow) return 0;
      const torso = /^(arm|waist)/.test(name), side = name === 'armL' ? 1 - .45 * (blow.side || 0) : name === 'armR' ? 1 + .45 * (blow.side || 0) : 1;
      if (blow.zone === 'head') return name === 'head' ? 1.7 : torso ? .75 * side : /^(hip|elbow)/.test(name) ? .42 : .18;
      return torso ? 1.15 * side : name === 'head' ? .8 : /^(hip|elbow)/.test(name) ? .72 : /^hand/.test(name) ? .5 : /^knee/.test(name) ? .30 : .05;
    });
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) was[i * 3 + k] = at[i * 3 + k] - (speed[k] + (blow ? blow.way[k] * blow.force * push[i] : 0)) * STEP;
    // What is left of holding oneself up, for a moment.
    const tone = compile([['hipL', 'footL'], ['hipR', 'footR'], ['armL', 'handL'], ['armR', 'handR'], ['head', 'waist'], ['kneeL', 'kneeR']]).map(([a, b]) => [a, b, gap(a, b)]);
    const pull = new Float64Array(n), before = new Float64Array(at);
    let energy = 0;
    for (let j = 0; j < n * 3; j++) energy += (at[j] - was[j]) ** 2 / light[Math.floor(j / 3)];
    let time = 0, left = 0, calm = 0, still = false;

    function gap(a, b) { return Math.hypot(at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1], at[a * 3 + 2] - at[b * 3 + 2]); }
    function join(a, b, length, k = 1) {
      const i = a * 3, j = b * 3, x = at[j] - at[i], y = at[j + 1] - at[i + 1], z = at[j + 2] - at[i + 2], far = Math.hypot(x, y, z) || 1e-6;
      const move = (far - length) / far * k / (light[a] + light[b]), u = move * light[a], v = move * light[b];
      at[i] += x * u; at[i + 1] += y * u; at[i + 2] += z * u;
      at[j] -= x * v; at[j + 1] -= y * v; at[j + 2] -= z * v;
    }
    const guide = new Array(n).fill(null);
    let guided = -9, tow = null, cap = QUICK;
    const X = [0, 0, 0], Y = [0, 0, 0], F = [0, 0, 0], D = [0, 0, 0], G = [0, 0, 0];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (out, a, b) => { const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0]; out[0] = x; out[1] = y; out[2] = z; return out; };
    const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1e-6; a[0] /= l; a[1] /= l; a[2] /= l; return a; };
    const between = (out, a, b) => { for (let k = 0; k < 3; k++) out[k] = at[b * 3 + k] - at[a * 3 + k]; return out; };
    // Moves one point against others, by their weight, until it is at least far enough along a direction.
    function hold(one, others, way, value, least) {
      const lack = Math.min(cap, least - value);
      if (lack <= 0) return;
      let sum = light[one];
      for (const other of others) sum += light[other] / others.length ** 2;
      for (let k = 0; k < 3; k++) {
        const move = way[k] * lack / sum;
        shift(one, k, move * light[one], .5);
        for (const other of others) shift(other, k, -move * light[other] / others.length, .5);
      }
    }
    // Part of a correction can be kept from becoming speed.
    function shift(i, k, move, quiet) { at[i * 3 + k] += move; was[i * 3 + k] += move * quiet; }
    // The same at a joint in the middle of a limb: both ends one way and the joint the other, by their
    // levers, so that nothing starts to turn out of itself.
    function brace(end, joint, far, lever, way, value, least) {
      const lack = Math.min(cap, least - value);
      if (lack <= 0) return;
      const all = 1 + lever, sum = light[end] + far.reduce((s, i) => s + light[i] * (lever / far.length) ** 2, 0) + joint.reduce((s, i) => s + light[i] * (all / joint.length) ** 2, 0);
      for (let k = 0; k < 3; k++) {
        const move = way[k] * lack / sum;
        shift(end, k, move * light[end], 0);
        for (const i of far) shift(i, k, move * light[i] * lever / far.length, 0);
        for (const i of joint) shift(i, k, -move * light[i] * all / joint.length, 0);
      }
    }
    // Two shoulders over the waist, against two hips below it.
    function bend(tops, joint, lows, lever, way, value, least) {
      const lack = Math.min(cap, least - value);
      if (lack <= 0) return;
      const all = 1 + lever, sum = tops.reduce((s, i) => s + light[i] / 4, 0) + lows.reduce((s, i) => s + light[i] * (lever / 2) ** 2, 0) + light[joint] * all ** 2;
      for (let k = 0; k < 3; k++) {
        const move = way[k] * lack / sum;
        for (const i of tops) shift(i, k, move * light[i] / 2, 0);
        for (const i of lows) shift(i, k, move * light[i] * lever / 2, 0);
        shift(joint, k, -move * light[joint] * all, 0);
      }
    }
    const middle = (out, a, b) => { for (let k = 0; k < 3; k++) out[k] = (at[a * 3 + k] + at[b * 3 + k]) / 2; return out; };
    const { hipL, hipR, waist, armL, armR, head } = id, hips = [hipL, hipR], arms = [armL, armR];
    const legs = ['L', 'R'].map((T, i) => ({ way: i ? 1 : -1, hip: id['hip' + T], knee: id['knee' + T], foot: id['foot' + T], toe: id['toe' + T] })), M = [0, 0, 0], T = [0, 0, 0], R = [0, 0, 0];
    function limits() {
      // The pelvis: right, up, forward.
      unit(between(X, hipL, hipR));
      middle(M, hipL, hipR);
      for (let k = 0; k < 3; k++) Y[k] = at[waist * 3 + k] - M[k];
      unit(cross(F, Y, X));
      unit(Y);
      // The back hardly bends backwards, and only so far forwards.
      middle(M, armL, armR);
      for (let k = 0; k < 3; k++) D[k] = M[k] - at[waist * 3 + k];
      let ahead = dot(D, F);
      for (let k = 0; k < 3; k++) G[k] = -F[k];
      bend(arms, waist, hips, .78, G, -ahead, -.19);
      bend(arms, waist, hips, .78, F, ahead, -.06);
      for (const { way, hip, knee, foot, toe } of legs) {
        // Thighs: a little back, a lot forward, not through each other.
        between(D, hip, knee);
        brace(knee, [hip], [waist], 1.25, F, dot(D, F), -.13);
        for (let k = 0; k < 3; k++) G[k] = X[k] * way;
        brace(knee, [hip], [waist], 1.25, G, dot(D, G), -.09);
        for (let k = 0; k < 3; k++) G[k] = -G[k];
        brace(knee, [hip], [waist], 1.25, G, dot(D, G), -.29);
        // Knees bend one way.
        unit(between(T, hip, knee));
        // With the thigh pointing sideways there is no telling the front of it; near that the limits fade out.
        const sure = Math.min(1, (Math.hypot(...cross(G, X, T)) - .2) * 3);
        if (sure <= 0) continue;
        cap = QUICK * sure;
        unit(G);
        middle(M, hip, foot);
        for (let k = 0; k < 3; k++) D[k] = at[knee * 3 + k] - M[k];
        hold(knee, [hip, foot], G, dot(D, G), .014);
        unit(cross(R, T, G));
        between(D, knee, foot);
        const wide = dot(D, R);
        const line = Math.max(0, dot(D, T)) / .413;
        brace(foot, [knee], [hip], line, R, wide, -.21);
        for (let k = 0; k < 3; k++) R[k] = -R[k];
        brace(foot, [knee], [hip], line, R, -wide, -.21);
        // Toes point ahead of the shin.
        unit(between(T, knee, foot));
        for (let k = 0; k < 3; k++) R[k] = -R[k];
        unit(cross(G, X, T));
        between(D, foot, toe);
        brace(toe, [foot], [knee], Math.max(0, dot(D, T)) / .362, G, dot(D, G), .05);
      }
      cap = QUICK;
      // The head: more to the front than to the back.
      unit(between(X, armL, armR));
      middle(M, armL, armR);
      for (let k = 0; k < 3; k++) Y[k] = M[k] - at[waist * 3 + k];
      unit(cross(F, Y, X));
      for (let k = 0; k < 3; k++) D[k] = at[head * 3 + k] - M[k];
      ahead = dot(D, F);
      brace(head, arms, [waist], .82, F, ahead, -.085);
      for (let k = 0; k < 3; k++) G[k] = -F[k];
      brace(head, arms, [waist], .82, G, -ahead, -.150);
    }

    // What is around each point, once a frame.
    function feel() {
      for (let i = 0; i < n; i++) {
        const j = i * 3, x = at[j], y = at[j + 1], z = at[j + 2], r = radius[i], base = world.floor(x, z, y);
        // A step up that is higher than the point can be lifted is a wall to it.
        if (Number.isFinite(base)) {
          if (base > ground[i] + .06 && base > y - r + .16) {
            const high = (a, b) => world.floor(a, b, y) > y - r + .16, dx = x - safe[j], dz = z - safe[j + 2], byX = high(x, safe[j + 2]), byZ = high(safe[j], z);
            let nx = byX || !byZ ? -Math.sign(dx) : 0, nz = byZ || !byX ? -Math.sign(dz) : 0;
            const l = Math.hypot(nx, nz) || 1;
            nx /= l; nz /= l;
            edge[i] = [safe[j] - nx * r, y, safe[j + 2] - nz * r, nx, nz, base];
          } else {
            if (edge[i] && (y - r > edge[i][5] - .12 || Math.hypot(x - edge[i][0], z - edge[i][2]) > .4)) edge[i] = null;
            ground[i] = base; safe[j] = x; safe[j + 2] = z;
          }
        }
        if (world.water) pond[i] = world.water(x, z);
        if (!world.hit) continue;
        const vx = (at[j] - was[j]) / STEP, vz = (at[j + 2] - was[j + 2]) / STEP, fast = Math.hypot(vx, vz), old = plane[i];
        if (old && Math.hypot(x - old[0], y - old[1], z - old[2]) > .45) plane[i] = null;
        if (fast < .15) continue;
        const range = r + fast * .034 + .02, found = world.hit([x, y, z], [vx / fast, 0, vz / fast], range);
        if (!found || Math.abs(found.normal[1]) > .6) continue;
        const l = Math.hypot(found.normal[0], found.normal[2]) || 1;
        plane[i] = [x + vx / fast * found.distance, y, z + vz / fast * found.distance, found.normal[0] / l, found.normal[2] / l];
      }
    }
    // How far a part reaches down from its point depends on how it lies: the mask and the soles stick out.
    const thick = Float64Array.from(radius), V = [0, 0, 0];
    const reach = (front, back, wide, top, under) => Math.hypot(F[1] * (F[1] < 0 ? front : back), X[1] * wide, Y[1] * (Y[1] < 0 ? top : under));
    // Right, up and forward of a part, from two points beside each other and the way up.
    function facing(a, b, from, to) {
      unit(between(X, a, b));
      for (let k = 0; k < 3; k++) Y[k] = to[k] - from[k];
      unit(cross(F, Y, X));
      unit(cross(Y, X, F));
    }
    function shape() {
      middle(M, hipL, hipR);
      for (let k = 0; k < 3; k++) V[k] = at[waist * 3 + k];
      facing(hipL, hipR, M, V);
      for (const i of hips) thick[i] = reach(.165, .160, .115, .12, .12);
      middle(M, armL, armR);
      facing(armL, armR, V, M);
      thick[waist] = reach(.170, .165, .170, .12, .12);
      for (const i of arms) thick[i] = reach(.172, .150, .088, .088, .12);
      for (let k = 0; k < 3; k++) V[k] = at[head * 3 + k];
      facing(armL, armR, M, V);
      thick[head] = reach(.190, .130, .145, .205, .09);
      for (const { knee, foot, toe } of legs) {
        unit(between(T, foot, toe));
        between(G, foot, knee);
        const along = dot(G, T);
        for (let k = 0; k < 3; k++) G[k] -= T[k] * along;
        unit(G);
        unit(cross(R, T, G));
        thick[foot] = Math.hypot(G[1] * .115, T[1] * .085, R[1] * .070);
        thick[toe] = Math.hypot(G[1] * .040, T[1] * (T[1] < 0 ? .125 : .05), R[1] * .050);
      }
    }
    const safe = new Float64Array(at);
    function touch() {
      for (let i = 0; i < n; i++) {
        const j = i * 3, r = radius[i], low = Math.min(SOFT, level[i] + thick[i] - at[j + 1]);
        if (low > 0) { at[j + 1] += low; depth[i] += low; }
        for (const wall of [plane[i], edge[i]]) {
          if (!wall) continue;
          const deep = r - (at[j] - wall[0]) * wall[3] - (at[j + 2] - wall[2]) * wall[4], into = Math.min(SOFT, deep);
          if (into > 0 && deep < .5) { at[j] += wall[3] * into; at[j + 2] += wall[4] * into; }
        }
        for (const box of world.boxes || []) {
          if (box.enabled === false) continue;
          const x = at[j], z = at[j + 2], nx = Math.min(box.maxX, Math.max(box.minX, x)), nz = Math.min(box.maxZ, Math.max(box.minZ, z)), dx = x - nx, dz = z - nz, far = Math.hypot(dx, dz);
          if (far >= r) continue;
          if (far > 1e-6) { const out = Math.min(SOFT, r - far); at[j] += dx / far * out; at[j + 2] += dz / far * out; continue; }
          // Inside: out by the side where it came from.
          const a = safe[j] - box.minX, b = box.maxX - safe[j], c = safe[j + 2] - box.minZ, d = box.maxZ - safe[j + 2], least = Math.min(a, b, c, d);
          if (least === a) at[j] -= Math.min(SOFT, x - box.minX + r); else if (least === b) at[j] += Math.min(SOFT, box.maxX - x + r); else if (least === c) at[j + 2] -= Math.min(SOFT, z - box.minZ + r); else at[j + 2] += Math.min(SOFT, box.maxZ - z + r);
        }
      }
    }
    const give = ranges.map(range => [...range]), limb = (a, b, most) => { give.find(range => range[0] === id[a] && range[1] === id[b])[3] = most; };
    function tick() {
      const damp = time < 1.2 ? .9985 : time < 2.2 ? .985 : .95;
      before.set(at);
      for (let i = 0; i < n; i++) {
        const j = i * 3, wet = Math.min(1, Math.max(0, (pond[i] - at[j + 1]) / .14 + .5)), keep = damp * Math.exp(-3.2 * wet * STEP);
        for (let k = 0; k < 3; k++) {
          const now = at[j + k], move = Math.max(-.075, Math.min(.075, (now - was[j + k]) * keep));
          was[j + k] = now;
          at[j + k] = now + move;
        }
        // A step that comes under a point lifts it, but not all at once.
        level[i] = time > 0 && ground[i] > level[i] ? Math.min(ground[i], level[i] + .007) : ground[i];
        pull[i] = GRAVITY * (floats[i] * wet - 1);
        at[j + 1] += pull[i] * STEP * STEP;
        depth[i] = 0;
      }
      // Joints are not without friction.
      const stiff = time < 1.2 ? .05 : .13;
      for (const [a, b] of bones) for (let k = 0; k < 3; k++) {
        const i = a * 3 + k, j = b * 3 + k, apart = ((at[j] - was[j]) - (at[i] - was[i])) * stiff / (light[a] + light[b]);
        was[i] -= apart * light[a];
        was[j] += apart * light[b];
      }
      const held = .22 * Math.max(0, 1 - time / .32), slack = Math.min(1, Math.max(0, (time - .3) / 1.1));
      if (held > 0) for (const [a, b, length] of tone) join(a, b, length, held);
      // Nobody props himself up any more: a straight arm or leg gives way.
      for (const T of 'LR') { limb('arm' + T, 'hand' + T, .512 - .085 * slack); limb('hip' + T, 'foot' + T, .772 - .022 * slack); }
      if (time - guided < .5) for (let i = 0; i < n; i++) if (guide[i]) for (let k = 0; k < 3; k++) shift(i, k, Math.max(-.02, Math.min(.02, (guide[i][k] - at[i * 3 + k]) * .045)), 1);
      if (tow) for (let k = 0; k < 3; k++) shift(id.waist, k, Math.max(-.04, Math.min(.04, (tow[k] - at[id.waist * 3 + k]) * .12)), 1);
      for (let round = 0; round < ROUNDS; round++) {
        limits();
        for (const [a, b, least, most] of give) { const far = gap(a, b); const off = far < least ? least - far : far > most ? far - most : 0; if (off) join(a, b, far < least ? least : most, Math.min(1, .012 / off)); }
        for (const [a, b, length] of bones) join(a, b, length);
        touch();
      }
      let fastest = 0;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        if (depth[i] > 0) {
          // Falling onto something does not throw it up again, and what presses on the floor does not slide.
          const x = at[j] - was[j], z = at[j + 2] - was[j + 2], slide = Math.hypot(x, z), k = slide > 1e-9 ? Math.min(1, (GRIP * depth[i] + .00016) / slide) : 1;
          was[j] += x * k; was[j + 2] += z * k;
          const up = at[j + 1] - was[j + 1];
          if (up > 0) was[j + 1] += up * .9;
        }
        fastest = Math.max(fastest, Math.hypot(at[j] - was[j], at[j + 1] - was[j + 1], at[j + 2] - was[j + 2]) / STEP);
      }
      // Correcting many points at once can make movement out of nothing. There is never more of it than
      // there was plus what the weight has given.
      let sum = 0, given = 0;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        sum += ((at[j] - was[j]) ** 2 + (at[j + 1] - was[j + 1]) ** 2 + (at[j + 2] - was[j + 2]) ** 2) / light[i];
        given += 2 * pull[i] * STEP * STEP * (at[j + 1] - before[j + 1]) / light[i];
      }
      const allowed = Math.max(0, energy + given);
      if (sum > allowed) { const k = Math.sqrt(allowed / sum); for (let j = 0; j < n * 3; j++) was[j] = at[j] - (at[j] - was[j]) * k; sum = allowed; }
      energy = sum;
      time += STEP;
      calm = fastest < .09 ? calm + STEP : 0;
      // It lies still at last, except where water carries it.
      if (time > .9 && calm > .25 || time > 3 && fastest < .5 && !pond.some((top, i) => top > at[i * 3 + 1])) still = true;
    }
    return {
      NAMES,
      step(dt) {
        if (still) return;
        feel();
        left = Math.min(left + dt, STEP * 14);
        while (left >= STEP && !still) { left -= STEP; shape(); tick(); }
      },
      get(name, out) { const j = id[name] * 3; return out.set(at[j], at[j + 1], at[j + 2]); },
      floor: name => ground[id[name]],
      // Where another screen has some of the points: { name: [x, y, z] }. This body drifts over to there.
      follow(points) {
        for (const [name, to] of Object.entries(points)) if (Math.hypot(...to.map((v, k) => v - at[id[name] * 3 + k])) < 2.5) {
          guide[id[name]] = to;
          if (still && Math.hypot(...to.map((v, k) => v - at[id[name] * 3 + k])) > .06) { still = false; calm = 0; }
        }
        guided = time;
      },
      // Something has hold of it by the body and takes it to this point: [x, y, z], or null to let go.
      haul(to) { tow = to; if (to) { still = false; calm = 0; } },
      // For something that falls beside it: the floor there, and whether a wall is in the way.
      under: (x, z, y) => { const base = world.floor(x, z, y); return Number.isFinite(base) ? base : ground[0]; },
      shut: (from, way, range) => !!world.hit && !!world.hit([from.x, from.y, from.z], [way.x, way.y, way.z], range) ||
        (world.boxes || []).some(box => { const x = from.x + way.x * range, z = from.z + way.z * range; return box.enabled !== false && x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ; }),
      get still() { return still; }, get time() { return time; }
    };
  }
  window.Ragdoll = { create };
})();
