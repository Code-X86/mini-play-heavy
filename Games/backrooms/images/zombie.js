// The ones who never found the way out: a crowd of walking figures, built from code.
// All of them are drawn together. One set of joints is put into each figure's pose in turn, and the
// places of its parts are copied into instanced meshes, so twenty of them cost no more than one.
//
//   const crowd = Zombie.create(THREE, 24);
//   crowd.pose(i, { x, y, z, yaw, scale, seed, stride, pace, reach, swing, tear, hurt, fallen, way, sunk, shade, shirt, legs, awake });
//   crowd.hide(i); crowd.flush();
//   crowd.struck(i, origin, direction, range)  ->  { distance, head } or null
(function () {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const bump = (x, y, r) => Math.exp(-(x * x + y * y) / (r * r));
  const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
  function noise(x, y, z) {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = v => v * v * (3 - 2 * v), u = f(x - i), v = f(y - j), w = f(z - k);
    const at = (a, b, c) => hash(i + a, j + b, k + c);
    return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v), mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w);
  }
  const rough = (x, y, z, f) => noise(x * f, y * f, z * f) * .6 + noise(x * f * 2.3, y * f * 2.3, z * f * 2.3) * .4;

  // ------------------------------------------------------------ surfaces
  // Colours are linear. kind 0: skin and all that keeps its colour, 1: shirt, 2: trousers. glow: the eyes. gore: how bloody.
  const SKIN = [.265, .270, .195], PALE = [.36, .35, .27], DARK = [.055, .035, .028], WET = [.16, .010, .008], BONE = [.52, .47, .34], SHOE = [.035, .030, .026];
  const blend = (a, b, k) => a.map((v, i) => mix(v, b[i], clamp(k, 0, 1)));
  // Blotches, grime, cloth and most of the blood are drawn by the shader, differently for each figure.
  const flesh = (x, y, z) => blend(SKIN, PALE, smooth(.35, .75, rough(x + 3, y, z, 9)));
  const FOLD = (x, y, z, a) => .82 + .22 * noise(a * 2.2, y * 13, 2) + .10 * noise(x * 30, y * 30, z * 30);

  function sheet() { return { position: [], color: [], part: [], index: [] }; }
  // Rings of an outline drawn along y, joined into a skin. rings: [y, half width, half depth, x, z, squareness].
  function loft(out, rings, { around = 18, steps = 22, move = null, paint, start = 0 }) {
    const count = rings.length - 1, first = out.position.length / 3, spline = (k, t) => {
      const i = Math.min(count - 1, Math.floor(t)), f = t - i, at = n => rings[clamp(n, 0, count)][k] ?? (k === 5 ? 2.2 : 0);
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      return b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    };
    for (let s = 0; s <= steps; s++) {
      const t = s / steps * count, [y, rx, rz, cx, cz, n] = [0, 1, 2, 3, 4, 5].map(k => spline(k, t));
      for (let j = 0; j <= around; j++) {
        const a = j / around * TAU, c = Math.cos(a), q = Math.sin(a), e = 2 / Math.max(1.6, n);
        let p = [cx + Math.max(0, rx) * Math.sign(c) * Math.abs(c) ** e, y, cz + Math.max(0, rz) * Math.sign(q) * Math.abs(q) ** e];
        if (move) p = move(p, a, t / count) || p;
        const [color, kind = 0, glow = 0, gore = 0] = paint(p[0], p[1], p[2], a, t / count);
        out.position.push(...p); out.color.push(...color); out.part.push(kind + start, glow, gore);
      }
    }
    const wide = around + 1, down = rings[count][0] < rings[0][0];
    for (let s = 0; s < steps; s++) for (let j = 0; j < around; j++) {
      const p = first + s * wide + j, q = p + wide;
      if (down) out.index.push(p, p + 1, q, p + 1, q + 1, q); else out.index.push(p, q, p + 1, p + 1, q, q + 1);
    }
    return out;
  }
  // A rounded finger or tooth: from a to b, thinner towards the end.
  function spike(out, a, b, r0, r1, color, sides = 6) {
    const first = out.position.length / 3, d = b.map((v, i) => v - a[i]), l = Math.hypot(...d), w = d.map(v => v / l);
    const u0 = Math.abs(w[1]) < .9 ? [w[2], 0, -w[0]] : [0, -w[2], w[1]], ul = Math.hypot(...u0), u = u0.map(v => v / ul), v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    for (const [t, r] of [[0, r0], [.55, r0 * .95], [.9, r1], [1, 0]]) for (let j = 0; j < sides; j++) {
      const s = j / sides * TAU, c = Math.cos(s) * r, q = Math.sin(s) * r;
      out.position.push(...[0, 1, 2].map(k => a[k] + d[k] * t + u[k] * c + v[k] * q)); out.color.push(...(t > .8 && r1 < r0 * .6 ? blend(color, DARK, .6) : color)); out.part.push(0, 0, .25);
    }
    for (let s = 0; s < 3; s++) for (let j = 0; j < sides; j++) { const p = first + s * sides + j, q = first + s * sides + (j + 1) % sides; out.index.push(p, p + sides, q, q, p + sides, q + sides); }
  }
  function mesh(THREE, out) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(out.color, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(out.part, 3));
    g.setIndex(out.index);
    g.computeVertexNormals();
    return g;
  }
  // The two ends of a loft meet: their normals are made one.
  function seal(g, rows) {
    const n = g.attributes.normal;
    for (const [first, steps, around] of rows) for (let s = 0; s <= steps; s++) {
      const a = first + s * (around + 1), b = a + around, x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
      n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
    }
    return g;
  }

  // ------------------------------------------------------------ the parts, each about its joint; the face looks to -z
  function parts(THREE) {
    const torn = (x, y, z, a, at, by) => y < at + by * (noise(a * 3.1, 4, 1) - .5) * 2;
    const make = {};

    { // Belly and seat, up to the lowest ribs. The shirt hangs out.
      const out = sheet();
      loft(out, [[.23, .134, .094, 0, .002, 2.5], [.12, .138, .102, 0, -.002, 2.5], [.03, .146, .104, 0, .004, 2.6], [-.05, .156, .112, 0, .008, 2.5], [-.115, .150, .108, 0, .010, 2.4], [-.165, .10, .086, 0, .008, 2.2], [-.185, .0, .0, 0, .008, 2]], {
        around: 24, steps: 26,
        move: (p, a) => { const hem = p[1] < -.02 && p[1] > -.075 && !torn(...p, a, -.055, .03) ? 1.10 : 1; return [p[0] * hem, p[1], (p[2]) * hem]; },
        paint: (x, y, z, a) => {
          const shirt = !torn(x, y, z, a, -.055, .03), belt = y > -.035 && y < .0, f = FOLD(x, y, z, a);
          if (shirt) return [[f, f, f], 1, 0, .22];
          return [[f, f, f].map(v => v * (belt ? .3 : 1)), 2, 0, .05];
        }
      });
      make.belly = seal(mesh(THREE, out), [[0, 26, 24]]);
    }
    { // Chest and shoulders, with the neck; a tie, and one side torn open to the ribs.
      const out = sheet(), wound = (x, y, z) => z < 0 ? bump((x - .075) * 1.1, y - .10, .062) : 0;
      loft(out, [[-.05, .134, .096, 0, .002, 2.5], [.06, .160, .114, 0, -.002, 2.5], [.15, .186, .126, 0, .000, 2.5], [.235, .212, .122, 0, .010, 2.6], [.295, .206, .104, 0, .018, 2.4], [.332, .142, .084, 0, .018, 2.2], [.358, .074, .066, 0, .008, 2], [.405, .058, .062, 0, -.014, 2], [.45, .054, .058, 0, -.030, 2]], {
        around: 30, steps: 38,
        move: ([x, y, z], a) => {
          const w = wound(x, y, z), rib = w > .25 ? .006 * Math.sin(y * 150) : 0, neck = y > .335 && y < .358 ? 1.10 : 1;
          return [x * neck, y, z * neck + w * .034 - rib];
        },
        paint: (x, y, z, a) => {
          if (y > .352) return [flesh(x, y, z), 0, 0, .1 + .5 * smooth(.40, .35, y)];
          const w = wound(x, y, z);
          const f = FOLD(x, y, z, a);
          return [[f, f, f], 1, 0, .08 + .22 * smooth(.22, .36, y) + .95 * smooth(.12, .7, w)];
        }
      });
      // The tie, pulled askew.
      loft(out, [[.330, .0, .0, 0, -.074, 2.4], [.322, .017, .010, 0, -.078, 2.4], [.296, .011, .008, .002, -.096, 2.4], [.200, .018, .006, .006, -.120, 2.8], [.060, .026, .006, .016, -.121, 2.8], [-.02, .029, .005, .024, -.112, 2.8], [-.055, .0, .0, .027, -.108, 2.4]], { around: 10, steps: 16, paint: () => [[.060, .014, .020], 0, 0, .05] });
      // Ribs in the wound.
      for (let k = 0; k < 4; k++) { const y = .058 + k * .027; spike(out, [.040, y - .006, -.097 - k * .003], [.112, y + .008, -.088 - k * .003], .0062, .0050, BONE); }
      make.chest = seal(mesh(THREE, out), [[0, 38, 30]]);
    }
    { // The head, about the top of the neck.
      const out = sheet(), eyes = (x, y) => Math.max(bump(x - .034, y - .108, .021), bump(x + .034, y - .108, .021));
      const mouth = (x, y) => bump(x / 1.25, (y - .026) / 1.0, .027);
      loft(out, [[-.028, .0, .0, 0, -.030, 2], [-.022, .034, .040, 0, -.040, 2.1], [.004, .054, .066, 0, -.032, 2.2], [.045, .066, .086, 0, -.014, 2.2], [.09, .073, .095, 0, -.004, 2.2], [.135, .078, .101, 0, .004, 2.15], [.185, .072, .092, 0, .010, 2.1], [.222, .044, .058, 0, .012, 2], [.236, .0, .0, 0, .012, 2]], {
        around: 44, steps: 52,
        move: ([x, y, z], a) => {
          if (z > .03) return [x, y, z];
          const face = smooth(.02, -.03, z), s = Math.abs(x);
          let d = -eyes(x, y) * .021;                                              // sockets
          d += bump(x, (y - .134) * 1.8, .055) * .007;                             // brow
          d += bump(x * 2.0, (y - .086) * .85, .022) * .017 - bump(x * 2.6, y - .064, .009) * .012; // what is left of the nose
          d -= bump(s - .050, y - .052, .022) * .012;                              // hollow cheeks
          d += bump(s - .050, y - .088, .016) * .005;
          d -= mouth(x, y) * .030;
          return [x * (1 - .05 * face * bump(0, y - .05, .03)), y, z - d * face];
        },
        paint: (x, y, z) => {
          let c = flesh(x, y, z);
          const front = z < -.02, e = eyes(x, y), m = mouth(x, y), hair = y > .150 + .035 * noise(x * 40, 2, z * 40) || z > .025 && y > .055 + .03 * noise(x * 50, 1, z * 50);
          if (hair && !(front && y < .165)) return [[.034, .027, .020].map(v => v * (.7 + .6 * noise(x * 160, y * 18, z * 160))), 3, 0, .1];
          if (front) {
            c = blend(c, [.05, .022, .024], smooth(.12, .5, e));
            c = blend(c, [.018, .003, .003], smooth(.30, .55, m));
            return [c, 0, 0, .02 + .95 * smooth(.08, .55, m) + .55 * smooth(.02, -.02, y) * smooth(.05, .0, Math.abs(x))];
          }
          return [c, 0, 0, .1];
        }
      });
      const rows = [[0, 52, 44]], ball = side => {
        const at = out.position.length / 3, x0 = side * .034, y0 = .107, z0 = -.0705, r = .0115;
        loft(out, [[y0 - r, 0, 0, x0, z0, 2], [y0 - r * .7, r * .72, r * .72, x0, z0, 2], [y0, r, r, x0, z0, 2], [y0 + r * .7, r * .72, r * .72, x0, z0, 2], [y0 + r, 0, 0, x0, z0, 2]], {
          around: 10, steps: 8, paint: (x, y, z) => { const p = bump(x - x0, y - y0, .0058) * (z < z0 ? 1 : 0); return [blend([.10, .085, .055], [.02, .01, .01], p), 0, .30 + .75 * p, -1]; }
        });
        rows.push([at, 8, 10]);
      };
      ball(1); ball(-1);
      for (let k = -3; k <= 3; k++) if (k !== 1) { const x = k * .0072; spike(out, [x, .0455, -.0790 + x * x * 9], [x, .0345 + .002 * (k & 1), -.0800 + x * x * 9], .0036, .0030, BONE, 5); }
      for (let k = -2; k <= 2; k++) if (k !== -1) { const x = k * .0074; spike(out, [x, .0035, -.0745 + x * x * 9], [x, .0140, -.0755 + x * x * 9], .0036, .0028, BONE, 5); }
      for (const s of [-1, 1]) loft(out, [[.070, .0, .0, s * .072, .010, 2], [.078, .008, .012, s * .077, .010, 2], [.100, .010, .019, s * .081, .013, 2], [.122, .006, .013, s * .081, .016, 2], [.128, 0, 0, s * .079, .016, 2]], { around: 8, steps: 8, paint: (x, y, z) => [flesh(x, y, z).map(v => v * .8), 0] });
      make.head = seal(mesh(THREE, out), rows);
    }
    { // Upper arm in a sleeve that ends in rags.
      const out = sheet();
      loft(out, [[.060, .0, .0, 0, 0, 2], [.044, .044, .050, 0, 0, 2.1], [0, .064, .074, 0, 0, 2.1], [-.10, .063, .067, 0, 0, 2.1], [-.20, .058, .061, 0, 0, 2.1], [-.285, .038, .040, 0, 0, 2.1], [-.300, 0, 0, 0, 0, 2]], {
        around: 16, steps: 24,
        move: ([x, y, z], a) => { const k = torn(x, y, z, a, -.215, .05) ? .84 : 1.05; return [x * k, y, z * k]; },
        paint: (x, y, z, a) => { if (torn(x, y, z, a, -.215, .05)) return [flesh(x, y, z), 0, 0, .1 + .5 * smooth(-.26, -.19, y)]; const f = FOLD(x, y, z, a); return [[f, f, f], 1, 0, .10 + .5 * smooth(-.12, -.22, y)]; }
      });
      make.upper = seal(mesh(THREE, out), [[0, 24, 16]]);
    }
    { // Forearm and hand. The palm faces the body, the fingers are half closed.
      const out = sheet();
      loft(out, [[.034, 0, 0, 0, 0, 2], [.022, .030, .032, 0, 0, 2.1], [-.03, .040, .041, 0, 0, 2.1], [-.09, .038, .039, 0, 0, 2.1], [-.18, .026, .029, 0, 0, 2.2], [-.235, .021, .027, 0, 0, 2.3], [-.275, .017, .036, 0, 0, 2.6], [-.325, .015, .042, 0, 0, 2.8], [-.338, .0, .0, 0, 0, 2.4]], {
        around: 14, steps: 26, paint: (x, y, z) => [flesh(x, y, z), 0, 0, .12 + .6 * smooth(-.18, -.33, y)]
      });
      for (let k = 0; k < 4; k++) {
        const z = -.032 + k * .0205, long = [.052, .060, .056, .044][k], skin = blend(flesh(k, 1, 2), WET, .35);
        const knee = [-.012, -.330 - long * .72, z - .004 + k * .002];
        spike(out, [0, -.320, z], knee, .0095, .0088, skin); spike(out, knee, [-.040, -.336 - long * 1.30, z + .002], .0088, .0036, skin);
      }
      spike(out, [-.004, -.262, -.030], [-.022, -.310, -.060], .0115, .0100, flesh(3, 1, 2)); spike(out, [-.022, -.310, -.060], [-.040, -.350, -.060], .0100, .0042, blend(flesh(3, 1, 2), WET, .4));
      make.fore = seal(mesh(THREE, out), [[0, 26, 14]]);
    }
    { // Thigh.
      const out = sheet();
      loft(out, [[.075, 0, 0, 0, 0, 2], [.055, .060, .070, 0, 0, 2.2], [0, .084, .096, 0, 0, 2.3], [-.14, .077, .088, 0, 0, 2.3], [-.30, .062, .070, 0, 0, 2.3], [-.42, .056, .062, 0, 0, 2.3], [-.47, .045, .050, 0, 0, 2.2], [-.485, 0, 0, 0, 0, 2]], {
        around: 18, steps: 22, paint: (x, y, z, a) => { const f = FOLD(x, y, z, a); return [[f, f, f], 2, 0, .05]; }
      });
      make.thigh = seal(mesh(THREE, out), [[0, 22, 18]]);
    }
    { // Shin, the end of the trouser leg, and the shoe.
      const out = sheet();
      loft(out, [[.050, 0, 0, 0, 0, 2], [.035, .046, .050, 0, 0, 2.2], [-.05, .056, .063, 0, .004, 2.2], [-.18, .055, .061, 0, .008, 2.2], [-.32, .055, .062, 0, .004, 2.2], [-.375, .058, .066, 0, .002, 2.2], [-.378, .036, .042, 0, .002, 2.1], [-.42, .034, .040, 0, .002, 2.1]], {
        around: 16, steps: 26,
        move: ([x, y, z], a) => torn(x, y, z, a, -.325, .045) ? [x * .66, y, z * .66] : null,
        paint: (x, y, z, a) => { if (torn(x, y, z, a, -.325, .045)) return [flesh(x, y, z), 0, 0, .4]; const f = FOLD(x, y, z, a) * mix(1, .72, smooth(-.1, -.36, y)); return [[f, f, f], 2, 0, .02 + .3 * smooth(-.25, -.36, y)]; }
      });
      const shoe = out.position.length / 3;
      loft(out, [[-.375, .030, .034, 0, .006, 2.1], [-.405, .042, .052, 0, -.004, 2.2], [-.440, .045, .098, 0, -.040, 2.4], [-.468, .049, .122, 0, -.056, 2.6], [-.486, .050, .126, 0, -.058, 2.7], [-.490, 0, 0, 0, -.05, 2.4]], {
        around: 18, steps: 16, paint: (x, y, z) => [blend(SHOE, [.10, .085, .055], smooth(.5, .8, rough(x, y, z, 20)) + smooth(-.46, -.49, y) * .5), 0]
      });
      make.shin = seal(mesh(THREE, out), [[0, 26, 16], [shoe, 16, 18]]);
    }
    return make;
  }

  function create(THREE, most) {
    const group = new THREE.Group(), made = parts(THREE), PAIRS = { upper: 2, fore: 2, thigh: 2, shin: 2 };
    group.name = 'zombies';
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82, metalness: 0 });
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute vec3 part;\nattribute vec3 shirt, legs, lit;\nvarying vec3 vPart, vAt;\nvarying vec2 vLit;\n' + shader.vertexShader.replace('#include <color_vertex>',
        'vColor = color * (part.x < .5 || part.x > 2.5 ? vec3(1.) : part.x < 1.5 ? shirt : legs);\nvPart = part; vLit = lit.xy;\nvAt = position + vec3(lit.z * 1.7, lit.z * 3.1, lit.z * .9);');
      shader.fragmentShader = ['varying vec3 vPart, vAt;', 'varying vec2 vLit;',
        'float zHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
        'float zNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);',
        '  return mix(mix(mix(zHash(i), zHash(i + vec3(1, 0, 0)), f.x), mix(zHash(i + vec3(0, 1, 0)), zHash(i + vec3(1, 1, 0)), f.x), f.y),',
        '    mix(mix(zHash(i + vec3(0, 0, 1)), zHash(i + vec3(1, 0, 1)), f.x), mix(zHash(i + vec3(0, 1, 1)), zHash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }',
        'float zMess(vec3 p) { vec3 q = vec3(p.x * .8 - p.z * .6, p.y, p.x * .6 + p.z * .8); return .5 * zNoise(p) + .28 * zNoise(q * 2.13 + 7.) + .15 * zNoise(p * 4.7 + 3.) + .07 * zNoise(q * 10.1); }', ''
      ].join('\n') + shader.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'if (vPart.z > -.5) {',
        '  float cloth = step(.5, vPart.x) * (1. - step(2.5, vPart.x)), mess = zMess(vAt * 11.), fine = zMess(vAt * 46.);',
        // Skin: bruises and veins. Cloth: sweat and dirt, darker towards its creases.
        '  vec3 skin = diffuseColor.rgb * mix(vec3(.62, .52, .60), vec3(1.12, 1.10, 1.), smoothstep(.36, .60, mess)) * (.78 + .44 * fine);',
        '  skin = mix(skin, skin * vec3(.45, .50, .62), smoothstep(.035, .0, abs(zMess(vAt * 17. + 4.) - .5)) * .55);',
        '  vec3 worn = diffuseColor.rgb * mix(vec3(.40, .34, .23), vec3(1.), smoothstep(.34, .62, zMess(vAt * 7. + 11.))) * (.72 + .5 * fine);',
        '  diffuseColor.rgb = mix(skin, worn, cloth);',
        // Dried at the edge, wet in the middle, with drops around it.
        '  float blood = zMess(vAt * vec3(9., 6.5, 9.) + 21.) + vPart.z * .27, drops = zNoise(vAt * 70.) * zNoise(vAt * 13. + 5.);',
        '  float dry = max(smoothstep(.615, .655, blood), smoothstep(.56, .64, drops) * .8), wet = smoothstep(.69, .76, blood);',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.046, .010, .007) * (.6 + .8 * fine), dry * .9);',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.078, .005, .004), wet * .7);',
        '}',
        'diffuseColor.rgb *= vLit.x;'].join('\n'))
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1., .42, .07) * vPart.y * vPart.y * vLit.y * 1.1;');
    };
    material.customProgramCacheKey = () => 'zombie';
    const meshes = {}, shared = {};
    for (const [name, geometry] of Object.entries(made)) {
      const count = most * (PAIRS[name] || 1), one = new THREE.InstancedMesh(geometry, material, count);
      for (const [key, size] of [['shirt', 3], ['legs', 3], ['lit', 3]]) geometry.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(count * size), size));
      one.frustumCulled = false;
      one.castShadow = false;
      group.add(one);
      meshes[name] = one;
    }
    // A soft shade on the floor under each.
    const canvas = document.createElement('canvas'), c = canvas.getContext('2d');
    canvas.width = canvas.height = 64;
    const fade = c.createRadialGradient(32, 32, 2, 32, 32, 31);
    fade.addColorStop(0, 'rgba(0,0,0,.72)'); fade.addColorStop(.5, 'rgba(0,0,0,.36)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = fade; c.fillRect(0, 0, 64, 64);
    const flat = new THREE.PlaneGeometry(1.15, 1.15);
    flat.rotateX(-Math.PI / 2);
    const shades = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), most);
    shades.frustumCulled = false;
    group.add(shades);

    // The joints.
    const node = (parent, x, y, z) => { const n = new THREE.Object3D(); n.rotation.order = 'YXZ'; n.position.set(x, y, z); parent?.add(n); return n; };
    const root = node(null, 0, 0, 0), body = node(root, 0, 0, 0), belly = node(body, 0, .985, 0), chest = node(belly, 0, .16, 0), head = node(chest, 0, .430, -.034);
    const arm = [-1, 1].map(s => { const upper = node(chest, s * .214, .262, .010); return { upper, fore: node(upper, 0, -.275, 0) }; });
    const leg = [-1, 1].map(s => { const thigh = node(belly, s * .088, -.075, .004); return { thigh, shin: node(thigh, 0, -.425, 0) }; });
    const nothing = new THREE.Matrix4().makeScale(0, 0, 0), flatAt = new THREE.Matrix4(), at = new THREE.Vector3();
    const spots = Array.from({ length: most }, () => ({ on: false, head: new THREE.Vector3(), neck: new THREE.Vector3(), hips: new THREE.Vector3(), feet: [new THREE.Vector3(), new THREE.Vector3()], scale: 1 }));

    function hide(i) {
      if (spots[i].on === null) return;
      spots[i].on = null;
      for (const [name, one] of Object.entries(meshes)) for (let k = 0; k < (PAIRS[name] || 1); k++) one.setMatrixAt(i * (PAIRS[name] || 1) + k, nothing);
      shades.setMatrixAt(i, nothing);
    }
    // stride: how far it has walked, in steps. pace in m/s. reach, swing, tear, hurt: 0 to 1.
    // fallen: seconds since it was struck down, or null; way: 1 onto its back, -1 onto its face.
    function pose(i, s) {
      const { seed = 0, stride = 0, pace = 0, reach = 0, swing = 0, tear = 0, hurt = 0, fallen = null, way = 1, sunk = 0, scale = 1, time = 0 } = s;
      const own = k => hash(seed, k, 3.3) * 2 - 1, run = smooth(1.5, 3.6, pace), walk = smooth(.05, .5, pace), limp = .5 + .5 * own(1) * (1 - run);
      const p = stride * Math.PI, down = fallen === null ? 0 : smooth(0, .62, fallen) ** 1.7, slack = fallen === null ? 0 : smooth(0, .35, fallen), up = 1 - slack;
      root.position.set(s.x, s.y - sunk, s.z);
      root.rotation.y = s.yaw;
      root.scale.setScalar(scale);
      const amp = walk * mix(.34 + .1 * own(2), .82, run), roll = Math.sin(p);
      // Falling, the body turns about the feet; the knees give first.
      body.rotation.set((way > 0 ? 1 : -1) * down * 1.50, own(3) * .5 * down, own(4) * .22 * down);
      body.position.set(0, down * .10 + (Math.abs(Math.cos(p)) - .5) * .035 * walk * (1 + run) * up - .30 * Math.sin(Math.min(1, slack) * Math.PI) * (1 - down * .4) - .025 * run, 0);
      const lean = mix(.13 + .08 * own(5), .36, run) * up + .22 * tear * up;
      belly.rotation.set(-lean * .45 - .10 * hurt, roll * .10 * walk, roll * mix(.075, .04, run) * walk + own(6) * .06);
      chest.rotation.set(-lean * .75 + .38 * hurt - .20 * Math.sin(swing * Math.PI) + .05 * Math.sin(time * 1.3 + seed) * up, -roll * (.10 + .16 * run) * walk + .28 * Math.sin(swing * TAU) + .22 * Math.sin(time * 7 + seed) * tear, -roll * .05 * walk + own(7) * .09);
      head.rotation.set(lean * .95 + .10 * own(8) - .35 * hurt + .10 * Math.sin(time * 2.1 + seed * 3) * up + way * .3 * slack, own(9) * .22 + .16 * Math.sin(time * .9 + seed * 5) * up, own(10) * .38 * (1 - .6 * run) + .5 * own(11) * slack);
      arm.forEach(({ upper, fore }, k) => {
        const side = k ? 1 : -1, high = clamp(reach + .25 * own(12 + k), 0, 1.1), beat = Math.sin(p + (k ? 0 : Math.PI));
        // swing: up and over, and down again. tear: one hand after the other hauls at something in front.
        const cut = swing > 0 ? Math.sin(clamp(swing * 1.25 - k * .22, 0, 1) * Math.PI) : 0, haul = tear * (.5 + .5 * Math.sin(time * 7 + k * Math.PI + seed));
        const lift = up * mix(.12 + .35 * run + beat * amp * .55, 1.32 + .12 * Math.sin(time * 2.4 + k * 2 + seed) + beat * .10 * walk, high) + cut * 1.25 * up + (tear * 1.15 - high * tear * 1.32 + haul * .55) * up;
        upper.rotation.set(lift + slack * (.5 + .7 * own(14 + k)) + .5 * hurt, 0, side * (.10 + .10 * (own(16 + k) + 1) * (1 - high) + slack * (.75 + .35 * own(18 + k)) + .35 * hurt - .16 * high));
        fore.rotation.set(up * mix(.30 + .95 * run, .28 + .20 * (own(20 + k) + 1), high) + cut * .35 + haul * .95 * up + slack * .35, side * -.25 * high, 0);
      });
      leg.forEach(({ thigh, shin }, k) => {
        const q = p + (k ? 0 : Math.PI), drag = k ? 1 : mix(limp, 1, run), swingLeg = Math.sin(q), lift = Math.max(0, Math.cos(q));
        thigh.rotation.set(lean * .45 + up * (swingLeg * amp * drag + lift * .16 * walk * drag) + slack * (1 - down * .75) * (.75 + .2 * own(22 + k)), 0, (k ? 1 : -1) * (.03 + slack * .16));
        shin.rotation.set(-up * (.07 + lift * mix(.42, 1.35, run) * walk * drag + Math.max(0, -swingLeg) * .35 * walk) - slack * (1 - down * .72) * (1.3 + .3 * own(24 + k)), 0, 0);
      });
      root.updateMatrixWorld(true);
      const set = (name, k, from) => meshes[name].setMatrixAt(i * (PAIRS[name] || 1) + k, from.matrixWorld);
      set('belly', 0, belly); set('chest', 0, chest); set('head', 0, head);
      for (let k = 0; k < 2; k++) { set('upper', k, arm[k].upper); set('fore', k, arm[k].fore); set('thigh', k, leg[k].thigh); set('shin', k, leg[k].shin); }
      const spot = spots[i];
      spot.on = fallen === null; spot.scale = scale;
      spot.head.set(0, .105, -.01).applyMatrix4(head.matrixWorld); spot.neck.set(0, .25, 0).applyMatrix4(chest.matrixWorld); spot.hips.set(0, -.04, 0).applyMatrix4(belly.matrixWorld);
      leg.forEach(({ shin }, k) => spot.feet[k].set(0, -.36, 0).applyMatrix4(shin.matrixWorld));
      const wide = scale * (1 + .55 * down);
      at.copy(spot.hips).lerp(spot.neck, down * .4);
      flatAt.makeScale(wide, 1, wide).setPosition(at.x, s.y + .012 - sunk, at.z);
      shades.setMatrixAt(i, sunk > .02 ? nothing : flatAt);
      for (const [name, one] of Object.entries(meshes)) {
        const n = PAIRS[name] || 1, { shirt, legs, lit } = one.geometry.attributes;
        for (let k = i * n; k < i * n + n; k++) { shirt.setXYZ(k, ...s.shirt); legs.setXYZ(k, ...s.legs); lit.setXYZ(k, s.shade ?? 1, (s.awake ?? 1) * (1 - slack), seed % 17); }
      }
    }
    function flush() {
      shades.instanceMatrix.needsUpdate = true;
      for (const one of Object.values(meshes)) { one.instanceMatrix.needsUpdate = true; for (const key of ['shirt', 'legs', 'lit']) one.geometry.attributes[key].needsUpdate = true; }
    }

    // Where a ray meets the ball of a head or the round bar between two joints.
    const ray = new THREE.Ray(), onRay = new THREE.Vector3(), onBar = new THREE.Vector3();
    function struck(i, origin, direction, range) {
      const spot = spots[i];
      if (!spot.on) return null;
      ray.origin.copy(origin); ray.direction.copy(direction);
      if (ray.distanceSqToPoint(spot.hips) > 1.6) return null;
      let best = null;
      const take = (a, b, r, head) => {
        const gap = ray.distanceSqToSegment(a, b, onRay, onBar);
        if (gap > r * r) return;
        const distance = Math.max(0, onRay.distanceTo(origin) - Math.sqrt(r * r - gap));
        if (distance < range && (!best || head && distance < best.distance + .2 || distance < best.distance && !best.head)) best = { distance, head };
      };
      const k = spot.scale;
      take(spot.neck, spot.hips, .215 * k, false);
      for (const foot of spot.feet) take(spot.hips, foot, .115 * k, false);
      take(spot.head, spot.head, .145 * k, true);
      return best;
    }
    for (let i = 0; i < most; i++) { spots[i].on = false; hide(i); }
    flush();
    return { group, pose, hide, flush, struck, spots, material, most };
  }

  // What they were wearing: shirt and trousers.
  const CLOTHES = {
    office: [[[.40, .37, .29], [.050, .045, .040]], [[.17, .21, .25], [.038, .040, .050]], [[.30, .25, .16], [.085, .068, .046]], [[.20, .11, .085], [.042, .042, .046]], [[.17, .19, .13], [.062, .058, .050]]],
    pool: [[[.36, .055, .030], [.20, .028, .022]], [[.42, .42, .37], [.040, .065, .10]], [[.075, .20, .21], [.045, .054, .058]], [[.30, .21, .055], [.050, .050, .050]], [[.22, .27, .28], [.19, .034, .026]]]
  };
  window.Zombie = { create, CLOTHES };
})();
