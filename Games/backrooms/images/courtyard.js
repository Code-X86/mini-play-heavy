// Level 188, the Courtyard of Windows: one tall indoor court, closed on all sides by white walls
// with row upon row of windows, and the building behind them (courtyard_rooms.js). It answers the same questions as the Poolrooms do (ground, collide,
// trace, ...), so that the game can put it in their place.
(() => {
  'use strict';
  const HEIGHT = 26.4, ROWS = 6, STOREY = 4.15, SILL = 1.15, WIDE = 2.05, HIGH = 1.6, DEPTH = .24, PITCH = 4.2, LAMPS = 8;
  // Corners in order; the court is convex and as good as 45 m across.
  const CORNERS = [[-20, 17.5], [21, 19.5], [23.5, -5], [13, -22], [-13.5, -21.5], [-23.5, -4]];
  const TURN = .34, WOOD = 3.4, ROAD = 1.3, BED = 12.4;

  const NOISE = [
    'float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);',
    '}',
    'float cloud(vec2 p) { return noise(p) * .55 + noise(p * 2.1 + 7.) * .28 + noise(p * 4.3 + 3.) * .17; }'
  ].join('\n');

  // Paths, moss and timber of the ground: how far inside a bed of moss, and how far from the timber.
  const spot = (x, z) => {
    const c = Math.cos(TURN), s = Math.sin(TURN), a = x * c + z * s, b = z * c - x * s, r = Math.hypot(x, z);
    let edge = -Infinity;
    for (let k = 0; k < 5; k++) edge = Math.max(edge, a * Math.sin(k * Math.PI * .4 + .3) + b * Math.cos(k * Math.PI * .4 + .3));
    return Math.min(BED - edge, Math.abs(a) - ROAD, Math.abs(b) - ROAD, r - WOOD - 1);
  };
  const smooth = (v, a, b) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
  const mound = (x, z) => { const d = spot(x, z); return d <= 0 ? 0 : smooth(d, 0, .5) * (.08 + .035 * Math.sin(x * 1.9 + z) * Math.sin(z * 2.3 - x * .7)); };

  function create(THREE) {
    const group = new THREE.Group();
    group.visible = false;
    const shared = {
      time: { value: 0 }, power: { value: 1 }, steady: { value: 0 }, all: { value: 0 }, torch: { value: 0 }, torchAt: { value: new THREE.Vector3() }, torchWay: { value: new THREE.Vector3(0, 0, -1) },
      lampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) }, lampWay: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3(1, 0, 0)) },
      lampTone: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) }
    };

    // ---- Walls and windows -------------------------------------------------------
    const middle = CORNERS.reduce(([a, b], [x, z]) => [a + x / CORNERS.length, b + z / CORNERS.length], [0, 0]);
    const walls = CORNERS.map(([ax, az], i) => {
      const [bx, bz] = CORNERS[(i + 1) % CORNERS.length], long = Math.hypot(bx - ax, bz - az), rx = (bx - ax) / long, rz = (bz - az) / long;
      const side = (middle[0] - ax) * -rz + (middle[1] - az) * rx > 0 ? 1 : -1, count = Math.floor((long - 2.6) / PITCH);
      return { i, ax, az, rx, rz, nx: -rz * side, nz: rx * side, long, count, from: (long - (count - 1) * PITCH) / 2 };
    });
    // Doors take the place of a window: two at the ground, two at the ends of the walkway.
    const doors = [{ wall: 1, row: 0, col: 1 }, { wall: 4, row: 0, col: 3 }, { wall: 2, row: 3, col: 1, high: true }, { wall: 3, row: 3, col: 1, high: true }];
    const doorAt = (wall, row, col) => doors.find(d => d.wall === wall && d.row === row && d.col === col);
    const at = (w, u, y, out) => [w.ax + w.rx * u + w.nx * out, y, w.az + w.rz * u + w.nz * out];
    const windows = [], last = new THREE.Vector3(), record = { x: 0, z: 0 };
    const rooms = CourtRooms.create(THREE, { walls, doors, at, PITCH, STOREY, ROWS, SILL, WIDE, HIGH, shared, NOISE });
    group.add(rooms.group);

    const data = { position: [], normal: [], tone: [], part: [], place: [], index: [] };
    const quad = (points, normal, tone, part, places) => {
      const base = data.position.length / 3, [a, b, c] = points, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const turned = (e[1] * f[2] - e[2] * f[1]) * normal[0] + (e[2] * f[0] - e[0] * f[2]) * normal[1] + (e[0] * f[1] - e[1] * f[0]) * normal[2] < 0;
      points.forEach((p, k) => {
        data.position.push(...p);
        data.normal.push(...normal);
        data.tone.push(...tone);
        data.part.push(part);
        data.place.push(...(places ? places[k] : [0, 0, 0, 0]));
      });
      data.index.push(...(turned ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map(k => base + k));
    };
    // A box standing on the ground plan: centre, half sizes, turned by the axis [ax, az].
    const box = (x, y0, y1, z, half, deep, [ax, az], tone, part = 0) => {
      const p = (u, y, v) => [x + ax * u - az * v, y, z + az * u + ax * v];
      for (const s of [-1, 1]) {
        quad([p(s * half, y0, -deep), p(s * half, y0, deep), p(s * half, y1, deep), p(s * half, y1, -deep)], [ax * s, 0, az * s], tone, part);
        quad([p(-half, y0, s * deep), p(half, y0, s * deep), p(half, y1, s * deep), p(-half, y1, s * deep)], [-az * s, 0, ax * s], tone, part);
        quad([p(-half, s < 0 ? y0 : y1, -deep), p(half, s < 0 ? y0 : y1, -deep), p(half, s < 0 ? y0 : y1, deep), p(-half, s < 0 ? y0 : y1, deep)], [0, s, 0], tone, part);
      }
    };
    // Turned on a lathe: rings of [radius, height] around x, z; lean tips it over towards an angle.
    const lathe = (x, y, z, profile, tone, part = 0, lean = 0, way = 0, sides = 20) => {
      const c = Math.cos(lean), s = Math.sin(lean), cw = Math.cos(way), sw = Math.sin(way);
      const put = (r, h, a) => { const u = r * Math.cos(a), v = r * Math.sin(a), q = u * c + h * s, up = h * c - u * s; return [x + q * cw - v * sw, y + up, z + q * sw + v * cw]; };
      for (let i = 1; i < profile.length; i++) for (let k = 0; k < sides; k++) {
        const [r0, h0] = profile[i - 1], [r1, h1] = profile[i], a0 = k / sides * Math.PI * 2, a1 = (k + 1) / sides * Math.PI * 2, l = Math.hypot(r1 - r0, h1 - h0) || 1;
        const o = put(0, 0, 0), t = put((h1 - h0) / l, -(r1 - r0) / l, (a0 + a1) / 2), n = [t[0] - o[0], t[1] - o[1], t[2] - o[2]];
        quad([put(r0, h0, a0), put(r0, h0, a1), put(r1, h1, a1), put(r1, h1, a0)], n, tone, part);
      }
    };

    const WHITE = [.80, .795, .79], FRAME = [.022, .024, .027], MAHOGANY = [.115, .040, .022];
    const panes = { position: [], spot: [], right: [], normal: [], index: [] };
    for (const w of walls) {
      const n = [w.nx, 0, w.nz], place = (u, y) => [u, w.long, w.from, y];
      const cells = [[0, 0]], skins = [];
      for (let col = 0; col < w.count; col++) {
        const mid = w.from + col * PITCH;
        skins.push([cells.pop()[0], mid - WIDE / 2, -1], [mid - WIDE / 2, mid + WIDE / 2, col]);
        cells.push([mid + WIDE / 2, 0]);
      }
      skins.push([cells.pop()[0], w.long, -1]);
      const face = (u0, u1, y0, y1) => quad([at(w, u0, y0, 0), at(w, u1, y0, 0), at(w, u1, y1, 0), at(w, u0, y1, 0)], n, WHITE, 1, [place(u0, y0), place(u1, y0), place(u1, y1), place(u0, y1)]);
      for (const [u0, u1, col] of skins) {
        if (col < 0) { face(u0, u1, 0, HEIGHT); continue; }
        let from = 0;
        for (let row = 0; row < ROWS; row++) {
          const y0 = SILL + row * STOREY, y1 = y0 + HIGH, door = doorAt(w.i, row, col), mid = (u0 + u1) / 2;
          if (door) {
            // An opening; the door itself belongs to the building behind.
            const foot = row * STOREY, head = foot + 2.12, body = at(w, mid, 0, 0), axis = [w.rx, w.rz], wood = [.05, .018, .011];
            Object.assign(door, { x: body[0], z: body[2], y: foot, w });
            face(u0, u1, from, foot);
            face(u0, mid - .6, foot, head);
            face(mid + .6, u1, foot, head);
            from = head;
            for (const [a, b, c, d] of [[-.68, -.6, foot, head + .08], [.6, .68, foot, head + .08], [-.6, .6, head, head + .08]]) { const p = at(w, mid + (a + b) / 2, 0, .02); box(p[0], c, d, p[2], (b - a) / 2, .03, axis, wood, 4); }
            for (const s of [-1, 1]) quad([at(w, mid + s * .6, foot, 0), at(w, mid + s * .6, head, 0), at(w, mid + s * .6, head, -.3), at(w, mid + s * .6, foot, -.3)], [-w.rx * s, 0, -w.rz * s], wood, 4);
            quad([at(w, mid - .6, head, 0), at(w, mid + .6, head, 0), at(w, mid + .6, head, -.3), at(w, mid - .6, head, -.3)], [0, -1, 0], wood, 4);
            continue;
          }
          face(u0, u1, from, y0);
          from = y1;
          const reveal = (a, b, normal) => quad([at(w, ...a, 0), at(w, ...b, 0), at(w, ...b, -DEPTH), at(w, ...a, -DEPTH)], normal, [.60, .595, .59], 0);
          reveal([u0, y0], [u1, y0], [0, 1, 0]);
          reveal([u0, y1], [u1, y1], [0, -1, 0]);
          reveal([u0, y0], [u0, y1], [w.rx, 0, w.rz]);
          reveal([u1, y0], [u1, y1], [-w.rx, 0, -w.rz]);
          const bar = (a, b, c, d, out = .06) => { const m = at(w, (a + b) / 2, 0, out / 2 - DEPTH + .04); box(m[0], c, d, m[2], (b - a) / 2, out / 2 + .01, [w.rx, w.rz], FRAME, 5); };
          bar(u0, u0 + .085, y0, y1);
          bar(u1 - .085, u1, y0, y1);
          bar(u0, u1, y0, y0 + .085);
          bar(u0, u1, y1 - .085, y1);
          bar(mid - .035, mid + .035, y0, y1, .045);
          const base = panes.position.length / 3, id = windows.length, m = at(w, mid, y0, -DEPTH + .03);
          for (const [s, h] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
            panes.position.push(...at(w, mid + s * WIDE / 2, y0 + h * HIGH, -DEPTH + .03));
            panes.spot.push(s * WIDE / 2, h * HIGH);
            panes.right.push(w.rx, 0, w.rz);
            panes.normal.push(...n);
          }
          const flip = w.rz * w.nx - w.rx * w.nz > 0;
          panes.index.push(...(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map(k => base + k));
          windows.push({ id, w, row, col, u: mid, x: m[0], y: y0, z: m[2], lamp: [0, 0, 0, 0], who: [0, 0, 0, 0], more: [0, 0] });
        }
        face(u0, u1, from, HEIGHT);
      }
      // A dark channel runs along the top.
      const top = at(w, w.long / 2, 0, .16);
      box(top[0], HEIGHT - .42, HEIGHT - .12, top[2], w.long / 2, .16, [w.rx, w.rz], [.10, .095, .10], 5);
      const base = at(w, w.long / 2, 0, .012);
      box(base[0], 0, .14, base[2], w.long / 2, .012, [w.rx, w.rz], [.36, .355, .35], 0);
    }

    // ---- Ground and ceiling --------------------------------------------------------
    const inside = (x, z, room = 0) => walls.every(w => (x - w.ax) * w.nx + (z - w.az) * w.nz > room);
    {
      const STEP = .5, N = 98, base = data.position.length / 3;
      for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
        const x = (i - N / 2) * STEP, z = (j - N / 2) * STEP, h = .1;
        const n = [mound(x - h, z) - mound(x + h, z), 2 * h, mound(x, z - h) - mound(x, z + h)], l = Math.hypot(...n);
        data.position.push(x, mound(x, z), z);
        data.normal.push(...n.map(v => v / l));
        data.tone.push(1, 1, 1);
        data.part.push(2);
        // How far behind the walls, where the rooms have floors of their own.
        data.place.push(Math.max(...walls.map(w => -((x - w.ax) * w.nx + (z - w.az) * w.nz))), 0, 0, 0);
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = (i + .5 - N / 2) * STEP, z = (j + .5 - N / 2) * STEP;
        if (!inside(x, z, -.8)) continue;
        const a = base + j * (N + 1) + i, b = a + N + 1;
        data.index.push(a, b, a + 1, a + 1, b, b + 1);
      }
      const c = data.position.length / 3;
      for (const [x, z] of CORNERS) { data.position.push(x, HEIGHT, z); data.normal.push(0, -1, 0); data.tone.push(.62, .585, .60); data.part.push(3); data.place.push(0, 0, 0, 0); }
      for (let k = 2; k < CORNERS.length; k++) data.index.push(c, c + k - 1, c + k, c, c + k, c + k - 1);
    }

    // ---- The walkway, glass and the few things left here -----------------------------
    const solids = [], glass = { position: [], normal: [], spot: [], index: [] };
    const sheet = (x0, z0, x1, z1, y0, y1) => {
      const base = glass.position.length / 3, long = Math.hypot(x1 - x0, z1 - z0), n = [(z1 - z0) / long, 0, -(x1 - x0) / long];
      for (const [a, h] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        glass.position.push(x0 + (x1 - x0) * a, y0 + (y1 - y0) * h, z0 + (z1 - z0) * a);
        glass.normal.push(...n);
        glass.spot.push(a * long, h);
      }
      glass.index.push(...[0, 1, 2, 0, 2, 3].map(k => base + k));
      const axis = [(x1 - x0) / long, (z1 - z0) / long], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      box(mx, y1, y1 + .05, mz, long / 2, .03, axis, [.34, .35, .36], 5);
      for (let k = 0, count = Math.round(long / 1.6); k <= count; k++) box(x0 + (x1 - x0) * k / count, y0 - .12, y1, z0 + (z1 - z0) * k / count, .02, .02, axis, [.30, .31, .32], 5);
    };
    {
      const [a, b] = doors.filter(d => d.high), long = Math.hypot(b.x - a.x, b.z - a.z), axis = [(b.x - a.x) / long, (b.z - a.z) / long], y = a.y;
      box((a.x + b.x) / 2, y - .34, y - .01, (a.z + b.z) / 2, long / 2 + .5, 1.15, axis, [.66, .655, .65], 6);
      solids.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y0: y - .34, y1: y, half: long / 2 + .5, deep: 1.15, axis });
      for (const s of [-1, 1]) {
        // From wall to wall, which the walkway does not meet at right angles.
        const end = door => {
          const x = door.x - axis[1] * s * 1.08, z = door.z + axis[0] * s * 1.08, { w } = door, short = .04 - ((x - w.ax) * w.nx + (z - w.az) * w.nz);
          const k = short / (axis[0] * w.nx + axis[1] * w.nz);
          return [x + axis[0] * k, z + axis[1] * k];
        };
        const from = end(a), to = end(b);
        sheet(...from, ...to, y + .08, y + 1.08);
        solids.push({ x: (from[0] + to[0]) / 2, z: (from[1] + to[1]) / 2, y0: y, y1: y + 1.13, half: Math.hypot(to[0] - from[0], to[1] - from[1]) / 2, deep: .05, axis });
      }
      // A stretch of glass railing at the ground that guards nothing.
      const [x0, z0, x1, z1] = [6.5, 15.4, 16.2, 14.2], far = Math.hypot(x1 - x0, z1 - z0);
      sheet(x0, z0, x1, z1, .12, 1.1);
      solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y0: 0, y1: 1.15, half: far / 2, deep: .05, axis: [(x1 - x0) / far, (z1 - z0) / far] });
      // The table in the corner.
      const tx = -9.6, tz = -17.4, way = [Math.cos(.22), Math.sin(.22)], TABLE = [.16, .085, .045], spotAt = (u, v) => [tx + way[0] * u - way[1] * v, tz + way[1] * u + way[0] * v];
      box(tx, .74, .79, tz, .85, .42, way, TABLE, 4);
      box(tx, .64, .74, tz, .76, .34, way, TABLE.map(v => v * .8), 4);
      for (const u of [-.76, .76]) for (const v of [-.33, .33]) { const [x, z] = spotAt(u, v); box(x, 0, .74, z, .035, .035, way, TABLE, 4); }
      solids.push({ x: tx, z: tz, y0: 0, y1: .8, half: .85, deep: .42, axis: way });
      const [gx, gz] = spotAt(-.32, 0);
      Object.assign(record, { x: gx, z: gz });
      box(gx, .79, .95, gz, .21, .20, way, [.10, .046, .026], 4);
      lathe(gx, .95, gz, [[0, .022], [.165, .022], [.17, .012], [.17, 0]], [.018, .017, .018], 5);
      lathe(gx - way[0] * .14 + way[1] * .12, 1.0, gz - way[1] * .14 - way[0] * .12, [[.018, 0], [.022, .16], [.035, .30], [.07, .42], [.15, .52], [.255, .575], [.26, .58], [.15, .53], [.07, .43], [.02, .3]], [.42, .29, .10], 5, .75, Math.PI / 2 + .5);
      const [cx, cz] = spotAt(.42, .10);
      lathe(cx, .87, cz, [[0, -.035], [.075, -.035], [.085, -.02], [.085, .02], [.075, .035], [0, .035]], [.30, .27, .20], 5, Math.PI / 2, Math.PI / 2 + .22);
      for (const [u, v, turn] of [[.12, -.16, .5], [.24, .20, -.3], [.62, -.18, .2]]) { const [x, z] = spotAt(u, v); box(x, .79, .793, z, .075, .055, [Math.cos(turn), Math.sin(turn)], [.46, .42, .34], 0); }
    }

    // ---- Materials --------------------------------------------------------------------
    const fogged = extra => Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), shared, extra);
    const LIGHT = [
      'uniform float torch, power;', 'uniform vec3 torchAt, torchWay;', `uniform vec3 lampAt[${LAMPS}], lampWay[${LAMPS}], lampTone[${LAMPS}];`,
      // The court has no lamp of its own; what little there is comes from somewhere above one side.
      'vec3 fall(vec3 p, vec3 n) {',
      '  vec3 sum = vec3(.40, .395, .42) * (.62 + .46 * dot(n, vec3(-.55, .30, .50))) * mix(.55, 1., power);',
      `  for (int i = 0; i < ${LAMPS}; i++) {`,
      '    vec3 d = lampAt[i] - p; float r = dot(d, d); d /= sqrt(r);',
      '    sum += lampTone[i] * power * max(0., dot(n, d) * .85 + .15) * max(0., -dot(d, lampWay[i])) * 3.2 / (3.14 * r + 3.);',
      '  }',
      '  vec3 t = p - torchAt; float far = length(t); t /= max(far, .01);',
      '  return sum + vec3(1., .95, .84) * torch * smoothstep(.80, .93, dot(t, torchWay)) * max(0., -dot(n, t)) * 5. / (1. + .11 * far * far);',
      '}'
    ].join('\n');
    const END = ['  #include <tonemapping_fragment>', '  #include <encodings_fragment>', '  #include <fog_fragment>', '}'].join('\n');
    const solid = new THREE.ShaderMaterial({
      uniforms: fogged(), fog: true, extensions: { derivatives: true },
      vertexShader: [
        'attribute vec3 tone;', 'attribute float part;', 'attribute vec4 place;', 'varying vec3 vAt, vN, vTone;', 'varying float vPart;', 'varying vec4 vPlace;', '#include <fog_pars_vertex>',
        'void main() {', '  vAt = position; vN = normal; vTone = tone; vPart = part; vPlace = place;',
        '  vec4 mvPosition = viewMatrix * vec4(position, 1.);', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vAt, vN, vTone;', 'varying float vPart;', 'varying vec4 vPlace;', '#include <common>', '#include <fog_pars_fragment>', NOISE, LIGHT,
        // Fades a pattern out before it gets finer than the picture.
        'float clear(float size) { return 1. - smoothstep(.25, .8, length(fwidth(vAt)) / size); }',
        'float line(float v, float size, float wide) { float d = abs(fract(v / size - .5) - .5) * size, w = max(fwidth(v), .0001); return (1. - smoothstep(wide - w * .5, wide + w * .5, d)) * min(1., 2. * wide / w); }',
        'float grain(vec2 p) { return cloud(vec2(p.x * 1.3, p.y * 22.)) * .6 + noise(vec2(p.x * 5., p.y * 90.)) * .4; }',
        'void main() {',
        '  vec3 n = normalize(vN), base = vTone; float shade = 1.;',
        '  if (vPart > .5 && vPart < 1.5) {',
        `    float u = vPlace.x, y = vPlace.w, off = mod(u - vPlace.z + ${PITCH / 2}, ${PITCH.toFixed(2)}) - ${PITCH / 2}, storey = mod(y - ${SILL}, ${STOREY});`,
        '    float edge = min(u, vPlace.y - u);',
        '    base *= .93 + .10 * cloud(vec2(u, y) * .35) + (noise(vec2(u, y) * 60.) - .5) * .05 * clear(.03);',
        // Joints of the panels, and what years of dust have washed down from the sills.
        `    base *= 1. - .22 * line(y - ${(SILL - 1.05).toFixed(2)}, ${STOREY}, .008) - .10 * line(u - vPlace.z - ${PITCH / 2}, ${(PITCH * 2).toFixed(2)}, .006);`,
        `    float under = smoothstep(${WIDE / 2 + .1}, ${WIDE / 2 - .35}, abs(off)) * smoothstep(${STOREY - 1.7}, ${STOREY}, storey);`,
        '    base *= 1. - under * vec3(.10, .115, .13) * (.4 + 1.2 * noise(vec2(u * 9., y * .5)));',
        `    shade *= (1. - .38 * exp(-edge * .75)) * (1. - .22 * exp(-y * 1.1)) * (1. - .42 * exp((y - ${HEIGHT}) * .55)) * mix(1.10, .74, y / ${HEIGHT});`,
        '  } else if (vPart > 1.5 && vPart < 2.5) {',
        '    if (vPlace.x > .01) discard;',
        `    vec2 q = mat2(${Math.cos(TURN).toFixed(5)}, ${(-Math.sin(TURN)).toFixed(5)}, ${Math.sin(TURN).toFixed(5)}, ${Math.cos(TURN).toFixed(5)}) * vAt.xz;`,
        '    float r = length(q), edge = -99.;',
        '    for (int k = 0; k < 5; k++) { float a = float(k) * 1.2566371 + .3; edge = max(edge, q.x * sin(a) + q.y * cos(a)); }',
        `    float moss = min(min(${BED} - edge, r - ${(WOOD + 1).toFixed(2)}), min(abs(q.x), abs(q.y)) - ${ROAD}), w = fwidth(moss);`,
        '    vec2 cell = vec2(floor(q.y / .62), 0.); cell.y = floor((q.x + mod(cell.x, 2.) * .62) / 1.24);',
        '    vec3 stone = vec3(.40, .385, .365) * (.82 + .30 * hash(cell)) * (.86 + .26 * cloud(q * 2.3)) * (1. + (noise(q * 75.) - .5) * .22 * clear(.02));',
        '    stone *= 1. - .55 * max(line(q.y, .62, .006), line(q.x + mod(cell.x, 2.) * .62, 1.24, .006));',
        `    float kerb = smoothstep(-.16 - w, -.16 + w, moss);`,
        '    stone = mix(stone, vec3(.47, .455, .43) * (.9 + .2 * noise(q * 9.)), kerb);',
        '    float tuft = cloud(q * 7.) * .5 + noise(q * 31.) * .3 * clear(.05) + noise(q * 90.) * .3 * clear(.02);',
        '    vec3 green = mix(vec3(.030, .066, .020), vec3(.115, .185, .058), tuft) * (.72 + .5 * cloud(q * .55));',
        '    base = mix(stone, green, smoothstep(-w, w, moss));',
        '    n = normalize(n + smoothstep(0., .1, moss) * clear(.08) * .55 * vec3(noise(q * 24.) - .5, 0., noise(q * 24. + 9.) - .5));',
        '    shade *= 1. - .45 * smoothstep(-.05, .02, moss) * smoothstep(.22, .0, moss);',
        // Pale birch boards in the middle, hollow underneath.
        `    float wood = smoothstep(w, -w, r - ${WOOD});`,
        '    vec2 b = vec2(q.y + floor(q.x / .19) * 1.7, q.x);',
        '    vec3 birch = vec3(.52, .385, .245) * (.78 + .22 * hash(vec2(floor(q.x / .19), floor(b.x / 2.4)))) * (.80 + .34 * grain(b));',
        '    birch *= 1. - .75 * line(q.x, .19, .0035) - .6 * line(b.x, 2.4, .003);',
        `    base = mix(base, birch, wood) * (1. - .7 * (1. - smoothstep(.02, .035 + w, abs(r - ${WOOD}))));`,
        '    float wall = 99.;',
        ...walls.map(w => `    wall = min(wall, (vAt.x - ${w.ax.toFixed(3)}) * ${w.nx.toFixed(5)} + (vAt.z - ${w.az.toFixed(3)}) * ${w.nz.toFixed(5)});`),
        '    shade *= 1. - .42 * exp(-max(0., wall) * .8);',
        '  } else if (vPart > 2.5 && vPart < 3.5) {',
        '    base *= (.88 + .2 * cloud(vAt.xz * .22)) * (1. - .16 * max(line(vAt.x, 2.4, .012), line(vAt.z, 1.2, .012)));',
        '    float wall = 99.;',
        ...walls.map(w => `    wall = min(wall, (vAt.x - ${w.ax.toFixed(3)}) * ${w.nx.toFixed(5)} + (vAt.z - ${w.az.toFixed(3)}) * ${w.nz.toFixed(5)});`),
        '    shade *= .92 - .40 * exp(-max(0., wall) * .45);',
        '  } else if (vPart > 3.5 && vPart < 4.5) {',
        '    base *= .72 + .5 * grain(vec2(vAt.y * 1.1, (vAt.x + vAt.z) * .9));',
        '  }',
        '  vec3 light = fall(vAt, n) * shade, eye = normalize(cameraPosition - vAt);',
        '  vec3 col = base * light;',
        '  if (vPart > 3.5) col += light * (vPart > 4.5 && vPart < 5.5 ? .10 : .035) * pow(1. - max(0., dot(n, eye)), 4.);',
        '  gl_FragColor = vec4(col, 1.);', END
      ].join('\n')
    });

    const pane = new THREE.ShaderMaterial({
      uniforms: fogged(), fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, extensions: { derivatives: true },
      vertexShader: [
        'attribute vec2 spot, more;', 'attribute vec3 right;', 'attribute vec4 lamp, who;', 'varying vec2 vSpot, vMore;', 'varying vec3 vAt, vRight, vN;', 'varying vec4 vLamp, vWho;', '#include <fog_pars_vertex>',
        'void main() {', '  vSpot = spot; vMore = more; vAt = position; vRight = right; vN = normal; vLamp = lamp; vWho = who;',
        '  vec4 mvPosition = viewMatrix * vec4(position, 1.);', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'
      ].join('\n'),
      // lamp: colour and strength of the light in the room. who: someone there, where they stand,
      // how far the curtains are drawn back, and a number of its own. more: broken, pushed open.
      // The room itself is real and lies behind; this is the glass, the curtain and whoever is there.
      fragmentShader: [
        'uniform float time, all;', 'varying vec2 vSpot, vMore;', 'varying vec3 vAt, vRight, vN;', 'varying vec4 vLamp, vWho;', '#include <common>', '#include <fog_pars_fragment>', NOISE, LIGHT,
        'float joined(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }',
        // Head and shoulders, standing quite still.
        'float body(vec2 p) {',
        '  float head = (length((p - vec2(0., 1.09)) / vec2(.108, .148)) - 1.) * .108;',
        '  vec2 q = abs(p - vec2(0., .28)) - vec2(.115, .43); float trunk = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .135;',
        '  vec2 k = abs(p - vec2(0., .90)) - vec2(.040, .10); float neck = length(max(k, 0.)) + min(max(k.x, k.y), 0.) - .02;',
        '  return joined(joined(head, neck, .05), trunk, .11);',
        '}',
        'vec4 over(vec4 under, vec3 c, float a) { float sum = a + under.a * (1. - a); return vec4((c * a + under.rgb * under.a * (1. - a)) / max(sum, .0001), sum); }',
        'void main() {',
        '  bool rear = !gl_FrontFacing; vec3 n = normalize(vN) * (rear ? -1. : 1.), ray = normalize(vAt - cameraPosition);',
        '  float seed = vWho.w, half_ = hash(vec2(seed, 5.)) < .5 ? -.48 : .48, here = max(vWho.x, all * step(.1, vWho.w));',
        '  vec3 lit = mix(vLamp.rgb * vLamp.a, vec3(1., .80, .54) * .9, all) * power, way = vec3(dot(ray, vRight), ray.y, max(.04, -dot(ray, n)));',
        '  vec4 sum = vec4(0.);',
        '  vec2 c = rear ? vSpot : (vec3(vSpot, 0.) + way * (.10 / way.z)).xy;',
        '  float drawn = max(vWho.z, all * .8) * 1.02, cover = smoothstep(drawn - .012, drawn + .012, abs(c.x));',
        '  float fold = .5 + .5 * sin(c.x * (34. + 9. * sin(seed)) + 2.4 * sin(c.x * 7. + seed) + .5 * sin(c.y * 1.3 + seed));',
        '  if (rear) {',
        // From inside: the curtain against what light there is, and next to no glass.
        '    sum = over(sum, vec3(.085, .118, .108) * (.45 + .75 * fold) * (lit * .55 + .16) + vec3(.030, .034, .034) * fold, cover);',
        '    sum = over(sum, vec3(.10, .11, .12), (1. - cover) * (1. - vMore.y) * (.03 + .4 * pow(1. - way.z, 4.)));',
        '  } else {',
        '    vec2 there = (vec3(vSpot, 0.) + way * (.62 / way.z)).xy - vec2(mix(vWho.y, half_, all * (1. - vWho.x)), 0.);',
        '    float shape = body(there), soft = .004 + fwidth(there.y);',
        '    sum = over(sum, lit * (.42 + .12 * there.y), all * .92);',
        '    sum = over(sum, vec3(.0012) + lit * .010, here * smoothstep(soft, -soft, shape));',
        '    vec3 cloth = vec3(.085, .118, .108) * (.45 + .75 * fold) * fall(vAt, n), glow = lit * (.20 + .26 * fold) * (.72 + .28 * smoothstep(-.2, 1.5, c.y));',
        // Up against the cloth they are only a shadow on it.
        '    float veil = body(c - vec2(mix(vWho.y, half_, all * (1. - vWho.x)), 0.)); glow *= 1. - .82 * here * smoothstep(.10, -.07, veil);',
        '    sum = over(sum, cloth + glow, cover);',
        // The glass: a dim picture of the court, brighter at a slant.
        '    vec3 ref = reflect(ray, n);',
        '    sum = over(sum, vec3(.21, .215, .23) * (.55 + .45 * smoothstep(-.6, .7, ref.y)) + .05 * (cloud(ref.xy * 5. + seed) - .5), (1. - vMore.y) * (.05 + .55 * pow(1. - way.z, 4.)));',
        '  }',
        '  if (vMore.x > .5) {',
        '    vec2 p = vSpot - vec2(.35 * sin(seed * 7.), .8 + .3 * cos(seed * 5.)); float a = atan(p.y, p.x), r = length(p);',
        '    float star = abs(fract(a * 1.75 + .16 * sin(r * 9. + seed)) - .5) * r / 1.75, ring = abs(fract(r * 3.1 + .23 * sin(a * 3. + seed)) - .5) / 3.1;',
        '    float crack = max(smoothstep(.012, .002, .286 * r - star), smoothstep(.010, .002, .161 - ring) * step(.2, hash(vec2(floor(a * 1.75), floor(r * 3.1)))));',
        '    sum = over(sum, vec3(.42, .45, .46), crack * .75);',
        '  }',
        '  if (sum.a < .004) discard;',
        '  gl_FragColor = vec4(sum.rgb, sum.a);', END
      ].join('\n')
    });

    const sheer = new THREE.ShaderMaterial({
      uniforms: fogged(), fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: ['attribute vec2 spot;', 'varying vec2 vSpot;', 'varying vec3 vAt, vN;', '#include <fog_pars_vertex>', 'void main() {', '  vSpot = spot; vAt = position; vN = normal;', '  vec4 mvPosition = viewMatrix * vec4(position, 1.);', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'].join('\n'),
      fragmentShader: [
        'varying vec2 vSpot;', 'varying vec3 vAt, vN;', '#include <common>', '#include <fog_pars_fragment>', NOISE,
        'void main() {', '  vec3 eye = normalize(cameraPosition - vAt); float slant = pow(1. - abs(dot(eye, normalize(vN))), 3.);',
        '  float smear = cloud(vec2(vSpot.x * 1.5, vSpot.y * 2.) + 4.);',
        '  gl_FragColor = vec4(vec3(.36, .42, .41), .07 + .05 * smear + .45 * slant + .25 * smoothstep(.985, .995, vSpot.y));', END
      ].join('\n')
    });

    const mesh = (from, sizes, material) => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, size] of sizes) geometry.setAttribute(name, new THREE.Float32BufferAttribute(from[name], size));
      geometry.setIndex(from.index);
      const made = new THREE.Mesh(geometry, material);
      made.frustumCulled = false;
      group.add(made);
      return made;
    };
    mesh(data, [['position', 3], ['normal', 3], ['tone', 3], ['part', 1], ['place', 4]], solid);
    const count = windows.length * 4;
    Object.assign(panes, { lamp: new Float32Array(count * 4), who: new Float32Array(count * 4), more: new Float32Array(count * 2) });
    const paneMesh = mesh(panes, [['position', 3], ['spot', 2], ['right', 3], ['normal', 3], ['lamp', 4], ['who', 4], ['more', 2]], pane), { attributes } = paneMesh.geometry;
    paneMesh.renderOrder = 3;
    mesh(glass, [['position', 3], ['normal', 3], ['spot', 2]], sheer).renderOrder = 4;
    const show = window => {
      for (const name of ['lamp', 'who', 'more']) {
        for (let k = 0; k < 4; k++) attributes[name].array.set(window[name], (window.id * 4 + k) * window[name].length);
        attributes[name].needsUpdate = true;
      }
      if (window.cell) rooms.light(window.cell.id, window.lamp, Math.min(1, window.who[2]) * .8, window === open ? 1 : 0);
      shine = true;
    };
    let shine = true;

    // ---- Those behind the windows, and what goes on in the building ---------------------------
    const LIGHTS = [[1, .70, .36], [1, .82, .58], [.82, .90, 1], [.42, .60, 1]], TEAL = [.10, .62, .60];
    // What may happen without being asked for. The admin panel switches these.
    let rules = { figures: true, visitor: true, blackout: true, phone: true, assembly: true, doors: true, steps: true };
    let random = Math.random, clock = 0, next = 0, due = 0, open = null, stared = null, stare = 0, out = 0, gather = 0, feet = 0, spared = false, caught = false;
    const heard = [], notices = [];
    // lead: whether the way out opens on this player's clock. share: how many share the events.
    const company = { lead: true, share: 1, others: [], owner: true, seenBy: 0 };
    const toEye = new THREE.Vector3(), ahead = new THREE.Vector3(), eye = new THREE.Vector3();
    // How far a spot is off the middle of the picture, in radians.
    function offSpot(x, y, z, camera) {
      camera.getWorldDirection(ahead);
      toEye.set(x - camera.position.x, y - camera.position.y, z - camera.position.z).normalize();
      return Math.acos(Math.max(-1, Math.min(1, ahead.dot(toEye))));
    }
    const off = (window, camera) => offSpot(window.x, window.y + .8, window.z, camera);
    const outside = camera => Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)) + .12;
    function sees(camera, x, y, z) {
      eye.set(x - camera.position.x, y - camera.position.y, z - camera.position.z);
      const far = eye.length(), hit = trace(camera.position, eye.divideScalar(far), far - .4);
      return !hit;
    }
    const call = (kind, { x, z }, strength) => heard.push({ kind, x, z, strength });
    const pick = list => list[Math.floor(random() * list.length)];
    const plain = window => window !== open && !window.who[0] && !window.more[0] && !window.more[1] && window.cell.kind !== 'stairs' && window.cell !== rooms.cellAt(last.x, last.z, feet);

    function appear(window) {
      window.lamp = [...pick(LIGHTS), .75 + random() * .6];
      window.who[0] = 1;
      window.half = random() < .5 ? -1 : 1;
      window.who[1] = window.half * .48;
      window.who[2] = random() < .3 ? .06 : .55 + random() * .45;
      show(window);
    }
    function vanish(window) {
      window.who[0] = 0;
      window.lamp[3] = 0;
      show(window);
    }

    // Water comes into one of the rooms upstairs. That is the way on.
    const pool = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: fogged(), fog: true,
      vertexShader: ['varying vec3 vAt;', '#include <fog_pars_vertex>', 'void main() {', '  vAt = position;', '  vec4 mvPosition = viewMatrix * vec4(position, 1.);', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'].join('\n'),
      fragmentShader: [
        'uniform float time;', 'varying vec3 vAt;', '#include <common>', '#include <fog_pars_fragment>', NOISE,
        'void main() {', '  vec2 q = vAt.xz * 1.7; float w = 0.;',
        '  for (int k = 0; k < 3; k++) { q += vec2(sin(q.y * 1.9 + time * .9), cos(q.x * 1.7 - time * .7)) * .55; w += abs(sin(q.x + q.y)); }',
        '  vec3 eye = normalize(cameraPosition - vAt); float slant = pow(1. - max(0., eye.y), 3.);',
        '  vec3 col = mix(vec3(.018, .16, .17), vec3(.10, .55, .52), .75 * pow(1. - w / 3., 2.4)); col = mix(col, vec3(.22, .52, .50), slant * .6);',
        '  gl_FragColor = vec4(col, 1.);', END
      ].join('\n')
    }));
    pool.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    pool.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    pool.material.side = THREE.DoubleSide;
    pool.frustumCulled = pool.visible = false;
    pool.renderOrder = 1;
    group.add(pool);
    function flood(window) {
      open = window;
      const { cell } = window, corner = [[-2.04, .3], [2.04, .3], [2.04, 4.6], [-2.04, 4.6]];
      corner.forEach(([x, z], k) => pool.geometry.attributes.position.array.set(rooms.spot(cell.f, x, .02, z), k * 3));
      pool.geometry.attributes.position.needsUpdate = true;
      pool.visible = true;
      rooms.flood(cell);
      cell.door.locked = false;
      cell.door.want = 2.98;
      window.lamp = [...TEAL, 3.2];
      window.who = [0, 0, .42, window.who[3]];
      show(window);
      call('tide', window, 1);
    }
    function openWay(camera, far = true) {
      if (open) return open;
      const fit = windows.filter(w => w.row > 0 && w.row < 5 && ['bare', 'chair'].includes(w.cell.kind) && plain(w) && (!far || !camera || off(w, camera) > outside(camera)));
      if (!fit.length) return null;
      flood(pick(fit));
      notices.push({ text: 'A WINDOW ON FLOOR ' + (open.row + 1) + ' HAS TURNED BLUE-GREEN' });
      return open;
    }

    // Someone in the corridor. They only move while nobody is looking, and light is too much for them.
    const visitor = { on: false, s: 0, y: 0, row: 0, x: 0, z: 0, age: 0, burn: 0, breath: 0, knock: 0 };
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.2), new THREE.ShaderMaterial({
      uniforms: fogged({ burn: { value: 0 } }), fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, extensions: { derivatives: true },
      vertexShader: ['varying vec2 vP;', '#include <fog_pars_vertex>', 'void main() {', '  vP = vec2(position.x, position.y + 1.1);', '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.);', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'].join('\n'),
      fragmentShader: [
        'uniform float time, burn;', 'varying vec2 vP;', '#include <common>', '#include <fog_pars_fragment>', NOISE,
        'float joined(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }',
        'float slab(vec2 p, vec2 at, vec2 size, float r) { vec2 q = abs(p - at) - size + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }',
        'void main() {', '  vec2 p = vP; p.x += .012 * sin(time * .8 + p.y * 1.4);',
        '  float d = (length((p - vec2(.012, 1.93)) / vec2(.100, .148)) - 1.) * .100;',
        '  d = joined(d, slab(p, vec2(0., 1.72), vec2(.045, .10), .03), .05);',
        '  d = joined(d, slab(p, vec2(0., 1.25), vec2(.235, .42), .15), .09);',
        // Arms that hang a little too low.
        '  d = min(d, min(slab(p, vec2(-.245, 1.02), vec2(.042, .56), .04), slab(p, vec2(.245, 1.00), vec2(.042, .58), .04)));',
        '  d = joined(d, min(slab(p, vec2(-.095, .46), vec2(.072, .48), .05), slab(p, vec2(.095, .46), vec2(.072, .48), .05)), .05);',
        '  float soft = .004 + fwidth(p.y), gone = smoothstep(burn * 1.25 - .15, burn * 1.25, noise(p * 9.) * .6 + noise(p * 31.) * .4 + .02);',
        '  float a = smoothstep(soft, -soft, d) * (burn > .001 ? gone : 1.); if (a < .01) discard;',
        '  gl_FragColor = vec4(vec3(.016, .015, .017) + vec3(.9, .5, .2) * burn * (1. - gone) , a);', END
      ].join('\n')
    }));
    shade.visible = false;
    shade.renderOrder = 2;
    group.add(shade);
    const apart = (a, b) => { const d = (a - b) % rooms.LENGTH; return d > rooms.LENGTH / 2 ? d - rooms.LENGTH : d < -rooms.LENGTH / 2 ? d + rooms.LENGTH : d; };
    function dismiss() { visitor.on = shade.visible = false; }
    function summon(camera) {
      const mine = rooms.alongOf(last.x, last.z);
      if (visitor.on || mine === null || !camera) return false;
      const row = Math.max(0, Math.min(5, Math.floor((feet + .8) / STOREY)));
      for (let k = 0; k < 14; k++) {
        const s = mine + (random() < .5 ? -1 : 1) * (9 + random() * 13), { x, z } = rooms.along(s), y = row * STOREY;
        if (offSpot(x, y + 1.3, z, camera) < outside(camera) && sees(camera, x, y + 1.5, z)) continue;
        company.owner = true;
        Object.assign(visitor, { on: true, s, x, z, y, row, age: 0, burn: 0, breath: 2, knock: 4 });
        shade.visible = true;
        return true;
      }
      return false;
    }
    function haunt(dt, pos, camera) {
      const v = visitor, mine = rooms.alongOf(pos.x, pos.z), cell = rooms.cellAt(pos.x, pos.z, feet);
      v.age += dt;
      if (mine === null || Math.abs(feet - v.y) > 2.6 || v.age > 80) { dismiss(); return; }
      const dx = v.x - pos.x, dz = v.z - pos.z, d = Math.hypot(dx, dz), angle = offSpot(v.x, v.y + 1.3, v.z, camera);
      const seen = angle < outside(camera) - .1 && (sees(camera, v.x, v.y + 1.75, v.z) || sees(camera, v.x, v.y + 1.0, v.z));
      if (company.seenBy > clock) v.watched = true; else v.watched = false;
      if (seen && shared.torch.value && d < 11 && angle < .30 || company.burnBy > clock) {
        v.burn += dt / 1.3;
        if (v.burn >= 1) { call('gone', v, 1); dismiss(); return; }
      } else v.burn = Math.max(0, v.burn - dt * .7);
      if (!seen && !v.watched) {
        const gap = apart(mine, v.s), step = Math.min(Math.abs(gap), dt * (out > 0 ? 2.9 : 2.3));
        if (Math.abs(gap) > (cell ? .3 : .05)) { v.s += Math.sign(gap) * step; Object.assign(v, rooms.along(v.s)); }
        else if (cell && cell.door && cell.door.angle < .3 && (v.knock -= dt) < 0) { v.knock = 6 + random() * 5; call('knock', v, 1); }
      }
      if ((v.breath -= dt) < 0 && d < 10) { v.breath = 4.6; call('breath', v, 1); }
      if (!spared && !cell && d < 1.15) { caught = true; dismiss(); }
    }

    // The same one, sent after another player: here it is only shown, can be stared down, and catches.
    function attend(dt, pos, camera) {
      const v = visitor, d = Math.hypot(v.x - pos.x, v.z - pos.z), near = Math.abs(feet - v.y) < 2.6;
      const seen = near && offSpot(v.x, v.y + 1.3, v.z, camera) < outside(camera) - .1 && (sees(camera, v.x, v.y + 1.75, v.z) || sees(camera, v.x, v.y + 1.0, v.z));
      const k = 1 - Math.exp(-dt * 9);
      v.x += (v.tx - v.x) * k; v.z += (v.tz - v.z) * k;
      company.sees = seen;
      company.burns = seen && !!shared.torch.value && d < 11 && offSpot(v.x, v.y + 1.3, v.z, camera) < .30;
      if (!spared && near && !rooms.cellAt(pos.x, pos.z, feet) && d < 1.15) { caught = true; dismiss(); }
    }

    // Every one of these can be asked for by name. The answer is a line for the screen, or nothing.
    const EVENTS = {
      figures(camera) {
        const free = windows.filter(w => plain(w) && (!camera || off(w, camera) > outside(camera)));
        for (let k = 0; k < 6 && free.length; k++) appear(free.splice(Math.floor(random() * free.length), 1)[0]);
        return 'SIX MORE FIGURES';
      },
      visitor(camera) { return rooms.locate(last.x, last.z) ? summon(camera) ? 'SOMEONE IS IN THE CORRIDOR' : visitor.on ? 'ALREADY IN THE CORRIDOR' : 'NO ROOM OUT OF SIGHT' : 'ONLY INSIDE THE BUILDING'; },
      blackout() { if (out <= 0) { out = 15; call('breaker', last, 1); } return 'POWER FAILURE'; },
      phone() { const phone = rooms.phones[Math.max(0, Math.min(5, Math.floor((feet + .8) / STOREY)))]; phone.ringing = 26; phone.bell = 0; return 'TELEPHONE RINGING ON FLOOR ' + (phone.row + 1); },
      assembly() { if (gather <= 0) { gather = 7; call('breaker', last, 1); } return 'EVERY WINDOW LIT'; },
      doors(camera) {
        const near = rooms.doors.filter(d => !d.locked && Math.abs(d.y - feet) < 2 && Math.hypot(d.x - last.x, d.z - last.z) > 3 && Math.hypot(d.x - last.x, d.z - last.z) < 18 && (!camera || offSpot(d.x, d.y + 1, d.z, camera) > outside(camera) || !sees(camera, d.x, d.y + 1.2, d.z)));
        if (!near.length) return 'NO DOOR OUT OF SIGHT NEARBY';
        const door = pick(near);
        door.want = door.want ? 0 : 2.98;
        door.hurry = true;
        call('slam', door, 1);
        return 'A DOOR SLAMS';
      },
      steps() { call('overhead', last, 1); return 'STEPS OVERHEAD'; },
      way(camera) { return openWay(camera, false) ? 'THE WATER IS IN ROOM ' + open.cell.number : 'NO ROOM LEFT'; }
    };
    const fire = (name, camera) => EVENTS[name](camera);

    function update(dt, pos, budget, camera) {
      if (!group.visible) return;
      clock += dt;
      shared.time.value = clock;
      rooms.update(dt);
      // The lights go down with a stutter and come back the same way.
      out = Math.max(0, out - dt);
      const down = 15 - out, stutter = shared.steady.value ? 0 : Math.sin(clock * 47) * Math.sin(clock * 31) > .1 ? 1 : 0;
      shared.power.value = out <= 0 ? 1 : down < 1.1 ? stutter : out < .9 ? stutter : 0;
      gather = Math.max(0, gather - dt);
      shared.all.value = gather > 0 && gather < 6.6 ? 1 : 0;
      for (const window of windows) {
        if (!window.who[0]) continue;
        // They shift after whoever is in the court, clear of the bar in the middle of the window.
        const want = window.half * .48 + Math.max(-.16, Math.min(.16, ((pos.x - window.x) * window.w.rx + (pos.z - window.z) * window.w.rz) * .02));
        if (Math.abs(want - window.who[1]) > .01) { window.who[1] += (want - window.who[1]) * (1 - Math.exp(-dt * 1.5)); show(window); }
      }
      if (shine) spill(pos);
      if (!camera) return;
      const limit = outside(camera), indoors = !!rooms.locate(pos.x, pos.z);
      if (!open && clock > 75 && company.lead) openWay(camera);
      const here = windows.filter(w => w.who[0]);
      if (clock > next) {
        next = clock + (4 + random() * 6) * company.share;
        if (rules.figures && here.length < Math.min(24, 3 + clock / 12)) {
          const free = windows.filter(w => plain(w) && off(w, camera) > limit);
          if (free.length) appear(pick(free));
        }
        if (rules.figures && here.length && random() < .16) call('rap', pick(here), .8);
      }
      if (clock > due) {
        due = clock + (22 + random() * 26) * company.share;
        const may = (indoors ? ['visitor', 'visitor', 'blackout', 'phone', 'doors', 'doors', 'steps'] : ['assembly', 'steps', 'phone']).filter(name => rules[name] && !(name === 'phone' && open && random() < .6));
        if (may.length) {
          const name = pick(may);
          fire(name, camera);
          if (name === 'blackout' && rules.visitor && random() < .5) summon(camera);
        }
      }
      if (visitor.on) {
        if (company.owner) haunt(dt, pos, camera); else attend(dt, pos, camera);
        shade.position.set(visitor.x, visitor.y + 1.1, visitor.z);
        shade.rotation.y = Math.atan2(camera.position.x - visitor.x, camera.position.z - visitor.z);
        shade.material.uniforms.burn.value = visitor.burn;
      }
      for (const phone of rooms.phones) {
        if (!phone || phone.ringing <= 0) continue;
        phone.ringing -= dt;
        if ((phone.bell -= dt) < 0) { phone.bell = 3; call('ring', phone, 1); }
      }
      // Looked at for long enough, they put out the light.
      let least = .075, seen = null;
      for (const window of here) { const angle = off(window, camera); if (angle < least) { least = angle; seen = window; } }
      if (seen) { eye.set(seen.x - camera.position.x, seen.y + .8 - camera.position.y, seen.z - camera.position.z).normalize(); if (trace(camera.position, eye, 90)?.float !== seen) seen = null; }
      if (seen !== stared) { stared = seen; stare = 0; }
      else if (seen && (stare += dt) > 1.5) {
        vanish(seen);
        call('switch', seen, .8);
        stared = null;
        next = Math.min(next, clock + 1.5);
      }
    }
    // The brightest windows around light up the ground and the walls near them.
    function spill(pos) {
      shine = false;
      const lit = windows.filter(w => w.lamp[3] > 0).map(w => ({ w, much: w.lamp[3] * (.25 + w.who[2]) * (w === open ? 6 : 1) / (60 + (w.x - pos.x) ** 2 + (w.z - pos.z) ** 2 + w.y ** 2) })).sort((a, b) => b.much - a.much);
      for (let k = 0; k < LAMPS; k++) {
        const { w } = lit[k] || {}, tone = shared.lampTone.value[k];
        if (!w) { tone.set(0, 0, 0); continue; }
        shared.lampAt.value[k].set(w.x, w.y + HIGH / 2, w.z);
        shared.lampWay.value[k].set(w.w.nx, 0, w.w.nz);
        tone.set(...w.lamp).multiplyScalar(w.lamp[3] * (w === open ? 5 : 1.1 + 2.4 * w.who[2]));
      }
    }

    // How each kind of room is lit when it is lit, and whether it always is.
    const MOODS = { yellow: [[1, .84, .42, 1.1], 1], red: [[1, .13, .08, 1.3], 1], screens: [[.45, .62, 1, .30], 1], model: [[1, .80, .52, .8], 1], garden: [[.85, 1, .72, .8], .5], tiled: [[.80, .95, 1, .9], .4], stairs: [[1, .90, .74, .95], 1] };
    const START = { x: -6.6, z: 7.4, yaw: -.42 };
    function enter(seed) {
      let s = seed % 2147483647 || 1;
      random = () => (s = s * 16807 % 2147483647) / 2147483647;
      Object.assign(company, { owner: true, seenBy: 0, burnBy: 0, sees: false, burns: false });
      clock = next = stare = out = gather = feet = 0;
      due = 30;
      open = stared = null;
      caught = pool.visible = false;
      heard.length = notices.length = 0;
      dismiss();
      rooms.flood(null);
      rooms.build(random);
      for (const cell of rooms.cells) if (cell.gate) rooms.light(cell.id, [1, .83, .58, .9]);
      for (const window of windows) {
        const cell = window.cell = rooms.cells.find(c => c.w === window.w && c.row === window.row && c.col === window.col), [tone, always] = MOODS[cell.kind] || [null, 0];
        cell.window = window;
        window.lamp = tone ? random() < always ? tone.slice() : [0, 0, 0, 0] : random() < .20 ? [...pick(LIGHTS), .5 + random() * .7] : [0, 0, 0, 0];
        window.who = [0, 0, cell.kind === 'stairs' ? 1 : random() < .36 ? .3 + random() * .7 : random() * .07, 1 + random() * 40];
        window.more = [0, 0];
        show(window);
      }
      last.set(START.x, 0, START.z);
      for (const window of windows.filter(w => (w.w.i === 3 || w.w.i === 2) && plain(w)).sort(() => random() - .5).slice(0, 2)) appear(window);
      next = 6;
      group.visible = true;
      return { ...START };
    }
    function leave() { group.visible = false; heard.length = 0; }

    // ---- Shared with other players ----------------------------------------------------------
    // Everything in here that can change, as [key, value] pairs of plain data. read() lists it,
    // write() takes over one of them from someone else.
    const SHARED = {
      read(out) {
        for (const w of windows) out.push(['w' + w.id, [...w.lamp.map(v => +v.toFixed(3)), w.who[0], +w.who[2].toFixed(3), w.half || 0, w.more[0], w.more[1]]]);
        rooms.doors.forEach((d, k) => out.push(['d' + k, [d.want, d.locked ? 1 : 0]]));
        rooms.phones.forEach((p, k) => p && out.push(['p' + k, [p.ringing > 0 ? 1 : 0]]));
        rooms.pages.forEach((p, k) => out.push(['g' + k, [p.read ? 1 : 0]]));
        out.push(['o', [dark() ? 1 : 0]], ['a', [gather > 0 ? 1 : 0]], ['y', [open ? open.id : -1]]);
        return out;
      },
      write(key, value, late) {
        const k = Number(key.slice(1));
        if (key[0] === 'w' && windows[k]) {
          const w = windows[k];
          w.lamp = value.slice(0, 4);
          if (value[4] && !w.who[0]) w.who[1] = value[6] * .48;
          w.who[0] = value[4]; w.who[2] = value[5]; w.half = value[6];
          w.more = [value[7], value[8]];
          show(w);
        } else if (key[0] === 'd' && rooms.doors[k]) {
          const d = rooms.doors[k];
          d.want = value[0]; d.locked = !!value[1];
          if (late) d.hurry = true;
        } else if (key[0] === 'p' && rooms.phones[k]) { const p = rooms.phones[k]; p.ringing = value[0] ? 26 : 0; p.bell = 3; }
        else if (key[0] === 'g' && rooms.pages[k]) rooms.pages[k].read = !!value[0];
        else if (key === 'o') out = value[0] && !late ? 15 : 0;
        else if (key === 'a') gather = value[0] && !late ? 7 : 0;
        else if (key === 'y' && windows[value[0]] && (!open || open.id !== value[0])) {
          flood(windows[value[0]]);
          heard.pop();
          if (!late) notices.push({ text: 'A WINDOW ON FLOOR ' + (open.row + 1) + ' HAS TURNED BLUE-GREEN' });
        }
      }
    };
    const dark = () => out > 0;
    // The one in the corridor, for the players it was not sent to.
    function guest(value) {
      if (!value) { if (visitor.on && !company.owner) dismiss(); return; }
      const [x, y, z, burn] = value;
      if (visitor.on && company.owner) return;
      company.owner = false;
      if (!visitor.on) Object.assign(visitor, { x, z });
      Object.assign(visitor, { on: true, y, burn, tx: x, tz: z });
      shade.visible = true;
    }

    // ---- What the game asks of a place -----------------------------------------------------
    const STILL = [0, 0], spots = [], bridge = solids[0];
    const wet = (x, z) => rooms.flooded && rooms.cellAt(x, z, feet) === rooms.flooded && rooms.locate(x, z).z < 4.6;
    // The highest place to stand that is within a step of where the feet are.
    function ground(x, z) {
      spots.length = 0;
      if (!rooms.floors(x, z, spots)) {
        spots.push(mound(x, z));
        const a = x - bridge.x, b = z - bridge.z;
        if (Math.abs(a * bridge.axis[0] + b * bridge.axis[1]) < bridge.half && Math.abs(b * bridge.axis[0] - a * bridge.axis[1]) < bridge.deep) spots.push(bridge.y1);
      }
      let best = null;
      for (const y of spots) if (y <= feet + .7 && (best === null || y > best)) best = y;
      return feet = best ?? Math.min(...spots);
    }
    // Puts someone down at a spot, on the storey that has its floor at y.
    function settle(x, z, y = 0) {
      last.set(x, 0, z);
      feet = y;
      return ground(x, z);
    }
    function clear(pos, r) {
      for (let pass = 0; pass < 2; pass++) {
        for (const { x, z, y0, y1, half, deep, axis } of solids) {
          if (y0 > feet + 1.6 || y1 < feet + .38) continue;
          const a = pos.x - x, b = pos.z - z, u = a * axis[0] + b * axis[1], v = b * axis[0] - a * axis[1];
          const cu = Math.max(-half, Math.min(half, u)), cv = Math.max(-deep, Math.min(deep, v)), d = Math.hypot(u - cu, v - cv);
          if (d >= r) continue;
          let pu, pv;
          if (d > .0001) { pu = cu + (u - cu) / d * r; pv = cv + (v - cv) / d * r; } else { pu = u; pv = v < 0 ? -deep - r : deep + r; }
          pos.x = x + pu * axis[0] - pv * axis[1];
          pos.z = z + pu * axis[1] + pv * axis[0];
        }
        rooms.push(pos, r, feet);
      }
    }
    // In short steps, so that nobody ends up on the far side of a wall.
    const pace = new THREE.Vector3();
    function collide(pos, r) {
      const dx = pos.x - last.x, dz = pos.z - last.z, d = Math.hypot(dx, dz), n = d > 3 ? 0 : Math.ceil(d / .15);
      if (n) pace.copy(last); else pace.set(pos.x, 0, pos.z);
      for (let k = 0; k < n; k++) { pace.x += dx / n; pace.z += dz / n; clear(pace, r); }
      if (!n) clear(pace, r);
      pos.x = pace.x;
      pos.z = pace.z;
      last.set(pos.x, 0, pos.z);
    }
    function trace(origin, direction, range) {
      let best = range, normal = null, float = null;
      const take = (t, x, y, z, window) => { if (t > .001 && t < best) { best = t; normal = new THREE.Vector3(x, y, z); float = window || null; } };
      const up = direction.y > 0, level = direction.y ? ((up ? HEIGHT : 0) - origin.y) / direction.y : -1;
      if (level > 0 && !rooms.locate(origin.x + direction.x * level, origin.z + direction.z * level)) take(level, 0, up ? -1 : 1, 0);
      // Windows are met on whichever side of the wall one is.
      for (const w of walls) {
        const into = direction.x * w.nx + direction.z * w.nz;
        if (Math.abs(into) < 1e-6) continue;
        const t = -((origin.x - w.ax) * w.nx + (origin.z - w.az) * w.nz + (into > 0 ? .3 : 0)) / into;
        if (t <= 0 || t >= best) continue;
        const u = (origin.x + direction.x * t - w.ax) * w.rx + (origin.z + direction.z * t - w.az) * w.rz, y = origin.y + direction.y * t, side = into > 0 ? -1 : 1;
        const window = windows.find(o => o.w === w && Math.abs(o.u - u) < WIDE / 2 && y > o.y && y < o.y + HIGH);
        if (window) take(t, w.nx * side, 0, w.nz * side, window);
      }
      rooms.meet(origin, direction, best, take);
      for (const { x, z, y0, y1, half, deep, axis } of solids) {
        const a = origin.x - x, b = origin.z - z, o = [a * axis[0] + b * axis[1], origin.y - (y0 + y1) / 2, b * axis[0] - a * axis[1]];
        const d = [direction.x * axis[0] + direction.z * axis[1], direction.y, direction.z * axis[0] - direction.x * axis[1]], size = [half, (y1 - y0) / 2, deep];
        let near = -Infinity, far = Infinity, side = 0;
        for (let k = 0; k < 3; k++) {
          const inv = 1 / (d[k] || 1e-9), t0 = (-Math.sign(inv) * size[k] - o[k]) * inv, t1 = (Math.sign(inv) * size[k] - o[k]) * inv;
          if (t0 > near) { near = t0; side = k; }
          far = Math.min(far, t1);
        }
        if (near > far || near < 0) continue;
        const s = -Math.sign(d[side]);
        if (side === 1) take(near, 0, s, 0); else if (side === 0) take(near, axis[0] * s, 0, axis[1] * s); else take(near, -axis[1] * s, 0, axis[0] * s);
      }
      return normal && { distance: best, normal, water: false, float };
    }
    // A round through a window: the pane breaks and whoever was there is gone.
    function strike(window) {
      if (window === open || window.more[0]) return;
      window.more[0] = 1;
      if (window.who[0]) vanish(window); else show(window);
      call('glass', window, 1);
    }

    // What there is to do at a spot: { key, label, hint, act }.
    const PLAYER = { x: 0, z: 0, y: 0 };
    function reach(pos, yaw) {
      const cell = rooms.cellAt(pos.x, pos.z, feet), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      if (cell && cell === rooms.flooded && wet(pos.x, pos.z)) {
        const [x, , z] = rooms.spot(cell.f, 0, 0, 2.3);
        if (Math.hypot(x - pos.x, z - pos.z) < 1.5) return { key: cell, label: 'GO UNDER', hint: 'Hold E to let yourself sink', sink: { x, z } };
      }
      // Ground floor windows can be climbed through, either way.
      if (feet < .5) for (const window of windows) {
        if (window.row || window.cell.kind === 'stairs') continue;
        const { w } = window, d = (pos.x - w.ax) * w.nx + (pos.z - w.az) * w.nz, u = (pos.x - w.ax) * w.rx + (pos.z - w.az) * w.rz - window.u, into = fx * w.nx + fz * w.nz;
        const inside = d < 0;
        if (Math.abs(u) > .95 || inside && (cell !== window.cell || d < -1.35) || !inside && d > 1.15 || (inside ? into : -into) < .72) continue;
        const [x, , z] = at(w, window.u + (u < 0 ? -.5 : .5), 0, inside ? .85 : -1.05), [mx, , mz] = at(w, window.u + (u < 0 ? -.5 : .5), 0, -.1);
        return { key: window, label: inside ? 'CLIMB OUT' : 'CLIMB IN', hint: 'Hold E to climb through the window', vault: { x, z, mx, mz, sill: window.y }, act() {
          window.more[1] = 1;
          window.who[2] = Math.max(window.who[2], 1);
          if (window.who[0]) vanish(window); else show(window);
          call('sash', window, 1);
        } };
      }
      if (feet < .5 && Math.hypot(record.x - pos.x, record.z - pos.z) < 1.7 && (record.x - pos.x) * fx + (record.z - pos.z) * fz > .4) return { key: record, label: 'WIND UP GRAMOPHONE', hint: 'Hold E to change the record', music: true };
      const found = rooms.reach(pos, yaw, feet);
      if (!found) return null;
      const { what, thing } = found;
      if (what === 'door') return {
        key: thing, label: thing.locked ? 'TRY DOOR' : thing.want ? 'CLOSE DOOR' : 'OPEN DOOR', hint: 'Hold E to use the door', act() {
          if (thing.locked) {
            call('rattle', thing, 1);
            if (random() < .3) answer = { left: 1.4 + random(), door: thing };
            return 'LOCKED';
          }
          thing.want = thing.want ? 0 : 2.98;
          call(thing.want ? 'hinge' : 'latch', thing, 1);
          // Whoever was standing at the window is not there any more.
          if (thing.want && thing.cell.window?.who[0]) { vanish(thing.cell.window); call('switch', thing, 1); }
        }
      };
      if (what === 'switch') return { key: thing, label: 'LIGHT SWITCH', hint: 'Hold E to switch the lamp', act() {
        const { window } = thing.cell;
        call('switch', PLAYER, 1);
        if (!window || window === open) return;
        window.lamp = window.lamp[3] > 0 ? [0, 0, 0, 0] : MOODS[thing.cell.kind] ? MOODS[thing.cell.kind][0].slice() : [1, .80, .52, 1];
        show(window);
      } };
      if (what === 'page') return { key: thing, label: 'READ PAGE', hint: 'Hold E to read the page', act() {
        thing.read = true;
        const read = rooms.pages.filter(p => p.read).length;
        notices.push({ page: thing.text, count: read, of: rooms.pages.length });
      } };
      return { key: thing, label: thing.ringing > 0 ? 'ANSWER PHONE' : 'PICK UP PHONE', hint: 'Hold E to pick up the telephone', act() {
        const rang = thing.ringing > 0;
        thing.ringing = 0;
        call(rang ? 'voice' : 'hook', thing, 1);
        if (rang) openWay(null, false);
        return rang && open ? 'VOICE // "ROOM ' + open.cell.number + '. THE WATER IS ALREADY IN."' : 'THE LINE IS DEAD';
      } };
    }
    // Now and then something answers from behind a locked door.
    let answer = null;
    function reply(dt) {
      if (answer && (answer.left -= dt) < 0) { call('knock', answer.door, 1); answer = null; }
    }

    // The beam of the hand lamp follows the eye.
    function reflect(renderer, scene, camera) {
      camera.getWorldPosition(shared.torchAt.value);
      camera.getWorldDirection(shared.torchWay.value);
    }
    function mood(x, y, z) {
      const place = rooms.locate(x, z), power = shared.power.value;
      if (!place) return { name: 'court', red: 0, density: .0062, stray: [1, 1, 1], light: [.50, .49, .52].map(v => v * (.6 + .4 * power)) };
      const cell = rooms.cellAt(x, z, y - 1.4), lamp = cell ? cell.window ? cell.window.lamp : [1, .83, .58, .9] : [1, .83, .58, .75];
      return { name: 'court', red: 0, density: .0070, stray: [.34, .33, .33], light: [0, 1, 2].map(k => .07 + lamp[k] * lamp[3] * .52 * power + (cell ? .05 : 0)) };
    }

    return {
      footing(x, z, height) { const own = feet; feet = height; try { return ground(x, z); } finally { feet = own; } },
      group, enter, leave, reflect, ground, collide, trace, strike, settle, mood, reach, heard, notices, windows, rooms, visitor, fire,
      update(dt, pos, budget, camera) { if (!group.visible) return; PLAYER.x = pos.x; PLAYER.z = pos.z; reply(dt); update(dt, pos, budget, camera); },
      ready: () => true, bottom: mound, level: (x, z) => wet(x, z) ? rooms.flooded.f.y + .02 : -99, depth: (x, z) => wet(x, z) ? rooms.SINK : 0,
      flow: () => STILL, drench: () => 0, roar: () => 0, swims: () => false,
      slideNear: () => null, denNear: () => null, shaftNear: () => null, whirlAt: () => null, findHall: () => null, conjure: () => false,
      ripple() {}, stir() {}, watch() {}, openDrain() {}, torch(on) { shared.torch.value = on ? 1 : 0; }, steady(on) { shared.steady.value = on ? 1 : 0; },
      nextRoom: () => rooms.next(), indoors: (x, z) => !!rooms.locate(x, z), record, start: START,
      company, shared: SHARED, guest, dismiss,
      get clock() { return clock; }, set clock(time) { const by = time - clock; clock = time; next += by; due += by; },
      get way() { return open; }, get feet() { return feet; }, set rules(value) { rules = value; }, set spared(value) { spared = value; },
      // True once after the visitor has got hold of someone.
      seized() { const was = caught; caught = false; return was; },
      waterLevel: -99, pending: 0
    };
  }

  window.Courtyard = { create };
})();
