/*
 * shotgun.js
 * Pump-action twelve-gauge with walnut furniture, built from code with gun_kit.js.
 *
 * Gun space (metres): -Z muzzle, +X right side, +Y up. The origin lies on the bore, above the trigger.
 *
 *   const gun = Shotgun.create(THREE);
 *   const parts = Shotgun.partsOf(gun);  // body, pump, bolt, trigger, shell
 */
(function (global) {
  'use strict';

  var PI = Math.PI;
  var PARTS = ['body', 'pump', 'bolt', 'trigger', 'shell'];

  var SPEC = {
    muzzle: [0, 0, -0.612],
    ejection: [0.020, 0.002, -0.100],
    // The bead at the end of the rib, and the line of sight over the receiver behind it.
    sight: [0, 0.0202, -0.600],
    rearSight: [0, 0.0262, 0.030],
    pumpTravel: 0.086,
    boltTravel: 0.066,
    triggerTravel: 0.004,
    // Where a shell lies just before it is pushed up into the magazine.
    port: [0, -0.056, -0.096]
  };

  // Walnut: streaks along the grain, darker pores, an oil finish.
  function walnut(THREE) {
    var canvas = document.createElement('canvas'), w = 512, h = 256, s = 11;
    var next = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
    canvas.width = w; canvas.height = h;
    var context = canvas.getContext('2d');
    context.fillStyle = '#8a5230';
    context.fillRect(0, 0, w, h);
    for (var i = 0; i < 150; i++) {
      var y = next() * h, dark = next() < 0.62, a = 0.05 + 0.16 * next(), wave = 2 + 5 * next(), turn = next() * 6.28;
      context.strokeStyle = dark ? 'rgba(38,16,6,' + a + ')' : 'rgba(206,142,88,' + a * 0.8 + ')';
      context.lineWidth = 0.6 + 3.4 * next() * next();
      context.beginPath();
      // Two whole waves, so that the picture meets itself at the edge.
      for (var x = 0; x <= w; x += 16) context.lineTo(x, y + wave * Math.sin(x / w * PI * 4 + turn));
      context.stroke();
    }
    context.fillStyle = 'rgba(24,9,3,.34)';
    for (var k = 0; k < 900; k++) context.fillRect(next() * w, next() * h, 3 + 9 * next(), 0.8);
    var texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(0.30, 0.62);
    texture.anisotropy = 8;
    return texture;
  }

  function makeMaterials(THREE) {
    var grain = global.GunKit.grain, fine = grain(THREE, 206, 255, 19), coarse = grain(THREE, 150, 255, 43);
    var standard = function (color, roughness, metalness, map) {
      return new THREE.MeshStandardMaterial({ color: color, roughness: roughness, metalness: metalness, map: map || null });
    };
    return {
      blued: standard(0x14181f, 0.30, 0.52, fine),
      satin: standard(0x1a1c20, 0.48, 0.42, fine),
      steel: standard(0x767b80, 0.28, 0.66, fine),
      wood: standard(0x6f5a50, 0.38, 0, walnut(THREE)),
      rubber: standard(0x120d0b, 0.94, 0, coarse),
      dark: standard(0x030303, 1, 0),
      hull: standard(0x8c1410, 0.46, 0.02, fine),
      brass: standard(0xc7963e, 0.30, 0.62),
      bead: new THREE.MeshStandardMaterial({ color: 0xe8c874, roughness: 0.3, metalness: 0.4, emissive: 0x4a3408 })
    };
  }

  function build(THREE, mats) {
    var kit = global.GunKit.workshop(THREE, mats);
    var put = kit.put, side = kit.side, along = kit.along, round = kit.round, pin = kit.pin, rect = kit.rect;

    /* ---- Receiver: a solid left half, and a right wall with the ejection port in it ---- */
    var outline = [[-46, -36], [-46, 8], [-38, 17], [150, 17], [154, 13], [154, -41], [-30, -41]];
    side('body', 'satin', outline, 24, 2.4, -4);
    side('body', 'satin', outline, 9, 2.4, 11.5, [[[72, -12], [136, -12], [136, 8], [72, 8]]]);
    along('body', 'satin', kit.outline([[-12, 14], [12, 14], [9, 18.4], [5, 19.4], [-5, 19.4], [-9, 18.4]]), -36, 188, 0.8);
    side('body', 'dark', [[70, -14], [138, -14], [138, 10], [70, 10]], 0.6, 0, 8.2);
    side('bolt', 'steel', [[74, -11], [134, -11], [134, 7], [74, 7]], 5, 0.8, 9.6);
    side('bolt', 'steel', [[112, -3], [128, -3], [128, 1], [112, 1]], 2, 0.4, 12.4);
    [[-20, -26], [38, -30]].forEach(function (p) { pin('body', 'steel', p[0], p[1], 3, -16.6, 16.6, 16); });
    // Loading port underneath, with the lifter showing in it.
    side('body', 'dark', [[60, -38], [146, -38], [146, -41.5], [60, -41.5]], 21, 0.2);
    side('body', 'steel', [[64, -39], [120, -39], [120, -42.1], [64, -42.1]], 15, 0.5);
    // Trigger group.
    side('body', 'satin', [[58, -40], [54, -46], [40, -70], [30, -75], [-14, -74], [-26, -66], [-34, -40]], 13, 1.6, 0,
      [[[48, -45], [37, -66], [29, -70.6], [-12, -69.6], [-21, -63], [-22, -45]]]);
    side('body', 'satin', [[60, -36], [60, -45], [-38, -45], [-38, -36]], 20, 1.4);
    pin('body', 'steel', -30, -44, 3.2, -11.5, 11.5, 16);
    var blade = new THREE.Shape();
    blade.moveTo(-5, -43); blade.lineTo(5, -43);
    blade.quadraticCurveTo(-3, -55, 5, -66);
    blade.lineTo(1, -67);
    blade.quadraticCurveTo(-9, -55, -5, -43);
    side('trigger', 'steel', blade, 7, 1);

    /* ---- Barrel, rib and magazine tube ---- */
    round('body', 'blued', 150, 26, 14, 12.6, 0, 0, 32);
    round('body', 'blued', 176, 432, 12.0, 10.6, 0, 0, 32);
    round('body', 'dark', 607.6, 0.9, 9.2, 9.2, 0, 0, 24);
    round('body', 'steel', 606.6, 1.5, 10.2, 10.0, 0, 0, 28);
    side('body', 'blued', [[150, 13.6], [604, 13.6], [604, 16.4], [150, 16.4]], 7.4, 0.5);
    for (var post = 0; post < 15; post++) side('body', 'blued', [[160 + post * 31, 10], [168 + post * 31, 10], [168 + post * 31, 14], [160 + post * 31, 14]], 5, 0.3);
    for (var line = 0; line < 74; line++) side('body', 'dark', [[156 + line * 6, 16.35], [157.6 + line * 6, 16.35], [157.6 + line * 6, 16.7], [156 + line * 6, 16.7]], 6, 0);
    var bead = new THREE.SphereGeometry(2.1, 14, 10);
    bead.translate(0, 18.2, -600);
    put('body', 'bead', bead);
    round('body', 'blued', 150, 372, 12.6, 12.6, -28, 0, 30);
    round('body', 'blued', 522, 24, 14.2, 13.4, -28, 0, 30);
    round('body', 'blued', 546, 5, 13.4, 9.5, -28, 0, 30);
    // The ring that ties barrel and tube together.
    side('body', 'blued', [[504, -8], [520, -8], [520, -24], [504, -24]], 10, 1.4);
    round('body', 'blued', 504, 16, 15, 15, -28, 0, 30);
    pin('body', 'steel', 512, -42, 2.6, -5, 5, 14);

    /* ---- Fore-end: walnut, grooved, on two action bars ---- */
    var section = function (grow) {
      var w = 25 + grow, top = -7, bottom = -52 - grow, s = new THREE.Shape();
      s.moveTo(-w + 5, top); s.lineTo(w - 5, top);
      s.quadraticCurveTo(w, top - 1, w, top - 11);
      s.quadraticCurveTo(w, bottom, 0, bottom);
      s.quadraticCurveTo(-w, bottom, -w, top - 11);
      s.quadraticCurveTo(-w, top - 1, -w + 5, top);
      return s;
    };
    along('pump', 'wood', section(-2.6), 243, 164, 2.6);
    for (var ring = 0; ring < 13; ring++) along('pump', 'wood', section(0), 250 + ring * 11.4, 8.2, 1.7);
    round('pump', 'blued', 405, 5, 17, 16, -28, 0, 28);
    [-14.6, 14.6].forEach(function (x) { side('pump', 'steel', [[130, -24], [246, -24], [246, -31], [130, -31]], 2.4, 0.5, x); });

    /* ---- Stock ---- */
    var stock = new THREE.Shape();
    stock.moveTo(-44, 9);
    stock.quadraticCurveTo(-56, 6, -70, -8);
    stock.quadraticCurveTo(-92, -30, -122, -34);
    stock.quadraticCurveTo(-146, -36, -166, -30);
    stock.lineTo(-352, -44);
    stock.lineTo(-358, -166);
    stock.lineTo(-214, -112);
    stock.quadraticCurveTo(-184, -100, -168, -110);
    stock.quadraticCurveTo(-150, -121, -134, -112);
    stock.quadraticCurveTo(-120, -102, -106, -80);
    stock.quadraticCurveTo(-88, -52, -44, -39);
    side('body', 'wood', stock, 37, 13);
    side('body', 'rubber', [[-350, -42], [-374, -46], [-380, -104], [-378, -170], [-356, -168]], 37, 7);
    side('body', 'dark', [[-349.5, -43], [-351.5, -43], [-357.5, -167], [-355.5, -167]], 36.2, 0.2);
    // Diamond panels where the hand goes.
    [-1, 1].forEach(function (s) {
      for (var a = 0; a < 9; a++) side('body', 'dark', [[-97 - a * 5, -44 - a * 5.6], [-98 - a * 5, -44 - a * 5.6], [-124 - a * 3, -43 - a * 5.6], [-123 - a * 3, -43 - a * 5.6]], 0.5, 0, s * 18.4);
    });

    /* ---- Shell carrier on the left ---- */
    side('body', 'satin', [[14, 9], [148, 9], [148, -30], [14, -30]], 3, 0.8, -17.6);
    for (var n = 0; n < 6; n++) {
      var f = 25 + n * 22.4;
      shellAt('body', 9.6, f, -11, 0, true);
      // The loop that holds it.
      var loop = new THREE.CylinderGeometry(11, 11, 17, 22, 1, true);
      loop.translate(-28.6, -10, -f);
      put('body', 'rubber', loop);
    }

    // A shell: brass head, rib of the rim, red hull with a folded end.
    function shellAt(part, r, f, y, x, upright) {
      var pieces = [['brass', r * 1.09, r * 1.09, 1.8, 0], ['brass', r, r, 15, 1.8], ['hull', r * 0.97, r * 0.97, 45, 16.8], ['hull', r * 0.97, r * 0.72, 2.4, 61.8]];
      pieces.forEach(function (p) {
        var geometry = new THREE.CylinderGeometry(p[2], p[1], p[3], 22);
        geometry.translate(0, p[4] + p[3] / 2, 0);
        if (upright) geometry.translate(-28.6, y - 34, -f);
        else { geometry.rotateX(-PI / 2); geometry.translate(x, y, -f); }
        put(part, p[0], geometry);
      });
    }
    // The one in the hand. Its own origin is its middle.
    shellAt('shell', 9.6, -32, 0, 0, false);

    var root = kit.finish('Shotgun', 'shotgun', PARTS), groups = partsOf(root);
    groups.shell.visible = false;
    global.GunKit.marking(THREE, groups.body, ['12 GAUGE', '2 3/4 IN'], 24, 8, 105, -26, 16.15, 3);
    return root;
  }

  var template = null;
  function create(THREE) {
    template = template || build(THREE, makeMaterials(THREE));
    return template.clone(true);
  }
  function partsOf(gun) {
    var found = {};
    PARTS.forEach(function (name) { found[name] = gun.getObjectByName('shotgun ' + name) || null; });
    return found;
  }

  global.Shotgun = { create: create, partsOf: partsOf, spec: SPEC };
})(typeof window !== 'undefined' ? window : globalThis);
