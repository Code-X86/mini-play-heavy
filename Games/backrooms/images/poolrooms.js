// The Poolrooms: an endless tiled bath complex built from a seeded grid.
// Every cell knows its floor, ceiling and whether it is solid. The mesh, the water,
// the baked light, collisions and bullet traces all read that same grid.
(function () {
  'use strict';

  const CELL = 1.2;            // eight 15 cm tiles
  const N = 16;                // cells along one side of a hall
  const SPAN = CELL * N;
  const WATER = -0.15;
  const DEEP = -3;
  const TREAD = -1.25;         // where the feet hang in water too deep to stand in
  const CLIMB = 0.7;
  const VIEW = 2;
  const ARCH_SPRING = 2.4, ARCH_RISE = 1.2, ARCH_TOP = 3.6;
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DENS = .20;            // share of pool drains with something living below
  const RINGS = [[6, -0.3], [5.4, -0.6], [4.8, -0.9], [3.6, DEEP]];

  const mod = (a, b) => ((a % b) + b) % b;

  // ---------------------------------------------------------------- shaders
  const WAVES = [
    'uniform float time;',
    'uniform vec4 ripples[8];',
    'vec2 poolSlope(vec2 p) {',
    '  vec2 s = vec2(0.);',
    '  s += vec2(.86, .51) * cos(dot(p, vec2(.86, .51)) * 2.3 + time * 1.05) * .020;',
    '  s += vec2(-.42, .91) * cos(dot(p, vec2(-.42, .91)) * 3.7 - time * 1.35) * .018;',
    '  s += vec2(.17, -.98) * cos(dot(p, vec2(.17, -.98)) * 6.1 + time * 1.9) * .013;',
    '  s += vec2(-.95, -.31) * cos(dot(p, vec2(-.95, -.31)) * 9.7 + time * 2.6) * .009;',
    '  for (int i = 0; i < 8; i++) {',
    '    float age = time - ripples[i].z;',
    '    if (ripples[i].w <= 0. || age < 0. || age > 3.2) continue;',
    '    vec2 d = p - ripples[i].xy; float r = length(d) + .001;',
    '    float front = r - age * 1.15;',
    '    s += d / r * cos(front * 17.) * exp(-front * front * 9.) * ripples[i].w * .22 * (1. - age / 3.2);',
    '  }',
    '  return s;',
    '}'
  ].join('\n');

  // Reflection of the regular ceiling panels, solved from where the ray meets the ceiling.
  const PANELS = [
    'float panelGlow(vec3 p, vec3 r, float roof, float blur) {',
    '  if (roof <= 0. || r.y < .02) return 0.;',
    '  vec2 offset = r.xz * (roof - p.y) / r.y;',
    '  vec2 d = abs(mod((p.xz + offset) / 1.2 - .5, 4.) - 2.);',
    '  return (1. - smoothstep(.42 - blur, .42 + blur, max(d.x, d.y))) * (1. - smoothstep(5., 13., length(offset)));',
    '}'
  ].join('\n');

  const CAUSTIC = [
    'uniform sampler2D causticMap;',
    'float caustic(vec2 p) {',
    '  float a = texture2D(causticMap, p * .23 + vec2(.017, .011) * time).r;',
    '  float b = texture2D(causticMap, vec2(p.y, -p.x) * .19 + vec2(-.013, .019) * time).r;',
    '  return min(a, b);',
    '}'
  ].join('\n');

  // What water itself gives back of the light falling into it. Under red light it turns to blood.
  const MURK = [
    'vec3 murk(vec3 light, float path) {',
    '  return (vec3(.005, .215, .235) * light + vec3(.34, .008, .005) * max(0., light.r - light.g * 1.15)) * (1. - exp(-path * .46));',
    '}'
  ].join('\n');

  function causticTexture(THREE) {
    const size = 256, points = 9, data = new Uint8Array(size * size * 4), seeds = [];
    let s = 71;
    const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < points * points; i++) seeds.push(random(), random());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size * points, v = y / size * points, cu = Math.floor(u), cv = Math.floor(v);
      let near = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const k = (mod(cv + j, points) * points + mod(cu + i, points)) * 2;
        near = Math.min(near, Math.hypot(cu + i + seeds[k] - u, cv + j + seeds[k + 1] - v));
      }
      const level = Math.min(255, 255 * Math.pow(Math.min(1, near * 1.05), 2.6));
      data.set([level, level, level, 255], (y * size + x) * 4);
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  }

  function tileMaterial(THREE, shared, own) {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0 });
    material.extensions = { derivatives: true };
    material.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, shared, own);
      shader.vertexShader = [
        'attribute vec2 tile;', 'attribute vec4 bake;', 'attribute vec3 tint, stray, glazed;', 'varying vec3 vTint, vStray, vGlazed;',
        'varying vec2 vTile;', 'varying vec4 vBake;', 'varying vec3 vPool;', 'varying vec3 vFace;', ''
      ].join('\n') + shader.vertexShader.replace('#include <project_vertex>', [
        '#include <project_vertex>',
        'vTile = tile; vBake = bake; vTint = tint; vStray = stray; vGlazed = glazed;',
        'vPool = (modelMatrix * vec4(transformed, 1.)).xyz;',
        'vFace = normal;'
      ].join('\n'));
      shader.fragmentShader = [
        'varying vec2 vTile;', 'varying vec4 vBake;', 'varying vec3 vPool, vFace, vTint, vStray, vGlazed;',
        'uniform vec4 openDrain;', 'uniform float pond, gloom, course, grout;', WAVES, PANELS, CAUSTIC, MURK, PoolHalls.SUN,
        'float tileHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 23758.5453); }', ''
      ].join('\n') + shader.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        // The floor under a grate that has come off.
        'if (vFace.y > .5 && abs(vPool.y - openDrain.y) < .02 && max(abs(vPool.x - openDrain.x), abs(vPool.z - openDrain.z)) < openDrain.w) discard;',
        'float under = max(0., pond - vPool.y);',
        'vec3 toEye = normalize(cameraPosition - vPool);',
        'vec2 span = fwidth(vTile) / .15;',
        // The surface bends the view of everything below it.
        'vec2 bend = under > 0. ? poolSlope(vPool.xz) * min(under, 1.6) * 1.5 : vec2(0.);',
        'vec2 q = (vTile + bend) / .15;',
        'vec2 seam = .5 - abs(fract(q) - .5);',
        'vec2 face = smoothstep(vec2(.028) - span * .6, vec2(.028) + span * .9 + .012, seam);',
        'float blur = clamp(max(span.x, span.y) * 1.5 - .12, 0., 1.);',
        'float glaze = mix(min(face.x, face.y), .87, blur);',
        'float id = tileHash(floor(q));',
        'vec3 tone = vGlazed * (1. + (.075 * id - .045) * (1. - blur));',
        // One course of blue tile marks the water line.
        'float side = 1. - step(.5, abs(vFace.y));',
        'float band = course * side * step(pond, vPool.y) * step(vPool.y, pond + .15) * smoothstep(.02, .3, vBake.z);',
        'tone = mix(tone, vec3(.06, .33, .42) * (.8 + .4 * id), band);',
        'vec3 body = mix(vGlazed * vec3(.556, .606, .598) * grout, tone, glaze);',
        'float path = under * (1. + 1. / max(.28, abs(toEye.y)));',
        'vec3 clear = exp(-path * vec3(.92, .085, .125));',
        'float net = caustic(vPool.xz + vec2(.31, .47) * vPool.y);',
        'vec3 lamps = vec3(.98, .965, .90) * vTint;',
        'vec3 fill = vec3(.128, .186, .184) * vBake.y * vBake.y * vStray;',
        'vec3 sun = sunTone * sunOn(vPool, normalize(vFace));',
        // Deep in a shaft nothing comes back up.
        'float sunk = mix(1., exp(-under * .85), gloom);',
        'if (under > 0.) { float net2 = 3.4 * net * exp(-under * .35); lamps *= .52 + net2; sun *= .40 + net2; }',
        // Light thrown back up from the water shivers across walls and ceilings.
        'else fill += vStray * vec3(.35, .60, .58) * (vBake.z * vBake.y * (.06 + 1.25 * net) * (vFace.y > .5 ? .10 : .60));',
        'diffuseColor.rgb = body * clear;',
        'vec3 poolLight = diffuseColor.rgb * (lamps + fill + sun);',
        'poolLight += murk((.16 + .16 * vBake.y) * vStray + vTint * .8 + sun * .35, path);',
        'poolLight *= sunk; diffuseColor.rgb *= sunk;',
        'if (vFace.y > .5 && under <= 0.) {',
        '  vec3 bounce = reflect(-toEye, normalize(vec3((id - .5) * .012, 1., (fract(id * 7.) - .5) * .012)));',
        '  float rim = .035 + .42 * pow(1. - max(0., toEye.y), 5.);',
        '  poolLight += vec3(1., .985, .94) * panelGlow(vPool, bounce, vBake.w, .13) * rim * glaze * 1.5;',
        '}'
      ].join('\n')).replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += poolLight;');
    };
    material.customProgramCacheKey = () => 'poolrooms-tile';
    return material;
  }

  function waterMaterial(THREE, shared, own) {
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(uniforms, shared, own);
    return new THREE.ShaderMaterial({
      uniforms, fog: true, transparent: true, depthWrite: false,
      vertexShader: [
        'attribute vec2 bake;', 'attribute vec3 tint;', 'varying vec2 vBake;', 'varying vec3 vPool, vTint;',
        '#include <fog_pars_vertex>',
        'void main() {',
        '  vBake = bake; vTint = tint;',
        '  vPool = (modelMatrix * vec4(position, 1.)).xyz;',
        '  vec4 mvPosition = viewMatrix * vec4(vPool, 1.);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '  #include <fog_vertex>',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 discAt, discAxis, discTone, gridTone, portTone;', 'uniform vec4 gridAt, gridUse, gridTurn, portAt, portWay;', 'uniform float discSize, portSize, mirrorOn;', 'uniform sampler2D mirrorMap;', 'uniform mat4 mirrorAt;', 'varying vec2 vBake;', 'varying vec3 vPool, vTint;',
        '#include <common>', '#include <fog_pars_fragment>', WAVES, PANELS, PoolHalls.SUN,
        'void main() {',
        '  vec3 eye = cameraPosition - vPool; float reach = length(eye); eye /= reach;',
        '  vec2 slope = poolSlope(vPool.xz) * 1.35 / (1. + reach * .05);',
        '  vec3 n = normalize(vec3(-slope.x, 1., -slope.y));',
        '  float facing = max(0., dot(n, eye));',
        '  float fresnel = .022 + .70 * pow(1. - facing, 4.6);',
        '  vec3 r = reflect(-eye, n); r.y = abs(r.y);',
        '  vec3 room = mix(vec3(.20, .30, .30), vec3(.40, .48, .465), smoothstep(0., .7, r.y)) * vTint;',
        '  float glow = panelGlow(vPool, r, vBake.y, .05);',
        '  vec3 shine = vec3(2.5, 2.46, 2.35) * glow;',
        // A round light: the opening above an atrium, a lone lamp, the end of the tunnel.
        '  if (discSize > 0.) {',
        '    float across = dot(r, discAxis), t = dot(discAt - vPool, discAxis) / (abs(across) < .001 ? .001 : across);',
        '    float on = t > 0. ? 1. - smoothstep(discSize - .12, discSize + .12, length(vPool + r * t - discAt)) : 0.;',
        '    shine = max(shine, discTone * on); glow = max(glow, on);',
        '  }',
        // A field of lit ceiling panels, and a row of round windows in a wall.
        '  if (gridAt.w > 0.) {',
        '    vec2 rel = (vPool + r * (gridAt.y - vPool.y) / max(.02, r.y) - gridAt.xyz).xz, at = vec2(rel.x * gridTurn.x - rel.y * gridTurn.y, rel.x * gridTurn.y + rel.y * gridTurn.x);',
        '    vec2 off = abs(fract(at / gridUse.xy) - .5) * gridUse.xy, on2 = (1. - smoothstep(gridUse.zw - .07, gridUse.zw + .07, off)) * step(abs(at), gridTurn.zw);',
        '    float lit = on2.x * on2.y; shine = max(shine, gridTone * lit); glow = max(glow, lit);',
        '  }',
        '  if (portAt.w > 0.) {',
        '    float across = dot(r.xz, portWay.xy), t = dot(portAt.xz - vPool.xz, portWay.xy) / (abs(across) < .001 ? .001 : across);',
        '    vec3 rel = vPool + r * t - portAt.xyz; float along = dot(rel.xz, portWay.zw), each = portSize * 3.;',
        '    float lit = t > 0. && abs(along) < portAt.w * each * .5 ? 1. - smoothstep(portSize - .10, portSize + .10, length(vec2((fract(along / each) - .5) * each, rel.y))) : 0.;',
        '    shine = max(shine, portTone * lit); glow = max(glow, lit);',
        '  }',
        '  if (sunMode > 0) { float seen = sunSeen(vPool, r); shine = max(shine, sunTone * 1.25 * seen); glow = max(glow, seen); }',
        '  vec3 col = room + shine;',
        '  gl_FragColor = vec4(col, clamp(fresnel + .02 + glow * .05, 0., .78));',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  #include <fog_fragment>',
        // The hall itself, seen from below the water. That picture is finished: toned and hazed.
        '  if (mirrorOn > 0.) {',
        '    vec4 m = mirrorAt * vec4(vPool, 1.); vec2 at = m.xy / m.w + slope * vec2(.24, .36) / (1. + reach * .10);',
        '    vec3 seen = texture2D(mirrorMap, clamp(at, .002, .998)).rgb;',
        '    gl_FragColor.rgb = mix(gl_FragColor.rgb, seen, mirrorOn);',
        '    gl_FragColor.a = mix(gl_FragColor.a, .05 + .85 * pow(1. - facing, 4.), mirrorOn);',
        '  }',
        '}'
      ].join('\n')
    });
  }

  function shaftMaterial(THREE) {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec3 tone; varying vec3 vTone;', 'varying vec3 vN; varying vec3 vV; varying float vH;',
        'void main() { vTone = tone; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -mv.xyz; vH = uv.y; gl_Position = projectionMatrix * mv; }'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vTone; varying vec3 vN; varying vec3 vV; varying float vH;',
        'void main() {',
        '  float soft = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);',
        '  gl_FragColor = vec4(vTone * soft * (.012 + .085 * vH * vH), 1.);',
        '}'
      ].join('\n')
    });
  }

  // Water going round and down. Its pattern is carried along by the current; as that is faster further
  // in, it would wind up without end, so two copies take turns and each starts afresh unseen.
  function whirlMaterial(THREE, shared) {
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    uniforms.time = shared.time;
    uniforms.causticMap = shared.causticMap;
    return new THREE.ShaderMaterial({
      uniforms, fog: true, extensions: { derivatives: true },
      vertexShader: [
        'uniform float time;', 'attribute vec2 spot;', 'attribute vec3 tint;', 'varying vec2 vSpot;', 'varying vec3 vAt, vN, vTint;',
        '#include <fog_pars_vertex>',
        'void main() {',
        '  vSpot = spot; vTint = tint; vN = normal;',
        '  float r = length(spot), a = atan(spot.y, spot.x);',
        '  vec3 p = position;',
        '  p.y += smoothstep(1.5, 5., r) * (1. - smoothstep(13., 15.2, r)) * (.10 * sin(3. * a + 7. * log(r + .5) - time * .7) + .05 * sin(5. * a + 4. * r - time * 2.3));',
        '  vAt = (modelMatrix * vec4(p, 1.)).xyz;',
        '  vec4 mvPosition = viewMatrix * vec4(vAt, 1.);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '  #include <fog_vertex>',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float time;', 'uniform sampler2D causticMap;', 'varying vec2 vSpot;', 'varying vec3 vAt, vN, vTint;',
        '#include <common>', '#include <fog_pars_fragment>',
        'vec2 carried(float gone, float r) {',
        '  float turn = -34. / ((r + 3.) * max(r, .6)) * gone, c = cos(turn), s = sin(turn);',
        '  return mat2(c, s, -s, c) * vSpot * (1. + 90. / ((r * r + 10.) * max(r, 1.2)) * gone);',
        '}',
        'vec2 pattern(vec2 q) { return vec2(texture2D(causticMap, q * .085).r * .6 + texture2D(causticMap, q * .21 + .37).r * .4, texture2D(causticMap, q * .47 + .11).r); }',
        'void main() {',
        '  float r = length(vSpot), a = atan(vSpot.y, vSpot.x), f = fract(time / 2.6), g = fract(f + .5);',
        '  float share = abs(2. * f - 1.);',
        '  vec2 n = mix(pattern(carried((f - .5) * 2.6, r)), pattern(carried((g - .5) * 2.6, r) + 3.7), share);',
        '  float turn = 4. * a + 9. * log(r + .4) - time * 1.1, arms = .5 + .5 * sin(turn + 2.2 * n.x), thin = .5 + .5 * sin(turn * 2. + 1.9 + 3. * n.y);',
        '  float throat = smoothstep(3.4, 1., r), near = smoothstep(9., 2.4, r);',
        '  float foam = smoothstep(.46, .98, n.x * .55 + n.y * .35 + arms * arms * .42 + thin * thin * thin * .16 + near * .20 - .10 + .14 * smoothstep(14.4, 15.3, r));',
        '  float swell = n.x * .55 + arms * .30 + foam * .15;',
        '  vec3 dx = dFdx(vAt), dy = dFdy(vAt), n0 = normalize(vN), u = cross(dy, n0), v = cross(n0, dx);',
        '  float det = dot(dx, u);',
        '  vec3 grad = sign(det) * (dFdx(swell) * u + dFdy(swell) * v) * .22;',
        '  vec3 way = normalize(abs(det) * n0 - clamp(grad, vec3(-2. * abs(det)), vec3(2. * abs(det))) + n0 * 1e-9);',
        '  vec3 eye = cameraPosition - vAt; eye = normalize(eye);',
        '  float facing = max(0., dot(way, eye));',
        '  vec3 ray = reflect(-eye, way);',
        '  vec3 room = mix(vec3(.10, .19, .19), vec3(.34, .45, .44), smoothstep(-.1, .8, ray.y)) * vTint;',
        '  vec3 body = mix(vec3(.016, .085, .090), vec3(.040, .34, .325), swell * (.55 + .45 * way.y)) * vTint;',
        '  vec3 col = mix(body, room, .03 + .62 * pow(1. - facing, 4.));',
        '  col += vec3(1.2, 1.4, 1.4) * smoothstep(.86, 1., ray.y) * vTint * .30 * (1. - throat);',
        '  col = mix(col, vec3(.70, .86, .84) * vTint * (.62 + .38 * way.y), foam * .86);',
        '  col *= 1. - .985 * throat * throat;',
        '  gl_FragColor = vec4(col, 1.);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '  #include <fog_fragment>',
        // The darkest steps of the picture lie far apart; a little noise hides them.
        '  gl_FragColor.rgb += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .0058)))) - .5) / 255.;',
        '}'
      ].join('\n')
    });
  }

  // Light caught in mist or around a lamp: soft discs that face the camera.
  function haloMaterial(THREE) {
    return new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]), fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec3 corner, tone;', 'varying vec2 vAt;', 'varying vec3 vTone;', 'varying float vFar;',
        'void main() {',
        '  vAt = corner.xy; vTone = tone;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.); vFar = length(mv.xyz);',
        '  mv.xy += corner.xy * corner.z;',
        // Drawn a little nearer, so that the wall behind does not cut through it.
        '  mv.xyz *= 1. - min(.5, corner.z * .5 / max(.1, vFar));',
        '  vTone *= smoothstep(.2, corner.z + .4, vFar);',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec2 vAt;', 'varying vec3 vTone;', 'varying float vFar;', 'uniform float fogDensity;',
        'void main() {',
        '  float r = min(1., length(vAt)), soft = (1. - r) * (1. - r) * (1. + .5 * r);',
        '  gl_FragColor = vec4(vTone * soft * .5 * exp(-fogDensity * fogDensity * vFar * vFar), 1.);',
        '}'
      ].join('\n')
    });
  }

  // Paint, plastic and bare steel under the same baked light as the tiles.
  function propMaterial(THREE, shared, texture, own) {
    const material = new THREE.MeshStandardMaterial({ map: texture, vertexColors: true, roughness: 0.5, metalness: 0 });
    material.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, shared, own);
      shader.vertexShader = [
        'attribute vec2 finish, along;', 'attribute vec3 bake, tint, stray;', 'varying vec3 vTint, vStray;', 'varying vec2 vAlong;',
        'varying vec2 vFinish;', 'varying vec3 vBake;', 'varying vec3 vPool;', 'varying vec3 vFace;', ''
      ].join('\n') + shader.vertexShader.replace('#include <project_vertex>', [
        '#include <project_vertex>',
        'vFinish = finish; vAlong = along; vBake = bake; vTint = tint; vStray = stray;',
        'vPool = (modelMatrix * vec4(transformed, 1.)).xyz;',
        'vFace = mat3(modelMatrix) * normal;'
      ].join('\n'));
      shader.fragmentShader = [
        'varying vec2 vFinish, vAlong;', 'varying vec3 vBake, vPool, vFace, vTint, vStray;',
        'uniform float time, pond;', PANELS, CAUSTIC, MURK, PoolHalls.SUN,
        // The bed of a slide: arrows, joints, scratches and flecks, so that speed can be seen.
        // at: metres along the slide, place across it (from 10 on: around the inside of a tube).
        'float fleck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'vec3 slideBed(vec3 paint, vec2 at, vec3 face) {',
        '  bool tube = at.y > 5.; float s = at.x, q = tube ? fract(at.y) - .5 : at.y, soft = fwidth(s) + .003;',
        '  float on = tube ? 1. : smoothstep(.05, .30, face.y), fine = 1. - smoothstep(.10, .40, soft);',
        '  float light = step(.30, dot(paint, vec3(.333)));',
        '  vec3 mark = mix(mix(paint, vec3(.95), .72), paint * paint * .62, light);',
        '  float bow = abs(fract((s + abs(q) * .62) / .9) - .5) * .9;',
        '  float arrow = (1. - smoothstep(.085, .085 + soft, bow)) * (1. - smoothstep(.30, .33, abs(q)));',
        '  float joint = 1. - smoothstep(.014, .014 + soft, abs(fract(s / 1.8) - .5) * 1.8);',
        '  vec2 cell = vec2(s * 34., q * 26.);',
        '  float dots = step(.90, fleck(floor(cell))) * (1. - smoothstep(.20, .42, length(fract(cell) - .5))) * (1. - smoothstep(.01, .05, soft));',
        '  float worn = fleck(vec2(floor(s * 2.3), floor(q * 46.)));',
        '  paint = mix(paint, mark, arrow * .85 * fine * on);',
        '  paint = mix(paint, mark, dots * .55 * on);',
        '  paint *= 1. - .16 * step(.86, worn) * (1. - smoothstep(.02, .10, soft)) * on;',
        '  return paint * (1. - .55 * joint * fine * on);',
        '}', ''
      ].join('\n') + shader.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'float under = max(0., pond - vPool.y);',
        'vec3 toEye = normalize(cameraPosition - vPool);',
        'vec3 face = normalize(vFace);',
        'float path = under * (1. + 1. / max(.28, abs(toEye.y)));',
        'vec3 clear = exp(-path * vec3(.92, .085, .125));',
        'float net = caustic(vPool.xz + vec2(.31, .47) * vPool.y);',
        'vec3 lamps = vec3(.98, .965, .90) * vTint + sunTone * sunOn(vPool, face);',
        'vec3 fill = vec3(.128, .186, .184) * vBake.y * vStray;',
        'if (under > 0.) lamps *= .52 + 3.4 * net * exp(-under * .35);',
        'vec3 paint = diffuseColor.rgb;',
        'if (vAlong.x > 0.) paint = slideBed(paint, vAlong, face);',
        // What a shiny surface mirrors: bright ceiling above, water and shade below.
        'vec3 bounce = reflect(-toEye, face);',
        'vec3 room = mix(vec3(.10, .24, .25), vec3(.62, .72, .69), smoothstep(-.45, .55, bounce.y)) * (.25 * vStray + .75 * vTint) * vBake.y;',
        'float glow = under > 0. ? 0. : panelGlow(vPool, bounce, vBake.z, .10);',
        'float rim = (.04 + .5 * pow(1. - max(0., dot(face, toEye)), 5.)) * vFinish.y;',
        'vec3 poolLight = mix(paint * (lamps + fill), paint * (room + .25 * lamps), vFinish.x);',
        'poolLight += room * rim + vec3(1., .985, .94) * glow * mix(rim * 2.2, .9, vFinish.x);',
        'poolLight *= clear;',
        'poolLight += murk(.16 * vStray + vTint * .8, path);',
        'diffuseColor.rgb = paint * clear * (1. - .6 * vFinish.x);'
      ].join('\n')).replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += poolLight;');
    };
    material.customProgramCacheKey = () => 'poolrooms-prop';
    return material;
  }

  // Soft contact shadows under furniture.
  function shadowMaterial(THREE) {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: [
        'attribute vec4 shade;', 'attribute float dark;', 'varying vec4 vShade;', 'varying float vDark;', 'varying float vReach;',
        'void main() { vShade = shade; vDark = dark; vec4 mv = modelViewMatrix * vec4(position, 1.); vReach = -mv.z; gl_Position = projectionMatrix * mv; }'
      ].join('\n'),
      fragmentShader: [
        'varying vec4 vShade;', 'varying float vDark;', 'varying float vReach;',
        'void main() {',
        '  vec2 d = abs(vShade.xy) - vShade.zw + .16;',
        '  float edge = length(max(d, 0.)) + min(max(d.x, d.y), 0.);',
        '  float soft = 1. - smoothstep(-.12, .30, edge);',
        '  gl_FragColor = vec4(.01, .045, .045, soft * vDark * exp(-vReach * vReach * .0009));',
        '}'
      ].join('\n')
    });
  }

  // ---------------------------------------------------------------- world
  function create(THREE) {
    const catalog = PoolProps.create(THREE);
    const group = new THREE.Group();
    group.name = 'poolrooms';
    const shared = {
      time: { value: 0 },
      ripples: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) },
      causticMap: { value: causticTexture(THREE) },
      openDrain: { value: new THREE.Vector4() },
      mirrorMap: { value: null }, mirrorAt: { value: new THREE.Matrix4() }
    };
    const plain = PoolHalls.settings(THREE);
    const tiles = tileMaterial(THREE, shared, plain);
    const water = waterMaterial(THREE, shared, plain);
    const panelMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const beamMaterial = shaftMaterial(THREE), halos = haloMaterial(THREE);
    const props = propMaterial(THREE, shared, catalog.texture, plain);
    // Halls with sunlight, a shaft or a light of their own to mirror need their own settings.
    const spare = [];
    const takeKit = p => {
      if (!p.sun && !p.sky && !p.disc && !p.mirror && !p.great) return null;
      let kit = spare.pop();
      if (!kit) {
        const own = PoolHalls.settings(THREE);
        kit = { own, tiles: tileMaterial(THREE, shared, own), water: waterMaterial(THREE, shared, own), props: propMaterial(THREE, shared, catalog.texture, own) };
      }
      PoolHalls.set(kit.own, p);
      return kit;
    };
    const shadows = shadowMaterial(THREE);
    const park = WaterPark.create(THREE, shared, { WAVES, PANELS });
    const heard = [];            // sounds the attractions have made, for the game to collect
    let warming = park.warm(), frames = 0;
    group.add(warming);
    // Drawn once out of sight, so that the first whirlpool does not have to wait for its shader.
    const churn = whirlMaterial(THREE, shared);
    let primer = new THREE.Mesh(new THREE.BufferGeometry(), churn);
    for (const [name, size] of [['position', 3], ['normal', 3], ['spot', 2], ['tint', 3]]) primer.geometry.setAttribute(name, new THREE.Float32BufferAttribute(new Array(size * 3).fill(0), size));
    primer.frustumCulled = false;
    group.add(primer);

    let seed = 1, nextRipple = 0;
    const built = new Map();
    let plans = new Map();
    let queue = [], job = null, center = null;
    const last = { x: 0, z: 0, foot: 0 };
    const gone = new Set();      // halls whose visitor has left
    let landing = null;          // hall where a slide lets out, if this floor was reached by one

    function hash(x, z, salt) {
      // Mixed one number at a time; combining them at once would repeat halls mirrored through the origin.
      let h = seed;
      for (const part of [x, z, salt]) {
        h = Math.imul(h ^ (part | 0) + 0x6d2b79f5, 1103515245);
        h ^= h >>> 13;
      }
      h = Math.imul(h ^ (h >>> 16), 2246822519);
      return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
    }

    // ---- Layout -------------------------------------------------------
    const greatHalls = GreatHalls.finder(hash), pinned = new Map();
    let halls = new Map();
    // The great hall a block belongs to, laid out when first asked for.
    function hallOf(cx, cz) {
      const spot = greatHalls.at(cx, cz);
      if (!spot) return null;
      const key = spot.cx + ',' + spot.cz;
      if (!halls.has(key)) halls.set(key, GreatHalls.lay(spot, hash));
      return halls.get(key);
    }

    function kindOf(cx, cz) {
      if (cx === 0 && cz === 0) return 'basin';
      if (cx === 0 && cz === -1) return 'atrium';
      const large = greatHalls.at(cx, cz);
      if (large) return large.kind;
      const given = PoolHalls.nearby(cx, cz, hash);
      if (given) return given[0];
      // The hall east of the first one always has an attraction, and many of the others.
      if (cx === 1 && cz === 0) return WaterPark.pick(hash(cx, cz, 13));
      const rare = PoolHalls.pick(hash(cx, cz, 14)), h = hash(cx, cz, 1);
      if (rare) return rare;
      if (h >= .66) return WaterPark.pick(hash(cx, cz, 13));
      return h < .18 ? 'hall' : h < .32 ? 'basin' : h < .46 ? 'chambers' : h < .57 ? 'canal' : 'atrium';
    }

    // Openings in the wall between two halls: any of four arches, each three cells wide.
    function openings(cx, cz, west) {
      const fixed = pinned.get(cx + ',' + cz + west);
      if (fixed) return fixed;
      const list = anyOpenings(cx, cz, west), near = [hallOf(cx, cz), hallOf(west ? cx - 1 : cx, west ? cz : cz - 1)].filter(Boolean);
      if (!near.length) return list;
      // Large halls have places along their walls where no arch fits.
      const free = slot => near.every(G => {
        const mid = (slot * 4 + 2.5) * CELL, [u, v] = GreatHalls.local(G, cx * SPAN + (west ? CELL / 2 : mid), cz * SPAN + (west ? mid : CELL / 2));
        return !G.shut.some(([a, b, r]) => Math.hypot(u - a, v - b) < r);
      });
      const open = list.filter(free);
      return open.length ? open : [0, 1, 2, 3].filter(free).slice(0, 1);
    }
    function anyOpenings(cx, cz, west) {
      if (cx === 0 && cz === 0) return west ? [1, 2] : [0, 1, 2, 3];
      const h = hash(cx, cz, west ? 11 : 12), few = PoolHalls.slots(kindOf(cx, cz), kindOf(west ? cx - 1 : cx, west ? cz : cz - 1), h);
      if (few) return few;
      if (h < .42) return [0, 1, 2, 3];
      if (h < .58) return [1, 2];
      if (h < .72) return [0, 3];
      return h < .86 ? [1] : [2];
    }

    function plan(cx, cz) {
      const key = cx + ',' + cz;
      let p = plans.get(key);
      if (p) return p;
      const kind = kindOf(cx, cz), x0 = cx * SPAN, z0 = cz * SPAN, G = hallOf(cx, cz);
      p = {
        cx, cz, kind, x0, z0, arches: [], columns: [], rounds: [], round: null, sky: null, well: -1, props: null, bores: [], water: WATER, own: null, great: G, anchor: !!G && cx === G.cx && cz === G.cz,
        solid: new Uint8Array(N * N), floor: new Float32Array(N * N), roof: new Float32Array(N * N),
        arch: new Int8Array(N * N).fill(-1)
      };
      const attraction = WaterPark.KINDS.has(kind);
      const roof = attraction ? WaterPark.roofOf(kind) : kind === 'atrium' ? 9.6 : kind === 'chambers' && hash(cx, cz, 2) < .5 ? 3.6 : 4.8;
      p.roof.fill(roof);
      const at = (i, j) => j * N + i;
      const openArch = (i, j, along, floor) => {
        // along: 0 when the opening runs along x, 1 along z.
        const id = p.arches.length;
        const start = (along ? j : i) * CELL + (along ? z0 : x0);
        p.arches.push({ along, mid: start + 1.5 * CELL, near: (along ? i * CELL + x0 : j * CELL + z0) });
        for (let k = 0; k < 3; k++) {
          const c = along ? at(i, j + k) : at(i + k, j);
          p.solid[c] = 0;
          p.floor[c] = floor;
          p.roof[c] = ARCH_TOP;
          p.arch[c] = id;
        }
      };

      if (G) {
        p.roof.fill(G.roof);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) p.floor[at(i, j)] = GreatHalls.bedAt(G, x0 + (i + .5) * CELL, z0 + (j + .5) * CELL);
      } else if (attraction) WaterPark.lay(p, hash);
      else if (PoolHalls.KINDS.has(kind)) PoolHalls.lay(p, hash, { openArch, openings, column });
      else if (kind === 'hall') {
        const lane = [1, 5, 9, 13][Math.floor(hash(cx, cz, 3) * 4)], along = hash(cx, cz, 4) < .5;
        for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
          const k = along ? i : j;
          p.floor[at(i, j)] = k >= lane && k < lane + 3 ? 0 : -.45;
        }
        for (const j of [4, 8, 12]) for (const i of [4, 8, 12]) column(p, i, j, .42);
      } else if (kind === 'basin') {
        const deep = cx === 0 && cz === 0 || hash(cx, cz, 5) < .6;
        for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
          const ring = Math.min(i, j, N - i, N - j);
          if (ring < 4) continue;
          p.floor[at(i, j)] = ring === 4 ? -.3 : ring === 5 ? -.6 : ring === 6 || !deep ? -.9 : DEEP;
          p.roof[at(i, j)] = 7.2;
        }
        if (cx === 0 && cz === 0 || deep && hash(cx, cz, 10) < .5) {
          // The steps make way for deep water where the diving board stands.
          p.well = cx === 0 && cz === 0 ? 2 : Math.floor(hash(cx, cz, 9) * 4);
          for (let ring = 4; ring < 7; ring++) for (let k = 7; k < 10; k++) {
            p.floor[p.well === 0 ? at(ring, k) : p.well === 1 ? at(k, ring) : p.well === 2 ? at(N - ring, k) : at(k, N - ring)] = DEEP;
          }
        }
        for (const j of [4, 12]) for (const i of [4, 12]) column(p, i, j, .45);
      } else if (kind === 'chambers') {
        for (let k = 1; k < N; k++) p.solid[at(8, k)] = p.solid[at(k, 8)] = 1;
        for (let quarter = 0; quarter < 4; quarter++) {
          const qi = quarter & 1 ? 9 : 1, qj = quarter & 2 ? 9 : 1, style = hash(cx * 4 + quarter, cz, 6);
          for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
            const ring = Math.min(i, j, 6 - i, 6 - j);
            p.floor[at(qi + i, qj + j)] = style < .3 || !ring ? 0 : ring === 1 ? -.3 : style < .7 ? -.6 : ring === 2 ? -.75 : DEEP;
          }
        }
        for (let half = 0; half < 2; half++) {
          openArch(8, 1 + 8 * half + 4 * Math.round(hash(cx, cz, 20 + half)), 1, 0);
          openArch(1 + 8 * half + 4 * Math.round(hash(cx, cz, 22 + half)), 8, 0, 0);
        }
      } else if (kind === 'canal') {
        const along = hash(cx, cz, 7) < .5, bridge = hash(cx, cz, 8) < .5 ? 5 : 9;
        for (let j = 1; j < N; j++) for (let i = 1; i < N; i++) {
          const across = along ? i : j, down = along ? j : i;
          const side = Math.abs(across - 8);
          if (side <= 2 && !(down >= bridge && down < bridge + 2)) p.floor[at(i, j)] = side === 2 ? -.45 : -.9;
          if (side === 3 && down % 4 === 0) p.solid[at(i, j)] = 1;
        }
      } else {
        p.round = { x: x0 + 8.5 * CELL, z: z0 + 8.5 * CELL, i: 8, j: 8, reach: 5, half: 5.5 * CELL, rings: RINGS, use: 'atrium' };
        p.rounds.push(p.round);
        p.sky = { x: p.round.x, z: p.round.z, r: 3, y: 9.57, power: 5.6, tone: [1, 1, 1], shine: 1 };
        for (let k = 0; k < 8; k++) {
          const a = (k + .5) / 8 * Math.PI * 2;
          p.columns.push({ x: p.round.x + Math.cos(a) * 7.5, z: p.round.z + Math.sin(a) * 7.5, r: .38, low: 0, high: 9.6 });
        }
      }

      // No walls between the blocks of one hall.
      const joined = west => G && (west ? cx > G.cx : cz > G.cz);
      for (let k = 0; k < N; k++) {
        if (!joined(true)) p.solid[at(0, k)] = 1;
        if (!joined(false)) p.solid[at(k, 0)] = 1;
      }
      for (const west of [true, false]) {
        if (joined(west)) continue;
        const wet = kind === 'hall' && kindOf(west ? cx - 1 : cx, west ? cz : cz - 1) === 'hall';
        for (const slot of openings(cx, cz, west)) {
          if (west) openArch(0, 1 + slot * 4, 1, wet ? -.45 : 0);
          else openArch(1 + slot * 4, 0, 0, wet ? -.45 : 0);
        }
      }
      const first = cx === 0 && cz === 0, given = PoolHalls.nearby(cx, cz, hash);
      if (G) {
        const [shape] = G.shapes;
        Object.assign(p, { lit: new Float32Array(16), tone: [1, 1, 1], haze: G.haze, sun: G.sun, mood: 'great', course: G.band });
        p.glows = G.glows.filter(glow => Math.floor(glow.x / SPAN) === cx && Math.floor(glow.z / SPAN) === cz);
        if (shape) p.mirror = { x: G.x, y: shape.y, z: G.z, r: shape.curve(1), axis: [0, 1, 0], tone: shape.tone };
      } else PoolHalls.illuminate(p, hash, first, given && given[1]);
      // Lamps left burning in a dark hall show in its water.
      const burning = p.mood === 'dark' && !p.sky && !p.disc ? p.lit.findIndex(k => k > 0) : -1;
      if (burning >= 0) {
        const i = (burning & 3) * 4 + 2, j = (burning >> 2) * 4 + 2;
        p.mirror = { x: x0 + (i + .5) * CELL, y: p.roof[at(i, j)] - .02, z: z0 + (j + .5) * CELL, r: .55, axis: [0, 1, 0], tone: p.tone };
      }
      p.even = p.lit.every(k => k > 0);
      plans.set(key, p);
      return p;
    }

    function column(p, i, j, r) {
      const c = j * N + i;
      p.columns.push({ x: p.x0 + (i + .5) * CELL, z: p.z0 + (j + .5) * CELL, r, low: p.floor[c], high: p.roof[c] });
    }

    // ---- Grid queries ---------------------------------------------------
    let held = null;
    function planAt(x, z) {
      const cx = Math.floor(x / SPAN), cz = Math.floor(z / SPAN);
      if (!held || held.cx !== cx || held.cz !== cz) held = plan(cx, cz);
      return held;
    }
    function cellIn(p, x, z) {
      const i = Math.min(N - 1, Math.max(0, Math.floor((x - p.x0) / CELL)));
      const j = Math.min(N - 1, Math.max(0, Math.floor((z - p.z0) / CELL)));
      return j * N + i;
    }
    function floorAt(p, c, x, z) {
      if (p.great && p.arch[c] < 0) return GreatHalls.bottom(p.great, x, z, p.floor[c]);
      if (p.sloped && p.sloped[c]) return WaterPark.beach(WaterPark.downAt(p, x, z));
      if (p.own && p.own[c]) return PoolHalls.ringFloor(p, x, z);
      for (const round of p.rounds) {
        const d = Math.hypot(x - round.x, z - round.z);
        if (d >= round.rings[0][0]) continue;
        if (round.use === 'spiral') return PoolHalls.stair(round, x, z);
        let y = 0;
        for (const [r, level] of round.rings) if (d < r) y = level;
        return y;
      }
      return p.floor[c];
    }
    function air(x, y, z, columns) {
      const p = planAt(x, z), c = cellIn(p, x, z);
      if (p.great && p.arch[c] < 0) return !p.solid[c] && y < p.roof[c] && y > p.floor[c] && !GreatHalls.inside(p.great, x, y, z);
      if (p.solid[c] || y >= p.roof[c] || y <= floorAt(p, c, x, z)) return false;
      if (p.own && p.own[c] && PoolHalls.gap(p, x, z) <= 0) return false;
      if (p.arch[c] >= 0 && y > ARCH_SPRING) {
        const arch = p.arches[p.arch[c]], u = ((arch.along ? z : x) - arch.mid) / (1.5 * CELL);
        if (y > ARCH_SPRING + ARCH_RISE * Math.sqrt(Math.max(0, 1 - u * u))) return false;
      }
      if (columns) for (const post of p.columns) {
        if ((x - post.x) ** 2 + (z - post.z) ** 2 < post.r * post.r) return false;
      }
      return true;
    }
    function bottom(x, z) {
      const p = planAt(x, z), c = cellIn(p, x, z);
      return p.solid[c] || p.own && p.own[c] && PoolHalls.gap(p, x, z) <= 0 ? 0 : floorAt(p, c, x, z);
    }
    // A diving board counts as floor for anyone high enough to step onto it.
    function boardAt(x, z) {
      for (const item of furnish(planAt(x, z))) {
        const board = item.model.board;
        if (!board) continue;
        const [u, v] = local(item, x, z);
        if (Math.abs(u - board.x) < board.hx && Math.abs(v - board.z) < board.hz) return item.y + board.top;
      }
      return -Infinity;
    }
    function ground(x, z) {
      const p = planAt(x, z), c = cellIn(p, x, z);
      // On the floors of a large hall: the highest one within reach of the last footing.
      const base = p.great && p.arch[c] < 0 && !p.solid[c] && last.foot > -99 ? GreatHalls.ground(p.great, x, z, p.floor[c], last.foot + CLIMB) : bottom(x, z);
      const top = boardAt(x, z), low = Math.max(TREAD + level(x, z) - WATER, base);
      return top <= last.foot + CLIMB ? Math.max(top, low) : low;
    }
    const pool = (x, z) => Math.max(0, planAt(x, z).water - bottom(x, z));
    const depth = (x, z) => boardAt(x, z) <= last.foot + CLIMB ? Math.max(0, level(x, z) - ground(x, z)) : pool(x, z);

    // Height of the water at a spot right now, and the way it carries things there.
    function level(x, z) {
      const p = planAt(x, z);
      if (p.great && p.great.whirl) return GreatHalls.level(p.great, x, z);
      return p.wet ? WATER + WaterPark.surface(p, x, z, shared.time.value) : p.water;
    }
    const STILL = [0, 0];
    function flow(x, z) {
      const p = planAt(x, z);
      if (p.great && p.great.whirl) return GreatHalls.current(p.great, x, z);
      return p.wet ? WaterPark.current(p, x, z, shared.time.value) : STILL;
    }
    // Falling water overhead, and the noise of all moving water around; both 0 to 1.
    function drench(x, z) {
      const p = planAt(x, z);
      if (p.great && last.foot < 1) return p.great.pours.reduce((most, [u, v, r]) => {
        const [a, b] = GreatHalls.world(p.great, u, v);
        return Math.max(most, Math.min(1, Math.max(0, (r - Math.hypot(a - x, b - z)) * 2)));
      }, 0);
      if (!p.wet) return 0;
      furnish(p);
      return WaterPark.drench(p, x, z, shared.time.value);
    }
    function roar(x, z) {
      const cx = Math.floor(x / SPAN), cz = Math.floor(z / SPAN);
      let sum = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const p = plan(cx + i, cz + j);
        if (p.anchor && p.great.whirl) sum += .95 / (1 + (Math.max(0, Math.hypot(p.great.x - x, p.great.z - z) - 9) / 10) ** 2);
        if (p.great) for (const [u, v] of p.great.pours) {
          const [a, b] = GreatHalls.world(p.great, u, v);
          if (Math.floor(a / SPAN) === p.cx && Math.floor(b / SPAN) === p.cz) sum += .55 / (1 + (Math.hypot(a - x, b - z) / 6) ** 2);
        }
        if (!p.wet) continue;
        furnish(p);
        sum += WaterPark.roar(p, x, z, shared.time.value) * (i || j ? .6 : 1);
      }
      return Math.min(1, sum);
    }

    // ---- Baked light ------------------------------------------------------
    function sees(x, y, z, lx, ly, lz, length) {
      const steps = Math.ceil(length / .5);
      for (let k = 0; k < steps; k++) {
        const t = (k + .35) / steps;
        if (t * length < .12) continue;
        if (!air(x + (lx - x) * t, y + (ly - y) * t, z + (lz - z) * t, false)) return false;
      }
      return true;
    }
    function lamp(x, y, z, nx, ny, nz, lx, ly, lz, power) {
      const dx = lx - x, dy = ly - y, dz = lz - z, d2 = dx * dx + dy * dy + dz * dz;
      if (dy <= .02 || d2 > 170) return 0;
      const d = Math.sqrt(d2), facing = (dx * nx + dy * ny + dz * nz) / d;
      if (facing <= .01 || !sees(x, y, z, lx, ly, lz, d)) return 0;
      return power * facing * (dy / d) / (1.4 + d2 * .42);
    }
    // Light a glow gives, from any side and a little around corners.
    function glowing(x, y, z, nx, ny, nz, glow) {
      const dx = glow.x - x, dy = glow.y - y, dz = glow.z - z, d2 = dx * dx + dy * dy + dz * dz;
      const far = glow.reach ? glow.reach * glow.reach : 190;
      if (d2 > far) return 0;
      const d = Math.sqrt(d2) || .01, facing = ((dx * nx + dy * ny + dz * nz) / d + .22) / 1.22;
      if (facing <= .01 || !sees(x, y, z, glow.x, glow.y, glow.z, d)) return 0;
      return glow.power * facing / (1 + d2 * glow.fall) * (glow.reach ? 1 - (d2 / far) ** 2 : 1);
    }
    // Returns the strength and leaves the colour, already multiplied by it, in hue.
    const hue = [0, 0, 0];
    function lightAt(x, y, z, nx, ny, nz) {
      x += nx * .05; y += ny * .05; z += nz * .05;
      let light = 0;
      hue[0] = hue[1] = hue[2] = 0;
      const shed = (amount, tone) => {
        if (!amount) return;
        light += amount;
        for (let k = 0; k < 3; k++) hue[k] += amount * tone[k];
      };
      const a0 = Math.round((x / CELL - 2.5) / 4), b0 = Math.round((z / CELL - 2.5) / 4);
      for (let b = b0 - 2; b <= b0 + 2; b++) for (let a = a0 - 2; a <= a0 + 2; a++) {
        const lx = (a * 4 + 2.5) * CELL, lz = (b * 4 + 2.5) * CELL;
        const p = planAt(lx, lz), c = cellIn(p, lx, lz);
        const lit = p.lit[mod(b, 4) * 4 + mod(a, 4)];
        if (p.sky || p.solid[c] || !lit) continue;
        shed(lamp(x, y, z, nx, ny, nz, lx, p.roof[c] - .04, lz, (p.roof[c] > 5 ? 3.6 : 2.15) * lit), p.tone);
      }
      const cx = Math.floor(x / SPAN), cz = Math.floor(z / SPAN);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const { sky, glows } = plan(cx + i, cz + j);
        for (const glow of glows) shed(glowing(x, y, z, nx, ny, nz, glow), glow.tone);
        if (!sky) continue;
        for (let k = 0; k < 5; k++) {
          const r = k ? sky.r * .7 : 0;
          shed(lamp(x, y, z, nx, ny, nz, sky.x + Math.cos(k * Math.PI / 2) * r, sky.y - .07, sky.z + Math.sin(k * Math.PI / 2) * r, sky.power), sky.tone);
        }
      }
      return light;
    }
    // Stray light of the hall. It changes over within the thickness of a wall.
    function strayAt(x, z) {
      const p = planAt(x, z), u = (x - p.x0) / CELL, v = (z - p.z0) / CELL, own = p.haze, dim = p.great && p.great.dim ? p.great.dim(...GreatHalls.local(p.great, x, z)) : 1;
      const other = u < 1 && u <= v ? plan(p.cx - 1, p.cz).haze : v < 1 ? plan(p.cx, p.cz - 1).haze : own, k = Math.min(1, Math.min(u, v));
      return [0, 1, 2].map(i => own[i] * own[3] * dim * k + other[i] * other[3] * (1 - k));
    }
    function openness(x, y, z, nx, ny, nz) {
      const tx = Math.abs(ny) > .7 ? 1 : -nz, tz = Math.abs(ny) > .7 ? 0 : nx;
      const bx = -tz * ny, by = tz * nx - tx * nz, bz = tx * ny;
      let free = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k + .5) / 8 * Math.PI * 2, out = k & 1 ? .16 : .5, wide = k & 1 ? .5 : .34;
        const u = Math.cos(a) * wide, v = Math.sin(a) * wide;
        if (air(x + nx * out + tx * u + bx * v, y + ny * out + by * v, z + nz * out + tz * u + bz * v, true)) free++;
      }
      return .30 + .70 * free / 8;
    }
    function wetness(x, y, z, nx, nz) {
      if (y < planAt(x, z).water) return 1;
      let wet = 0;
      for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = x + nx * .6 + i * .55, pz = z + nz * .6 + j * .55;
        const p = planAt(px, pz), c = cellIn(p, px, pz);
        if (!p.solid[c] && floorAt(p, c, px, pz) < p.water) wet += .25;
      }
      return wet * Math.max(.25, 1 - y / 13);
    }

    // ---- Furniture ------------------------------------------------------------
    // Decided per hall from the seed. Collisions, bullets and the mesh read the same list.
    const TURN = [Math.PI / 2, 0, -Math.PI / 2, Math.PI];   // facing away from the west, north, east and south side

    function local(item, x, z) {
      const dx = x - item.x, dz = z - item.z;
      return [dx * item.cos - dz * item.sin, dx * item.sin + dz * item.cos];
    }
    function outward(item, u, v) {
      return [item.x + u * item.cos + v * item.sin, item.z - u * item.sin + v * item.cos];
    }

    function furnish(p) {
      if (p.props) return p.props;
      if (p.great) return p.props = p.great.props ||= GreatHalls.furnish(p.great, catalog, hash);
      p.props = [];
      const { cx, cz, x0, z0, kind } = p, first = cx === 0 && cz === 0;
      let salt = 200;
      const roll = () => hash(cx, cz, salt++);
      const pick = list => list[Math.floor(roll() * list.length)];
      const shuffle = list => list.map(item => [roll(), item]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]);

      const add = (name, [x, z, yaw], y = 0, turn = 0) => {
        yaw += turn;
        const item = { name, model: catalog.get(name), x, y, z, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw) };
        p.props.push(item);
        return item;
      };
      // Adds a piece only where all of it rests on dry floor and nothing is in the way.
      const stand = (name, spot, turn = 0) => {
        const item = add(name, spot, 0, turn);
        const fits = item.model.shadows.every(({ x, z, hx, hz }) => {
          const nu = Math.ceil(hx / .2), nv = Math.ceil(hz / .2);
          for (let j = -nv; j <= nv; j++) for (let i = -nu; i <= nu; i++) {
            const [px, pz] = outward(item, x + i / nu * hx, z + j / nv * hz);
            if (planAt(px, pz) !== p) return false;
            const c = cellIn(p, px, pz);
            if (p.solid[c] || p.arch[c] >= 0 || floorAt(p, c, px, pz) !== 0) return false;
            if (p.columns.some(post => Math.hypot(px - post.x, pz - post.z) < post.r + .06)) return false;
            if (first && Math.hypot(px - 6.5 * CELL, pz - 14.45 * CELL) < 1.1) return false;
            for (const [dx, dz] of SIDES) {
              const beside = planAt(px + dx * 1.2, pz + dz * 1.2);
              if (beside.arch[cellIn(beside, px + dx * 1.2, pz + dz * 1.2)] >= 0) return false;
            }
            for (const other of p.props) {
              if (other === item) continue;
              const [u, v] = local(other, px, pz);
              if (other.model.shadows.some(s => Math.abs(u - s.x) < s.hx + .06 && Math.abs(v - s.z) < s.hz + .06)) return false;
            }
          }
          return true;
        });
        if (!fits) p.props.pop();
        return fits ? item : null;
      };

      // A spot on one side of a block of cells, facing into it. t counts cells along the side.
      const along = ([i0, j0, i1, j1], side, t, out = 0) => [
        side & 1 ? x0 + t * CELL : side ? x0 + i1 * CELL - out : x0 + i0 * CELL + out,
        side & 1 ? (side > 1 ? z0 + j1 * CELL - out : z0 + j0 * CELL + out) : z0 + t * CELL,
        TURN[side]
      ];
      // Unbroken stretches of wall around a room.
      const stretches = room => {
        const list = [];
        for (let side = 0; side < 4; side++) {
          let run = null;
          for (let t = room[side & 1 ? 0 : 1]; t < room[side & 1 ? 2 : 3]; t++) {
            const [x, z] = along(room, side, t + .5, -.6), beyond = planAt(x, z);
            if (!beyond.solid[cellIn(beyond, x, z)]) { run = null; continue; }
            if (!run) list.push(run = { room, side, from: t, to: t });
            run.to = t + 1;
          }
        }
        return shuffle(list);
      };
      const middle = run => (run.from + run.to) / 2;
      const hang = (runs, names) => {
        for (const name of names) {
          const run = runs.find(item => !item.hung);
          if (!run) return;
          run.hung = name;
          add(name, along(run.room, run.side, middle(run)));
          if (name === 'shower') add('drain', along(run.room, run.side, middle(run), .60), floorUnder(along(run.room, run.side, middle(run), .60)));
        }
      };
      const floorUnder = ([x, z]) => floorAt(p, cellIn(p, x, z), x, z);

      // Furniture along a stretch of wall.
      const dress = run => {
        const width = (run.to - run.from) * CELL, mid = middle(run);
        const at = (shift, out) => along(run.room, run.side, mid + shift / CELL, out);
        if (run.hung === 'shower' || run.hung === 'ringPost') return;
        if (width < 2) {
          const [name, out] = pick([['lounger', 1.06], ['loungerTowel', 1.06], ['kickboards', .32], ['chairStack', .42], ['chair', .42], ['kickboards', .32]]);
          stand(name, at(0, out), (roll() - .5) * .08);
          return;
        }
        const set = pick(['loungers', 'loungers', 'benches', 'table']);
        if (set === 'loungers') {
          const count = Math.min(2 + Math.floor(roll() * 2), Math.floor(width / 1.25));
          for (let k = 0; k < count; k++) stand(roll() < .4 ? 'loungerTowel' : 'lounger', at((k - (count - 1) / 2) * 1.2, 1.06), (roll() - .5) * .10);
        } else if (set === 'benches') {
          for (const shift of width > 4 ? [-1.15, 1.15] : [0]) bench(at(shift, .34));
        } else {
          stand('table', at(0, 1.15));
          stand('chair', at(-.82, 1.15), Math.PI / 2 + (roll() - .5) * .5);
          stand('chair', at(.82, 1.20), -Math.PI / 2 + (roll() - .5) * .5);
          stand('chairStack', at(1.75, .42));
        }
      };
      // One drain at the lowest point of each pool.
      let drains = 0;
      const sump = (u, v) => {
        const spot = [x0 + u * CELL, z0 + v * CELL, 0], y = floorUnder(spot), den = hash(cx, cz, 910 + drains++) < (kind === 'red' ? .65 : DENS);
        if (y < WATER) add('poolDrain', spot, y).den = den;
      };
      const bench = spot => {
        if (stand('bench', spot) && roll() < .45) add('towels', spot, 0, (roll() - .5) * .3);
      };

      // Overflow channel and depth marks along the edge of a rectangular pool.
      const rimOf = (rect, sides = [0, 1, 2, 3]) => {
        for (const side of sides) for (let t = rect[side & 1 ? 0 : 1]; t < rect[side & 1 ? 2 : 3]; t++) {
          const back = along(rect, side, t + .5, -.12), front = along(rect, side, t + .5, .3);
          if (p.solid[cellIn(p, back[0], back[1])] || floorUnder(back) !== 0 || floorUnder(front) === 0) continue;
          add('channel', back);
        }
      };
      const mark = (rect, side, t, name) => add(name, along(rect, side, t, -.45), 0, Math.PI);

      // Each hall gets a handful of features from its own list, and some get none.
      const furnishWith = (features, amount) => { for (const place of shuffle(features).slice(0, amount)) place(); };
      const signs = (runs, count, names) => hang(runs, shuffle(names).slice(0, count));
      const seating = (runs, count) => { for (const run of runs.filter(item => !item.hung).slice(0, count)) dress(run); };

      const room = [1, 1, N, N], runs = stretches(room), channelled = first || roll() < .5;
      const amount = first ? 0 : Math.min(p.mood === 'plain' ? 3 : 1, [0, 1, 1, 2, 2, 3][Math.floor(roll() * 6)]);
      // A tube slide opens in an unbroken wall of some halls, and always in the first one.
      if (first || kind !== 'chambers' && kind !== 'flumes' && !PoolHalls.KINDS.has(kind) && hash(cx, cz, 901) < .20) {
        for (const run of first ? runs.filter(item => item.side === 0 && item.from < 5) : runs) {
          const t = Math.floor(middle(run));
          if (run.to - run.from < 3 || !stand('tube', along(room, run.side, t + .5))) continue;
          run.hung = 'tube';
          const end = run.side < 2 ? 1 : N - 1, across = run.side & 1;
          p.bores.push({ c: across ? end * N + t : t * N + end, dx: across ? 0 : run.side ? 1 : -1, dz: across ? run.side > 1 ? 1 : -1 : 0 });
          break;
        }
      }
      if (landing && landing.chute && landing.cx === cx && landing.cz === cz) add('chute', [landing.x, landing.z, landing.yaw], landing.y);
      if (kind === 'basin') {
        const rect = [4, 4, 13, 13], edge = (side, t, out) => along(rect, side & 3, t, out);
        const main = p.well >= 0 ? p.well : Math.floor(roll() * 4);
        if (channelled) rimOf(rect);
        if (p.well >= 0) {
          stand('board', edge(main, 8.5));
          stand('ladderDeep', edge(main, 7.4));
          mark(rect, main, 9.5, 'markDeep');
        }
        if (first) {
          stand('lifeguard', edge(main + 2, 8.5, -.80));
          stand('rulesStand', [6.65, 16.0, .32]);
          stand('ladderShort', edge(main + 3, 6));
          hang(runs, ['ringPost']);
          seating(runs, 1);
        }
        furnishWith([
          () => stand('lifeguard', edge(main + 2, 8.5, -.80)),
          () => { for (const side of [main + 1, main + 3]) stand('ladderShort', edge(side, 11)); },
          () => { if (p.well < 0) stand('slide', edge(main, 8.5)); else mark(rect, (main + 1) & 3, 9, 'markDive'); },
          () => signs(runs, 2, ['rules', 'ringPost', 'clock', p.floor[8 * N + 8] === DEEP ? 'deepWater' : 'noDiving', 'noRunning']),
          () => signs(runs, 1, ['shower', 'hooks']),
          () => seating(runs, 2)
        ], amount);
        sump(8.5, 8.5);
      } else if (kind === 'atrium') {
        const start = Math.floor(hash(cx, cz, 30) * 4) * Math.PI / 2;
        const edge = (angle, out = 0) => {
          const c = Math.cos(start + angle), s = Math.sin(start + angle), r = RINGS[0][0] - out;
          return [p.round.x + c * r, p.round.z + s * r, Math.atan2(-c, -s)];
        };
        furnishWith([
          () => stand('boardLong', edge(0)),
          () => { for (const angle of [.27, Math.PI + .2]) stand('ladderShort', edge(angle)); },
          () => stand('lifeguard', edge(Math.PI / 2, -.85)),
          () => { add('markShallow', edge(Math.PI, -.45), 0, Math.PI); add('markDive', edge(Math.PI + .06, -.45), 0, Math.PI); },
          () => signs(runs, 2, ['rules', 'ringPost', 'deepWater', 'clock']),
          () => seating(runs, 2)
        ], amount);
        sump(8.5, 8.5);
      } else if (kind === 'canal') {
        const across = p.solid[4 * N + 5] === 1, span = across ? [6, 1, 11, N] : [1, 6, N, 11], sides = across ? [0, 2] : [1, 3];
        const bridge = p.floor[(across ? 5 : 8) * N + (across ? 8 : 5)] === 0 ? 5 : 9;
        const on = (t, u) => across ? [x0 + u * CELL, z0 + t * CELL, 0] : [x0 + t * CELL, z0 + u * CELL, Math.PI / 2];
        const free = shuffle([2.5, 6.5, 10.5, 14.5].filter(t => Math.abs(t - bridge - 1) > 1.4));
        if (channelled) rimOf(span, sides);
        for (const t of [3.5, 12.5]) if (across) sump(8.5, t); else sump(t, 8.5);
        furnishWith([
          () => {
            // Swimming lanes, with starting blocks on the bridge.
            for (const lane of [7.67, 9.33]) for (let t = 1; t < N; t++) if (t !== bridge && t !== bridge + 1) add('rope', on(t + .5, lane), WATER);
            [6.84, 8.5, 10.16].forEach((lane, k) => {
              const spot = on(bridge === 5 ? 7 : 9, lane), turn = bridge === 5 ? 0 : Math.PI;
              if (stand('block', spot, turn)) add('laneMark' + (k + 1), spot, 0, turn);
            });
          },
          () => stand('lifeguard', along(span, sides[0], free[0], -.80)),
          () => sides.forEach((side, k) => stand('ladderMid', along(span, side, free[1 - k]))),
          () => { for (const side of sides) if (roll() < .7) bench(along(span, side, free[2] ?? free[0], -1.0)); },
          () => signs(runs, 2, ['rules', 'noDiving', 'ringPost', 'noRunning', 'clock']),
          () => seating(runs, 2)
        ], amount);
      } else if (kind === 'hall') {
        const lane = [1, 5, 9, 13][Math.floor(hash(cx, cz, 3) * 4)], turned = hash(cx, cz, 4) < .5;
        const wetSides = [[1, lane], [lane + 3, N]].map(([a, b], k) => a < b && { rect: turned ? [a, 1, b, N] : [1, a, N, b], side: turned ? (k ? 0 : 2) : (k ? 1 : 3) }).filter(Boolean);
        if (channelled) for (const { rect, side } of wetSides) rimOf(rect, [side]);
        for (const { rect } of wetSides) {
          const across = turned ? 0 : 1, mid = Math.floor((rect[across] + rect[across + 2]) / 2) + .5;
          if (turned) sump(mid, 6.5); else sump(6.5, mid);
        }
        const { rect, side } = pick(wetSides);
        furnishWith([
          () => stand('ladderMid', along(rect, side, 2.5 + 8 * Math.floor(roll() * 2))),
          () => bench(along(rect, side, 4.5 + 4 * Math.floor(roll() * 3), -.55)),
          () => mark(rect, side, 10.5, 'markDive'),
          () => signs(runs, 2, ['noDiving', 'rules', 'noRunning', 'ringPost'])
        ], Math.min(2, amount));
      } else if (kind === 'red') {
        for (const [u, v] of [[6.5, 6.5], [10.5, 10.5]]) sump(u, v);
      } else if (kind === 'spiral') {
        if (roll() < .5) hang(runs, ['deepWater']);
      } else if (PoolHalls.KINDS.has(kind)) {
        // Bare: nothing but tile and water.
      } else if (p.wet) {
        WaterPark.furnish(p, { add, stand, along, roll, pick, sump, signs, seating, bench, runs, outward });
      } else {
        for (let quarter = 0; quarter < 4; quarter++) {
          const i = quarter & 1 ? 9 : 1, j = quarter & 2 ? 9 : 1, chamber = [i, j, i + 7, j + 7];
          const own = stretches(chamber), centre = p.floor[(j + 3) * N + i + 3], few = Math.floor(roll() * 2.7);
          if (centre === 0) {
            const mid = [x0 + (i + 3.5) * CELL, z0 + (j + 3.5) * CELL];
            if (roll() < .5) add('grate', [...mid, 0], 0);
            // One use for the whole room.
            const use = few && pick(['showers', 'changing', 'table', 'rest', 'store']);
            if (use === 'showers') {
              const long = own.find(run => run.to - run.from > 2) || own[0];
              long.hung = 'shower';
              for (let t = long.from + .5; t < long.to; t += 1) {
                add('shower', along(chamber, long.side, t));
                add('drain', along(chamber, long.side, t, .60));
              }
            } else if (use === 'changing') {
              hang(own, ['hooks']);
              for (const out of [-1, 1]) bench([mid[0] + out * 1.1, mid[1], Math.PI / 2]);
            } else if (use === 'table') {
              const spin = roll() * 3, x = mid[0] + 1, z = mid[1] + .8;
              stand('table', [x, z, spin]);
              for (const a of [0, 2.1, 4.2]) stand('chair', [x + Math.sin(spin + a) * .85, z + Math.cos(spin + a) * .85, spin + a + Math.PI]);
            } else if (use === 'rest') seating(own, 1);
            else if (use === 'store') own.slice(0, 2).forEach((run, k) => stand(k ? 'chairStack' : 'kickboards', along(chamber, run.side, middle(run), k ? .42 : .32)));
          } else {
            sump(i + 3.5, j + 3.5);
            const rect = [i + 1, j + 1, i + 6, j + 6], side = Math.floor(roll() * 4), at = turn => ((side + turn) & 1 ? i : j) + 3.5;
            if (channelled) rimOf(rect);
            furnishWith([
              () => stand('ladderShort', along(rect, side, at(0))),
              () => mark(rect, (side + 1) & 3, at(1), 'markShallow'),
              () => signs(own, 1, ['noDiving', 'rules', 'ringPost', centre < -1 ? 'deepWater' : 'clock'])
            ], Math.min(2, few));
          }
        }
      }

      if (!first && p.mood === 'dark' && (kind === 'basin' || kind === 'atrium') && hash(cx, cz, 69) < .30 && !gone.has(cx + ',' + cz) && !(landing && landing.cx === cx && landing.cz === cz)) {
        const duck = add('giantDuck', [x0 + 8.5 * CELL, z0 + 8.5 * CELL, roll() * 6], WATER);
        duck.apart = true;
        duck.seen = duck.away = 0;
      }
      if (PoolHalls.KINDS.has(kind)) return p.props;
      // A few floor drains under the lamps, and rarely a warning beside one.
      for (let j = 2; j < N; j += 4) for (let i = 2; i < N; i += 4) {
        const spot = [x0 + (i + .5) * CELL, z0 + (j + .5) * CELL, 0], c = j * N + i;
        if (p.solid[c] || p.arch[c] >= 0 || roll() < .72 || p.sloped && p.sloped[c]) continue;
        if (p.wet && p.rounds.some(round => Math.hypot(round.x - spot[0], round.z - spot[1]) < round.rings[0][0] + .4)) continue;
        const y = floorUnder(spot);
        if (y < -.5 || p.props.some(item => (item.model.shadows.length || item.name === 'poolDrain') && Math.hypot(item.x - spot[0], item.z - spot[1]) < 1)) continue;
        add('drain', spot, y);
        if (y === 0 && roll() < .10) stand('wetSign', [spot[0] + .45, spot[1] + .30, roll() * 6]);
      }
      return p.props;
    }

    function onLadder(x, z) {
      return furnish(planAt(x, z)).some(item => {
        if (!item.model.climb) return false;
        const [u, v] = local(item, x, z);
        return Math.abs(u) < .5 && v > -.3 && v < .75;
      });
    }

    // Keeps the player out of solid props.
    function pushOut(pos, r) {
      for (const item of furnish(planAt(pos.x, pos.z))) {
        const { boxes, board, reach } = item.model;
        if (!boxes.length && !board || Math.hypot(pos.x - item.x, pos.z - item.z) > reach + r) continue;
        const against = (box, room) => {
          const [u, v] = local(item, pos.x, pos.z);
          const nu = Math.max(box.x - box.hx, Math.min(u, box.x + box.hx)), nv = Math.max(box.z - box.hz, Math.min(v, box.z + box.hz));
          const du = u - nu, dv = v - nv, d = Math.hypot(du, dv);
          if (d >= room) return;
          let to;
          if (d > .0001) to = [nu + du / d * room, nv + dv / d * room];
          else {
            const su = box.hx - Math.abs(u - box.x), sv = box.hz - Math.abs(v - box.z);
            to = su < sv ? [box.x + (u < box.x ? -1 : 1) * (box.hx + room), v] : [u, box.z + (v < box.z ? -1 : 1) * (box.hz + room)];
          }
          [pos.x, pos.z] = outward(item, to[0], to[1]);
        };
        for (const box of boxes) {
          if (item.y + box.high > last.foot + .12 && item.y + box.low < last.foot + 1.7) against(box, box.pad ?? r);
        }
        // The underside of a diving board: swimmers fit below it, waders do not.
        if (board && item.y + board.top > last.foot + CLIMB && last.foot > TREAD + .1) against(board, .15);
      }
    }

    // ---- Props in the scene ------------------------------------------------------
    // Light from six directions at a spot, enough for something the size of a chair.
    function probe(x, y, z) {
      // Each side holds the strength and the colour.
      const cube = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(n => {
        const light = lightAt(x, y, z, ...n), k = Math.min(1, 1.5 / (light || 1));
        return [light * k, hue[0] * k, hue[1] * k, hue[2] * k];
      });
      return (nx, ny, nz) => {
        const a = cube[nx > 0 ? 0 : 1], b = cube[ny > 0 ? 2 : 3], c = cube[nz > 0 ? 4 : 5];
        return a.map((_, k) => nx * nx * a[k] + ny * ny * b[k] + nz * nz * c[k]);
      };
    }

    function* fitProps(p, part) {
      const b = { position: [], normal: [], color: [], finish: [], along: [], uv: [], bake: [], tint: [], stray: [], index: [] };
      const paint = part.userData.kit ? part.userData.kit.props : props;
      const s = { position: [], shade: [], dark: [], index: [] };
      const finishMesh = (from, sizes, material) => {
        const geometry = new THREE.BufferGeometry();
        for (const [name, size] of sizes) geometry.setAttribute(name, new THREE.Float32BufferAttribute(from[name], size));
        geometry.setIndex(from.index);
        geometry.computeBoundingSphere();
        return new THREE.Mesh(geometry, material);
      };
      const PROP = [['position', 3], ['normal', 3], ['color', 3], ['finish', 2], ['along', 2], ['uv', 2], ['bake', 3], ['tint', 3], ['stray', 3]];
      const spray = { position: [], fall: [], bright: [], index: [] };
      Object.assign(part.userData, { floats: [], props: [], lids: [], movers: [], x: p.x0 + SPAN / 2, z: p.z0 + SPAN / 2, wide: 0 });
      if (p.great) {
        // One block keeps what stands in all of the hall.
        if (!p.anchor) return;
        Object.assign(part.userData, { x: p.great.x, z: p.great.z, wide: 30 });
      }

      for (const item of furnish(p)) {
        if (item.den || item.loose || item.apart) continue;
        if (item.wide) { yield* fitWide(p, item, b, spray); continue; }
        const { model, y, cos, sin } = item, tall = model.high > .9, flat = model.high < .05;
        // Taken a little in front of the piece, so that wall fittings are not read inside the wall.
        const [px, pz] = outward(item, 0, .3), c = cellIn(p, item.x, item.z);
        const low = probe(px, y + Math.max(.12, Math.min(.5, model.low + .3)), pz), high = tall ? probe(px, y + 1.5, pz) : low;
        const roof = p.sky || !p.even ? 0 : p.roof[c], base = b.position.length / 3, stray = strayAt(px, pz);
        const { position, normal } = model;
        for (let i = 0; i < position.length; i += 3) {
          const nx = normal[i] * cos + normal[i + 2] * sin, nz = normal[i + 2] * cos - normal[i] * sin, ny = normal[i + 1], h = position[i + 1];
          const rise = tall ? Math.min(1, Math.max(0, h / 1.5)) : 0;
          b.position.push(item.x + position[i] * cos + position[i + 2] * sin, y + h, item.z - position[i] * sin + position[i + 2] * cos);
          b.normal.push(nx, ny, nz);
          // Undersides and feet sit in their own shade.
          const open = flat ? .9 : (.62 + .38 * Math.min(1, Math.max(0, h / .45))) * (ny < 0 ? 1 + .35 * ny : 1);
          const near = low(nx, ny, nz), far = tall ? high(nx, ny, nz) : near;
          const [light, ...tint] = near.map((value, k) => (value * (1 - rise) + far[k] * rise) * (.55 + .45 * open));
          b.bake.push(light, open, roof);
          b.tint.push(...tint);
          b.stray.push(...stray);
        }
        // One at a time: a spread this long would overflow the call stack.
        for (const name of ['color', 'finish', 'along', 'uv']) for (const value of model[name]) b[name].push(value);
        for (const k of model.index) b.index.push(base + k);
        if (model.flow) {
          const { position: at, fall, index } = model.flow, from = spray.bright.length, shine = Math.min(1.1, .25 + (high(0, 1, 0)[0] + high(1, 0, 0)[0] + high(0, 0, 1)[0]) * .55);
          for (let i = 0; i < at.length; i += 3) {
            spray.position.push(item.x + at[i] * cos + at[i + 2] * sin, y + at[i + 1], item.z - at[i] * sin + at[i + 2] * cos);
            spray.bright.push(shine);
          }
          for (const value of fall) spray.fall.push(value);
          for (const k of index) spray.index.push(from + k);
        }
        for (const { x, z, hx, hz, strength } of model.shadows) {
          const n = s.position.length / 3, wide = hx + .18, deep = hz + .18;
          for (const [i, j] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
            const [wx, wz] = outward(item, x + i * wide, z + j * deep);
            s.position.push(wx, y + .004, wz);
            s.shade.push(i * wide, j * deep, hx, hz);
            s.dark.push(strength * .55);
          }
          s.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
        }
        yield;
      }
      for (const mesh of [
        b.index.length && finishMesh(b, PROP, paint),
        s.index.length && finishMesh(s, [['position', 3], ['shade', 4], ['dark', 1]], shadows)
      ]) {
        if (!mesh) continue;
        mesh.matrixAutoUpdate = false;
        part.add(mesh);
        part.userData.props.push(mesh);
      }
      const airborne = (from, sizes, kind, order) => {
        const mesh = finishMesh(from, sizes, park.take(kind));
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = order;
        part.add(mesh);
        part.userData.props.push(mesh);
        part.userData.materials.push(mesh.material);
      };
      if (spray.index.length) airborne(spray, [['position', 3], ['fall', 4], ['bright', 1]], 'spray', 3);
      const steam = { position: [], puff: [], index: [] };
      for (const { x, z, use } of p.rounds) if (use === 'tub') for (let k = 0; k < 6; k++) {
        const a = k * 2.4 + x, r = .25 + .16 * k, n = steam.position.length / 3;
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          steam.position.push(x + Math.cos(a) * r, WATER, z + Math.sin(a) * r);
          steam.puff.push(i, j, mod(k * .618 + x * .37 + z * .11, 1));
        }
        steam.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
      if (p.great) for (const [u, v, wide] of p.great.mists) for (let k = 0; k < 26; k++) {
        const a = k * 2.4, r = wide * Math.sqrt((k + .5) / 26), [x, z] = GreatHalls.world(p.great, u + Math.cos(a) * r, v + Math.sin(a) * r * .7), n = steam.position.length / 3;
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          steam.position.push(x, WATER, z);
          steam.puff.push(i, j, mod(k * .618, 1));
        }
        steam.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
      }
      if (steam.index.length) airborne(steam, [['position', 3], ['puff', 3]], 'steam', 4);
      yield;

      // Grates that can come off, and parts that move, are pieces of their own.
      for (const item of furnish(p)) {
        if (!item.den && !item.loose && !item.apart) continue;
        const { model, x, y, z } = item, light = probe(x, y + (item.apart ? 1.2 : .3), z), bake = [], tint = [], stray = [], roof = p.sky || !p.even ? 0 : p.roof[cellIn(p, x, z)], around = strayAt(x, z);
        for (let i = 0; i < model.normal.length; i += 3) {
          const [strength, ...colour] = light(...model.normal.slice(i, i + 3));
          bake.push(strength * .95, model.normal[i + 1] < -.5 ? .5 : .9, roof);
          tint.push(...colour.map(value => value * .95));
          stray.push(...around);
        }
        item.lid = finishMesh(Object.assign({}, model, { bake, tint, stray }), PROP, paint);
        item.lid.position.set(x, y, z);
        item.lid.rotation.y = item.yaw;
        part.add(item.lid);
        part.userData.lids.push(item);
        if (item.loose) part.userData.movers.push(item);
        part.userData.props.push(item.lid);
      }

      // Whatever has been left in the water.
      let salt = 700;
      const roll = () => hash(p.cx, p.cz, salt++);
      const first = p.cx === 0 && p.cz === 0;
      const names = first ? ['flamingo', 'beachBall'] : p.great ? p.great.floats : p.wet ? WaterPark.floats(p.kind, roll) : [];
      if (!first && !p.wet && !p.great && (!PoolHalls.KINDS.has(p.kind) || p.kind === 'bend') && !furnish(p).some(item => item.apart) && roll() < .4) {
        const kinds = Object.keys(catalog.floats), count = roll() < .7 ? 1 : 2;
        for (let k = 0; k < count; k++) names.push(kinds.splice(Math.floor(roll() * kinds.length), 1)[0]);
      }
      for (const name of names) {
        const r = catalog.floats[name] ?? catalog.largeFloats[name], model = catalog.get(name);
        for (let k = 0; k < 30; k++) {
          const wide = p.great ? 30 : 14, x = p.x0 + (1.5 + roll() * wide) * CELL, z = p.z0 + (1.5 + roll() * wide) * CELL;
          if (!afloat(x, z, r + .1) || part.userData.floats.some(other => Math.hypot(other.position.x - x, other.position.z - z) < r + other.userData.r)) continue;
          const light = probe(x, .35, z), sides = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(n => light(...n)), stray = strayAt(x, z);
          const around = sides[0].map((_, k) => sides.reduce((sum, side) => sum + side[k], 0) / 4), low = [1, ...stray].map(value => value * .12);
          const up = light(0, 1, 0), down = light(0, -1, 0).map((value, k) => value + low[k]), bake = [], tint = [], dim = [], roof = p.sky || !p.even ? 0 : p.roof[cellIn(p, x, z)];
          for (let i = 0; i < model.normal.length; i += 3) {
            const ny = model.normal[i + 1];
            const [strength, ...colour] = around.map((value, k) => ny * ny * (ny > 0 ? up : down)[k] + (1 - ny * ny) * value);
            bake.push(strength, .95, roof);
            tint.push(...colour);
            dim.push(...stray);
          }
          const float = finishMesh(Object.assign({}, model, { bake, tint, stray: dim }), PROP, paint);
          float.position.set(x, WATER, z);
          float.rotation.y = roll() * 6;
          float.userData = { name, model, r, light: name === 'beachBall' ? 1.6 : name === 'lilo' || name === 'flamingo' ? .75 : 1, vx: .03, vz: .02, phase: roll() * 6, spin: .05, rock: 0 };
          part.add(float);
          part.userData.floats.push(float);
          break;
        }
        yield;
      }
    }

    // Pieces as large as the hall take their light from a lattice of probes instead of a single one.
    function* fitWide(p, item, b, spray) {
      const { model, x, y, z, cos, sin } = item, { position, normal } = model, lattice = new Map(), STEP = 1.6;
      const probeAt = (i, j, k) => {
        const key = (i * 4096 + k) * 64 + j;
        if (!lattice.has(key)) lattice.set(key, air(i * STEP, j * STEP + .3, k * STEP, true) ? probe(i * STEP, j * STEP + .3, k * STEP) : null);
        return lattice.get(key);
      };
      const lightFrom = (x, y, z, nx, ny, nz) => {
        const u = x / STEP, v = (y - .3) / STEP, w = z / STEP, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), sum = [0, 0, 0, 0];
        let total = 0;
        for (let n = 0; n < 8; n++) {
          const a = n & 1, c = n >> 1 & 1, d = n >> 2, share = (a ? u - i : 1 - u + i) * (c ? v - j : 1 - v + j) * (d ? w - k : 1 - w + k);
          if (share < .02 || j + c < -1) continue;
          const at = probeAt(i + a, j + c, k + d);
          if (!at) continue;
          total += share;
          at(nx, ny, nz).forEach((value, m) => { sum[m] += value * share; });
        }
        return total ? sum.map(value => value / total) : sum;
      };
      const base = b.position.length / 3;
      for (let i = 0; i < position.length; i += 3) {
        const nx = normal[i] * cos + normal[i + 2] * sin, nz = normal[i + 2] * cos - normal[i] * sin, ny = normal[i + 1];
        const px = x + position[i] * cos + position[i + 2] * sin, py = y + position[i + 1], pz = z - position[i] * sin + position[i + 2] * cos;
        const [light, ...tint] = lightFrom(px + nx * .1, py + ny * .1, pz + nz * .1, nx, ny, nz);
        b.position.push(px, py, pz);
        b.normal.push(nx, ny, nz);
        b.bake.push(light, ny < 0 ? 1 + .35 * ny : 1, 0);
        b.tint.push(...tint);
        b.stray.push(...strayAt(px, pz));
        if (i % 60 === 0) yield;
      }
      for (const name of ['color', 'finish', 'along', 'uv']) for (const value of model[name]) b[name].push(value);
      for (const k of model.index) b.index.push(base + k);
      if (!model.flow) return;
      const { position: at, fall, index } = model.flow, from = spray.bright.length;
      for (let i = 0; i < at.length; i += 3) {
        const px = x + at[i] * cos + at[i + 2] * sin, py = y + at[i + 1], pz = z - at[i] * sin + at[i + 2] * cos;
        spray.position.push(px, py, pz);
        spray.bright.push(Math.min(1.1, .30 + (lightFrom(px, Math.max(.4, py), pz, 0, 1, 0)[0] + lightFrom(px, Math.max(.4, py), pz, 0, -1, 0)[0]) * .55));
        if (i % 60 === 0) yield;
      }
      for (const value of fall) spray.fall.push(value);
      for (const k of index) spray.index.push(from + k);
    }

    // Room for something of radius r on the water.
    function afloat(x, z, r) {
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (pool(px, pz) < .2 || !air(px, planAt(px, pz).water - .05, pz, true)) return false;
      }
      return true;
    }

    function traceProps(origin, direction, range) {
      let best = null;
      const o = new THREE.Vector3(), d = new THREE.Vector3(), turn = new THREE.Matrix4();
      const test = (model, back, float) => {
        o.copy(origin).applyMatrix4(back);
        d.copy(direction).transformDirection(back);
        const { position: v, index, finish } = model;
        for (let i = 0; i < index.length; i += 3) {
          const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
          const e0 = v[b] - v[a], e1 = v[b + 1] - v[a + 1], e2 = v[b + 2] - v[a + 2];
          const f0 = v[c] - v[a], f1 = v[c + 1] - v[a + 1], f2 = v[c + 2] - v[a + 2];
          const p0 = d.y * f2 - d.z * f1, p1 = d.z * f0 - d.x * f2, p2 = d.x * f1 - d.y * f0;
          const det = e0 * p0 + e1 * p1 + e2 * p2;
          if (det < 1e-9) continue;
          const s0 = o.x - v[a], s1 = o.y - v[a + 1], s2 = o.z - v[a + 2], u = (s0 * p0 + s1 * p1 + s2 * p2) / det;
          if (u < 0 || u > 1) continue;
          const q0 = s1 * e2 - s2 * e1, q1 = s2 * e0 - s0 * e2, q2 = s0 * e1 - s1 * e0, w = (d.x * q0 + d.y * q1 + d.z * q2) / det;
          if (w < 0 || u + w > 1) continue;
          const t = (f0 * q0 + f1 * q1 + f2 * q2) / det;
          if (t < .02 || t >= range) continue;
          range = t;
          best = { distance: t, normal: new THREE.Vector3(e1 * f2 - e2 * f1, e2 * f0 - e0 * f2, e0 * f1 - e1 * f0), back: back.clone(), water: false, metal: finish[index[i] * 2] > .5, float };
        }
      };
      // Cheap rejection: does the ray come within the sphere around a piece?
      const passes = (x, y, z, r) => {
        const dx = x - origin.x, dy = y - origin.y, dz = z - origin.z;
        const t = Math.max(0, Math.min(range, dx * direction.x + dy * direction.y + dz * direction.z));
        return (dx - direction.x * t) ** 2 + (dy - direction.y * t) ** 2 + (dz - direction.z * t) ** 2 < r * r;
      };
      for (const [key, part] of built) {
        const large = part.userData.plan.great;
        if (large && !part.userData.wide || !passes(part.userData.x, 1, part.userData.z, part.userData.wide || SPAN * .75)) continue;
        for (const item of furnish(plans.get(key) || plan(...key.split(',').map(Number)))) {
          const { model } = item;
          if (model.high < .04 || !passes(item.x, item.y + model.middle, item.z, model.reach)) continue;
          test(model, turn.makeRotationY(item.yaw).setPosition(item.x, item.y, item.z).invert(), null);
        }
        for (const float of part.userData.floats) {
          const { model } = float.userData;
          if (passes(float.position.x, float.position.y + model.middle, float.position.z, model.reach + .1)) test(model, turn.copy(float.matrixWorld).invert(), float);
        }
      }
      if (best) {
        best.normal.transformDirection(best.back.invert());
        delete best.back;
      }
      return best;
    }

    // ---- Mesh -----------------------------------------------------------------
    const WHITE = [.845, .875, .845];
    function builder(G) {
      const b = { position: [], normal: [], tile: [], bake: [], tint: [], stray: [], glazed: [], index: [], tone: WHITE, su: 1, sv: 1 };
      const cache = new Map();
      b.vertex = function (x, y, z, nx, ny, nz, u, v, roof) {
        const axis = nx === 1 ? 0 : nx === -1 ? 1 : ny === 1 ? 2 : ny === -1 ? 3 : nz === 1 ? 4 : nz === -1 ? 5 : -1;
        let known = null, key = 0;
        if (axis >= 0) {
          key = ((Math.round(mod(x, 64) * 20) * 1400 + Math.round(mod(z, 64) * 20)) * 1200 + Math.round((y + 9.2) * 20)) * 6 + axis;
          known = cache.get(key);
        }
        if (!known) {
          // Corners that lie inside a pillar are lit like the open floor next to it.
          const [px, pz] = G ? GreatHalls.clear(G, x + nx * .05, y + ny * .05, z + nz * .05) : [x + nx * .05, z + nz * .05], sx = px - nx * .05, sz = pz - nz * .05;
          const light = lightAt(sx, y, sz, nx, ny, nz), k = Math.min(1, 1.6 / (light || 1));
          known = [light * k, openness(sx, y, sz, nx, ny, nz), wetness(x, y, z, nx, nz), hue.map(value => value * k), strayAt(x, z)];
          if (axis >= 0) cache.set(key, known);
        }
        b.position.push(x, y, z);
        b.normal.push(nx, ny, nz);
        b.tile.push(u * b.su, v * b.sv);
        b.glazed.push(...b.tone);
        b.bake.push(known[0], known[1], known[2], roof || 0);
        b.tint.push(...known[3]);
        b.stray.push(...known[4]);
        return b.position.length / 3 - 1;
      };
      // Corners run counter-clockwise seen from the front.
      b.face = function (a, c, d, e) {
        const shade = i => b.bake[i * 4] + b.bake[i * 4 + 1];
        if (Math.abs(shade(a) - shade(d)) > Math.abs(shade(c) - shade(e))) b.index.push(a, c, e, c, d, e);
        else b.index.push(a, c, d, a, d, e);
      };
      return b;
    }

    // The same above a sloping floor.
    function slopedWall(b, x0, z0, x1, z1, low0, low1, high, nx, nz) {
      const u0 = nx ? z0 : x0, u1 = nx ? z1 : x1, rows = Math.max(1, Math.round((high - Math.min(low0, low1)) / CELL));
      for (let k = 0; k < rows; k++) {
        const y = (low, step) => low + (high - low) * step / rows;
        b.face(b.vertex(x0, y(low0, k), z0, nx, 0, nz, u0, y(low0, k)), b.vertex(x1, y(low1, k), z1, nx, 0, nz, u1, y(low1, k)),
          b.vertex(x1, y(low1, k + 1), z1, nx, 0, nz, u1, y(low1, k + 1)), b.vertex(x0, y(low0, k + 1), z0, nx, 0, nz, u0, y(low0, k + 1)));
      }
    }

    // A vertical strip of wall between two points, split so the light has corners to sit on.
    function wall(b, x0, z0, x1, z1, low, high, nx, nz) {
      const stops = [low];
      for (let y = Math.floor(low / CELL + 1.001) * CELL; y < high - .01; y += CELL) if (y > low + .01) stops.push(y);
      stops.push(high);
      const u0 = nx ? z0 : x0, u1 = nx ? z1 : x1;
      for (let k = 0; k + 1 < stops.length; k++) {
        const y0 = stops[k], y1 = stops[k + 1];
        b.face(b.vertex(x0, y0, z0, nx, 0, nz, u0, y0), b.vertex(x1, y0, z1, nx, 0, nz, u1, y0),
          b.vertex(x1, y1, z1, nx, 0, nz, u1, y1), b.vertex(x0, y1, z0, nx, 0, nz, u0, y1));
      }
    }

    // The tiles a hall is laid with: on its floor, its wall or its roof.
    function dress(b, p, place) {
      const paint = p && p.great && p.great.paint[place];
      b.tone = paint ? paint.tone : WHITE;
      b.su = paint ? paint.su : 1;
      b.sv = paint ? paint.sv : 1;
    }

    function addArch(b, arch) {
      const parts = 14, r = 1.5 * CELL;
      const put = (u, y, v, nu, ny, nv, tu, tv) => arch.along
        ? b.vertex(arch.near + v, y, arch.mid + u, nv, ny, nu, tu, tv)
        : b.vertex(arch.mid + u, y, arch.near + v, nu, ny, nv, tu, tv);
      // Turn each quad so that its winding agrees with the normal of its first corner.
      const face = (p, q, s, t) => {
        const at = (i, k) => b.position[i * 3 + k], e = k => at(q, k) - at(p, k), f = k => at(s, k) - at(p, k);
        const turn = (e(1) * f(2) - e(2) * f(1)) * b.normal[p * 3] + (e(2) * f(0) - e(0) * f(2)) * b.normal[p * 3 + 1] + (e(0) * f(1) - e(1) * f(0)) * b.normal[p * 3 + 2];
        if (turn < 0) b.face(p, t, s, q); else b.face(p, q, s, t);
      };
      const height = u => ARCH_SPRING + ARCH_RISE * Math.sqrt(Math.max(0, 1 - u * u / (r * r)));
      let run = 0;
      for (let k = 0; k < parts; k++) {
        const a0 = Math.PI * (1 - k / parts), a1 = Math.PI * (1 - (k + 1) / parts);
        const u0 = Math.cos(a0) * r, u1 = Math.cos(a1) * r, y0 = height(u0), y1 = height(u1);
        for (const [v, nv] of [[0, -1], [CELL, 1]]) {
          const s = arch.mid, before = arch.near + v + nv * .5;
          dress(b, arch.along ? planAt(before, s) : planAt(s, before), 'wall');
          face(put(u0, y0, v, 0, 0, nv, s + u0, y0), put(u1, y1, v, 0, 0, nv, s + u1, y1),
            put(u1, ARCH_TOP, v, 0, 0, nv, s + u1, ARCH_TOP), put(u0, ARCH_TOP, v, 0, 0, nv, s + u0, ARCH_TOP));
        }
        dress(b, null);
        const slope = (u) => { const nu = -u / (r * r), ny = -(height(u) - ARCH_SPRING) / (ARCH_RISE * ARCH_RISE), l = Math.hypot(nu, ny) || 1; return [nu / l, ny / l]; };
        const n0 = slope(u0), n1 = slope(u1), next = run + Math.hypot(u1 - u0, y1 - y0);
        face(put(u0, y0, 0, n0[0], n0[1], 0, run, 0), put(u1, y1, 0, n1[0], n1[1], 0, next, 0),
          put(u1, y1, CELL, n1[0], n1[1], 0, next, CELL), put(u0, y0, CELL, n0[0], n0[1], 0, run, CELL));
        run = next;
      }
    }

    // A tube seen from outside (columns) or inside (the sides of a round pool).
    function tube(b, x, z, r, low, high, inside, parts) {
      const stops = [low];
      if (high - low > 1) stops.push(low + .3);
      for (let y = Math.floor(low / CELL + 1.3) * CELL; y < high - .35; y += CELL) if (y > low + .35) stops.push(y);
      stops.push(high);
      const round = Math.round(2 * Math.PI * r / .15) * .15, sign = inside ? -1 : 1;
      for (let row = 0; row + 1 < stops.length; row++) for (let k = 0; k < parts; k++) {
        const corner = (step, y) => {
          const a = step / parts * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
          return b.vertex(x + c * r, y, z + s * r, c * sign, 0, s * sign, step / parts * round, y);
        };
        const p = corner(k, stops[row]), q = corner(k + 1, stops[row]), s = corner(k + 1, stops[row + 1]), t = corner(k, stops[row + 1]);
        if (inside) b.face(p, q, s, t); else b.face(p, t, s, q);
      }
    }

    function flat(b, x, z, inner, outer, y, parts) {
      for (let k = 0; k < parts; k++) {
        const corner = (step, edge) => {
          const a = step / parts * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
          const r = typeof edge === 'function' ? edge(c, s) : edge;
          return b.vertex(x + c * r, y, z + s * r, 0, 1, 0, x + c * r, z + s * r);
        };
        b.face(corner(k, inner), corner(k + 1, inner), corner(k + 1, outer), corner(k, outer));
      }
    }

    function* build(p) {
      const G = p.great, b = builder(G), halo = { position: [], corner: [], tone: [], index: [] }, wet = { position: [], bake: [], tint: [], motion: [], bed: [], index: [] }, light = { position: [], color: [], index: [] };
      const { x0, z0 } = p;
      furnish(p);
      // Brightness, and what still water mirrors of the hall around it.
      const surface = (x, y, z, glow) => {
        const [px, pz] = G ? GreatHalls.clear(G, x, y + .05, z) : [x, z];
        const light = lightAt(px, y, pz, 0, 1, 0), k = Math.min(1, 1.4 / (light || 1)), stray = strayAt(x, z);
        wet.position.push(x, y, z);
        wet.bake.push(light * k, glow);
        wet.tint.push(...stray.map((value, i) => value * .35 + hue[i] * k));
      };
      // Water of the attractions: a finer net, whose corners know the current, the foam and the bed.
      const shine = new Map();
      const shineAt = (i, j) => {
        const key = i * 64 + j;
        if (!shine.has(key)) shine.set(key, Math.min(1.4, lightAt(x0 + i * CELL, WATER, z0 + j * CELL, 0, 1, 0)));
        return shine.get(key);
      };
      const lively = (x, z, glow, bed) => {
        const u = Math.min(N - .001, Math.max(0, (x - x0) / CELL)), v = Math.min(N - .001, Math.max(0, (z - z0) / CELL)), i = Math.floor(u), j = Math.floor(v), a = u - i, c = v - j;
        wet.position.push(x, WATER, z);
        wet.bake.push((shineAt(i, j) * (1 - a) + shineAt(i + 1, j) * a) * (1 - c) + (shineAt(i, j + 1) * (1 - a) + shineAt(i + 1, j + 1) * a) * c, glow);
        wet.motion.push(...WaterPark.motion(p, x, z));
        wet.bed.push(bed);
        return wet.bed.length - 1;
      };
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const c = j * N + i;
          if (p.solid[c] || p.own && p.own[c]) continue;
          const x = x0 + i * CELL, z = z0 + j * CELL, X = x + CELL, Z = z + CELL, y = p.floor[c], h = p.roof[c];
          // What a floor or a pillar of a large hall covers is left out.
          const covered = level => G && p.arch[c] < 0 && [[.6, .6], [.02, .02], [.02, 1.18], [1.18, .02], [1.18, 1.18]].every(([a, e]) => GreatHalls.inside(G, x + a, level, z + e));
          const custom = p.rounds.some(round => Math.abs(i - round.i) <= round.reach && Math.abs(j - round.j) <= round.reach);
          const sloped = p.sloped && p.sloped[c], dip = (u, v) => sloped ? WaterPark.beach(WaterPark.downAt(p, u, v)) : y;
          const glow = p.sky || p.arch[c] >= 0 || !p.even ? 0 : h;
          const own = p.arch[c] < 0 ? p : null;
          dress(b, own, 'floor');
          if (!custom && !covered(y + .04)) b.face(b.vertex(x, dip(x, z), z, 0, 1, 0, x, z, glow), b.vertex(x, dip(x, Z), Z, 0, 1, 0, x, Z, glow),
            b.vertex(X, dip(X, Z), Z, 0, 1, 0, X, Z, glow), b.vertex(X, dip(X, z), z, 0, 1, 0, X, z, glow));
          dress(b, own, 'roof');
          if (p.arch[c] < 0 && !covered(h - .04)) b.face(b.vertex(x, h, z, 0, -1, 0, x, z), b.vertex(X, h, z, 0, -1, 0, X, z),
            b.vertex(X, h, Z, 0, -1, 0, X, Z), b.vertex(x, h, Z, 0, -1, 0, x, Z));
          dress(b, own, 'wall');
          for (const [dx, dz] of SIDES) {
            const mx = x + CELL * (.5 + dx), mz = z + CELL * (.5 + dz);
            const other = planAt(mx, mz), o = cellIn(other, mx, mz);
            // The two ends of the shared edge, left to right seen from inside this cell.
            const ends = dx === 1 ? [X, z, X, Z] : dx === -1 ? [x, Z, x, z] : dz === 1 ? [X, Z, x, Z] : [x, z, X, z];
            const bored = p.bores.some(bore => bore.c === c && bore.dx === dx && bore.dz === dz);
            if (sloped) {
              const top = other.solid[o] ? h : other.floor[o];
              if (!other.solid[o] && other.sloped?.[o]) continue;
              const low0 = dip(ends[0], ends[1]), low1 = dip(ends[2], ends[3]);
              if (top > Math.min(low0, low1) + .01) slopedWall(b, ...ends, low0, low1, top, -dx, -dz);
            } else if (other.solid[o]) wall(b, ...ends, bored ? CELL : y, h, -dx, -dz);
            else {
              if (other.floor[o] > y) wall(b, ...ends, y, other.floor[o], -dx, -dz);
              if (other.roof[o] < h) wall(b, ...ends, other.roof[o], h, -dx, -dz);
            }
          }
          if (p.wet && !custom && (sloped || y < WATER)) {
            const fine = sloped ? 4 : 3, n = wet.bed.length;
            for (let a = 0; a <= fine; a++) for (let e = 0; e <= fine; e++) {
              const u = x + CELL * a / fine, v = z + CELL * e / fine;
              lively(u, v, glow, sloped ? dip(u, v) : -9);
              if (a && e) {
                const q = n + a * (fine + 1) + e, o = q - fine - 1;
                wet.index.push(o - 1, o, q, o - 1, q, q - 1);
              }
            }
          } else if (y < WATER && !custom && !(G && G.whirl) && !covered(WATER)) {
            const n = wet.position.length / 3;
            for (const [u, v] of [[x, z], [x, Z], [X, Z], [X, z]]) surface(u, WATER, v, glow);
            wet.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
          }
          if (!p.sky && !G && i % 4 === 2 && j % 4 === 2) {
            const lit = p.lit[(j >> 2) * 4 + (i >> 2)], dim = strayAt(x + .6, z + .6);
            const rim = [.30, .34, .34].map((value, k) => lit ? value * (.4 * dim[k] + .6 * p.tone[k]) : value * .5 * dim[k]);
            const face = [1.75, 1.75, 1.68].map((value, k) => lit ? value * p.tone[k] * (.5 + .5 * lit) : value * .16 * dim[k]);
            for (const [half, drop, tone] of [[.56, .012, rim], [.5, .02, face]]) {
              const n = light.position.length / 3, mx = x + .6, mz = z + .6, ly = h - drop;
              light.position.push(mx - half, ly, mz - half, mx + half, ly, mz - half, mx + half, ly, mz + half, mx - half, ly, mz + half);
              for (let k = 0; k < 4; k++) light.color.push(...tone);
              light.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
            }
          }
          if ((i & 3) === 3) yield;
        }
        yield;
      }
      dress(b, null);
      for (const arch of p.arches) { addArch(b, arch); yield; }
      if (p.anchor) yield* GreatHalls.build(G, b, (x, y, z) => air(x, y, z, true), light, halo);
      const funnel = p.anchor && G.whirl ? { position: [], normal: [], spot: [], tint: [], index: [] } : null;
      if (funnel) {
        // Closer rings towards the middle. The light is taken at a few places and spread over the rest.
        const RINGS = 72, PARTS = 144, R = G.whirl.r + .04, lit = [];
        for (let i = 0; i <= 8; i++) for (let k = 0; k < 24; k++) {
          const r = R * (i / 8) * .97, a = k / 24 * Math.PI * 2, x = G.x + Math.cos(a) * r, z = G.z + Math.sin(a) * r;
          const strength = lightAt(x, GreatHalls.level(G, x, z) + .1, z, 0, 1, 0), hold = Math.min(1, 1.5 / (strength || 1)), stray = strayAt(x, z);
          lit.push(hue.map((value, n) => value * hold + stray[n] * .16));
          if (k % 6 === 5) yield;
        }
        for (let i = 0; i <= RINGS; i++) for (let k = 0; k <= PARTS; k++) {
          const r = R * (i / RINGS) ** 1.5, a = k / PARTS * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = G.x + c * r, z = G.z + s * r, h = .02;
          const high = d => GreatHalls.level(G, G.x + d, G.z), slope = (high(r + h) - high(Math.max(0, r - h))) / (r > h ? 2 * h : h + r), l = Math.hypot(slope, 1);
          funnel.position.push(x, high(r), z);
          funnel.normal.push(-c * slope / l, 1 / l, -s * slope / l);
          funnel.spot.push(c * r, s * r);
          const u = Math.min(7.999, r / R * 8), v = k / PARTS * 24, i0 = Math.floor(u), k0 = Math.floor(v), fu = u - i0, fv = v - k0, take = (i, k) => lit[i * 24 + k % 24];
          for (let n = 0; n < 3; n++) funnel.tint.push((take(i0, k0)[n] * (1 - fv) + take(i0, k0 + 1)[n] * fv) * (1 - fu) + (take(i0 + 1, k0)[n] * (1 - fv) + take(i0 + 1, k0 + 1)[n] * fv) * fu);
          if (i && k) { const q = i * (PARTS + 1) + k, o = q - PARTS - 1; funnel.index.push(o - 1, o, q, o - 1, q, q - 1); }
          if (k === PARTS && i % 3 === 0) yield;
        }
      }
      for (const post of p.columns) { tube(b, post.x, post.z, post.r, post.low, post.high, false, 20); yield; }

      const part = new THREE.Group(), beams = { position: [], normal: [], uv: [], tone: [], index: [] };
      // Every block of a large hall has the windows in its own walls.
      const shown = G && G.sun ? { water: p.water, sun: Object.assign({}, G.sun, { at: G.sun.at.filter(([x, , z]) => planAt(x, z) === p) }) } : p;
      PoolHalls.panes(shown, light);
      if (shown.sun && shown.sun.at) PoolHalls.beams(shown, beams);
      if (p.anchor && G.beam) {
        const { r, y, tone } = G.beam, tall = y - p.water, shell = new THREE.CylinderGeometry(r, r * 1.12, tall, 64, 1, true);
        shell.setAttribute('tone', new THREE.Float32BufferAttribute(Array.from({ length: shell.attributes.position.count * 3 }, (_, k) => tone[k % 3]), 3));
        const beam = new THREE.Mesh(shell, beamMaterial);
        beam.position.set(G.x, (y + p.water) / 2, G.z);
        beam.renderOrder = 3;
        part.add(beam);
      }
      if (p.ring) {
        yield* PoolHalls.bendMesh(p, b, light);
        const n = wet.position.length / 3, parts = 96, { x, z } = p.ring;
        for (let k = 0; k <= parts; k++) for (let i = 0; i <= 3; i++) {
          const a = k / parts * Math.PI * 2, r = PoolHalls.RING.inner + (PoolHalls.RING.outer - PoolHalls.RING.inner) * i / 3 + PoolHalls.sway(a);
          surface(x + Math.cos(a) * r, WATER, z + Math.sin(a) * r, 0);
          if (k && i) {
            const q = n + k * 4 + i, o = q - 4;
            wet.index.push(o - 1, q - 1, q, o - 1, q, o);
          }
        }
        yield;
      }
      for (const { x, z, half, rings, use } of p.rounds) {
        const parts = use === 'atrium' || use === 'spiral' ? 72 : use === 'eddy' ? 56 : 40, outer = rings[0][0], low = rings[rings.length - 1];
        const square = (c, s) => half / Math.max(Math.abs(c), Math.abs(s));
        for (let k = 0; k < 3; k++) {
          flat(b, x, z, (c, s) => outer + (square(c, s) - outer) * k / 3, (c, s) => outer + (square(c, s) - outer) * (k + 1) / 3, 0, parts);
          yield;
        }
        if (use === 'spiral') yield* PoolHalls.spiralMesh(p, b, p.rounds[0]);
        else for (let k = 0; k < rings.length; k++) {
          const [r, y] = rings[k];
          tube(b, x, z, r, y, k ? rings[k - 1][1] : 0, true, parts);
          yield;
          flat(b, x, z, k + 1 < rings.length ? rings[k + 1][0] : r / 2, r, y, parts);
          yield;
        }
        if (use !== 'spiral') flat(b, x, z, 0, low[0] / 2, low[1], parts);
        const n = wet.position.length / 3;
        if (use !== 'atrium' && use !== 'spiral') {
          const count = use === 'eddy' ? 16 : 8, glow = p.roof[cellIn(p, x, z)];
          for (let ring = 0; ring <= count; ring++) for (let k = 0; k <= parts; k++) {
            const a = k / parts * Math.PI * 2, r = outer * (ring / count) ** 1.3;
            lively(x + Math.cos(a) * r, z + Math.sin(a) * r, glow, -9);
            if (ring && k) {
              const q = n + ring * (parts + 1) + k, o = q - parts - 1;
              wet.index.push(o - 1, o, q, o - 1, q, q - 1);
            }
          }
          yield;
          continue;
        }
        for (let ring = 0; ring <= 4; ring++) for (let k = 0; k <= parts; k++) {
          const a = k / parts * Math.PI * 2, r = outer * ring / 4;
          surface(x + Math.cos(a) * r, p.water, z + Math.sin(a) * r, 0);
          if (ring && k) {
            const q = n + ring * (parts + 1) + k, o = q - parts - 1;
            wet.index.push(o - 1, o, q, o - 1, q, q - 1);
          }
        }
        yield;
        const m = light.position.length / 3;
        const { sky } = p, bright = [2.1, 2.12, 2.05].map((value, k) => value * sky.shine * sky.tone[k]), edge = [.34, .39, .39].map((value, k) => value * (.2 + .8 * Math.min(1, sky.shine)) * sky.tone[k]);
        light.position.push(x, sky.y, z);
        light.color.push(...bright);
        for (let k = 0; k <= 48; k++) {
          const a = k / 48 * Math.PI * 2;
          for (const [r, y, tone] of [[sky.r, sky.y, 1], [sky.r, sky.y, 0], [sky.r + .14, sky.y - .02, 0]]) {
            light.position.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
            light.color.push(...(tone ? bright : edge));
          }
          if (k) {
            const q = m + 1 + k * 3, o = q - 3;
            light.index.push(m, o, q, o + 1, o + 2, q + 1, q + 1, o + 2, q + 2);
          }
        }
        if (p.sun) continue;
        const tall = sky.y - p.water, shell = new THREE.CylinderGeometry(sky.r, sky.r * (1 + tall * .024), tall, 48, 1, true), count = shell.attributes.position.count;
        shell.setAttribute('tone', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, k) => [.80, .93, .90][k % 3] * sky.tone[k % 3] * sky.shine), 3));
        const beam = new THREE.Mesh(shell, beamMaterial);
        beam.position.set(x, (sky.y + p.water) / 2, z);
        beam.renderOrder = 3;
        part.add(beam);
      }
      yield;

      const mesh = (from, sizes, material) => {
        const geometry = new THREE.BufferGeometry();
        for (const [name, size] of sizes) geometry.setAttribute(name, new THREE.Float32BufferAttribute(from[name], size));
        geometry.setIndex(from.index);
        geometry.computeBoundingSphere();
        const result = new THREE.Mesh(geometry, material);
        result.matrixAutoUpdate = false;
        part.add(result);
        return result;
      };
      const kit = part.userData.kit = takeKit(p);
      mesh(b, [['position', 3], ['normal', 3], ['tile', 2], ['bake', 4], ['tint', 3], ['stray', 3], ['glazed', 3]], kit ? kit.tiles : tiles);
      if (halo.index.length) mesh(halo, [['position', 3], ['corner', 3], ['tone', 3]], halos).renderOrder = 4;
      if (beams.index.length) mesh(beams, [['position', 3], ['normal', 3], ['uv', 2], ['tone', 3]], beamMaterial).renderOrder = 3;
      if (light.index.length) mesh(light, [['position', 3], ['color', 3]], panelMaterial);
      if (funnel) mesh(funnel, [['position', 3], ['normal', 3], ['spot', 2], ['tint', 3]], churn).layers.set(1);
      part.userData.plan = p;
      part.userData.materials = [];
      if (p.wet && wet.index.length) {
        const own = park.take('water'), result = mesh(wet, [['position', 3], ['bake', 2], ['motion', 4], ['bed', 1]], own);
        result.renderOrder = 2;
        result.geometry.boundingSphere.radius += 1;
        result.layers.set(1);
        part.userData.materials.push(own);
      } else if (wet.index.length) {
        mesh(wet, [['position', 3], ['bake', 2], ['tint', 3]], kit ? kit.water : water).renderOrder = 2;
        part.children[part.children.length - 1].layers.set(1);
      }
      yield;
      yield* fitProps(p, part);
      return part;
    }

    // ---- Streaming --------------------------------------------------------------
    function drop(key) {
      const part = built.get(key);
      built.delete(key);
      group.remove(part);
      discard(part);
    }
    function discard(part) {
      part.traverse(item => { if (item.geometry) item.geometry.dispose(); });
      for (const item of part.userData.lids) item.lid = null;
      if (part.userData.kit) spare.push(part.userData.kit);
      part.userData.materials.forEach(park.give);
    }

    function blocksOf(cx, cz) {
      const spot = greatHalls.at(cx, cz);
      return spot ? [[spot.cx, spot.cz], [spot.cx + 1, spot.cz], [spot.cx, spot.cz + 1], [spot.cx + 1, spot.cz + 1]] : [[cx, cz]];
    }

    function focus(x, z) {
      const cx = Math.floor(x / SPAN), cz = Math.floor(z / SPAN);
      // Re-sort only when the player has moved about a third of a hall.
      const mark = Math.floor(x / 6) + ',' + Math.floor(z / 6);
      if (center === mark) return;
      center = mark;
      const away = key => { const [a, b] = key.split(',').map(Number); return Math.max(Math.abs(a - cx), Math.abs(b - cz)); };
      for (const key of [...built.keys()]) if (away(key) > VIEW + 1) drop(key);
      if (job && away(job.key) > VIEW + 1) job = null;
      if (plans.size > 260) {
        for (const key of [...plans.keys()]) if (away(key) > VIEW + 3) plans.delete(key);
        // A hall is kept for as long as one of its blocks is.
        const used = new Set([...plans.values()].map(p => p.great));
        for (const [key, G] of halls) if (!used.has(G)) halls.delete(key);
      }
      held = null;
      queue = [];
      const wanted = new Map();
      for (let j = -VIEW; j <= VIEW; j++) for (let i = -VIEW; i <= VIEW; i++) {
        if (Math.abs(i) + Math.abs(j) > VIEW + 1) continue;
        const far = Math.hypot((cx + i + .5) * SPAN - x, (cz + j + .5) * SPAN - z);
        // A large hall is only complete with all of its blocks.
        for (const [a, b] of blocksOf(cx + i, cz + j)) {
          const key = a + ',' + b;
          if (built.has(key) || job?.key === key) continue;
          wanted.set(key, { cx: a, cz: b, key, far: Math.min(far, wanted.get(key)?.far ?? Infinity) });
        }
      }
      queue = [...wanted.values()];
      queue.sort((a, b) => b.far - a.far);
    }

    function work(budget) {
      const until = performance.now() + budget;
      while (job || queue.length) {
        if (!job) {
          const next = queue.pop();
          job = { key: next.key, steps: build(plan(next.cx, next.cz)) };
        }
        const step = job.steps.next();
        if (step.done) {
          built.set(job.key, step.value);
          group.add(step.value);
          step.value.updateMatrixWorld(true);
          job = null;
        }
        if (performance.now() >= until) return;
      }
    }

    // ---- Halls that change behind one's back ------------------------------------
    // A whirlpool comes in place of a room nobody is looking at. It is laid out and built aside, in
    // a copy of the floor plan where it already exists, and takes the room's place in one go.
    // crowd: where the other players are and which way they look; told: the game's own notice.
    const company = { crowd: [], onRift: null, onGone: null, ordered: [] };
    const watched = (spot, far = 60) => company.crowd.some(other => {
      if (gapTo(spot, other) < 4) return true;
      const dx = (spot.cx + 1) * SPAN - other.x, dz = (spot.cz + 1) * SPAN - other.z, d = Math.hypot(dx, dz);
      return d < far && (-Math.sin(other.yaw) * dx - Math.cos(other.yaw) * dz) / d > .35;
    });
    const rift = { due: false, stage: null, wait: 0, ahead: new THREE.Vector3(), box: new THREE.Box3(), frustum: new THREE.Frustum(), m: new THREE.Matrix4(), wide: new THREE.Matrix4() };
    const coreOf = spot => [[spot.cx, spot.cz], [spot.cx + 1, spot.cz], [spot.cx, spot.cz + 1], [spot.cx + 1, spot.cz + 1]];
    const gapTo = (spot, pos) => Math.hypot(Math.max(spot.cx * SPAN - pos.x, 0, pos.x - (spot.cx + 2) * SPAN), Math.max(spot.cz * SPAN - pos.z, 0, pos.z - (spot.cz + 2) * SPAN));
    // Whether any of it could be in the picture, walls or not, or in its reflection in the water.
    function inView(spot, camera) {
      const { box, frustum, m, wide } = rift;
      camera.updateMatrixWorld();
      // A somewhat wider lens, for the next few turns of the head.
      wide.copy(camera.projectionMatrix);
      wide.elements[0] *= .72;
      wide.elements[5] *= .72;
      frustum.setFromProjectionMatrix(m.multiplyMatrices(wide, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()));
      box.min.set(spot.cx * SPAN - 1.5, -20, spot.cz * SPAN - 1.5);
      box.max.set((spot.cx + 2) * SPAN + 1.5, 20, (spot.cz + 2) * SPAN + 1.5);
      return frustum.intersectsBox(box);
    }
    function givesWay(spot, pos) {
      if (gapTo(spot, pos) < 4) return false;
      const core = coreOf(spot), large = core.map(([a, b]) => greatHalls.at(a, b));
      // Either ordinary rooms only, or exactly one great hall.
      if (large.some(other => other !== large[0]) || large[0] && (large[0].kind === 'whirlpool' || large[0].cx !== spot.cx || large[0].cz !== spot.cz)) return false;
      if (core.some(([a, b]) => !a && !b || landing && a === landing.cx && b === landing.cz)) return false;
      // Flooded passages belong to both rooms they join.
      return !core.some(([a, b]) => kindOf(a, b) === 'hall' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => !core.some(([c, d]) => c === a + i && d === b + j) && kindOf(a + i, b + j) === 'hall'));
    }
    // The nearest room out of view, those straight behind first.
    function weakSpot(pos, camera, forced) {
      const cx = Math.floor(pos.x / SPAN), cz = Math.floor(pos.z / SPAN), { ahead } = rift;
      let best = null, least = Infinity;
      if (camera) camera.getWorldDirection(ahead);
      for (let j = -3; j <= 2; j++) for (let i = -3; i <= 2; i++) {
        const spot = { cx: cx + i, cz: cz + j, kind: 'whirlpool' }, dx = (spot.cx + 1) * SPAN - pos.x, dz = (spot.cz + 1) * SPAN - pos.z, far = Math.hypot(dx, dz);
        const cost = far + (camera ? 16 * (dx * ahead.x + dz * ahead.z) / (far || 1) : 0);
        if (cost >= least || !givesWay(spot, pos) || !forced && inView(spot, camera) || company.crowd.length && watched(spot, forced ? 0 : 60)) continue;
        least = cost;
        best = spot;
      }
      return best;
    }
    function prepare(spot) {
      const core = coreOf(spot);
      // The passages to the rooms around it stay what they are.
      for (let k = 0; k < 2; k++) for (const [a, b, west] of [[spot.cx, spot.cz + k, true], [spot.cx + 2, spot.cz + k, true], [spot.cx + k, spot.cz, false], [spot.cx + k, spot.cz + 2, false]]) pinned.set(a + ',' + b + west, openings(a, b, west));
      const stage = { spot, keys: core.map(block => block.join()), plans: new Map(plans), halls: new Map(halls), parts: [], left: core, steps: null, age: 0 };
      for (const key of stage.keys) stage.plans.delete(key);
      stage.halls.delete(stage.keys[0]);
      return stage;
    }
    function aside(stage, budget) {
      const until = performance.now() + budget, kept = [plans, halls], old = greatHalls.at(stage.spot.cx, stage.spot.cz);
      [plans, halls, held] = [stage.plans, stage.halls, null];
      greatHalls.cover(stage.spot, true);
      try {
        while (stage.parts.length < 4) {
          stage.steps ||= build(plan(...stage.left[stage.parts.length]));
          const step = stage.steps.next();
          if (step.done) { stage.parts.push(step.value); stage.steps = null; }
          if (performance.now() >= until) break;
        }
      } finally {
        greatHalls.cover(stage.spot, false);
        [plans, halls] = kept;
        held = null;
      }
      return old;
    }
    function takePlace(stage) {
      const { spot, keys, parts } = stage;
      for (const key of keys) {
        if (built.has(key)) drop(key);
        plans.set(key, stage.plans.get(key));
      }
      halls.set(keys[0], stage.halls.get(keys[0]));
      greatHalls.cover(spot, true);
      parts.forEach((part, k) => {
        built.set(keys[k], part);
        group.add(part);
        part.updateMatrixWorld(true);
      });
      queue = queue.filter(({ key }) => !keys.includes(key));
      if (job && keys.includes(job.key)) job = null;
      held = center = null;
      heard.push({ kind: 'maelstrom', x: (spot.cx + 1) * SPAN, z: (spot.cz + 1) * SPAN });
      if (!stage.ordered) company.onRift?.(spot.cx, spot.cz);
    }
    // One that has opened for another player opens here as well, whatever is in view.
    function order(cx, cz) {
      if (greatHalls.at(cx, cz)?.kind === 'whirlpool') return;
      if (!company.ordered.some(spot => spot.cx === cx && spot.cz === cz)) company.ordered.push({ cx, cz, kind: 'whirlpool' });
    }
    function follow(budget) {
      const spot = company.ordered[0];
      if (!rift.stage?.ordered) {
        abandon();
        const large = greatHalls.at(spot.cx, spot.cz);
        if (large && large.kind === 'whirlpool') { company.ordered.shift(); return; }
        rift.stage = prepare(spot);
        rift.stage.ordered = true;
      }
      const { stage } = rift;
      if (stage.parts.length < 4) { aside(stage, Math.max(budget, 6)); return; }
      takePlace(stage);
      rift.stage = null;
      company.ordered.shift();
    }
    function abandon() {
      if (rift.stage) rift.stage.parts.forEach(discard);
      rift.stage = null;
    }
    // Asks for a whirlpool as soon as there is a room for it.
    function stir() { rift.due = true; }
    // camera is left out while the rooms must stay as they are.
    function shift(dt, pos, camera, budget) {
      if (company.ordered.length) { follow(budget); return; }
      if (!rift.due || !camera) return;
      if (!rift.stage) {
        if ((rift.wait -= dt) > 0) return;
        const spot = weakSpot(pos, camera);
        if (!spot) { rift.wait = .5; return; }
        rift.stage = prepare(spot);
      }
      const { stage } = rift;
      stage.age += dt;
      if (gapTo(stage.spot, pos) < 4 || stage.age > 40) { abandon(); return; }
      if (stage.parts.length < 4) { if (!job && !queue.length) aside(stage, budget); return; }
      if (inView(stage.spot, camera) || watched(stage.spot)) return;
      takePlace(stage);
      rift.stage = null;
      rift.due = false;
    }
    // At once, seen or not.
    function conjure(pos) {
      abandon();
      const spot = weakSpot(pos, null, true);
      if (!spot) return false;
      const stage = prepare(spot);
      while (stage.parts.length < 4) aside(stage, 50);
      takePlace(stage);
      return true;
    }
    // The whirlpool whose water someone is in, and how far they are from its middle.
    function whirlAt(x, z) {
      const { great } = planAt(x, z);
      if (!great || !great.whirl) return null;
      const distance = Math.hypot(x - great.x, z - great.z);
      return distance < great.whirl.r && last.foot < -.3 ? { x: great.x, z: great.z, distance } : null;
    }

    function ready(x, z) {
      const cx = Math.floor(x / SPAN), cz = Math.floor(z / SPAN);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (blocksOf(cx + i, cz + j).some(block => !built.has(block.join()))) return false;
      return true;
    }

    function clear() {
      abandon();
      company.ordered.length = 0;
      rift.due = false;
      for (const key of [...built.keys()]) drop(key);
      pinned.clear();
      plans.clear();
      halls.clear();
      greatHalls.clear();
      gone.clear();
      queue = [];
      job = held = center = null;
      heard.length = 0;
      for (const ripple of shared.ripples.value) ripple.w = 0;
    }

    // ---- Play ---------------------------------------------------------------------
    // The nearest hall with deep water in the middle takes whoever comes down a slide.
    function findLanding() {
      for (let ring = 1; ring < 14; ring++) for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring || kindOf(i, j) !== 'basin') continue;
        if (plan(i, j).floor[8 * N + 8] === DEEP) return [i, j];
      }
      return [0, 0];
    }

    function enter(newSeed, below) {
      clear();
      landing = null;
      seed = newSeed | 0 || 1;
      group.visible = true;
      if (below) {
        const [cx, cz] = findLanding(), yaw = Math.floor(hash(cx, cz, 902) * 4) * Math.PI / 2;
        const x = (cx * N + 8.5) * CELL, z = (cz * N + 8.5) * CELL;
        landing = { cx, cz, yaw, chute: below !== 'dive', x: x + Math.sin(yaw) * 1.5, y: 3, z: z + Math.cos(yaw) * 1.5 };
        settle(x, z);
        focus(x, z);
        return landing;
      }
      // On the deck, looking across the first pool and through the arcade behind it.
      const spawn = { x: 6.5 * CELL, z: 14.45 * CELL, yaw: -.10 };
      last.x = spawn.x;
      last.z = spawn.z;
      last.foot = 0;
      focus(spawn.x, spawn.z);
      return spawn;
    }

    function leave() {
      clear();
      group.visible = false;
    }

    // In the well of a spiral stair the eye is below the rim, so its walls need their distance too.
    function keepOff(pos, r) {
      const from = ground(pos.x, pos.z);
      for (let k = 0; k < 12; k++) {
        const c = Math.cos(k * Math.PI / 6), s = Math.sin(k * Math.PI / 6), high = t => bottom(pos.x + c * t, pos.z + s * t) - from > CLIMB;
        if (!high(r)) continue;
        let low = 0, top = r;
        for (let i = 0; i < 6; i++) { const t = (low + top) / 2; if (high(t)) top = t; else low = t; }
        const back = Math.min(.09, r - low);
        pos.x -= c * back;
        pos.z -= s * back;
      }
    }

    function collide(pos, r) {
      // Too high to step up onto: hold the last footing and slide along the edge.
      if (Math.hypot(pos.x - last.x, pos.z - last.z) < 1.5) {
        const from = ground(last.x, last.z), reach = onLadder(last.x, last.z) ? 1.4 : CLIMB;
        const steep = (x, z) => ground(x, z) - from > reach && air(x, Math.max(.5, ground(x, z) + .1), z, false);
        if (steep(pos.x, pos.z)) {
          if (!steep(pos.x, last.z)) pos.z = last.z;
          else if (!steep(last.x, pos.z)) pos.x = last.x;
          else { pos.x = last.x; pos.z = last.z; }
        }
      }
      for (let pass = 0; pass < 2; pass++) {
        const gx = Math.floor(pos.x / CELL), gz = Math.floor(pos.z / CELL);
        for (let j = gz - 1; j <= gz + 1; j++) for (let i = gx - 1; i <= gx + 1; i++) {
          const p = planAt((i + .5) * CELL, (j + .5) * CELL);
          if (!p.solid[cellIn(p, (i + .5) * CELL, (j + .5) * CELL)]) continue;
          const nx = Math.max(i * CELL, Math.min(pos.x, (i + 1) * CELL)), nz = Math.max(j * CELL, Math.min(pos.z, (j + 1) * CELL));
          const dx = pos.x - nx, dz = pos.z - nz, d = Math.hypot(dx, dz);
          if (d >= r) continue;
          if (d > .0001) { pos.x = nx + dx / d * r; pos.z = nz + dz / d * r; }
          else { pos.x = last.x; pos.z = last.z; }
        }
        const around = planAt(pos.x, pos.z);
        for (let k = 0; k < 3 && around.own && around.own[cellIn(around, pos.x, pos.z)]; k++) {
          // Curved walls: back along the way the room widens.
          const g = PoolHalls.gap(around, pos.x, pos.z), h = .02;
          if (g >= r) break;
          const dx = PoolHalls.gap(around, pos.x + h, pos.z) - PoolHalls.gap(around, pos.x - h, pos.z), dz = PoolHalls.gap(around, pos.x, pos.z + h) - PoolHalls.gap(around, pos.x, pos.z - h), steep = Math.hypot(dx, dz);
          if (steep < .004) { pos.x = last.x; pos.z = last.z; break; }
          pos.x += dx / steep * (r - g + .001);
          pos.z += dz / steep * (r - g + .001);
        }
        for (const post of planAt(pos.x, pos.z).columns) {
          const dx = pos.x - post.x, dz = pos.z - post.z, d = Math.hypot(dx, dz) || .001;
          if (d < post.r + r) { pos.x = post.x + dx / d * (post.r + r); pos.z = post.z + dz / d * (post.r + r); }
        }
        pushOut(pos, r);
        const large = planAt(pos.x, pos.z);
        if (large.great && large.arch[cellIn(large, pos.x, pos.z)] < 0) GreatHalls.push(large.great, pos, r, last.foot, CLIMB);
      }
      if (planAt(pos.x, pos.z).kind === 'spiral') keepOff(pos, r);
      const foot = ground(pos.x, pos.z);
      last.x = pos.x;
      last.z = pos.z;
      last.foot = foot;
    }

    // First surface along a ray: the building, then anything standing or floating in it.
    function trace(origin, direction, range) {
      const hit = traceHall(origin, direction, range);
      // The grid is solid behind the opening of a slide; what counts there is the tube.
      if (hit && !hit.water) {
        const x = origin.x + direction.x * hit.distance, y = origin.y + direction.y * hit.distance, z = origin.z + direction.z * hit.distance;
        for (const item of furnish(planAt(x, z))) {
          if (item.model.ride !== 'tube') continue;
          const [u, v] = local(item, x, z);
          if (v < .15 && Math.hypot(u, y - .6) < .5) return traceProps(origin, direction, Math.min(range, hit.distance + 2.5));
        }
      }
      return traceProps(origin, direction, hit ? hit.distance : range) || hit;
    }

    // The slide someone stands in front of and faces, if any.
    function slideNear(x, z, yaw) {
      for (const item of furnish(planAt(x, z))) {
        const { ride } = item.model;
        if (!ride) continue;
        const [u, v] = local(item, x, z), facing = Math.cos(yaw - item.yaw);
        if (ride === 'track') {
          const { from } = item.model.track;
          if (from.y !== undefined) {
            // On an upper floor, with a direction of its own.
            if (Math.abs(u - from.u) < from.hu && v > from.v0 && v < from.v1 && Math.abs(last.foot - from.y) < .5 && Math.cos(yaw - item.yaw - from.yaw) > .4) return item;
            continue;
          }
          if (Math.abs(u - from.u) < from.hu && v > from.v0 && v < from.v1 && facing < -.5) return item;
        } else if (ride === 'tube' ? Math.abs(u) < .85 && v < 1.6 && facing > .5 : Math.abs(u) < .85 && v > -3.7 && v < -2.3 && facing < -.5) return item;
      }
      return null;
    }

    // The nearest drain with something below it, as { item, distance }.
    function denNear(x, z, range) {
      let best = null;
      for (let j = -1; j <= 1; j += 2) for (let i = -1; i <= 1; i += 2) {
        for (const item of furnish(planAt(x + i * range, z + j * range))) {
          const distance = item.den && item.lid ? Math.hypot(item.x - x, item.z - z) : range;
          if (distance < range && distance < (best?.distance ?? range)) best = { item, distance };
        }
      }
      return best;
    }

    // The open middle of a spiral stair, for someone in the water above it.
    function shaftNear(x, z) {
      const p = planAt(x, z), round = p.kind === 'spiral' && p.rounds[0];
      return round && Math.hypot(x - round.x, z - round.z) < PoolHalls.WELL.r - .2 && bottom(x, z) < p.water - 1.2 ? { x: round.x, z: round.z, water: p.water, bed: PoolHalls.WELL.bed } : null;
    }

    // Light and haze where someone stands: the kind of hall, its stray light, and what reaches the eye.
    function mood(x, y, z) {
      const p = planAt(x, z), stray = strayAt(x, z), sum = [0, 0, 0];
      for (const n of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
        lightAt(x, y, z, ...n);
        for (let k = 0; k < 3; k++) sum[k] += Math.min(1.5, hue[k]) * (n[1] ? .5 : .30);
      }
      // How close a red hall is, 0 to 1.
      let red = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (kindOf(p.cx + i, p.cz + j) === 'red') red = Math.max(red, 1 - Math.hypot((p.cx + i + .5) * SPAN - x, (p.cz + j + .5) * SPAN - z) / 34);
      }
      return { name: p.mood, kind: p.kind, stray, light: sum, red, density: p.great ? p.great.density : null };
    }

    // A doorway of the nearest hall that passes the test, looking in.
    function findHall(test) {
      for (let ring = 0; ring < 16; ring++) for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const p = plan(i, j);
        if (p.great && !p.anchor || !test(p, furnish(p))) continue;
        const slot = openings(i, j, true)[0];
        return { x: p.x0 + CELL / 2, z: p.z0 + (slot * 4 + 2.5) * CELL, yaw: -Math.PI / 2 };
      }
      return null;
    }

    // Something large sits in a few of the dark halls. It turns to whoever comes in,
    // and is not there any more once they have looked at it and then away.
    const sight = new THREE.Vector3();
    function watch(dt, camera) {
      for (const [key, part] of built) {
        const duck = part.userData.lids.find(item => item.apart);
        if (!duck) continue;
        const { x, z } = camera.position, d = Math.hypot(duck.x - x, duck.z - z);
        duck.lid.position.y = duck.y + Math.sin(shared.time.value * .7) * .025;
        duck.lid.rotation.z = Math.sin(shared.time.value * .53) * .02;
        sight.set(duck.x, .9, duck.z).project(camera);
        const wide = 1 + 1.9 / Math.max(1, d), ahead = sight.z < 1;
        const inFrame = ahead && Math.abs(sight.x) < wide && Math.abs(sight.y) < wide + .3;
        if (inFrame && d < 26 && sees(x, camera.position.y, z, duck.x, 2, duck.z, d - 1.5)) {
          if (Math.abs(sight.x) < .9) duck.seen += dt;
          duck.away = 0;
          continue;
        }
        if (inFrame) continue;
        duck.away += dt;
        if (duck.seen < .6) {
          duck.yaw = duck.lid.rotation.y = Math.atan2(x - duck.x, z - duck.z);
          duck.cos = Math.cos(duck.yaw);
          duck.sin = Math.sin(duck.yaw);
        } else if (duck.away > .5) {
          takeAway(key, part, duck);
          company.onGone?.(key);
        }
      }
    }
    function takeAway(key, part, duck) {
      gone.add(key);
      duck.lid.visible = false;
      part.userData.lids.splice(part.userData.lids.indexOf(duck), 1);
      part.userData.props.splice(part.userData.props.indexOf(duck.lid), 1);
      part.userData.plan.props.splice(part.userData.plan.props.indexOf(duck), 1);
      ripple(duck.x, duck.z, 1.2);
      ripple(duck.x + .8, duck.z + .5, .8);
    }
    function vanish(key) {
      const part = built.get(key), duck = part && part.userData.lids.find(item => item.apart);
      if (duck) takeAway(key, part, duck);
      else if (!gone.has(key)) {
        gone.add(key);
        // Laid out already, but not built: once more without it.
        const old = plans.get(key), items = old && old.props;
        if (items) for (let k = items.length - 1; k >= 0; k--) if (items[k].apart) items.splice(k, 1);
      }
    }
    // What floats near a spot, as { id, float }; the id is the same for every player.
    function afloatNear(x, z, range) {
      const found = [];
      for (const [key, part] of built) {
        if (Math.max(Math.abs(part.userData.x - x), Math.abs(part.userData.z - z)) > range + part.userData.wide + SPAN) continue;
        part.userData.floats.forEach((float, k) => { if (Math.hypot(float.position.x - x, float.position.z - z) < range) found.push({ id: key + ':' + k, float }); });
      }
      return found;
    }
    function floatOf(id) {
      const at = String(id).lastIndexOf(':'), part = built.get(String(id).slice(0, at));
      return part ? part.userData.floats[Number(String(id).slice(at + 1))] || null : null;
    }

    // Whether water runs all the way from one spot to another.
    function swims(x0, z0, x1, z1) {
      const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .3) || 1;
      for (let k = 0; k <= steps; k++) if (!pool(x0 + (x1 - x0) * k / steps, z0 + (z1 - z0) * k / steps)) return false;
      return true;
    }

    // Opens the floor under a drain; without one, closes it again.
    function openDrain(item, half) {
      if (item) shared.openDrain.value.set(item.x, item.y, item.z, half); else shared.openDrain.value.w = 0;
    }

    // Takes over the footing after a ride has moved the player.
    // height: for someone set down on an upper floor.
    function settle(x, z, height) {
      last.x = x;
      last.z = z;
      last.foot = height ?? -Infinity;
      last.foot = ground(x, z);
      return last.foot;
    }

    function traceHall(origin, direction, range) {
      const at = t => [origin.x + direction.x * t, origin.y + direction.y * t, origin.z + direction.z * t];
      const step = .07;
      for (let t = step; t < range; t += step) {
        const [x, y, z] = at(t);
        const { water: pond, great } = planAt(x, z), top = y < pond + .6 ? level(x, z) : pond, over = great && great.whirl ? origin.y > level(origin.x, origin.z) : origin.y > top, splash = y < top && over && top - bottom(x, z) > .01 && (top !== pond || pool(x, z) > 0);
        if (!splash && air(x, y, z, true)) continue;
        if (splash) {
          const hit = great && great.whirl ? t : Math.min(t, (top - origin.y) / direction.y);
          return { distance: hit, normal: new THREE.Vector3(0, 1, 0), water: true };
        }
        let low = t - step, high = t;
        for (let k = 0; k < 9; k++) {
          const mid = (low + high) / 2;
          if (air(...at(mid), true)) low = mid; else high = mid;
        }
        const [px, py, pz] = at(low), e = .03, free = (a, b, c) => air(px + a, py + b, pz + c, true) ? 1 : 0;
        const normal = new THREE.Vector3(free(e, 0, 0) - free(-e, 0, 0), free(0, e, 0) - free(0, -e, 0), free(0, 0, e) - free(0, 0, -e));
        const post = planAt(px, pz).columns.find(c => Math.hypot(px - c.x, pz - c.z) < c.r + .03);
        if (post) normal.set(px - post.x, 0, pz - post.z);
        if (normal.lengthSq() < .001) normal.copy(direction).negate();
        return { distance: low, normal: normal.normalize(), water: false };
      }
      return null;
    }

    function ripple(x, z, strength) {
      shared.ripples.value[nextRipple++ % 8].set(x, z, shared.time.value, strength);
    }

    // ---- Mirror -------------------------------------------------------
    // In a large hall the water shows the hall: it is drawn a second time, upside down, from as
    // far below the surface as the camera is above it. Water is on a layer of its own, which
    // that picture leaves out.
    const mirror = { hall: null, amount: 0, target: null, camera: new THREE.PerspectiveCamera(), size: new THREE.Vector2(), at: new THREE.Vector3(), to: new THREE.Vector3(), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4() };
    function reflect(renderer, scene, camera) {
      const { target: old, camera: eye, at, to, plane, clip, q } = mirror;
      if (!group.visible || !mirror.amount) return;
      camera.updateMatrixWorld();
      at.setFromMatrixPosition(camera.matrixWorld);
      if (at.y < WATER + .05) return;
      renderer.getDrawingBufferSize(mirror.size);
      const k = Math.min(.5, 960 / mirror.size.x), w = Math.max(2, Math.round(mirror.size.x * k)), h = Math.max(2, Math.round(mirror.size.y * k));
      const target = old || (mirror.target = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat }));
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      shared.mirrorMap.value = target.texture;
      const turn = camera.matrixWorld.elements;
      eye.position.set(at.x, 2 * WATER - at.y, at.z);
      eye.up.set(turn[4], -turn[5], turn[6]);
      eye.lookAt(to.set(eye.position.x - turn[8], eye.position.y + turn[9], eye.position.z - turn[10]));
      eye.far = camera.far;
      eye.updateMatrixWorld();
      eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
      eye.projectionMatrix.copy(camera.projectionMatrix);
      shared.mirrorAt.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
      // Everything below the surface is cut off by the near plane (Lengyel, oblique clipping).
      plane.setComponents(0, 1, 0, -WATER).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const m = eye.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + m[8]) / m[0], (Math.sign(clip.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      m[2] = clip.x; m[6] = clip.y; m[10] = clip.z + 1; m[14] = clip.w;
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate, clears = renderer.autoClear;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, eye);
      renderer.setRenderTarget(before);
      renderer.shadowMap.autoUpdate = shadows;
      renderer.autoClear = clears;
    }
    function polish(dt, pos) {
      const { great } = planAt(pos.x, pos.z);
      if (great && !mirror.amount) mirror.hall = great;
      const wanted = great && !great.whirl && great === mirror.hall && pos.y > WATER + .05 ? 1 : 0;
      mirror.amount = Math.min(1, Math.max(0, mirror.amount + (wanted ? 1 : -1) * dt * 3));
      for (const { userData: { kit, plan } } of built.values()) if (kit) kit.own.mirrorOn.value = plan.great && plan.great === mirror.hall ? mirror.amount : 0;
    }

    function update(dt, pos, budget, camera) {
      shared.time.value += dt;
      focus(pos.x, pos.z);
      work(budget);
      shift(dt, pos, camera, budget);
      polish(dt, pos);
      const time = shared.time.value;
      if (warming && ++frames > 3) {
        group.remove(warming);
        warming.children[0].geometry.dispose();
        for (const { material } of warming.children) park.give(material);
        group.remove(primer);
        primer.geometry.dispose();
        primer = null;
        warming = null;
      }
      for (const part of built.values()) {
        const { floats, props: fitted, x, z, plan: p } = part.userData;
        if (p.wet) {
          park.animate(p, part, time);
          park.events(p, time - dt, time, (kind, x, z) => {
            heard.push({ kind, x, z });
            if (kind === 'dump') ripple(x, z, 1.6);
          });
        }
        // Small things are lost in the haze long before the halls are.
        const near = Math.max(Math.abs(x - pos.x), Math.abs(z - pos.z)) < 30 + part.userData.wide;
        for (const item of fitted) item.visible = near;
        for (const float of floats) if (float.visible = near) drift(float, floats, dt, time, pos);
      }
    }

    function drift(float, others, dt, time, pos) {
      const data = float.userData, at = float.position;
      const push = (x, z, room, force) => {
        const dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz) || 1;
        if (d >= room) return;
        data.vx += dx / d * dt * force;
        data.vz += dz / d * dt * force;
        data.spin += (data.phase > 3 ? 1 : -1) * dt * .8;
      };
      if (pool(pos.x, pos.z) > 0) push(pos.x, pos.z, data.r + .33, 3 * data.light);
      for (const other of company.crowd) if (pool(other.x, other.z) > 0) push(other.x, other.z, data.r + .33, 3 * data.light);
      for (const other of others) if (other !== float) push(other.position.x, other.position.z, data.r + other.userData.r, 1.2);
      const [u, v] = flow(at.x, at.z);
      if (u || v) {
        const { great } = planAt(at.x, at.z), eddy = great && great.whirl, follow = 1 - Math.exp(-dt * (eddy ? 3.2 : 1.4));
        data.vx += (u - data.vx) * follow;
        data.vz += (v - data.vz) * follow;
      }
      // What the whirlpool has swallowed comes up again at its edge.
      const { great } = planAt(at.x, at.z);
      if (great && great.whirl && Math.hypot(at.x - great.x, at.z - great.z) < 1.1) {
        const a = Math.random() * Math.PI * 2, r = great.whirl.r - 3;
        at.x = great.x + Math.cos(a) * r;
        at.z = great.z + Math.sin(a) * r;
        data.vx = data.vz = 0;
        data.under = 1.4;
      }
      data.under = Math.max(0, (data.under || 0) - dt * .8);
      const drag = Math.exp(-dt * .7);
      data.vx = data.vx * drag + Math.sin(time * .11 + data.phase) * dt * .012;
      data.vz = data.vz * drag + Math.cos(time * .13 + data.phase) * dt * .012;
      data.spin *= Math.exp(-dt * .4);
      if (afloat(at.x + data.vx * dt, at.z, data.r)) at.x += data.vx * dt; else data.vx *= -.5;
      if (afloat(at.x, at.z + data.vz * dt, data.r)) at.z += data.vz * dt; else data.vz *= -.5;
      data.rock *= Math.exp(-dt * 1.1);
      const high = level(at.x, at.z), rock = .025 + data.rock;
      // Afloat on a wave: lie along its slope.
      const tipX = Math.max(-.4, Math.min(.4, (level(at.x, at.z + .3) - high) / -.3)), tipZ = Math.max(-.4, Math.min(.4, (level(at.x + .3, at.z) - high) / .3));
      at.y = high + Math.sin(time * 1.3 + data.phase) * .008 - data.under;
      float.rotation.set(Math.sin(time * (1.1 + data.rock * 9) + data.phase) * rock + tipX, float.rotation.y + data.spin * dt, Math.cos(time * .9 + data.phase) * rock + tipZ, 'XZY');
    }

    // A round striking something afloat sends it on its way.
    function strike(float, direction) {
      const data = float.userData;
      data.vx += direction.x * .7 * data.light;
      data.vz += direction.z * .7 * data.light;
      data.spin += (data.phase > 3 ? 1 : -1) * .5;
      data.rock = .14;
      ripple(float.position.x, float.position.z, .8);
    }

    group.visible = false;
    return {
      // The floor for somebody else's feet at height, without moving this player's footing.
      footing(x, z, height) { const own = last.foot; last.foot = height; try { return ready(x, z) ? ground(x, z) : height; } finally { last.foot = own; } },
      group, enter, leave, update, reflect, ready, ground, depth, collide, trace, strike, ripple, slideNear, settle,
      denNear, shaftNear, whirlAt, stir, conjure, order, vanish, afloatNear, floatOf, findHall,
      set crowd(list) { company.crowd = list; }, set onRift(call) { company.onRift = call; }, set onGone(call) { company.onGone = call; },
      get clock() { return shared.time.value; }, set clock(time) { shared.time.value = time; }, mood, watch, swims, openDrain, bottom, level, flow, drench, roar, heard,
      waterLevel: WATER, get pending() { return queue.length + (job ? 1 : 0); }
    };
  }

  // The tiles, the water and the light in it are used by other places as well.
  window.Poolrooms = { create, materials: { tile: tileMaterial, water: waterMaterial, caustic: causticTexture } };
})();
