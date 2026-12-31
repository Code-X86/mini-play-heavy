// Furniture and equipment for the Poolrooms, modelled in code.
// Every model is plain vertex data (position, normal, colour, finish, texture spot), so a
// hall can merge all of its props into one mesh. Models stand at the origin, front along +z.
(function () {
  'use strict';

  const ATLAS = 1024;
  // Areas of the shared texture: x, y, width, height.
  const REGIONS = {
    plain: [992, 992, 32, 32],
    rules: [0, 0, 440, 600],
    noDiving: [450, 0, 270, 360],
    deepWater: [730, 0, 290, 190],
    noRunning: [730, 200, 290, 160],
    wetFloor: [450, 370, 180, 300],
    drain: [640, 370, 180, 180],
    grate: [830, 370, 180, 180],
    channel: [640, 560, 370, 60],
    lifeguard: [640, 630, 370, 80],
    clock: [0, 610, 200, 200],
    depthShallow: [210, 610, 110, 110],
    depthMid: [325, 610, 110, 110],
    depthDeep: [210, 725, 110, 110],
    iconDive: [325, 725, 110, 110],
    slide: [640, 725, 370, 125],
    wavePool: [0, 856, 450, 164], lazyRiver: [460, 856, 264, 96], hotTub: [734, 856, 254, 94],
    lane1: [450, 680, 80, 80], lane2: [535, 680, 80, 80], lane3: [450, 765, 80, 80], lane4: [535, 765, 80, 80]
  };

  function drawAtlas(THREE) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ATLAS;
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, ATLAS, ATLAS);
    const navy = '#12507a', red = '#c1261d', ink = '#1c2a30';
    const area = (name, paint) => {
      const [x, y, w, h] = REGIONS[name];
      c.save();
      c.beginPath(); c.rect(x, y, w, h); c.clip();
      c.translate(x, y);
      paint(w, h);
      c.restore();
    };
    const text = (words, x, y, size, color, align = 'center', weight = 'bold') => {
      c.font = weight + ' ' + size + 'px Arial, Helvetica, sans-serif';
      c.fillStyle = color;
      c.textAlign = align;
      c.textBaseline = 'middle';
      c.fillText(words, x, y);
    };
    const frame = (w, h, color) => { c.strokeStyle = color; c.lineWidth = 6; c.strokeRect(9, 9, w - 18, h - 18); };
    // A figure entering the water head first, struck through.
    const diver = (x, y, s) => {
      c.save();
      c.translate(x, y); c.scale(s, s);
      c.strokeStyle = c.fillStyle = ink;
      c.lineCap = 'round';
      c.lineWidth = 11;
      c.beginPath(); c.moveTo(-26, -34); c.lineTo(2, -8); c.lineTo(22, 20); c.stroke();
      c.beginPath(); c.moveTo(-26, -34); c.lineTo(-46, -36); c.stroke();
      c.beginPath(); c.arc(15, -4, 8.5, 0, 7); c.fill();
      c.lineWidth = 6;
      c.beginPath();
      for (let k = 0; k <= 40; k++) c.lineTo(-52 + k * 2.6, 38 + Math.sin(k * .75) * 4);
      c.stroke();
      c.strokeStyle = red;
      c.lineWidth = 12;
      c.beginPath(); c.arc(0, 0, 66, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(-46, 46); c.lineTo(46, -46); c.stroke();
      c.restore();
    };

    area('rules', (w, h) => {
      c.fillStyle = '#f4f7f5'; c.fillRect(0, 0, w, h);
      c.fillStyle = navy; c.fillRect(0, 0, w, 104);
      text('POOL RULES', w / 2, 55, 56, '#fff');
      const lines = ['Shower before entering', 'No running on the deck', 'No diving in shallow water', 'No glass or food', 'Never swim alone', 'Children must be supervised', 'No lifeguard on duty'];
      lines.forEach((line, i) => {
        const y = 148 + i * 58;
        c.fillStyle = navy; c.beginPath(); c.arc(38, y, 17, 0, 7); c.fill();
        text(String(i + 1), 38, y + 1, 21, '#fff');
        text(line, 68, y, 27, ink, 'left');
      });
      c.fillStyle = red; c.fillRect(0, h - 62, w, 62);
      text('IN AN EMERGENCY USE THE LIFE RING', w / 2, h - 30, 20, '#fff');
    });
    area('noDiving', (w, h) => {
      c.fillStyle = '#f4f7f5'; c.fillRect(0, 0, w, h);
      frame(w, h, red);
      diver(w / 2, 130, 1.35);
      text('NO DIVING', w / 2, 262, 40, red);
      text('SHALLOW WATER', w / 2, 308, 24, ink);
    });
    area('deepWater', (w, h) => {
      c.fillStyle = navy; c.fillRect(0, 0, w, h);
      frame(w, h, '#fff');
      text('DEEP WATER', w / 2, 66, 38, '#fff');
      text('3.0 m', w / 2, 128, 58, '#fff');
    });
    area('noRunning', (w, h) => {
      c.fillStyle = '#f0c419'; c.fillRect(0, 0, w, h);
      frame(w, h, ink);
      text('NO RUNNING', w / 2, 60, 36, ink);
      text('SURFACE MAY BE WET', w / 2, 110, 20, ink);
    });
    area('wetFloor', (w, h) => {
      c.fillStyle = '#efbe12'; c.fillRect(0, 0, w, h);
      text('CAUTION', w / 2, 40, 33, ink);
      c.strokeStyle = ink; c.lineWidth = 9; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(90, 74); c.lineTo(150, 180); c.lineTo(30, 180); c.closePath(); c.stroke();
      c.fillStyle = ink; c.fillRect(84, 108, 12, 38); c.fillRect(84, 153, 12, 12);
      text('WET', w / 2, 220, 40, ink);
      text('FLOOR', w / 2, 262, 40, ink);
    });
    area('drain', (w) => {
      c.fillStyle = '#dfe5e3'; c.fillRect(0, 0, w, w);
      c.translate(w / 2, w / 2);
      c.fillStyle = '#0d1413';
      for (const [r, count, size] of [[22, 6, 6], [42, 12, 6.5], [63, 18, 7]]) {
        for (let k = 0; k < count; k++) {
          const a = k / count * Math.PI * 2;
          c.beginPath(); c.arc(Math.cos(a) * r, Math.sin(a) * r, size, 0, 7); c.fill();
        }
      }
      c.beginPath(); c.arc(0, 0, 5, 0, 7); c.fill();
      c.strokeStyle = '#7d8987'; c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, 80, 0, 7); c.stroke();
    });
    area('grate', (w) => {
      c.fillStyle = '#dfe5e3'; c.fillRect(0, 0, w, w);
      c.fillStyle = '#0d1413';
      for (let j = 0; j < 9; j++) for (let i = 0; i < 2; i++) c.fillRect(14 + i * 79, 13 + j * 17.4, 73, 8.5);
    });
    area('channel', (w, h) => {
      c.fillStyle = '#e3e9e7'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#75837f';
      for (let i = 0; i < 24; i++) c.fillRect(4 + i * w / 24, 9, 6.5, h - 18);
    });
    area('lifeguard', (w, h) => {
      c.fillStyle = red; c.fillRect(0, 0, w, h);
      text('LIFEGUARD', w / 2, h / 2 + 3, 54, '#fff');
    });
    area('slide', (w, h) => {
      c.fillStyle = navy; c.fillRect(0, 0, w, h);
      frame(w, h, '#fff');
      text('SLIDE', w / 2 - 24, 46, 52, '#fff');
      text('FEET FIRST  -  ONE AT A TIME', w / 2, 94, 19, '#fff');
      c.strokeStyle = '#f0c419'; c.lineWidth = 9; c.lineCap = c.lineJoin = 'round';
      c.beginPath(); c.moveTo(268, 26); c.lineTo(300, 62); c.moveTo(300, 40); c.lineTo(300, 62); c.lineTo(279, 62); c.stroke();
    });
    area('clock', (w) => {
      c.fillStyle = '#f4f7f5'; c.fillRect(0, 0, w, w);
      c.translate(w / 2, w / 2);
      for (let k = 0; k < 60; k++) {
        const a = k / 60 * Math.PI * 2, inner = k % 5 ? 84 : 76;
        c.strokeStyle = ink; c.lineWidth = k % 5 ? 1.5 : 4;
        c.beginPath(); c.moveTo(Math.sin(a) * inner, -Math.cos(a) * inner); c.lineTo(Math.sin(a) * 92, -Math.cos(a) * 92); c.stroke();
        if (k % 5 === 0) text(String(k || 60), Math.sin(a) * 60, -Math.cos(a) * 60, 20, ink);
      }
      c.lineCap = 'round';
      c.strokeStyle = red; c.lineWidth = 5; c.beginPath(); c.moveTo(-8, 14); c.lineTo(42, -58); c.stroke();
      c.strokeStyle = ink; c.lineWidth = 7; c.beginPath(); c.moveTo(0, 0); c.lineTo(-44, -20); c.stroke();
      c.fillStyle = ink; c.beginPath(); c.arc(0, 0, 8, 0, 7); c.fill();
    });
    for (const [name, value] of [['depthShallow', '0.3'], ['depthMid', '0.9'], ['depthDeep', '3.0']]) {
      area(name, (w, h) => {
        c.fillStyle = '#eef3f1'; c.fillRect(0, 0, w, h);
        text(value, w / 2, 45, 54, navy);
        text('m', w / 2, 88, 30, navy);
      });
    }
    area('iconDive', (w, h) => { c.fillStyle = '#eef3f1'; c.fillRect(0, 0, w, h); diver(w / 2, h / 2, .68); });
    area('wavePool', (w, h) => {
      c.fillStyle = navy; c.fillRect(0, 0, w, h);
      frame(w, h, '#fff');
      text('WAVE POOL', w / 2, 52, 50, '#fff');
      text('WAVES FOLLOW THE HORN', w / 2, 92, 20, '#fff');
      c.strokeStyle = '#5fc3dc'; c.lineWidth = 8; c.lineCap = 'round';
      c.beginPath();
      for (let k = 0; k <= 90; k++) c.lineTo(45 + k * 4, 128 + Math.sin(k * .42) * 9);
      c.stroke();
    });
    area('lazyRiver', (w, h) => {
      c.fillStyle = navy; c.fillRect(0, 0, w, h);
      frame(w, h, '#fff');
      text('LAZY RIVER', w / 2, 38, 34, '#fff');
      text('FLOAT WITH THE CURRENT', w / 2, 70, 14, '#fff');
    });
    area('hotTub', (w, h) => {
      c.fillStyle = red; c.fillRect(0, 0, w, h);
      frame(w, h, '#fff');
      text('HOT TUBS', w / 2, 37, 34, '#fff');
      text('38 \u00b0C  -  15 MINUTES MAXIMUM', w / 2, 69, 12, '#fff');
    });
    for (let k = 1; k <= 4; k++) area('lane' + k, (w, h) => { c.fillStyle = navy; c.fillRect(0, 0, w, h); text(String(k), w / 2, h / 2 + 3, 60, '#fff'); });

    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 4;
    return texture;
  }

  function create(THREE) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const spot = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
      new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));

    // ---------------------------------------------------------------- modelling tools
    function model(draw) {
      const m = { position: [], normal: [], color: [], finish: [], along: [], uv: [], index: [], boxes: [], shadows: [], board: null, climb: false, ride: null, track: null, flow: null };
      let tone = [1, 1, 1], finish = [0, .5];

      const tool = {
        // metal: 0 paint or plastic, 1 bare steel. gloss: strength of the clear reflection.
        paint(hex, metal = 0, gloss = .5) {
          const color = new THREE.Color(hex).convertSRGBToLinear();
          tone = [color.r, color.g, color.b];
          finish = [metal, gloss];
          return tool;
        },
        add(geometry, matrix, region) {
          const base = m.position.length / 3, at = geometry.attributes.position, up = geometry.attributes.normal, st = geometry.attributes.uv;
          const turn = matrix && new THREE.Matrix3().getNormalMatrix(matrix), v = V(0, 0, 0), n = V(0, 0, 0);
          const [rx, ry, rw, rh] = REGIONS[region || 'plain'];
          for (let i = 0; i < at.count; i++) {
            v.fromBufferAttribute(at, i); n.fromBufferAttribute(up, i);
            if (matrix) { v.applyMatrix4(matrix); n.applyMatrix3(turn).normalize(); }
            m.position.push(v.x, v.y, v.z);
            m.normal.push(n.x, n.y, n.z);
            m.color.push(...tone);
            m.finish.push(...finish);
            if (geometry.attributes.along) m.along.push(geometry.attributes.along.getX(i), geometry.attributes.along.getY(i)); else m.along.push(0, 0);
            if (region) m.uv.push((rx + 1 + st.getX(i) * (rw - 2)) / ATLAS, 1 - (ry + 1 + (1 - st.getY(i)) * (rh - 2)) / ATLAS);
            else m.uv.push((rx + rw / 2) / ATLAS, 1 - (ry + rh / 2) / ATLAS);
          }
          const order = geometry.index ? geometry.index.array : null, count = order ? order.length : at.count;
          for (let i = 0; i < count; i++) m.index.push(base + (order ? order[i] : i));
          geometry.dispose();
          return tool;
        },
        // A box with softened edges.
        box(w, h, d, matrix, r = .012) {
          // Too thin for the softening to show.
          if (r <= .006) return tool.add(new THREE.BoxGeometry(w, h, d), matrix);
          const geometry = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), at = geometry.attributes.position, up = geometry.attributes.normal;
          const half = [w / 2, h / 2, d / 2];
          r = Math.min(r, half[0], half[1], half[2]);
          for (let i = 0; i < at.count; i++) {
            const p = [at.getX(i), at.getY(i), at.getZ(i)], inner = [], out = [];
            for (let k = 0; k < 3; k++) {
              inner[k] = Math.sign(p[k]) * (half[k] - r);
              out[k] = Math.abs(p[k]) > .4 ? Math.sign(p[k]) : 0;
            }
            const length = Math.hypot(...out) || 1;
            at.setXYZ(i, ...inner.map((v, k) => v + out[k] / length * r));
            up.setXYZ(i, out[0] / length, out[1] / length, out[2] / length);
          }
          return tool.add(geometry, matrix);
        },
        // The same box laid from one point to another.
        beam(a, b, w, d, r = .008) {
          const p = V(...a), q = V(...b), along = q.clone().sub(p), length = along.length();
          const turn = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), along.normalize());
          return tool.box(w, length, d, new THREE.Matrix4().compose(p.add(q).multiplyScalar(.5), turn, V(1, 1, 1)), r);
        },
        cylinder(r0, r1, h, matrix, sides = 16) { return tool.add(new THREE.CylinderGeometry(r0, r1, h, sides), matrix); },
        ball(r, matrix, w = 16, h = 12) { return tool.add(new THREE.SphereGeometry(r, w, h), matrix); },
        torus(R, r, matrix, sides = 10, parts = 32, from = 0, arc = Math.PI * 2) {
          const geometry = new THREE.TorusGeometry(R, r, sides, parts, arc);
          geometry.rotateX(-Math.PI / 2);
          geometry.rotateY(from);
          return tool.add(geometry, matrix);
        },
        // A flat picture from the texture, facing +z before the matrix.
        picture(w, h, region, matrix) { return tool.add(new THREE.PlaneGeometry(w, h), matrix, region); },
        // Bent tubing. The corners of the path are rounded with the given radius.
        pipe(points, r, bend = .06, sides = 8) {
          const path = round(points.map(p => V(...p)), bend), geometry = new THREE.BufferGeometry();
          const position = [], normal = [], uv = [], index = [], side = V(0, 0, 0), up = V(0, 0, 0), t = V(0, 0, 0), n = V(0, 0, 0);
          path.forEach((p, i) => {
            t.copy(path[Math.min(path.length - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
            if (!i) side.copy(Math.abs(t.y) < .9 ? V(0, 1, 0) : V(1, 0, 0));
            side.addScaledVector(t, -side.dot(t)).normalize();
            up.crossVectors(t, side);
            const radius = typeof r === 'function' ? r(i / (path.length - 1)) : r;
            for (let k = 0; k <= sides; k++) {
              const a = k / sides * Math.PI * 2;
              n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
              position.push(p.x + n.x * radius, p.y + n.y * radius, p.z + n.z * radius);
              normal.push(n.x, n.y, n.z);
              uv.push(0, 0);
              if (i && k) {
                const q = i * (sides + 1) + k, o = q - sides - 1;
                index.push(o - 1, o, q, o - 1, q, q - 1);
              }
            }
          });
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
          geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
          geometry.setIndex(index);
          return tool.add(geometry);
        },
        // A closed outline (sideways, upward) carried along a path that keeps its sides level.
        // Without a bend the points are taken as they are. This is the bed of a slide: every point
        // knows how far along and how far across it lies, for the markings.
        extrude(points, outline, bend) {
          const corners = points.map(p => V(...p)), path = bend ? round(corners, bend) : corners, geometry = new THREE.BufferGeometry(), position = [], along = [], index = [];
          const t = V(0, 0, 0), side = V(0, 0, 0), up = V(0, 0, 0), count = outline.length, wide = Math.max(...outline.map(([u]) => u)) * 2;
          let run = .5;
          path.forEach((p, i) => {
            t.copy(path[Math.min(path.length - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
            side.crossVectors(V(0, 1, 0), t).normalize();
            up.crossVectors(t, side);
            if (i) run += p.distanceTo(path[i - 1]);
            outline.forEach(([u, v], k) => {
              along.push(run, u / wide);
              position.push(p.x + side.x * u + up.x * v, p.y + side.y * u + up.y * v, p.z + side.z * u + up.z * v);
              if (!i) return;
              const q = i * count + k, r = i * count + (k + 1) % count;
              index.push(q - count, r - count, r, q - count, r, q);
            });
          });
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
          geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 2));
          geometry.setIndex(index);
          geometry.computeVertexNormals();
          return tool.add(geometry);
        },
        // What stops the player: centre, half sizes, height range. pad replaces the usual distance
        // the player keeps. Bullets are tested against the triangles instead.
        solid(x, z, hx, hz, low, high, pad) { m.boxes.push({ x, z, hx, hz, low, high, pad }); return tool; },
        shadow(x, z, hx, hz, strength = 1) { m.shadows.push({ x, z, hx, hz, strength }); return tool; },
        // Lets a swimmer climb out over a high edge.
        climb() { m.climb = true; return tool; },
        // Something to slide down: 'flume' or 'tube'.
        ride(kind) { m.ride = kind; return tool; },
        // A longer ride: where to stand, the way up, the way down, and its lanes, all in model space.
        track(info) { m.ride = 'track'; m.track = info; return tool; },
        // A sheet of falling water. at(row, column), both 0 to 1, gives x, y, z, seconds in the air,
        // metres across, gate and density.
        flow(rows, columns, at) {
          const f = m.flow ||= { position: [], fall: [], index: [] }, base = f.fall.length / 4;
          for (let r = 0; r <= rows; r++) for (let k = 0; k <= columns; k++) {
            const [x, y, z, ...fall] = at(r / rows, k / columns);
            f.position.push(x, y, z);
            f.fall.push(...fall);
            if (r && k) {
              const q = base + r * (columns + 1) + k, o = q - columns - 1;
              f.index.push(o - 1, o, q, o - 1, q, q - 1);
            }
          }
          return tool;
        },
        // A surface to stand on.
        deck(x, z, hx, hz, top) { m.board = { x, z, hx, hz, top }; return tool; }
      };
      draw(tool);

      // Make every triangle agree with its normals, so all of them can be drawn one-sided.
      const p = m.position, n = m.normal;
      for (let i = 0; i < m.index.length; i += 3) {
        const [a, b, c] = [m.index[i] * 3, m.index[i + 1] * 3, m.index[i + 2] * 3];
        const e = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], f = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
        const facing = (e[1] * f[2] - e[2] * f[1]) * (n[a] + n[b] + n[c]) + (e[2] * f[0] - e[0] * f[2]) * (n[a + 1] + n[b + 1] + n[c + 1]) + (e[0] * f[1] - e[1] * f[0]) * (n[a + 2] + n[b + 2] + n[c + 2]);
        if (facing < 0) [m.index[i + 1], m.index[i + 2]] = [m.index[i + 2], m.index[i + 1]];
      }
      let low = Infinity, high = -Infinity;
      for (let i = 1; i < p.length; i += 3) { low = Math.min(low, p[i]); high = Math.max(high, p[i]); }
      m.low = low;
      m.high = high;
      // A sphere around the model, centred above its origin.
      m.middle = (low + high) / 2;
      m.reach = 0;
      for (let i = 0; i < p.length; i += 3) m.reach = Math.max(m.reach, Math.hypot(p[i], p[i + 1] - m.middle, p[i + 2]));
      return m;
    }

    function round(points, bend) {
      const path = [points[0]];
      for (let i = 1; i + 1 < points.length; i++) {
        const b = points[i], back = points[i - 1].clone().sub(b), on = points[i + 1].clone().sub(b);
        const r = Math.min(bend, back.length() / 2, on.length() / 2);
        const s = b.clone().addScaledVector(back.normalize(), r), e = b.clone().addScaledVector(on.normalize(), r);
        for (let k = 0; k <= 5; k++) {
          const t = k / 5;
          path.push(V(0, 0, 0).addScaledVector(s, (1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(e, t * t));
        }
      }
      path.push(points[points.length - 1]);
      return path;
    }

    const STEEL = 0xdfe6e6, WHITE = 0xeceeea, RED = 0xc42a20, BLUE = 0x1f6fa8, YELLOW = 0xf0bd1c, AQUA = 0x74b3c0, WOOD = 0xa9784c;
    const steel = t => t.paint(STEEL, 1, 1);
    const lazy = {};
    const define = (name, draw) => { lazy[name] = draw; };
    const done = new Map();

    // ---------------------------------------------------------------- diving boards
    // The origin sits on the edge of the pool; the board runs out along +z.
    const springboard = reach => t => {
      const back = -1.75, top = .62, length = reach - back;
      t.paint(WHITE, 0, .7).box(.50, .055, length, spot(0, top - .030, back + length / 2), .02);
      t.paint(0x2d86b5, 0, .12).box(.44, .008, length - .06, spot(0, top - .002, back + length / 2), .003);
      t.paint(RED, 0, .3).box(.445, .009, .10, spot(0, top - .001, reach - .16), .003);
      // Fulcrum, anchor and frame.
      t.paint(0x2b3437, 0, .4).cylinder(.055, .055, .54, spot(0, top - .115, -.35, 0, 0, Math.PI / 2));
      steel(t);
      for (const x of [-.27, .27]) {
        t.pipe([[x, 0, -.62], [x, top - .12, -.35], [x, 0, -.10]], .026, .05);
        t.pipe([[x, 0, -1.62], [x, top - .08, -1.62]], .026);
        t.pipe([[x, .10, -1.62], [x, .10, -.60]], .020);
        // Handrail, set wide enough to walk between.
        const rail = Math.sign(x) * .40;
        t.pipe([[rail, 0, -1.85], [rail, 1.42, -1.72], [rail, 1.42, -.28], [rail, 0, -.16]], .021, .14);
        t.pipe([[rail, .98, -1.76], [rail, .98, -.25]], .014);
        t.pipe([[rail, top - .10, -1.62], [x, top - .10, -1.62]], .016);
        t.pipe([[rail, top - .10, -.21], [x, top - .10, -.40]], .016);
        for (const z of [-1.85, -.16]) t.cylinder(.05, .055, .014, spot(rail, .007, z), 14);
        t.solid(rail, -1.0, .02, .78, .1, 1.44, .10);
      }
      t.pipe([[-.27, top - .08, -1.62], [.27, top - .08, -1.62]], .026);
      // The step up at the back.
      t.paint(WHITE, 0, .5).box(.56, .04, .26, spot(0, .31, -1.98));
      steel(t);
      for (const x of [-.24, .24]) t.pipe([[x, 0, -2.10], [x, .29, -2.04], [x, .29, -1.88], [x, 0, -1.84]], .016, .04);
      t.deck(0, back + length / 2, .27, length / 2, top);
      t.shadow(0, -.95, .42, .95);
    };
    define('board', springboard(1.65));
    define('boardLong', springboard(3.35));

    // ---------------------------------------------------------------- steel ladders
    const ladder = depth => t => {
      steel(t);
      for (const x of [-.25, .25]) {
        t.pipe([[x, 0, -.52], [x, .80, -.46], [x, .86, -.08], [x, .50, .09], [x, -depth, .09]], .021, .20, 10);
        t.cylinder(.05, .055, .016, spot(x, .008, -.52), 14);
      }
      for (let y = -.12; y > -depth + .02; y -= .27) {
        t.box(.50, .022, .085, spot(0, y, .10), .008);
        t.paint(0x59666a, 0, .1).box(.42, .006, .06, spot(0, y + .012, .10), .002);
        steel(t);
      }
      t.shadow(0, -.5, .28, .05, .6).climb();
    };
    define('ladderShort', ladder(.29));
    define('ladderMid', ladder(.43));
    define('ladderDeep', ladder(1.75));

    // ---------------------------------------------------------------- lifeguard chair
    define('lifeguard', t => {
      const seat = 1.72;
      t.paint(0xb99468, 0, .30);
      for (const x of [-1, 1]) {
        t.beam([x * .50, 0, .56], [x * .32, seat, .26], .075, .055);
        t.beam([x * .50, 0, -.56], [x * .31, seat + .78, -.34], .075, .055);
        t.beam([x * .46, .36, .50], [x * .46, .36, -.52], .045, .03);
        t.beam([x * .39, 1.05, .37], [x * .39, 1.05, -.45], .045, .03);
        t.beam([x * .455, .38, -.50], [x * .40, 1.03, .36], .04, .025);
        t.box(.065, .035, .60, spot(x * .345, seat + .27, -.02));
        t.beam([x * .33, seat, .22], [x * .335, seat + .26, .22], .045, .045);
      }
      for (const y of [.30, .62, .94, 1.26]) t.box(.95 - y * .20, .035, .085, spot(0, y, .56 - y * .175 + .02));
      t.beam([-.44, .36, -.50], [.44, .36, -.50], .045, .03);
      t.beam([-.38, 1.05, -.44], [.38, 1.05, -.44], .045, .03);
      t.box(.70, .04, .34, spot(0, 1.36, .46));
      for (let k = 0; k < 5; k++) t.box(.66, .028, .105, spot(0, seat + .01, .24 - k * .118));
      t.paint(RED, 0, .4);
      for (let k = 0; k < 4; k++) t.box(.63, .10, .024, spot(0, seat + .26 + k * .135, -.265 - k * .018, -.13));
      t.box(.66, .15, .02, spot(0, seat - .10, .30));
      t.paint(0xffffff, 0, .3).picture(.63, .136, 'lifeguard', spot(0, seat - .10, .3115));
      // Rescue ring on its hook.
      steel(t).pipe([[.46, 1.20, -.02], [.545, 1.20, -.02], [.545, 1.25, -.02]], .009, .03);
      lifeRing(t, spot(.53, .93, -.02, 0, 0, Math.PI / 2 - .10), .27, .055);
      t.solid(0, 0, .46, .54, 0, seat + .1).solid(0, -.3, .34, .10, seat, seat + .8);
      t.shadow(0, 0, .52, .58);
    });

    function lifeRing(t, matrix, R, r) {
      for (let k = 0; k < 8; k++) {
        t.paint(k & 1 ? WHITE : RED, 0, .45);
        t.torus(R, r, matrix, 10, 5, k * Math.PI / 4, Math.PI / 4);
      }
    }

    // ---------------------------------------------------------------- deck furniture
    const lounger = towel => t => {
      t.paint(WHITE, 0, .5);
      for (const x of [-.31, .31]) {
        t.pipe([[x, .30, .95], [x, .30, -.28], [x, .74, -.88]], .019, .05);
        t.pipe([[x, 0, .74], [x, .30, .66]], .017);
        t.pipe([[x, 0, -.42], [x, .30, -.34]], .017);
        t.pipe([[x, 0, -.72], [x, .56, -.63]], .015);
      }
      t.pipe([[-.31, .30, .95], [.31, .30, .95]], .019).pipe([[-.31, .74, -.88], [.31, .74, -.88]], .019);
      t.paint(0x8fc6cf, 0, .25);
      for (let k = 0; k < 10; k++) t.box(.58, .012, .108, spot(0, .322, .88 - k * .122), .005);
      for (let k = 0; k < 6; k++) t.box(.58, .012, .108, spot(0, .372 + k * .0715, -.352 - k * .0975, .633), .005);
      if (towel) {
        t.paint(0xe7ddc6, 0, 0);
        t.box(.50, .016, .70, spot(.02, .338, .40, 0, .06), .007).box(.50, .22, .012, spot(.04, .225, .958, .05), .005);
        t.paint(0xc9655a, 0, 0).box(.502, .0175, .05, spot(.02, .3385, .64, 0, .06), .006);
      }
      t.solid(0, 0, .32, .92, 0, .42).solid(0, -.62, .32, .30, 0, .76);
      t.shadow(0, .02, .34, .95);
    };
    define('lounger', lounger(false));
    define('loungerTowel', lounger(true));

    function plasticChair(t, y) {
      t.box(.44, .025, .42, spot(0, y + .43, .02), .012);
      t.box(.42, .40, .022, spot(0, y + .67, -.225, -.20), .011);
      for (const x of [-1, 1]) {
        t.beam([x * .25, y, .23], [x * .215, y + .44, .20], .045, .035);
        t.beam([x * .25, y, -.27], [x * .20, y + .46, -.19], .045, .035);
        t.box(.045, .022, .42, spot(x * .245, y + .64, .0), .01);
        t.beam([x * .225, y + .43, .19], [x * .245, y + .64, .18], .04, .03);
      }
    }
    define('chair', t => {
      plasticChair(t.paint(AQUA, 0, .55), 0);
      t.solid(0, 0, .25, .26, 0, .86).shadow(0, 0, .28, .29);
    });
    define('chairStack', t => {
      t.paint(AQUA, 0, .55);
      for (let k = 0; k < 5; k++) plasticChair(t, k * .105);
      t.solid(0, 0, .27, .29, 0, 1.28).shadow(0, 0, .30, .32);
    });
    define('table', t => {
      t.paint(AQUA, 0, .55).cylinder(.44, .44, .03, spot(0, .71, 0), 32).cylinder(.425, .41, .03, spot(0, .685, 0), 32);
      t.cylinder(.04, .05, .66, spot(0, .35, 0), 12);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + .4;
        t.beam([0, .10, 0], [Math.cos(a) * .32, .015, Math.sin(a) * .32], .05, .03);
      }
      t.solid(0, 0, .36, .36, 0, .73).shadow(0, 0, .42, .42, .7);
    });
    define('bench', t => {
      t.paint(WOOD, 0, .22);
      for (let k = 0; k < 4; k++) t.box(1.5, .032, .088, spot(0, .45, -.155 + k * .103), .01);
      steel(t);
      for (const x of [-.58, .58]) t.pipe([[x, .0, -.15], [x, .42, -.15], [x, .42, .15], [x, 0, .15]], .019, .05);
      t.pipe([[-.58, .16, 0], [.58, .16, 0]], .013);
      t.solid(0, 0, .76, .20, 0, .47).shadow(0, 0, .75, .21, .85);
    });
    define('towels', t => {
      const tones = [0xe9e4d6, 0x9ec9cf, 0xe9e4d6, 0xd98f7f];
      tones.forEach((tone, k) => t.paint(tone, 0, 0).box(.36 - k * .012, .05, .26, spot(k % 2 * .012, .492 + k * .051, .005, 0, k * .05), .022));
    });
    define('kickboards', t => {
      steel(t).pipe([[-.30, 0, .17], [-.30, .60, .17], [-.30, .60, -.17], [-.30, 0, -.17]], .014, .05)
        .pipe([[.30, 0, .17], [.30, .60, .17], [.30, .60, -.17], [.30, 0, -.17]], .014, .05)
        .pipe([[-.30, .13, .17], [.30, .13, .17]], .012).pipe([[-.30, .13, -.17], [.30, .13, -.17]], .012).pipe([[-.30, .50, .17], [.30, .50, .17]], .012);
      [0x2d86b5, 0xe05a3a, 0xf0bd1c, 0x2d86b5, 0x55a868, 0xe05a3a].forEach((tone, k) => t.paint(tone, 0, .15).box(.034, .46, .30, spot(-.225 + k * .088, .375, 0, 0, 0, .07), .016));
      t.solid(0, 0, .33, .19, 0, .62).shadow(0, 0, .33, .20);
    });
    define('wetSign', t => {
      for (const s of [1, -1]) {
        t.paint(YELLOW, 0, .4).box(.30, .60, .014, spot(0, .30, s * .105, -s * .30), .006);
        t.paint(0xffffff, 0, .4).picture(.27, .45, 'wetFloor', spot(0, .325, s * .1055 - s * .0, -s * .30).multiply(spot(0, 0, s * .0085, 0, s > 0 ? 0 : Math.PI)));
      }
      t.solid(0, 0, .15, .17, 0, .6).shadow(0, 0, .15, .19, .8);
    });
    define('block', t => {
      t.paint(WHITE, 0, .5).box(.46, .50, .50, spot(0, .25, -.36), .03);
      t.box(.52, .05, .60, spot(0, .545, -.32, .12), .018);
      t.paint(0x2d86b5, 0, .1).box(.46, .008, .53, spot(0, .5735, -.3165, .12), .003);
      steel(t).pipe([[-.16, .42, -.10], [-.16, .42, .0], [.16, .42, .0], [.16, .42, -.10]], .013, .04);
      t.solid(0, -.34, .25, .29, 0, .58).shadow(0, -.35, .25, .27);
    });
    for (let k = 1; k <= 3; k++) define('laneMark' + k, t => {
      t.paint(0xffffff, 0, .4).picture(.24, .24, 'lane' + k, spot(0, .25, -.619, 0, Math.PI));
      t.picture(.20, .20, 'lane' + k, spot(0, .24, -.1095));
    });

    // ---------------------------------------------------------------- slide
    define('slide', t => {
      // Origin at the pool edge. The stair rises from the back, the flume ends over the water.
      const top = 1.55;
      const wall = [];
      for (let k = 0; k <= 10; k++) { const a = Math.PI * (1 + k / 10); wall.push([Math.cos(a) * .30, Math.sin(a) * .24 + .10]); }
      const inside = wall.map(([u, v]) => [u * .90, (v - .10) * .88 + .10]).reverse();
      const outline = [[-.335, .13], ...wall, [.335, .13], [.335, .16], [.27, .16], ...inside, [-.27, .16], [-.335, .16]];
      t.paint(0x2f93bd, 0, .8);
      t.extrude([[0, top + .14, -1.32], [0, top + .12, -.98], [0, .95, -.30], [0, .42, .55], [0, .16, 1.25], [0, .13, 1.55]], outline, .42);
      t.paint(WHITE, 0, .5).box(.66, .045, .52, spot(0, top, -1.52));
      steel(t);
      for (const x of [-.32, .32]) {
        t.pipe([[x, 0, -2.42], [x, top - .02, -1.76], [x, top - .02, -1.28]], .024, .08);
        t.pipe([[x, 0, -1.30], [x, top - .02, -1.30]], .024);
        t.pipe([[x, .10, -2.52], [x, .92, -2.20], [x, top + .82, -1.66], [x, top + .82, -1.26], [x, top + .10, -1.18]], .018, .12);
        t.cylinder(.05, .055, .014, spot(x, .007, -1.30), 14).cylinder(.05, .055, .014, spot(x, .007, -2.42), 14);
      }
      t.pipe([[0, 0, -.12], [0, .74, -.12]], .032).cylinder(.075, .08, .016, spot(0, .008, -.12), 16);
      t.paint(WHITE, 0, .4);
      for (let k = 1; k <= 5; k++) { const y = k * top / 6; t.box(.62, .028, .17, spot(0, y, -2.42 + y / (top - .02) * .66)); }
      t.solid(0, -1.86, .36, .62, 0, top + .1).solid(0, -.75, .33, .56, 0, 1.5).solid(0, .75, .33, .85, -.3, .6);
      t.shadow(0, -1.85, .36, .62, .8).shadow(0, -.65, .32, .50, .55).ride('flume');
    });
    // The opening of a tube slide. It fills one wall tile block, 1.2 m square, and the hall leaves that block out.
    const TUBE = 0xf2a81a, { paths, skin, LENGTH, TAIL } = PoolSlide;
    define('tube', t => {
      const plate = new THREE.Shape(), hole = new THREE.Path();
      plate.moveTo(-.6, 0); plate.lineTo(.6, 0); plate.lineTo(.6, 1.2); plate.lineTo(-.6, 1.2);
      hole.absarc(0, .6, .5, 0, Math.PI * 2, true);
      plate.holes.push(hole);
      t.paint(WHITE, 0, .5).add(new THREE.ShapeGeometry(plate, 28));
      t.paint(TUBE, 0, .8).torus(.525, .052, spot(0, .6, .02, Math.PI / 2), 12, 44);
      // The inside falls away into the dark; pure black would band under the camcorder picture.
      const parts = 30, deep = .85;
      for (let k = 0; k < parts; k++) {
        const light = Math.max(.005, Math.pow(1 - (k + .5) / parts, 2.2)), color = new THREE.Color(TUBE).multiplyScalar(Math.pow(light, 1 / 2.2));
        t.paint(color, 0, .35 * light).add(skin(THREE, paths[1], deep * k / parts, deep * (k + 1) / parts, .5, true, 28, .08), spot(0, .6, 0));
      }
      const end = paths[1].at(deep);
      t.paint(new THREE.Color(TUBE).multiplyScalar(Math.pow(.005, 1 / 2.2)), 0, 0).add(new THREE.CircleGeometry(.52, 24), spot(end.x, .6 + end.y, end.z, end.pitch));
      steel(t).pipe([[-.50, 1.34, 0], [-.50, 1.34, .13], [.50, 1.34, .13], [.50, 1.34, 0]], .019, .05);
      for (const x of [-.50, .50]) t.cylinder(.042, .042, .012, spot(x, 1.34, .007, Math.PI / 2), 14);
      t.paint(WHITE, 0, .5).box(.98, .345, .018, spot(0, 1.72, .010), .006);
      t.paint(0xffffff, 0, .45).picture(.95, .32, 'slide', spot(0, 1.72, .0205));
      t.shadow(0, .62, .5, .5, 0).ride('tube');
    });
    // Where a tube slide lets out: through the ceiling, 3 m above deep water. Origin at the centre of the end.
    define('chute', t => {
      const end = paths[1].at(LENGTH), from = LENGTH - 4.3 / -Math.sin(TAIL);
      const lay = new THREE.Matrix4().makeRotationY(-end.yaw).multiply(spot(-end.x, -end.y, -end.z));
      t.paint(TUBE, 0, .8).add(skin(THREE, paths[1], from - .6, LENGTH, .56, false, 32, .5), lay);
      for (let k = 0; k < 12; k++) {
        const light = Math.pow(1 - (k + .5) / 12, 1.8), s = LENGTH - k * .25;
        t.paint(new THREE.Color(TUBE).multiplyScalar(Math.pow(light, 1 / 2.2)), 0, .4 * light).add(skin(THREE, paths[1], s - .25, s, .505, true, 28, .5), lay);
      }
      const dark = paths[1].at(LENGTH - 3), rear = V(dark.x, dark.y, dark.z).applyMatrix4(lay);
      t.paint(0x000000, 0, 0).add(new THREE.CircleGeometry(.52, 24), spot(rear.x, rear.y, rear.z, TAIL + Math.PI));
      t.paint(TUBE, 0, .8).torus(.533, .040, spot(0, 0, 0, TAIL + Math.PI / 2), 10, 40);
      // Joints, and a collar where it meets the ceiling.
      for (let s = LENGTH - 1.5; s > from; s -= 1.5) {
        const p = paths[1].at(s), v = V(p.x, p.y, p.z).applyMatrix4(lay);
        t.torus(.565, .030, spot(v.x, v.y, v.z, TAIL + Math.PI / 2), 8, 36);
      }
      steel(t);
      const reach = s => { const p = paths[1].at(s); return V(p.x, p.y, p.z).applyMatrix4(lay); };
      const hold = reach(LENGTH - 1.5);
      for (const x of [-.59, .59]) t.pipe([[x, hold.y, hold.z], [x, 4.2, hold.z]], .014);
    });

    // ---------------------------------------------------------------- on the walls (origin on the wall)
    const plate = (region, w, h, y) => t => {
      t.paint(WHITE, 0, .5).box(w + .03, h + .03, .018, spot(0, y, .010), .006);
      t.paint(0xffffff, 0, .45).picture(w, h, region, spot(0, y, .0205));
      steel(t);
      for (const i of [-1, 1]) for (const j of [-1, 1]) t.ball(.009, spot(i * (w / 2 - .022), y + j * (h / 2 - .022), .021), 6, 4);
    };
    define('rules', plate('rules', .82, 1.12, 1.70));
    define('noDiving', plate('noDiving', .51, .68, 1.72));
    define('deepWater', plate('deepWater', .72, .47, 1.82));
    define('noRunning', plate('noRunning', .72, .40, 1.82));
    define('rulesStand', t => {
      steel(t);
      for (const x of [-.33, .33]) t.pipe([[x, 0, -.02], [x, 1.62, -.02]], .019).pipe([[x, .02, -.24], [x, .02, .20]], .019).ball(.024, spot(x, 1.62, -.02), 10, 6);
      t.paint(WHITE, 0, .5).box(.76, 1.02, .02, spot(0, 1.08, .008), .006);
      t.paint(0xffffff, 0, .45).picture(.72, .98, 'rules', spot(0, 1.08, .0195));
      t.solid(0, -.02, .36, .20, 0, 1.6, .22).shadow(0, -.02, .36, .22, .7);
    });
    define('ringPost', t => {
      t.paint(RED, 0, .4).box(.80, .98, .022, spot(0, 1.42, .012), .01);
      t.paint(WHITE, 0, .4).box(.74, .92, .010, spot(0, 1.42, .021), .004);
      lifeRing(t, spot(0, 1.40, .085, Math.PI / 2), .27, .060);
      steel(t).pipe([[0, 1.60, .02], [0, 1.60, .15], [0, 1.65, .15]], .010, .03);
      // The throwing line, coiled over the ring.
      t.paint(0xe8d9a0, 0, .05);
      for (let k = 0; k < 4; k++) t.torus(.10 + k * .006, .007, spot(.015 * k - .02, 1.47 - k * .012, .150 + k * .009, Math.PI / 2 - .12, 0, k * .12), 6, 22);
      t.solid(0, .08, .40, .08, .93, 1.91, .20);
      t.shadow(0, .06, .32, .06, .35);
    });
    define('shower', t => {
      steel(t).pipe([[0, 1.02, .05], [0, 2.18, .05], [0, 2.24, .34], [0, 2.14, .38]], .015, .09, 10);
      t.cylinder(.030, .085, .045, spot(0, 2.115, .39, .18), 20);
      t.box(.16, .24, .045, spot(0, 1.10, .024), .012);
      t.cylinder(.032, .032, .05, spot(0, 1.10, .065, Math.PI / 2), 16);
      for (const y of [1.45, 1.95]) t.box(.05, .03, .06, spot(0, y, .03));
      t.paint(0x2b3437, 0, .2).cylinder(.070, .070, .004, spot(0, 2.091, .3945, .18), 20);
    });
    define('clock', t => {
      steel(t).cylinder(.40, .40, .06, spot(0, 2.62, .03, Math.PI / 2), 40);
      const face = new THREE.CircleGeometry(.365, 40);
      t.paint(0xffffff, 0, .5).add(face, spot(0, 2.62, .0615), 'clock');
    });
    define('hooks', t => {
      t.paint(WOOD, 0, .25).box(1.0, .10, .025, spot(0, 1.62, .013), .008);
      steel(t);
      for (let k = 0; k < 5; k++) t.pipe([[-.4 + k * .2, 1.64, .02], [-.4 + k * .2, 1.60, .075], [-.4 + k * .2, 1.66, .10]], .007, .03, 6);
      t.paint(0x9ec9cf, 0, 0).box(.26, .72, .05, spot(-.2, 1.28, .075), .024).paint(0xe9e4d6, 0, 0).box(.24, .62, .045, spot(.2, 1.33, .075), .022);
    });

    // ---------------------------------------------------------------- set into the floor
    const LEVEL = .005;
    define('drain', t => {
      const face = new THREE.CircleGeometry(.135, 28);
      steel(t).add(face, spot(0, LEVEL, 0, -Math.PI / 2), 'drain');
      t.torus(.137, .008, spot(0, LEVEL - .003, 0), 4, 24);
    });
    define('grate', t => {
      steel(t).picture(.52, .52, 'grate', spot(0, LEVEL + .003, 0, -Math.PI / 2));
      for (const s of [-1, 1]) t.box(.56, .016, .02, spot(0, LEVEL, s * .27), .005).box(.02, .016, .56, spot(s * .27, LEVEL, 0), .005);
    });
    // The larger grate at the bottom of a pool: a separate piece, finished on both sides.
    define('poolDrain', t => {
      steel(t).picture(.53, .53, 'grate', spot(0, .024, 0, -Math.PI / 2)).picture(.53, .53, 'grate', spot(0, .008, 0, Math.PI / 2));
      for (const s of [-1, 1]) t.box(.58, .028, .026, spot(0, .016, s * .277), .006).box(.026, .028, .58, spot(s * .277, .016, 0), .006);
    });
    for (const [name, region] of [['markShallow', 'depthShallow'], ['markDeep', 'depthDeep'], ['markDive', 'iconDive']]) {
      define(name, t => t.paint(0xffffff, 0, .5).picture(.292, .292, region, spot(0, LEVEL, 0, -Math.PI / 2)));
    }
    // One cell of overflow channel along the pool edge, 1.2 m long.
    define('channel', t => t.paint(0xffffff, 0, .4).picture(1.2, .145, 'channel', spot(0, LEVEL - .001, 0, -Math.PI / 2)));
    // One cell of lane rope.
    define('rope', t => {
      for (let k = 0; k < 8; k++) {
        t.paint([RED, WHITE][k & 1], 0, .5).cylinder(.052, .052, .125, spot(0, 0, -.525 + k * .15, Math.PI / 2), 9);
      }
      t.paint(0x2b3437, 0, .2).pipe([[0, 0, -.6], [0, 0, .6]], .012, 0, 5);
    });

    // ---------------------------------------------------------------- inflatables (origin on the water line)
    const SHINE = .85;
    const hoop = (R, r, tones, y) => t => tones.forEach((tone, k) => {
      const arc = Math.PI * 2 / tones.length;
      t.paint(tone, 0, SHINE).torus(R, r, spot(0, y, 0), 14, Math.ceil(44 / tones.length), k * arc, arc);
    });
    define('ring', hoop(.40, .115, [RED, WHITE, RED, WHITE, RED, WHITE, RED, WHITE], .03));
    define('ringBlue', hoop(.40, .115, [BLUE, WHITE, YELLOW, WHITE, BLUE, WHITE, YELLOW, WHITE], .03));
    define('donut', t => {
      t.paint(0xd9a066, 0, .6).torus(.42, .150, spot(0, .035, 0), 16, 48);
      t.paint(0xec8fae, 0, SHINE).torus(.42, .147, spot(0, .055, 0), 16, 48);
      const tones = [WHITE, YELLOW, 0x59b7c9, RED];
      for (let k = 0; k < 34; k++) {
        const a = k * 2.399, out = .42 + Math.sin(k * 5.1) * .075, h = Math.sqrt(Math.max(0, .147 * .147 - (out - .42) ** 2));
        t.paint(tones[k & 3], 0, .5).box(.045, .010, .012, spot(Math.cos(a) * out, .058 + h, Math.sin(a) * out, 0, k * 1.7), .005);
      }
    });
    define('beachBall', t => {
      const r = .24, tones = [WHITE, RED, WHITE, YELLOW, WHITE, BLUE], tilt = spot(0, r * .72, 0, .5, 0, .35);
      tones.forEach((tone, k) => t.paint(tone, 0, SHINE).add(new THREE.SphereGeometry(r, 4, 16, k * Math.PI / 3, Math.PI / 3), tilt));
      t.paint(WHITE, 0, .6).add(new THREE.SphereGeometry(r + .001, 14, 3, 0, Math.PI * 2, 0, .24), tilt);
    });
    define('lilo', t => {
      for (let k = 0; k < 6; k++) {
        const x = -.30 + k * .12;
        t.paint(k & 1 ? WHITE : 0x2b8fc4, 0, SHINE).pipe([[x, .035, -.62], [x, .035, -.58], [x, .035, .92], [x, .035, .96]], s => .066 * Math.sqrt(Math.max(.02, 1 - Math.pow(Math.abs(s * 2 - 1), 14))), .01, 10);
        t.ball(.058, spot(x, .035, .955), 10, 6);
      }
      t.paint(0x2b8fc4, 0, SHINE);
      for (const z of [-.70, -.83]) {
        t.pipe([[-.30, .07, z], [.30, .07, z]], .075, 0, 12);
        for (const x of [-.30, .30]) t.ball(.075, spot(x, .07, z), 12, 8);
      }
    });
    define('duck', t => {
      t.paint(0xf5c518, 0, SHINE).torus(.40, .155, spot(0, .045, 0), 16, 44);
      const scaled = (r, x, y, z, sx, sy, sz, rx = 0) => t.add(new THREE.SphereGeometry(r, 20, 14), spot(x, y, z, rx).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)));
      scaled(.13, 0, .24, .42, 1, 1.25, 1);
      scaled(.165, 0, .46, .45, 1, .95, 1.05);
      scaled(.12, 0, .22, -.50, .9, .75, 1.2, .7);
      for (const x of [-.43, .43]) scaled(.17, x, .14, -.06, .42, .7, 1.25, .15);
      t.paint(0xea6a1c, 0, .7);
      scaled(.075, 0, .435, .63, 1.15, .40, 1.05);
      t.paint(0x14181a, 0, .9);
      for (const x of [-.075, .075]) t.ball(.022, spot(x, .515, .582), 10, 8);
    });
    define('noodle', t => {
      t.paint(0x5fb548, 0, .08).pipe([[-.72, .01, -.10], [-.20, .02, .16], [.25, .02, .10], [.74, .01, -.18]], .034, .5, 10);
    });
    define('flamingo', t => {
      t.paint(0xf07ba0, 0, SHINE).torus(.46, .150, spot(0, .045, 0), 16, 46);
      t.pipe([[0, .10, .46], [0, .34, .64], [0, .66, .58], [0, .92, .44], [0, 1.03, .60], [0, .97, .70]], s => .088 - .022 * s, .20, 14);
      const scaled = (r, x, y, z, sx, sy, sz, rx = 0, rz = 0) => t.add(new THREE.SphereGeometry(r, 18, 12), spot(x, y, z, rx, 0, rz).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)));
      scaled(.095, 0, .985, .665, .95, 1, 1.15);
      t.paint(0xf6a5bd, 0, SHINE);
      for (const x of [-1, 1]) scaled(.24, x * .50, .22, -.12, .30, .62, 1.15, .22, -x * .25);
      scaled(.17, 0, .26, -.54, .9, .8, 1, .5);
      t.paint(WHITE, 0, .7);
      scaled(.05, 0, .955, .775, .85, .75, 1.1, .5);
      t.paint(0x14181a, 0, .8);
      scaled(.043, 0, .905, .815, .8, 1.25, .75, .2);
      for (const x of [-.078, .078]) t.ball(.017, spot(x, 1.01, .69), 8, 6);
    });

    WaterPark.models(define, { THREE, V, spot, steel, colors: { WHITE, RED, BLUE, YELLOW } });
    PoolHalls.models(define, { THREE, spot });
    GreatHalls.models(define, { THREE, V, spot });
    // The same thing in another size.
    const resized = ([name, k]) => {
      const from = catalog.get(name), scaled = (list, keys) => list.map(item => Object.assign({}, item, ...keys.map(key => ({ [key]: item[key] * k }))));
      return Object.assign({}, from, {
        position: from.position.map(v => v * k), boxes: scaled(from.boxes, ['x', 'z', 'hx', 'hz', 'low', 'high']), shadows: scaled(from.shadows, ['x', 'z', 'hx', 'hz']),
        low: from.low * k, high: from.high * k, middle: from.middle * k, reach: from.reach * k
      });
    };

    const catalog = {
      texture: drawAtlas(THREE),
      floats: { ring: .52, ringBlue: .52, donut: .58, beachBall: .26, lilo: .80, duck: .60, flamingo: .72, noodle: .74 },
      largeFloats: GreatHalls.FLOATS,
      get(name) {
        if (!done.has(name)) done.set(name, GreatHalls.RESIZED[name] ? resized(GreatHalls.RESIZED[name]) : model(lazy[name]));
        return done.get(name);
      },
      // A piece made for one place only.
      custom: draw => model(tool => draw(tool, { THREE, V, spot })),
      names: Object.keys(lazy)
    };
    return catalog;
  }

  window.PoolProps = { create };
})();
