// Round openings in the carpet with a shaft that fades to black.
// The floor is cut in its fragment shader, so any chunk can hold an opening.
(function () {
  'use strict';

  var MAX = 3;
  var SHAFT = 88;
  var STOREY = 3.65;
  var spots = { value: null };

  var FRAY = [
    'uniform vec3 holeSpots[' + MAX + '];',
    'varying vec2 vHoleXZ;',
    'float holeEdge(vec3 spot) {',
    '  vec2 d = vHoleXZ - spot.xy;',
    '  float a = atan(d.y, d.x);',
    '  float fray = .007 * sin(a * 23.) + .005 * sin(a * 57. + 1.3) + .003 * sin(a * 131.);',
    '  return length(d) - spot.z + .015 - fray * step(.3, spot.z);',
    '}'
  ].join('\n');

  // Cuts the openings out of a floor material. Worn adds a dark, trodden edge.
  function cut(THREE, material, worn) {
    if (!spots.value) {
      spots.value = [];
      for (var i = 0; i < MAX; i++) spots.value.push(new THREE.Vector3(0, 0, 0));
    }
    material.onBeforeCompile = function (shader) {
      shader.uniforms.holeSpots = spots;
      shader.vertexShader = 'varying vec2 vHoleXZ;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vHoleXZ = (modelMatrix * vec4(transformed, 1.)).xz;');
      shader.fragmentShader = FRAY + '\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n' +
        'for (int i = 0; i < ' + MAX + '; i++) {\n' +
        '  if (holeSpots[i].z <= 0.) continue;\n' +
        '  float edge = holeEdge(holeSpots[i]);\n' +
        '  if (edge < 0.) discard;\n' +
        (worn ? '  diffuseColor.rgb *= mix(.34, 1., smoothstep(0., .34, edge));\n' : '') +
        '}');
    };
    material.customProgramCacheKey = function () { return 'floor-hole-' + (worn ? 'worn' : 'plain'); };
    material.needsUpdate = true;
  }

  function setSpots(list) {
    if (!spots.value) return;
    for (var i = 0; i < MAX; i++) {
      var hole = list[i];
      if (hole) spots.value[i].set(hole.x, hole.z, hole.radius * hole.open);
      else spots.value[i].set(0, 0, 0);
    }
  }

  function shaftMaterial(THREE) {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: [
        'varying vec3 vPos;',
        'void main() {',
        '  vPos = position;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vPos;',
        'float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
        'float noise(vec3 p) {',
        '  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
        '  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),',
        '    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);',
        '}',
        'void main() {',
        '  float d = -vPos.y;',
        '  float level = floor(d / ' + STOREY.toFixed(2) + ');',
        '  float l = d - level * ' + STOREY.toFixed(2) + ';',
        '  float turn = atan(vPos.z, vPos.x) / 6.2831853;',
        '  vec3 side = vec3(vPos.x, d, vPos.z);',
        '  float grime = noise(side * vec3(3.1, .55, 3.1));',
        '  float grit = noise(side * 34.);',
        // Floor slab: carpet, underlay, broken concrete.
        '  float edge = .43 + .05 * noise(vec3(vPos.x * 5., level * 7., vPos.z * 5.));',
        '  vec3 concrete = vec3(.235, .205, .155) * (.55 + .55 * noise(side * 9.) + .3 * grit);',
        '  vec3 slab = mix(vec3(.29, .22, .085) * (.6 + .6 * grit), concrete, smoothstep(.028, .034, l));',
        '  slab = mix(slab, vec3(.40, .33, .19) * (.7 + .4 * grit), smoothstep(.028, .032, l) * (1. - smoothstep(.055, .062, l)));',
        // Papered wall with a skirting board at the foot of each storey.
        '  float stripe = smoothstep(.42, .47, abs(fract(turn * 22.) - .5));',
        '  float fine = .5 + .5 * sin(turn * 6.2831853 * 88.);',
        '  vec3 paper = vec3(.60, .47, .165) * (.9 + .1 * fine - .24 * stripe) * (.55 + .6 * grime);',
        '  paper *= 1. - .5 * smoothstep(.62, .9, noise(vec3(vPos.x * 6., d * .4 + level * 9., vPos.z * 6.)));',
        '  float board = smoothstep(3.49, 3.50, l);',
        '  paper = mix(paper, vec3(.42, .34, .17) * (.75 + .3 * grit), board);',
        '  paper *= 1. - .7 * smoothstep(3.46, 3.49, l) * (1. - board);',
        '  vec3 col = mix(slab, paper, smoothstep(edge, edge + .012, l));',
        // Tired tubes sit under every slab. Each storey receives less light.
        '  float lamp = exp(-max(0., l - .43) * .95);',
        '  float under = smoothstep(.43, .62, l);',
        '  float light = level < .5 ? mix(.74, .15, smoothstep(.0, 2.3, d)) : (.045 + .62 * lamp * under);',
        '  light *= exp(-d * .165) * (.82 + .18 * noise(vec3(level * 13., 1., 2.)));',
        '  light *= 1. - smoothstep(24., 42., d);',
        // Spill from the camera on the way down keeps the storeys streaking past.
        '  light += smoothstep(0., -3., cameraPosition.y) * .30 * exp(-abs(d + cameraPosition.y) * .42) * (1. - .75 * smoothstep(3.2, 3.6, l));',
        '  gl_FragColor = vec4(col * light, 1.);',
        '  #include <tonemapping_fragment>',
        '  #include <encodings_fragment>',
        '}'
      ].join('\n')
    });
  }

  // Loose carpet threads hanging over the cut edge.
  function strands(THREE, radius) {
    var points = [], normals = [], colors = [], tone = new THREE.Color();
    for (var i = 0; i < 190; i++) {
      var a = (i + Math.random() * 0.8) / 190 * Math.PI * 2;
      var width = 0.0035 + Math.random() * 0.005;
      var drop = Math.pow(Math.random(), 2.4) * 0.12 + 0.022;
      var inward = radius - 0.02 - Math.random() * 0.02;
      var x = Math.cos(a), z = Math.sin(a), tx = -z * width, tz = x * width;
      var lean = (Math.random() - 0.5) * 0.03;
      var top = [x * (radius + 0.006), 0.003, z * (radius + 0.006)];
      var mid = [x * inward, -0.008, z * inward];
      var end = [x * (inward + 0.012) - z * lean, -drop, z * (inward + 0.012) + x * lean];
      [[top, mid], [mid, end]].forEach(function (pair, part) {
        var p = pair[0], q = pair[1], tip = part ? 0.35 : 1;
        [[p, -1], [q, -tip], [p, 1], [p, 1], [q, -tip], [q, tip]].forEach(function (v) {
          points.push(v[0][0] + tx * v[1], v[0][1], v[0][2] + tz * v[1]);
          normals.push(-x * 0.5, 0.86, -z * 0.5);
        });
      });
      tone.setRGB(0.36, 0.27, 0.10).multiplyScalar(0.55 + Math.random() * 0.6);
      for (var n = 0; n < 12; n++) colors.push(tone.r, tone.g, tone.b);
    }
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 1
    }));
  }

  // Snapped reinforcement bars in the broken slab.
  function bars(THREE, radius) {
    var group = new THREE.Group();
    var material = new THREE.MeshStandardMaterial({ color: 0x4a2f1f, roughness: 0.85, metalness: 0.35 });
    for (var i = 0; i < 7; i++) {
      var a = i / 7 * Math.PI * 2 + Math.random() * 0.6, length = 0.07 + Math.random() * 0.15;
      var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, length, 6), material);
      bar.rotation.set(0, -a, Math.PI / 2 + (Math.random() - 0.3) * 0.5, 'YXZ');
      bar.position.set(Math.cos(a) * (radius - length * 0.45), -0.20 - Math.random() * 0.12, Math.sin(a) * (radius - length * 0.45));
      group.add(bar);
    }
    return group;
  }

  function create(THREE, radius) {
    var group = new THREE.Group();
    group.name = 'floor-hole';
    var shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, SHAFT, 72, 1, true), shaftMaterial(THREE));
    shaft.geometry.translate(0, -SHAFT / 2, 0);
    var end = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.02, 40),
      new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
    end.rotation.x = -Math.PI / 2;
    end.position.y = -SHAFT + 0.5;
    var trim = new THREE.Group();
    trim.add(strands(THREE, radius), bars(THREE, radius));
    group.add(shaft, end, trim);
    group.userData.trim = trim;
    return group;
  }

  function dispose(group) {
    group.traverse(function (part) {
      if (part.geometry) part.geometry.dispose();
      if (part.material) part.material.dispose();
    });
  }

  window.FloorHole = { MAX: MAX, cut: cut, setSpots: setSpots, create: create, dispose: dispose };
})();
