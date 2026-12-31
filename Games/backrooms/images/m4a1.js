/*
 * m4a1.js
 * M4A1 carbine with a holographic sight, built from code.
 *
 * Gun space (metres): -Z muzzle, +X right side, +Y up. The origin lies on the bore, above the
 * trigger. Shapes are drawn in millimetres as [f, y], f being the distance forward of the trigger.
 *
 *   const gun = M4A1.create(THREE);      // a new instance; geometry and materials are shared
 *   const parts = M4A1.partsOf(gun);     // body, bolt, magazine, trigger, catch
 */
(function (global) {
  'use strict';

  var MM = 0.001, PI = Math.PI; // needs gun_kit.js
  var PARTS = ['body', 'bolt', 'magazine', 'trigger', 'catch'];

  var SPEC = {
    muzzle: [0, 0, -0.518],
    ejection: [0.020, 0.002, -0.038],
    // Middle of the rear glass. The sight line runs through it, parallel to the bore.
    sight: [0, 0.0745, 0.004],
    boltTravel: 0.062,
    triggerTravel: 0.004,
    // Direction the magazine leaves the well, bottom first.
    magazineAxis: [0, -0.998, -0.060]
  };

  /* ---------------------------------------------------------------- *
   * Materials
   * ---------------------------------------------------------------- */
  // The glass. The reticle is drawn by angle, as light from far away: it stays on the line of
  // the barrel wherever the eye is, and shows only through the glass and only from behind.
  var GLASS = {
    vertex: [
      'varying vec3 vAt;',
      'varying vec3 vEye;',
      'void main() {',
      '  vAt = position;',
      '  vec3 move = modelViewMatrix[3].xyz;',
      '  mat3 turn = mat3(modelViewMatrix);',
      '  vEye = -(move * turn) / dot(turn[0], turn[0]);',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}'
    ].join('\n'),
    fragment: [
      'uniform float power;',
      'varying vec3 vAt;',
      'varying vec3 vEye;',
      'float line(float d, float half_, float px) { return 1.0 - smoothstep(half_ - px * .5, half_ + px * .5, abs(d)); }',
      'void main() {',
      '  vec3 way = vAt - vEye;',
      '  float light = 0.0, glow = 0.0;',
      '  if (way.z < 0.0) {',
      '    vec2 a = way.xy / -way.z;',
      '    float r = length(a), px = max(fwidth(r), 1e-5);',
      '    float w = max(.0009, px * .95);',
      '    vec2 b = abs(a);',
      '    float tick = max(line(min(b.x, b.y), w, px) * step(.0118, max(b.x, b.y)) * step(max(b.x, b.y), .0182), 0.0);',
      '    float ring = line(r - .0142, w, px);',
      '    float dot_ = 1.0 - smoothstep(max(.0013, px * 1.1) - px * .5, max(.0013, px * 1.1) + px * .5, r);',
      '    light = max(max(ring, tick), dot_) * power;',
      '    glow = (.16 * exp(-abs(r - .0142) * 620.0) + .30 * exp(-r * 900.0)) * power;',
      '  }',
      // A slight blue-green coat, stronger towards the edge of the pane.
      '  float tint = .085;',
      '  vec3 coat = vec3(.10, .17, .19) * tint;',
      '  vec3 red = vec3(1.0, .10, .045) * light + vec3(1.0, .09, .03) * glow;',
      '  gl_FragColor = vec4(coat * (1.0 - light) + red, max(tint, light * .96));',
      '}'
    ].join('\n')
  };

  function makeMaterials(THREE) {
    var grain = global.GunKit.grain, fine = grain(THREE, 196, 255, 7), coarse = grain(THREE, 150, 255, 31);
    var standard = function (color, roughness, metalness, map) {
      return new THREE.MeshStandardMaterial({ color: color, roughness: roughness, metalness: metalness, map: map || null });
    };
    return {
      metal: standard(0x15171a, 0.46, 0.40, fine),
      poly: standard(0x0d0e0f, 0.74, 0.04, coarse),
      sight: standard(0x101112, 0.58, 0.22, fine),
      steel: standard(0x53585d, 0.32, 0.62, fine),
      mag: standard(0x24272a, 0.48, 0.38, fine),
      rubber: standard(0x070708, 0.92, 0, coarse),
      dark: standard(0x040404, 1, 0),
      brass: standard(0xd2a24a, 0.34, 0.62),
      copper: standard(0xb5673c, 0.38, 0.55),
      glass: new THREE.ShaderMaterial({
        uniforms: { power: { value: 1 } }, vertexShader: GLASS.vertex, fragmentShader: GLASS.fragment,
        transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
        extensions: { derivatives: true }
      }),
      pane: new THREE.MeshBasicMaterial({ color: 0x9fc4c8, transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide })
    };
  }

  /* ---------------------------------------------------------------- *
   * Geometry
   * ---------------------------------------------------------------- */
  function build(THREE, mats) {
    var kit = global.GunKit.workshop(THREE, mats), turned = new THREE.Matrix4();
    var put = kit.put, outline = kit.outline, side = kit.side, along = kit.along, round = kit.round, pin = kit.pin, box = kit.box;
    // Accessory rail: a dovetail with a slot every 10 mm. turn: about the bore.
    var DOVETAIL = [[-8, 0], [8, 0], [8, 2.6], [10.6, 5.2], [10.6, 6.2], [8.6, 8.4], [-8.6, 8.4], [-10.6, 6.2], [-10.6, 5.2], [-8, 2.6]];
    var GROOVE = [[-8, 0], [8, 0], [8, 2.6], [8.6, 4.6], [-8.6, 4.6], [-8, 2.6]];
    function rail(f, length, base, turn) {
      var place = function (profile, at, long) {
        var geometry = new THREE.ExtrudeGeometry(outline(profile), { depth: long, bevelEnabled: false });
        geometry.translate(0, base, -at - long);
        put('body', 'metal', geometry, turned.makeRotationZ(turn || 0));
      };
      place(GROOVE, f, length);
      for (var at = f; at < f + length - 4; at += 10) place(DOVETAIL, at, Math.min(5, f + length - at));
    }

    /* ---- Upper receiver ---- */
    // The tube, open on the right where the cases come out.
    var tube = function (f, length, from, sweep) {
      var geometry = new THREE.CylinderGeometry(16, 16, length, 40, 1, true, from, sweep);
      geometry.rotateX(PI / 2);
      geometry.translate(0, 0, -f - length / 2);
      put('body', 'metal', geometry);
    };
    tube(-88, 84, 0, PI * 2);
    tube(64, 44, 0, PI * 2);
    // Around the port. CylinderGeometry counts its angle from +Z towards +X; after the turn that is from -Y.
    tube(-4, 68, PI / 2 + 0.52, PI * 2 - 1.04);
    side('body', 'metal', [[-86, -16], [108, -16], [108, -6], [-86, -6]], 25, 1.2);
    side('body', 'metal', [[-86, 8], [106, 8], [106, 21.6], [-80, 21.6], [-86, 17]], 17, 1.2);
    rail(-78, 184, 21.6, 0);
    // Frame of the port, the opened dust cover, the brass deflector and the forward assist.
    side('body', 'metal', [[-6, -10], [66, -10], [66, -7.5], [-6, -7.5]], 5, 0.8, 14.6);
    side('body', 'metal', [[-6, 7.5], [66, 7.5], [66, 10], [-6, 10]], 5, 0.8, 14.2);
    var cover = new THREE.BoxGeometry(1.2, 17, 66);
    cover.translate(0, -8.5, 0);
    put('body', 'metal', cover, new THREE.Matrix4().makeTranslation(17.6, -9.5, -30).multiply(turned.makeRotationZ(0.16)));
    pin('body', 'steel', -1, -9.6, 1.3, 14.5, 18, 8);
    pin('body', 'steel', 61, -9.6, 1.3, 14.5, 18, 8);
    side('body', 'metal', [[-20, -9], [-7, -9], [-7, 9], [-14, 9], [-20, 3]], 11, 1.8, 16);
    var assist = new THREE.CylinderGeometry(6.2, 6.2, 30, 20);
    put('body', 'metal', assist, new THREE.Matrix4().makeTranslation(15, 1, 42).multiply(new THREE.Matrix4().makeRotationY(0.40)).multiply(new THREE.Matrix4().makeRotationX(PI / 2)));
    var button = new THREE.CylinderGeometry(7.4, 7.4, 5, 20);
    put('body', 'steel', button, new THREE.Matrix4().makeTranslation(21.6, 1, 57).multiply(new THREE.Matrix4().makeRotationY(0.40)).multiply(new THREE.Matrix4().makeRotationX(PI / 2)));
    // Charging handle.
    box('body', 'metal', -99, 14.6, 0, 13, 5.2, 54, 1.4);
    box('body', 'metal', -104, 14.6, -21, 8, 6.2, 15, 1.4);
    box('body', 'metal', -92, 14.8, 0, 14, 6.6, 12, 0.8);

    /* ---- Lower receiver ---- */
    side('body', 'metal', [[-90, -8], [-78, -15], [96, -15], [100, -20], [97, -30], [88, -31], [86, -40], [20, -46], [-27, -46], [-34, -56], [-52, -56], [-70, -40], [-86, -30]], 23, 1.4);
    side('body', 'metal', [[90, -30], [89, -77], [20, -70], [20, -24], [84, -18]], 29, 1.6);
    side('body', 'metal', [[91, -73], [91.5, -79], [17.5, -72], [18, -66]], 31.5, 1.4);
    side('body', 'dark', [[86, -74], [86, -79.4], [23, -72.9], [23, -66]], 23.4, 0.3);
    round('body', 'metal', -94, 12, 17.6, 17.6, 0, 0, 30);
    // Trigger guard.
    side('body', 'metal', [[23, -44], [23, -76], [17, -84], [-19, -83], [-28, -72], [-28, -44]], 11, 1, 0,
      [[[19, -46], [19, -75], [15, -80], [-17, -79], [-23.5, -71], [-23.5, -46]]]);
    // Pins, magazine button and its fence, selector on the left.
    [[94, -23, 3.6], [-72, -22, 3.6], [6, -37, 2.4], [-24, -30, 2.4]].forEach(function (p) { pin('body', 'steel', p[0], p[1], p[2], -12.3, 12.3); });
    side('body', 'metal', [[10, -46], [24, -46], [24, -26], [10, -26]], 5, 1.6, 12.4);
    pin('body', 'steel', 17, -36, 4.6, 12, 16.6, 18);
    pin('body', 'steel', -38, -31, 5.2, -14.4, 12.8, 18);
    side('body', 'steel', [[-42, -34], [-42, -28], [-20, -28.6], [-18, -31], [-20, -33.4]], 3, 0.8, -14.6);
    // The button that lets the bolt go, above the magazine well on the left.
    side('catch', 'steel', [[16, -34], [30, -34], [31, -26], [28, -14], [18, -14], [15, -26]], 3.4, 1, -15.4);

    /* ---- Trigger ---- */
    var blade = new THREE.Shape();
    blade.moveTo(-4, -44); blade.lineTo(5, -44);
    blade.quadraticCurveTo(-3, -58, 5, -71);
    blade.lineTo(1.5, -72);
    blade.quadraticCurveTo(-8, -58, -4, -44);
    side('trigger', 'steel', blade, 6.6, 1);

    /* ---- Pistol grip ---- */
    var grip = new THREE.Shape();
    grip.moveTo(-24, -45);
    grip.lineTo(-59, -45);
    grip.quadraticCurveTo(-68, -50, -66, -62);
    grip.quadraticCurveTo(-72, -92, -88, -136);
    grip.lineTo(-50, -143);
    grip.quadraticCurveTo(-46, -122, -38, -104);
    grip.quadraticCurveTo(-30, -96, -33, -88);
    grip.quadraticCurveTo(-26, -66, -24, -45);
    side('body', 'poly', grip, 27, 7.5);
    side('body', 'rubber', [[-42, -72], [-60, -69], [-76, -124], [-56, -128]], 27.7, 0.4);
    side('body', 'poly', [[-48, -138], [-87, -131], [-89, -138], [-50, -145]], 25, 2);

    /* ---- Buffer tube and stock ---- */
    round('body', 'metal', -262, 170, 14.6, 14.6, 0, 0, 28);
    round('body', 'steel', -101, 6, 18.6, 18.6, 0, 0, 12);
    side('body', 'metal', [[-96, 18], [-93, 18], [-93, -25], [-96, -25]], 26, 0.6);
    var stock = new THREE.Shape();
    stock.moveTo(-158, 17);
    stock.lineTo(-272, 17);
    stock.quadraticCurveTo(-279, 17, -279, 8);
    stock.lineTo(-279, -108);
    stock.quadraticCurveTo(-279, -117, -270, -117);
    stock.lineTo(-262, -117);
    stock.quadraticCurveTo(-254, -116, -251, -104);
    stock.quadraticCurveTo(-236, -52, -204, -33);
    stock.lineTo(-160, -24);
    stock.quadraticCurveTo(-155, -22, -155, -14);
    stock.lineTo(-155, 11);
    stock.quadraticCurveTo(-155, 17, -158, 17);
    side('body', 'poly', stock, 31, 4, 0, [[[-262, -34], [-262, -92], [-256, -84], [-246, -54], [-236, -40], [-226, -34]]]);
    round('body', 'poly', -272, 116, 19, 19, 0, 0, 28);
    side('body', 'poly', [[-166, -22], [-206, -34], [-214, -44], [-204, -46], [-164, -32]], 14, 2);
    side('body', 'rubber', [[-277, 15], [-286, 12], [-287, -50], [-285, -112], [-277, -115]], 31, 2.4);
    [-192, -212, -232].forEach(function (f) { side('body', 'poly', [[f, 10], [f - 9, 10], [f - 9, -10], [f, -10]], 39.4, 1.2); });

    /* ---- Handguard with four rails ---- */
    round('body', 'metal', 104, 12, 24, 27.5, 0, 0, 36);
    round('body', 'metal', 116, 4, 27.5, 25, 0, 0, 36);
    along('body', 'metal', outline([[-13, -21.6], [13, -21.6], [21.6, -13], [21.6, 13], [13, 21.6], [-13, 21.6], [-21.6, 13], [-21.6, -13]]), 118, 170, 1);
    [0, PI / 2, PI, -PI / 2].forEach(function (turn) { rail(120, 166, 21.6, turn); });
    // Cooling holes on the slanting faces.
    for (var h = 0; h < 4; h++) {
      for (var n = 0; n < 7; n++) {
        var hole = new THREE.CylinderGeometry(3.6, 3.6, 0.5, 14);
        hole.translate(0, 24.5, -(134 + n * 22));
        put('body', 'dark', hole, new THREE.Matrix4().makeRotationZ(PI / 4 + h * PI / 2));
      }
    }
    // Ribbed covers where the hand goes: left, right and below.
    [PI / 2, PI, -PI / 2].forEach(function (turn) {
      var shell = new THREE.ExtrudeGeometry(outline([[-13, 24.4], [13, 24.4], [13.4, 28], [10.5, 31.4], [-10.5, 31.4], [-13.4, 28]]), {
        depth: 118, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelOffset: -0.8, bevelSegments: 2
      });
      shell.translate(0, 0, -246);
      put('body', 'poly', shell, new THREE.Matrix4().makeRotationZ(turn));
      for (var rib = 0; rib < 13; rib++) {
        var ridge = new THREE.BoxGeometry(20.5, 1.5, 4.2);
        ridge.translate(0, 31.8, -(134 + rib * 9));
        put('body', 'poly', ridge, new THREE.Matrix4().makeRotationZ(turn));
      }
    });
    round('body', 'metal', 288, 5, 20, 17, 0, 0, 30);

    /* ---- Barrel, front sight and flash hider ---- */
    round('body', 'metal', 290, 62, 8.6, 8.6, 0, 0, 24);
    round('body', 'metal', 352, 4, 8.6, 7.2, 0, 0, 24);
    round('body', 'metal', 356, 24, 7.2, 7.2, 0, 0, 24);
    round('body', 'metal', 380, 4, 7.2, 8.8, 0, 0, 24);
    round('body', 'metal', 384, 90, 8.8, 8.8, 0, 0, 24);
    round('body', 'steel', 278, 48, 2.4, 2.4, 17.5, 0, 12);
    [298, 328].forEach(function (f) { round('body', 'metal', f, 11, 12.4, 12.4, 0, 0, 24); });
    side('body', 'metal', [[296, 6], [342, 6], [340, 14], [327, 50], [325, 52], [313, 52], [311, 50], [297, 20]], 11, 1, 0,
      [[[306, 21], [331, 21], [321, 45], [317, 45]]]);
    [-5.2, 5.2].forEach(function (x) { side('body', 'metal', [[311, 48], [327, 48], [326, 60], [322, 66], [317, 66], [312, 60]], 2.2, 0.5, x); });
    var post = new THREE.CylinderGeometry(0.95, 1.05, 14, 10);
    post.translate(0, 56, -319.5);
    put('body', 'steel', post);
    side('body', 'metal', [[300, -8], [338, -8], [338, -15], [330, -20], [308, -20], [300, -15]], 8, 1);
    round('body', 'steel', 470, 4, 10.6, 10.6, 0, 0, 24);
    round('body', 'metal', 474, 44, 10.9, 10.9, 0, 0, 28);
    round('body', 'dark', 517.6, 0.8, 6.6, 6.6, 0, 0, 20);
    for (var slot = 0; slot < 5; slot++) {
      var cut = new THREE.BoxGeometry(3, 0.8, 26);
      cut.translate(0, 10.75, -497);
      put('body', 'dark', cut, new THREE.Matrix4().makeRotationZ(-PI / 2 + PI / 4 * slot + 0));
    }

    /* ---- Bolt, seen through the port ---- */
    round('bolt', 'steel', -2, 80, 12.6, 12.6, 0, 0, 26);
    round('bolt', 'dark', 24, 2, 12.75, 12.75, 0, 0, 26);
    side('bolt', 'steel', [[36, 9], [62, 9], [62, 14.4], [36, 14.4]], 9, 1);
    round('body', 'dark', -80, 186, 12.0, 12.0, 0, 0, 20);

    /* ---- Magazine: straight at the top, then curved forward ---- */
    var middle = function (k) { // k: 0 top, 1 bottom
      var bend = Math.max(0, k - 0.30) / 0.70;
      return { f: 55 + 3 * k + 17 * bend * bend, y: -26 - 166 * k, a: 0.02 + 0.24 * bend };
    };
    var body = function (half, from, to) {
      var front = [], back = [];
      for (var i = 0; i <= 14; i++) {
        var m = middle(from + (to - from) * i / 14), c = Math.cos(m.a), s = Math.sin(m.a);
        front.push([m.f + half * c, m.y + half * s]);
        back.unshift([m.f - half * c, m.y - half * s]);
      }
      return front.concat(back);
    };
    side('magazine', 'mag', body(30, 0, 0.985), 22, 1.8);
    // Pressed ribs down both sides.
    [[-15, 4], [0, 4], [15, 4]].forEach(function (r) {
      var front = [], back = [];
      for (var i = 0; i <= 12; i++) {
        var m = middle(0.32 + 0.60 * i / 12), c = Math.cos(m.a), s = Math.sin(m.a);
        front.push([m.f + (r[0] + r[1] / 2) * c, m.y + (r[0] + r[1] / 2) * s]);
        back.unshift([m.f + (r[0] - r[1] / 2) * c, m.y + (r[0] - r[1] / 2) * s]);
      }
      side('magazine', 'mag', front.concat(back), 23.4, 0.6);
    });
    var end = middle(1), ca = Math.cos(end.a), sa = Math.sin(end.a);
    side('magazine', 'mag', [[-33, 3], [33, 3], [34, -3], [-34, -3]].map(function (p) { return [end.f + p[0] * ca - p[1] * sa, end.y + p[0] * sa + p[1] * ca]; }), 25, 1);
    // The uppermost rounds.
    [[-3.4, -23.5], [3.4, -28]].forEach(function (p) {
      round('magazine', 'brass', 28, 38, 4.8, 4.8, p[1], p[0], 14);
      round('magazine', 'brass', 66, 5, 4.8, 3.1, p[1], p[0], 14);
      round('magazine', 'copper', 71, 13, 2.8, 0.5, p[1], p[0], 12);
    });

    /* ---- Holographic sight ---- */
    var A = 'body', M = 'sight';
    along(A, M, outline([[-16, 27], [16, 27], [18, 31], [18, 37], [-18, 37], [-18, 31]]), -24, 94, 1);
    // Clamp with its lever.
    box(A, M, 0, 29.4, 16.5, 46, 9, 7, 1.2);
    pin(A, 'steel', 23, 29.6, 5.4, 18, 25, 8);
    side(A, M, [[8, 25], [44, 26.5], [48, 30], [44, 33], [8, 34]], 4, 1, -20.5);
    pin(A, 'steel', 14, 29.6, 3.4, -24.5, -17, 14);
    // Housing: electronics below, battery across the front.
    along(A, M, outline([[-23, 36], [23, 36], [25, 40], [25, 55], [22.5, 59.4], [-22.5, 59.4], [-25, 55], [-25, 40]]), -22, 92, 1.4);
    pin(A, M, 60, 48, 11.5, -27, 27, 26);
    pin(A, 'metal', 60, 48, 9, 26, 31, 20);
    side(A, 'steel', [[59, 41], [61, 41], [61, 55], [59, 55]], 0.8, 0.1, 31.1);
    // Hood round the glass.
    var hood = new THREE.Shape();
    hood.moveTo(-23.4, 56); hood.lineTo(23.4, 56); hood.lineTo(23.4, 84);
    hood.quadraticCurveTo(23.4, 94, 13.4, 94); hood.lineTo(-13.4, 94);
    hood.quadraticCurveTo(-23.4, 94, -23.4, 84); hood.closePath();
    var opening = new THREE.Path();
    opening.moveTo(-17.6, 60.6); opening.lineTo(17.6, 60.6); opening.lineTo(17.6, 81);
    opening.quadraticCurveTo(17.6, 88.6, 10, 88.6); opening.lineTo(-10, 88.6);
    opening.quadraticCurveTo(-17.6, 88.6, -17.6, 81); opening.closePath();
    hood.holes.push(opening);
    along(A, M, hood, -8, 48, 1.1);
    // Braces of the hood, and the screws in them.
    [-1, 1].forEach(function (s) {
      side(A, M, [[-10, 54], [44, 54], [40, 66], [30, 72], [2, 72], [-6, 66]], 3, 1, s * 24);
      pin(A, 'steel', 6, 61, 2.6, s > 0 ? 25 : -26.4, s > 0 ? 26.4 : -25, 6);
      pin(A, 'steel', 28, 61, 2.6, s > 0 ? 25 : -26.4, s > 0 ? 26.4 : -25, 6);
    });
    // Buttons at the back: dimmer, brighter, and the night setting between them.
    [[-13, 11], [0, 8], [13, 11]].forEach(function (b) { box(A, 'rubber', -24.6, 47.5, b[0], 3.6, 9, b[1], 1); });

    var root = kit.finish('M4A1', 'm4a1', PARTS), groups = partsOf(root);
    var pane = function (material, f, name) {
      var geometry = new THREE.PlaneGeometry(35.4 * MM, 28.2 * MM);
      var mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.position.set(0, 74.5 * MM, -f * MM);
      mesh.renderOrder = 3;
      groups.body.add(mesh);
    };
    pane(mats.pane, 34, 'm4a1 front glass');
    pane(mats.glass, -4, 'm4a1 glass');
    markings(THREE, groups.body);
    return root;
  }

  function markings(THREE, body) {
    var label = global.GunKit.marking;
    label(THREE, body, ['M4A1 CARBINE', 'CAL 5.56 MM'], 34, 10, 55, -52, -14.75, 3.4);
    label(THREE, body, ['SAFE'], 9, 3, -46, -22, -11.75, 2.4);
    label(THREE, body, ['AUTO'], 9, 3, -30, -39, -11.75, 2.4);
    label(THREE, body, ['EOTECH'], 24, 6, 24, 45, -25.25, 4.6);
  }

  /* ---------------------------------------------------------------- */
  var template = null, materials = null;
  function create(THREE) {
    if (!template) {
      materials = makeMaterials(THREE);
      template = build(THREE, materials);
    }
    return template.clone(true);
  }
  function partsOf(gun) {
    var found = {};
    PARTS.forEach(function (name) { found[name] = gun.getObjectByName('m4a1 ' + name) || null; });
    return found;
  }

  global.M4A1 = { create: create, partsOf: partsOf, spec: SPEC };
})(typeof window !== 'undefined' ? window : globalThis);
