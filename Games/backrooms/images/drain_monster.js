// What lives under a few of the pool drains: it prises the grate off, reaches for whoever is
// in the water, winds itself around the camera and pulls it down through the opening.
(function () {
  'use strict';

  const WATER = -0.15;
  const NODES = 320;                     // points along the centre line of one tentacle
  const HOLE = .25;                      // half the width of the opening
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const ease = (x, a, b) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const mix = (a, b, k) => a + (b - a) * k;

  // ---------------------------------------------------------------- shading
  const NOISE = [
    'float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(grain(i), grain(i + vec2(1., 0.)), f.x), mix(grain(i + vec2(0., 1.)), grain(i + 1.), f.x), f.y);',
    '}'
  ].join('\n');
  // The same loss of light through water as the tiles, plus the haze of the scene.
  const MURK = [
    'uniform vec3 hazeColor;', 'uniform float hazeDensity;',
    // Under red lamps the water itself is red.
    'float bloody() { return smoothstep(1.3, 2.4, hazeColor.r / max(.001, hazeColor.g)); }',
    'vec3 murk(vec3 col, vec3 at, vec3 eye, float reach) {',
    '  float under = max(0., ' + WATER.toFixed(2) + ' - at.y);',
    '  float path = cameraPosition.y < ' + WATER.toFixed(2) + ' ? min(reach, 3.) * .5 : under * (1. + 1. / max(.28, abs(eye.y)));',
    '  return col * exp(-path * vec3(.50, .085, .110)) + mix(vec3(.005, .215, .235), vec3(.13, .006, .004), bloody()) * (1. - exp(-path * .30)) * .62;',
    '}',
    // Applied last, where the fog of the other materials goes.
    'vec3 haze(vec3 col, float reach) { return mix(hazeColor, col, exp(-hazeDensity * hazeDensity * reach * reach)); }'
  ].join('\n');

  // held: drawn together with the player's arms, so that coils and hands hide one another.
  function fleshMaterial(THREE, shared, line, slack, wound, held) {
    const eyeName = held ? 'eyePos' : 'cameraPosition';
    return new THREE.ShaderMaterial({
      uniforms: Object.assign({ line: { value: line }, slack: { value: slack }, wound }, held, shared),
      vertexShader: [
        'uniform sampler2D line;', 'uniform float slack;', 'uniform float time;', held ? 'uniform mat4 lens;' : '',
        'attribute float along;', 'attribute vec2 kind;',
        'varying vec3 vAt;', 'varying vec3 vFace;', 'varying vec3 vSkin;', 'varying vec2 vKind;',
        'vec4 node(float i, float row) { return texture2D(line, vec2((i + .5) / ' + NODES.toFixed(1) + ', (row + .5) / 3.)); }',
        'void main() {',
        '  float f = clamp(along / slack, 0., ' + (NODES - 1.001).toFixed(3) + '), i = floor(f), k = f - i;',
        '  vec4 centre = mix(node(i, 0.), node(i + 1., 0.), k);',
        '  vec3 side = normalize(mix(node(i, 1.), node(i + 1., 1.), k).xyz), up = normalize(mix(node(i, 2.), node(i + 1., 2.), k).xyz);',
        // Muscle moving underneath.
        '  float size = centre.w * (1. + .045 * sin(along * 11. - time * 6.) + .03 * sin(along * 4.3 + time * 2.7));',
        '  vAt = centre.xyz + (side * position.x + up * position.y) * size;',
        '  vFace = side * normal.x + up * normal.y + cross(side, up) * normal.z;',
        '  vSkin = vec3(along, atan(position.x, position.y), position.y / (length(position.xy) + .0001));',
        '  vKind = kind;',
        '  gl_Position = ' + (held ? 'lens' : 'projectionMatrix * viewMatrix') + ' * vec4(vAt, 1.);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float time;', 'uniform vec4 mouth;', 'uniform float wound;', held ? 'uniform vec3 eyePos;' : '',
        'varying vec3 vAt;', 'varying vec3 vFace;', 'varying vec3 vSkin;', 'varying vec2 vKind;',
        '#include <common>', NOISE, MURK.replace(/cameraPosition/g, eyeName),
        'void main() {',
        held ? '  if (vSkin.x > wound) discard;' : '',
        '  vec3 n = normalize(vFace), eye = ' + eyeName + ' - vAt; float reach = length(eye); eye /= reach;',
        '  float round = abs(vSkin.y);',
        '  float mottle = noise(vec2(vSkin.x * 9., round * 2.6)) * .55 + noise(vec2(vSkin.x * 31., round * 9.)) * .45;',
        '  float spots = smoothstep(.60, .74, noise(vec2(vSkin.x * 17. + 4., round * 5.)));',
        '  float belly = smoothstep(.25, -.65, vSkin.z);',
        '  vec3 tone = mix(vec3(.050, .012, .026), vec3(.27, .045, .070), mottle * mottle * 1.5);',
        '  tone = mix(tone, vec3(.46, .13, .10), spots * .45);',
        '  tone = mix(tone, vec3(.52, .27, .245) * (.62 + .5 * mottle), belly * .85);',
        // Suckers: pale rims around a dark cup.
        '  tone = mix(tone, mix(vec3(.10, .020, .030), vec3(.74, .47, .42), vKind.y), vKind.x);',
        '  n = normalize(n + (mottle - .5) * .5 * (1. - vKind.x) * (eye - n * dot(eye, n)));',
        // Lamps overhead, a little light from the camcorder, none down in the pipe.
        '  float inside = max(abs(vAt.x - mouth.x), abs(vAt.z - mouth.z)) < .8 ? exp(min(0., vAt.y - mouth.y) * 2.6) : 1.;',
        '  float sky = .5 + .5 * n.y, near = max(0., dot(n, eye)) * exp(-reach * .9);',
        // Wound around someone, the light comes in over the upper edge and the rest lies in shade.
        '  float around = (1. - smoothstep(wound - .5, wound + .3, vSkin.x)) * step(.01, wound), edge = 1. - max(0., dot(n, eye));',
        '  tone = mix(tone, tone * tone * vec3(2.1, 1.35, 1.35), around * .75);',
        '  float form = mix(.10 + 1.05 * sky * sky, .05 + 1.45 * pow(sky, 3.4), around);',
        '  vec3 col = tone * (vec3(.96, 1., .97) * form * inside + vec3(1., .95, .88) * near * mix(.55, .13, around));',
        '  float slick = .55 + .45 * mottle;',
        '  col += vec3(.92, 1., .98) * pow(max(0., reflect(-eye, n).y), mix(14., 34., around)) * mix(.42, 1.05, around) * slick * inside;',
        '  col += vec3(1., .96, .92) * pow(max(0., dot(n, eye)), 40.) * .20 * slick * exp(-reach * .8);',
        '  col += vec3(.25, .42, .42) * pow(edge, 3.) * (.22 + .40 * around * (.5 + .5 * n.y)) * inside;',
        '  gl_FragColor = vec4(murk(col, vAt, eye, reach), 1.);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  gl_FragColor.rgb = haze(gl_FragColor.rgb, reach);',
        '}'
      ].join('\n')
    });
  }

  // ---------------------------------------------------------------- the tentacle
  // Vertices are stored as (across, outward) around the centre line plus the distance from the tip.
  function skin(THREE, length, thick, sides, parts) {
    const position = [], normal = [], along = [], kind = [], index = [];
    const radius = s => thick * (.13 + .87 * (1 - Math.exp(-s / 1.9))) * ease(s, -.02, .05);
    const put = (x, y, s, nx, ny, nz, cup, rim) => {
      position.push(x, y, 0); normal.push(nx, ny, nz); along.push(s); kind.push(cup, rim);
      return along.length - 1;
    };
    const band = (count, wide) => { for (let k = 1; k < wide; k++) { const q = count + k, o = q - wide; index.push(o - 1, q, o, o - 1, q - 1, q); } };
    const rows = Math.round(length / .035);
    for (let row = 0; row <= rows; row++) {
      const s = length * row / rows, r = radius(s), base = along.length;
      for (let k = 0; k <= sides; k++) {
        const a = k / sides * Math.PI * 2, c = Math.cos(a), h = Math.sin(a), flat = h < 0 ? .80 : 1;
        const l = Math.hypot(c * flat, h);
        put(c * r, h * r * flat, s, c * flat / l, h / l, 0, 0, 0);
      }
      if (row) band(base, sides + 1);
    }
    // Two rows of cups along the underside, smaller toward the tip.
    for (let s = .07; s < Math.min(length - .1, 8);) {
      const r = radius(s), size = clamp(r * .36, .0045, .034);
      for (const row of [-1, 1]) {
        const at = s + (row > 0 ? size * 1.1 : 0), R = radius(at), a = -Math.PI / 2 + row * .52;
        const ox = Math.cos(a), oy = Math.sin(a), tx = -oy, ty = ox, lift = R * (.80 + .20 * Math.abs(ox));
        const start = along.length;
        // Profile: out of the skin, over the rim, down into the cup.
        const profile = [[1, -.10, .9, .4, .55], [1.06, .30, 1, .2, .9], [.90, .52, .3, 1, 1], [.62, .38, -.8, .6, .7], [.25, .08, -.4, .9, 0], [0, .06, 0, 1, 0]];
        profile.forEach(([out, high, no, nh, rim], ring) => {
          for (let j = 0; j <= parts; j++) {
            const b = j / parts * Math.PI * 2, u = Math.cos(b), v = Math.sin(b);
            put(ox * (lift + high * size) + tx * u * out * size, oy * (lift + high * size) + ty * u * out * size, at + v * out * size,
              ox * nh + tx * u * no, oy * nh + ty * u * no, v * no, 1, rim);
            if (ring && j) {
              const q = start + ring * (parts + 1) + j, o = q - parts - 1;
              index.push(o - 1, o, q, o - 1, q, q - 1);
            }
          }
        });
      }
      s += size * 2.3;
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['along', along, 1], ['kind', kind, 2]]) {
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    }
    geometry.setIndex(index);
    return geometry;
  }

  // One tentacle: takes a rough path from the pipe to the tip, lays the body back along it.
  function tentacle(THREE, shared, geometry, length) {
    const data = new Float32Array(NODES * 12), slack = length / (NODES - 1);
    const line = new THREE.DataTexture(data, NODES, 3, THREE.RGBAFormat, THREE.FloatType);
    line.minFilter = line.magFilter = THREE.NearestFilter;
    const wound = { value: 0 };
    const material = fleshMaterial(THREE, shared, line, slack, wound);
    material.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const path = [], node = [], T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), before = new THREE.Vector3(), I = new THREE.Vector3();
    for (let i = 0; i < NODES; i++) node.push(new THREE.Vector3());
    const turns = new Float32Array(NODES);
    let used = 0, twist = 0;
    return {
      mesh, length, wound,
      // The same body again, for the pass that draws the arms.
      twin(held) {
        const other = new THREE.Mesh(geometry, fleshMaterial(THREE, shared, line, slack, wound, held));
        other.material.side = THREE.DoubleSide;
        other.frustumCulled = false;
        return other;
      },
      start() { used = 0; },
      add(x, y, z) { (path[used] ||= new THREE.Vector3()).set(x, y, z); return path[used++]; },
      get last() { return path[used - 1]; },
      // Carries the free end along without moving the part in the pipe.
      shift(by) { for (let i = 3; i < used; i++) path[i].addScaledVector(by, ease(i / (used - 1), 0, .5)); },
      // inward(point, out): which way the suckers face along the first `wound` metres.
      lay(scale, wound = 0, inward = null) {
        let at = used - 1, left = 0;
        node[0].copy(path[at]);
        for (let i = 1; i < NODES; i++) {
          let need = slack;
          const p = node[i].copy(node[i - 1]);
          while (at > 0) {
            left = p.distanceTo(path[at - 1]);
            if (left >= need) { p.lerp(path[at - 1], need / left); need = 0; break; }
            need -= left;
            p.copy(path[--at]);
          }
          if (need > 0) p.y -= need;
        }
        // Frames travel up from the pipe, so they never flip from one moment to the next.
        S.set(1, 0, 0);
        for (let i = NODES - 1; i >= 0; i--) {
          T.copy(node[Math.max(0, i - 1)]).sub(node[Math.min(NODES - 1, i + 1)]);
          if (T.lengthSq() < 1e-12) T.copy(before); else T.normalize();
          before.copy(T);
          S.addScaledVector(T, -S.dot(T)).normalize();
          U.crossVectors(T, S);
          const o = (NODES + i) * 4;
          data[o] = S.x; data[o + 1] = S.y; data[o + 2] = S.z;
          const q = (NODES * 2 + i) * 4;
          data[q] = U.x; data[q + 1] = U.y; data[q + 2] = U.z;
          turns[i] = 0;
        }
        if (inward) {
          const near = Math.min(NODES - 1, Math.ceil(wound / slack));
          let held = twist;
          for (let i = near; i >= 0; i--) {
            const o = (NODES + i) * 4, q = (NODES * 2 + i) * 4;
            inward(node[i], I);
            // The underside is -up: turn until it points inward.
            const want = Math.atan2(I.x * data[o] + I.y * data[o + 1] + I.z * data[o + 2], -(I.x * data[q] + I.y * data[q + 1] + I.z * data[q + 2]));
            held += Math.atan2(Math.sin(want - held), Math.cos(want - held));
            turns[i] = held;
            if (i === near) twist = held;
          }
          for (let i = near + 1; i < NODES; i++) turns[i] = twist * (1 - ease((i - near) * slack, 0, 2));
        }
        for (let i = 0; i < NODES; i++) {
          const p = node[i], o = (NODES + i) * 4, q = (NODES * 2 + i) * 4;
          data[i * 4] = p.x; data[i * 4 + 1] = p.y; data[i * 4 + 2] = p.z;
          data[i * 4 + 3] = typeof scale === 'function' ? scale(i * slack) : scale;
          if (!turns[i]) continue;
          const c = Math.cos(turns[i]), s = Math.sin(turns[i]);
          for (let k = 0; k < 3; k++) {
            const a = data[o + k], b = data[q + k];
            data[o + k] = a * c + b * s;
            data[q + k] = b * c - a * s;
          }
        }
        line.needsUpdate = true;
      }
    };
  }

  // ---------------------------------------------------------------- the pipe under the grate
  let pipe = null;
  function shaft(THREE) {
    if (!pipe) {
      // Half width at each depth, square in plan: a lip, a chamber, then nothing.
      const rings = [[HOLE, 0], [HOLE, -.07], [.62, -.55], [.68, -1.3], [.62, -2.6], [.5, -4.2]], position = [], normal = [], index = [];
      for (let side = 0; side < 4; side++) {
        const a = side * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
        rings.forEach(([w, y], k) => {
          for (const u of [-1, 1]) {
            position.push(w * c - u * w * s, y, w * s + u * w * c);
            normal.push(-c, 0, -s);
          }
          if (k) { const n = position.length / 3 - 4; index.push(n, n + 1, n + 3, n, n + 3, n + 2); }
        });
      }
      const n = position.length / 3;
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { position.push(x * .6, -4.2, z * .6); normal.push(0, 1, 0); }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      pipe = { geometry, material: new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { dark: { value: 0 } },
        vertexShader: [
          'varying vec3 vIn;', 'varying vec3 vFace;', 'varying vec3 vAt;',
          'void main() { vIn = position; vFace = normal; vec4 at = modelMatrix * vec4(position, 1.); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }'
        ].join('\n'),
        fragmentShader: [
          'uniform float dark;', 'varying vec3 vIn;', 'varying vec3 vFace;', 'varying vec3 vAt;', '#include <common>', NOISE,
          'void main() {',
          '  vec2 p = vec2(abs(vFace.x) > .5 ? vIn.z : vIn.x, vIn.y);',
          '  float reach = length(cameraPosition - vAt), rust = noise(p * 7.) * .6 + noise(p * 23.) * .4;',
          '  float run = noise(vec2(p.x * 26., p.y * 1.4));',
          '  vec2 seam = abs(fract(p / .15) - .5);',
          '  float joint = smoothstep(.47, .49, max(seam.x, seam.y));',
          '  vec3 col = mix(vec3(.16, .23, .215), vec3(.10, .055, .025), smoothstep(.35, .75, rust * .6 + run * .5)) * (1. - .6 * joint);',
          '  col *= .95 * exp(vIn.y * 1.9) + .16 * exp(-reach * 1.1);',
          '  gl_FragColor = vec4(col * (1. - dark), 1.);',
          '  #include <tonemapping_fragment>',
          '  #include <encodings_fragment>',
          '}'
        ].join('\n')
      }) };
    }
    return new THREE.Mesh(pipe.geometry, pipe.material);
  }

  // ---------------------------------------------------------------- bubbles
  function bubbleCloud(THREE, shared) {
    const COUNT = 110, position = new Float32Array(COUNT * 3), size = new Float32Array(COUNT), list = [];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: Object.assign({ lens: { value: 600 } }, shared), transparent: true, depthWrite: false,
      vertexShader: [
        'attribute float size;', 'uniform float lens;', 'varying vec3 vAt;',
        'void main() { vAt = position; vec4 mv = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = min(90., size * lens / max(.05, -mv.z)); }'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vAt;', '#include <common>', MURK,
        'void main() {',
        '  vec2 p = gl_PointCoord * 2. - 1.; float r = dot(p, p);',
        '  if (r > 1.) discard;',
        '  vec3 eye = cameraPosition - vAt; float reach = length(eye);',
        '  float rim = smoothstep(.35, 1., r), glint = 1. - smoothstep(.0, .10, dot(p - vec2(-.35, -.42), p - vec2(-.35, -.42)));',
        '  vec3 col = murk(mix(vec3(.20, .42, .42), vec3(.86, 1., .98), max(rim, glint)), vAt, eye / reach, reach);',
        '  gl_FragColor = vec4(col, max(glint, .10 + .60 * rim) * (1. - smoothstep(.92, 1., r)));',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  gl_FragColor.rgb = haze(gl_FragColor.rgb, reach);',
        '}'
      ].join('\n')
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 1;
    return {
      points, material,
      emit(x, y, z, spread, big = 1) {
        if (list.length >= COUNT) return;
        const r = () => (Math.random() - .5) * 2 * spread;
        list.push({ x: x + r(), y: y + r() * .5, z: z + r(), vx: r() * .6, vz: r() * .6, size: (.008 + .022 * Math.random() ** 2) * big, sway: Math.random() * 6 });
      },
      clear() { list.length = 0; geometry.setDrawRange(0, 0); points.visible = false; },
      update(dt, time) {
        for (let i = list.length - 1; i >= 0; i--) {
          const b = list[i];
          b.y += (.55 + b.size * 22) * dt;
          b.x += (b.vx + Math.sin(time * 5 + b.sway) * .10) * dt;
          b.z += (b.vz + Math.cos(time * 4.3 + b.sway) * .10) * dt;
          b.vx *= 1 - dt; b.vz *= 1 - dt;
          if (b.y > WATER - .01) list.splice(i, 1);
        }
        list.forEach((b, i) => { position[i * 3] = b.x; position[i * 3 + 1] = b.y; position[i * 3 + 2] = b.z; size[i] = b.size; });
        geometry.setDrawRange(0, list.length);
        points.visible = list.length > 0;
        geometry.attributes.position.needsUpdate = geometry.attributes.size.needsUpdate = true;
      }
    };
  }

  // ---------------------------------------------------------------- behaviour
  // bottom(x, z): height of the pool floor. sound(name): cues for the game to play.
  // other: a second one that only shows what happens to another player.
  function create(THREE, bottom, sound, other = false) {
    const V = () => new THREE.Vector3();
    const shared = {
      time: { value: 0 }, mouth: { value: new THREE.Vector4() },
      hazeColor: { value: new THREE.Color() }, hazeDensity: { value: .026 }
    };
    const group = new THREE.Group();
    group.name = 'drain-monster';
    const LONG = 14, SHORT = 4.4;
    const grabber = tentacle(THREE, shared, skin(THREE, LONG, .118, 28, 20), LONG);
    const heldUniforms = { lens: { value: new THREE.Matrix4() }, eyePos: { value: V() } }, held = grabber.twin(heldUniforms);
    let twinLens = null;
    const small = skin(THREE, SHORT, .078, 12, 9);
    const helpers = [0, 1, 2, 3].map(k => Object.assign(tentacle(THREE, shared, small, SHORT), { angle: (k + .5) * Math.PI / 2 + .2, tip: V(), speed: V(), k }));
    const bubbles = bubbleCloud(THREE, shared);
    // The surface seen from below: a bright window straight up, a dark mirror around it.
    const ceiling = new THREE.Mesh(new THREE.CircleGeometry(11, 48).rotateX(Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: shared, transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }',
      fragmentShader: [
        'uniform float time;', 'varying vec3 vAt;', '#include <common>', MURK,
        'void main() {',
        '  vec3 eye = vAt - cameraPosition; float reach = length(eye); eye /= reach;',
        '  vec2 p = vAt.xz, w = vec2(sin(p.x * 5.1 + time * 2.1 + 2. * sin(p.y * 2.7 - time)), sin(p.y * 6.3 - time * 1.7 + 2. * sin(p.x * 3.1 + time * .8)));',
        '  float window = smoothstep(.60, .72, eye.y + .05 * (w.x + w.y));',
        '  vec3 col = mix(vec3(.03, .15, .16), vec3(.10, .42, .39) * (.75 + .25 * w.x * w.y), window);',
        '  col = mix(col, col.g * vec3(1.05, .05, .035), bloody());',
        '  gl_FragColor = vec4(col, .80 + .06 * window);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  gl_FragColor.rgb = haze(gl_FragColor.rgb, reach * .7);',
        '}'
      ].join('\n')
    }));
    ceiling.position.y = WATER;
    ceiling.renderOrder = 2;
    ceiling.visible = false;
    const under = shaft(THREE), parts = [grabber.mesh, ...helpers.map(h => h.mesh), under];
    // Shown once on creation, so that the first attack does not wait for its shaders.
    under.frustumCulled = false;
    under.position.y = -40;
    group.add(...parts, bubbles.points, ceiling);
    let fresh = 2;

    let item = null, phase = 'asleep', time = 0, clock = 0, slackTime = 0, breath = 0, wrung = false, thrown = null;
    const tip = V(), speed = V(), aim = V(), want = V(), side = V(), over = V(), mouth = V(), a = V(), b = V(), away = V();
    const gripOffset = V(), right = V(), up = V(), ahead = V(), eyeAt = V(), entry = V(), leave = V();
    const grip = { on: false, begun: false, wrap: 0, squeeze: 1, close: 0 };
    const heading = V();
    let turned = 0;

    const setPhase = name => { phase = name; time = 0; };

    // From the pipe through the opening to the tip, swaying in between.
    function body(rope, x, z, lift, end, heading, bend, sway, speedUp) {
      const base = item.y;
      rope.start();
      rope.add(mouth.x + x * .3, base - 1.6, mouth.z + z * .3);
      rope.add(mouth.x + x * .7, base - .55, mouth.z + z * .7);
      a.set(mouth.x + x, base - .03, mouth.z + z);
      rope.add(a.x, a.y, a.z);
      side.set(end.z - a.z, 0, a.x - end.x);
      if (side.lengthSq() < .01) side.set(1, 0, 0);
      side.normalize();
      over.subVectors(end, a).normalize().cross(side).normalize();
      const parts = 36, tx = x * 1.2, tz = z * 1.2;
      for (let i = 1; i <= parts; i++) {
        const q = i / parts, q2 = q * q, q3 = q2 * q;
        const h0 = 2 * q3 - 3 * q2 + 1, h1 = q3 - 2 * q2 + q, h2 = -2 * q3 + 3 * q2, h3 = q3 - q2;
        const p = rope.add(
          a.x * h0 + tx * h1 + end.x * h2 + heading.x * bend * h3,
          a.y * h0 + lift * h1 + end.y * h2 + heading.y * bend * h3,
          a.z * h0 + tz * h1 + end.z * h2 + heading.z * bend * h3);
        const calm = ease(q, 0, .3) * (1 - ease(q, .72, 1)) * sway;
        p.addScaledVector(side, calm * (Math.sin(q * 8.5 - clock * speedUp) + .4 * Math.sin(q * 15 + clock * speedUp * .7)));
        p.addScaledVector(over, calm * .6 * Math.cos(q * 7 - clock * speedUp * .8));
        // Steps and edges of the pool push it up.
        if (Math.max(Math.abs(p.x - mouth.x), Math.abs(p.z - mouth.z)) > HOLE) p.y = Math.max(p.y, bottom(p.x, p.z) + .09);
      }
    }

    function chase(target, limit, pull, dt) {
      want.subVectors(target, tip);
      const far = want.length();
      want.multiplyScalar(Math.min(limit, far * 5) / (far || 1));
      speed.lerp(want, 1 - Math.exp(-dt * pull));
      tip.addScaledVector(speed, dt);
      return far;
    }

    // ---- The grate ----
    function rockLid(k) {
      // Rattles, then lifts along one edge.
      const rattle = (1 - ease(k, .30, .45)) * ease(k, .02, .10) * (Math.sin(clock * 47) > .2 ? 1 : 0);
      const angle = rattle * .05 + 1.15 * ease(k, .42, 1) ** 1.4 + .05 * Math.sin(clock * 21) * ease(k, .42, .6) * (1 - ease(k, .85, 1));
      const { lid } = item, hinge = .27;
      lid.rotation.set(-angle, turned, 0, 'YXZ');
      const back = -hinge * (1 - Math.cos(angle)), high = hinge * Math.sin(angle);
      lid.position.set(mouth.x + Math.sin(turned) * back, item.y + high + rattle * .004, mouth.z + Math.cos(turned) * back);
      lid.updateMatrixWorld(true);
      return angle;
    }

    function flyLid(dt) {
      if (!thrown) return;
      const { lid } = item, t = thrown;
      t.vy -= 3.4 * dt;
      lid.position.x += t.vx * dt; lid.position.y += t.vy * dt; lid.position.z += t.vz * dt;
      lid.rotateX(-t.spin * dt);
      lid.rotateZ(t.spin * .3 * dt);
      const floor = bottom(lid.position.x, lid.position.z);
      if (t.vy < 0 && lid.position.y < floor + .10) {
        // Comes to rest leaning on its own rim.
        lid.position.y = floor + .03;
        lid.rotation.set(.05, lid.rotation.y, .03, 'YXZ');
        thrown = null;
        sound('land');
      }
      lid.updateMatrixWorld(true);
    }

    // ---- The four that work the opening ----
    function moveHelpers(dt, eye) {
      for (const h of helpers) {
        const c = Math.cos(h.angle), s = Math.sin(h.angle), beat = clock * (1.5 + h.k * .23) + h.k * 1.9;
        let lift = 1.1, bend = .6, sway = .05;
        if (phase === 'pry') {
          // Hooked under the rising edge.
          const k = time / 1.7, u = [.20, .07, -.07, -.20][h.k], show = ease(k, .12, .34);
          b.set(u, -.03, .24);
          item.lid.localToWorld(b);
          want.set(b.x, mix(item.y - .5, b.y + .05, show), b.z);
          heading.set(Math.sin(turned) * -.8, .5, Math.cos(turned) * -.8);
          lift = .7; bend = .35; sway = .015;
        } else if (phase === 'retreat') {
          want.set(mouth.x + c * .10, item.y - 1.4, mouth.z + s * .10);
          heading.set(0, 1, 0);
        } else if (grip.close > 0) {
          // Fold back over the opening once the camera has gone through.
          const k = grip.close, wide = mix(.62, .07, k);
          want.set(mouth.x + c * wide - s * .24 * k, item.y + mix(.40, -.10, k), mouth.z + s * wide + c * .24 * k);
          heading.set(-c, -.5 * k, -s);
          lift = .5; bend = .8;
        } else {
          // Spread over the tiles, feeling around, leaning after whoever is up there.
          const wide = .62 + .20 * Math.sin(beat), lean = .22;
          want.set(mouth.x + c * wide - s * .25 * Math.sin(beat * .7), item.y + .34 + .24 * Math.sin(beat * 1.3), mouth.z + s * wide + c * .25 * Math.sin(beat * .7));
          away.set(eye.x - mouth.x, 0, eye.z - mouth.z).clampLength(0, 1);
          want.addScaledVector(away, lean);
          heading.set(c * Math.cos(beat), Math.sin(beat * 1.1) * .9, s * Math.cos(beat));
          lift = 1.5; bend = .7;
        }
        h.speed.addScaledVector(want.sub(h.tip), 60 * dt).multiplyScalar(Math.exp(-dt * 11));
        h.tip.addScaledVector(h.speed, dt);
        const root = phase === 'hold' ? .20 : .15;
        const fromX = phase === 'pry' ? Math.sin(turned) * .16 + Math.cos(turned) * [.17, .06, -.06, -.17][h.k] : c * root;
        const fromZ = phase === 'pry' ? Math.cos(turned) * .16 - Math.sin(turned) * [.17, .06, -.06, -.17][h.k] : s * root;
        const set = ease(phase === 'pry' ? 0 : time, 0, .5);
        h.fromX = phase === 'pry' ? fromX : mix(h.fromX, fromX, set); h.fromZ = phase === 'pry' ? fromZ : mix(h.fromZ, fromZ, set);
        body(h, h.fromX, h.fromZ, lift, h.tip, heading, bend, sway, 3.4);
        h.lay(1);
      }
    }

    // ---- Around the player ----
    // Rising turns around head and shoulders: past one side, behind, past the other side and
    // across the view. Each crosses at its own height and tilt, near at the sides, further in front.
    const TURNS = 2.93, HEIGHTS = [[0, -.50], [.5, -.40], [1, -.215], [1.5, .02], [2, .225], [2.5, .19], [2.93, .01]];
    const hold = new THREE.Quaternion();
    function heightAt(n) {
      let k = 1;
      while (k < HEIGHTS.length - 1 && n > HEIGHTS[k][0]) k++;
      const [n0, h0] = HEIGHTS[k - 1], [n1, h1] = HEIGHTS[k];
      return mix(h0, h1, ease(n, n0, n1) * .5 + clamp((n - n0) / (n1 - n0), 0, 1) * .5);
    }
    function windAround(camera, dt) {
      camera.updateMatrixWorld();
      eyeAt.setFromMatrixPosition(camera.matrixWorld);
      // Heavy: it follows a turn of the head a moment later.
      if (!grip.begun) hold.copy(camera.quaternion); else hold.slerp(camera.quaternion, 1 - Math.exp(-dt * 7));
      right.set(1, 0, 0).applyQuaternion(hold);
      up.set(0, 1, 0).applyQuaternion(hold);
      ahead.set(0, 0, -1).applyQuaternion(hold);
      const w = grip.wrap, total = TURNS * w, tight = grip.squeeze;
      const place = (n, out) => {
        const angle = n * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle), last = ease(n, 2.45, TURNS);
        const pulse = tight * (1 + .045 * Math.sin(clock * 6.5 - n * 4.2) * w);
        const deep = c > 0 ? mix(.50, .40, last) : .27;
        const tilt = .16 * Math.sin(n * 2.3) * s + .012 * Math.sin(clock * 3.1 + n * 5);
        const high = heightAt(n) * mix(1, tight, 1.5) + tilt + last * .035 * Math.sin(clock * 4.3);
        return out.copy(eyeAt).addScaledVector(right, .27 * s * Math.max(.80, pulse)).addScaledVector(ahead, deep * c * Math.max(.72, pulse)).addScaledVector(up, high);
      };
      place(0, entry);
      place(.02, leave).sub(entry).normalize();
      // Arrives from wherever the tip was when it struck.
      if (!grip.begun) { grip.begun = true; gripOffset.subVectors(tip, entry); }
      gripOffset.multiplyScalar(Math.exp(-dt * 9));
      if (entry.y > item.y + .12) body(grabber, 0, 0, 1.6 * Math.max(.5, entry.y - item.y), entry, leave, .9, .10, 5);
      else {
        // Inside the pipe the rest of it is further down.
        grabber.start();
        for (let i = 0; i <= 8; i++) { const k = i / 8; grabber.add(mix(mouth.x, entry.x, k), mix(item.y - 4.4, entry.y, k), mix(mouth.z, entry.z, k)); }
      }
      let ring = 0;
      const steps = Math.ceil(total * 40);
      a.copy(entry);
      for (let i = 1; i <= steps; i++) {
        place(total * i / steps, b);
        ring += a.distanceTo(b);
        a.copy(b);
        grabber.add(b.x, b.y, b.z);
      }
      if (gripOffset.lengthSq() > 1e-5) grabber.shift(gripOffset);
      tip.copy(grabber.last);
      grabber.wound.value = ring + .25;
      // Cups press inward, toward the line down through head and chest.
      const inward = (p, out) => {
        out.subVectors(eyeAt, p);
        return out.addScaledVector(up, -.55 * out.dot(up)).normalize();
      };
      grabber.lay(s => mix(.72, 1, ease(s, ring + .2, ring + 1.8)), ring + .15, inward);
      // Placed by the world camera, sorted by depth with the camera of the arms.
      const { lens, eyePos } = heldUniforms;
      lens.value.copy(camera.projectionMatrix);
      if (twinLens) for (const k of [10, 14]) lens.value.elements[k] = twinLens.projectionMatrix.elements[k];
      lens.value.multiply(camera.matrixWorldInverse);
      eyePos.value.copy(eyeAt);
      held.visible = !other;
    }

    return {
      group,
      get item() { return item; },
      get phase() { return phase; },
      get tip() { return tip; },
      grip,
      // Goes into the scene of the arms; lens is the camera used there.
      arm(other) { twinLens = other; return held; },
      wake(next, eye) {
        item = next;
        mouth.set(item.x, item.y, item.z);
        shared.mouth.value.set(item.x, item.y, item.z, 0);
        under.position.copy(mouth);
        under.material.uniforms.dark.value = 0;
        // The near edge lifts, so the opening shows toward whoever is in the water.
        turned = Math.atan2(eye.x - item.x, eye.z - item.z);
        turned = Math.round(turned / (Math.PI / 2)) * Math.PI / 2;
        tip.set(item.x, item.y - .9, item.z);
        speed.set(0, 0, 0);
        helpers.forEach(h => { h.tip.set(item.x, item.y - .9, item.z); h.speed.set(0, 0, 0); });
        Object.assign(grip, { on: false, begun: false, wrap: 0, squeeze: 1, close: 0 });
        thrown = null;
        wrung = false;
        slackTime = 0;
        for (const mesh of parts) mesh.visible = true;
        setPhase('pry');
        sound('pry');
      },
      // The camera has it now: from here the game moves and this follows.
      seize() {
        grip.on = true;
        setPhase('hold');
      },
      rest() {
        // The grate goes back to where it was.
        if (item?.lid) {
          item.lid.position.copy(mouth);
          item.lid.rotation.set(0, 0, 0);
        }
        item = null;
        phase = 'asleep';
        grip.on = false;
        thrown = null;
        ceiling.visible = held.visible = false;
        grabber.wound.value = 0;
        for (const mesh of parts) mesh.visible = false;
        bubbles.clear();
      },
      // Air escaping from a drain that has not opened yet.
      breathe(at, dt) {
        breath -= dt;
        if (breath > 0) return false;
        breath = Math.random() < .3 ? 1.4 + Math.random() * 2 : .12 + Math.random() * .3;
        bubbles.emit(at.x, at.y + .04, at.z, .12);
        return true;
      },
      bubble(x, y, z, spread, big) { bubbles.emit(x, y, z, spread, big); },
      darken(k) { under.material.uniforms.dark.value = k; },
      // Returns true at the moment the tip arrives at the eye.
      update(dt, eye, inReach, camera, fog, lens) {
        clock += dt;
        time += dt;
        shared.time.value = clock;
        shared.hazeColor.value.copy(fog.color);
        shared.hazeDensity.value = fog.density;
        bubbles.material.uniforms.lens.value = lens;
        bubbles.update(dt, clock);
        ceiling.visible = !other && camera.position.y < WATER;
        ceiling.position.x = camera.position.x;
        ceiling.position.z = camera.position.z;
        if (!item) {
          if (fresh && !--fresh) for (const mesh of [...parts, held]) mesh.visible = false;
          return false;
        }
        if (thrown) flyLid(dt);
        if (phase === 'pry') {
          const k = time / 1.7;
          rockLid(Math.min(1, k));
          if (k > .3 && Math.random() < dt * 40) bubbles.emit(mouth.x, item.y + .05, mouth.z, .2, 1.3);
          if (!wrung && k > .42) { wrung = true; sound('wrench'); }
          if (k >= 1) {
            const out = 1.25;
            thrown = { vx: -Math.sin(turned) * out, vy: 1.5, vz: -Math.cos(turned) * out, spin: 4.5 };
            sound('burst');
            for (let i = 0; i < 26; i++) bubbles.emit(mouth.x, item.y + .1, mouth.z, .3, 1.7);
            setPhase('reach');
          }
        }
        if (phase === 'reach') {
          slackTime = inReach ? 0 : slackTime + dt;
          if (slackTime > .5) { setPhase('retreat'); sound('retreat'); }
        } else if (phase === 'lurk') {
          if (inReach) { setPhase('reach'); sound('burst'); slackTime = 0; }
        } else if (phase === 'retreat' && time > 1.4) {
          setPhase('lurk');
          speed.set(0, 0, 0);
        }
        moveHelpers(dt, eye);
        let caught = false;
        if (grip.on) windAround(camera, dt);
        else {
          if (phase === 'reach') {
            // Straight up out of the pipe first, then over.
            const rise = ease(tip.y, item.y - .2, item.y + Math.min(1.3, (eye.y - item.y) * .45));
            const hunt = ease(time, .3, 1.6);
            aim.set(mix(mouth.x, eye.x, rise), mix(item.y + 1.6, eye.y - .05, rise), mix(mouth.z, eye.z, rise));
            const wobble = .30 * (1 - ease(tip.distanceTo(eye), 1.6, .5));
            aim.x += Math.sin(clock * 3.1) * wobble; aim.z += Math.cos(clock * 2.6) * wobble; aim.y += Math.sin(clock * 3.7) * wobble * .4;
            chase(aim, mix(1.4, 4.4, hunt), 5, dt);
            caught = rise > .9 && tip.distanceTo(eye) < .62;
          } else {
            aim.set(mouth.x, item.y - 1.3, mouth.z);
            chase(aim, 3.2, 4, dt);
          }
          heading.copy(speed);
          if (heading.lengthSq() < .04) heading.set(0, 1, 0); else heading.normalize();
          const high = Math.max(.2, tip.y - item.y);
          body(grabber, 0, 0, 1.7 * high, tip, heading, .75 * high, .13 * ease(high, .3, 1.5), 4.2);
          grabber.lay(1, .5, (p, out) => out.subVectors(eye, p).normalize());
        }
        return caught;
      }
    };
  }

  window.DrainMonster = { create, HOLE };
})();
