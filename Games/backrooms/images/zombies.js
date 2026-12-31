// The two small places the zombies game is played in, and the zombies in them.
// Five rooms in a ring, four shutters between them, ten entryways in the outer walls and a dark passage
// all round, where they come from. It offers the same hooks as the Poolrooms, so walking, shooting and
// the other players work in it unchanged. Rounds, points and the screen are in images/zombies_mode.js.
(function () {
  'use strict';
  const T = .15, PASSAGE = 2.7, STEP = .4, R = .27;                     // half a wall, the passage outside, a cell of the way finding, a zombie
  const DOOR = { w: 1.7, h: 2.35 }, ENTRY = { w: 1.5, h: 2.2 }, PLANKS = 6, MOST = 24;
  const X0 = 0, X1 = 24, Z0 = -14.4, Z1 = 14.4;
  const ROOMS = [[0, 12, -4.8, 4.8], [0, 12, -14.4, -4.8], [0, 12, 4.8, 14.4], [12, 24, -14.4, 0], [12, 24, 0, 14.4]].map(([x0, x1, z0, z1], i) => ({ i, x0, x1, z0, z1 }));
  // A shutter: where it is, which way its wall runs, the rooms on both sides, its price.
  const DOORS = [
    { x: 6, z: -4.8, along: 'x', rooms: [0, 1], price: 750 }, { x: 6, z: 4.8, along: 'x', rooms: [0, 2], price: 750 },
    { x: 12, z: -9.6, along: 'z', rooms: [1, 3], price: 1000 }, { x: 12, z: 9.6, along: 'z', rooms: [2, 4], price: 1250 }
  ];
  // An entryway: the way into the room is (nx, nz).
  const ENTRIES = [
    [0, -2.4, 1, 0, 0], [0, 2.4, 1, 0, 0], [0, -9.6, 1, 0, 1], [6, -14.4, 0, 1, 1], [0, 9.6, 1, 0, 2], [6, 14.4, 0, -1, 2],
    [18, -14.4, 0, 1, 3], [24, -7.2, -1, 0, 3], [18, 14.4, 0, -1, 4], [24, 7.2, -1, 0, 4]
  ].map(([x, z, nx, nz, room], i) => ({ i, x, z, nx, nz, room }));
  const WALLS = [
    { along: 'x', at: -4.8, from: 0, to: 12, gaps: [{ c: 6, ...DOOR }] }, { along: 'x', at: 4.8, from: 0, to: 12, gaps: [{ c: 6, ...DOOR }] },
    { along: 'z', at: 12, from: -14.4, to: 14.4, gaps: [{ c: -9.6, ...DOOR }, { c: 9.6, ...DOOR }] }, { along: 'x', at: 0, from: 12, to: 24, gaps: [{ c: 18, w: 4.8, h: 2.6 }] },
    { along: 'z', at: 0, from: -14.4, to: 14.4, gaps: [-9.6, -2.4, 2.4, 9.6].map(c => ({ c, ...ENTRY })) }, { along: 'z', at: 24, from: -14.4, to: 14.4, gaps: [-7.2, 7.2].map(c => ({ c, ...ENTRY })) },
    { along: 'x', at: -14.4, from: 0, to: 24, gaps: [6, 18].map(c => ({ c, ...ENTRY })) }, { along: 'x', at: 14.4, from: 0, to: 24, gaps: [6, 18].map(c => ({ c, ...ENTRY })) }
  ];
  // Things to buy: place on a wall and the way it looks into the room.
  const WARES = [
    { what: 'pistol', x: 9.4, z: -4.8 + T, nx: 0, nz: 1 }, { what: 'shotgun', x: 12 - T, z: 0, nx: -1, nz: 0 }, { what: 'm4a1', x: 12 + T, z: -4.2, nx: 1, nz: 0 },
    { what: 'water', x: 1.0, z: 4.8 + T, nx: 0, nz: 1, deep: .72, wide: 1.0 }, { what: 'bench', x: 12 + T, z: 4.4, nx: 1, nz: 0, deep: .78, wide: 1.9 }
  ];
  const BASIN = { x0: 15.0, x1: 21.0, z0: 3.6, z1: 10.8, floor: -.55, water: -.12 };
  const MAPS = [
    { key: 'backrooms', name: 'BACKROOMS', roof: 3.25, rooms: ['RECEPTION', 'OFFICES', 'STORAGE', 'ARCHIVE', 'BREAK ROOM'] },
    { key: 'poolrooms', name: 'POOLROOMS', roof: 3.6, basin: BASIN, rooms: ['ENTRANCE', 'SHOWERS', 'EQUIPMENT', 'LOUNGE', 'POOL'] }
  ];
  const START = { x: 6, z: 1.2, yaw: 0 };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (v, a, b) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const bend = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  function dice(seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const seedOf = map => (Math.floor(Math.random() * 1e6) + 1) * 10 + map, read = seed => ({ map: seed % 10 % MAPS.length });
  const roomAt = (x, z) => { for (const r of ROOMS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.i; return -1; };
  const linked = (a, b) => a === b || a > 2 && b > 2;

  // ------------------------------------------------------------ what a map is made of
  // Boxes that stop walkers and shots: { minX, maxX, minZ, maxZ, y0, y1, enabled }.
  function solidsOf(map) {
    const boxes = [], box = (minX, maxX, minZ, maxZ, y0 = 0, y1 = map.roof) => { const b = { minX, maxX, minZ, maxZ, y0, y1, enabled: true }; boxes.push(b); return b; };
    for (const w of WALLS) {
      let from = w.from - T;
      const span = (a, b, y0, y1) => w.along === 'x' ? box(a, b, w.at - T, w.at + T, y0, y1) : box(w.at - T, w.at + T, a, b, y0, y1);
      for (const g of w.gaps) { span(from, g.c - g.w / 2); span(g.c - g.w / 2, g.c + g.w / 2, g.h, map.roof); from = g.c + g.w / 2; }
      span(from, w.to + T);
    }
    const P = PASSAGE;
    box(X0 - P - 1, X0 - P, Z0 - P - 1, Z1 + P + 1); box(X1 + P, X1 + P + 1, Z0 - P - 1, Z1 + P + 1); box(X0 - P, X1 + P, Z0 - P - 1, Z0 - P); box(X0 - P, X1 + P, Z1 + P, Z1 + P + 1);
    return boxes;
  }

  function create(THREE) {
    const group = new THREE.Group(), crowd = Zombie.create(THREE, MOST), kits = [];
    group.name = 'zombies-game';
    group.visible = false;
    group.add(crowd.group);
    let kit = null, t = 0, pace = 0, ripples = 0;
    const zombies = [], events = [], heard = [], me = { x: 0, z: 0, feet: 0, on: true };
    const rules = { lead: true, round: 1 };
    let count = 0;

    // ---------------------------------------------------------- light
    const dim = (light, room) => room < 0 ? .10 : light;
    // The sum of the lamps that reach a place, about 1 under one of them.
    function spill(lamps, x, z, room) {
      if (room < 0) return .0;
      let sum = 0;
      for (const l of lamps) if (l.on && linked(l.room, room)) { const d2 = (l.x - x) ** 2 + (l.z - z) ** 2; if (d2 < 40) sum += Math.exp(-d2 * (l.wide || .30)); }
      return Math.min(1.35, sum);
    }

    // ---------------------------------------------------------- building
    function drawing(wide, high, paint, size = 512) {
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = Math.round(size * high / wide);
      paint(canvas.getContext('2d'), canvas.width, canvas.height);
      const map = new THREE.CanvasTexture(canvas);
      map.encoding = THREE.sRGBEncoding;
      map.anisotropy = 4;
      return map;
    }
    function plankTexture() {
      const roll = dice(77);
      return drawing(4, 1, (c, w, h) => {
        c.fillStyle = '#8a6a42'; c.fillRect(0, 0, w, h);
        for (let i = 0; i < 260; i++) { const y = roll() * h, a = roll(); c.strokeStyle = a < .5 ? `rgba(52,33,16,${.08 + .22 * roll()})` : `rgba(196,160,108,${.05 + .15 * roll()})`; c.lineWidth = .5 + roll() * 1.6; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(w * .3, y + (roll() - .5) * 9, w * .6, y + (roll() - .5) * 9, w, y + (roll() - .5) * 5); c.stroke(); }
        for (let i = 0; i < 4; i++) { const x = w * (.15 + .7 * roll()), y = h * (.25 + .5 * roll()); for (let r = 11; r > 1; r -= 2) { c.strokeStyle = 'rgba(40,24,11,.35)'; c.beginPath(); c.ellipse(x, y, r * 1.8, r * .8, 0, 0, 7); c.stroke(); } }
        for (const x of [.045, .085, .915, .955]) { const y = h * (x < .06 || x > .94 ? .32 : .68); c.fillStyle = '#15110d'; c.beginPath(); c.arc(w * x, y, 6, 0, 7); c.fill(); c.fillStyle = '#8d8a82'; c.beginPath(); c.arc(w * x - 1, y - 1, 3.6, 0, 7); c.fill(); }
      });
    }

    // Walls, floors and ceilings are laid out once and dressed by one of two sets of surfaces.
    function dress(map, lamps, build) {
      const { roof, basin } = map, P = PASSAGE, faces = [];
      const wall = (a, b, y0, y1, nx, nz) => faces.push({ kind: 'wall', a, b, y0, y1, nx, nz });
      for (const w of WALLS) {
        const x = w.along === 'x', at = (s, off) => x ? [s, w.at + off] : [w.at + off, s];
        const both = (s0, s1, y0, y1) => { if (s1 - s0 > .001) for (const side of [-1, 1]) wall(at(s0, side * T), at(s1, side * T), y0, y1, x ? 0 : side, x ? side : 0); };
        let from = w.from - T;
        for (const g of w.gaps) {
          const l = g.c - g.w / 2, r = g.c + g.w / 2;
          both(from, l, 0, roof); both(l, r, g.h, roof);
          wall(at(l, -T), at(l, T), 0, g.h, x ? 1 : 0, x ? 0 : 1); wall(at(r, -T), at(r, T), 0, g.h, x ? -1 : 0, x ? 0 : -1);
          faces.push({ kind: 'under', x0: x ? l : w.at - T, x1: x ? r : w.at + T, z0: x ? w.at - T : l, z1: x ? w.at + T : r, y: g.h });
          faces.push({ kind: 'floor', x0: x ? l : w.at - T, x1: x ? r : w.at + T, z0: x ? w.at - T : l, z1: x ? w.at + T : r, y: 0, sill: true });
          from = r;
        }
        both(from, w.to + T, 0, roof);
      }
      wall([X0 - P, Z0 - P], [X0 - P, Z1 + P], 0, roof, 1, 0); wall([X1 + P, Z0 - P], [X1 + P, Z1 + P], 0, roof, -1, 0);
      wall([X0 - P, Z0 - P], [X1 + P, Z0 - P], 0, roof, 0, 1); wall([X0 - P, Z1 + P], [X1 + P, Z1 + P], 0, roof, 0, -1);
      const flat = (x0, x1, z0, z1, room) => { faces.push({ kind: 'floor', x0, x1, z0, z1, y: 0, room }, { kind: 'roof', x0, x1, z0, z1, y: roof, room }); };
      for (const r of ROOMS) {
        if (basin && r.i === 4) {
          faces.push({ kind: 'roof', ...r, y: roof, room: 4 });
          const b = basin;
          for (const [x0, x1, z0, z1] of [[r.x0, b.x0, r.z0, r.z1], [b.x1, r.x1, r.z0, r.z1], [b.x0, b.x1, r.z0, b.z0], [b.x0, b.x1, b.z1, r.z1]]) faces.push({ kind: 'floor', x0, x1, z0, z1, y: 0, room: 4 });
          faces.push({ kind: 'floor', x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y: b.floor, room: 4 });
          wall([b.x0, b.z0], [b.x0, b.z1], b.floor, 0, 1, 0); wall([b.x1, b.z0], [b.x1, b.z1], b.floor, 0, -1, 0); wall([b.x0, b.z0], [b.x1, b.z0], b.floor, 0, 0, 1); wall([b.x0, b.z1], [b.x1, b.z1], b.floor, 0, 0, -1);
        } else flat(r.x0, r.x1, r.z0, r.z1, r.i);
      }
      flat(X0 - P, X0, Z0 - P, Z1 + P, -1); flat(X1, X1 + P, Z0 - P, Z1 + P, -1); flat(X0, X1, Z0 - P, Z0, -1); flat(X0, X1, Z1, Z1 + P, -1);
      for (const p of build.pillars) {
        const x0 = p.x - p.w / 2, x1 = p.x + p.w / 2, z0 = p.z - p.w / 2, z1 = p.z + p.w / 2;
        wall([x0, z0], [x0, z1], 0, roof, -1, 0); wall([x1, z0], [x1, z1], 0, roof, 1, 0); wall([x0, z0], [x1, z0], 0, roof, 0, -1); wall([x0, z1], [x1, z1], 0, roof, 0, 1);
      }
      return faces;
    }
    // Cuts a face into cells small enough for the light on it. vertex(x, y, z, nx, ny, nz, room) returns its number.
    function lay(face, vertex, index, step, rows) {
      if (face.kind === 'wall') {
        let { a, b, y0, y1, nx, nz } = face;
        if (-(b[1] - a[1]) * nx + (b[0] - a[0]) * nz < 0) [a, b] = [b, a];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(long / step)), ys = [y0, ...rows.filter(y => y > y0 + .02 && y < y1 - .02), y1];
        const room = roomAt((a[0] + b[0]) / 2 + nx * .1, (a[1] + b[1]) / 2 + nz * .1), ids = [];
        for (let i = 0; i <= n; i++) for (const y of ys) ids.push(vertex(a[0] + (b[0] - a[0]) * i / n, y, a[1] + (b[1] - a[1]) * i / n, nx, 0, nz, room));
        const h = ys.length;
        for (let i = 0; i < n; i++) for (let j = 0; j < h - 1; j++) { const p = ids[i * h + j], q = ids[(i + 1) * h + j], r = ids[(i + 1) * h + j + 1], s = ids[i * h + j + 1]; index.push(p, q, r, p, r, s); }
        return;
      }
      const { x0, x1, z0, z1, y } = face, up = face.kind === 'floor' ? 1 : -1, m = Math.max(1, Math.ceil((x1 - x0) / step)), n = Math.max(1, Math.ceil((z1 - z0) / step)), ids = [];
      const room = face.room ?? Math.max(roomAt((x0 + x1) / 2 + .2, (z0 + z1) / 2 + .2), roomAt((x0 + x1) / 2 - .2, (z0 + z1) / 2 - .2));
      for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) ids.push(vertex(x0 + (x1 - x0) * i / m, y, z0 + (z1 - z0) * j / n, 0, up, 0, room));
      for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const p = ids[i * (n + 1) + j], q = ids[(i + 1) * (n + 1) + j], r = q + 1, s = p + 1; if (up > 0) index.push(p, s, r, p, r, q); else index.push(p, r, s, p, q, r); }
    }
    function surface(attributes, index, material, parent) {
      const g = new THREE.BufferGeometry();
      for (const [name, size, list] of attributes) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
      g.setIndex(index);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      parent.add(mesh);
      return mesh;
    }

    // Level 0's own wallpaper, carpet and ceiling.
    function backrooms(map, build) {
      const { group: into, lamps } = build, faces = dress(map, lamps, build), H = map.roof;
      const paper = { p: [], n: [], u: [], c: [], i: [] }, floor = { p: [], n: [], u: [], c: [], i: [] }, tiles = { p: [], n: [], u: [], c: [], i: [] };
      const push = (s, x, y, z, nx, ny, nz, u, v, c) => { s.p.push(x, y, z); s.n.push(nx, ny, nz); s.u.push(u, v); s.c.push(...c); return s.p.length / 3 - 1; };
      const rows = [.03, .07, .13, .20, .35, .5, .65, .8, .88, .94, .97].map(k => k * H);
      const onWall = (x, y, z, nx, ny, nz, room) => {
        const across = nz * x - nx * z, h = y / H, lamp = Math.min(1, spill(lamps, x, z, room)), damp = Math.exp(-h * 9) * (.5 + .32 * Math.sin(across * 2.4) + .18 * Math.sin(across * 6));
        const shade = (.66 + .14 * h + (.20 + .66 * h) * lamp - .30 * Math.exp(-h * 13) - .25 * Math.exp((h - 1) * 22)) * (room < 0 ? .22 : 1);
        return push(paper, x, y, z, nx, ny, nz, across / 3.6, h, [shade * (1.035 - .21 * damp), shade * (1 - .16 * damp), shade * (1.01 - .09 * lamp - .29 * damp)]);
      };
      const onFloor = (x, y, z, nx, ny, nz, room) => {
        const lamp = spill(lamps, x, z, room), pile = (1 + .044 * Math.sin(x * 1.74533 + Math.cos(z * .872665)) + .035 * Math.cos((x - z) * 1.309)) * (room < 0 ? .20 : 1);
        return push(floor, x, y, z, nx, ny, nz, x / 14.4, -z / 14.4, [pile * (.44 + .95 * lamp), pile * (.46 + .85 * lamp), pile * (.50 + .68 * lamp)]);
      };
      for (const f of faces) {
        if (f.kind === 'wall') lay(f, onWall, paper.i, .6, rows);
        else if (f.kind === 'under') lay(f, (x, y, z, nx, ny, nz, room) => { const k = room < 0 ? .1 : .5; return push(paper, x, y, z, nx, ny, nz, x / 3.6, z / 3.25, [k, k, k]); }, paper.i, 2, rows);
        else if (f.kind === 'floor') lay(f, onFloor, floor.i, .45, rows);
      }
      const made = (s, material) => surface([['position', 3, s.p], ['normal', 3, s.n], ['uv', 2, s.u], ['color', 3, s.c]], s.i, material, into);
      made(paper, materials.litPaper); made(floor, materials.carpet);
      // Ceiling tiles, their grid and the lamps.
      const roll = dice(5), lit = materials.ceilingTile.clone();
      lit.vertexColors = true;
      const grid = [], lampAt = new Set(lamps.map(l => Math.floor(l.x / 1.2) + ',' + Math.floor(l.z / 1.2)));
      for (let a = -3; a < 23; a++) for (let b = -15; b < 15; b++) {
        const x = a * 1.2, z = b * 1.2;
        if (x < X0 - PASSAGE - .9 || x > X1 + PASSAGE || z < Z0 - PASSAGE - .9 || z > Z1 + PASSAGE || lampAt.has(a + ',' + b)) continue;
        const room = roomAt(x + .6, z + .6), kind = roll() < .09 ? 1 + Math.floor(roll() * 3) : 0, first = tiles.p.length / 3, k = room < 0 ? .12 : .62 + .38 * Math.min(1, spill(lamps, x + .6, z + .6, room) * 1.6);
        for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) push(tiles, x + .016 + u * 1.168, H + .014, z + .016 + v * 1.168, 0, -1, 0, kind * .25 + (4 + 248 * u) / 1024, (4 + 248 * v) / 256, [k, k, k]);
        tiles.i.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
      surface([['position', 3, tiles.p], ['normal', 3, tiles.n], ['uv', 2, tiles.u], ['color', 3, tiles.c]], tiles.i, lit, into);
      const bars = [], one = new THREE.Matrix4(), size = [X1 - X0 + 2 * PASSAGE, Z1 - Z0 + 2 * PASSAGE];
      for (let x = -2.4; x < X1 + PASSAGE; x += 1.2) bars.push(one.clone().makeScale(.038, .032, size[1]).setPosition(x, H + .008, 0));
      for (let z = -16.8; z < Z1 + PASSAGE; z += 1.2) bars.push(one.clone().makeScale(size[0], .032, .038).setPosition((X0 + X1) / 2, H + .008, z));
      const metal = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.tbarMetal, bars.length);
      bars.forEach((m, i) => metal.setMatrixAt(i, m));
      metal.frustumCulled = false;
      into.add(metal);
      const shine = materials.diffusedLight.clone(), off = materials.diffusedLight.clone(), glow = materials.lightGlow.clone(), pane = new THREE.PlaneGeometry(1.155, 1.155), halo = new THREE.PlaneGeometry(3.55, 3.55);
      off.emissiveIntensity = .05; off.color.setHex(0x8a8168);
      pane.rotateX(Math.PI / 2); halo.rotateX(Math.PI / 2);
      for (const l of lamps) {
        const a = new THREE.Mesh(pane, l.on ? shine : off);
        a.position.set(l.x, H + .004, l.z);
        into.add(a);
        if (l.on) { const b = new THREE.Mesh(halo, glow); b.position.set(l.x, H - .012, l.z); b.renderOrder = 1; into.add(b); }
      }
      const bright = shine.emissiveIntensity, soft = glow.opacity;
      build.flicker = k => { shine.emissiveIntensity = bright * k; glow.opacity = soft * k; };
      // Skirting along every wall.
      const boards = [];
      for (const f of faces) if (f.kind === 'wall' && f.y0 === 0) {
        const long = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
        if (long < .05) continue;
        const m = new THREE.Matrix4().makeRotationY(Math.atan2(f.nx, f.nz)).multiply(new THREE.Matrix4().makeScale(long, .125, .022));
        boards.push([m.setPosition((f.a[0] + f.b[0]) / 2 + f.nx * .011, .0625, (f.a[1] + f.b[1]) / 2 + f.nz * .011), roomAt((f.a[0] + f.b[0]) / 2 + f.nx * .1, (f.a[1] + f.b[1]) / 2 + f.nz * .1)]);
      }
      const skirt = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.baseboard, boards.length);
      boards.forEach(([m, room], i) => { skirt.setMatrixAt(i, m); skirt.setColorAt(i, new THREE.Color().setScalar(room < 0 ? .15 : .85)); });
      skirt.frustumCulled = false;
      into.add(skirt);
    }

    // The tiles and the water of the Poolrooms.
    const HUES = [[.845, .875, .845], [.70, .80, .78], [.80, .78, .66], [.78, .62, .55], [.60, .78, .78]], INK = [.10, .30, .42];
    function pools(map, build) {
      const { tile, water, caustic } = Poolrooms.materials, { group: into, lamps } = build, faces = dress(map, lamps, build), H = map.roof, b = map.basin;
      const shared = build.shared = {
        time: { value: 0 }, ripples: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) }, causticMap: { value: caustic(THREE) },
        openDrain: { value: new THREE.Vector4(0, 0, 0, 0) }, mirrorMap: { value: null }, mirrorAt: { value: new THREE.Matrix4() }
      };
      const own = PoolHalls.settings(THREE), s = { p: [], n: [], u: [], b: [], t: [], s: [], g: [], i: [] };
      own.pond.value = b.water;
      const HAZE = [.50, .54, .53];
      const wet = (x, z) => 1 - smooth(Math.max(b.x0 - x, x - b.x1, b.z0 - z, z - b.z1), 0, 3.4);
      const light = (x, y, z, nx, ny, nz, room) => {
        let sum = 0;
        for (const l of lamps) {
          if (!l.on || !linked(l.room, room)) continue;
          const dx = l.x - x, dy = H - .04 - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz;
          if (dy < .02 || d2 > 90) continue;
          const d = Math.sqrt(d2), facing = (dx * nx + dy * ny + dz * nz) / d;
          if (facing > .01) sum += 2.5 * facing * (dy / d) / (1.2 + d2 * .72);
        }
        return Math.min(1.5, sum);
      };
      const open = (x, y, z, nx, ny, room) => {
        if (room < 0) return .10;
        const r = ROOMS[room], near = v => .42 + .58 * Math.min(1, Math.max(0, v) / 1.1);
        let o = 1;
        if (!nx) o *= near(Math.min(x - r.x0 - T, r.x1 - T - x) + .001);
        if (nx || ny) o *= near(Math.min(z - r.z0 - (room === 4 ? 0 : T), r.z1 - (room === 3 ? 0 : T) - z) + .001);
        if (!ny) o *= Math.min(near(H - y), near(y - (y < 0 ? b.floor : 0)));
        return clamp(o, .22, 1);
      };
      const vertex = hue => (x, y, z, nx, ny, nz, room) => {
        const k = room < 0 ? 0 : light(x, y, z, nx, ny, nz, room);
        s.p.push(x, y, z); s.n.push(nx, ny, nz); s.u.push(nx ? z : x, ny ? z : y);
        s.b.push(k, open(x, y, z, nx, ny, room), room === 4 ? wet(x, z) * Math.max(0, 1 - y / 6) : 0, room < 0 || y < -.3 ? 0 : H);
        s.t.push(k, k, k); s.s.push(...(room < 0 ? [.06, .07, .07] : HAZE)); s.g.push(...(hue || HUES[Math.max(0, room)]));
        return s.p.length / 3 - 1;
      };
      for (const f of faces) lay(f, vertex(f.kind === 'floor' && f.y === 0 || f.kind === 'roof' || f.y0 < 0 || f.y < 0 ? HUES[0] : null), s.i, .6, [.4, .8, 1.2, 1.8, 2.4, 3.0]);
      // A dark edge round the basin.
      for (const [x0, x1, z0, z1] of [[b.x0 - .3, b.x1 + .3, b.z0 - .3, b.z0], [b.x0 - .3, b.x1 + .3, b.z1, b.z1 + .3], [b.x0 - .3, b.x0, b.z0, b.z1], [b.x1, b.x1 + .3, b.z0, b.z1]]) lay({ kind: 'floor', x0, x1, z0, z1, y: .003, room: 4 }, vertex(INK), s.i, .6, []);
      const tiled = tile(THREE, shared, own);
      surface([['position', 3, s.p], ['normal', 3, s.n], ['tile', 2, s.u], ['bake', 4, s.b], ['tint', 3, s.t], ['stray', 3, s.s], ['glazed', 3, s.g]], s.i, tiled, into);
      const w = { p: [], b: [], t: [], i: [] };
      lay({ kind: 'floor', x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y: b.water, room: 4 }, (x, y, z) => { const k = light(x, y, z, 0, 1, 0, 4); w.p.push(x, y, z); w.b.push(k, H); w.t.push(.35 + k, .35 + k, .35 + k); return w.p.length / 3 - 1; }, w.i, .6, []);
      const top = water(THREE, shared, own);
      top.side = THREE.DoubleSide;
      surface([['position', 3, w.p], ['bake', 2, w.b], ['tint', 3, w.t]], w.i, top, into).renderOrder = 2;
      const pane = new THREE.PlaneGeometry(1, 1), shine = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 2.1, 2.0), toneMapped: false }), off = new THREE.MeshBasicMaterial({ color: 0x3a4240 });
      pane.rotateX(Math.PI / 2);
      for (const l of lamps) { const a = new THREE.Mesh(pane, l.on ? shine : off); a.position.set(l.x, H - .012, l.z); into.add(a); }
      build.flicker = k => shine.color.setRGB(2.1 * k, 2.1 * k, 2.0 * k);
    }

    // ---------------------------------------------------------- things in the rooms
    const PILLARS = [[3.6, 0], [8.4, 0], [6, -9.6], [6, 9.6], [16.2, -7.2], [19.8, -7.2]].map(([x, z]) => ({ x, z, w: .72 }));
    function furnishBackrooms(build) {
      const into = new THREE.Group(), before = levelGroup, lists = [lodObjects, interactionTargets, anomalyTVs, state.colliders], had = lists.map(list => list.length);
      build.group.add(into);
      levelGroup = into;
      try {
        createOfficePlant(11.2, 4.0, 0); createWaterCooler(11.35, -3.9, -Math.PI / 2); createFoldingChair(1.0, 0, 1.4);
        createOfficeTable(3.0, -7.0, 0); createFoldingChair(3.0, -7.9, .3); createOfficeTable(8.8, -12.2, Math.PI / 2); createFilingCabinet(10.0, -5.35, 0); createFilingCabinet(10.6, -5.35, 0); createCRTMonitorCart(1.0, -13.2, .8);
        createStackedBoxes(10.8, 6.0, .3); createStackedBoxes(10.9, 13.3, 1.2); createStepLadder(2.3, 13.3, .4); createMopBucket(9.6, 13.4, 2); createStackedBoxes(3.2, 7.4, .8);
        createFilingCabinet(13.0, -13.8, 0); createFilingCabinet(13.6, -13.8, 0); createFilingCabinet(14.2, -13.8, 0); createStackedBoxes(22.8, -12.8, .5); createOfficeTable(18, -7.2, Math.PI / 2); createCautionSign(22.6, -2.0, .6);
        createOfficeTable(16.4, 7.0, 0); createFoldingChair(16.4, 7.95, Math.PI); createFoldingChair(15.6, 6.1, .2); createOfficeTable(20.0, 10.6, Math.PI / 2); createOfficePlant(23.1, 13.4, 0); createWaterCooler(23.35, 1.2, -Math.PI / 2); createOfficePlant(12.9, 13.5, 0);
      } finally { levelGroup = before; }
      const [lods, , , colliders] = lists.map((list, i) => list.splice(had[i]));
      for (const lod of lods) lod.autoUpdate = true;
      for (const c of colliders) build.boxes.push({ minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ, y0: 0, y1: 1.0, enabled: true, prop: true });
    }
    let catalog = null;
    function furnishPools(build) {
      catalog ||= PoolProps.create(THREE);
      const s = { p: [], n: [], c: [], u: [], i: [] }, m = new THREE.Matrix4(), v = new THREE.Vector3();
      const put = (name, x, z, yaw = 0, y = 0) => {
        const model = catalog.get(name), first = s.p.length / 3, room = roomAt(x, z), k = .30 + .75 * Math.min(1, spill(build.lamps, x, z, room));
        m.makeRotationY(yaw);
        for (let i = 0; i < model.position.length; i += 3) {
          v.fromArray(model.position, i).applyMatrix4(m); s.p.push(v.x + x, v.y + y, v.z + z);
          v.fromArray(model.normal, i).applyMatrix4(m); s.n.push(v.x, v.y, v.z);
          s.c.push(model.color[i] * k, model.color[i + 1] * k, model.color[i + 2] * k);
        }
        s.u.push(...model.uv);
        for (const i of model.index) s.i.push(first + i);
        const c = Math.abs(Math.cos(yaw)), q = Math.abs(Math.sin(yaw));
        for (const b of model.boxes) {
          v.set(b.x, 0, b.z).applyMatrix4(m);
          if (b.high > .3 && b.low < 1.5) build.boxes.push({ minX: x + v.x - c * b.hx - q * b.hz, maxX: x + v.x + c * b.hx + q * b.hz, minZ: z + v.z - q * b.hx - c * b.hz, maxZ: z + v.z + q * b.hx + c * b.hz, y0: Math.max(0, b.low) + y, y1: b.high + y, enabled: true, prop: true });
        }
      };
      put('bench', 1.0, 0, Math.PI / 2); put('rulesStand', 10.9, 3.9, -2.4); put('wetSign', 9.7, 1.7, .5);
      put('bench', 3.0, -7.0, 0); put('bench', 9.0, -12.2, Math.PI / 2); put('towels', 10.8, -5.6, 0);
      put('chairStack', 10.8, 6.0, .3); put('chairStack', 10.9, 13.3, 1.2); put('kickboards', 3.2, 7.6, .4); put('chairStack', 3.0, 13.2, 2);
      put('lounger', 14.0, -12.6, .1); put('loungerTowel', 15.4, -12.6, -.1); put('table', 22.4, -12.6, 0); put('lounger', 22.6, -2.4, 2.6); put('parasol', 18, -7.2, 0);
      put('lifeguard', 22.9, 11.4, -Math.PI / 2); put('lounger', 13.4, 12.8, 1.2); put('wetSign', 13.8, 2.2, .8); put('ringPost', 22.9, 2.0, -.8);
      put('duck', 19.6, 5.4, 1.1, map2water()); put('ring', 16.2, 9.4, 0, map2water());
      const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, map: catalog.texture, roughness: .45, side: THREE.DoubleSide });
      surface([['position', 3, s.p], ['normal', 3, s.n], ['color', 3, s.c], ['uv', 2, s.u]], s.i, cloth, build.group);
    }
    const map2water = () => BASIN.water - .02;

    // Shutters, boards, what hangs on the walls and the two machines.
    function fittings(map, build) {
      const { group: into } = build, roll = dice(31), pool = !!map.basin;
      const slats = drawing(1.7, 2.35, (c, w, h) => {
        c.fillStyle = pool ? '#8fa3a2' : '#6d6a5c'; c.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 26) { const g = c.createLinearGradient(0, y, 0, y + 26); g.addColorStop(0, 'rgba(255,255,255,.22)'); g.addColorStop(.45, 'rgba(0,0,0,.04)'); g.addColorStop(.9, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,.65)'); c.fillStyle = g; c.fillRect(0, y, w, 26); }
        for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(${84 + roll() * 40},${44 + roll() * 20},16,${.06 + .16 * roll()})`; const x = roll() * w, y = roll() * h; c.fillRect(x, y, 2 + roll() * 16, 10 + roll() * 90); }
      });
      const steel = new THREE.MeshStandardMaterial({ map: slats, roughness: .5, metalness: .35 }), rail = new THREE.MeshStandardMaterial({ color: pool ? 0x6b7d7c : 0x45423a, roughness: .5, metalness: .5 });
      const sign = (wide, high, paint, glow = 1) => { const m = drawing(wide, high, paint), one = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), new THREE.MeshBasicMaterial({ map: m, transparent: true, toneMapped: false })); one.material.color.setScalar(glow); return one; };
      build.doors = DOORS.map((d, i) => {
        const g = new THREE.Group(), leaf = new THREE.Mesh(new THREE.BoxGeometry(DOOR.w, DOOR.h, .07), steel), plates = [];
        g.position.set(d.x, 0, d.z);
        if (d.along === 'z') g.rotation.y = Math.PI / 2;
        leaf.position.y = DOOR.h / 2;
        g.add(leaf);
        for (const s of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(.07, DOOR.h, .36), rail);
          post.position.set(s * (DOOR.w / 2 - .02), DOOR.h / 2, 0);
          g.add(post);
        }
        const hood = new THREE.Mesh(new THREE.BoxGeometry(DOOR.w + .16, .26, .46), rail);
        hood.position.y = DOOR.h + .10;
        g.add(hood);
        // Each side says where it leads and what it costs.
        for (const s of [-1, 1]) {
          const a = d.along === 'x' ? (s > 0 ? 1 : 0) : (s > 0 ? 1 : 0), beyond = d.rooms[1 - a];
          const plate = sign(1.05, .52, (c, w, h) => {
            c.fillStyle = '#12100c'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d8a63a'; c.lineWidth = 10; c.strokeRect(9, 9, w - 18, h - 18);
            c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#e8d9a8'; c.font = '52px VT323, monospace'; c.fillText(map.rooms[beyond], w / 2, h * .32);
            c.fillStyle = '#ffbf3f'; c.font = '104px VT323, monospace'; c.fillText(d.price, w / 2, h * .68);
          });
          plate.position.set(0, 1.52, s * .045);
          if (s < 0) plate.rotation.y = Math.PI;
          leaf.add(plate);
          plate.position.y -= DOOR.h / 2;
          plates.push(plate);
        }
        into.add(g);
        const box = d.along === 'x' ? { minX: d.x - DOOR.w / 2, maxX: d.x + DOOR.w / 2, minZ: d.z - .06, maxZ: d.z + .06 } : { minX: d.x - .06, maxX: d.x + .06, minZ: d.z - DOOR.w / 2, maxZ: d.z + DOOR.w / 2 };
        build.boxes.push(Object.assign(box, { y0: 0, y1: DOOR.h, enabled: true, door: i, metal: true }));
        return { ...d, i, box, leaf, plates, open: false, up: 0 };
      });

      // Boards across the entryways: one instanced mesh, each with a place of its own.
      const wood = new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: .9 }), mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.92, .185, .036), wood, ENTRIES.length * PLANKS);
      mesh.frustumCulled = false;
      into.add(mesh);
      build.planks = mesh;
      build.entries = ENTRIES.map(e => {
        const yaw = Math.atan2(e.nx, e.nz), shade = .35 + .65 * Math.min(1, spill(build.lamps, e.x + e.nx, e.z + e.nz, e.room));
        const planks = Array.from({ length: PLANKS }, (_, k) => {
          const place = new THREE.Vector3(e.x + e.nx * (T + .022 + .02 * (k % 2)), .30 + k * .335 + (roll() - .5) * .08, e.z + e.nz * (T + .022 + .02 * (k % 2)));
          mesh.setColorAt(e.i * PLANKS + k, new THREE.Color().setScalar(shade * (.7 + .35 * roll())));
          return { place, turn: new THREE.Euler(0, yaw, (k % 2 ? 1 : -1) * (.03 + roll() * .11), 'YXZ'), at: 1, on: true, drop: null };
        });
        return { ...e, yaw, planks, left: PLANKS, crowd: 0 };
      });

      // What hangs on the walls.
      // One board for each gun: its outline in light at the top, name and price below.
      const rack = (text, price, wide) => sign(wide, .98, (c, w, h) => {
        c.fillStyle = pool ? '#12282d' : '#221c10'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e0b04a'; c.lineWidth = 9; c.strokeRect(9, 9, w - 18, h - 18);
        const glow = c.createRadialGradient(w / 2, h * .27, 10, w / 2, h * .27, w * .52); glow.addColorStop(0, 'rgba(255,226,160,.62)'); glow.addColorStop(1, 'rgba(255,226,160,0)'); c.fillStyle = glow; c.fillRect(14, 14, w - 28, h * .56);
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff3d2'; c.font = '92px VT323, monospace'; c.fillText(text, w / 2, h * .66); c.fillStyle = '#ffcb58'; c.font = '116px VT323, monospace'; c.fillText(price, w / 2, h * .86);
      });
      build.wares = WARES.map(ware => {
        const g = new THREE.Group(), out = { ...ware, group: g };
        g.position.set(ware.x + ware.nx * .012, 0, ware.z + ware.nz * .012);
        g.rotation.y = Math.atan2(ware.nx, ware.nz);
        into.add(g);
        if (ware.deep) return Object.assign(out, machine(ware, g, sign, pool)), build.boxes.push({ ...foot(ware), y0: 0, y1: ware.what === 'water' ? 1.95 : .95, enabled: true, prop: true, metal: true }), out;
        const model = ware.what === 'pistol' ? createPistolModelInstance(THREE) : ware.what === 'm4a1' ? M4A1.create(THREE) : Shotgun.create(THREE), hold = new THREE.Group();
        if (ware.what === 'pistol') model.scale.setScalar(model.userData.pickupScale || .5);
        hold.add(model);
        hold.rotation.y = Math.PI / 2;
        const size = new THREE.Box3().setFromObject(hold), mid = size.getCenter(new THREE.Vector3());
        hold.position.set(-mid.x, 1.66 - mid.y, .055 - size.min.z);
        g.add(hold);
        const back = rack(GUNS[ware.what].name + (PRICES[ware.what][0] ? '' : ' AMMO'), PRICES[ware.what][0] || PRICES[ware.what][1], Math.max(1.0, size.max.x - size.min.x + .22));
        back.position.set(0, 1.42, .006);
        g.add(back);
        return out;
      });
    }
    const foot = w => w.nx ? { minX: Math.min(w.x, w.x + w.nx * w.deep), maxX: Math.max(w.x, w.x + w.nx * w.deep), minZ: w.z - w.wide / 2, maxZ: w.z + w.wide / 2 } : { minX: w.x - w.wide / 2, maxX: w.x + w.wide / 2, minZ: Math.min(w.z, w.z + w.nz * w.deep), maxZ: Math.max(w.z, w.z + w.nz * w.deep) };
    function machine(ware, g, sign, pool) {
      const box = (w, h, d, x, y, z, color, more = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: .55, metalness: .15, ...more })); m.position.set(x, y, z); g.add(m); return m; };
      if (ware.what === 'water') {
        box(1.0, 1.9, .68, 0, .95, .34, 0xb9a878); box(1.02, .10, .70, 0, .05, .345, 0x2a2620); box(1.02, .05, .70, 0, 1.90, .345, 0x5e5236);
        const front = sign(.88, 1.62, (c, w, h) => {
          const k = c.createLinearGradient(0, 0, 0, h); k.addColorStop(0, '#fbf0cc'); k.addColorStop(1, '#d9b56a'); c.fillStyle = k; c.fillRect(0, 0, w, h);
          c.textAlign = 'center'; c.fillStyle = '#6d4419'; c.font = 'bold 92px Georgia, serif'; c.fillText('Almond', w / 2, h * .13); c.fillText('Water', w / 2, h * .225);
          // A bottle behind glass, and the price.
          c.fillStyle = '#fffdf2'; c.fillRect(w * .10, h * .29, w * .80, h * .45); c.fillStyle = '#d8ecef';
          for (let i = 0; i < 3; i++) { const x = w * (.26 + i * .24); c.fillStyle = '#e9f5f2'; c.fillRect(x - 32, h * .43, 64, h * .28); c.fillRect(x - 13, h * .36, 26, h * .08); c.fillStyle = '#c98a2e'; c.fillRect(x - 32, h * .51, 64, h * .10); c.fillStyle = '#8f2d1a'; c.fillRect(x - 16, h * .345, 32, h * .025); }
          c.fillStyle = '#6d4419'; c.font = '66px VT323, monospace'; c.fillText('DOUBLE HEALTH', w / 2, h * .82); c.fillStyle = '#8f2d1a'; c.font = '104px VT323, monospace'; c.fillText(PRICES.water[0], w / 2, h * .94);
        }, .95);
        front.position.set(0, 1.0, .683);
        g.add(front);
        return {};
      }
      // A workbench with a vice, tools and a lit board above it.
      const wood = 0x6a4c2c, steel = { roughness: .4, metalness: .6 };
      box(1.9, .07, .78, 0, .89, .39, wood, { roughness: .8 }); for (const x of [-.86, .86]) for (const z of [.08, .70]) box(.08, .86, .08, x, .43, z, 0x3a3630, steel);
      box(1.74, .04, .66, 0, .28, .39, 0x3a3630, steel); box(.55, .28, .32, -.45, .44, .38, 0x8b2f1f, { roughness: .45, metalness: .3 }); box(.34, .20, .26, .42, .40, .36, 0x50582f);
      box(.16, .10, .22, .68, .975, .58, 0x39434a, steel); box(.05, .13, .20, .60, 1.05, .58, 0x59656d, steel); box(.05, .13, .20, .74, 1.05, .58, 0x59656d, steel); box(.02, .02, .34, .67, 1.0, .70, 0x9aa3a8, steel);
      box(.34, .025, .05, -.55, .94, .45, 0x9aa3a8, steel); box(.05, .035, .26, -.18, .945, .40, 0xa33d22); box(.26, .11, .16, -.70, .98, .18, 0x4a5130);
      const above = sign(1.7, .78, (c, w, h) => {
        c.fillStyle = '#0d1512'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ff7b3d'; c.lineWidth = 10; c.strokeRect(10, 10, w - 20, h - 20); c.shadowColor = '#ff5a1f'; c.shadowBlur = 18;
        c.textAlign = 'center'; c.fillStyle = '#ffd2a8'; c.font = '78px VT323, monospace'; c.fillText('GUN BENCH', w / 2, h * .40); c.fillStyle = '#ffb347'; c.font = '52px VT323, monospace'; c.fillText('MORE DAMAGE // ' + PRICES.bench[0], w / 2, h * .74);
      }, 1.15);
      above.position.set(0, 1.72, .02);
      g.add(above);
      return { above };
    }

    function buildMap(m) {
      const map = MAPS[m], build = { map, group: new THREE.Group(), boxes: solidsOf(map), lamps: [], flicker() {}, pillars: PILLARS };
      const lamp = (x, z, on) => build.lamps.push({ x, z, on, room: roomAt(x, z), wide: map.basin ? .16 : .30 });
      if (map.basin) for (const x of [3.0, 7.8, 17.4, 22.2]) for (const z of [-11.4, -6.6, -1.8, 3.0, 7.8, 12.6]) lamp(x, z, ![[7.8, -11.4], [3.0, 12.6], [22.2, -11.4], [17.4, -1.8]].some(([a, b]) => a === x && b === z));
      else for (const r of ROOMS) for (const x of [1.8, 5.4, 10.2]) for (const z of r.z1 - r.z0 > 10 ? [1.8, 6.6, 11.4] : [1.8, 7.8]) lamp(r.x0 + x, r.z0 + z, !([1, 5, 8].includes((r.i * 3 + Math.round(x) + Math.round(z)) % 10)));
      for (const p of PILLARS) build.boxes.push({ minX: p.x - p.w / 2, maxX: p.x + p.w / 2, minZ: p.z - p.w / 2, maxZ: p.z + p.w / 2, y0: 0, y1: map.roof, enabled: true });
      (map.basin ? pools : backrooms)(map, build);
      (map.basin ? furnishPools : furnishBackrooms)(build);
      fittings(map, build);
      // Which cells of the way finding are free, not counting the shutters.
      build.wide = Math.round((X1 - X0) / STEP); build.high = Math.round((Z1 - Z0) / STEP);
      build.group.updateMatrixWorld(true);
      return build;
    }

    // ---------------------------------------------------------- finding the way
    function chart() {
      const { wide, high, boxes } = kit, free = kit.free = new Uint8Array(wide * high).fill(1);
      for (const b of boxes) {
        if (!b.enabled || b.y0 > 1.6) continue;
        const x0 = Math.max(0, Math.ceil((b.minX - R - X0) / STEP - .5)), x1 = Math.min(wide - 1, Math.floor((b.maxX + R - X0) / STEP - .5)), z0 = Math.max(0, Math.ceil((b.minZ - R - Z0) / STEP - .5)), z1 = Math.min(high - 1, Math.floor((b.maxZ + R - Z0) / STEP - .5));
        for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) free[j * wide + i] = 0;
      }
      kit.fields = new Map();
    }
    const cellOf = (x, z) => clamp(Math.floor((z - Z0) / STEP), 0, kit.high - 1) * kit.wide + clamp(Math.floor((x - X0) / STEP), 0, kit.wide - 1);
    const SIDES = [[1, 0, 5], [-1, 0, 5], [0, 1, 5], [0, -1, 5], [1, 1, 7], [1, -1, 7], [-1, 1, 7], [-1, -1, 7]];
    // How far every cell is from (x, z), going round everything in the way.
    function field(id, x, z) {
      const { wide, high, free } = kit, old = kit.fields.get(id);
      if (old && t - old.at < .3 && t >= old.at) return old.far;
      const far = old ? old.far.fill(65535) : new Uint16Array(wide * high).fill(65535), buckets = [];
      let start = cellOf(x, z);
      if (!free[start]) { let least = 1e9; const ci = start % wide, cj = Math.floor(start / wide), from = start; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const i = ci + a, j = cj + b; if (i < 0 || j < 0 || i >= wide || j >= high || !free[j * wide + i] || a * a + b * b >= least) continue; least = a * a + b * b; start = j * wide + i; } if (start === from) start = from; }
      far[start] = 0; buckets[0] = [start];
      for (let d = 0; d < buckets.length; d++) for (const c of buckets[d] || []) {
        if (far[c] !== d) continue;
        const i = c % wide, j = (c - i) / wide;
        for (const [a, b, cost] of SIDES) {
          const p = i + a, q = j + b, n = q * wide + p;
          if (p < 0 || q < 0 || p >= wide || q >= high || !free[n] || far[n] <= d + cost || a && b && (!free[j * wide + p] || !free[q * wide + i])) continue;
          far[n] = d + cost;
          (buckets[d + cost] ||= []).push(n);
        }
      }
      kit.fields.set(id, { far, at: t });
      return far;
    }
    // Nothing solid between two places, with room to walk.
    function clear(x, z, a, b, r = R) {
      const long = Math.hypot(a - x, b - z), n = Math.ceil(long / .3);
      for (let k = 1; k < n; k++) if (!kit.free[cellOf(x + (a - x) * k / n, z + (b - z) * k / n)]) return false;
      return true;
    }
    function heading(o, target) {
      if (Math.hypot(target.x - o.x, target.z - o.z) < 9 && clear(o.x, o.z, target.x, target.z)) return [target.x - o.x, target.z - o.z];
      const far = field(target.id, target.x, target.z), { wide, high } = kit, c = cellOf(o.x, o.z), i = c % wide, j = (c - i) / wide;
      let best = far[c] === 65535 ? 65534 : far[c], to = null;
      // Two cells ahead, which rounds off the corners.
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
        const p = i + a, q = j + b;
        if (!a && !b || p < 0 || q < 0 || p >= wide || q >= high) continue;
        const d = far[q * wide + p] + Math.hypot(a, b) * 1.2;
        if (d < best && ((Math.abs(a) < 2 && Math.abs(b) < 2) || clear(o.x, o.z, X0 + (p + .5) * STEP, Z0 + (q + .5) * STEP))) { best = d; to = [X0 + (p + .5) * STEP - o.x, Z0 + (q + .5) * STEP - o.z]; }
      }
      return to || [target.x - o.x, target.z - o.z];
    }
    const inBasin = (x, z) => { const b = kit?.map.basin; return !!b && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1; };
    const floorAt = (x, z) => inBasin(x, z) ? kit.map.basin.floor : 0;
    function keepOut(o, r) {
      for (const b of kit.boxes) {
        if (!b.enabled || b.y0 > 1.6) continue;
        const cx = clamp(o.x, b.minX, b.maxX), cz = clamp(o.z, b.minZ, b.maxZ), dx = o.x - cx, dz = o.z - cz, far = Math.hypot(dx, dz);
        if (far >= r) continue;
        if (far > .0001) { o.x = cx + dx / far * r; o.z = cz + dz / far * r; }
        else {
          const sides = [[o.x - b.minX, -1, 0], [b.maxX - o.x, 1, 0], [o.z - b.minZ, 0, -1], [b.maxZ - o.z, 0, 1]].sort((p, q) => p[0] - q[0])[0];
          o.x += sides[1] * (sides[0] + r); o.z += sides[2] * (sides[0] + r);
        }
      }
    }

    // ---------------------------------------------------------- the zombies
    const open = room => kit.rooms[room];
    // A new one in the passage outside an entryway of a room that can be reached.
    function spawn(targets, { hp, speed }) {
      const slot = Array.from({ length: MOST }, (_, i) => i).find(i => !zombies.some(o => o.slot === i));
      if (slot === undefined) return null;
      const near = e => Math.min(...targets.map(p => Math.hypot(p.x - e.x, p.z - e.z)), 60);
      const ways = kit.entries.filter(e => open(e.room)).map(e => ({ e, worth: 1 / (3 + near(e)) / (1 + zombies.filter(o => o.e === e.i && o.mode !== 'hunt').length * .8) }));
      let pick = Math.random() * ways.reduce((sum, w) => sum + w.worth, 0), way = ways[0];
      for (const w of ways) { pick -= w.worth; if (pick <= 0) { way = w; break; } }
      if (!way) return null;
      const { e } = way, side = Math.random() < .5 ? -1 : 1, off = side * (3.6 + Math.random() * 3), x = e.x - e.nx * 1.5 + (e.nz ? off : 0), z = e.z - e.nz * 1.5 + (e.nx ? off : 0);
      const o = { id: ++count, slot, x: clamp(x, X0 - PASSAGE + .5, X1 + PASSAGE - .5), z: clamp(z, Z0 - PASSAGE + .5, Z1 + PASSAGE - .5), yaw: 0, hp, full: hp, speed, e: e.i, mode: 'come' };
      zombies.push(born(o));
      return o;
    }
    // What does not matter to the others follows from the number.
    function born(o) {
      const roll = dice(o.id * 7 + 13), sets = Zombie.CLOTHES[kit.map.basin ? 'pool' : 'office'], clothes = sets[Math.floor(roll() * sets.length)];
      return Object.assign(o, { y: 0, pace: 0, stride: roll() * 2, swing: 0, swung: false, rest: 0, hurt: 0, tear: 0, reach: .1, fallen: null, way: 1, sunk: 0, seed: o.id * 1.37 % 97, scale: .94 + roll() * .13, shirt: clothes[0], legs: clothes[1], groan: 1 + roll() * 5, side: (roll() - .5) * .5, awake: 1, pull: 0 });
    }
    function strike(o, target) { o.swing = .001; o.swung = false; o.prey = target.id; events.push({ k: 'swing', o }); }
    // The one player's game that leads decides where they go.
    function think(o, dt, targets) {
      let target = null, least = 1e9;
      const stun = o.hurt > .45;
      if (o.mode === 'hunt') for (const p of targets) { const far = Math.hypot(p.x - o.x, p.z - o.z) + (p.id === o.prey ? -1.5 : 0); if (far < least) { least = far; target = p; } }
      let wx = 0, wz = 0, want = o.speed, face = null;
      const e = kit.entries[o.e];
      if (o.mode === 'come') {
        // Along the passage to the entryway, side by side if there are several.
        const ax = e.x - e.nx * .62 + (e.nz ? o.side : 0), az = e.z - e.nz * .62 + (e.nx ? o.side : 0);
        wx = ax - o.x; wz = az - o.z;
        if (Math.hypot(wx, wz) < .3) { o.mode = e.left ? 'tear' : 'pass'; o.pull = 0; }
      } else if (o.mode === 'tear') {
        want = 0; face = Math.atan2(-e.nx, -e.nz);
        const prey = targets.find(p => Math.hypot(p.x - e.x, p.z - e.z) < 1.45);
        if (prey && !o.swing && t > o.rest) { if (Math.random() < dt * 1.1) strike(o, prey); }
        if (!stun && !o.swing) o.pull += dt;
        if (!e.left) o.mode = 'pass';
        else if (o.pull > Math.max(1.15, 2.3 - rules.round * .08)) { o.pull = 0; events.push({ k: 'board', e: e.i, n: e.left - 1 }); }
      } else if (o.mode === 'pass') {
        if (e.left && (o.x - e.x) * e.nx + (o.z - e.z) * e.nz < -.35) o.mode = 'come';
        const ax = e.x + e.nx * .85, az = e.z + e.nz * .85, off = e.nx ? o.z - e.z : o.x - e.x;
        wx = ax - o.x; wz = az - o.z;
        if (Math.abs(off) > .4) { if (e.nx) wx = 0; else wz = 0; }
        want = Math.min(want, 1.7);
        if ((o.x - e.x) * e.nx + (o.z - e.z) * e.nz > .6) o.mode = 'hunt';
      } else if (target) {
        [wx, wz] = heading(o, target);
        if (least < 1.18) { want = 0; face = Math.atan2(o.x - target.x, o.z - target.z); }
        if (least < 1.36 && !o.swing && t > o.rest && !stun) strike(o, target);
      } else want = 0;
      if (stun) want *= .25;
      if (o.swing) want *= .35;
      const long = Math.hypot(wx, wz);
      if (long > .01 && want > 0) {
        face = Math.atan2(-wx, -wz);
        const off = Math.abs(bend(o.yaw, face)), go = want * (off > 1.2 ? .3 : 1);
        o.pace += (go - o.pace) * (1 - Math.exp(-dt * 6));
        const step = Math.min(long, o.pace * dt);
        o.x += wx / long * step; o.z += wz / long * step;
      } else o.pace += (0 - o.pace) * (1 - Math.exp(-dt * 9));
      if (face !== null) o.yaw += clamp(bend(o.yaw, face), -dt * 7, dt * 7);
      // Not through one another, nor through walls.
      for (const other of zombies) {
        if (other === o || other.fallen !== null) continue;
        const dx = o.x - other.x, dz = o.z - other.z, far = Math.hypot(dx, dz);
        if (far > .58 || far < .0001 || o.mode === 'pass' || other.mode === 'pass') continue;
        const push = (.58 - far) * .5 * Math.min(1, dt * 14);
        o.x += dx / far * push; o.z += dz / far * push;
      }
      if (o.mode === 'hunt') { keepOut(o, R); o.x = clamp(o.x, X0 + T + R, X1 - T - R); o.z = clamp(o.z, Z0 + T + R, Z1 - T - R); }
      // Halfway through the blow it lands, if the player is still there.
      if (o.swing && !o.swung && o.swing > .48) {
        o.swung = true;
        const prey = targets.find(p => p.id === o.prey);
        if (prey && Math.hypot(prey.x - o.x, prey.z - o.z) < 1.65) events.push({ k: 'bite', to: prey.id, o });
        o.rest = t + .75;
      }
    }
    const MODES = ['come', 'tear', 'pass', 'hunt'], round = (v, k = 100) => Math.round(v * k) / k;
    const report = () => zombies.filter(o => o.fallen === null).map(o => [o.id, o.slot, round(o.x), round(o.z), round(o.yaw), round(o.pace), MODES.indexOf(o.mode), round(o.swing), o.e, round(o.hp, 10), o.speed]);
    function follow(list) {
      for (const v of list) {
        const [id, slot, x, z, yaw, pace, mode, swing, e, hp, speed] = v;
        let o = zombies.find(o => o.id === id);
        if (!o) {
          if (!(slot >= 0 && slot < MOST) || kit.gone.has(id)) continue;
          const old = zombies.findIndex(o => o.slot === slot);
          if (old >= 0) zombies.splice(old, 1);
          o = born({ id, slot, x, z, yaw, hp, full: hp, speed, e, mode: MODES[mode] });
          zombies.push(o);
          count = Math.max(count, id);
        }
        if (o.fallen !== null) continue;
        Object.assign(o, { to: { x, z, yaw, pace }, mode: MODES[mode] || 'hunt', e: ENTRIES[e] ? e : 0, hp, speed });
        if (swing > 0 && !o.swing) { o.swing = Math.max(.001, swing); o.swung = true; events.push({ k: 'swing', o }); }
      }
      const there = new Set(list.map(v => v[0]));
      for (let i = zombies.length - 1; i >= 0; i--) if (zombies[i].fallen === null && !there.has(zombies[i].id)) { crowd.hide(zombies[i].slot); zombies.splice(i, 1); }
    }
    function trail(o, dt) {
      if (!o.to) return;
      const k = 1 - Math.exp(-dt * 10);
      if (Math.hypot(o.to.x - o.x, o.to.z - o.z) > 3) { o.x = o.to.x; o.z = o.to.z; }
      o.x += (o.to.x - o.x) * k; o.z += (o.to.z - o.z) * k;
      o.to.x -= Math.sin(o.to.yaw) * o.to.pace * dt; o.to.z -= Math.cos(o.to.yaw) * o.to.pace * dt;
      o.yaw += bend(o.yaw, o.to.yaw) * k;
      o.pace += (o.to.pace - o.pace) * k;
    }
    // Struck down. way: direction of the blow, so that it falls with it.
    function fell(id, wx = 0, wz = 0) {
      kit.gone.add(id);
      const o = zombies.find(o => o.id === id);
      if (!o || o.fallen !== null) return null;
      o.fallen = 0;
      o.way = -Math.sin(o.yaw) * wx - Math.cos(o.yaw) * wz > .2 ? -1 : 1;
      return o;
    }

    // Everything by the clock of the game, which stands still while the menu is open.
    function advance(dt, common, pos) {
      if (!kit) return;
      pace = dt;
      t += dt;
    }
    // targets: the players who can be hunted: [{ id, x, z }].
    function play(dt, targets) {
      for (const o of zombies) if (o.fallen === null) { if (rules.lead) think(o, dt, targets); else trail(o, dt); }
      for (let i = zombies.length - 1; i >= 0; i--) {
        const o = zombies[i];
        if (o.fallen !== null) {
          o.fallen += dt;
          o.sunk = smooth(o.fallen, 3.2, 4.6) * .5;
          if (o.fallen > 4.6) { crowd.hide(o.slot); zombies.splice(i, 1); continue; }
        } else {
          if (o.swing) { o.swing += dt / .82; if (o.swing >= 1) o.swing = 0; }
          o.hurt = Math.max(0, o.hurt - dt * 2.4);
          o.stride += dt * o.pace / (o.pace > 2 ? 1.05 : .62);
          const close = o.mode === 'hunt' && targets.some(p => Math.hypot(p.x - o.x, p.z - o.z) < 5) ? 1 : .15 + (o.id % 3) * .25;
          o.reach += (close - o.reach) * (1 - Math.exp(-dt * 3));
          o.tear += ((o.mode === 'tear' && kit.entries[o.e].left && !o.swing ? 1 : 0) - o.tear) * (1 - Math.exp(-dt * 7));
          o.groan -= dt;
          if (o.groan < 0) { o.groan = 3.5 + Math.random() * 7; events.push({ k: 'groan', o }); }
        }
        o.y += (floorAt(o.x, o.z) - o.y) * (1 - Math.exp(-dt * 9));
        if (inBasin(o.x, o.z) && o.fallen === null && o.pace > .3) { o.wake = (o.wake || 0) - dt; if (o.wake < 0) { o.wake = .55; ripple(o.x, o.z, .7); if (Math.random() < .35) heard.push({ kind: 'wade', x: o.x, z: o.z }); } }
        const room = roomAt(o.x, o.z), shade = (room < 0 ? .22 : (kit.map.basin ? 1.25 : 1.15) + 1.0 * Math.min(1, spill(kit.lamps, o.x, o.z, room))) * kit.glow;
        crowd.pose(o.slot, { x: o.x, y: o.y, z: o.z, yaw: o.yaw, scale: o.scale, seed: o.seed, stride: o.stride, pace: o.pace, reach: o.reach, swing: o.swing, tear: o.tear, hurt: o.hurt, fallen: o.fallen, way: o.way, sunk: o.sunk, shade, shirt: o.shirt, legs: o.legs, awake: room < 0 ? 1.5 : 1, time: t });
      }
      crowd.flush();
    }
    function hitBy(ray, range) {
      let best = null;
      if (kit) for (const o of zombies) {
        const hit = o.fallen === null && crowd.struck(o.slot, ray.origin, ray.direction, best ? best.distance : range);
        if (hit) best = { ...hit, zombie: o };
      }
      return best;
    }

    // ---------------------------------------------------------- boards and shutters
    const flying = new Set(), dummy = new THREE.Object3D();
    function setBoards(e, n, quick) {
      const entry = kit.entries[e];
      if (!entry || !(n >= 0 && n <= PLANKS)) return;
      while (entry.left > n) { const plank = entry.planks[--entry.left], out = Math.random() < .5 ? 1 : -1; Object.assign(plank, { on: false, at: 0, drop: quick ? null : { v: new THREE.Vector3(-entry.nx * (.6 + Math.random()), .8 + Math.random(), -entry.nz * (.6 + Math.random())), spin: out * (3 + Math.random() * 4), age: 0 } }); flying.add(plank); plank.i = e * PLANKS + entry.left; plank.entry = entry; }
      while (entry.left < n) { const plank = entry.planks[entry.left]; Object.assign(plank, { on: true, at: quick ? 1 : 0, drop: null, i: e * PLANKS + entry.left, entry }); flying.add(plank); entry.left++; }
    }
    const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);
    function moveBoards(dt) {
      if (!flying.size) return;
      for (const plank of flying) {
        dummy.position.copy(plank.place); dummy.rotation.copy(plank.turn); dummy.scale.setScalar(1);
        if (plank.on) {
          // Raised from the floor and pressed home.
          plank.at = Math.min(1, plank.at + dt / .34);
          const k = 1 - smooth(plank.at, 0, 1);
          dummy.position.x += plank.entry.nx * k * .55; dummy.position.z += plank.entry.nz * k * .55; dummy.position.y -= k * .35; dummy.rotation.z += k * .7;
          if (plank.at >= 1) flying.delete(plank);
        } else if (plank.drop) {
          const d = plank.drop;
          d.age += dt;
          dummy.position.addScaledVector(d.v, d.age); dummy.position.y -= 4.9 * d.age * d.age; dummy.rotation.z += d.spin * d.age; dummy.rotation.x += d.age * 2;
          if (dummy.position.y < .05) { plank.drop = null; continue; }
        } else { kit.planks.setMatrixAt(plank.i, nowhere); flying.delete(plank); continue; }
        dummy.updateMatrix();
        kit.planks.setMatrixAt(plank.i, dummy.matrix);
      }
      kit.planks.instanceMatrix.needsUpdate = true;
    }
    function openDoor(i, quick) {
      const door = kit.doors[i];
      if (!door || door.open) return false;
      door.open = true;
      door.box.enabled = false;
      if (quick) door.up = 1;
      for (const room of door.rooms) kit.rooms[room] = true;
      // The rooms at the end stand open to each other.
      if (kit.rooms[3] || kit.rooms[4]) kit.rooms[3] = kit.rooms[4] = true;
      chart();
      return true;
    }

    // ---------------------------------------------------------- the hooks
    const local = { near: -1, far: 0 };
    function slab(o, d, b) {
      let near = -Infinity, far = Infinity, at = 0, to = 0;
      const low = [b.minX, b.y0, b.minZ], high = [b.maxX, b.y1, b.maxZ];
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]) < 1e-9) { if (o[k] < low[k] || o[k] > high[k]) return null; continue; }
        const a = (low[k] - o[k]) / d[k], c = (high[k] - o[k]) / d[k], n = Math.min(a, c), f = Math.max(a, c);
        if (n > near) { near = n; at = k; }
        if (f < far) { far = f; to = k; }
      }
      return near > far || near < 0 ? null : [near, at];
    }
    function trace(origin, direction, range) {
      if (!kit) return null;
      const o = [origin.x, origin.y, origin.z], d = [direction.x, direction.y, direction.z], { map: { roof, basin } } = kit;
      let best = null;
      const take = (distance, k, more) => { if (distance < 0 || distance > range || best && distance >= best.distance) return; const normal = new THREE.Vector3(); normal.setComponent(k, -Math.sign(d[k])); best = { distance, normal, water: false, metal: false, ...more }; };
      for (const b of kit.boxes) if (b.enabled) { const hit = slab(o, d, b); if (hit) take(hit[0], hit[1], b.metal ? { metal: true } : null); }
      if (d[1] > 1e-6) take((roof - o[1]) / d[1], 1);
      if (d[1] < -1e-6) {
        const down = -o[1] / d[1], x = o[0] + d[0] * down, z = o[2] + d[2] * down;
        if (inBasin(x, z)) { const w = (basin.water - o[1]) / d[1]; take(Math.max(0, w), 1, { water: true }); } else take(down, 1);
      }
      return best;
    }
    function ripple(x, z, strength) { const s = kit?.shared; if (s) s.ripples.value[ripples++ % 8].set(x, z, s.time.value, Math.min(1.6, strength)); }
    function update() {
      if (!kit || !group.visible) return;
      if (kit.shared) kit.shared.time.value = t;
      moveBoards(pace);
      for (const door of kit.doors) {
        const to = door.open ? 1 : 0;
        if (door.up !== to || door.leaf.visible === door.open) {
          door.up = clamp(door.up + pace / 1.3, 0, to);
          door.leaf.scale.y = 1 - .985 * smooth(door.up, 0, 1);
          door.leaf.position.y = DOOR.h - DOOR.h / 2 * door.leaf.scale.y;
          for (const plate of door.plates) plate.visible = door.up < .15;
          door.leaf.visible = door.up < 1 || !door.open;
        }
      }
      const { blink } = kit;
      if (blink > 0) { kit.blink = Math.max(0, blink - pace); kit.glow = kit.blink ? options.flicker === 'OFF' ? 1 : options.flicker === 'REDUCED' ? .8 : Math.sin(kit.blink * 41) * Math.sin(kit.blink * 17) > -.1 ? .25 : 1 : 1; kit.flicker(kit.glow); }
    }

    return {
      group, crowd, zombies, events, heard, me, rules, PLANKS, MOST,
      enter(seed) {
        const { map } = read(seed);
        if (kit) group.remove(kit.group);
        kit = kits[map] ||= buildMap(map);
        group.add(kit.group);
        Object.assign(kit, { rooms: [true, false, false, false, false], gone: new Set(), glow: 1, blink: 0 });
        kit.flicker(1);
        for (const door of kit.doors) { door.open = false; door.up = 0; door.box.enabled = true; door.leaf.visible = true; door.leaf.scale.y = 1; door.leaf.position.y = DOOR.h / 2; for (const plate of door.plates) plate.visible = true; }
        zombies.length = events.length = heard.length = 0;
        count = 0;
        for (let i = 0; i < MOST; i++) crowd.hide(i);
        crowd.flush();
        for (const e of kit.entries) { e.left = 0; setBoards(e.i, PLANKS, true); }
        moveBoards(1);
        chart();
        t = 0;
        group.visible = true;
        return { ...START };
      },
      leave() { group.visible = false; events.length = heard.length = 0; },
      update, advance, play, spawn, fell, hitBy, report, follow, setBoards, openDoor, trace, ripple, floorAt,
      blink() { kit.blink = 1.4; },
      get clock() { return t; }, set clock(v) {}, get kit() { return kit; }, get map() { return kit?.map; }, get doors() { return kit.doors; }, get entries() { return kit.entries; }, get wares() { return kit.wares; },
      ready: () => !!kit, reflect() {}, pending: 0, waterLevel: BASIN.water, wet: false,
      collide(pos, r) {
        if (!kit) return;
        const o = { x: pos.x, z: pos.z };
        // They are in the way, but not like a wall.
        for (const z of zombies) { if (z.fallen !== null || z.mode !== 'hunt') continue; const dx = o.x - z.x, dz = o.z - z.z, far = Math.hypot(dx, dz); if (far < .56 && far > .0001) { o.x += dx / far * (.56 - far) * .5; o.z += dz / far * (.56 - far) * .5; } }
        for (let k = 0; k < 2; k++) keepOut(o, r);
        // Nobody leaves through an entryway.
        pos.x = clamp(o.x, X0 + T + r, X1 - T - r); pos.z = clamp(o.z, Z0 + T + r, Z1 - T - r);
      },
      ground: floorAt, bottom: floorAt, footing: floorAt, level: () => BASIN.water,
      depth: (x, z) => inBasin(x, z) ? BASIN.water - BASIN.floor : 0,
      settle: (x, z) => floorAt(x, z),
      reach: () => null,
      start: () => ({ ...START }),
      mood(x, y, z) {
        const room = roomAt(x, z), k = .55 + .5 * Math.min(1, spill(kit.lamps, x, z, room)), s = kit.map.basin ? [k * .70, k * .76, k * .76] : [k, k, k * .96];
        return { name: 'game', red: 0, density: kit.map.basin ? .030 : .034, stray: [1, 1, 1], light: s };
      },
      flow: () => [0, 0], drench: () => 0, roar: (x, z) => 0, swims: () => false, slideNear: () => null, denNear: () => null, shaftNear: () => null, whirlAt: () => null,
      findHall: () => null, conjure: () => false, stir() {}, watch() {}, openDrain() {}, strike() {}, afloatNear: () => [], floatOf: () => null, order() {}, vanish() {},
      set crowdOf(list) {}, set onRift(call) {}, set onGone(call) {}
    };
  }
  // What things cost: the first time, and rounds for a gun one has already.
  const PRICES = { pistol: [0, 250], shotgun: [1000, 500], m4a1: [1500, 750], water: [2500], bench: [5000] };
  window.Zombies = { create, MAPS, ROOMS, DOORS, ENTRIES, WARES, PRICES, PLANKS, seedOf, read, START };
})();
