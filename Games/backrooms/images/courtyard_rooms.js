// The building around the Courtyard of Windows: thirty-one rooms on each of six storeys, one behind
// every window, a corridor running all the way round, and three staircases.
//
// A room has coordinates of its own: x along the wall from the middle of its window, y up from its
// floor, z away from the court. Corridors use the same, with x counted from the first window.
(() => {
  'use strict';
  const NEAR = .30, FAR = 4.60, HALL = 4.72, BACK = 7.10, TALL = 3.05, SIDE = 2.04;
  const DOOR = { from: .75, to: 1.95, high: 2.12 }, GATE = { from: -.6, to: .6, high: 2.12 }, LINK = { from: 1.5, to: 2.8, high: 2.15 };
  const STAIR = { top: 1.10, foot: 3.70, steps: 9 }, STAIRS = [[0, 6], [3, 3], [5, 2]], SINK = .6;
  const LAMPS = 256;

  // Surfaces, as the shader tells them apart.
  const WALL = 1, FLOOR = 2, CEILING = 3, WOOD = 4, METAL = 5, CLOTH = 6, GLOW = 7, TEXT = 8, SCREEN = 9, MODEL = 10, BARK = 11;
  // Wall coverings.
  const PLASTER = 0, STRIPES = 1, FLOWERS = 2, TILES = 3, YELLOW = 4, PANELS = 5, MOSS = 6, CONCRETE = 7, CORRIDOR = 8, RED = 9;

  // name, what the admin panel calls it, how often, coverings
  const KINDS = [
    ['bare', 'EMPTY ROOM', 30, [PLASTER, STRIPES, FLOWERS]], ['chair', 'ROOM WITH A CHAIR', 12, [PLASTER, STRIPES, FLOWERS]],
    ['bed', 'BEDROOM', 13, [STRIPES, FLOWERS]], ['study', 'STUDY', 10, [PANELS, STRIPES]], ['dining', 'DINING ROOM', 6, [PANELS, FLOWERS]],
    ['archive', 'ARCHIVE', 6, [PLASTER]], ['tiled', 'TILED ROOM', 6, [TILES]], ['yellow', 'YELLOW ROOM', 6, [YELLOW]],
    ['garden', 'OVERGROWN ROOM', 6, [MOSS]], ['above', 'ROOM ON THE CEILING', 3, [FLOWERS]], ['screens', 'SCREEN ROOM', 3, [PLASTER]],
    ['red', 'RED ROOM', 2, [RED]], ['model', 'MODEL ROOM', 0, [PANELS]]
  ];
  const PAGES = [
    'Thirty-one doors to a floor, six floors. I have counted the windows twice and got a different number each time.',
    'Do not count the people in the windows. They stop when you look. They go on when you don\'t.',
    'If somebody is standing in the corridor, keep your light on them. They cannot bear to be seen clearly.',
    'The telephone knows which room the water is in. Answer it.',
    'I switched on a lamp on the fourth floor, went down to the yard and looked up. There was already somebody standing in it.',
    'The water comes into a different room every time. It is only shallow at the edge.',
    'Someone has built a model of the yard. One of its windows is lit. I have checked. It is always the room you are in.',
    'I woke up in the middle again. The moss was still warm.'
  ];

  function create(THREE, court) {
    const { walls, doors, at, PITCH, STOREY, ROWS, SILL, WIDE, HIGH, shared, NOISE } = court;
    const group = new THREE.Group(), storey = row => row * STOREY;
    // The corridors meet on the line that halves each corner.
    walls.forEach((w, i) => {
      const last = walls[(i + walls.length - 1) % walls.length], turn = Math.acos(Math.max(-1, Math.min(1, last.nx * w.nx + last.nz * w.nz)));
      w.lean = Math.tan(turn / 2);
    });
    let count = 0, around = 0;
    const MID = (HALL + BACK) / 2;
    walls.forEach((w, i) => {
      w.leanEnd = walls[(i + 1) % walls.length].lean;
      w.first = count;
      w.start = around + MID * w.lean;
      count += w.count;
      around += w.long + MID * (w.lean + w.leanEnd);
    });
    const PER = count, HALLWAY = PER * ROWS;

    // ---- What each room's lamp is doing, readable by every shader -----------------------------
    const lampData = new Float32Array(LAMPS * 2 * 4), lampMap = new THREE.DataTexture(lampData, LAMPS, 2, THREE.RGBAFormat, THREE.FloatType);
    lampMap.minFilter = lampMap.magFilter = THREE.NearestFilter;
    const uniforms = { lampMap: { value: lampMap }, signs: { value: null } };
    function light(id, [r, g, b, much], open = 0, wet = 0) {
      lampData.set([r * much, g * much, b * much, 1], id * 4);
      lampData.set([open, wet, 0, 1], (LAMPS + id) * 4);
      lampMap.needsUpdate = true;
    }

    // Numbers for the doors and the landings, drawn once.
    const signs = document.createElement('canvas');
    signs.width = 1024; signs.height = 512;
    {
      const g = signs.getContext('2d');
      g.fillStyle = '#c9c2ad'; g.fillRect(0, 0, 1024, 512);
      g.fillStyle = '#26211b'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '600 25px Georgia, serif';
      for (let id = 0; id < HALLWAY; id++) g.fillText(String((Math.floor(id / PER) + 1) * 100 + id % PER + 1), id % 16 * 64 + 32, Math.floor(id / 16) * 32 + 17);
      g.font = '600 48px Georgia, serif';
      for (let row = 0; row < ROWS; row++) g.fillText(String(row + 1), row * 128 + 64, 384 + 34);
    }
    uniforms.signs.value = new THREE.CanvasTexture(signs);

    // ---- Material -----------------------------------------------------------------------------
    const head = [
      '#include <common>', '#include <fog_pars_fragment>', NOISE,
      'uniform sampler2D lampMap, signs;', 'uniform float time, power, steady, torch;', 'uniform vec3 torchAt, torchWay;',
      'vec4 lampOf(float id, float line) { return texture2D(lampMap, vec2((id + .5) / 256., line)); }',
      'vec3 beam(vec3 p, vec3 n) {',
      '  vec3 t = p - torchAt; float far = length(t); t /= max(far, .01);',
      '  return vec3(1., .95, .84) * torch * smoothstep(.80, .93, dot(t, torchWay)) * (.12 + .88 * max(0., -dot(n, t))) * 4.2 / (1. + .16 * far * far);',
      '}',
      // One lamp in the middle of a room, or a row of them down a corridor, some of them failing.
      'vec3 lit(float id, vec3 at, vec3 n) {',
      `  if (id > ${HALLWAY - .5}) {`,
      '    vec3 sum = vec3(0.); float spot = floor(at.x / 8.4 + .5);',
      '    for (float k = -1.; k < 1.5; k++) {',
      '      float own = hash(vec2(spot + k, id * 3.7)), on = own < .14 ? .05 : own < .24 ? max(steady, step(.42, noise(vec2(time * 7., own * 90.)))) : 1.;',
      `      vec3 d = vec3((spot + k) * 8.4 - at.x, ${(TALL - .1).toFixed(2)} - at.y, ${MID.toFixed(2)} - at.z); float r = dot(d, d);`,
      '      sum += on * (.22 + .78 * max(0., dot(n, d) / sqrt(r))) * 2.1 / (1. + .30 * r);',
      '    }',
      '    return lampOf(id, .25).rgb * power * sum + vec3(.055, .055, .062);',
      '  }',
      '  vec4 more = lampOf(id, .75);',
      `  vec3 d = vec3(-at.x, ${(TALL - .1).toFixed(2)} - at.y, 2.45 - at.z), o = vec3(-at.x * .6, 1.95 - at.y, .2 - at.z); float r = dot(d, d), q = dot(o, o);`,
      '  vec3 sum = lampOf(id, .25).rgb * power * (.20 + .80 * max(0., dot(n, d) / sqrt(r))) * 1.55 / (1. + .26 * r);',
      // Grey light out of the court, and whatever finds its way in under the door.
      '  sum += vec3(.40, .40, .44) * (.30 + more.r) * (.18 + .82 * max(0., dot(n, o) / sqrt(q))) * 1.25 / (1. + .42 * q);',
      '  if (more.g > .5) {',
      '    vec2 c = at.xz * 1.5 + at.y * .9; float w = 0.;',
      '    for (int k = 0; k < 3; k++) { c += vec2(sin(c.y * 1.9 + time * .9), cos(c.x * 1.7 - time * .7)) * .55; w += abs(sin(c.x + c.y)); }',
      '    sum = sum * .25 + vec3(.05, .50, .48) * (.30 + 2.1 * pow(1. - w / 3., 2.2));',
      '  }',
      '  return sum + vec3(.075, .077, .088);',
      '}'
    ].join('\n');
    const tail = ['  #include <tonemapping_fragment>', '  #include <encodings_fragment>', '  #include <fog_fragment>', '}'].join('\n');
    const material = new THREE.ShaderMaterial({
      uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), shared, uniforms), fog: true, extensions: { derivatives: true },
      vertexShader: [
        'attribute vec3 tone, inner;', 'attribute vec2 kind;', 'attribute vec4 cell;', 'varying vec3 vAt, vN, vIn, vTone;', 'varying vec2 vKind;', 'varying vec4 vCell;', '#include <fog_pars_vertex>',
        'void main() {', '  vAt = position; vN = normal; vIn = inner; vTone = tone; vKind = kind; vCell = cell;',
        '  vec4 mvPosition = viewMatrix * vec4(position, 1.);', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vAt, vN, vIn, vTone;', 'varying vec2 vKind;', 'varying vec4 vCell;', head,
        'float line(float v, float size, float wide) { float d = abs(fract(v / size - .5) - .5) * size, w = max(fwidth(v), .0001); return (1. - smoothstep(wide - w * .5, wide + w * .5, d)) * min(1., 2. * wide / w); }',
        'float grain(vec2 p) { return cloud(vec2(p.x * 1.3, p.y * 22.)) * .6 + noise(vec2(p.x * 5., p.y * 90.)) * .4; }',
        'void main() {',
        '  float part = floor(vKind.x + .5), skin = floor(vKind.y + .5), id = floor(vCell.x + .5);',
        `  vec3 at = vCell.yzw, n = normalize(vIn), base = vTone; bool hall = id > ${HALLWAY - .5};`,
        '  float shade = 1., along = abs(n.x) > .7 ? at.z : at.x, seed = hash(vec2(id, 7.)), fine = 1. - smoothstep(.004, .02, length(fwidth(at)));',
        '  if (part < 1.5) {',
        '    vec2 q = vec2(along, at.y);',
        '    if (skin < .5) base = mix(vec3(.60, .59, .56), vec3(.50, .53, .52), seed);',
        '    else if (skin < 1.5) base = mix(vec3(.44, .47, .40), vec3(.52, .40, .34), step(.5, seed)) * (.86 + .20 * smoothstep(.45, .55, abs(fract(q.x / .22) - .5) * 2.));',
        '    else if (skin < 2.5) {',
        '      vec2 f = q / vec2(.34, .30); f.x += .5 * mod(floor(f.y), 2.); vec2 g = fract(f) - .5; float a = atan(g.y, g.x), bloom = smoothstep(.24, .20, length(g) * (1.25 + .3 * cos(a * 5.)));',
        '      base = mix(mix(vec3(.50, .47, .38), vec3(.36, .42, .43), step(.5, seed)), vec3(.44, .22, .20), bloom * .7 * (1. - smoothstep(.02, .10, length(fwidth(f)))));',
        '    } else if (skin < 3.5) base = vec3(.58, .66, .64) * (1. - .45 * max(line(q.x, .15, .004), line(q.y, .15, .004))) * (.94 + .1 * hash(floor(q / .15)));',
        '    else if (skin < 4.5) base = vec3(.56, .46, .17) * (.88 + .16 * step(.5, fract(q.x / .16)) * step(.12, abs(fract(q.y / .32 + .5 * floor(q.x / .16)) - .5)));',
        '    else if (skin < 5.5) base = vec3(.21, .115, .062) * (.75 + .45 * grain(q.yx)) * (1. - .6 * max(line(q.x, .68, .012), max(line(q.y - .1, 1.05, .012), 0.)));',
        '    else if (skin < 6.5) base = mix(vec3(.42, .42, .37), vec3(.07, .13, .04), smoothstep(.35, .62, cloud(q * 1.7 + id) + .42 - q.y * .22));',
        '    else if (skin < 7.5) base = vec3(.46, .45, .43) * (.86 + .22 * cloud(q * 1.3)) * (1. - .3 * line(q.y, 1.0375, .005));',
        '    else if (skin < 8.5) {',
        '      base = q.y < 1.05 ? vec3(.16, .20, .17) * (.8 + .3 * grain(q.yx)) * (1. - .5 * line(q.x, .52, .008)) : vec3(.50, .45, .33) * (.90 + .13 * smoothstep(.4, .6, abs(fract(q.x / .30) - .5) * 2.));',
        '      base = mix(base, vec3(.10, .065, .04), step(abs(q.y - 1.07), .035));',
        '    } else base = vec3(.44, .055, .045) * (.85 + .2 * cloud(q * 2.));',
        // Skirting, damp coming down from the ceiling, and hands along the wall.
        '    if (skin < 2.5 || skin > 7.5 || (skin > 3.5 && skin < 4.5)) base = mix(base, vec3(.42, .40, .36) * (hall ? .35 : 1.), step(at.y, .12));',
        `    base *= 1. - .42 * smoothstep(.52, .80, cloud(q * vec2(.8, .30) + id * 3.1) + .16 * smoothstep(1.2, ${TALL}, at.y));`,
        '    base *= .95 + .10 * noise(q * 70.) * fine;',
        '  } else if (part < 2.5) {',
        '    vec2 q = at.xz;',
        '    if (skin > 2.5 && skin < 3.5) base = vec3(.44, .53, .52) * (1. - .5 * max(line(q.x, .15, .004), line(q.y, .15, .004)));',
        '    else if (skin > 3.5 && skin < 4.5) base = vec3(.27, .225, .095) * (.72 + .5 * cloud(q * 2.)) * (.86 + .28 * noise(q * 60.) * fine);',
        '    else if (skin > 5.5 && skin < 6.5) base = mix(vec3(.026, .060, .018), vec3(.105, .175, .052), cloud(q * 6.) * .6 + noise(q * 34.) * .4);',
        '    else if (skin > 6.5 && skin < 7.5) base = vec3(.40, .39, .37) * (.82 + .3 * cloud(q * 2.));',
        '    else if (skin > 7.5 && skin < 8.5) {',
        // A runner down the middle of the corridor, boards either side.
        `      float mid = abs(q.y - ${MID.toFixed(2)}); base = vec3(.20, .125, .072) * (.7 + .5 * grain(q)) * (1. - .6 * line(q.y, .14, .003));`,
        '      vec3 rug = mix(vec3(.235, .040, .036), vec3(.30, .20, .10), step(abs(mid - .62), .035) + .55 * step(.72, sin(q.x * 9.) * sin(mid * 11.))) * (.8 + .4 * noise(q * 55.) * fine);',
        '      base = mix(base, rug, step(mid, .72)) * (1. - .5 * (1. - smoothstep(.0, .05, abs(mid - .72))));',
        '    } else base = mix(vec3(.30, .20, .115), vec3(.20, .135, .09), seed) * (.72 + .45 * grain(q + hash(vec2(floor(q.y / .13), id)) * 9.)) * (1. - .7 * line(q.y, .13, .0028));',
        '  } else if (part < 3.5) base = (skin > 3.5 && skin < 4.5 ? vec3(.52, .48, .33) * (1. - .35 * max(line(at.x, .6, .012), line(at.z, .6, .012))) : vec3(.56, .55, .53)) * (.86 + .2 * cloud(at.xz * .9));',
        '  else if (part < 4.5) base *= .68 + .55 * grain(vec2(at.y * 1.2 + at.x, at.z * .9 + at.x * .3));',
        '  else if (part > 5.5 && part < 6.5) base *= .82 + .3 * noise(at.xz * 45. + at.y * 40.) * fine + .1 * cloud(at.xz * 5.);',
        '  else if (part > 7.5 && part < 8.5) base = pow(texture2D(signs, vTone.xy).rgb, vec3(2.2));',
        '  else if (part > 10.5) base = mix(vec3(.50, .49, .45), vec3(.045, .04, .035), smoothstep(.55, .68, noise(vec2(atan(vIn.z, vIn.x) * 2., at.y * 9.)) + .2 * noise(at.xy * 30.)));',
        // Corners and edges of the room.
        '  if (part < 3.5) {',
        `    float a = hall ? 9. : ${SIDE} - abs(at.x), b = min(at.z - (hall ? ${HALL} : ${NEAR}), (hall ? ${BACK} : ${FAR}) - at.z), c = min(at.y, ${TALL} - at.y);`,
        '    if (skin > 6.5 && skin < 7.5) c = 1.;',
        '    if (abs(n.x) > .7) a = 9.; if (abs(n.z) > .7) b = 9.; if (abs(n.y) > .7) c = 9.;',
        '    shade *= 1. - .34 * (exp(-max(a, 0.) * 3.2) + exp(-max(b, 0.) * 3.2) + exp(-max(c, 0.) * 3.2));',
        '  }',
        '  vec3 lamp = lit(id, at, n), col;',
        '  if (part > 6.5 && part < 7.5) {',
        '    vec3 own = lampOf(id, .25).rgb * power;',
        '    if (hall) { float o = hash(vec2(floor(at.x / 8.4 + .5), id * 3.7)); own *= o < .14 ? .05 : o < .24 ? max(steady, step(.42, noise(vec2(time * 7., o * 90.)))) : 1.; }',
        '    col = vTone * lamp * .5 + own * 1.7;',
        '  } else if (part > 8.5 && part < 9.5) {',
        '    float snow = hash(floor(vTone.xy * vec2(120., 90.)) + floor(time * 20.)), roll = smoothstep(.25, .0, abs(fract(vTone.y - time * .21) - .5));',
        '    col = vec3(.62, .74, .86) * (.08 + .55 * snow + .35 * roll) * power;',
        '  } else if (part > 9.5 && part < 10.5) {',
        // The model of the court: its walls with every window, and the one belonging to this room.
        `    vec2 g = vec2(vTone.x / ${PITCH.toFixed(2)}, (vTone.y - ${SILL}) / ${STOREY.toFixed(2)}), f = fract(g); float pane = step(abs(f.x - .5), .24) * step(f.y, .39) * step(0., g.y) * step(g.y, 5.9);`,
        '    float own = step(.5, vTone.z) * step(abs(floor(g.y) * 10. + floor(g.x) + 1. - vTone.z), .4);',
        '    col = mix(vec3(.62, .61, .59), vec3(.02, .03, .03), pane) * (lamp + beam(vAt, normalize(vN))) + pane * own * vec3(1.6, 1.0, .42);',
        '  } else col = base * (lamp * shade + beam(vAt, normalize(vN)));',
        // The picture holds few dark steps; a little noise keeps them from showing as patches.
        '  gl_FragColor = vec4(col + .0045 + (hash(gl_FragCoord.xy + fract(time) * 61.) - .5) * .0075, 1.);', tail
      ].join('\n')
    });
    // Doors swing, so they are drawn apart from the rest.
    const leafMaterial = new THREE.ShaderMaterial({
      uniforms: material.uniforms, fog: true, side: THREE.DoubleSide,
      vertexShader: [
        'attribute vec3 tone;', 'attribute vec4 own;', 'varying float vFace;', 'varying vec3 vAt, vN, vTone, vSpot;', 'varying vec4 vOwn;', '#include <fog_pars_vertex>',
        'void main() {', '  vec4 p = instanceMatrix * vec4(position, 1.); vAt = p.xyz; vN = mat3(instanceMatrix) * normal; vTone = tone; vOwn = own; vSpot = position; vFace = normal.z;',
        '  vec4 mvPosition = viewMatrix * p;', '  gl_Position = projectionMatrix * mvPosition;', '  #include <fog_vertex>', '}'
      ].join('\n'),
      // own: the room, how far along the corridor, whether it leads to the court, how far open.
      fragmentShader: [
        'varying float vFace;', 'varying vec3 vAt, vN, vTone, vSpot;', 'varying vec4 vOwn;', head,
        'void main() {',
        `  float row = floor((vOwn.x + .5) / ${PER}.); vec3 n = normalize(vN); bool outer = vFace > .5 && vOwn.w < .3;`,
        `  vec3 room = lit(vOwn.x, vec3(1.1, vSpot.y, vOwn.z > .5 ? .5 : 4.2), normalize(vec3(-.4, .1, vOwn.z > .5 ? 1. : -1.)));`,
        `  vec3 other = vOwn.z > .5 ? vec3(.40, .395, .42) : lit(${HALLWAY}. + row, vec3(vOwn.y, vSpot.y, 4.9), vec3(0., 0., 1.));`,
        '  float grain = noise(vec2(vSpot.x * 40., vSpot.y * 2.)) * .5 + noise(vec2(vSpot.x * 130., vSpot.y * 5.)) * .5;',
        '  vec3 col = vTone * (.72 + .5 * grain) * ((outer ? other : room) + beam(vAt, n));',
        // The picture holds few dark steps; a little noise keeps them from showing as patches.
        '  gl_FragColor = vec4(col + .0045 + (hash(gl_FragCoord.xy + fract(time) * 61.) - .5) * .0075, 1.);', tail
      ].join('\n')
    });

    // ---- Building blocks -------------------------------------------------------------------------
    let data = null, segments = [], grid = new Map();
    const fresh = () => ({ position: [], normal: [], inner: [], tone: [], kind: [], cell: [], index: [] });
    const spot = (f, x, y, z) => at(f.w, f.u + x, f.y + y, -z);
    const turnOut = (w, [a, b, c]) => [w.rx * a - w.nx * c, b, w.rz * a - w.nz * c];
    function quad(f, points, inner, tone, part, skin = f.skin, tones) {
      const base = data.position.length / 3, world = points.map(p => spot(f, ...p)), normal = turnOut(f.w, inner);
      const [a, b, c] = world, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], g = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const turned = (e[1] * g[2] - e[2] * g[1]) * normal[0] + (e[2] * g[0] - e[0] * g[2]) * normal[1] + (e[0] * g[1] - e[1] * g[0]) * normal[2] < 0;
      points.forEach((p, k) => {
        data.position.push(...world[k]);
        data.normal.push(...normal);
        data.inner.push(...inner);
        data.tone.push(...(tones ? tones[k] : tone));
        data.kind.push(part, skin);
        data.cell.push(f.id, ...p);
      });
      data.index.push(...(turned ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map(k => base + k));
    }
    // x0..x1 across, y0..y1 up at depth z, facing the court (-1) or away from it (1).
    const upright = (f, x0, x1, y0, y1, z, face, part = WALL, tone = [1, 1, 1], skin) => x1 - x0 > .001 && y1 - y0 > .001 && quad(f, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, face], tone, part, skin);
    const flank = (f, x, z0, z1, y0, y1, face, part = WALL, tone = [1, 1, 1], skin) => z1 - z0 > .001 && y1 - y0 > .001 && quad(f, [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], [face, 0, 0], tone, part, skin);
    const flat = (f, x0, x1, z0, z1, y, face, part, tone = [1, 1, 1], skin) => quad(f, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, face, 0], tone, part, skin);
    // A box: middle, half sizes, turned about its own upright axis.
    function box(f, x, y0, y1, z, hx, hz, tone, part = WOOD, turn = 0) {
      const c = Math.cos(turn), s = Math.sin(turn), p = (a, y, b) => [x + a * c - b * s, y, z + a * s + b * c];
      for (const k of [-1, 1]) {
        quad(f, [p(k * hx, y0, -hz), p(k * hx, y0, hz), p(k * hx, y1, hz), p(k * hx, y1, -hz)], [c * k, 0, s * k], tone, part);
        quad(f, [p(-hx, y0, k * hz), p(hx, y0, k * hz), p(hx, y1, k * hz), p(-hx, y1, k * hz)], [-s * k, 0, c * k], tone, part);
        const y = k < 0 ? y0 : y1;
        quad(f, [p(-hx, y, -hz), p(hx, y, -hz), p(hx, y, hz), p(-hx, y, hz)], [0, k, 0], tone, part);
      }
    }
    function post(f, x, z, r, y0, y1, tone, part, sides = 9) {
      for (let k = 0; k < sides; k++) {
        const a = k / sides * Math.PI * 2, b = (k + 1) / sides * Math.PI * 2, m = (a + b) / 2;
        quad(f, [[x + Math.cos(a) * r, y0, z + Math.sin(a) * r], [x + Math.cos(b) * r, y0, z + Math.sin(b) * r], [x + Math.cos(b) * r, y1, z + Math.sin(b) * r], [x + Math.cos(a) * r, y1, z + Math.sin(a) * r]], [Math.cos(m), 0, Math.sin(m)], tone, part);
      }
    }
    // Something in the way, from one spot to another, h thick to either side.
    function block(f, x0, z0, x1, z1, h, y0, y1, door = null) {
      const a = spot(f, x0, 0, z0), b = spot(f, x1, 0, z1), long = Math.hypot(b[0] - a[0], b[2] - a[2]), keys = new Set();
      const segment = { x: a[0], z: a[2], dx: b[0] - a[0], dz: b[2] - a[2], long, h, y0: f.y + y0, y1: f.y + y1, door };
      for (let k = 0, n = Math.ceil(long); k <= n; k++) {
        const cx = Math.floor((a[0] + segment.dx * k / Math.max(1, n)) / 2), cz = Math.floor((a[2] + segment.dz * k / Math.max(1, n)) / 2);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) keys.add((cx + i) * 1000 + cz + j);
      }
      for (const key of keys) grid.has(key) ? grid.get(key).push(segment) : grid.set(key, [segment]);
      segments.push(segment);
    }

    // ---- Furniture. Few things in a room, and all of them out of the way of the door --------------
    const DARK = [.105, .058, .034], PALE = [.36, .25, .15], LINEN = [.50, .49, .45], IRON = [.045, .046, .05];
    function chair(f, x, z, turn, tone = DARK, up = 0) {
      const c = Math.cos(turn), s = Math.sin(turn), p = (a, b) => [x + a * c - b * s, z + a * s + b * c];
      for (const a of [-.18, .18]) for (const b of [-.18, .18]) { const [i, j] = p(a, b); box(f, i, up, up + (b > 0 ? .95 : .44), j, .018, .018, tone, WOOD, turn); }
      box(f, x, up + .43, up + .47, z, .21, .21, tone, WOOD, turn);
      for (const y of [.62, .82]) { const [i, j] = p(0, .185); box(f, i, up + y, up + y + .09, j, .19, .012, tone, WOOD, turn); }
    }
    function table(f, x, z, hx, hz, high = .76, tone = DARK) {
      box(f, x, high - .045, high, z, hx, hz, tone);
      for (const a of [-1, 1]) for (const b of [-1, 1]) box(f, x + a * (hx - .06), 0, high - .045, z + b * (hz - .06), .03, .03, tone);
      block(f, x - hx + .1, z, x + hx - .1, z, hz, 0, high);
    }
    function bed(f, x, z, up) {
      const y = v => up ? TALL - v : v, b = (cx, y0, y1, cz, hx, hz, tone, part) => box(f, cx, Math.min(y(y0), y(y1)), Math.max(y(y0), y(y1)), cz, hx, hz, tone, part);
      b(x, .22, .32, z, .50, 1.0, IRON, METAL);
      b(x, .32, .50, z, .48, .98, LINEN, CLOTH);
      b(x, .50, .56, z + .28, .50, .70, [.17, .20, .19], CLOTH);
      b(x, .50, .61, z - .72, .33, .19, [.56, .55, .52], CLOTH);
      for (const s of [-1, 1]) { b(x, .0, s < 0 ? 1.05 : .72, z + s * 1.0, .50, .02, IRON, METAL); }
      if (!up) block(f, x, z - .6, x, z + .6, .46, 0, .6);
    }
    function screen(f, x, z, turn, size = .3) {
      box(f, x, 0, size * 1.65, z, size, size * .85, [.07, .06, .055], METAL, turn);
      const c = Math.cos(turn), s = Math.sin(turn), b = -size * .85 - .006, p = (a, y) => [x + a * c - b * s, y, z + a * s + b * c], w = size * .8;
      quad(f, [p(-w, size * .35), p(w, size * .35), p(w, size * 1.45), p(-w, size * 1.45)], [s, 0, -c], null, SCREEN, 0, [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]]);
      block(f, x, z, x + .01, z, size, 0, size * 1.65);
    }

    let cells = [], pages = [], phones = [], shown = 0;
    const FURNISH = {
      bare() {}, yellow() {}, red(f, r) { chair(f, 0, 2.4, r() * 6); block(f, 0, 2.4, .01, 2.4, .2, 0, .9); },
      chair(f, r) { const x = (r() - .5) * 1.2; chair(f, x, 1.35, Math.PI + (r() - .5) * .3, r() < .5 ? DARK : PALE); block(f, x, 1.35, x + .01, 1.35, .2, 0, .9); },
      bed(f, r) { const s = r() < .5 && !f.cell.links[0] ? -1 : f.cell.links[1] ? -1 : 1; if (s < 0 && f.cell.links[0]) return; bed(f, s * 1.48, 1.55); if (r() < .6) box(f, s * -1.72, 0, .62, .62, .24, .22, PALE); },
      study(f, r) { table(f, -.3, 1.0, .75, .36); chair(f, -.3, 1.68, 0); box(f, .22, .76, .80, .86, .10, .13, [.35, .07, .05], CLOTH, .3); if (r() < .5) box(f, -.72, .76, 1.08, .86, .05, .05, [.30, .22, .10], METAL); },
      dining(f) { table(f, -.1, 2.0, 1.15, .45); for (const x of [-.85, -.1, .65]) { chair(f, x, 1.32, Math.PI); chair(f, x, 2.68, 0); } for (const x of [-.85, -.1, .65]) for (const z of [1.75, 2.25]) box(f, x, .76, .775, z, .11, .11, [.55, .55, .52], CLOTH, .78); },
      archive(f, r) {
        for (const s of f.cell.links[0] ? [1] : f.cell.links[1] ? [-1] : [-1, 1]) {
          const x = s * 1.82;
          for (const z of [.6, 3.1]) box(f, x, 0, 2.2, z, .19, .02, IRON, METAL);
          for (let y = .12; y < 2.2; y += .52) { box(f, x, y, y + .025, 1.85, .19, 1.25, IRON, METAL); for (let z = .75; z < 3.0; z += .30) if (r() < .62) box(f, x, y + .025, y + .20 + r() * .18, z, .15, .11, [.30 + r() * .1, .24, .15], CLOTH); }
          block(f, x, .6, x, 3.1, .2, 0, 2.2);
        }
      },
      tiled(f) { for (const [x, hx, z, hz] of [[-1.55, .04, 1.6, .9], [-.75, .04, 1.6, .9], [-1.15, .44, .72, .04], [-1.15, .44, 2.48, .04]]) box(f, x, 0, .58, z, hx, hz, [.62, .64, .63], CLOTH); box(f, -1.15, .1, .42, 1.6, .37, .85, [.02, .10, .10], METAL); block(f, -1.15, 1.1, -1.15, 2.1, .42, 0, .6); },
      garden(f, r) { for (let k = 0, x = -1.5; k < 4; k++, x += .75 + r() * .3) { const z = .9 + r() * 1.9, radius = .05 + r() * .05; post(f, x, z, radius, 0, TALL, [1, 1, 1], BARK); block(f, x, z, x + .01, z, radius, 0, TALL); } },
      above(f) { bed(f, -1.2, 1.7, true); chairUp(f, .5, 1.2); box(f, .4, TALL - .70, TALL - .66, 2.3, .5, .35, DARK); post(f, .4, 2.3, .05, TALL - .66, TALL, DARK, WOOD, 6); },
      screens(f, r) { screen(f, -1.5, .9, Math.PI + .5, .30); screen(f, -.85, .8, Math.PI + .1, .22); if (r() < .7) screen(f, 1.4, 1.0, Math.PI - .6, .26); },
      model(f) {
        table(f, 0, 2.1, .92, .80, .72);
        const size = .030, high = 26.4 * size;
        for (const w of walls) {
          const a = [w.ax * size, w.az * size + 2.1], b = [(w.ax + w.rx * w.long) * size, (w.az + w.rz * w.long) * size + 2.1], own = w === f.w ? f.row * 10 + f.col + 1 : 0, lead = PITCH / 2 - w.from;
          for (const s of [-1, 1]) quad(f, [[a[0], .72, a[1]], [b[0], .72, b[1]], [b[0], .72 + high, b[1]], [a[0], .72 + high, a[1]]], [w.nx * s, 0, w.nz * s], null, MODEL, 0, [[lead, 0, own], [lead + w.long, 0, own], [lead + w.long, 26.4, own], [lead, 26.4, own]]);
        }
        box(f, 0, .72, .727, 2.1, .1, .1, PALE, WOOD, .4);
      },
      entry() {}, stairs() {}
    };
    function chairUp(f, x, z) { for (const a of [-.18, .18]) for (const b of [-.18, .18]) box(f, x + a, TALL - .44, TALL, z + b, .018, .018, DARK); box(f, x, TALL - .47, TALL - .43, z, .21, .21, DARK); box(f, x, TALL - .95, TALL - .47, z + .19, .19, .014, DARK); }

    // ---- One room ------------------------------------------------------------------------------------
    function shell(f, cell) {
      const stairs = cell.kind === 'stairs', high = stairs ? STOREY : TALL, top = stairs ? STOREY : TALL, sill = SILL, head = SILL + HIGH, half = WIDE / 2;
      if (cell.gate) {
        upright(f, -SIDE, GATE.from, 0, top, NEAR, 1); upright(f, GATE.to, SIDE, 0, top, NEAR, 1); upright(f, GATE.from, GATE.to, GATE.high, top, NEAR, 1);
        flat(f, GATE.from, GATE.to, 0, NEAR, 0, 1, FLOOR);
      } else {
        upright(f, -SIDE, -half, 0, top, NEAR, 1); upright(f, half, SIDE, 0, top, NEAR, 1); upright(f, -half, half, 0, sill, NEAR, 1); upright(f, -half, half, head, top, NEAR, 1);
        // Inner board and sides of the window.
        flat(f, -half - .05, half + .05, .22, NEAR + .07, sill, 1, WOOD, [.42, .41, .38]); upright(f, -half - .05, half + .05, sill - .03, sill, NEAR + .07, 1, WOOD, [.42, .41, .38]);
        flat(f, -half, half, .22, NEAR, head, -1, WOOD, [.42, .41, .38]); flank(f, -half, .22, NEAR, sill, head, 1, WOOD, [.42, .41, .38]); flank(f, half, .22, NEAR, sill, head, -1, WOOD, [.42, .41, .38]);
      }
      [-1, 1].forEach((s, k) => {
        if (!cell.links[k]) { flank(f, s * SIDE, NEAR, FAR, 0, high, -s); return; }
        flank(f, s * SIDE, NEAR, LINK.from, 0, high, -s); flank(f, s * SIDE, LINK.to, FAR, 0, high, -s); flank(f, s * SIDE, LINK.from, LINK.to, LINK.high, high, -s);
        const a = s < 0 ? -PITCH / 2 : SIDE, b = s < 0 ? -SIDE : PITCH / 2;
        flat(f, a, b, LINK.from, LINK.to, 0, 1, FLOOR); flat(f, a, b, LINK.from, LINK.to, LINK.high, -1, WOOD, [.35, .33, .29]);
        upright(f, a, b, 0, LINK.high, LINK.from, 1, WOOD, [.35, .33, .29]); upright(f, a, b, 0, LINK.high, LINK.to, -1, WOOD, [.35, .33, .29]);
      });
      if (stairs) { flight(f, cell); return; }
      flat(f, -SIDE, SIDE, NEAR, FAR, 0, 1, FLOOR);
      flat(f, -SIDE, SIDE, NEAR, FAR, TALL, -1, CEILING);
      upright(f, -SIDE, DOOR.from, 0, TALL, FAR, -1); upright(f, DOOR.to, SIDE, 0, TALL, FAR, -1); upright(f, DOOR.from, DOOR.to, DOOR.high, TALL, FAR, -1);
      frame(f, DOOR, FAR, HALL);
      // The lamp, and its switch beside the door.
      box(f, 0, TALL - .10, TALL, 2.45, .17, .17, [.6, .58, .52], GLOW);
      box(f, .55, 1.12, 1.24, FAR - .008, .04, .008, [.6, .58, .52], CLOTH);
    }
    function frame(f, hole, z0, z1) {
      const wood = [.13, .075, .045];
      flat(f, hole.from, hole.to, z0, z1, 0, 1, FLOOR); flat(f, hole.from, hole.to, z0, z1, hole.high, -1, WOOD, wood);
      flank(f, hole.from, z0, z1, 0, hole.high, 1, WOOD, wood); flank(f, hole.to, z0, z1, 0, hole.high, -1, WOOD, wood);
      for (const z of [z0 - .012, z1 + .012]) {
        for (const x of [hole.from - .035, hole.to + .035]) box(f, x, 0, hole.high + .07, z, .035, .014, wood);
        box(f, (hole.from + hole.to) / 2, hole.high, hole.high + .07, z, (hole.to - hole.from) / 2, .014, wood);
      }
    }
    // Two flights with a landing below the window: up on the left, on up to the right.
    function flight(f, cell) {
      const STONE = [.40, .39, .37], rise = STOREY / 2 / STAIR.steps, tread = (STAIR.foot - STAIR.top) / STAIR.steps, top = cell.row === ROWS - 1;
      const slab = (x0, x1, z0, z1, y0, y1) => box(f, (x0 + x1) / 2, y0, y1, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, STONE, CLOTH);
      slab(-SIDE, SIDE, STAIR.foot, HALL, -.22, 0);
      if (!cell.row) flat(f, -SIDE, SIDE, NEAR, STAIR.foot, 0, 1, FLOOR);
      if (!top) {
        for (let k = 0; k < STAIR.steps; k++) {
          slab(-SIDE, 0, STAIR.foot - (k + 1) * tread, STAIR.foot - k * tread, Math.max(k ? 0 : -.2, (k + 1) * rise - .42), (k + 1) * rise);
          slab(0, SIDE, STAIR.top + k * tread, STAIR.top + (k + 1) * tread, STOREY / 2 + (k + 1) * rise - .42, STOREY / 2 + (k + 1) * rise);
        }
        slab(-SIDE, SIDE, NEAR, STAIR.top, STOREY / 2 - .2, STOREY / 2);
      } else {
        flat(f, -SIDE, SIDE, NEAR, HALL, TALL, -1, CEILING);
        // The way up ends here.
        for (let x = -1.95; x < 0; x += .16) box(f, x, 0, .98, STAIR.foot, .012, .012, IRON, METAL);
        box(f, -1.0, .98, 1.03, STAIR.foot, 1.0, .03, DARK);
        block(f, -SIDE, STAIR.foot, 0, STAIR.foot, .04, 0, 1.1);
      }
      box(f, 0, 0, top ? TALL : STOREY, (STAIR.top + STAIR.foot) / 2, .06, (STAIR.foot - STAIR.top) / 2 - .02, STONE, CLOTH);
      block(f, 0, STAIR.top + .06, 0, STAIR.foot - .06, .06, 0, top ? TALL : STOREY);
      if (!cell.row) { upright(f, 0, SIDE, 0, STOREY, STAIR.foot, 1); block(f, 0, STAIR.foot - .05, SIDE, STAIR.foot - .05, .05, 0, TALL); }
      // Storey number on the wall one walks up to, and lamps over the landing and the way in.
      const u = cell.row * 128 / 1024, v = 1 - 384 / 512, tone = [[u, v - .13, 0], [u + .125, v - .13, 0], [u + .125, v, 0], [u, v, 0]];
      const flip = f.w.rx * f.w.nz - f.w.rz * f.w.nx > 0 ? -1 : 1, z0 = 4.13 + flip * .4, z1 = 4.13 - flip * .4;
      quad(f, [[-SIDE + .01, 1.45, z0], [-SIDE + .01, 1.45, z1], [-SIDE + .01, 1.85, z1], [-SIDE + .01, 1.85, z0]], [1, 0, 0], null, TEXT, 0, tone);
      box(f, 0, TALL - .34, TALL - .24, FAR - .25, .22, .06, [.6, .58, .52], GLOW);
      if (top) box(f, 0, TALL - .1, TALL, 2.45, .17, .17, [.6, .58, .52], GLOW);
      upright(f, -SIDE, SIDE, TALL, STOREY, FAR, -1); flat(f, -SIDE, SIDE, FAR, HALL, TALL, -1, CEILING);
      for (const s of [-1, 1]) flank(f, s * SIDE, FAR, HALL, 0, TALL, -s);
    }

    // ---- The corridor of one storey along one wall ---------------------------------------------------
    function corridor(w, row, random) {
      const f = { w, u: w.from, y: storey(row), id: HALLWAY + row, skin: CORRIDOR }, X = u => u - w.from;
      const a0 = X(-HALL * w.lean), a1 = X(-BACK * w.lean), b0 = X(w.long + HALL * w.leanEnd), b1 = X(w.long + BACK * w.leanEnd);
      quad(f, [[a0, 0, HALL], [b0, 0, HALL], [b1, 0, BACK], [a1, 0, BACK]], [0, 1, 0], [1, 1, 1], FLOOR);
      quad(f, [[a0, TALL, HALL], [b0, TALL, HALL], [b1, TALL, BACK], [a1, TALL, BACK]], [0, -1, 0], [1, 1, 1], CEILING);
      upright(f, a1, b1, 0, TALL, BACK, -1);
      block(f, a1, BACK + .1, b1, BACK + .1, .1, 0, STOREY);
      let from = a0;
      for (let col = 0; col < w.count; col++) {
        const cell = cells[row * PER + w.first + col], mid = col * PITCH, stairs = cell.kind === 'stairs';
        const x0 = mid + (stairs ? -SIDE : DOOR.from), x1 = mid + (stairs ? SIDE : DOOR.to);
        upright(f, from, x0, 0, TALL, HALL, 1);
        block(f, from + .06, (FAR + HALL) / 2, x0 - .06, (FAR + HALL) / 2, .06, 0, STOREY);
        if (!stairs) {
          upright(f, x0, x1, DOOR.high, TALL, HALL, 1);
          const n = cell.id, u = n % 16 / 16, v = 1 - Math.floor(n / 16) / 16, tone = [[u, v - .0625, 0], [u + .0625, v - .0625, 0], [u + .0625, v, 0], [u, v, 0]], p = mid + DOOR.from - .32;
          const flip = w.rx * w.nz - w.rz * w.nx > 0 ? -1 : 1;
          quad(f, [[p - flip * .15, 1.55, HALL + .008], [p + flip * .15, 1.55, HALL + .008], [p + flip * .15, 1.70, HALL + .008], [p - flip * .15, 1.70, HALL + .008]], [0, 0, 1], null, TEXT, 0, tone);
        }
        from = x1;
      }
      upright(f, from, b0, 0, TALL, HALL, 1);
      block(f, from + .06, (FAR + HALL) / 2, b0, (FAR + HALL) / 2, .06, 0, STOREY);
      for (let k = Math.ceil((a0 + .3) / 8.4); k * 8.4 < b0 - .3; k++) box(f, k * 8.4, TALL - .06, TALL, MID, .55, .11, [.6, .58, .52], GLOW);
      // Now and then a picture of nothing in particular.
      for (let x = 2.1; x < b0 - 1; x += 4.2) if (random() < .22) { box(f, x, 1.35, 2.05, BACK - .02, .30, .02, DARK); box(f, x, 1.41, 1.99, BACK - .035, .25, .012, [.14 + random() * .2, .15 + random() * .14, .12 + random() * .12], CLOTH); }
      if (w.i === 3) {
        const x = 3 * PITCH - 2.9;
        box(f, x, 1.22, 1.62, BACK - .06, .13, .06, [.02, .02, .022], METAL); box(f, x - .19, 1.25, 1.52, BACK - .07, .03, .04, [.02, .02, .022], METAL); box(f, x, 1.30, 1.42, BACK - .13, .06, .012, [.5, .48, .42], METAL);
        const [px, , pz] = spot(f, x, 0, BACK - .1);
        phones[row] = { x: px, z: pz, y: storey(row), row, ringing: 0 };
      }
    }

    // ---- Doors ---------------------------------------------------------------------------------------
    let leaves = null;
    const leaf = (() => {
      // Drawn as if the wall ran along x; the instances put it in place.
      const wide = DOOR.to - DOOR.from - .02, wood = [.135, .062, .034];
      const save = { position: [], normal: [], tone: [], index: [] };
      const put = (x, y0, y1, z, hx, hz, tone) => {
        for (const [n, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]]) for (const s of [-1, 1]) {
          const base = save.position.length / 3, h = [hx, (y1 - y0) / 2, hz], c = [x, (y0 + y1) / 2, z];
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            save.position.push(...[0, 1, 2].map(k => c[k] + h[k] * (n[k] * s + u[k] * a + v[k] * b)));
            save.normal.push(...n.map(k => k * s));
            save.tone.push(...tone);
          }
          save.index.push(...[0, 1, 2, 0, 2, 3].map(k => base + k));
        }
      };
      put(wide / 2 + .01, .012, GATE.high - .01, .045, wide / 2, .022, wood);
      for (const z of [.018, .072]) { for (const [a, b] of [[.18, .92], [1.12, 1.98]]) for (const x of [.33, .87]) put(x, a, b, z, .20, .006, wood.map(v => v * 1.3)); put(wide - .08, .98, 1.04, z + (z < .04 ? -.03 : .03), .03, .03, [.45, .34, .16]); }
      return save;
    })();
    function placeLeaf(door) {
      const { f, hx, hz, way } = door, a = door.angle, c = Math.cos(a), s = Math.sin(a) * way, { w } = f, [x, y, z] = spot(f, hx, 0, hz);
      // Along the leaf, up, and out of its face towards the corridor.
      const along = turnOut(w, [c, 0, -s]), face = turnOut(w, [s, 0, c]), m = [...along, 0, 0, 1, 0, 0, ...face.map(v => v * way), 0, x, y, z, 1];
      matrix.fromArray(m);
      leaves.setMatrixAt(door.index, matrix);
      leaves.instanceMatrix.needsUpdate = true;
      leaves.geometry.attributes.own.setW(door.index, Math.min(1, a));
      leaves.geometry.attributes.own.needsUpdate = true;
    }
    const matrix = new THREE.Matrix4(), OPEN = 2.98;

    // ---- The whole building ----------------------------------------------------------------------------
    let list = [];
    function build(random) {
      for (const child of [...group.children]) { group.remove(child); child.geometry.dispose(); }
      segments = []; grid = new Map(); cells = []; pages = []; phones = []; list = [];
      const pick = items => items[Math.floor(random() * items.length)], weight = KINDS.reduce((sum, kind) => sum + kind[2], 0);
      for (let row = 0; row < ROWS; row++) for (const w of walls) for (let col = 0; col < w.count; col++) {
        const gate = doors.find(d => d.wall === w.i && d.row === row && d.col === col), stairs = STAIRS.some(([wall, at]) => wall === w.i && at === col);
        let roll = random() * weight, kind = KINDS.find(k => (roll -= k[2]) < 0) || KINDS[0];
        const cell = { id: row * PER + w.first + col, w, row, col, u: w.from + col * PITCH, kind: gate ? 'entry' : stairs ? 'stairs' : kind[0], skin: gate ? PLASTER : stairs ? CONCRETE : pick(kind[3]), gate: !!gate, links: [false, false], locked: random() < .24, page: null };
        cell.number = (row + 1) * 100 + w.first + col + 1;
        cells.push(cell);
      }
      const free = cells.filter(c => c.kind !== 'entry' && c.kind !== 'stairs'), one = pick(free.filter(c => c.row));
      one.kind = 'model'; one.skin = PANELS; one.locked = false;
      // Some neighbours share an opening.
      for (const cell of free) { const next = cells[cell.id + 1]; if (next && next.w === cell.w && next.row === cell.row && next.kind !== 'entry' && next.kind !== 'stairs' && cell !== one && next !== one && random() < .24) cell.links[1] = next.links[0] = true; }
      // Every kind of room can be got into somewhere.
      for (const [kind] of KINDS) { const all = free.filter(c => c.kind === kind); if (all.length && all.every(c => c.locked)) all[0].locked = false; }
      for (const text of PAGES) {
        const cell = pick(free.filter(c => !c.page && !c.locked && ['bare', 'chair', 'study', 'yellow', 'bed', 'red', 'archive'].includes(c.kind) && (pages.filter(p => p.cell.row === c.row).length < 2)));
        if (cell) { cell.page = { text, cell, number: pages.length + 1, read: false }; pages.push(cell.page); }
      }
      for (let row = 0; row < ROWS; row++) {
        data = fresh();
        for (const cell of cells.slice(row * PER, (row + 1) * PER)) {
          const f = cell.f = { w: cell.w, u: cell.u, y: storey(row), id: cell.id, skin: cell.skin, cell, row, col: cell.col };
          shell(f, cell);
          FURNISH[cell.kind](f, random);
          if (cell.page) {
            const desk = cell.kind === 'study', x = desk ? -.35 : -.9, z = desk ? 1.0 : 3.0, y = desk ? .765 : .012;
            quad(f, [[x - .11, y, z - .15], [x + .11, y, z - .13], [x + .10, y, z + .16], [x - .12, y, z + .14]], [0, 1, 0], [.62, .59, .50], CLOTH);
            const [px, , pz] = spot(f, x, 0, z);
            Object.assign(cell.page, { x: px, z: pz, y: f.y });
          }
          // The wall towards the court, the walls to the sides, and the doors.
          if (cell.gate) {
            block(f, -PITCH / 2, .15, GATE.from - .15, .15, .15, 0, STOREY); block(f, GATE.to + .15, .15, PITCH / 2, .15, .15, 0, STOREY);
            const door = { cell, f, hx: GATE.from, hz: NEAR, way: -1, gate: true, locked: false, angle: row ? 0 : OPEN, want: row ? 0 : OPEN, mid: [0, .15] };
            list.push(door);
            block(f, GATE.from, .22, GATE.to, .22, .04, 0, GATE.high, door);
          } else block(f, -PITCH / 2, .15, PITCH / 2, .15, .15, 0, STOREY);
          if (cell.links[1]) { block(f, PITCH / 2, 0, PITCH / 2, LINK.from - .06, .06, 0, STOREY); block(f, PITCH / 2, LINK.to + .06, PITCH / 2, FAR, .06, 0, STOREY); } else block(f, PITCH / 2, 0, PITCH / 2, FAR, .06, 0, STOREY);
          if (!cell.col) block(f, -PITCH / 2, 0, -PITCH / 2, FAR, .06, 0, STOREY);
          if (cell.kind === 'stairs') continue;
          const open = cell.gate || !cell.locked && random() < .26 ? OPEN : 0;
          cell.door = { cell, f, hx: DOOR.from, hz: FAR, way: 1, gate: false, locked: cell.locked && !cell.gate, angle: open, want: open, mid: [(DOOR.from + DOOR.to) / 2, FAR + .06] };
          list.push(cell.door);
          block(f, DOOR.from, FAR + .05, DOOR.to, FAR + .05, .04, 0, DOOR.high, cell.door);
        }
        for (const w of walls) corridor(w, row, random);
        // The bare ends of the court wall, where there are no rooms.
        for (const w of walls) { const f = { w, u: 0, y: storey(row), id: 0, skin: 0 }; block(f, -.3, .15, w.from - PITCH / 2, .15, .15, 0, STOREY); block(f, w.from + (w.count - .5) * PITCH, .15, w.long + .3, .15, .15, 0, STOREY); }
        const geometry = new THREE.BufferGeometry();
        for (const [name, size] of [['position', 3], ['normal', 3], ['inner', 3], ['tone', 3], ['kind', 2], ['cell', 4]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data[name], size));
        geometry.setIndex(data.index);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = 1;
        group.add(mesh);
        light(HALLWAY + row, [1, .83, .58, .92]);
      }
      data = null;
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'tone']) geometry.setAttribute(name, new THREE.Float32BufferAttribute(leaf[name], 3));
      geometry.setIndex(leaf.index);
      const own = new Float32Array(list.length * 4);
      list.forEach((door, k) => { door.index = k; own.set([door.cell.id, door.cell.col * PITCH + 1.3, door.gate ? 1 : 0, 0], k * 4); const [x, , z] = spot(door.f, door.mid[0], 0, door.mid[1]); Object.assign(door, { x, z, y: door.f.y }); });
      geometry.setAttribute('own', new THREE.InstancedBufferAttribute(own, 4));
      leaves = new THREE.InstancedMesh(geometry, leafMaterial, list.length);
      leaves.frustumCulled = false;
      leaves.renderOrder = 1;
      group.add(leaves);
      list.forEach(placeLeaf);
    }

    // ---- Where someone is --------------------------------------------------------------------------------
    // The wall they are behind, how far along it and how deep; null in the court itself.
    function locate(x, z) {
      let best = null, depth = 0;
      for (const w of walls) { const d = -((x - w.ax) * w.nx + (z - w.az) * w.nz); if (d > depth) { depth = d; best = w; } }
      if (!best) return null;
      const u = (x - best.ax) * best.rx + (z - best.az) * best.rz, col = Math.round((u - best.from) / PITCH);
      return { w: best, u, z: depth, col, x: u - best.from - col * PITCH, room: depth < (FAR + HALL) / 2 && col >= 0 && col < best.count };
    }
    const cellAt = (x, z, y) => { const l = locate(x, z); return l && l.room ? cells[Math.max(0, Math.min(ROWS - 1, Math.floor((y + .8) / STOREY))) * PER + l.w.first + l.col] : null; };
    let flooded = null;
    // Everything one could stand on at a spot.
    function floors(x, z, out) {
      const l = locate(x, z);
      if (!l) return false;
      const stairs = l.room && cells[l.w.first + l.col]?.kind === 'stairs';
      for (let row = 0; row < ROWS; row++) {
        const y = storey(row);
        if (stairs && l.z < STAIR.foot) {
          const k = Math.max(0, Math.min(1, (STAIR.foot - l.z) / (STAIR.foot - STAIR.top)));
          if (row < ROWS - 1) out.push(y + STOREY / 2 * (l.x < 0 ? k : 2 - k));
        } else out.push(flooded && l.room && flooded.id === row * PER + l.w.first + l.col && l.z < FAR ? y - SINK : y);
      }
      return true;
    }
    function push(pos, r, feet) {
      const near = grid.get(Math.floor(pos.x / 2) * 1000 + Math.floor(pos.z / 2));
      if (!near) return;
      for (const s of near) {
        if (s.y0 > feet + 1.6 || s.y1 < feet + .38 || s.door && s.door.angle > .9) continue;
        const k = s.long ? Math.max(0, Math.min(1, ((pos.x - s.x) * s.dx + (pos.z - s.z) * s.dz) / (s.long * s.long))) : 0;
        const x = pos.x - s.x - s.dx * k, z = pos.z - s.z - s.dz * k, d = Math.hypot(x, z), reach = r + s.h;
        if (d >= reach) continue;
        if (d > .0001) { pos.x += x / d * (reach - d); pos.z += z / d * (reach - d); }
        else { pos.x += -s.dz / (s.long || 1) * reach; pos.z += s.dx / (s.long || 1) * reach; }
      }
    }
    // First thing a ray meets inside the building: take(distance, normal x, y, z).
    function meet(o, d, range, take) {
      const flatWay = d.x * d.x + d.z * d.z;
      if (flatWay > 1e-8) for (const s of segments) {
        if (s.door && s.door.angle > .3) continue;
        // Against both long faces.
        const l = s.long || 1, nx = -s.dz / l, nz = s.dx / l, into = d.x * nx + d.z * nz;
        if (Math.abs(into) < 1e-6) continue;
        const side = into > 0 ? -1 : 1, t = (s.h * side - ((o.x - s.x) * nx + (o.z - s.z) * nz)) / into;
        if (t < 0 || t > range) continue;
        const k = ((o.x + d.x * t - s.x) * s.dx + (o.z + d.z * t - s.z) * s.dz) / (l * l), y = o.y + d.y * t;
        if (k < 0 || k > 1 || y < s.y0 || y > s.y1) continue;
        take(t, nx * side, 0, nz * side);
      }
      if (Math.abs(d.y) > 1e-6) for (let row = 0; row < ROWS; row++) {
        const t = (storey(row) + (d.y > 0 ? TALL : 0) - o.y) / d.y;
        if (t < 0 || t > range) continue;
        const l = locate(o.x + d.x * t, o.z + d.z * t);
        if (!l || l.z > BACK || l.room && l.z < STAIR.foot && cells[l.w.first + l.col].kind === 'stairs') continue;
        take(t, 0, d.y > 0 ? -1 : 1, 0);
      }
    }

    // ---- Once around the corridor -------------------------------------------------------------------------
    const LENGTH = around;
    function along(s) {
      s = (s % LENGTH + LENGTH) % LENGTH;
      const w = walls.find((o, i) => s < o.start + o.long + MID * o.leanEnd || i === walls.length - 1), [x, , z] = at(w, s - w.start, 0, -MID);
      return { x, z };
    }
    const alongOf = (x, z) => { const l = locate(x, z); return l ? l.w.start + l.u : null; };

    // ---- What is within reach -------------------------------------------------------------------------------
    // Everything offered to the hand: { x, z, y, what, thing }.
    function reach(pos, yaw, feet) {
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      let best = null, most = .55;
      const offer = (thing, what, x, z, range) => {
        const dx = x - pos.x, dz = z - pos.z, d = Math.hypot(dx, dz);
        if (d > range || Math.abs(thing.y - feet) > 1.2) return;
        const facing = d < .35 ? .9 : (dx * fx + dz * fz) / d, score = facing - d * .12;
        if (facing > .62 && score > most) { most = score; best = { what, thing }; }
      };
      for (const door of list) if (Math.abs(door.x - pos.x) < 2 && Math.abs(door.z - pos.z) < 2) offer(door, 'door', door.x, door.z, 1.6);
      for (const page of pages) offer(page, 'page', page.x, page.z, 1.5);
      for (const phone of phones) if (phone) offer(phone, 'phone', phone.x, phone.z, 1.6);
      const cell = cellAt(pos.x, pos.z, feet), l = cell && locate(pos.x, pos.z);
      if (cell && cell.door && l.z > 2.6) { cell.switch ||= { cell, y: cell.f.y }; const [x, , z] = spot(cell.f, .55, 0, FAR); offer(cell.switch, 'switch', x, z, 1.35); }
      return best;
    }

    function update(dt) {
      for (const door of list) {
        if (door.angle === door.want) continue;
        const step = dt * (door.hurry ? 14 : 3.4);
        door.angle = Math.abs(door.want - door.angle) <= step ? door.want : door.angle + Math.sign(door.want - door.angle) * step;
        if (door.angle === door.want) door.hurry = false;
        placeLeaf(door);
      }
    }
    // One of each kind in turn, seen from just inside the door.
    function next() {
      for (let k = 0; k < KINDS.length; k++) {
        const [kind, label] = KINDS[shown++ % KINDS.length], cell = cells.find(c => c.kind === kind && !c.locked);
        if (!cell) continue;
        const [x, , z] = spot(cell.f, 1.3, 0, 3.75), [ax, , az] = spot(cell.f, -.2, 0, 1.2);
        return { x, z, y: cell.f.y, yaw: Math.atan2(-(ax - x), -(az - z)), label: label + ' // ' + cell.number };
      }
      return null;
    }

    return {
      group, uniforms, build, light, locate, cellAt, floors, push, meet, along, alongOf, reach, update, next, spot, storey,
      flood(cell) { flooded = cell; }, get flooded() { return flooded; }, LENGTH, STAIRS, SINK,
      get cells() { return cells; }, get doors() { return list; }, get pages() { return pages; }, get phones() { return phones; }, get segments() { return segments; }
    };
  }

  window.CourtRooms = { create };
})();
