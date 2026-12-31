// The short scenes behind the main menu. They are drawn live, but not by the game: everything they
// need is made here, apart from the two creatures, which share their models with the game. So the
// menu is up at once, and the game itself is fetched only when it is wanted.
(function () {
  'use strict';
  const LAMPS = 12, { sin, cos, exp, min, max, abs, PI, hypot, floor, random } = Math;
  const clamp = (v, a, b) => min(b, max(a, v)), mix = (a, b, k) => a + (b - a) * k;
  const step = (t, a, b) => { const k = clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const hash = n => { const v = sin(n * 127.1 + 11.7) * 43758.5453; return v - floor(v); };

  // ------------------------------------------------------------ surfaces
  function drawn(size, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    paint(canvas.getContext('2d'), size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  }
  function speckle(ctx, size, count, tones, least, most) {
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = tones[i % tones.length];
      const d = least + random() * (most - least);
      ctx.fillRect(random() * size, random() * size, d, d);
    }
  }
  const PAINT = {
    paper(ctx, n) {
      ctx.fillStyle = '#cbb667'; ctx.fillRect(0, 0, n, n);
      for (let x = 0; x < n; x += 32) { ctx.fillStyle = '#bda657'; ctx.fillRect(x, 0, 14, n); ctx.fillStyle = '#d6c47a'; ctx.fillRect(x + 15, 0, 2, n); }
      ctx.strokeStyle = '#a89148'; ctx.lineWidth = 2;
      for (let x = 7; x < n; x += 32) for (let y = 0; y < n; y += 16) { ctx.beginPath(); ctx.moveTo(x - 4, y + 6); ctx.lineTo(x, y + 1); ctx.lineTo(x + 4, y + 6); ctx.stroke(); }
      speckle(ctx, n, 1400, ['#7a64301c', '#fff0b012'], 1, 4);
    },
    carpet(ctx, n) {
      ctx.fillStyle = '#9c8650'; ctx.fillRect(0, 0, n, n);
      speckle(ctx, n, 15000, ['#6d5a3066', '#b8a26a66', '#83703f66', '#54452455'], 1, 3);
    },
    ceiling(ctx, n) {
      ctx.fillStyle = '#cfc6a2'; ctx.fillRect(0, 0, n, n);
      speckle(ctx, n, 2600, ['#8d846233', '#fff6d522'], 1, 3);
      ctx.fillStyle = '#8f876b'; ctx.fillRect(0, 0, n, 5); ctx.fillRect(0, 0, 5, n);
    },
    tile(ctx, n) {
      ctx.fillStyle = '#9fb3ae'; ctx.fillRect(0, 0, n, n);
      const cell = n / 8;
      for (let i = 0; i < 64; i++) { const v = 224 + random() * 22 | 0; ctx.fillStyle = `rgb(${v},${v + 5},${v + 2})`; ctx.fillRect((i % 8) * cell + 1.5, (i / 8 | 0) * cell + 1.5, cell - 3, cell - 3); }
    },
    stone(ctx, n) {
      ctx.fillStyle = '#8b8984'; ctx.fillRect(0, 0, n, n);
      speckle(ctx, n, 6000, ['#6664', '#aaa4', '#5553'], 1, 4);
      ctx.fillStyle = '#5a5956'; ctx.fillRect(0, 0, n, 4); ctx.fillRect(0, 0, 4, n);
    }
  };
  const painted = {}, paint = name => painted[name] ||= drawn(256, PAINT[name]);

  const CODE = {
    world: 'varying vec3 vP; varying vec3 vN; varying vec2 vUv;\nvoid main(){ vUv = uv; vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * p; }',
    common: `
      varying vec3 vP; varying vec3 vN; varying vec2 vUv;
      uniform vec4 lamps[${LAMPS}]; uniform vec3 tone, fogTone; uniform float haze, time, pond, high;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec3 shown(vec3 c){ return pow(1. - exp(-c * 1.7), vec3(1. / 2.2)); }
      vec3 hazed(vec3 c){ float d = distance(cameraPosition, vP) * haze; return mix(fogTone, c, exp(-d * d)); }
      float ripples(vec2 p){ float a = sin(p.x * 1.9 + time * 1.1 + sin(p.y * 1.3 + time * .7)), b = sin(p.y * 2.3 - time * .9 + sin(p.x * 1.7 - time * .6)), c = sin((p.x + p.y) * 1.5 + time * .8); return a + b + c; }
      float web(vec2 p){ float v = abs(ripples(p * 1.25)) * .42; return pow(1. - min(1., v), 5.); }`,
    // Walls, floors and ceilings: a pattern laid over them by their place in the world, lit by the panels in the ceiling.
    solid: `
      uniform sampler2D map; uniform vec3 base; uniform float grain, ambient, low; uniform vec4 hole, torch; uniform vec3 torchWay;
      void main(){
        vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        if (hole.w > 0. && abs(vP.y) < .03 && distance(vP.xz, hole.xy) < hole.w) discard;
        vec3 side = abs(n);
        vec2 at = side.y > .6 ? vP.xz : side.x > side.z ? vP.zy : vP.xy;
        vec3 c = texture2D(map, at * grain).rgb; c *= c * base;
        vec3 light = tone * ambient;
        for (int i = 0; i < ${LAMPS}; i++) { vec3 d = lamps[i].xyz - vP; float r = dot(d, d); light += tone * lamps[i].w * (.16 + .84 * max(0., dot(n, d) / sqrt(r + .01))) / (.7 + r * .20); }
        if (side.y < .6) { float edge = min(vP.y - low, high - vP.y); light *= .50 + .50 * smoothstep(0., .8, edge); }
        if (hole.w > 0. && side.y > .6 && abs(vP.y) < .03) c *= .25 + .75 * smoothstep(hole.w, hole.w + .28, distance(vP.xz, hole.xy));
        vec3 beam = vP - torch.xyz; float far = length(beam);
        light += vec3(1., .95, .82) * torch.w * pow(smoothstep(.80, 1., dot(beam / far, torchWay)), 1.6) * max(.1, dot(n, -beam / far)) / (1. + far * far * .05);
        float sunk = max(0., pond - vP.y);
        if (pond > -50.) {
          light += tone * web(vP.xz + vP.y * .4) * (sunk > 0. ? .85 : .16 * step(0., n.y + .5));
          vec3 up = normalize(cameraPosition - vP); float path = sunk * (1. + 1. / max(.28, abs(up.y)));
          c = c * light * exp(-path * vec3(.62, .075, .11)) + vec3(.003, .075, .082) * (1. - exp(-path * .46));
        } else c *= light;
        gl_FragColor = vec4(shown(hazed(c)), 1.);
      }`,
    // The surface: the panels in the ceiling are mirrored in it, and rings run out from where something fell in.
    water: `
      uniform vec4 ring; uniform vec3 deep;
      vec2 slope(vec2 p){ float e = .05; float h = ripples(p); return vec2(ripples(p + vec2(e, 0.)) - h, ripples(p + vec2(0., e)) - h) / e; }
      void main(){
        vec3 eye = normalize(vP - cameraPosition);
        vec2 s = slope(vP.xz) * .016 + slope(vP.zx * 2.7 + 4.) * .008;
        vec2 d = vP.xz - ring.xy; float far = length(d), front = ring.z * 2.1;
        if (ring.z > 0.) s += normalize(d + .001) * sin((far - front) * 11.) * .30 * ring.w * exp(-abs(far - front) * 1.8) * exp(-ring.z * .55);
        vec3 n = normalize(vec3(-s.x, 1., -s.y)), r = reflect(eye, n);
        float glance = .04 + .96 * pow(1. - max(0., -dot(eye, n)), 5.);
        vec3 c = fogTone * .75; float t = (high - vP.y) / max(.02, r.y); vec2 q = vP.xz + r.xz * t;
        for (int i = 0; i < ${LAMPS}; i++) { vec2 o = abs(q - lamps[i].xz); c += tone * min(2.6, lamps[i].w) * 1.5 * (1. - smoothstep(.55, .95, max(o.x, o.y))); }
        gl_FragColor = vec4(shown(hazed(mix(deep, c, clamp(glance * 1.4, 0., 1.)))), clamp(.16 + glance * 1.5, 0., .96));
      }`,
    // Down the hole: one storey below the other, less of each to be seen.
    shaft: `
      uniform vec4 hole;
      void main(){
        float y = -vP.y, storey = floor(y / 3.3), at = fract(y / 3.3), round = atan(vP.z - hole.y, vP.x - hole.x) / 6.2832 + .5;
        float slab = smoothstep(.10, .12, at) * (1. - smoothstep(.97, .99, at)), open = step(.45, hash(vec2(floor(round * 7.), storey)));
        vec3 wall = vec3(.52, .41, .13) * (.70 + .30 * step(.45, fract(round * 44.))), room = vec3(1.15, .86, .32) * (.35 + .65 * smoothstep(1., .2, at));
        vec3 c = mix(vec3(.13, .095, .045) * (.7 + .5 * hash(floor(vec2(round * 90., y * 22.)))), mix(wall * .42, room, open), slab);
        c *= exp(-y * .085) * (.55 + .45 * sin(storey * 2.4 + time * 3.) * step(.8, hash(vec2(storey, 3.))) + .25);
        gl_FragColor = vec4(shown(c), 1.);
      }`,
    // Inside the slide: coloured bands, joints, daylight that is not daylight, and water along the bottom.
    tube: `
      uniform vec3 one, two; uniform float length_, stop;
      void main(){
        float s = vUv.x * length_, a = vUv.y * 6.2832, band = step(.5, fract(s / 5.)), joint = 1. - smoothstep(.0, .05, abs(fract(s / 2.5) - .5) * 2.5);
        vec3 c = mix(one, two, band);
        float top = .5 + .5 * normalize(vN).y;
        c *= .22 + 1.10 * pow(top, 1.8) * (.62 + .38 * sin(s * .9));
        c *= 1. - .55 * joint;
        float bottom = smoothstep(.55, .98, 1. - top), run = hash(floor(vec2(a * 26., s * 1.4 - time * 13.)));
        c = mix(c, vec3(.55, .86, .90) * (.35 + .5 * run), bottom * .55);
        float d = distance(cameraPosition, vP);
        c *= mix(1., smoothstep(0., 16., stop - s), step(0., stop));
        gl_FragColor = vec4(shown(mix(fogTone, c, exp(-d * d * haze * haze))), 1.);
      }`,
    // The front of a house with a room behind every window. hour runs the lights; someone may stand there.
    house: `
      uniform float hour, all_; uniform vec2 guest; uniform float wide;
      float figure(vec2 p){ float head = length((p - vec2(0., .30)) / vec2(.105, .135)) - 1.; vec2 q = abs(p - vec2(0., -.62)) - vec2(.27 - .05 * step(p.y, -.5), .70) + .17; float body = (length(max(q, 0.)) - .17) * 6., neck = max(abs(p.x) - .05, abs(p.y - .12) - .10) * 8.; return 1. - smoothstep(-.06, .06, min(min(head, body), neck)); }
      void main(){
        float along = abs(vN.x) > .5 ? vP.z * sign(vN.x) : -vP.x * sign(vN.z), y = vP.y, face = abs(vN.x) > .5 ? 2. + sign(vN.x) : 6. + sign(vN.z);
        vec2 cell = vec2(floor(along / 2.4), floor(y / 3.2)), at = vec2(fract(along / 2.4) - .5, fract(y / 3.2) - .5) * vec2(2.4, 3.2);
        float own = hash(cell + face * 17.3), also = hash(cell.yx + face * 5.1);
        vec2 half_ = vec2(.62, .88); vec2 off = abs(at) - half_;
        float pane = step(max(off.x, off.y), 0.), frame = step(max(off.x, off.y), .11) - pane, bar = pane * step(min(abs(at.x), abs(at.y - .28)), .03);
        float chosen = step(abs(cell.x - guest.x) + abs(cell.y - guest.y) + abs(face - 7.), .1);
        float on = step(.42, own) * step(hour, 3.0 + also * 2.7);
        on = mix(on, step(hour, 6.7), chosen);
        on = max(on, all_);
        float who = max(chosen * smoothstep(1.2, 2.2, hour), all_);
        vec3 lamp = mix(vec3(1., .78, .46), vec3(.80, .92, 1.), step(.78, also)) * (.75 + .5 * own);
        vec3 room = lamp * (.55 + .55 * (at.y + .9) / 1.8) * (1. - .55 * step(.50 + .10 * sin(at.y * 9. + own * 30.), abs(at.x)));
        room = mix(room, vec3(.012), figure(at + vec2(.16 * sin(own * 40.), .10 * sin(also * 30.))) * who);
        vec3 wall = vec3(.030, .030, .038) * (.8 + .4 * hash(floor(vP.xy * 6. + vP.zz * 6.))) * (1. - .25 * step(.93, fract(y / 3.2)));
        wall += lamp * on * .13 * exp(-max(0., max(off.x, off.y)) * 3.);
        vec3 c = mix(wall, vec3(.055, .053, .055) + lamp * on * .12, frame);
        c = mix(c, mix(vec3(.007, .009, .014), room * 1.1, on), pane); c = mix(c, vec3(.05), bar);
        gl_FragColor = vec4(shown(hazed(c)), 1.);
      }`,
    glow: 'uniform vec3 tint; uniform float power;\nvoid main(){ gl_FragColor = vec4(shown(hazed(tint * power)), 1.); }',
    // What the tape makes of the picture.
    tape: `
      varying vec2 vUv; uniform sampler2D picture; uniform float time, cut, fade, grain, fringe, curve, ratio;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 p = vUv - .5; p *= 1. + dot(p, p) * .10 * curve;
        float line = floor((p.y + .5) * 240.), tear = cut * (hash(vec2(line * .07, floor(time * 24.))) - .5) * .22 + (hash(vec2(line, floor(time * 30.))) - .5) * .0011;
        vec2 at = p + .5 + vec2(tear, cut * .06 * sin(time * 40.));
        float o = (.0012 + .0045 * dot(p, p)) * fringe + cut * .012;
        vec3 c = vec3(texture2D(picture, at + vec2(o, 0.)).r, texture2D(picture, at).g, texture2D(picture, at - vec2(o, 0.)).b);
        float snow = hash(floor(vUv * vec2(320. * ratio, 320.)) + fract(time * 7.3) * 91.);
        c += (snow - .5) * .13 * grain;
        c = mix(c, vec3(snow * .42 + .05) * vec3(.94, 1., .93), smoothstep(.15, .85, cut));
        c *= 1. - 1.15 * dot(p, p);
        vec2 edge = abs(at - .5); if (max(edge.x, edge.y) > .5) c = vec3(0.);
        gl_FragColor = vec4(c * fade, 1.);
      }`
  };

  // ------------------------------------------------------------ building
  // Boxes, columns and sheets collected into one mesh.
  function solid() {
    const at = [], facing = [], index = [];
    const quad = (points, n) => { const i = at.length / 3; for (const p of points) { at.push(...p); facing.push(...n); } index.push(i, i + 1, i + 2, i, i + 2, i + 3); };
    const made = {
      box(x0, x1, y0, y1, z0, z1) {
        quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]); quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]);
        quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]); quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
        quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]); quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
        return made;
      },
      floor(x0, x1, z0, z1, y) { quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0]); return made; },
      roof(x0, x1, z0, z1, y) { quad([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, -1, 0]); return made; },
      column(x, z, r, y0, y1) {
        for (let k = 0; k < 20; k++) {
          const a = k / 20 * PI * 2, b = (k + 1) / 20 * PI * 2, i = at.length / 3;
          for (const [c, y] of [[b, y0], [a, y0], [a, y1], [b, y1]]) { at.push(x + cos(c) * r, y, z + sin(c) * r); facing.push(cos(c), 0, sin(c)); }
          index.push(i, i + 1, i + 2, i, i + 2, i + 3);
        }
        return made;
      },
      mesh(material) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(facing, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2));
        geometry.setIndex(index);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        return mesh;
      }
    };
    return made;
  }

  // One scene: its light and haze are shared by everything in it.
  function stage({ tone = [1, .86, .56], fogTone = [.03, .025, .01], haze = .05, pond = -99, high = 3, low = 0, ambient = .10 }) {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(66, 1, .05, 90);
    camera.rotation.order = 'YXZ';
    const shared = {
      lamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -500, 0, 0)) }, tone: { value: new THREE.Vector3(...tone) },
      fogTone: { value: new THREE.Vector3(...fogTone) }, haze: { value: haze }, time: { value: 0 }, pond: { value: pond }, high: { value: high }, low: { value: low },
      hole: { value: new THREE.Vector4(0, 0, 0, 0) }, torch: { value: new THREE.Vector4(0, 0, 0, 0) }, torchWay: { value: new THREE.Vector3(0, 0, -1) }, ambient: { value: ambient }
    };
    const material = (code, extra = {}, more = {}) => new THREE.ShaderMaterial({
      vertexShader: CODE.world, fragmentShader: CODE.common + CODE[code],
      uniforms: { ...shared, ...Object.fromEntries(Object.entries(extra).map(([name, value]) => [name, { value }])) }, ...more
    });
    const glow = 1 - exp(-1.7 * fogTone[0]);
    scene.background = new THREE.Color(glow, 1 - exp(-1.7 * fogTone[1]), 1 - exp(-1.7 * fogTone[2]));
    scene.fog = new THREE.FogExp2(0, haze);
    scene.fog.color = scene.background;
    const made = {
      scene, camera, shared, material, lamps: [],
      wall: (name, base, grain) => material('solid', { map: paint(name), base: new THREE.Vector3(...base), grain }, { side: THREE.DoubleSide }),
      add(...things) { scene.add(...things); return things[0]; },
      // A light panel under the ceiling. power is set from frame to frame.
      lamp(x, y, z, power = 1.4, size = .58) {
        const pane = material('glow', { tint: new THREE.Vector3(...tone), power: 2.4 }, { side: THREE.DoubleSide }), mesh = new THREE.Mesh(new THREE.PlaneGeometry(size * 2, size * 2), pane);
        mesh.rotation.x = PI / 2;
        mesh.position.set(x, y - .012, z);
        scene.add(mesh);
        const place = shared.lamps.value[made.lamps.length], lamp = { x, y, z, full: power, set(k) { place.set(x, y - .1, z, power * k); pane.uniforms.power.value = .02 + 2.4 * k; } };
        lamp.set(1);
        made.lamps.push(lamp);
        return lamp;
      },
      look(yaw, pitch, roll = 0) { camera.rotation.set(pitch, yaw, roll); }
    };
    return made;
  }

  // The unsteady hand that holds the camera, and its steps.
  const hand = (t, stride, bob) => ({ x: sin(stride * PI) * .028 * bob, y: -abs(cos(stride * PI)) * .045 * bob, yaw: (sin(t * .9) * .012 + sin(t * 2.3) * .004) * bob, pitch: (sin(t * 1.3) * .008 + sin(t * 3.1) * .003) * bob, roll: (sin(t * .7) * .008 + sin(stride * PI) * .004) * bob });

  // The yellow rooms: a hall with openings to both sides and more of the same behind them.
  function yellowRooms(set, seed, long, gapAt = () => false) {
    const walls = solid(), HIGH = 2.9, CELL = 3.6;
    for (const [side, far] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) for (let i = -1; i < long; i++) {
      const z = -i * CELL, n = i * 7 + side * 3 + far * 29 + seed, x = side * (1.7 + far * 5.2);
      if (hash(n) < (far ? .55 : .42) || gapAt(i, side, far)) { walls.box(x - .1, x + .1, 0, HIGH, z - .35, z + .1); continue; }
      walls.box(x - .1, x + .1, 0, HIGH, z - CELL, z);
      if (!far && hash(n + 5) < .5) walls.box(min(x, x + side * 5), max(x, x + side * 5), 0, HIGH, z - CELL - .1, z - CELL + .1);
    }
    const end = -long * CELL;
    walls.box(-9, 9, 0, HIGH, end - .2, end).box(-9.2, -9, 0, HIGH, end, 6).box(9, 9.2, 0, HIGH, end, 6);
    set.add(walls.mesh(set.wall('paper', [1.05, .98, .72], .42)));
    set.add(solid().floor(-9, 9, end, 6, 0).mesh(set.wall('carpet', [.95, .84, .56], .55)));
    set.add(solid().roof(-9, 9, end, 6, HIGH).mesh(set.wall('ceiling', [.95, .88, .66], .84)));
  }

  // The rebar figure needs ordinary lights.
  function figure(set, x, z) {
    const iron = new THREE.MeshStandardMaterial({ color: 0x8a7f6c, roughness: .5, metalness: .25, emissive: 0x140d06 });
    const body = createRebarMonsterModel(x, z, 0, iron), lamp = new THREE.PointLight(0xffdf9f, 1.1, 9, 1.4), torch = new THREE.SpotLight(0xfff1d6, 0, 16, .42, .6, 1.2);
    lamp.position.set(x, 2.6, z + 1);
    set.camera.add(torch, torch.target);
    torch.target.position.set(0, 0, -1);
    set.add(set.camera);
    set.add(body, lamp, new THREE.HemisphereLight(0xffedc0, 0x40351c, .22));
    return { body, lamp, torch };
  }

  // ------------------------------------------------------------ the scenes
  // Each returns { length, frame(t, dt, ways) }; ways.bob and ways.calm follow the settings.
  const SCENES = {
    hall: {
      name: 'LEVEL 0',
      build(seed) {
        const set = stage({ haze: .055, fogTone: [.050, .042, .016], high: 2.9 });
        yellowRooms(set, seed, 13);
        for (let i = 0; i < 11; i++) set.lamp(0, 2.9, -1.8 - i * 3.6);
        const { body, lamp, torch } = figure(set, .15, -13.4), weak = 2 + floor(hash(seed) * 3), start = 4.0;
        let stride = 0, at = 1.5;
        return {
          ...set, length: 9.4,
          frame(t, dt, { bob, calm }) {
            const pace = 1.45 * (1 - step(t, start - .2, start + .8)) - .55 * step(t, 7.7, 8.2);
            at -= pace * dt;
            stride += abs(pace) * dt * 1.5;
            const h = hand(t, stride, bob), scare = step(t, start, start + .2);
            set.camera.position.set(h.x, 1.62 + h.y, at);
            set.look(h.yaw + .22 * sin(t * .55) * (1 - scare), h.pitch - .03, h.roll);
            // One after the other they go out, from the far end.
            set.lamps.forEach((lamp, i) => {
              const out = start + (10 - i) * .27, buzz = !calm && i === weak && sin(t * 34) * cos(t * 19.3) > .45 ? .35 : 1;
              lamp.set(buzz * (calm ? 1 - step(t, out - .25, out + .25) : t < out ? 1 : t < out + .09 ? .35 : 0));
            });
            const light = step(t, 7.05, calm ? 7.5 : 7.1), { torch: beam, torchWay, ambient } = set.shared;
            ambient.value = mix(.10, .012, step(t, start, 7));
            set.scene.fog.color.setRGB(mix(.082, .012, step(t, start, 7)), mix(.069, .010, step(t, start, 7)), mix(.027, .006, step(t, start, 7)));
            set.shared.fogTone.value.set(.05, .042, .016).multiplyScalar(mix(1, .10, step(t, start, 7)));
            beam.value.set(set.camera.position.x, set.camera.position.y - .1, set.camera.position.z, 3.4 * light);
            set.camera.getWorldDirection(torchWay.value);
            torch.intensity = 7 * light;
            lamp.intensity = 1.1 * (1 - step(t, start, start + 1.6));
            // It was not there before.
            body.visible = t > 5.4;
            const run = step(t, 7.9, 8.2);
            body.position.z += 9 * run * dt;
            if (body.position.z > at - 1.0) body.position.z = at - 1.0;
            animateRebarMonsterModel(body, dt, run > 0 ? 'chasing' : 'idle', run > 0 ? 5 : 0);
          }
        };
      }
    },

    hole: {
      name: 'LEVEL 0',
      build(seed) {
        const set = stage({ haze: .05, fogTone: [.050, .042, .016], high: 2.9 }), Z = -6.2, R = 1.15;
        yellowRooms(set, seed, 7, (i, side) => i > 0 && i < 3);
        for (let i = 0; i < 6; i++) set.lamp(i % 2 ? 3.6 : 0, 2.9, -1.8 - floor(i / 2) * 3.6 - (i % 2 ? 1.8 : 0));
        set.shared.hole.value.set(0, Z, 0, R);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 90, 48, 1, true), set.material('shaft', {}, { side: THREE.BackSide }));
        shaft.position.set(0, -45, 0);
        const pit = new THREE.Group();
        pit.add(shaft);
        pit.position.z = Z;
        set.add(pit);
        let stride = 0, z = 1.2, y = 1.62, fall = 0;
        return {
          ...set, length: 9.2,
          frame(t, dt, { bob, calm }) {
            const pace = 1.5 * (1 - step(t, 3.6, 4.5)), over = step(t, 6.0, 6.7);
            z -= pace * dt;
            stride += pace * dt * 1.5;
            if (t > 6.35) { fall += 9.8 * dt; y -= fall * dt; }
            const h = hand(t, stride, bob), down = step(t, 2.6, 4.9), stand = min(z, z), x = h.x * (1 - over), roll = h.roll + (y < 1 ? .30 * sin((1 - y) * .14) * bob : 0);
            set.camera.position.set(x, y + h.y, mix(stand, Z + .15, over));
            set.look(h.yaw + (y < 1 ? (1 - y) * .035 * bob : 0), mix(-.10, -1.12, down) - .40 * over + h.pitch, roll);
            set.lamps[1].set(!calm && sin(t * 31) * cos(t * 17) > .5 ? .4 : 1);
          }
        };
      }
    },

    pool: {
      name: 'POOLROOMS',
      build(seed) {
        const set = stage({ tone: [.86, 1, .95], fogTone: [.14, .27, .26], haze: .034, pond: -.12, high: 4.6, low: -1.7, ambient: .20 }), END = -34;
        const tiles = set.wall('tile', [.80, .86, .82], .55), hall = solid();
        hall.floor(-7, 7, END, 4, -1.7).box(-7.4, -5.2, -1.7, 0, END, 4).box(5.2, 7.4, -1.7, 0, END, 4);
        hall.roof(-7.4, 7.4, END, 4, 4.6).box(-7.6, -7.2, 0, 4.6, END, 4).box(-7.4, 7.4, -1.7, 4.6, END - .3, END);
        for (let i = 0; i < 9; i++) { const z = 2 - i * 4; hall.box(7.2, 7.6, 0, 4.6, z - 2.2, z); hall.box(7.2, 7.6, 3.1, 4.6, z - 4, z - 2.2); }
        hall.box(11, 11.3, 0, 4.6, END, 4).floor(7.2, 11.2, END, 4, 0).roof(7.2, 11.2, END, 4, 4.6);
        for (let i = 0; i < 6; i++) for (const x of [-3, 3]) hall.column(x, -4 - i * 5.4, .46, -1.7, 4.6);
        set.add(hall.mesh(tiles));
        for (let i = 0; i < 6; i++) for (const x of i % 2 ? [-5, 5] : [0]) if (set.lamps.length < LAMPS) set.lamp(x, 4.6, -1.6 - i * 5.4, 2.0, .75);
        const water = solid().floor(-5.2, 5.2, END, 4, -.12).mesh(set.material('water', { ring: new THREE.Vector4(0, 0, 0, 0), deep: new THREE.Vector3(.02, .20, .20) }, { transparent: true, depthWrite: false }));
        water.renderOrder = 2;
        set.add(water, new THREE.HemisphereLight(0xeafffb, 0x5fa39d, .42));
        const sun = set.add(new THREE.DirectionalLight(0xf2fffb, .42));
        sun.position.set(1, 5, 3);
        const plastic = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: .32, ...more }), ball = (r, material, x, y, z, a = 1, b = 1, c = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), material); m.position.set(x, y, z); m.scale.set(a, b, c); return m; };
        const duck = new THREE.Group(), yellow = plastic(0xf2c62c), orange = plastic(0xe07a1f), black = plastic(0x101010);
        duck.add(ball(.42, yellow, 0, .16, 0, 1, .72, 1.25), ball(.25, yellow, 0, .60, .30), ball(.12, orange, 0, .56, .57, 1.2, .45, 1), ball(.035, black, .13, .67, .50), ball(.035, black, -.13, .67, .50), ball(.2, yellow, 0, .32, -.50, .7, .6, 1));
        const ring = new THREE.TorusGeometry(.5, .16, 14, 40), shades = [];
        for (let i = 0; i < ring.attributes.position.count; i++) { const red = floor((Math.atan2(ring.attributes.position.getY(i), ring.attributes.position.getX(i)) / PI + 1) * 4) % 2; shades.push(...(red ? [.75, .10, .08] : [.92, .92, .88])); }
        ring.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
        const float = new THREE.Mesh(ring, plastic(0xffffff, { vertexColors: true }));
        float.rotation.x = PI / 2;
        set.add(duck, float);
        const beast = Listener.create(THREE, -.12).one(), side = hash(seed) < .5 ? -1 : 1;
        set.add(beast.group);
        return {
          ...set, length: 10,
          frame(t, dt, { bob }) {
            const h = hand(t, 0, bob), z = 2.6 - t * .62;
            set.camera.position.set(.25 * sin(t * .3) + h.x, .62 + .04 * sin(t * 1.1), z);
            set.look(h.yaw - side * .16 * sin(t * .45), -.10 - .05 * step(t, 3, 5) + h.pitch, h.roll);
            duck.position.set(side * 1.5 + .2 * sin(t * .4), -.17 + .025 * sin(t * 1.7), -4.6 + .15 * t);
            duck.rotation.set(.05 * sin(t * 1.3), .5 + t * .16 * side, .06 * sin(t * 1.7));
            float.position.set(-side * 1.7, -.08 + .02 * sin(t * 1.5 + 1), -7.4 + .1 * t);
            float.rotation.set(PI / 2 + .05 * sin(t * 1.4), .05 * sin(t * 1.9), t * .1);
            // Across below the surface, round, and up in front of the lens.
            const k = step(t, 2.4, 6.4), a = PI * 1.12 * k, x = side * mix(4.6, 0, k) * cos(a * .5), deep = mix(-1.05, -.13, step(t, 6.0, 7.2));
            const now = { x: x, z: -6.6 - 3.0 * sin(a) * .5 }, turn = side * mix(PI / 2, 0, step(t, 5.0, 6.6)) + PI;
            beast.pose({ x: now.x, y: deep, z: now.z, yaw: turn, pitch: .10 * step(t, 6.2, 7.2), pace: 1.6 * (1 - step(t, 5.6, 7)) + .15, ears: .15 + .85 * step(t, 7.2, 7.7), jaw: .65 * step(t, 8.4, 9.2), reach: 0 }, dt, t);
            beast.group.visible = t > 2.2;
          }
        };
      }
    },

    slide: {
      name: 'POOLROOMS',
      build(seed) {
        const points = [], bite = hash(seed + 2) < .5;
        for (let i = 0, a = 0, x = 0, y = 0, z = 0; i < 26; i++) { points.push(new THREE.Vector3(x, y, z)); a += .52 * sin(i * .62 + seed); x += sin(a) * 5; z -= cos(a) * 5; y -= 1.5 + .7 * sin(i * .9); }
        const curve = new THREE.CatmullRomCurve3(points), LONG = curve.getLength(), set = stage({ fogTone: bite ? [.008, .004, .004] : [.75, .92, .90], haze: bite ? .045 : .017 });
        const schemes = [[[.95, .42, .10], [.95, .75, .12]], [[.10, .45, .80], [.80, .92, .95]], [[.75, .12, .20], [.93, .88, .78]]], [one, two] = schemes[floor(hash(seed + 7) * 3)];
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 420, 1, 28), set.material('tube', { one: new THREE.Vector3(...one), two: new THREE.Vector3(...two), length_: LONG, stop: bite ? 88 : -1 }, { side: THREE.BackSide }));
        tube.frustumCulled = false;
        set.add(tube, new THREE.HemisphereLight(0xffffff, 0x806058, .55));
        const head = set.add(new THREE.PointLight(0xffe2d0, 1.5, 12, 1.2)), END = 88, mouth = new THREE.Group(), frames = u => { const p = curve.getPointAt(clamp(u / LONG, 0, 1)), w = curve.getTangentAt(clamp(u / LONG, 0, 1)); return { p, w }; };
        const jaws = [];
        if (bite) {
          const flesh = new THREE.MeshStandardMaterial({ color: 0x7c1a20, roughness: .28, side: THREE.DoubleSide }), bone = new THREE.MeshStandardMaterial({ color: 0xd9cba4, roughness: .5 }), dark = new THREE.MeshBasicMaterial({ color: 0x050102 });
          const throat = new THREE.Mesh(new THREE.CylinderGeometry(.95, .30, 2.6, 28, 6, true), flesh);
          throat.rotation.x = -PI / 2;
          throat.position.z = -1.3;
          const gullet = new THREE.Mesh(new THREE.CircleGeometry(.4, 20), dark);
          gullet.position.z = -2.5;
          mouth.add(throat, gullet);
          for (let row = 0; row < 3; row++) for (let i = 0; i < 18; i++) {
            const a = (i + row * .5) / 18 * PI * 2, long = .34 + .16 * hash(i + row * 31 + seed), tooth = new THREE.Mesh(new THREE.ConeGeometry(.052, long, 7), bone);
            tooth.position.set(cos(a) * .93, sin(a) * .93, -.05 - row * .42);
            tooth.rotation.z = a + PI / 2;
            const holder = new THREE.Group();
            holder.add(tooth);
            mouth.add(holder);
            jaws.push({ tooth, a, long });
          }
          const { p, w } = frames(END);
          mouth.position.copy(p);
          mouth.lookAt(p.clone().sub(w));
          set.add(mouth);
        }
        let s = 1;
        return {
          ...set, length: bite ? 8.6 : 8.2,
          frame(t, dt, { bob }) {
            const speed = 4 + 14 * step(t, 0, 7.4);
            s = min(s + speed * dt, bite ? END - .55 : LONG - 4);
            const here = frames(s), ahead = frames(s + 3.2), bend = frames(s + 6), side = new THREE.Vector3().crossVectors(here.w, new THREE.Vector3(0, 1, 0)).normalize(), lean = clamp(side.dot(bend.w) * 1.3, -.8, .8);
            set.camera.position.copy(here.p).addScaledVector(side, lean * .30);
            set.camera.position.y -= .42 - .02 * sin(t * 31) * bob;
            set.camera.up.set(0, 1, 0);
            set.camera.lookAt(ahead.p.x, ahead.p.y - .15, ahead.p.z);
            set.camera.rotateZ(-lean * .5 * bob);
            head.position.copy(set.camera.position);
            if (!bite) set.shared.haze.value = .017 + .16 * step(t, 6.7, 8.2);
            const shut = bite ? step(s, END - 5, END - .6) : 0;
            for (const { tooth, a, long } of jaws) { const r = .93 - .5 * long - .42 * shut; tooth.position.x = cos(a) * r; tooth.position.y = sin(a) * r; }
          }
        };
      }
    },

    court: {
      name: 'LEVEL 188',
      build(seed) {
        const set = stage({ tone: [.8, .78, .85], fogTone: [.012, .012, .018], haze: .022, high: 40, ambient: .10 }), W = 9.6, H = 25.6;
        const guest = new THREE.Vector2(hash(seed) < .5 ? -1 : 0, 2), house = set.material('house', { hour: 0, all_: 0, guest, wide: W }, { side: THREE.DoubleSide }), walls = solid();
        for (const [x0, x1, z0, z1] of [[-W, W, -W - .2, -W], [-W, W, W, W + .2], [-W - .2, -W, -W, W], [W, W + .2, -W, W]]) walls.box(x0, x1, 0, H, z0, z1);
        set.add(walls.mesh(house));
        set.add(solid().floor(-W, W, -W, W, 0).mesh(set.wall('stone', [.5, .5, .55], .5)));
        const pole = set.wall('stone', [.12, .12, .13], 1);
        set.add(solid().column(2.6, -3.2, .06, 0, 3.4).box(2.35, 2.85, 3.4, 3.46, -3.45, -2.95).mesh(pole));
        const lamp = set.lamp(2.6, 3.4, -3.2, 1.5, .16);
        const { hour, all_ } = house.uniforms;
        return {
          ...set, length: 9.4,
          frame(t, dt, { bob, calm }) {
            const h = hand(t, 0, bob), late = step(t, 6.3, 7.3);
            set.camera.position.set(.3 + h.x, 1.6 + h.y, 5.4 - .10 * t);
            set.look(.14 - .035 * t + h.yaw, .16 + .30 * step(t, .4, 5.6) + h.pitch, h.roll);
            set.camera.fov = 66 - 24 * step(t, 4.6, 6.4) + 24 * step(t, 7.2, 7.5);
            hour.value = t;
            lamp.set(.8 * (1 - step(t, 5.2, 5.4)));
            // Everything goes dark, and then somebody is standing in every window.
            all_.value = calm ? step(t, 7.6, 8.6) : t > 7.75 ? 1 : 0;
            set.shared.ambient.value = .10 - .08 * late + .14 * all_.value;
          }
        };
      }
    },

    still: {
      name: 'STILL WATER',
      build(seed) {
        const set = stage({ tone: [.80, .90, 1], fogTone: [.060, .105, .135], haze: .046, pond: -.30, high: 4.8, low: -3.4, ambient: .055 }), END = -30;
        const hall = solid().floor(-6, 6, END, 4, -3.4).box(-6.4, -6, -3.4, 4.8, END, 4).box(6, 6.4, -3.4, 4.8, END, 4).box(-6, 6, -3.4, 4.8, END - .3, END).roof(-6, 6, END, 4, 4.8);
        for (let i = 0; i < 7; i++) for (const x of [-5.7, 5.7]) hall.column(x, -2 - i * 4.2, .34, -3.4, 4.8);
        set.add(hall.mesh(set.wall('tile', [.72, .78, .86], .42)));
        const pads = solid();
        for (const [x, z, w, d] of [[0, 1.2, 3.4, 2.6], [-1.9, -3.1, 2, 2], [1.7, -6.0, 2, 2], [.7, -9.4, 2.2, 2.2], [1.9, -13, 2, 2], [-.6, -17, 2.4, 2.4], [0, -23, 5, 3]]) pads.box(x - w / 2, x + w / 2, -3.4, 0, z - d / 2, z + d / 2);
        set.add(pads.mesh(set.wall('tile', [1.0, 1.0, .98], .84)));
        for (let i = 0; i < 7; i++) set.lamp(i % 2 ? 1.6 : -1.6, 4.8, -1 - i * 4.2, i > 4 ? 2.4 : 1.35, .55);
        const at = new THREE.Vector3(1.35, -.3, -3.5), ring = new THREE.Vector4(at.x, at.z, 0, 1), side = -1;
        const water = solid().floor(-6, 6, END, 4, -.30).mesh(set.material('water', { ring, deep: new THREE.Vector3(.01, .10, .13) }, { transparent: true, depthWrite: false }));
        water.renderOrder = 2;
        set.add(water, new THREE.HemisphereLight(0xcfe6ff, 0x35606c, .30));
        const top = set.add(new THREE.DirectionalLight(0xe4f1ff, .42));
        top.position.set(-1, 5, 2);
        const pebble = set.add(new THREE.Mesh(new THREE.IcosahedronGeometry(.055, 1), new THREE.MeshStandardMaterial({ color: 0xb9b6ad, roughness: .8 })));
        const drops = new THREE.BufferGeometry(), COUNT = 46, spray = new Float32Array(COUNT * 3), ways = Array.from({ length: COUNT }, (_, i) => [(hash(i) - .5) * 1.7, 1.4 + 2.4 * hash(i + 50), (hash(i + 90) - .5) * 1.7]);
        drops.setAttribute('position', new THREE.BufferAttribute(spray, 3));
        const splash = set.add(new THREE.Points(drops, new THREE.PointsMaterial({ color: 0xe6fbff, size: .035, transparent: true, opacity: .85 })));
        splash.frustumCulled = false;
        const beast = Listener.create(THREE, -.30).one(), HIT = 1.7, from = new THREE.Vector3(.35, 1.45, .7);
        set.add(beast.group);
        let x = -4.6, z = -14, yaw = PI * .75;
        return {
          ...set, length: 9.6,
          frame(t, dt, { bob }) {
            const h = hand(t, 0, bob), duck = step(t, 6.8, 7.6);
            set.camera.position.set(-.1 + h.x, 1.45 + h.y - .35 * duck, .9);
            set.look(-.20 * step(t, .5, 1.6) + .06 * step(t, 6.4, 7.4) + h.yaw, -.21 + h.pitch, h.roll);
            const f = clamp((t - .7) / (HIT - .7), 0, 1);
            pebble.visible = t > .7 && t < HIT;
            pebble.position.lerpVectors(from, at, f);
            pebble.position.y += 1.5 * 4 * f * (1 - f) * .5;
            ring.z = max(0, t - HIT);
            const s = t - HIT;
            splash.visible = s > 0 && s < .9;
            for (let i = 0; i < COUNT; i++) { spray[i * 3] = at.x + ways[i][0] * s; spray[i * 3 + 1] = max(-.4, at.y + ways[i][1] * s - 4.9 * s * s); spray[i * 3 + 2] = at.z + ways[i][2] * s; }
            drops.attributes.position.needsUpdate = true;
            // It comes to where the sound was, listens, and then hears the camera.
            const goal = t < 6.6 ? at : set.camera.position, gone = hypot(goal.x - x, goal.z - z), speed = t < 2.3 ? .5 : t < 6.6 ? min(4.4, gone * 2.6) : 7.5 * step(t, 7.3, 7.9);
            const want = t < 2.3 ? PI * .8 : t < 5.6 ? Math.atan2(-(at.x - x), -(at.z - z)) : Math.atan2(-(set.camera.position.x - x), -(set.camera.position.z - z));
            if (gone > .5 || t > 5.6) yaw += Math.atan2(sin(want - yaw), cos(want - yaw)) * (1 - exp(-dt * (t > 5.6 ? 2.6 : 5)));
            if (gone > .6) { x -= sin(yaw) * speed * dt; z -= cos(yaw) * speed * dt; }
            z = min(z, -1.0);
            const charge = step(t, 7.3, 7.9), near = step(hypot(set.camera.position.x - x, set.camera.position.z - z), 4.4, 2.0);
            beast.pose({ x, y: mix(mix(-1.2, -.46, step(t, 2.4, 3.4)), -.14, step(t, 4.6, 5.4)) - .30 * charge + .75 * near * charge, z, yaw, pitch: .10 * near, pace: .3 + speed * .45, ears: .2 + .8 * step(t, HIT, HIT + .3) * (1 - .5 * charge), jaw: .3 * step(t, 5, 5.4) + .7 * charge, reach: near * charge }, dt, t);
          }
        };
      }
    }
  };

  // ------------------------------------------------------------ the show
  // canvas: where to draw. ways(): { bob, calm, grain, fringe, curve, fps, scale }. told(name): a new scene is on.
  function start(canvas, ways, told) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.LinearEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const target = new THREE.WebGLRenderTarget(16, 16);
    target.texture.encoding = THREE.sRGBEncoding;
    const sheet = new THREE.Scene(), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), uniforms = Object.fromEntries(Object.entries({ picture: target.texture, time: 0, cut: 1, fade: 1, grain: .25, fringe: 1, curve: 1, ratio: 1 }).map(([name, value]) => [name, { value }]));
    const tape = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: CODE.tape, uniforms, depthTest: false, depthWrite: false }));
    tape.frustumCulled = false;
    sheet.add(tape);
    const CUT = .42, order = [];
    let now = null, t = 0, clock = 0, last = 0, next = 0, asked = 0, held = false, broken = 0, drawnFrames = 0, wantName = null;

    function clear(scene) {
      scene.traverse(part => { part.geometry?.dispose(); for (const material of [part.material].flat()) material?.dispose(); });
    }
    // Every scene once before any of them comes back, and never the same one twice in a row.
    function pick() {
      if (!order.length) {
        const names = Object.keys(SCENES).sort(() => random() - .5);
        if (now && names[0] === now.key) names.push(names.shift());
        order.push(...names);
      }
      return order.shift();
    }
    function change() {
      const key = wantName || pick();
      wantName = null;
      if (now) clear(now.scene);
      try {
        now = { key, ...SCENES[key].build(floor(random() * 900) + 1) };
        size();
        renderer.compile(now.scene, now.camera);
        told(SCENES[key].name, key);
        broken = 0;
      } catch (error) {
        console.error('menu scene ' + key, error);
        now = null;
        if (++broken > 6) held = true;
      }
      t = 0;
    }
    function size() {
      const wide = canvas.clientWidth || innerWidth, tall = canvas.clientHeight || innerHeight, scale = min(1, 1100 / wide, 720 / tall) * clamp(ways().scale, .5, 1);
      if (canvas.width !== wide || canvas.height !== tall) renderer.setSize(wide, tall, false);
      target.setSize(max(2, wide * scale | 0), max(2, tall * scale | 0));
      uniforms.ratio.value = wide / tall;
      if (now) { now.camera.aspect = wide / tall; now.camera.updateProjectionMatrix(); }
    }
    function frame(time) {
      asked = requestAnimationFrame(frame);
      const { bob, calm, grain, fringe, curve, fps } = ways();
      if (time + .5 < next) return;
      next = max(time, next + 1000 / min(60, fps));
      const dt = clamp((time - last) / 1000, 0, .05);
      last = time;
      clock += dt;
      if (!held) {
        t += dt;
        if (!now || t >= now.length) change();
      }
      // Torn at both ends, as where a recording was stopped and started again.
      const edge = !now || held ? 1 : max(1 - t / CUT, 1 - (now.length - t) / (CUT * .6), 0);
      uniforms.time.value = clock % 97;
      uniforms.cut.value = calm ? 0 : held ? .74 : clamp(edge, 0, 1);
      uniforms.fade.value = held ? .30 : calm ? 1 - clamp(edge, 0, 1) : 1;
      uniforms.grain.value = grain; uniforms.fringe.value = fringe; uniforms.curve.value = curve;
      if (now && !held) {
        now.shared.time.value = t + 20;
        now.frame(t, dt, { bob, calm });
        now.camera.updateProjectionMatrix();
        renderer.setRenderTarget(target);
        renderer.render(now.scene, now.camera);
      }
      renderer.setRenderTarget(null);
      renderer.render(sheet, flat);
      drawnFrames++;
    }
    const resized = () => size();
    addEventListener('resize', resized);
    size();
    asked = requestAnimationFrame(frame);
    return {
      // The picture is gone while the game takes over.
      hold(on) { held = on; },
      // For looking at one scene at a chosen moment.
      show(name, at = 0) { wantName = name; held = false; change(); for (; t < at; t += 1 / 60) { now.shared.time.value = t + 20; now.frame(t, 1 / 60, { bob: 1, calm: false }); } },
      get state() { return { key: now?.key, t, length: now?.length, frames: drawnFrames, triangles: renderer.info.render.triangles }; },
      memory: () => JSON.stringify(renderer.info.memory),
      stop() {
        cancelAnimationFrame(asked);
        removeEventListener('resize', resized);
        if (now) clear(now.scene);
        now = null;
        for (const texture of Object.values(painted)) texture.dispose();
        for (const name of Object.keys(painted)) delete painted[name];
        target.dispose();
        tape.material.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      }
    };
  }
  window.MenuScenes = { start, names: Object.keys(SCENES) };
})();
