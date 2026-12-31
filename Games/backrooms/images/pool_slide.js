// The tube slides of the Poolrooms: one curved path, the tube that follows it, and what
// waits at the end of a few of them. Path space starts at the opening, heading along -z.
(function () {
  'use strict';

  const LENGTH = 46, STEP = .05, RADIUS = .49, TAIL = -58 * Math.PI / 180;
  const LEAD = .6;                       // path kept in front of the opening
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const ease = (x, a, b) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

  function pitchAt(s) {
    const deg = -66 * ease(s, 0, 1.1) + 42 * ease(s, 1.4, 4.4) - 7 * Math.sin((s - 4.4) * .52) * ease(s, 4.4, 8) * (1 - ease(s, 30, 36));
    return deg * Math.PI / 180 * (1 - ease(s, LENGTH - 13, LENGTH - 8.5)) + TAIL * ease(s, LENGTH - 13, LENGTH - 8.5);
  }
  const headingAt = (s, side) => side * (5.1 * ease(s, 3.5, 21) - 3.6 * ease(s, 20, 35));

  // Position, heading and pitch at any distance; straight on beyond both ends.
  function path(side) {
    const count = Math.round((LENGTH + LEAD) / STEP), at = new Float32Array((count + 1) * 3);
    const zero = Math.round(LEAD / STEP);
    const go = (i, s, sign) => {
      const h = headingAt(s, side), p = pitchAt(s), from = i * 3, to = (i + sign) * 3;
      at[to] = at[from] - Math.sin(h) * Math.cos(p) * STEP * sign;
      at[to + 1] = at[from + 1] + Math.sin(p) * STEP * sign;
      at[to + 2] = at[from + 2] - Math.cos(h) * Math.cos(p) * STEP * sign;
    };
    for (let i = zero; i < count; i++) go(i, (i - zero + .5) * STEP, 1);
    for (let i = zero; i > 0; i--) go(i, (i - zero - .5) * STEP, -1);
    return {
      length: LENGTH,
      at(s, out = {}) {
        const h = out.yaw = headingAt(s, side), p = out.pitch = pitchAt(s);
        const f = clamp(s / STEP + zero, 0, count), i = Math.min(count - 1, Math.floor(f)), k = f - i, over = s - (f - zero) * STEP;
        out.x = at[i * 3] + (at[i * 3 + 3] - at[i * 3]) * k - Math.sin(h) * Math.cos(p) * over;
        out.y = at[i * 3 + 1] + (at[i * 3 + 4] - at[i * 3 + 1]) * k + Math.sin(p) * over;
        out.z = at[i * 3 + 2] + (at[i * 3 + 5] - at[i * 3 + 2]) * k - Math.cos(h) * Math.cos(p) * over;
        return out;
      }
    };
  }
  const paths = { 1: path(1), '-1': path(-1) };

  // Skin of the tube between two distances. radius may depend on distance and angle.
  // uv holds the distance and the angle around the tube, counted from its top.
  function skin(THREE, track, from, to, radius, inside, sides = 28, step = .2) {
    const rows = Math.max(1, Math.ceil((to - from) / step)), position = [], normal = [], uv = [], index = [], p = {};
    for (let row = 0; row <= rows; row++) {
      const s = from + (to - from) * row / rows;
      track.at(s, p);
      const ch = Math.cos(p.yaw), sh = Math.sin(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
      for (let k = 0; k <= sides; k++) {
        const a = k / sides * Math.PI * 2, u = Math.sin(a), v = Math.cos(a), r = typeof radius === 'function' ? radius(s, a) : radius;
        const n = [ch * u + sh * sp * v, cp * v, -sh * u + ch * sp * v], sign = inside ? -1 : 1;
        position.push(p.x + n[0] * r, p.y + n[1] * r, p.z + n[2] * r);
        normal.push(n[0] * sign, n[1] * sign, n[2] * sign);
        uv.push(s, a);
        if (row && k) {
          const q = row * (sides + 1) + k, o = q - sides - 1;
          if (inside) index.push(o - 1, q, o, o - 1, q - 1, q); else index.push(o - 1, o, q, o - 1, q, q - 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
  }

  // ---------------------------------------------------------------- shading
  const NOISE = [
    'float grain(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(grain(i), grain(i + vec2(1., 0.)), f.x), mix(grain(i + vec2(0., 1.)), grain(i + 1.), f.x), f.y);',
    '}'
  ].join('\n');
  const VERTEX = [
    'attribute vec3 tint;', 'varying vec3 vTint;', 'varying vec2 vAlong;', 'varying vec3 vAt;', 'varying vec3 vFace;',
    'void main() {',
    '  vTint = tint; vAlong = uv;',
    '  vAt = (modelMatrix * vec4(position, 1.)).xyz;',
    '  vFace = mat3(modelMatrix) * normal;',
    '  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.);',
    '}'
  ].join('\n');
  // Wet tissue under the small light of the camcorder.
  const TISSUE = [
    'vec3 tissue(vec3 tone, vec3 n, vec3 eye, float reach, float rough) {',
    '  float facing = max(0., dot(n, eye));',
    '  float light = (.09 + 1.15 * facing * exp(-reach * .34)) * (.9 + .1 * sin(time * 4.4));',
    '  float wet = pow(max(0., dot(reflect(-eye, normalize(n + vec3(rough - .5) * .55)), eye)), 22.) * exp(-reach * .28);',
    '  return tone * light + vec3(1., .80, .74) * wet * .55;',
    '}'
  ].join('\n');

  function tubeMaterial(THREE, uniforms) {
    return new THREE.ShaderMaterial({
      uniforms, extensions: { derivatives: true }, vertexShader: VERTEX,
      fragmentShader: [
        'uniform float time;', 'uniform float living;', 'uniform float lit;',
        'varying vec2 vAlong;', 'varying vec3 vAt;', 'varying vec3 vFace;',
        '#include <common>', NOISE, TISSUE,
        'void main() {',
        '  float s = vAlong.x, a = vAlong.y, top = cos(a);',
        '  vec3 n = normalize(vFace), eye = cameraPosition - vAt; float reach = length(eye); eye /= reach;',
        '  float round = min(a, 6.2832 - a);',
        // Daylight-yellow shell, brighter where lamps hang outside it.
        '  float lamp = pow(.5 + .5 * cos((s - 3.4) * 1.05), 5.) * (.30 + .70 * smoothstep(-.6, 1., top));',
        '  float dusk = smoothstep(.0, 1.3, s);',
        '  float light = mix(.62, .15 + 1.15 * lamp, dusk) + .42 * exp(-reach * .5) * max(0., dot(n, eye));',
        '  vec3 col = mix(vec3(.95, .44, .012), vec3(1., .64, .07), lamp) * light;',
        '  float seam = abs(fract(s / 1.5) - .5) * 1.5, soft = fwidth(s) * 1.2 + .004;',
        '  col *= 1. - .62 * (1. - smoothstep(.018, .018 + soft, .75 - seam)) * exp(-reach * .06);',
        // Everything here is fixed to the shell, so that it rushes past: a teal ring at every joint,
        // arrows along both sides, flecks in the plastic and scratches from other riders.
        '  float shell = max(light, .10), far = 1. - smoothstep(.12, .45, fwidth(s));',
        '  float ring = 1. - smoothstep(.085, .085 + soft, abs(.75 - seam - .16));',
        '  col = mix(col, vec3(.02, .30, .33) * shell, ring * .88 * far);',
        '  float beside = abs(round - 1.45) * ' + RADIUS.toFixed(2) + ', bow = abs(fract((s + beside * .9) / 1.2) - .5) * 1.2;',
        '  float arrow = (1. - smoothstep(.075, .075 + soft, bow)) * (1. - smoothstep(.21, .225, beside)) * (1. - ring);',
        '  col = mix(col, vec3(.98, .94, .82) * shell * 1.15, arrow * .85 * far);',
        '  vec2 cell = vec2(s * 26., a * 13.);',
        '  float near = 1. - smoothstep(.015, .07, fwidth(s)), dots = step(.86, grain(floor(cell))) * (1. - smoothstep(.18, .40, length(fract(cell) - .5)));',
        '  col = mix(col, mix(vec3(1., .86, .50), vec3(.40, .12, .01), step(.5, grain(floor(cell) + 7.))) * shell, dots * .6 * near);',
        '  col *= 1. - .30 * near * smoothstep(.70, .84, noise(vec2(s * 1.1, a * 34.)));',
        // A sheet of water runs along the bottom.
        '  float sheet = smoothstep(.45, .92, -top + .10 * (noise(vec2(s * 1.7 - time * 4., a * 3.)) - .5));',
        '  float streak = noise(vec2(s * 1.4 - time * 9., a * 21.)) * noise(vec2(s * 3.1 - time * 13., a * 9. + 4.));',
        '  col = mix(col, vec3(.30, .50, .46) * (light * .8 + .04), sheet * .42);',
        '  col += vec3(.80, 1., .97) * sheet * smoothstep(.34, .80, streak) * (.16 + light * .75);',
        '  col += vec3(.66, .92, .88) * (1. - living) * .40 * exp((s - ' + LENGTH.toFixed(1) + ') * .55) * (.5 + .5 * dot(n, eye));',
        // Toward the end of some tubes the shell is no longer plastic.
        '  float turn = living * smoothstep(' + (LENGTH - 18).toFixed(1) + ', ' + (LENGTH - 10).toFixed(1) + ', s + 2.6 * noise(vec2(s * .9, round * 1.6)));',
        '  if (turn > 0.) {',
        '    float lump = noise(vec2(s * 2.3, round * 3.)) * .6 + noise(vec2(s * 6., round * 8.)) * .4;',
        '    float rib = .5 + .5 * sin(s * 7.5 + lump * 2.6 + round * .5);',
        '    float vein = 1. - smoothstep(.0, .055, abs(noise(vec2(s * 1.5 + 9., round * 2.4)) - .5));',
        '    vec3 tone = mix(vec3(.30, .022, .026), vec3(.74, .15, .135), lump * .55 + rib * .45);',
        '    tone = mix(tone, vec3(.20, .012, .055), vein * .65);',
        '    col = mix(col, tissue(tone, n, eye, reach, lump) + tone * lamp * .10, turn);',
        '  }',
        // From outside the tube looks dark; the eye gets used to it on the way in.
        '  gl_FragColor = vec4(col * mix(exp(-3.2 * max(0., s)), 1., lit), 1.);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '}'
      ].join('\n')
    });
  }

  function mouthMaterial(THREE, uniforms) {
    return new THREE.ShaderMaterial({
      uniforms, side: THREE.DoubleSide, vertexShader: VERTEX,
      fragmentShader: [
        'uniform float time;',
        'varying vec3 vTint;', 'varying vec3 vAt;', 'varying vec3 vFace;',
        '#include <common>', NOISE, TISSUE,
        'void main() {',
        '  vec3 n = normalize(vFace) * (gl_FrontFacing ? 1. : -1.), eye = cameraPosition - vAt; float reach = length(eye); eye /= reach;',
        '  float lump = noise(vAt.xy * 9. + vAt.z * 5.);',
        '  gl_FragColor = vec4(tissue(vTint * (.72 + .5 * lump), n, eye, reach, lump), 1.);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '}'
      ].join('\n')
    });
  }

  // ---------------------------------------------------------------- the mouth
  // Modelled around the end of the tube: the rider arrives along -z.
  function buildMouth(THREE, material) {
    const HINGE = -1.55, root = new THREE.Group();
    const make = draw => {
      const b = { position: [], normal: [], uv: [], tint: [], index: [] };
      const v = new THREE.Vector3(), n = new THREE.Vector3(), turn = new THREE.Matrix3();
      // tone: a colour, or a function of the point in the part's own space.
      const add = (geometry, matrix, tone) => {
        const base = b.position.length / 3, at = geometry.attributes.position, up = geometry.attributes.normal;
        turn.getNormalMatrix(matrix);
        for (let i = 0; i < at.count; i++) {
          v.fromBufferAttribute(at, i);
          b.tint.push(...(typeof tone === 'function' ? tone(v) : tone));
          v.applyMatrix4(matrix);
          n.fromBufferAttribute(up, i).applyMatrix3(turn).normalize();
          b.position.push(v.x, v.y, v.z);
          b.normal.push(n.x, n.y, n.z);
          b.uv.push(0, 0);
        }
        const order = geometry.index ? geometry.index.array : at.array.map((_, i) => i).slice(0, at.count);
        for (const i of order) b.index.push(base + i);
        geometry.dispose();
      };
      draw(add);
      const geometry = new THREE.BufferGeometry();
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(b[name], size));
      geometry.setIndex(b.index);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      return mesh;
    };
    const place = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    // A surface from two parameters running 0 to 1.
    const sheet = (across, down, point) => {
      const geometry = new THREE.PlaneGeometry(1, 1, across, down), at = geometry.attributes.position;
      for (let i = 0; i < at.count; i++) at.setXYZ(i, ...point(at.getX(i) + .5, .5 - at.getY(i)));
      geometry.computeVertexNormals();
      return geometry;
    };
    const GUM = [.52, .07, .085], LIP = [.40, .035, .05], PALATE = [.46, .075, .075], DARK = [.10, .008, .012];
    let seed = 5;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

    const jaw = side => {
      const mesh = make(add => {
        const half = new THREE.TorusGeometry(1.05, .17, 12, 40, Math.PI);
        add(half, place(0, 0, -.25, 0, 0, side > 0 ? 0 : Math.PI, 1.06, 1, 1.15), GUM);
        add(new THREE.TorusGeometry(1.26, .21, 14, 44, Math.PI), place(0, 0, -.05, 0, 0, side > 0 ? 0 : Math.PI, 1.04, 1, 1), LIP);
        add(sheet(24, 10, (u, k) => {
          const a = u * Math.PI, r = 1.14 - .52 * k * k, fold = .02 * Math.sin(k * 26);
          return [Math.cos(a) * r * 1.05, side * Math.sin(a) * (r + fold), -.30 - 1.3 * k];
        }), new THREE.Matrix4(), p => PALATE.map((c, i) => c + (DARK[i] - c) * ease(-p.z, .5, 1.6)));
        for (const [count, z, size, lean] of [[9, -.16, 1, .20], [8, -.46, .72, .05]]) for (let k = 0; k < count; k++) {
          const a = (.10 + .80 * (k + .5) / count + (random() - .5) * .02) * Math.PI, fang = Math.abs(k - (count - 1) / 2) === 2 ? 1.35 : 1;
          const long = (.36 + .10 * random()) * size * fang, wide = (.085 + .02 * random()) * size;
          const cone = new THREE.ConeGeometry(wide, long, 10, 5), at = cone.attributes.position;
          for (let i = 0; i < at.count; i++) { const h = at.getY(i) / long + .5; at.setZ(i, at.getZ(i) * .8 - h * h * long * .22); }
          cone.computeVertexNormals();
          const spin = (random() - .5) * .16;
          add(cone, new THREE.Matrix4().makeRotationZ(side * (a - Math.PI / 2)).multiply(place(0, side * (1.0 - long / 2), z, side * lean, 0, (side > 0 ? Math.PI : 0) + spin)),
            p => { const h = clamp(p.y / long + .5, 0, 1), old = 1 - ease(h, 0, .5); return [.80 - .26 * old, .72 - .40 * old, .52 - .38 * old]; });
        }
        if (side < 0) add(new THREE.SphereGeometry(1, 26, 18), place(0, -.80, -1.0, .06, 0, 0, .46, .13, .85), p => {
          const groove = .55 + .45 * ease(Math.abs(p.x), 0, .16);
          return [.66 * groove, .15 * groove, .16 * groove];
        });
      });
      mesh.position.z = HINGE;
      mesh.geometry.translate(0, 0, -HINGE);
      root.add(mesh);
      return mesh;
    };
    const upper = jaw(1), lower = jaw(-1);
    const throat = make(add => {
      add(sheet(30, 16, (u, k) => {
        const a = u * Math.PI * 2, r = (1.30 - .85 * ease(k, 0, .55)) * (1 + .05 * Math.sin(k * 44));
        return [Math.cos(a) * r, Math.sin(a) * r, -.9 - 4.2 * k];
      }), new THREE.Matrix4(), p => PALATE.map((c, i) => c * .8 + (DARK[i] * .2 - c * .8) * ease(-p.z, 1.2, 3.4)));
      add(new THREE.CylinderGeometry(.05, .035, .34, 10), place(0, .40, -2.0), GUM);
      add(new THREE.SphereGeometry(.075, 12, 10), place(0, .22, -2.0, 0, 0, 0, 1, 1.35, 1), GUM);
    });
    root.add(throat);
    // Whatever shows past the lips and down the throat is dark.
    const dark = new THREE.Mesh(new THREE.SphereGeometry(5.6, 28, 16, 0, Math.PI * 2, .245, Math.PI - .245).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x050001, side: THREE.BackSide, fog: false }));
    dark.position.z = -5.5;
    dark.frustumCulled = false;
    root.add(dark);
    // open: 0 shut, 1 as wide as it goes.
    root.userData.open = open => {
      const angle = (1 - open) * .70;
      upper.rotation.x = angle;
      lower.rotation.x = -angle;
    };
    return root;
  }

  // ---------------------------------------------------------------- the ride
  function create(THREE) {
    const uniforms = { time: { value: 0 }, living: { value: 0 }, lit: { value: 0 } };
    const material = tubeMaterial(THREE, uniforms), flesh = mouthMaterial(THREE, uniforms);
    const group = new THREE.Group(), tubes = new Map();
    group.name = 'pool-slide';
    group.visible = false;
    let track = paths[1], tube = null, mouth = null;
    const point = {};

    const tubeFor = (side, living) => {
      const key = side + (living ? 'm' : '');
      if (!tubes.has(key)) {
        const flare = (s, a) => {
          const near = ease(s, LENGTH - 13, LENGTH - 5);
          return RADIUS + .80 * ease(s, LENGTH - 5, LENGTH) + near * (.030 * Math.sin(s * 7.5) + .035 * Math.sin(a * 3 + s * 1.7));
        };
        const mesh = new THREE.Mesh(skin(THREE, paths[side], -.06, LENGTH, living ? flare : RADIUS, true), material);
        mesh.frustumCulled = false;
        group.add(mesh);
        tubes.set(key, mesh);
      }
      return tubes.get(key);
    };

    return {
      group, length: LENGTH,
      begin(side, living) {
        for (const mesh of tubes.values()) mesh.visible = false;
        track = paths[side];
        tube = tubeFor(side, living);
        tube.visible = group.visible = true;
        uniforms.living.value = living ? 1 : 0;
        if (living && !mouth) group.add(mouth = buildMouth(THREE, flesh));
        if (mouth) mouth.visible = living;
        if (living) {
          const end = track.at(LENGTH, point);
          mouth.position.set(end.x, end.y, end.z);
          mouth.rotation.set(end.pitch, end.yaw, 0, 'YXZ');
          mouth.userData.open(.45);
        }
      },
      hide() { group.visible = false; },
      // Lays the tube so that the point at distance s sits at the given spot, heading along yaw.
      lay(s, x, y, z, yaw) {
        const at = track.at(s, point), turn = yaw - at.yaw, c = Math.cos(turn), k = Math.sin(turn);
        group.position.set(x - (at.x * c + at.z * k), y - at.y, z - (at.z * c - at.x * k));
        group.rotation.y = turn;
        group.updateMatrixWorld(true);
      },
      at(s, out = {}) {
        track.at(s, out);
        const c = Math.cos(group.rotation.y), k = Math.sin(group.rotation.y), x = out.x, z = out.z;
        out.x = group.position.x + x * c + z * k;
        out.y += group.position.y;
        out.z = group.position.z + z * c - x * k;
        out.yaw += group.rotation.y;
        return out;
      },
      open(amount) { mouth.userData.open(amount); },
      update(dt, s) {
        uniforms.time.value += dt;
        uniforms.lit.value = ease(s, .3, 3);
      }
    };
  }

  window.PoolSlide = { create, paths, skin, LENGTH, RADIUS, TAIL };
})();
