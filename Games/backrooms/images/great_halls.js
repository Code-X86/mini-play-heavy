// The great halls of the Poolrooms: rooms of two by two grid blocks with upper floors and stairs.
// Everything standing in them is a solid with a plan outline, an underside and a top. The mesh,
// collisions, bullets and the baked light all ask the same solids, so one can walk on a gallery
// and underneath it. Layouts are written in metres around the middle of the hall (u, v) and are
// turned by quarter turns when they are placed.
(function () {
  'use strict';

  const CELL = 1.2, N = 16, SPAN = CELL * N, SIZE = 2, M = N * SIZE, HALF = 18.6, MID = 19.8;
  const WATER = -0.15, CLIMB = 0.7, TALL = 1.75, TAU = Math.PI * 2;
  const KINDS = ['terraces', 'falls', 'helix', 'playground', 'piers', 'lounge'];
  const mix = (a, b, k) => a + (b - a) * k;
  const mod = (a, b) => ((a % b) + b) % b;
  const swing = a => mod(a + Math.PI, TAU) - Math.PI;

  // ---------------------------------------------------------------- where they are
  // The grid is divided into squares of three by three blocks. The one around the first hall has no
  // great hall, the eight around it always have one, and further out more than half of them do.
  function finder(hash) {
    const known = new Map();
    const square = (mx, mz) => {
      const key = mx + ',' + mz;
      if (known.has(key)) return known.get(key);
      const near = Math.max(Math.abs(mx), Math.abs(mz));
      let found = null;
      if (near && (near === 1 || hash(mx, mz, 80) < .62)) {
        const place = (m, salt) => near === 1 && m ? (m > 0 ? 0 : 1) : hash(mx, mz, salt) < .5 ? 0 : 1;
        let k = Math.floor(hash(mx, mz, 83) * KINDS.length);
        if (near === 1) {
          // One of each kind around the first hall, in a different order on every floor.
          const mine = hash(mx, mz, 84);
          let rank = 0;
          for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && hash(i, j, 84) < mine) rank++;
          if (rank < KINDS.length) k = rank;
        }
        found = { cx: mx * 3 - 1 + place(mx, 81), cz: mz * 3 - 1 + place(mz, 82), kind: KINDS[k] };
      }
      known.set(key, found);
      return found;
    };
    const at = (cx, cz) => {
      const spot = square(Math.floor((cx + 1) / 3), Math.floor((cz + 1) / 3));
      return spot && cx >= spot.cx && cx < spot.cx + SIZE && cz >= spot.cz && cz < spot.cz + SIZE ? spot : null;
    };
    // Halls that have come in place of others, by the blocks they cover.
    const later = new Map();
    const cover = (spot, on) => {
      for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
        const key = (spot.cx + i) + ',' + (spot.cz + j);
        if (on) later.set(key, spot); else later.delete(key);
      }
    };
    return { at: (cx, cz) => later.get(cx + ',' + cz) || at(cx, cz), cover, clear: () => { known.clear(); later.clear(); } };
  }

  // ---------------------------------------------------------------- outlines
  const square = a => HALF / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
  // A closed curve around a point, given as radius over angle and kept as a table.
  function star(radius) {
    const count = 1440, r = new Float32Array(count + 1), k = new Float32Array(count + 1);
    for (let i = 0; i <= count; i++) r[i] = radius(i / count * TAU);
    r[count] = r[0];
    for (let i = 0; i <= count; i++) {
      const slope = (r[(i + 1) % count] - r[(i + count - 1) % count]) / (2 * TAU / count);
      k[i] = slope;
    }
    const read = (table, a) => { const t = mod(a, TAU) / TAU * count, i = Math.floor(t) % count; return mix(table[i], table[i + 1], t - Math.floor(t)); };
    const curve = a => read(r, a);
    curve.slope = a => read(k, a);
    return curve;
  }
  // Direction straight out of such a curve.
  function outOf(curve, a, r = curve(a)) {
    const c = Math.cos(a), s = Math.sin(a), k = curve.slope(a), nu = r * c + k * s, nv = r * s - k * c, l = Math.hypot(nu, nv);
    return [nu / l, nv / l];
  }
  const lean = (curve, a, r) => 1 / Math.hypot(1, curve.slope(a) / Math.max(1, r));

  function rectangle(u0, v0, u1, v1, r = 0) {
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, hu = (u1 - u0) / 2 - r, hv = (v1 - v0) / 2 - r;
    return (u, v) => {
      const a = Math.abs(u - cu) - hu, b = Math.abs(v - cv) - hv;
      return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r;
    };
  }

  // ---------------------------------------------------------------- questions about a hall
  const topOf = (body, u, v) => body.rise ? body.rise(u, v) : body.top;
  const lowOf = (body, u, v) => body.sink ? body.sink(u, v) : body.low;
  const inU = (G, x, z) => (x - G.x) * G.c - (z - G.z) * G.s, inV = (G, x, z) => (x - G.x) * G.s + (z - G.z) * G.c;
  const outX = (G, u, v) => G.x + u * G.c + v * G.s, outZ = (G, u, v) => G.z - u * G.s + v * G.c;
  function around(G, x, z) {
    const i = Math.min(M - 1, Math.max(0, Math.floor((x - G.x0) / CELL))), j = Math.min(M - 1, Math.max(0, Math.floor((z - G.z0) / CELL)));
    return G.cells[j * M + i];
  }

  // Whether something solid is at a point.
  function inside(G, x, y, z) {
    const list = around(G, x, z);
    if (!list.length) return false;
    const u = inU(G, x, z), v = inV(G, x, z);
    for (const body of list) {
      if (body.open) { if (body.f(u, v) < 0 && y > body.low && y < body.top && !body.open(u, y, v)) return true; continue; }
      if (body.rise || body.sink) { if (body.f(u, v) < 0 && y < topOf(body, u, v) && y > lowOf(body, u, v)) return true; continue; }
      if (y < body.top && y > body.low && body.f(u, v) < 0) return true;
    }
    return false;
  }
  // The highest surface no higher than the limit.
  function ground(G, x, z, base, limit) {
    const u = inU(G, x, z), v = inV(G, x, z);
    let best = base;
    for (const body of around(G, x, z)) {
      if (body.open || body.f(u, v) >= 0) continue;
      const top = topOf(body, u, v);
      if (top <= limit && top > best) best = top;
    }
    return best;
  }
  // What the hall stands on at a spot: everything solid from the bed up without a gap.
  function bottom(G, x, z, base) {
    const list = around(G, x, z);
    if (!list.length) return base;
    const u = inU(G, x, z), v = inV(G, x, z);
    let y = base;
    for (let pass = 0; pass < 3; pass++) {
      const before = y;
      for (const body of list) {
        if (body.f(u, v) >= 0) continue;
        if (body.open) { if (!body.open(u, y + .05, v)) y = Math.max(y, body.top); continue; }
        if (lowOf(body, u, v) <= y + .01) y = Math.max(y, topOf(body, u, v));
      }
      if (y === before) break;
    }
    return y;
  }
  // The nearest open spot to a point that lies just inside something.
  function clear(G, x, y, z) {
    let u = inU(G, x, z), v = inV(G, x, z);
    for (const body of around(G, x, z)) {
      const d = body.f(u, v);
      if (d > .035 || d < -1.2 || y > topOf(body, u, v) || y < lowOf(body, u, v) || body.open && body.open(u, y, v)) continue;
      const h = .02, gu = body.f(u + h, v) - body.f(u - h, v), gv = body.f(u, v + h) - body.f(u, v - h), l = Math.hypot(gu, gv);
      if (l < .001) continue;
      u += gu / l * (.06 - d);
      v += gv / l * (.06 - d);
    }
    return [outX(G, u, v), outZ(G, u, v)];
  }
  // Keeps someone of radius r, standing at the given height, out of everything too high to step on.
  function push(G, pos, r, foot, reach) {
    let u = inU(G, pos.x, pos.z), v = inV(G, pos.x, pos.z), moved = false;
    for (const body of around(G, pos.x, pos.z)) {
      const f = body.gap ? (a, b) => body.gap(a, b, foot) : body.f, d = f(u, v);
      if (d >= r) continue;
      const h = .02, gu = f(u + h, v) - f(u - h, v), gv = f(u, v + h) - f(u, v - h), l = Math.hypot(gu, gv);
      if (l < .001) continue;
      if (!body.gap) {
        const back = Math.max(0, d + .05), qu = u - gu / l * back, qv = v - gv / l * back;
        if (topOf(body, qu, qv) <= foot + reach || lowOf(body, qu, qv) >= foot + TALL) continue;
      }
      u += gu / l * (r - d);
      v += gv / l * (r - d);
      moved = true;
    }
    if (moved) { pos.x = outX(G, u, v); pos.z = outZ(G, u, v); }
  }

  // ---------------------------------------------------------------- building parts
  // Each adds a solid to the hall and leaves behind how it is drawn.
  function parts(G) {
    const solid = body => { G.bodies.push(body); return body; };
    const draw = make => G.draws.push(make);
    const { paint } = G;

    // Points along a rectangle with rounded corners, with their normals and the distance run.
    function outline(u0, v0, u1, v1, r) {
      const list = [];
      let run = 0;
      const put = (u, v, nu, nv) => {
        const last = list[list.length - 1];
        if (last) run += Math.hypot(u - last[0], v - last[1]);
        list.push([u, v, nu, nv, run]);
      };
      const corners = [[u1, v0, 1, -1], [u1, v1, 1, 1], [u0, v1, -1, 1], [u0, v0, -1, -1]], normals = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      const sides = [];
      for (let k = 0; k < 4; k++) {
        const [au, av, asu, asv] = corners[k], [bu, bv, bsu, bsv] = corners[(k + 1) % 4], [nu, nv] = normals[k];
        const from = [au - (nu ? 0 : asu * r), av - (nv ? 0 : asv * r)], to = [bu - (nu ? 0 : bsu * r), bv - (nv ? 0 : bsv * r)];
        const start = list.length, parts = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / CELL));
        for (let i = 0; i <= parts; i++) put(mix(from[0], to[0], i / parts), mix(from[1], to[1], i / parts), nu, nv);
        if (r) {
          const cu = bu - bsu * r, cv = bv - bsv * r, a0 = Math.atan2(nv, nu);
          for (let i = 1; i < 7; i++) { const a = a0 + i / 7 * Math.PI / 2; put(cu + Math.cos(a) * r, cv + Math.sin(a) * r, Math.cos(a), Math.sin(a)); }
          const next = normals[(k + 1) % 4];
          put(cu + next[0] * r, cv + next[1] * r, next[0], next[1]);
        }
        sides.push([start, list.length - 1]);
      }
      return { list, sides };
    }
    const rows = height => Math.max(1, Math.round(height / CELL));

    // A block. r rounds its upright edges.
    function box(u0, v0, u1, v1, low, top, { r = 0, wall = paint.wall, floor = paint.floor, roof = paint.wall, body = {} } = {}) {
      draw(function* (m) {
        const { list, sides } = outline(u0, v0, u1, v1, r), from = Math.max(low, G.bed), count = rows(top - from);
        m.use(wall);
        for (const [a, b] of sides) yield* m.patch(count, b - a, (i, k) => {
          const [u, v, nu, nv, run] = list[a + Math.round(k * (b - a))], y = mix(from, top, i);
          return [u, y, v, nu, 0, nv, r ? run : nu ? v : u, y];
        });
        for (const [y, up] of [[top, 1], [low, -1]]) {
          if (y >= G.roof - .01 || y < G.bed) continue;
          m.use(up > 0 ? floor : roof);
          const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, hu = (u1 - u0) / 2, hv = (v1 - v0) / 2;
          yield* m.patch(Math.max(r ? 4 : 1, Math.ceil(hu * 2 / CELL)), Math.max(r ? 4 : 1, Math.ceil(hv * 2 / CELL)), (i, k) => {
            let u = mix(-hu, hu, i), v = mix(-hv, hv, k);
            const a = Math.abs(u) - hu + r, b = Math.abs(v) - hv + r;
            if (a > 0 && b > 0) {
              const squeeze = Math.max(a, b) / Math.hypot(a, b);
              u = Math.sign(u) * (hu - r + a * squeeze);
              v = Math.sign(v) * (hv - r + b * squeeze);
            }
            return [cu + u, y, cv + v, 0, up, 0, cu + u, cv + v];
          });
        }
      });
      return solid(Object.assign({ f: rectangle(u0, v0, u1, v1, r), low, top }, body));
    }

    // A round post or pillar.
    function post(u, v, r, low, top, tone = paint.wall) {
      const count = r > 2 ? 56 : r > .8 ? 32 : 22, round = Math.round(TAU * r / .15) * .15;
      draw(function* (m) {
        m.use(tone);
        const from = Math.max(low, G.bed);
        yield* m.patch(rows(top - from), count, (i, k) => {
          const a = k * TAU, c = Math.cos(a), s = Math.sin(a), y = mix(from, top, i);
          return [u + c * r, y, v + s * r, c, 0, s, k * round, y];
        });
        if (top < G.roof - .01) {
          m.use(paint.floor);
          yield* m.patch(Math.max(1, Math.round(r / 1.2)), count, (i, k) => { const a = k * TAU, d = r * i; return [u + Math.cos(a) * d, top, v + Math.sin(a) * d, 0, 1, 0, u + Math.cos(a) * d, v + Math.sin(a) * d]; });
        }
      });
      return solid({ f: (a, b) => Math.hypot(a - u, b - v) - r, low, top });
    }

    // A floor between two curves around (u0, v0), over all angles or some. inner may be 0.
    // nose: the edge is rounded over this distance.
    function ring({ u0 = 0, v0 = 0, inner = null, outer = null, from = 0, to = TAU, low, top, nose = 0, floor = paint.floor, wall = paint.wall, under = paint.roof || paint.wall, lip = true }) {
      const whole = to - from > TAU - .001, middle = (from + to) / 2, wide = (to - from) / 2;
      const f = (u, v) => {
        const du = u - u0, dv = v - v0, r = Math.hypot(du, dv), a = Math.atan2(dv, du);
        let d = -1e3;
        if (inner) d = (inner(a) - r) * lean(inner, a, r);
        if (outer) d = Math.max(d, (r - outer(a)) * lean(outer, a, r));
        if (!whole) d = Math.max(d, (Math.abs(swing(a - middle)) - wide) * r);
        return d;
      };
      draw(function* (m) {
        const count = Math.max(3, Math.ceil((to - from) / TAU * 132)), edge = outer || square, at = k => mix(from, to, k), reach = nose;
        const near = a => inner ? inner(a) : 0;
        let deep = 1;
        for (let k = 0; k < 24; k++) deep = Math.max(deep, edge(at(k / 24)) - near(at(k / 24)));
        const across = Math.max(2, Math.ceil(deep / 1.7));
        for (const [y, up] of [[top, 1], [low, -1]]) {
          if (y < G.bed) continue;
          m.use(up > 0 ? floor : under);
          yield* m.patch(across, count, (i, k) => {
            const a = at(k), r = mix(near(a) + (inner && lip ? reach : 0), edge(a) - (outer ? reach : 0), i), u = u0 + Math.cos(a) * r, v = v0 + Math.sin(a) * r;
            return [u, y, v, 0, up, 0, u, v];
          });
        }
        const base = Math.max(low, G.bed), high = top - base;
        for (const [curve, sign] of [[lip && inner, -1], [outer, 1]]) {
          if (!curve) continue;
          // Down over the rounded edge: [back from the curve, height, how far the normal points up].
          const line = [];
          if (nose) for (let k = 0; k <= 4; k++) { const t = k / 4 * Math.PI / 2; line.push([nose * (1 - Math.sin(t)), top - nose * (1 - Math.cos(t)), Math.cos(t)]); }
          else line.push([0, top, 0]);
          const hang = low >= G.bed && nose ? nose : 0, steps = Math.max(1, Math.round((high - nose - hang) / 1.2));
          for (let k = 1; k <= steps; k++) line.push([0, mix(top - nose, base + hang, k / steps), 0]);
          if (hang) for (let k = 1; k <= 4; k++) { const t = k / 4 * Math.PI / 2; line.push([nose * (1 - Math.cos(t)), base + nose * (1 - Math.sin(t)), -Math.sin(t)]); }
          m.use(wall);
          yield* m.patch(line.length - 1, count, (i, k) => {
            const a = at(k), [back, y, tip] = line[Math.round(i * (line.length - 1))], r = curve(a) - sign * back, [nu, nv] = outOf(curve, a, r), flat = Math.sqrt(Math.max(0, 1 - tip * tip)) * sign;
            return [u0 + Math.cos(a) * r, y, v0 + Math.sin(a) * r, nu * flat, tip, nv * flat, a * curve(middle), y];
          });
        }
        if (!whole) for (const [a, sign] of [[from, -1], [to, 1]]) {
          const c = Math.cos(a), s = Math.sin(a);
          m.use(wall);
          yield* m.patch(1, across, (i, k) => { const r = mix(near(a), edge(a), k); return [u0 + c * r, mix(base, top, i), v0 + s * r, -s * sign, 0, c * sign, r, mix(base, top, i)]; });
        }
      });
      return solid({ f, low, top });
    }

    // Stairs along a line or a curve. place(t, s) gives the spot t metres up the way and s metres
    // to the side; where(u, v) is its inverse. thick: open below, with a sloping underside.
    function flight({ place, where, wide, count, rise, run, y0, low = y0, thick = 0, floor = paint.floor, wall = paint.wall, sweep = 1 }) {
      const long = count * run, half = wide / 2;
      const step = t => Math.min(count - 1, Math.max(0, Math.floor(t / run)));
      const under = t => thick ? Math.max(low, y0 + t / run * rise - thick) : low;
      draw(function* (m) {
        const across = Math.max(1, Math.round(wide / 1.1));
        const way = (t, s) => { const [a, b] = place(t - .01, s), [c, d] = place(t + .01, s), l = Math.hypot(c - a, d - b); return [(c - a) / l, (d - b) / l]; };
        for (let k = 0; k < count; k++) {
          const y = y0 + (k + 1) * rise, t0 = k * run, t1 = t0 + run;
          m.use(floor);
          yield* m.patch(sweep, across, (i, j) => { const s = mix(-half, half, j), [u, v] = place(mix(t0, t1, i), s); return [u, y, v, 0, 1, 0, mix(t0, t1, i), s]; });
          m.use(wall);
          yield* m.patch(1, across, (i, j) => { const s = mix(-half, half, j), [u, v] = place(t0, s), [a, b] = way(t0, s), h = mix(y - rise, y, i); return [u, h, v, -a, 0, -b, s, h]; });
          for (const side of [-1, 1]) {
            const base = t => Math.max(G.bed, under(t));
            yield* m.patch(Math.max(1, Math.round((y - base(t0)) / 1.5)), sweep, (i, j) => {
              const t = mix(t0, t1, j), [u, v] = place(t, side * half), [e, g] = place(t, side * (half - .1)), l = Math.hypot(u - e, v - g), h = mix(base(t), y, i);
              return [u, h, v, (u - e) / l, 0, (v - g) / l, t, h];
            });
          }
        }
        if (thick) {
          m.use(wall);
          const parts = Math.max(4, Math.ceil(long / 1.2)), tip = Math.hypot(rise, run);
          yield* m.patch(parts, across, (i, j) => { const t = i * long, s = mix(-half, half, j), [u, v] = place(t, s), [a, b] = way(t, s); return [u, under(t), v, a * rise / tip, -run / tip, b * rise / tip, t, s]; });
        }
        // The back of a flight that ends in the open.
        m.use(wall);
        const y = y0 + count * rise;
        yield* m.patch(Math.max(1, Math.round((y - Math.max(G.bed, under(long))) / 1.3)), across, (i, j) => { const s = mix(-half, half, j), [u, v] = place(long, s), [a, b] = way(long, s), h = mix(Math.max(G.bed, under(long)), y, i); return [u, h, v, a, 0, b, s, h]; });
      });
      const body = {
        f: (u, v) => { const [t, s] = where(u, v); return Math.max(Math.abs(s) - half, -t, t - long); },
        rise: (u, v) => y0 + (step(where(u, v)[0]) + 1) * rise, low
      };
      if (thick) body.sink = (u, v) => under(Math.min(long, Math.max(0, where(u, v)[0])));
      body.at = (t, s) => { const [u, v] = place(t, s); return [u, y0 + Math.min(count, Math.max(0, t / run)) * rise, v]; };
      body.long = long;
      return solid(body);
    }
    // Straight up along +u (0), +v (1), -u (2) or -v (3), from the middle of the first step.
    function straight(u0, v0, way, options) {
      const du = [1, 0, -1, 0][way], dv = [0, 1, 0, -1][way];
      return flight(Object.assign({ place: (t, s) => [u0 + du * t - dv * s, v0 + dv * t + du * s], where: (u, v) => [(u - u0) * du + (v - v0) * dv, (v - v0) * du - (u - u0) * dv] }, options));
    }
    // Around a point. The way is measured along the middle radius, which may change with the angle.
    function winding(from, way, radius, options) {
      const mean = options.mean, r = typeof radius === 'function' ? radius : () => radius, long = options.count * options.run;
      return flight(Object.assign({
        sweep: 2,
        place: (t, s) => { const a = from + way * t / mean, d = r(a) + s; return [Math.cos(a) * d, Math.sin(a) * d]; },
        where: (u, v) => {
          const a = Math.atan2(v, u), middle = from + way * long / 2 / mean;
          return [long / 2 + swing(a - middle) * way * mean, Math.hypot(u, v) - r(a)];
        }
      }, options));
    }

    // A wall with arched openings, along a line or a curve. place(s, d) gives the spot at s along the
    // wall and d metres to its outer side. An opening: { s, hw, floor, spring, rise, deep }; deep makes it
    // a niche in the inner face. k converts s into metres.
    function arcade({ place, where, normal, from, to, closed = false, k = () => 1, thick, bands, low, top, wall = paint.wall, inner = paint.niche || paint.wall }) {
      const half = thick / 2, all = bands.flatMap(band => band.openings);
      for (const o of all) o.k = k(o.s);
      const off = (s, o) => (closed ? swing(s - o.s) : s - o.s) * o.k;
      const arch = (o, d) => o.floor + o.spring + o.rise * Math.sqrt(Math.max(0, 1 - d * d / (o.hw * o.hw)));
      const f = (u, v) => { const [s, d] = where(u, v); return Math.max(Math.abs(d) - half, closed ? -9 : Math.max(from - s, s - to)); };
      draw(function* (m) {
        for (const { low: yb, high: yt, openings } of bands) {
          const list = openings.slice().sort((a, b) => a.s - b.s), begin = closed ? list[0].s - list[0].hw / list[0].k : from, end = closed ? begin + TAU : to;
          const face = function* (s0, s1, y0, y1, count, sign) {
            m.use(wall);
            yield* m.patch(Math.max(1, Math.round((mix(y1(0), y1(1), .5) - y0) / 1.3)), count, (i, j) => {
              const s = mix(s0, s1, j), [u, v] = place(s, sign * half), [nu, nv] = normal(s), y = mix(y0, y1(j), i);
              return [u, y, v, nu * sign, 0, nv * sign, s * k((begin + end) / 2), y];
            });
          };
          let at = begin;
          for (let n = 0; n <= list.length; n++) {
            const o = list[n], stop = o ? o.s - o.hw / o.k : end;
            if (stop - at > .001) {
              const count = Math.max(1, Math.ceil((stop - at) * k(at) / 1.1));
              for (const sign of [-1, 1]) yield* face(at, stop, yb, () => yt, count, sign);
            }
            if (!o) break;
            at = o.s + o.hw / o.k;
            const bow = j => -Math.cos(j * Math.PI) * o.hw, spot = d => o.s + d / o.k, mouth = o.deep ? -half + o.deep : half;
            for (const sign of o.deep ? [-1] : [-1, 1]) {
              m.use(wall);
              yield* m.patch(2, 14, (i, j) => { const d = bow(j), s = spot(d), [u, v] = place(s, sign * half), [nu, nv] = normal(s), y = mix(arch(o, d), yt, i); return [u, y, v, nu * sign, 0, nv * sign, s * k((begin + end) / 2), y]; });
              if (o.floor > yb + .01) yield* face(spot(-o.hw), spot(o.hw), yb, () => o.floor, 3, sign);
            }
            if (o.deep) yield* face(spot(-o.hw), spot(o.hw), yb, () => yt, 3, 1);
            // Around the inside of the opening.
            const line = [];
            for (let i = 0; i < 3; i++) line.push([-o.hw, o.floor + o.spring * i / 3, 1, 0]);
            for (let i = 0; i <= 14; i++) { const t = Math.PI * (1 - i / 14), c = Math.cos(t), s = Math.sin(t), l = Math.hypot(c / o.hw, s / o.rise); line.push([c * o.hw, o.floor + o.spring + s * o.rise, -c / o.hw / l, -s / o.rise / l]); }
            for (let i = 2; i >= 0; i--) line.push([o.hw, o.floor + o.spring * i / 3, -1, 0]);
            let run = 0;
            const runs = line.map((p, i) => i ? run += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0);
            m.use(inner);
            yield* m.patch(1, line.length - 1, (i, j) => {
              const q = Math.round(j * (line.length - 1)), [d, y, nd, ny] = line[q], s = spot(d), out = mix(-half, mouth, i), [u, v] = place(s, out), [e, g] = place(s + .01 / o.k, out), l = Math.hypot(e - u, g - v);
              return [u, y, v, (e - u) / l * nd, ny, (g - v) / l * nd, runs[q], out];
            });
            if (o.deep) {
              yield* m.patch(4, 10, (i, j) => { const d = bow(j), s = spot(d), [u, v] = place(s, mouth), [nu, nv] = normal(s), y = mix(o.floor, arch(o, d), i); return [u, y, v, -nu, 0, -nv, d, y]; });
              yield* m.patch(1, 3, (i, j) => { const s = spot(mix(-o.hw, o.hw, j)), [u, v] = place(s, mix(-half, mouth, i)); return [u, o.floor, v, 0, 1, 0, u, v]; });
            }
          }
        }
        if (!closed) for (const [s, sign] of [[from, -1], [to, 1]]) {
          m.use(wall);
          yield* m.patch(rows(top - Math.max(low, G.bed)), 1, (i, j) => { const [u, v] = place(s, mix(-half, half, j)), [e, g] = place(s + .01, 0), [c, d] = place(s, 0), l = Math.hypot(e - c, g - d), y = mix(Math.max(low, G.bed), top, i); return [u, y, v, (e - c) / l * sign, 0, (g - d) / l * sign, mix(-half, half, j), y]; });
        }
      });
      return solid({
        f, low, top,
        open(u, y, v) {
          const [s, d] = where(u, v);
          return all.some(o => y > o.floor - .001 && Math.abs(off(s, o)) < o.hw && y < arch(o, off(s, o)) && (!o.deep || d < -half + o.deep));
        },
        gap(u, v, foot) {
          const [s] = where(u, v);
          if (foot > top - .1) return 9;
          let free = -9;
          for (const o of all) if (!o.deep && Math.abs(foot - o.floor) < .75) free = Math.max(free, o.hw - Math.abs(off(s, o)));
          return Math.max(f(u, v), free);
        }
      });
    }
    return { solid, draw, box, post, ring, flight, straight, winding, arcade };
  }

  // ---------------------------------------------------------------- the halls
  const WHITE = [.845, .875, .845];
  const tile = (tone, su = 1, sv = su) => ({ tone, su, sv });

  // Galleries on three levels around a free-form pool, behind walls full of arches.
  function terraces(G, roll) {
    G.roof = 14.4;
    G.bed = -2.4;
    G.density = .0135;
    G.haze = [.58, 1.02, .78, .46];
    G.paint = { floor: tile([.74, .86, .79]), wall: tile([.56, .74, .645]), roof: tile([.62, .78, .69]) };
    const { ring, winding, arcade } = parts(G), p = [0, 1, 2, 3, 4, 5].map(() => roll() * TAU), L = 4.5;
    const wallAt = star(a => 13.75 / (Math.cos(a) ** 4 + Math.sin(a) ** 4) ** .25 + .42 * Math.sin(3 * a + p[0]));
    const half = .32;
    // Little of the daylight gets behind the arches.
    G.dim = (u, v) => { const k = Math.min(1, Math.max(0, (Math.hypot(u, v) - wallAt(Math.atan2(v, u))) / .6 + .5)); return 1 - .86 * k; };
    // Two flights against the wall: one up from the pool, one further round to the top.
    const start = Math.floor(roll() * 4) * Math.PI / 2 - .30, way = 1, count = 25, rise = L / count, run = .31, mean = 12.3, wide = 2, turn = count * run / mean;
    const second = start + Math.PI + .1;
    const hump = (a, middle, reach) => { const d = Math.abs(swing(a - middle)); return d < reach ? 1 : d < reach + .5 ? .5 + .5 * Math.cos((d - reach) / .5 * Math.PI) : 0; };
    // Where a flight arrives, the balcony is wider than the flight.
    const landing = (a, end) => 2.5 * hump(a, end + .06, .16);
    const edge1 = star(a => wallAt(a) - half - Math.max(1.15, landing(a, start + turn), 2.0 + 1.1 * Math.sin(2 * a + p[1]) + .6 * Math.sin(5 * a + p[2])) * (1 - hump(a, second + turn / 2, turn / 2 + .15)) - 4.3 * hump(a, second + turn / 2, turn / 2 + .15));
    const edge2 = star(a => wallAt(a) - half - Math.max(1.15, landing(a, second + turn), 1.7 + 1.0 * Math.sin(3 * a + p[3]) + .5 * Math.sin(4 * a + p[4])));
    const pool = star(a => Math.min(wallAt(a) - 4.3, 8.7 + 1.5 * Math.sin(2 * a + p[5]) + .9 * Math.sin(3 * a + p[1])));
    const shelf = star(a => pool(a) - 1.35);
    ring({ inner: pool, low: -9, top: 0, nose: .07 });
    ring({ inner: shelf, outer: pool, low: -9, top: -.6 });
    // An island, with a step around it.
    const ia = roll() * TAU, iu = Math.cos(ia) * 2.2, iv = Math.sin(ia) * 2.2, isle = star(a => 1.9 + .35 * Math.sin(2 * a + p[2]) + .2 * Math.sin(3 * a + p[3])), step = star(a => isle(a) + .8);
    ring({ u0: iu, v0: iv, outer: isle, low: -9, top: 0, nose: .07 });
    ring({ u0: iu, v0: iv, inner: isle, outer: step, low: -9, top: -.6, lip: false });
    const inWall = star(a => wallAt(a) - half);
    ring({ inner: inWall, low: L - .8, top: L, lip: false });
    ring({ inner: inWall, low: 2 * L - .8, top: 2 * L, lip: false });
    // Balconies stop where a flight comes up through them.
    ring({ inner: edge1, outer: wallAt, from: start + turn, to: start + TAU, low: L - .8, top: L, nose: .22 });
    ring({ inner: edge2, outer: wallAt, from: second + turn, to: second + TAU, low: 2 * L - .8, top: 2 * L, nose: .22 });
    const beside = a => wallAt(a) - half - wide / 2;
    const flights = [winding(start, way, beside, { mean, wide, count, rise, run, y0: 0 }), winding(second, way, beside, { mean, wide, count, rise, run, y0: L })];
    const openings = (level, count, shift, sizes) => {
      const list = [];
      for (let k = 0; k < count; k++) {
        const s = shift + (k + (roll() - .5) * .22) / count * TAU, hw = mix(...sizes, roll());
        list.push({ s, hw, floor: level * L, spring: (level === 2 ? 2.2 : 1.75) + roll() * .25, rise: Math.min(1.5, hw * 1.02) });
      }
      return list;
    };
    arcade({
      thick: half * 2, closed: true, from: 0, to: TAU, low: -9, top: G.roof, k: a => wallAt(a),
      place: (a, d) => { const r = wallAt(a) + d; return [Math.cos(a) * r, Math.sin(a) * r]; },
      where: (u, v) => { const a = Math.atan2(v, u), r = Math.hypot(u, v); return [a, (r - wallAt(a)) * lean(wallAt, a, r)]; },
      normal: a => outOf(wallAt, a),
      bands: [
        { low: -.05, high: L - .4, openings: openings(0, 13, p[3], [1.0, 1.42]) },
        { low: L - .4, high: 2 * L - .4, openings: openings(1, 14, p[4], [.9, 1.35]) },
        { low: 2 * L - .4, high: G.roof, openings: openings(2, 12, p[5], [1.1, 1.6]) }
      ]
    });
    // Daylight through a wide opening in the roof.
    const sky = star(a => 6.6 + .8 * Math.sin(2 * a + p[0]) + .45 * Math.sin(3 * a + p[2]));
    G.shapes.push({ curve: sky, y: G.roof - .03, tone: [2.1, 2.25, 2.1], rim: [.50, .60, .55] });
    for (let k = 0; k < 4; k++) { const a = (k + .5) / 4 * TAU; G.glow(Math.cos(a) * 3.9, G.roof - .5, Math.sin(a) * 3.9, 1.35, [.84, 1, .89], .017, 26); }
    G.glow(0, 8, 0, .30, [.74, 1, .86], .030, 22);
    G.beam = { r: 6.2, y: G.roof - .04, tone: [.62, .74, .68] };
    // Rails on the open side of the stairs.
    G.rails.push(...flights.map(body => ({ line: Array.from({ length: 15 }, (_, k) => body.at(k / 14 * body.long, -wide / 2 + .09)), tight: true })));
    G.sumps.push([Math.cos(ia + Math.PI) * 4.4, Math.sin(ia + Math.PI) * 4.4]);
    G.floats.push(roll() < .5 ? 'ring' : 'donut');
    G.trail = { flights };
  }

  // A stair winding up a pillar as wide as a house, with bridges out to a gallery on every turn.
  function helix(G, roll) {
    G.roof = 19.2;
    G.bed = -3;
    G.density = .0125;
    G.haze = [.62, .92, 1.0, .40];
    G.paint = { floor: tile([.80, .865, .87]), wall: tile([.74, .82, .835]), roof: tile([.70, .78, .80]) };
    const { box, post, ring, winding } = parts(G), L = 4.5, core = 2.6, wide = 2.8, mean = core + wide / 2;
    G.floorOf = (u, v) => { const d = Math.max(Math.abs(u), Math.abs(v)); return d > 13.8 ? 0 : d > 12.6 ? -.6 : d > 11.4 ? -1.2 : -3; };
    post(0, 0, core, -9, G.roof);
    const pad = .30, sweep = Math.PI * 1.5 - pad * 2, count = 30, run = sweep * mean / count, outer = star(() => core + wide), inner = star(() => core), flights = [];
    const reach = 15;
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 1.5, y = k * L, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), w = 1.15;
      // A landing, the bridge from it, and the next turn of the stair.
      ring({ inner, outer, from: a - pad, to: a + pad, low: y - .45, top: y, lip: false });
      const near = core + wide - .25, far = k ? reach : 13.8;
      const across = [c * near - s * w, s * near - c * w, c * far + s * w, s * far + c * w];
      box(Math.min(across[0], across[2]), Math.min(across[1], across[3]), Math.max(across[0], across[2]), Math.max(across[1], across[3]), y - .45, y);
      for (const side of [-1, 1]) {
        const at = d => [c * d - s * side * (w - .07), y, s * d + c * side * (w - .07)];
        G.rails.push({ line: [at(near + .55), at((near + far) / 2), at(far - .15)] });
      }
      // A round lamp on the pillar over each landing.
      G.discs.push({ at: [c * (core + .02), y + 2.5, s * (core + .02)], axis: [c, 0, s], r: .34, tone: [1.7, 1.55, 1.15] });
      G.halos.push([c * (core + .22), y + 2.5, s * (core + .22), 1.5, [.55, .48, .32]]);
      G.glow(c * (core + .7), y + 2.6, s * (core + .7), .85, [1, .90, .68], .14, 12);
      if (k === 3) break;
      const body = winding(a + pad, 1, mean, { mean, wide, count, rise: L / count, run, y0: y, thick: .5, low: y - .45 });
      flights.push(body);
      G.rails.push({ line: Array.from({ length: 27 }, (_, i) => body.at((i + .4) / 27 * body.long, wide / 2 - .08)), tight: true });
    }
    // Galleries along the walls, open to the drop.
    for (let k = 1; k < 4; k++) {
      const y = k * L;
      for (const [u0, v0, u1, v1] of [[-HALF, -HALF, HALF, -reach], [-HALF, reach, HALF, HALF], [-HALF, -reach, -reach, reach], [reach, -reach, HALF, reach]]) box(u0, v0, u1, v1, y - .45, y);
      if (k < 4) for (const u of [-1, 1]) for (const v of [-1, 1]) for (const [a, b] of [[15.6, 15.6], [15.6, 4.2], [4.2, 15.6]]) post(u * a, v * b, .30, y - L, y - .45);
    }
    G.shapes.push({ curve: star(() => 7.6), y: G.roof - .03, tone: [2.0, 2.16, 2.25], rim: [.46, .53, .56] });
    for (let k = 0; k < 4; k++) { const a = (k + .5) / 4 * TAU; G.glow(Math.cos(a) * 6.2, G.roof - .5, Math.sin(a) * 6.2, 2.6, [.86, .97, 1], .019, 30); }
    G.beam = { r: 7.3, y: G.roof - .04, tone: [.50, .62, .70], hollow: core };
    G.sumps.push([0, -8.2]);
    G.trail = { flights };
  }

  // Three waterfalls out of a wall as high as a church, and a double stair to the gallery facing them.
  function falls(G, roll) {
    G.roof = 19.2;
    G.bed = -1.2;
    G.density = .0115;
    G.haze = [.22, .98, .90, .34];
    G.paint = { floor: tile([.13, .54, .49]), wall: tile([.095, .50, .455]), roof: tile([.10, .46, .425]), niche: tile([.12, .56, .51]) };
    const { box, post, ring, straight, arcade } = parts(G);
    G.floorOf = (u, v) => {
      if (Math.abs(u) > 15 || v > 9 || v < -11.4) return 0;
      return Math.abs(u) > 13.8 || v > 7.8 ? -.6 : -1.2;
    };
    const front = -11.4, thick = 1.2, bay = 8.2, wide = 13.2;
    arcade({
      from: -wide, to: wide, thick, low: -9, top: G.roof,
      place: (s, d) => [s, front - thick / 2 - d], where: (u, v) => [u, front - thick / 2 - v], normal: () => [0, -1],
      bands: [{ low: G.bed, high: G.roof, openings: [-1, 0, 1].map(k => ({ s: k * bay, hw: 1.7, floor: 11.4, spring: 2.6, rise: 1.7, deep: .55 })) }]
    });
    for (let k = 0; k < 4; k++) post((k - 1.5) * bay, front + .15, .95, -9, G.roof);
    for (const k of [-1, 0, 1]) {
      const u = k * bay;
      box(u - 3.15, front, u + 3.15, front + .38, 10.35, 10.75);
      G.discs.push({ at: [u, G.roof - .03, front + 1.5], axis: [0, -1, 0], r: .30, tone: [2.4, 2.6, 2.45] });
      G.halos.push([u, G.roof - .35, front + 1.4, 2.7, [.62, .85, .78]]);
      G.glow(u, G.roof - .9, front + 1.7, 1.75, [.72, 1, .93], .045, 15);
      // The foot of each fall is lit from under the water.
      G.halos.push([u, .55, front + 2.75, 3.6, [.46, .85, .78]], [u, .15, front + 2.75, 1.9, [.75, 1.0, .95]]);
      G.glow(u, .9, front + 2.9, 2.5, [.62, 1, .92], .050, 17);
      G.mists.push([u, front + 2.75, 1.7]);
      G.pours.push([u, front + 2.7, 1.25]);
    }
    for (const u of [-1, 1]) for (const v of [-6, 0, 6]) post(u * 15.6, v, .62, -9, G.roof);
    // The gallery with its two flights.
    const top = 5.4, count = 27, run = .30;
    box(-HALF, 12.6, HALF, HALF, top - .6, top);
    box(-2, 10.3, 2, 12.6, -9, top);
    const flights = [straight(-2 - count * run, 11.4, 0, { wide: 2.2, count, rise: top / count, run, y0: 0, low: -9 }), straight(2 + count * run, 11.4, 2, { wide: 2.2, count, rise: top / count, run, y0: 0, low: -9 })];
    for (const u of [-13.4, -6.6, 6.6, 13.4]) post(u, 13.2, .42, -9, top - .6);
    for (const u of [-1, 1]) {
      const body = flights[u > 0 ? 1 : 0], side = u > 0 ? 1 : -1;
      G.rails.push({ line: [0, .5, 1].map(k => body.at(k * body.long, side * 1.02)) });
      G.rails.push({ line: [[u * 2.05, top, 12.72], [u * 6.9, top, 12.72], [u * 11.4, top, 12.72]] });
    }
    G.rails.push({ line: [[-1.95, top, 10.38], [0, top, 10.38], [1.95, top, 10.38]] });
    G.glow(0, 9.5, 14.5, .5, [.70, 1, .94], .05, 16);
    // A round tiled island that reaches out from the deck.
    ring({ u0: 9.6, v0: 7.6, outer: star(() => 3.3), low: -9, top: .42, nose: .08 });
    ring({ u0: 9.6, v0: 7.6, inner: star(() => 3.3), outer: star(() => 4.3), low: -9, top: -.6, lip: false });
    G.sumps.push([-5, -1]);
    G.floats.push('beachBallBig');
    G.trail = { flights };
  }

  // Towers of small cream tile in hard sunlight, over a floor that is under water from wall to wall.
  function piers(G, roll) {
    G.roof = 15;
    G.bed = -.45;
    G.density = .0072;
    G.haze = [1.86, 1.10, .74, .40];
    G.band = 0;
    G.grout = .42;
    G.paint = { floor: tile([.24, .74, .66]), wall: tile([.95, .885, .74]), roof: tile([.90, .87, .78], .5) };
    const { box, straight, draw, solid } = parts(G), deck = tile([.90, .875, .79]);
    G.floorOf = () => G.bed;
    const spots = [-13.2, -6.6, 0, 6.6, 13.2], boxes = [];
    for (const v of spots) {
      box(-10.9, v - 1.75, -8.3, v + 1.75, -9, G.roof, { r: 1.15 });
      boxes.push([-9.6, v, 1.12, 1.55, 99]);
    }
    // The block with the passage through it, and the way up to its roof behind.
    const u0 = 3, u1 = 12.6, v0 = -4.8, v1 = 7.8, top = 8.55, r = 1.3, gate = 1.2, high = 1.95, mid = -.6;
    const whole = rectangle(u0, v0, u1, v1, r);
    solid({ f: (u, v) => Math.max(whole(u, v), gate - Math.abs(v - mid)), low: -9, top });
    solid({ f: (u, v) => Math.max(whole(u, v), Math.abs(v - mid) - gate), low: high, top });
    boxes.push([(u0 + u1) / 2, (v0 + v1) / 2, (u1 - u0) / 2 - .15, (v1 - v0) / 2 - .15, top]);
    draw(function* (m) {
      m.use(G.paint.wall);
      const side = function* (u, sign) {
        // Around the opening.
        for (const [a, b, y0, y1] of [[v0 + r, mid - gate, G.bed, top], [mid + gate, v1 - r, G.bed, top], [mid - gate, mid + gate, high, top]]) {
          yield* m.patch(Math.max(1, Math.round((y1 - y0) / 1.2)), Math.max(1, Math.round((b - a) / 1.2)), (i, k) => [u, mix(y0, y1, i), mix(a, b, k), sign, 0, 0, mix(a, b, k), mix(y0, y1, i)]);
        }
      };
      yield* side(u0, -1);
      yield* side(u1, 1);
      for (const [v, sign] of [[v0, -1], [v1, 1]]) yield* m.patch(8, 6, (i, k) => { const u = mix(u0 + r, u1 - r, k), y = mix(G.bed, top, i); return [u, y, v, 0, 0, sign, u, y]; });
      for (const [cu, cv, a0] of [[u1 - r, v1 - r, 0], [u0 + r, v1 - r, 1], [u0 + r, v0 + r, 2], [u1 - r, v0 + r, 3]]) {
        yield* m.patch(8, 9, (i, k) => { const a = (a0 + k) * Math.PI / 2, y = mix(G.bed, top, i); return [cu + Math.cos(a) * r, y, cv + Math.sin(a) * r, Math.cos(a), 0, Math.sin(a), (a0 + k) * 2.1, y]; });
      }
      for (const s of [-1, 1]) yield* m.patch(2, 8, (i, k) => { const u = mix(u0, u1, k), y = mix(G.bed, high, i); return [u, y, mid + s * gate, 0, 0, -s, u, y]; });
      yield* m.patch(8, 2, (i, k) => { const u = mix(u0, u1, i), v = mid + mix(-gate, gate, k); return [u, high, v, 0, -1, 0, u, v]; });
      m.use(deck);
      yield* m.patch(8, 10, (i, k) => {
        const hu = (u1 - u0) / 2, hv = (v1 - v0) / 2;
        let u = mix(-hu, hu, i), v = mix(-hv, hv, k);
        const a = Math.abs(u) - hu + r, b = Math.abs(v) - hv + r;
        if (a > 0 && b > 0) { const q = Math.max(a, b) / Math.hypot(a, b); u = Math.sign(u) * (hu - r + a * q); v = Math.sign(v) * (hv - r + b * q); }
        u += (u0 + u1) / 2; v += (v0 + v1) / 2;
        return [u, top, v, 0, 1, 0, u, v];
      });
    });
    const count = 45, run = .30, wide = 2.1;
    // One long flight, with a landing half way.
    const half = 22, rise = (top - G.bed) / count, y1 = G.bed + half * rise, from = 4.8 - count * run - 1.5;
    const flights = [straight(u1 + wide / 2, from, 1, { wide, count: half, rise, run, y0: G.bed, low: -9, floor: deck })];
    const rest = from + half * run;
    box(u1, rest, u1 + wide, rest + 1.5, -9, y1, { floor: deck });
    flights.push(straight(u1 + wide / 2, rest + 1.5, 1, { wide, count: count - half, rise, run, y0: y1, low: -9, floor: deck }));
    const end = rest + 1.5 + (count - half) * run;
    for (const body of flights) G.rails.push({ line: [0, .5, 1].map(k => body.at(k * body.long, -wide / 2 + .08)) });
    G.rails.push({ line: [[u1 + wide - .08, y1, rest + .05], [u1 + wide - .08, y1, rest + 1.45]] });
    // From the last step one turns onto the roof.
    box(u1, end, u1 + wide, end + 1.6, -9, top, { floor: deck });
    G.rails.push({ line: [[u1 + wide - .08, top, end + .05], [u1 + wide - .08, top, end + 1.52], [u1 + .1, top, end + 1.52]] });
    G.items.push(['lounger', 6.2, 3.6, 2.1, top], ['loungerTowel', 7.7, 4.1, 1.9, top]);
    // Sunlight through tall windows behind the piers.
    const rate = .44, side = .30, long = Math.hypot(1, rate, side), way = [-1 / long, rate / long, -side / long], at = [];
    for (let k = 0; k < 8; k++) at.push([-HALF, 10.4, -15.75 + k * 4.5]);
    G.sun = { mode: 1, way, tone: [4.6, 3.6, 2.2], at, u: [0, 0, 1], v: [0, 1, 0], size: [1.05, 2.9, 0], face: [1, 0, 0], well: [-1e5, -1e5, 1e5, 1e5], eaves: -99, posts: [], boxes };
    for (const k of [0, 2, 5, 7]) G.glow(-HALF + .8, 10.4, at[k][2], 1.05, [1, .92, .74], .030, 24);
    for (const [u, y, v] of [[-3, .6, -8], [-2, .6, 8], [1.6, 1.8, 2]]) G.glow(u, y, v, .85, [1, .82, .54], .045, 18);
    G.glow(7, 13.6, -9, .9, [1, .93, .80], .03, 24);
    G.trail = { flights };
  }

  // A closed water park in washed-out colours, ankle-deep in water.
  function playground(G, roll) {
    G.roof = 9;
    G.bed = -.3;
    G.density = .0115;
    G.haze = [1.50, 1.12, .82, .80];
    G.band = 0;
    G.paint = { floor: tile([.34, .78, .61], .5), wall: tile([.92, .85, .69]), roof: tile([.86, .83, .74], .25) };
    const { box, post, straight } = parts(G);
    G.floorOf = () => G.bed;
    for (const [u, v] of [[-9.4, -9.6], [-9.4, 9.6], [9.8, -9.6], [9.8, 10.2], [-1.2, 11.4], [0.6, -10.8]]) post(u, v, .62, -9, G.roof);
    const deck = tile([.86, .84, .76]);
    // Up to the tube slide.
    const top = 5.4, count = 29, rise = (top - G.bed) / count, run = .30;
    box(14.4, -3.4, HALF, 3.4, top - .35, top, { floor: deck });
    for (const v of [-3, 3]) post(14.8, v, .20, -9, top - .35);
    const flights = [straight(14.4 - count * run, -2.2, 0, { wide: 2, count, rise, run, y0: G.bed, low: -9, thick: .5, floor: deck })];
    for (const s of [-.93, .93]) G.rails.push({ line: [0, .5, 1].map(k => flights[0].at(k * flights[0].long, s)) });
    G.rails.push({ line: [[14.48, top, -1.1], [14.48, top, 1.1]] }, { line: [[14.48, top, -3.32], [18.5, top, -3.32]] });
    // Up to the open chutes.
    const low = 2.7, steps = 15;
    box(-HALF, -5.2, -16.2, 4.3, low - .35, low, { floor: deck });
    for (const v of [-4.9, 0, 4]) post(-16.5, v, .16, -9, low - .35);
    flights.push(straight(-16.2 + steps * .32, -4.3, 2, { wide: 1.7, count: steps, rise: (low - G.bed) / steps, run: .32, y0: G.bed, low: -9, floor: deck }));
    G.rails.push({ line: [0, .5, 1].map(k => flights[1].at(k * flights[1].long, .78)) }, { line: [[-16.28, low, 3.3], [-16.28, low, 4.22], [-18.5, low, 4.22]] }, { line: [[-16.28, low, -5.12], [-18.5, low, -5.12]] });
    G.shut.push([-1.35, -19.2, 2.7], [1.35, -19.2, 2.7], [-4.3, -19.2, 2.7]);
    for (const u of [-13.2, -4.4, 4.4, 13.2]) for (const v of [-12, -4, 4, 12]) G.tubes.push([u, G.roof - .07, v, (u + v) % 3 ? 0 : 1]);
    for (const u of [-9.6, 0, 9.6]) for (const v of [-10, 0, 10]) G.glow(u, G.roof - .7, v, 1.15, [1, .93, .77], .055, 15);
    G.trail = { flights };
  }

  // A wide low room at night: a pool under a ceiling of amber panels, and six round windows.
  function lounge(G, roll) {
    G.roof = 4.2;
    G.bed = -1.2;
    G.density = .0185;
    G.haze = [.44, .80, .62, .30];
    G.band = .35;
    G.paint = { floor: tile([.80, .79, .66], 1, .25), wall: tile([.76, .78, .68], .25, 1), roof: tile([.60, .62, .54], 1, .25) };
    const { box } = parts(G);
    G.floorOf = (u, v) => {
      if (u < -12.6 || u > 4.2 || v < -12.6 || v > 9) return 0;
      return v > 7.8 ? -.4 : v > 6.6 ? -.8 : -1.2;
    };
    box(-15, -13.8, 7.8, -12.6, -9, G.roof);
    box(-15, -12.6, -13.8, 1.8, -9, G.roof);
    for (const [u, v] of [[6, -9], [6, -1.8], [6, 5.4], [12, -9], [12, -1.8], [12, 5.4]]) box(u - .6, v - .6, u + .6, v + .6, -9, G.roof);
    // The lit ceiling.
    const amber = [2.0, 1.36, .38], frame = [.035, .035, .025];
    G.quads.push({ at: [-4.2, G.roof - .05, -2.4], hu: 7.4, hv: 9.3, axis: 'y', tone: frame });
    for (let k = 0; k < 4; k++) for (let j = 0; j < 10; j++) {
      const u = -4.2 + (k - 1.5) * 3.62, v = -2.4 + (j - 4.5) * 1.82, lit = roll() < .07 ? .22 : .92 + .12 * roll();
      G.quads.push({ at: [u, G.roof - .075, v], hu: 1.70, hv: .80, axis: 'y', tone: amber.map(c => c * lit) });
    }
    for (const u of [-8.4, 0]) for (const v of [-9, -2.4, 4.2]) G.glow(u, G.roof - .6, v, 1.05, [1, .72, .26], .13, 12);
    for (let k = 0; k < 6; k++) {
      const u = -4.2 + (k - 2.5) * 2.16;
      G.discs.push({ at: [u, 1.75, -12.58], axis: [0, 0, 1], r: .72, tone: [.26, 1.75, 1.55], rim: [.10, .16, .15] });
      G.halos.push([u, 1.75, -12.3, 1.7, [.10, .36, .33]]);
    }
    for (const u of [-8.4, -4.2, 0]) G.glow(u, 1.75, -11.7, 1.0, [.28, 1, .90], .12, 13);
    G.glow(14.5, 2.4, -14.5, .35, [.4, 1, .85], .12, 10);
    G.items.push(
      ['ladderMid', 4.2, -7.2, -Math.PI / 2, 0], ['ladderMid', 4.2, 3.6, -Math.PI / 2, 0],
      ['lounger', 9.2, -4.6, -.5, 0], ['lounger', 9.4, -6.9, -.35, 0], ['loungerTowel', 14.6, 1.6, -1.9, 0], ['ballGreen', 8.0, -3.0, 0, 0],
      ['puddle', 8.4, 2.4, .4, 0], ['flamingoBig', -9.6, 10.9, 2.5, .28]
    );
    G.sumps.push([-7.8, -7.8]);
    G.floats.push('beachBall');
    const [gx, gz] = [outX(G, -4.2, -2.4), outZ(G, -4.2, -2.4)], [px, pz] = [outX(G, -4.2, -12.58), outZ(G, -4.2, -12.58)];
    G.grid = { gridAt: [gx, G.roof - .075, gz, 1], gridUse: [3.62, 1.82, 1.70, .80], gridTurn: [G.c, G.s, 7.24, 9.1], gridTone: amber.map(c => c * 1.3) };
    G.ports = { portAt: [px, 1.75, pz, 6], portWay: [G.s, G.c, G.c, -G.s], portTone: [.70, 2.1, 1.95], size: .72 };
  }

  // One round basin as wide as the hall, and all of its water going down in the middle.
  // It is not among the halls of a floor; it comes in place of one of them.
  function whirlpool(G, roll) {
    G.roof = 19.2;
    G.bed = -14;
    G.density = .0105;
    G.haze = [.46, .84, .86, .34];
    G.paint = { floor: tile([.66, .80, .785]), wall: tile([.50, .69, .685]), roof: tile([.40, .57, .575]) };
    const { ring, post } = parts(G), R = 15.4;
    G.whirl = { r: R, deep: 11, core: 4.4 };
    G.floorOf = (u, v) => Math.hypot(u, v) > R + 1.8 ? -.5 : G.bed;
    ring({ inner: star(() => R), low: -20, top: 0, nose: .08 });
    // Two steps under water, to climb out by.
    ring({ inner: star(() => R - 1.5), outer: star(() => R), low: -20, top: -.6, lip: false });
    ring({ inner: star(() => R - 2.9), outer: star(() => R - 1.5), low: -20, top: -1.15, lip: false });
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      post(u * 14.5, v * 14.5, 1.05, -20, G.roof);
      G.glow(u * 13.2, 5.5, v * 13.2, .55, [.72, 1, .95], .05, 16);
    }
    G.shapes.push({ curve: star(() => 6.2), y: G.roof - .03, tone: [1.9, 2.15, 2.2], rim: [.40, .50, .52] });
    for (let k = 0; k < 4; k++) { const a = (k + .5) / 4 * TAU; G.glow(Math.cos(a) * 4.8, G.roof - .5, Math.sin(a) * 4.8, 2.1, [.80, .98, 1], .019, 34); }
    G.beam = { r: 6, y: G.roof - .04, tone: [.52, .68, .74] };
    G.floats.push('ring', 'donut', 'beachBall', 'lilo');
    if (roll() < .5) G.floats.push('ringBlue');
  }
  // How far the water has sunk at a distance from the middle, and how it runs there: around and inward.
  const sunk = ({ r: R, deep, core }, r) => {
    const f = d => core * core / (d * d + core * core), rim = f(R);
    return deep * Math.max(0, f(r) - rim) / (1 - rim);
  };
  const running = r => [34 / (r + 3), 90 / (r * r + 10)];
  const level = (G, x, z) => WATER - sunk(G.whirl, Math.hypot(x - G.x, z - G.z));
  function current(G, x, z) {
    const a = x - G.x, b = z - G.z, r = Math.hypot(a, b) || .01;
    if (r > G.whirl.r) return [0, 0];
    const [round, inward] = running(r);
    return [(-b * round - a * inward) / r, (a * round - b * inward) / r];
  }

  const PLANS = { terraces, falls, helix, playground, piers, lounge, whirlpool };

  function lay({ cx, cz, kind }, hash) {
    const turn = Math.floor(hash(cx, cz, 85) * 4);
    let salt = 5000;
    const roll = () => hash(cx, cz, salt++);
    const G = {
      cx, cz, kind, x0: cx * SPAN, z0: cz * SPAN, x: cx * SPAN + MID, z: cz * SPAN + MID, turn, c: [1, 0, -1, 0][turn], s: [0, 1, 0, -1][turn], yaw: turn * Math.PI / 2,
      roof: 12, bed: -1.2, floorOf: null, band: 1, density: .014, haze: [1, 1, 1, .5], paint: null, sun: null, beam: null, trail: null, props: null,
      bodies: [], draws: [], cells: [], glows: [], shapes: [], discs: [], quads: [], tubes: [], halos: [], mists: [], pours: [], rails: [], sumps: [], floats: [], items: [], shut: [], whirl: null, dim: null, grout: 1, grid: null, ports: null
    };
    G.glow = (u, y, v, power, tone, fall, reach) => G.glows.push({ x: outX(G, u, v), y, z: outZ(G, u, v), power, tone, fall, reach });
    PLANS[kind](G, roll);
    if (G.sun) {
      // The sun is given in the hall's own directions; the shaders need those of the world.
      const turned = ([u, y, v]) => [u * G.c + v * G.s, y, v * G.c - u * G.s], placed = ([u, y, v]) => [outX(G, u, v), y, outZ(G, u, v)], { sun } = G;
      sun.at = sun.at.map(placed);
      for (const key of ['way', 'u', 'v', 'face']) sun[key] = turned(sun[key]);
      sun.boxes = sun.boxes.map(([u, v, hu, hv, top]) => [outX(G, u, v), outZ(G, u, v), G.c ? hu : hv, G.c ? hv : hu, top]);
    }
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = G.x0 + (i + .5) * CELL, z = G.z0 + (j + .5) * CELL, u = inU(G, x, z), v = inV(G, x, z);
      G.cells.push(G.bodies.filter(body => body.f(u, v) < 1.4));
    }
    return G;
  }
  // Height of the bed at a spot, for the cells of the grid.
  const bedAt = (G, x, z) => G.floorOf ? G.floorOf(inU(G, x, z), inV(G, x, z)) : G.bed;

  // ---------------------------------------------------------------- drawing
  // b collects vertices; air tells whether a point is free; light takes flat bright shapes.
  function* build(G, b, air, light, halo) {
    const point = (u, v) => [outX(G, u, v), outZ(G, u, v)];
    const vertex = ([u, y, v, nu, ny, nv, tu, tv]) => b.vertex(outX(G, u, v), y, outZ(G, u, v), nu * G.c + nv * G.s, ny, nv * G.c - nu * G.s, tu, tv, 0);
    const facing = (p, q, s, t) => {
      const at = (i, k) => b.position[i * 3 + k], e = k => at(s, k) - at(p, k), g = k => at(t, k) - at(q, k);
      const n = k => b.normal[p * 3 + k] + b.normal[s * 3 + k];
      const way = (e(1) * g(2) - e(2) * g(1)) * n(0) + (e(2) * g(0) - e(0) * g(2)) * n(1) + (e(0) * g(1) - e(1) * g(0)) * n(2);
      if (way < 0) b.face(p, t, s, q); else b.face(p, q, s, t);
    };
    // Anything buried in something else is left out.
    const shown = corners => {
      const mid = [0, 1, 2, 3, 4, 5].map(k => (corners[0][k] + corners[1][k] + corners[2][k] + corners[3][k]) / 4);
      for (let k = -1; k < 4; k++) {
        const q = k < 0 ? mid : mid.map((value, i) => value * .35 + corners[k][i] * .65);
        const [x, z] = point(q[0] + mid[3] * .06, q[2] + mid[5] * .06);
        if (air(x, q[1] + mid[4] * .06, z)) return true;
      }
      return false;
    };
    let work = 0;
    const m = {
      use: paint => { b.tone = paint.tone; b.su = paint.su; b.sv = paint.sv; },
      * patch(rows, cols, at) {
        const wide = cols + 1, spots = [];
        for (let i = 0; i <= rows; i++) for (let k = 0; k <= cols; k++) spots.push(at(i / rows, k / cols));
        const made = new Int32Array(spots.length).fill(-1), get = n => made[n] < 0 ? made[n] = vertex(spots[n]) : made[n];
        for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) {
          const n = i * wide + k;
          if (!shown([spots[n], spots[n + 1], spots[n + wide + 1], spots[n + wide]])) continue;
          facing(get(n), get(n + 1), get(n + wide + 1), get(n + wide));
          if (++work % 6 === 0) yield;
        }
      }
    };
    for (const draw of G.draws) { yield* draw(m); yield; }
    b.tone = WHITE; b.su = b.sv = 1;

    // Lit shapes. All of them are drawn from both sides.
    const flat = (corners, tone) => {
      const n = light.position.length / 3;
      for (const corner of corners) { light.position.push(...corner); light.color.push(...tone); }
      for (let k = 1; k + 1 < corners.length; k++) light.index.push(n, n + k, n + k + 1, n, n + k + 1, n + k);
    };
    const place = ([u, y, v]) => { const [x, z] = point(u, v); return [x, y, z]; };
    for (const { curve, y, tone, rim } of G.shapes) {
      const loop = (grow, h) => Array.from({ length: 97 }, (_, k) => { const a = k / 96 * TAU, r = curve(a) + grow; return place([Math.cos(a) * r, h, Math.sin(a) * r]); });
      flat([place([0, y + .01, 0]), ...loop(.22, y + .01)], rim);
      flat([place([0, y, 0]), ...loop(0, y)], tone);
    }
    for (const { at, axis, r, tone, rim = tone.map(c => c * .12) } of G.discs) {
      const across = axis[1] ? [1, 0, 0] : [axis[2], 0, -axis[0]], up = axis[1] ? [0, 0, 1] : [0, 1, 0];
      const loop = (grow, out) => [[0, 0, 0], ...Array.from({ length: 41 }, (_, k) => { const a = k / 40 * TAU, d = r + grow; return [0, 1, 2].map(i => (across[i] * Math.cos(a) + up[i] * Math.sin(a)) * d); })].map(p => place(p.map((value, i) => value + at[i] + axis[i] * out)));
      flat(loop(.08, .004), rim);
      flat(loop(0, .014), tone);
    }
    for (const { at: [u, y, v], hu, hv, tone } of G.quads) flat([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => place([u + a * hu, y, v + c * hv])), tone);
    for (const [u, y, v, broken] of G.tubes) {
      flat([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => place([u + a * .24, y + .03, v + c * .92])), [.50, .48, .42]);
      for (const side of [-1, 1]) flat([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => place([u + side * .11 + a * .035, y, v + c * .84])), broken && side > 0 ? [.35, .32, .26] : [2.9, 2.7, 2.2]);
      for (const c of [-.55, 0, .55]) G.halos.push([u, y - .12, v + c, 1.0, [.30, .27, .19]]);
    }
    for (const [u, y, v, size, tone] of G.halos) {
      const [x, z] = point(u, v), n = halo.position.length / 3;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { halo.position.push(x, y, z); halo.corner.push(a, c, size); halo.tone.push(...tone); }
      halo.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    yield;
  }

  // ---------------------------------------------------------------- equipment
  const RESIZED = { flamingoBig: ['flamingo', 2.6], beachBallBig: ['beachBall', 3.6] };
  const FLOATS = { beachBallBig: .94 };

  function models(define, { THREE, V, spot }) {
    define('ballGreen', t => t.paint(0x2f9a4c, 0, .8).ball(.34, spot(0, .34, 0), 26, 18).shadow(0, 0, .10, .10, .9));
    // Something red has run out over the tiles.
    define('puddle', t => {
      const edge = a => 1.25 + .28 * Math.sin(a * 2 + 1) + .17 * Math.sin(a * 3 + 2) + .10 * Math.sin(a * 5) + .05 * Math.sin(a * 9 + 1);
      const shape = new THREE.Shape(Array.from({ length: 72 }, (_, k) => { const a = k / 72 * TAU; return new THREE.Vector2(Math.cos(a) * edge(a) * 1.45, Math.sin(a) * edge(a) * .8); }));
      t.paint(0xa3140d, 0, 1).add(new THREE.ShapeGeometry(shape, 8), spot(0, .006, 0, -Math.PI / 2));
    });
    define('slideYellow', t => {
      const top = 2.0, wall = [], tone = 0xe9b71c;
      for (let k = 0; k <= 10; k++) { const a = Math.PI * (1 + k / 10); wall.push([Math.cos(a) * .36, Math.sin(a) * .26 + .10]); }
      const inside = wall.map(([u, v]) => [u * .90, (v - .10) * .88 + .10]).reverse();
      t.paint(tone, 0, .8).extrude([[0, top + .16, -1.75], [0, top + .13, -1.35], [0, 1.15, -.35], [0, .48, .65], [0, .16, 1.45], [0, .12, 1.80]], [[-.40, .13], ...wall, [.40, .13], [.40, .17], [.325, .17], ...inside, [-.325, .17], [-.40, .17]], .45);
      for (const x of [-.40, .40]) {
        t.pipe([[x, 0, -2.75], [x, top, -2.0], [x, top, -1.6], [x, 0, -.95]], .038, .08);
        t.pipe([[x, .15, -2.80], [x, 1.0, -2.48], [x, top + .80, -1.95], [x, top + .80, -1.55], [x, top + .12, -1.45]], .026, .12);
      }
      for (let k = 1; k <= 7; k++) { const y = k * top / 7.6; t.pipe([[-.40, y, -2.75 + y / top * .75], [.40, y, -2.75 + y / top * .75]], .026, 0, 6); }
      t.box(.78, .05, .46, spot(0, top, -1.80), .01);
      t.solid(0, -2.1, .42, .70, 0, top + .1).solid(0, -.75, .38, .80, 0, 1.8).solid(0, .95, .38, .90, -.4, .7);
      t.shadow(0, -2.1, .40, .70, .8).shadow(0, -.7, .36, .60, .55);
    });
  }

  // Pieces that only fit one hall are modelled for it, in its own directions around its middle.
  function outfit(G, t, { THREE, V, spot }) {
    const STEEL = 0xdfe6e6, steel = () => t.paint(STEEL, 1, 1);
    for (const { line, tight } of G.rails) {
      steel();
      const lift = h => line.map(([u, y, v]) => [u, y + h, v]);
      t.pipe(lift(.98), .024, tight ? .02 : .10, 8);
      if (!tight) t.pipe(lift(.52), .015, .08, 6);
      line.forEach(([u, y, v], k) => {
        if (tight && k % 2) return;
        t.pipe([[u, y - .02, v], [u, y + .98, v]], .018, 0, 7);
        t.cylinder(.042, .046, .014, spot(u, y + .008, v), 10);
      });
      for (let k = 0; k + 1 < line.length; k++) {
        const [a, ya, c] = line[k], [b, yb, d] = line[k + 1], parts = Math.max(1, Math.ceil(Math.hypot(b - a, d - c) / .9));
        for (let i = 0; i < parts; i++) {
          const at = (p, q) => mix(p, q, (i + .5) / parts), y = at(ya, yb);
          t.solid(at(a, b), at(c, d), Math.max(.02, Math.abs(b - a) / parts / 2), Math.max(.02, Math.abs(d - c) / parts / 2), y - .1, y + .95, .20);
        }
      }
    }

    // A round tube along a path, seen from outside or inside.
    const skin = (path, r, sides, tone, gloss, inward, marked) => {
      const position = [], normal = [], along = [], index = [], side = V(0, 0, 0), up = V(0, 0, 0), way = V(0, 0, 0);
      let gone = .5;
      path.forEach((p, i) => {
        way.copy(path[Math.min(path.length - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
        if (!i) side.copy(Math.abs(way.y) < .9 ? V(0, 1, 0) : V(1, 0, 0));
        side.addScaledVector(way, -side.dot(way)).normalize();
        up.crossVectors(way, side);
        if (i) gone += p.distanceTo(path[i - 1]);
        const radius = typeof r === 'function' ? r(i / (path.length - 1)) : r, sign = inward ? -1 : 1;
        for (let k = 0; k <= sides; k++) {
          const a = k / sides * TAU, c = Math.cos(a), s = Math.sin(a), n = [side.x * c + up.x * s, side.y * c + up.y * s, side.z * c + up.z * s];
          position.push(p.x + n[0] * radius, p.y + n[1] * radius, p.z + n[2] * radius);
          normal.push(n[0] * sign, n[1] * sign, n[2] * sign);
          along.push(marked ? gone : 0, 10 + k / sides * 4);
          if (i && k) { const q = i * (sides + 1) + k, o = q - sides - 1; index.push(o - 1, o, q, o - 1, q, q - 1); }
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 2));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(position.length / 3 * 2).fill(0), 2));
      geometry.setIndex(index);
      t.paint(tone, 0, gloss).add(geometry);
    };
    const smooth = (points, step) => { const curve = new THREE.CatmullRomCurve3(points.map(p => V(...p)), false, 'centripetal'); return curve.getSpacedPoints(Math.max(8, Math.round(curve.getLength() / step))); };
    const collar = (path, i, r, thick) => {
      const p = path[i], way = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
      t.add(new THREE.TorusGeometry(r, thick, 10, 40), new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), way), V(1, 1, 1)));
    };
    // A closed slide that can be ridden. from: where to stand; it starts at the first point.
    const tubeSlide = (points, r, outside, within, from) => {
      const path = smooth(points, .30);
      skin(path, r, 26, outside, .85, false);
      skin(path, r - .035, 32, within, .45, true, true);
      t.paint(outside, 0, .85);
      for (let k = 7; k < path.length - 4; k += 9) collar(path, k, r + .012, .038);
      collar(path, 0, r - .01, .055);
      collar(path, path.length - 1, r - .01, .055);
      if (from) t.track({ from, lanes: [0], mount: 1.5, climb: from.climb, run: path.filter((_, k) => k % 3 === 0 || k === path.length - 1).map(p => [p.x, p.y - .06, p.z]) });
      return path;
    };
    const stay = (u, v, y) => { t.pipe([[u, G.bed, v], [u, y, v]], .055, 0, 10); t.cylinder(.13, .14, .03, spot(u, G.bed + .015, v), 16); t.solid(u, v, .06, .06, G.bed, y, .3); };
    const sheet = (rows, cols, seconds, width, from, way) => t.flow(rows, cols, (r, c) => {
      const s = r * seconds, [x, y, z] = from(c), [vx, vy, vz] = way(c);
      return [x + vx * s, y + vy * s - 4.9 * s * s, z + vz * s, s, c * width, 0, .98];
    });

    if (G.kind === 'falls') {
      for (const k of [-1, 0, 1]) {
        const u = k * 8.2, y = 7.5, v = -11.4, r = .92;
        const path = [V(u, y, v - .02), V(u, y, v + .5), V(u, y, v + 1.05)];
        skin(path, r, 40, 0x1c7f78, .7, false);
        skin(path, r - .10, 40, 0x0b3a38, .5, true);
        t.paint(0x2a9a90, 0, .8);
        t.add(new THREE.TorusGeometry(r - .05, .085, 12, 48), spot(u, y, v + 1.05));
        t.add(new THREE.TorusGeometry(r + .02, .07, 10, 48), spot(u, y, v + .05));
        t.paint(0x010605, 0, 0).add(new THREE.CircleGeometry(r - .1, 36), spot(u, y, v + .04));
        // Water fills the lower half of the pipe and leaves over its lip.
        const lip = c => { const x = (c - .5) * 1.46; return [u + x, y - .74 * Math.sqrt(Math.max(0, 1 - (x / .82) ** 2)) + .12, v + 1.02]; };
        for (const [lift, fast, push] of [[0, 1.15, 0], [.10, 1.45, .3], [.20, 1.75, .8]]) {
          sheet(26, 16, 1.27, 1.5, c => { const p = lip(c); return [p[0], p[1] + lift, p[2]]; }, c => [(c - .5) * .35 + .05 * Math.sin(c * 31 + push), .1, fast + .16 * Math.sin(c * 13 + push * 5)]);
        }
      }
      // From the gallery down into the pool.
      tubeSlide([[15.4, 6.3, 13.3], [15.2, 6.05, 12.1], [14.2, 5.3, 9.6], [12.2, 4.2, 6.8], [11.0, 2.9, 3.6], [10.6, 1.65, 1.2], [9.4, .82, -.6], [7.8, .52, -1.6]], .74, 0xa765e8, 0x9d78dd,
        { u: 15.4, hu: 1.1, v0: 13.2, v1: 15.6, y: 5.4, yaw: 0, climb: [[15.4, 6.6, 14.3]] });
      stay(12.2, 6.8, 3.4); stay(10.75, 1.9, 1.3);
      t.solid(8.8, -.9, 1.3, 1.0, -1.2, 1.4);
    }
    if (G.kind === 'playground') {
      const MINT = 0x82d2ac, PINK = 0xf3a2b6, DEEP = 0x5aa383;
      const raw = [[16.6, 6.28, 2.3], [16.4, 6.15, 3.4], [15.0, 5.95, 5.6], [11.4, 5.75, 6.9], [7.6, 5.55, 5.7]];
      const cu = 2.6, cv = 2.4, R = 3.7, turns = 1.85, a0 = .52;
      for (let k = 1; k <= 26; k++) { const a = a0 + k / 26 * turns * TAU; raw.push([cu + Math.cos(a) * R, 5.45 - 4.2 * k / 26, cv + Math.sin(a) * R]); }
      const last = a0 + turns * TAU, tu = -Math.sin(last), tv = Math.cos(last), lu = cu + Math.cos(last) * R, lv = cv + Math.sin(last) * R;
      raw.push([lu + tu * 1.6, .78, lv + tv * 1.6], [lu + tu * 3.2, .58, lv + tv * 3.2]);
      const path = tubeSlide(raw, .68, MINT, DEEP, { u: 16.6, hu: 1.2, v0: -.6, v1: 1.9, y: 5.4, yaw: Math.PI, climb: [[16.6, 6.6, 1.2]] });
      const end = path[path.length - 1];
      t.solid(end.x - tu * .9, end.z - tv * .9, .9, .9, G.bed, 1.4);
      t.paint(0xe9e5d8, 0, .5).cylinder(.13, .13, 8.9 - G.bed, spot(cu, (8.9 + G.bed) / 2, cv), 20);
      t.solid(cu, cv, .14, .14, G.bed, 9, .3);
      for (let k = 3; k < 26; k += 4) { const a = a0 + k / 26 * turns * TAU, y = 5.45 - 4.2 * k / 26 - .72; t.pipe([[cu, y, cv], [cu + Math.cos(a) * R, y, cv + Math.sin(a) * R]], .045, 0, 8); }
      stay(11.4, 6.9, 5.0);
      // A second tube that crosses the hall and leaves it again.
      const over = smooth([[-18.7, 7.6, -7.5], [-14, 7.5, -8.4], [-7.5, 7.2, -6.2], [-3.5, 7.0, -9.6], [1.8, 6.8, -13.2], [6.0, 6.5, -11.0], [5.4, 6.2, -6.6], [9.6, 5.9, -5.6], [18.7, 5.7, -7.2]], .34);
      skin(over, .66, 24, MINT, .85, false);
      t.paint(MINT, 0, .85);
      for (let k = 5; k < over.length - 3; k += 9) collar(over, k, .675, .036);
      t.paint(0xe9e5d8, 0, .5);
      for (const k of [.18, .42, .60, .80]) { const p = over[Math.round(k * (over.length - 1))]; t.pipe([[p.x - .72, 9, p.z], [p.x - .72, p.y - .05, p.z], [p.x, p.y - .72, p.z], [p.x + .72, p.y - .05, p.z], [p.x + .72, 9, p.z]], .022, .5, 8); }
      // Two pink mouths in the far wall, and a grey one beside them.
      for (const [u, r, tone] of [[-1.35, 1.02, PINK], [1.35, 1.02, PINK], [-4.3, .86, 0xb9bcae]]) {
        const line = smooth([[u, 1.75, -18.65], [u, 1.5, -17.6], [u, 1.05, -16.6], [u, .78, -15.7], [u, .74, -15.2]], .2);
        const flare = k => r * (.82 + .30 * k ** 2.2);
        skin(line, flare, 36, tone, .8, false);
        const shade = new THREE.Color(tone);
        for (let k = 0; k < 6; k++) {
          const a = Math.floor(k / 6 * (line.length - 1)), b = Math.floor((k + 1) / 6 * (line.length - 1));
          skin(line.slice(a, b + 1), q => flare((a + q * (b - a)) / (line.length - 1)) - .05, 36, shade.clone().multiplyScalar(.05 + .80 * ((k + .5) / 6) ** 1.6), .3, true);
        }
        t.paint(tone, 0, .8);
        collar(line, line.length - 1, r * 1.10, .075);
        t.paint(0x0a0505, 0, 0).add(new THREE.CircleGeometry(r, 30), spot(u, 1.74, -18.5));
        t.solid(u, -16.9, r + .05, 1.7, G.bed, 2.8);
      }
      // Open chutes down from the low platform.
      const lanes = [[-2.35, PINK], [-.72, PINK], [.91, PINK], [2.54, MINT]], half = .66, deep = .44, outer = [];
      for (let k = 0; k <= 12; k++) { const a = Math.PI * (1 + k / 12); outer.push([Math.cos(a) * half, Math.sin(a) * deep]); }
      const profile = [[-half - .13, 0], ...outer, [half + .13, 0], [half + .13, .05], [half * .94 + .01, .05], ...outer.map(([a, b]) => [a * .94, b * .92]).reverse(), [-half * .94 - .01, .05], [-half - .13, .05]];
      const line = smooth([[-16.7, 3.12, 0], [-16.1, 3.08, 0], [-14.8, 2.35, 0], [-13.4, 1.55, 0], [-12.0, .80, 0], [-10.9, .38, 0], [-9.9, .30, 0]], .22);
      for (const [v, tone] of lanes) {
        t.paint(tone, 0, .85).extrude(line.map(p => [p.x, p.y, v]), profile, 0);
        t.solid(-13.0, v, 3.2, half + .1, G.bed, 2.6);
      }
      G.lanes = { lanes: lanes.map(([v]) => v), run: line.filter((_, k) => k % 2 === 0).map(p => [p.x, p.y + .32, p.z]) };
      // What is left of a mural: big soft shapes along the wall behind the chutes.
      const wash = [[-9.5, 5.4, 2.9, 0x7fb6d6], [-5.5, 6.2, 2.3, 0xe7b84c], [-1.6, 5.0, 2.7, 0xd9748a], [2.6, 6.1, 2.5, 0x6fb28c], [6.6, 5.2, 2.9, 0xe39a5a], [10.2, 6.0, 2.2, 0x8a7fc4], [-12.6, 6.6, 1.5, 0xe39a5a], [0.6, 7.4, 1.2, 0xf0e2b0], [-7.4, 7.4, 1.1, 0xf4efe0], [8.6, 7.3, 1.2, 0xe7d36a]];
      wash.forEach(([v, y, r, tone], n) => {
        const shape = new THREE.Shape(Array.from({ length: 60 }, (_, k) => { const a = k / 60 * TAU, d = r * (1 + .16 * Math.sin(a * 3 + n) + .10 * Math.sin(a * 5 + n * 2)); return new THREE.Vector2(Math.cos(a) * d, Math.max(3.66 - y, Math.min(8.95 - y, Math.sin(a) * d * .8))); }));
        // Faded into the wall behind it.
        t.paint(new THREE.Color(tone).lerp(new THREE.Color(0xe6dcc0), .38), 0, .05).add(new THREE.ShapeGeometry(shape, 6), spot(-HALF + .006 + n * .002, y, v, 0, Math.PI / 2));
      });
      // Small things nobody came back for.
      let s = 977 + G.cx * 31 + G.cz * 57;
      const random = () => (s = mod(s * 16807, 2147483647)) / 2147483647;
      for (let k = 0; k < 74; k++) {
        const u = (random() - .5) * 30, v = (random() - .5) * 31;
        if (inside(G, outX(G, u, v), WATER, outZ(G, u, v)) || u < -9 && Math.abs(v) < 5.6) continue;
        const kind = random();
        if (kind < .72) t.paint([0xf08fa8, 0xf4b3c0, 0xe87795][k % 3], 0, .7).torus(.085, .034, spot(u, WATER + .012, v, (random() - .5) * .2, 0, (random() - .5) * .2), 8, 18);
        else if (kind < .86) t.paint([0xf2efe4, 0xe9d98a][k & 1], 0, .2).box(.24, .004, .17, spot(u, WATER + .006, v, 0, random() * 6), .001);
        else { const a = random() * 3, c = Math.cos(a) * .12, q = Math.sin(a) * .12; t.paint([0xf4e04c, 0xeef0ea, 0x9ad6c0][k % 3], 0, .8).pipe([[u - c, WATER + .02, v - q], [u + c, WATER + .02, v + q]], .042, 0, 10); }
      }
    }
  }

  // The list of things in the hall. add(name, x, z, yaw, y) looks names up in the catalogue.
  function furnish(G, catalog, hash) {
    const props = [], put = (name, u, v, yaw, y, model) => {
      yaw += G.yaw;
      const item = { name, x: outX(G, u, v), y, z: outZ(G, u, v), yaw, cos: Math.cos(yaw), sin: Math.sin(yaw) };
      // Modelled when something asks for it.
      Object.defineProperty(item, 'model', { get: model || (() => catalog.get(name)), enumerable: true });
      props.push(item);
      return item;
    };
    let own = null;
    const outfitted = () => own ||= catalog.custom((t, tools) => outfit(G, t, tools));
    put('outfit', 0, 0, 0, 0, outfitted).wide = true;
    if (G.kind === 'playground') {
      // The chutes run along +u; as a ride of their own they need their own direction.
      let ride = null;
      put('chutes', 0, 0, 0, 0, () => ride ||= (outfitted(), Object.assign(catalog.custom(() => {}), { ride: 'track', reach: 0, middle: 0, high: 0, low: 0, track: { across: true, lanes: G.lanes.lanes, mount: 1.5, from: { u: -17.4, hu: 1.2, v0: -3.2, v1: 3.4, y: 2.7, yaw: -Math.PI / 2 }, climb: [], run: G.lanes.run } })));
    }
    if (G.kind === 'falls') put('slideYellow', -15, -2.6, Math.PI / 2, 0);
    for (const [name, u, v, yaw, y] of G.items) put(name, u, v, yaw, y);
    G.sumps.forEach(([u, v], k) => {
      const x = outX(G, u, v), z = outZ(G, u, v), y = bottom(G, x, z, bedAt(G, x, z));
      if (y < -.5) put('poolDrain', u, v, 0, y).den = hash(G.cx, G.cz, 910 + k) < .20;
    });
    return props;
  }

  window.GreatHalls = {
    KINDS: new Set(KINDS), SIZE, FLOATS, RESIZED, finder, lay, bedAt, inside, ground, bottom, push, clear, build, models, furnish, level, current,
    local: (G, x, z) => [inU(G, x, z), inV(G, x, z)], world: (G, u, v) => [outX(G, u, v), outZ(G, u, v)]
  };
})();
