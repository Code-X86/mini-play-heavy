/*
 * pistol_viewmodel.js
 * Procedural first-person two-handed M1911 viewmodel rig for the Backrooms game.
 * No modules, no external assets. Expects global THREE (r128) and a gun mount
 * group (the existing pistolMount with its GLB, flash, laser emitter, userData).
 *
 * Usage:
 *   const rig = PistolHands.create(THREE, { mount: pistolMount });
 *   viewScene.add(rig.root);
 *   rig.update(dt, { draw, reloading, reloadProgress, kick, sway, bob, weight, stride, aspect, low });
 */
(function (global) {
  'use strict';

  var PI = Math.PI;
  var TAU = PI * 2;
  var EPS = 1e-6;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) {
    var t = clamp((x - a) / (b - a || EPS), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function smoother(t) {
    t = clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  }
  function bump(x, a, b, c) {
    if (x <= a || x >= c) return 0;
    if (x < b) return smooth(a, b, x);
    return 1 - smooth(b, c, x);
  }
  function fract(x) { return x - Math.floor(x); }

  /* ------------------------------------------------------------------ *
   * Tunable palette and rig constants (metres, radians).
   * Gun-space = gunSocket space = existing pistolMount space.
   *   -Z muzzle, +X right side of gun, +Y up.
   * ------------------------------------------------------------------ */
  var PALETTE = {
    glove: 0x0a4bb8,
    glovePad: 0x083f9a,
    gloveDark: 0x05285c,
    gloveSeam: 0x041f49,
    sleeve: 0xefe8d8,
    amber: 0xbe5b0d,
    amberDark: 0x7d3808,
    ribbed: 0x09356c,
    ribbedRidge: 0x0c3f7e,
    magBody: 0x22282e,
    magPlate: 0x353c44,
    magDark: 0x090b0e,
    brass: 0xd6a445,
    brassBright: 0xf2cf7b,
    steel: 0x6f7880
  };

  var CONSTANTS = {
    // Base pose of the gunSocket in armsRoot/camera-rest coordinates.
    aim: {
      pos: [0.150, -0.082, -0.392],
      rot: [0.012, 0.64, -0.032] // Euler YXZ (x pitch, y yaw, z roll)
    },
    // Calibration applied to the caller's mount inside gunSocket.
    mountOffset: {
      pos: [0, 0, 0],
      rot: [0.0, 0.0, 0.0]
    },
    hands: {
      // Wrist origin, finger axis (x) and thumb-ish/pinky axis (y) in gun space.
      // z is computed as x cross y so the frame is right-handed.
      right: {
        pos: [0.052, -0.025, 0.094],
        x: [0.05, -0.12, -0.99],
        y: [-0.05, 0.996, -0.06],
        forearm: [-0.03, -0.42, 0.905]
      },
      left: {
        pos: [-0.064, -0.030, 0.036],
        x: [0.34, -0.04, -0.94],
        y: [0.04, -0.94, 0.338],
        // Forearm direction (toward the elbow) in gunSocket space. The sealed
        // sleeve cuff pivots at the wrist, letting the support hand bend inward.
        forearm: [-0.89, -0.45, 0.086]
      },
      // Transform of a held magazine inside the hand group (top of mag at +X).
      hold: { pos: [0.088, 0.002, -0.022] },
      // Magazine seated inside the gun grip (top-of-mag origin).
      magSeat: { pos: [-0.002, 0.016, 0.018], rot: [-0.10, 0.0, 0.0] }
    },
    framing: {
      // Approximate visual centre of gun+hands in rig-local space (16:9 reference).
      center: [0.110, -0.064, -0.392],
      refAspect: 16 / 9,
      refNdcX: 0.300,
      refNdcY: -0.105,
      // Fine placement offset in rig-local space at the 16:9 reference aspect.
      refOffset: [-0.058, 0.041, 0.0],
      narrowNdcX: 0.055,
      narrowNdcY: -0.10,
      minScale: 0.62,
      scalePower: 0.60,
      drawDrop: 0.675,
      drawSide: 0.040,
      drawBack: -0.055,
      lowDrop: 0.25,
      leftDrawLag: 0.20,
      cameraFov: 68
    },
    recoil: {
      back: 0.026,
      lift: 0.004,
      side: 0.0035,
      pitch: 0.105,
      yaw: -0.026,
      roll: 0.042,
      springK: 252,
      springC: 23.6,
      impulse: 16.2,
      follow: 0.33
    },
    reload: {
      tiltPos: [-0.022, 0.008, 0.014],
      tiltRot: [0.080, 0.110, 0.300], // relative to aim, gun-local axes
      rackCant: 0.46, // extra roll while the support hand racks the slide
      pull: 0.170,
      insertGap: 0.055
    },
    sleeves: {
      // Shoulder endpoints in rig-local space; both sit outside the 16:9 frame.
      right: [0.52, -0.48, -0.14],
      left: [-0.72, -0.46, -0.14],
      radialSegments: 22,
      lengthSegments: 34,
      cuffAttachX: -0.0675
    },
    motion: {
      idleBreathY: 0.0038,
      idleBreathX: 0.0016,
      idleRoll: 0.006,
      idleRate: 1.42,
      swayX: 0.011,
      swayRoll: 0.019,
      swayYaw: 0.012,
      walkBob: 0.0035,
      walkSide: 0.004,
      walkRoll: 0.011,
      walkRate2: 1.0
    }
  };

  /* ------------------------------------------------------------------ *
   * Small math helpers
   * ------------------------------------------------------------------ */
  function vec3(THREE, a) { return new THREE.Vector3(a[0], a[1], a[2]); }
  function quatEuler(THREE, a) {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2], 'YXZ'));
  }
  function quatFromBasis(THREE, xArr, yArr) {
    var x = vec3(THREE, xArr).normalize();
    var y = vec3(THREE, yArr);
    y.addScaledVector(x, -x.dot(y)).normalize();
    var z = new THREE.Vector3().crossVectors(x, y).normalize();
    var m = new THREE.Matrix4().makeBasis(x, y, z);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }
  function matFromPosQuat(THREE, pos, quat) {
    return new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  }
  function decomposePose(THREE, m) {
    var p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    return { p: p, q: q };
  }
  function poseLerp(out, a, b, t, arc) {
    out.p.lerpVectors(a.p, b.p, t);
    out.q.copy(a.q).slerp(b.q, t);
    if (arc) {
      var s = Math.sin(PI * t);
      out.p.x += arc[0] * s;
      out.p.y += arc[1] * s;
      out.p.z += arc[2] * s;
    }
    return out;
  }
  function copyPose(out, a) {
    out.p.copy(a.p); out.q.copy(a.q); return out;
  }

  /* ------------------------------------------------------------------ *
   * Procedural textures (canvas based; no network)
   * ------------------------------------------------------------------ */
  function hash2(x, y, seed) {
    return fract(Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123);
  }
  function vnoise(x, y, seed) {
    var ix = Math.floor(x), iy = Math.floor(y);
    var fx = x - ix, fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    var a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
    var c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
  }
  function fbm(x, y, seed, oct) {
    var sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (var i = 0; i < (oct || 4); i++) {
      sum += amp * vnoise(x * freq, y * freq, seed + i * 13.1);
      norm += amp; amp *= 0.5; freq *= 2.03;
    }
    return sum / norm;
  }
  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function normalCanvasFromHeight(THREE, height, size, strength) {
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(size, size);
    var d = img.data;
    function H(x, y) {
      x = (x + size) % size; y = (y + size) % size;
      return height[y * size + x];
    }
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var dx = (H(x + 1, y) - H(x - 1, y)) * strength;
        var dy = (H(x, y + 1) - H(x, y - 1)) * strength;
        var nx = -dx, ny = -dy, nz = 1;
        var il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        var i = (y * size + x) * 4;
        d[i] = Math.round((nx * il * 0.5 + 0.5) * 255);
        d[i + 1] = Math.round((ny * il * 0.5 + 0.5) * 255);
        d[i + 2] = Math.round((nz * il * 0.5 + 0.5) * 255);
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.LinearEncoding;
    tex.anisotropy = 4;
    return tex;
  }
  function colorCanvas(THREE, r, g, b, data) {
    var c = makeCanvas(data.size, data.size);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(data.size, data.size);
    var d = img.data;
    for (var i = 0; i < data.size * data.size; i++) {
      var shade = data.shade[i];
      d[i * 4] = Math.round(clamp(r * shade, 0, 1) * 255);
      d[i * 4 + 1] = Math.round(clamp(g * shade, 0, 1) * 255);
      d[i * 4 + 2] = Math.round(clamp(b * shade, 0, 1) * 255);
      d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }
  function makeClothTextures(THREE) {
    var S = 256;
    var height = new Float32Array(S * S);
    var shade = new Float32Array(S * S);
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var u = x / S, v = y / S;
        // Twill weave.
        var weave = Math.sin((u + v) * TAU * 26) * Math.sin((u - v) * TAU * 26);
        // Soft large fabric folds.
        var warp = fbm(u * 3.2 + 1.7, v * 3.2 - 0.6, 4.1, 3);
        var ridgeA = Math.pow(Math.abs(Math.sin((u * 1.15 + v * 0.65 + (warp - 0.5) * 1.6) * TAU * 2.0)), 4.0);
        var ridgeB = Math.pow(Math.abs(Math.sin((u * -0.55 + v * 1.35 + (fbm(u * 4 - 2, v * 4 + 3, 8.3, 2) - 0.5) * 1.4) * TAU * 2.0)), 5.0);
        var fine = fbm(u * 58, v * 58, 2.7, 2) - 0.5;
        var h = 0.5 + 0.20 * (ridgeA - 0.28) + 0.15 * (ridgeB - 0.24) + 0.075 * (weave) + 0.07 * fine + 0.10 * (warp - 0.5);
        height[y * S + x] = h;
        shade[y * S + x] = 0.905 + 0.10 * (h - 0.45) + 0.035 * fine;
      }
    }
    return {
      normalMap: normalCanvasFromHeight(THREE, height, S, 6.5),
      colorMap: colorCanvas(THREE, 1.0, 0.985, 0.95, { size: S, shade: shade })
    };
  }
  function makeGloveTextures(THREE) {
    var S = 256;
    var height = new Float32Array(S * S);
    var shade = new Float32Array(S * S);
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var u = x / S, v = y / S;
        var pebble = fbm(u * 38, v * 38, 11.3, 3) - 0.5;
        var grain = fbm(u * 98, v * 98, 5.8, 2) - 0.5;
        var creaseA = Math.pow(Math.abs(Math.sin((u * 1.25 + v * 1.65 + (fbm(u * 4, v * 4, 3.2, 2) - 0.5) * 1.6) * TAU)), 11.0);
        var h = 0.5 + 0.11 * pebble + 0.045 * grain - 0.028 * creaseA;
        height[y * S + x] = h;
        shade[y * S + x] = 0.945 + 0.07 * pebble + 0.03 * grain;
      }
    }
    return {
      normalMap: normalCanvasFromHeight(THREE, height, S, 2.4),
      colorMap: colorCanvas(THREE, 1.0, 1.0, 1.0, { size: S, shade: shade })
    };
  }

  /* ------------------------------------------------------------------ *
   * Geometry builders
   * ------------------------------------------------------------------ */
  function buildFingerGeometry(THREE, side, def, curls) {
    var N = 24, R = 10;
    var base = new THREE.Vector3(def.x, side * def.y, def.z);
    var spread = side * (def.spread || 0);
    var s = Math.sin(spread), c = Math.cos(spread);
    var bendAxis = new THREE.Vector3(-s, c, 0);
    var initDir = new THREE.Vector3(c, s, 0);
    var embed = 0.011;
    var pts = [base.clone().addScaledVector(initDir, -embed), base.clone()];
    var dir = initDir.clone();
    var p = base.clone();
    var lengths = def.lengths;
    var total = embed + lengths[0] + lengths[1] + lengths[2];
    for (var k = 0; k < 3; k++) {
      dir = dir.clone().applyAxisAngle(bendAxis, curls[k] || 0);
      p = p.clone().addScaledVector(dir, lengths[k]);
      pts.push(p.clone());
    }
    var curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    var j1 = (embed + lengths[0]) / total;
    var j2 = (embed + lengths[0] + lengths[1]) / total;
    var pos = new Float32Array((N + 1) * (R + 1) * 3);
    var uv = new Float32Array((N + 1) * (R + 1) * 2);
    var col = new Float32Array((N + 1) * (R + 1) * 3);
    var idx = [];
    var P = new THREE.Vector3(), T = new THREE.Vector3(), Nv = bendAxis.clone();
    var B = new THREE.Vector3(), radial = new THREE.Vector3();
    var capFactor = 0.86;
    for (var i = 0; i <= N; i++) {
      var u = i / N;
      curve.getPointAt(u, P);
      curve.getTangentAt(u, T).normalize();
      B.crossVectors(T, Nv).normalize();
      // Keep the ring frame stable even if the curve tilts around the bend axis.
      Nv.crossVectors(B, T).normalize();
      var prof = 1.0 - 0.13 * u;
      prof += 0.095 * Math.exp(-Math.pow((u - j1) / 0.075, 2));
      prof += 0.060 * Math.exp(-Math.pow((u - j2) / 0.06, 2));
      prof -= 0.052 * Math.exp(-Math.pow((u - (j1 + j2) * 0.5) / 0.12, 2));
      if (u > capFactor) {
        var q = (u - capFactor) / (1 - capFactor);
        prof *= Math.sqrt(Math.max(0.0004, 1 - q * q));
      }
      var rad = def.radius * prof;
      // Crease shading around the two finger joints.
      var crease = Math.exp(-Math.pow((u - j1) / 0.045, 2)) * 0.17 + Math.exp(-Math.pow((u - j2) / 0.04, 2)) * 0.14;
      for (var j = 0; j <= R; j++) {
        var a = (j / R) * TAU;
        var ca = Math.cos(a), sa = Math.sin(a);
        var vi = i * (R + 1) + j;
        radial.set(0, 0, 0).addScaledVector(Nv, ca * rad).addScaledVector(B, sa * rad * 0.94);
        pos[vi * 3] = P.x + radial.x;
        pos[vi * 3 + 1] = P.y + radial.y;
        pos[vi * 3 + 2] = P.z + radial.z;
        uv[vi * 2] = j / R * 1.5;
        uv[vi * 2 + 1] = u * 3.2;
        var shade = 0.925 + 0.055 * ca - 0.03 * Math.abs(sa) - crease + 0.045 * Math.sin(u * PI);
        col[vi * 3] = shade; col[vi * 3 + 1] = shade * 0.985; col[vi * 3 + 2] = shade * 0.97;
      }
    }
    for (var ii = 0; ii < N; ii++) {
      for (var jj = 0; jj < R; jj++) {
        var A = ii * (R + 1) + jj;
        var Bv = A + 1;
        var C = (ii + 1) * (R + 1) + jj + 1;
        var D = (ii + 1) * (R + 1) + jj;
        idx.push(A, Bv, C, A, C, D);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function buildThumbGeometry(THREE, pointsArr, radii) {
    var N = 22, R = 12;
    var ctrl = pointsArr.map(function (a) { return new THREE.Vector3(a[0], a[1], a[2]); });
    var curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);
    var pos = new Float32Array((N + 1) * (R + 1) * 3);
    var uv = new Float32Array((N + 1) * (R + 1) * 2);
    var col = new Float32Array((N + 1) * (R + 1) * 3);
    var idx = [];
    var firstT = curve.getTangentAt(0).normalize();
    var prevN = new THREE.Vector3(0, 0, 1);
    prevN.addScaledVector(firstT, -prevN.dot(firstT));
    if (prevN.lengthSq() < 1e-5) prevN.set(0, 1, 0).addScaledVector(firstT, -firstT.y);
    prevN.normalize();
    var P = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), radial = new THREE.Vector3();
    function radiusAt(u) {
      var f = u * (radii.length - 1);
      var i0 = Math.floor(f), i1 = Math.min(radii.length - 1, i0 + 1);
      var r = lerp(radii[i0], radii[i1], f - i0);
      if (u > 0.84) {
        var q = (u - 0.84) / 0.16;
        r *= Math.sqrt(Math.max(0.0004, 1 - q * q));
      } else {
        r *= 1 + 0.055 * Math.exp(-Math.pow((u - 0.30) / 0.07, 2)) + 0.04 * Math.exp(-Math.pow((u - 0.62) / 0.06, 2));
      }
      return r;
    }
    for (var i = 0; i <= N; i++) {
      var u = i / N;
      curve.getPointAt(u, P);
      curve.getTangentAt(u, T).normalize();
      prevN.addScaledVector(T, -prevN.dot(T));
      if (prevN.lengthSq() < 1e-6) prevN.set(1, 0, 0).addScaledVector(T, -T.x);
      prevN.normalize();
      B.crossVectors(T, prevN).normalize();
      var rad = radiusAt(u);
      var crease = 0.06 * Math.exp(-Math.pow((u - 0.34) / 0.05, 2)) + 0.05 * Math.exp(-Math.pow((u - 0.66) / 0.045, 2));
      for (var j = 0; j <= R; j++) {
        var a = (j / R) * TAU;
        var ca = Math.cos(a), sa = Math.sin(a);
        var vi = i * (R + 1) + j;
        radial.set(0, 0, 0).addScaledVector(prevN, ca * rad).addScaledVector(B, sa * rad * 0.95);
        pos[vi * 3] = P.x + radial.x;
        pos[vi * 3 + 1] = P.y + radial.y;
        pos[vi * 3 + 2] = P.z + radial.z;
        uv[vi * 2] = j / R * 1.6;
        uv[vi * 2 + 1] = u * 3.0;
        var shade = 0.925 + 0.05 * ca - 0.025 * Math.abs(sa) - crease + 0.04 * Math.sin(u * PI);
        col[vi * 3] = shade; col[vi * 3 + 1] = shade * 0.985; col[vi * 3 + 2] = shade * 0.97;
      }
    }
    for (var ii = 0; ii < N; ii++) {
      for (var jj = 0; jj < R; jj++) {
        var A = ii * (R + 1) + jj;
        var Bv = A + 1;
        var C = (ii + 1) * (R + 1) + jj + 1;
        var D = (ii + 1) * (R + 1) + jj;
        idx.push(A, Bv, C, A, C, D);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  var PALM_STATIONS = [
    [-0.020, 0.0260, 0.0156, 0.0000],
    [0.000, 0.0295, 0.0178, 0.0000],
    [0.018, 0.0345, 0.0197, 0.0004],
    [0.040, 0.0405, 0.0210, 0.0008],
    [0.062, 0.0426, 0.0210, 0.0008],
    [0.080, 0.0418, 0.0196, 0.0000],
    [0.092, 0.0392, 0.0171, -0.0018],
    [0.100, 0.0345, 0.0128, -0.0040]
  ];
  function palmProfile(x) {
    var st = PALM_STATIONS;
    if (x <= st[0][0]) return { hy: st[0][1], hz: st[0][2], cz: st[0][3] };
    var last = st.length - 1;
    if (x >= st[last][0]) return { hy: st[last][1], hz: st[last][2], cz: st[last][3] };
    for (var i = 0; i < last; i++) {
      if (x <= st[i + 1][0]) {
        var t = (x - st[i][0]) / (st[i + 1][0] - st[i][0]);
        return {
          hy: lerp(st[i][1], st[i + 1][1], t),
          hz: lerp(st[i][2], st[i + 1][2], t),
          cz: lerp(st[i][3], st[i + 1][3], t)
        };
      }
    }
    return { hy: st[last][1], hz: st[last][2], cz: st[last][3] };
  }
  function buildPalmGeometry(THREE, side) {
    var N = 20, R = 24;
    var x0 = -0.020, x1 = 0.100;
    var ringVerts = (N + 1) * (R + 1);
    var pos = new Float32Array((ringVerts + 2) * 3);
    var uv = new Float32Array((ringVerts + 2) * 2);
    var col = new Float32Array((ringVerts + 2) * 3);
    var idx = [];
    var e = 0.74;
    for (var i = 0; i <= N; i++) {
      var t = i / N;
      var x = lerp(x0, x1, t);
      var prof = palmProfile(x);
      for (var j = 0; j <= R; j++) {
        var a = (j / R) * TAU;
        var ca = Math.cos(a), sa = Math.sin(a);
        var yy = Math.sign(ca) * Math.pow(Math.abs(ca), e) * prof.hy;
        var zz = prof.cz + Math.sign(sa) * Math.pow(Math.abs(sa), e) * prof.hz;
        var vi = i * (R + 1) + j;
        pos[vi * 3] = x;
        pos[vi * 3 + 1] = side * yy;
        pos[vi * 3 + 2] = zz;
        uv[vi * 2] = j / R * 3.0;
        uv[vi * 2 + 1] = t * 3.2;
        var shade = 0.905 + 0.07 * (0.5 + 0.5 * Math.sin(a)) + 0.035 * Math.sin(PI * t);
        col[vi * 3] = shade; col[vi * 3 + 1] = shade * 0.985; col[vi * 3 + 2] = shade * 0.97;
      }
    }
    // Closed front/back caps so the palm never shows its dark interior between fingers.
    var capFront = ringVerts, capBack = ringVerts + 1;
    var pf = palmProfile(x1), pb = palmProfile(x0);
    pos[capFront * 3] = x1; pos[capFront * 3 + 1] = 0; pos[capFront * 3 + 2] = pf.cz;
    pos[capBack * 3] = x0; pos[capBack * 3 + 1] = 0; pos[capBack * 3 + 2] = pb.cz;
    uv[capFront * 2] = 0.5; uv[capFront * 2 + 1] = 0.5;
    uv[capBack * 2] = 0.5; uv[capBack * 2 + 1] = 0.5;
    col[capFront * 3] = col[capFront * 3 + 1] = col[capFront * 3 + 2] = 0.86;
    col[capBack * 3] = col[capBack * 3 + 1] = col[capBack * 3 + 2] = 0.84;

    for (var ii = 0; ii < N; ii++) {
      for (var jj = 0; jj < R; jj++) {
        var A = ii * (R + 1) + jj;
        var B = A + 1;
        var C = (ii + 1) * (R + 1) + jj + 1;
        var D = (ii + 1) * (R + 1) + jj;
        if (side > 0) idx.push(A, B, C, A, C, D);
        else idx.push(A, C, B, A, D, C);
      }
    }
    for (var jc = 0; jc < R; jc++) {
      var frontA = N * (R + 1) + jc, frontB = frontA + 1;
      var backA = jc, backB = jc + 1;
      if (side > 0) {
        idx.push(capFront, frontA, frontB);
        idx.push(capBack, backB, backA);
      } else {
        idx.push(capFront, frontB, frontA);
        idx.push(capBack, backA, backB);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function superQuadGeometry(THREE, hx, hy, hz, e, lon, lat) {
    var g = new THREE.SphereGeometry(1, lon || 20, lat || 12);
    var p = g.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i,
        Math.sign(x) * Math.pow(Math.abs(x), e) * hx,
        Math.sign(y) * Math.pow(Math.abs(y), e) * hy,
        Math.sign(z) * Math.pow(Math.abs(z), e) * hz);
    }
    p.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  }

  function cylinderXGeometry(THREE, radiusY, radiusZ, length, seg, open) {
    var g = new THREE.CylinderGeometry(1, 1, 1, seg || 24, 1, !!open);
    g.scale(radiusY, length, radiusZ);
    g.rotateZ(-PI / 2);
    return g;
  }
  function torusXGeometry(THREE, radiusY, radiusZ, tube, radial, tubular) {
    var g = new THREE.TorusGeometry(radiusY, tube, radial || 8, tubular || 28);
    g.scale(radiusZ / radiusY, 1, 1);
    g.rotateY(PI / 2);
    return g;
  }

  function roundedRectShape(THREE, w, h, r) {
    var s = new THREE.Shape();
    var x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }
  // Extruded rounded box: width along X, depth along Z, height along Y.
  function roundedBoxGeometry(THREE, w, h, d, r, bevel) {
    var b = Math.min(bevel || 0.003, d * 0.2, h * 0.2, w * 0.2);
    var shape = roundedRectShape(THREE, w, d, Math.min(r || 0.004, w * 0.45, d * 0.45));
    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.001, h - 2 * b), bevelEnabled: b > 0, bevelSegments: 2,
      bevelSize: b, bevelThickness: b, curveSegments: 3, steps: 1
    });
    geo.translate(0, 0, -(h - 2 * b) / 2);
    geo.rotateX(PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  /* ------------------------------------------------------------------ *
   * Materials
   * ------------------------------------------------------------------ */
  function makeMaterials(THREE) {
    var cloth = makeClothTextures(THREE);
    var glove = makeGloveTextures(THREE);
    cloth.colorMap.repeat.set(1, 1);
    glove.colorMap.repeat.set(1, 1);
    var mats = {};

    mats.glove = new THREE.MeshStandardMaterial({
      color: PALETTE.glove, roughness: 0.40, metalness: 0.0,
      map: glove.colorMap, normalMap: glove.normalMap,
      normalScale: new THREE.Vector2(0.20, 0.20),
      vertexColors: true, envMapIntensity: 0.8,
      emissive: new THREE.Color(0x03101f), emissiveIntensity: 0.26
    });
    mats.gloveSolid = new THREE.MeshStandardMaterial({
      color: PALETTE.glove, roughness: 0.38, metalness: 0.0,
      normalMap: glove.normalMap, normalScale: new THREE.Vector2(0.16, 0.16),
      envMapIntensity: 0.8,
      emissive: new THREE.Color(0x03101f), emissiveIntensity: 0.26
    });
    mats.glovePad = new THREE.MeshStandardMaterial({
      color: PALETTE.glovePad, roughness: 0.50, metalness: 0.0,
      normalMap: glove.normalMap, normalScale: new THREE.Vector2(0.16, 0.16),
      envMapIntensity: 0.7,
      emissive: new THREE.Color(0x020b17), emissiveIntensity: 0.22
    });
    mats.gloveDark = new THREE.MeshStandardMaterial({
      color: PALETTE.gloveDark, roughness: 0.48, metalness: 0.0,
      emissive: new THREE.Color(0x020a15), emissiveIntensity: 0.18
    });
    mats.gloveSeam = new THREE.MeshStandardMaterial({
      color: PALETTE.gloveSeam, roughness: 0.56, metalness: 0.0,
      emissive: new THREE.Color(0x010812), emissiveIntensity: 0.14
    });
    mats.sleeve = new THREE.MeshStandardMaterial({
      color: PALETTE.sleeve, roughness: 0.92, metalness: 0.0,
      map: cloth.colorMap, normalMap: cloth.normalMap,
      normalScale: new THREE.Vector2(0.82, 0.82),
      vertexColors: true, envMapIntensity: 0.45,
      emissive: new THREE.Color(0x18150f), emissiveIntensity: 0.30
    });
    mats.amber = new THREE.MeshStandardMaterial({
      color: PALETTE.amber, roughness: 0.48, metalness: 0.12,
      emissive: new THREE.Color(0x2f1302), emissiveIntensity: 0.36,
      envMapIntensity: 0.7
    });
    mats.amberDark = new THREE.MeshStandardMaterial({
      color: PALETTE.amberDark, roughness: 0.54, metalness: 0.16,
      emissive: new THREE.Color(0x1e0b02), emissiveIntensity: 0.30
    });
    mats.ribbed = new THREE.MeshStandardMaterial({
      color: PALETTE.ribbed, roughness: 0.66, metalness: 0.0,
      emissive: new THREE.Color(0x020b16), emissiveIntensity: 0.22
    });
    mats.ribbedRidge = new THREE.MeshStandardMaterial({
      color: PALETTE.ribbedRidge, roughness: 0.58, metalness: 0.0,
      emissive: new THREE.Color(0x031020), emissiveIntensity: 0.22
    });
    mats.magBody = new THREE.MeshStandardMaterial({
      color: PALETTE.magBody, roughness: 0.38, metalness: 0.72,
      emissive: new THREE.Color(0x05080c), emissiveIntensity: 0.55,
      envMapIntensity: 0.8
    });
    mats.magPlate = new THREE.MeshStandardMaterial({
      color: PALETTE.magPlate, roughness: 0.46, metalness: 0.62,
      emissive: new THREE.Color(0x07090c), emissiveIntensity: 0.45
    });
    mats.magDark = new THREE.MeshStandardMaterial({
      color: PALETTE.magDark, roughness: 0.55, metalness: 0.4,
      emissive: new THREE.Color(0x020304), emissiveIntensity: 0.3
    });
    mats.brass = new THREE.MeshStandardMaterial({
      color: PALETTE.brass, roughness: 0.30, metalness: 0.84,
      emissive: new THREE.Color(0x3a2404), emissiveIntensity: 0.75,
      envMapIntensity: 0.9
    });
    mats.brassBright = new THREE.MeshStandardMaterial({
      color: PALETTE.brassBright, roughness: 0.24, metalness: 0.86,
      emissive: new THREE.Color(0x4a2d06), emissiveIntensity: 0.8
    });
    mats.steel = new THREE.MeshStandardMaterial({
      color: PALETTE.steel, roughness: 0.32, metalness: 0.8,
      emissive: new THREE.Color(0x0b0d0f), emissiveIntensity: 0.35
    });
    return mats;
  }

  /* ------------------------------------------------------------------ *
   * Hand parts
   * ------------------------------------------------------------------ */
  var FINGER_DEFS = [
    { name: 'index', x: 0.0855, y: 0.0315, z: -0.0010, radius: 0.0087, lengths: [0.042, 0.027, 0.022], spread: 0.070 },
    { name: 'middle', x: 0.0870, y: 0.0105, z: 0.0004, radius: 0.0091, lengths: [0.045, 0.029, 0.023], spread: 0.008 },
    { name: 'ring', x: 0.0862, y: -0.0105, z: 0.0004, radius: 0.0085, lengths: [0.042, 0.027, 0.022], spread: -0.024 },
    { name: 'pinky', x: 0.0835, y: -0.0315, z: -0.0010, radius: 0.0077, lengths: [0.034, 0.021, 0.019], spread: -0.078 }
  ];
  var RIGHT_CURLS_IDLE = {
    index: [0.34, 0.64, 0.35],
    middle: [0.96, 1.13, 0.55],
    ring: [0.99, 1.12, 0.55],
    pinky: [1.02, 1.10, 0.52]
  };
  var RIGHT_CURLS_FIRE = {
    index: [0.98, 1.10, 0.46],
    middle: [0.96, 1.13, 0.55],
    ring: [0.99, 1.12, 0.55],
    pinky: [1.02, 1.10, 0.52]
  };
  var LEFT_CURLS_GRIP = {
    index: [0.91, 0.87, 0.54],
    middle: [0.99, 0.91, 0.55],
    ring: [1.03, 0.93, 0.55],
    pinky: [1.05, 0.94, 0.52]
  };
  var LEFT_CURLS_GRIP_SLIDE = {
    index: [0.40, 0.58, 0.36],
    middle: [0.46, 0.62, 0.36],
    ring: [0.48, 0.64, 0.36],
    pinky: [0.48, 0.66, 0.38]
  };
  var THUMB_R_POINTS = [
    [0.020, 0.031, -0.004], [0.042, 0.043, -0.010], [0.064, 0.060, -0.030],
    [0.078, 0.060, -0.056], [0.090, 0.055, -0.078]
  ];
  var THUMB_L_POINTS = [
    [0.018, -0.032, -0.004], [0.036, -0.047, -0.003], [0.060, -0.063, -0.001],
    [0.083, -0.073, 0.002], [0.104, -0.079, 0.006]
  ];
  var THUMB_R_RADII = [0.0165, 0.0142, 0.0122, 0.0110, 0.0094];
  var THUMB_L_RADII = [0.0155, 0.0135, 0.0118, 0.0106, 0.0092];

  function makeDigitGroup(THREE, name, geo, mat) {
    var g = new THREE.Group();
    g.name = name;
    var mesh = new THREE.Mesh(geo, mat);
    mesh.name = name + ' mesh';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    g.add(mesh);
    g.userData.mesh = mesh;
    return g;
  }

  function createGloveCuff(THREE, mats) {
    var g = new THREE.Group();
    g.name = 'Rolled glove cuff';
    function add(geo, mat, name, x) {
      var m = new THREE.Mesh(geo, mat);
      m.name = name; m.position.x = x; m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
      g.add(m); return m;
    }
    // Short glove wrist, a soft wrist plug that fills the cuff opening, and the rolled cuff.
    add(superQuadGeometry(THREE, 0.0285, 0.0252, 0.0194, 0.86, 20, 12), mats.gloveSolid, 'Glove wrist plug', -0.004);
    add(cylinderXGeometry(THREE, 0.0246, 0.0188, 0.042, 22, false), mats.gloveSolid, 'Glove wrist base', -0.003);
    add(torusXGeometry(THREE, 0.0298, 0.0238, 0.0048, 9, 26), mats.gloveSolid, 'Glove rolled cuff', -0.005);
    add(torusXGeometry(THREE, 0.0282, 0.0222, 0.0034, 8, 24), mats.gloveSolid, 'Glove cuff second roll', -0.0138);
    add(torusXGeometry(THREE, 0.0302, 0.0242, 0.0016, 7, 26), mats.gloveDark, 'Glove cuff seam', -0.0190);
    return g;
  }

  // Independent sleeve seal: ribbed elastic sock + amber band. Origin = wrist joint,
  // local +X points toward the hand, local -X runs down the sleeve.
  function createSleeveCuff(THREE, mats) {
    var g = new THREE.Group();
    g.name = 'Sealed hazmat cuff (amber)';
    function add(geo, mat, name, x) {
      var m = new THREE.Mesh(geo, mat);
      m.name = name; m.position.x = x; m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
      g.add(m); return m;
    }
    // Ribbed elastic sock tucked into the rolled glove cuff.
    add(cylinderXGeometry(THREE, 0.0282, 0.0234, 0.040, 22, false), mats.ribbed, 'Ribbed elastic sock', -0.027);
    for (var i = 0; i < 6; i++) {
      var x = -0.0425 + i * 0.0060;
      add(torusXGeometry(THREE, 0.0290, 0.0242, 0.0018, 6, 22), mats.ribbedRidge, 'Ribbed sock ridge ' + i, x);
      add(torusXGeometry(THREE, 0.0288, 0.0240, 0.0009, 5, 20), mats.gloveDark, 'Ribbed sock valley ' + i, x + 0.0030);
    }
    // Amber / orange sealed cuff band.
    var bandX = -0.0605;
    add(cylinderXGeometry(THREE, 0.0392, 0.0332, 0.026, 28, false), mats.amber, 'Amber sealed cuff band', bandX);
    add(torusXGeometry(THREE, 0.0393, 0.0333, 0.0030, 8, 28), mats.amber, 'Amber band rim outer', bandX + 0.0102);
    add(torusXGeometry(THREE, 0.0393, 0.0333, 0.0030, 8, 28), mats.amber, 'Amber band rim inner', bandX - 0.0102);
    add(torusXGeometry(THREE, 0.0400, 0.0339, 0.0021, 7, 28), mats.amberDark, 'Amber band centre groove', bandX + 0.001);
    var clasp = new THREE.Mesh(superQuadGeometry(THREE, 0.0115, 0.012, 0.0028, 0.42, 18, 10), mats.amberDark);
    clasp.name = 'Amber cuff latch'; clasp.position.set(bandX, -0.003, 0.0342);
    clasp.castShadow = false; clasp.receiveShadow = false; clasp.frustumCulled = false;
    g.add(clasp);
    var slot = new THREE.Mesh(superQuadGeometry(THREE, 0.0056, 0.0024, 0.0012, 0.45, 14, 8), mats.magDark);
    slot.name = 'Amber cuff latch slot'; slot.position.set(bandX, -0.003, 0.0370);
    slot.castShadow = false; slot.receiveShadow = false; slot.frustumCulled = false;
    g.add(slot);
    return g;
  }

  function buildHandRig(THREE, mats, side, name) {
    var hand = new THREE.Group();
    hand.name = name;

    var palm = new THREE.Mesh(buildPalmGeometry(THREE, side), mats.glove);
    palm.name = name + ' palm'; palm.frustumCulled = false; palm.castShadow = false; palm.receiveShadow = false;
    hand.add(palm);

    // Raised dorsal knuckle guard.
    var pad = new THREE.Mesh(superQuadGeometry(THREE, 0.025, 0.0295, 0.0028, 0.64, 22, 12), mats.glovePad);
    pad.name = name + ' knuckle guard';
    pad.position.set(0.066, 0, 0.0192);
    pad.rotation.z = -0.03 * side;
    pad.frustumCulled = false; pad.castShadow = false; pad.receiveShadow = false;
    hand.add(pad);

    var digits = [];
    var fingerMap = {};
    for (var i = 0; i < FINGER_DEFS.length; i++) {
      var def = FINGER_DEFS[i];
      var entry = {
        def: def, side: side,
        curls: [0, 0, 0]
      };
      var initial = side > 0 ? (i === 0 ? RIGHT_CURLS_IDLE.index : RIGHT_CURLS_IDLE[def.name]) : LEFT_CURLS_GRIP[def.name];
      entry.curls = initial.slice();
      var fgeo = buildFingerGeometry(THREE, side, def, entry.curls);
      entry.group = makeDigitGroup(THREE, name + ' ' + def.name, fgeo, mats.glove);
      entry.mesh = entry.group.userData.mesh;
      hand.add(entry.group);
      digits.push(entry.group);
      fingerMap[def.name] = entry;
    }

    // Thumb.
    var thumbPts = (side > 0 ? THUMB_R_POINTS : THUMB_L_POINTS);
    var thumbRadii = (side > 0 ? THUMB_R_RADII : THUMB_L_RADII);
    var tgeo = buildThumbGeometry(THREE, thumbPts, thumbRadii);
    var thumbGroup = makeDigitGroup(THREE, name + ' thumb', tgeo, mats.glove);
    hand.add(thumbGroup);
    digits.push(thumbGroup);

    // Thenar pad blending thumb into palm.
    var thenar = new THREE.Mesh(superQuadGeometry(THREE, 0.024, 0.0155, 0.0165, 0.62, 18, 10), mats.gloveSolid);
    thenar.name = name + ' thenar';
    thenar.position.set(0.033, side * 0.030, -0.006);
    thenar.rotation.x = side * 0.28; thenar.rotation.z = side * 0.18;
    thenar.frustumCulled = false; thenar.castShadow = false; thenar.receiveShadow = false;
    hand.add(thenar);

    var cuff = createGloveCuff(THREE, mats);
    hand.add(cuff);

    hand.userData.palm = palm;
    hand.userData.fingerMap = fingerMap;
    hand.userData.cuff = cuff;

    function setFingerCurls(fingerMapRef, curlsByName, threshold) {
      for (var k = 0; k < FINGER_DEFS.length; k++) {
        var nm = FINGER_DEFS[k].name;
        var ent = fingerMapRef[nm];
        var target = curlsByName[nm];
        var delta = Math.max(Math.abs(target[0] - ent.curls[0]), Math.abs(target[1] - ent.curls[1]), Math.abs(target[2] - ent.curls[2]));
        if (delta > (threshold || 0.003)) {
          var ng = buildFingerGeometry(THREE, side, ent.def, target);
          ent.mesh.geometry.dispose();
          ent.mesh.geometry = ng;
          ent.curls[0] = target[0]; ent.curls[1] = target[1]; ent.curls[2] = target[2];
        }
      }
    }
    return { group: hand, digits: digits, fingerMap: fingerMap, thumbGroup: thumbGroup, setCurls: setFingerCurls };
  }

  /* ------------------------------------------------------------------ *
   * Sleeve tube
   * ------------------------------------------------------------------ */
  function createSleeveTube(THREE, mat, lengthSeg, radialSeg, name) {
    var L = lengthSeg || 34, R = radialSeg || 22;
    var count = (L + 1) * (R + 1);
    var pos = new Float32Array(count * 3);
    var uv = new Float32Array(count * 2);
    var col = new Float32Array(count * 3);
    var idx = [];
    for (var i = 0; i <= L; i++) {
      for (var j = 0; j <= R; j++) {
        var vi = i * (R + 1) + j;
        uv[vi * 2] = (j / R) * 2.2;
        uv[vi * 2 + 1] = (i / L) * 5.0;
      }
    }
    for (i = 0; i < L; i++) {
      for (j = 0; j < R; j++) {
        var A = i * (R + 1) + j, B = A + 1;
        var C = (i + 1) * (R + 1) + j + 1, D = (i + 1) * (R + 1) + j;
        idx.push(A, B, C, A, C, D);
      }
    }
    var geo = new THREE.BufferGeometry();
    var posAttr = new THREE.BufferAttribute(pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    var mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;

    var S = new THREE.Vector3(), C1 = new THREE.Vector3(), C2 = new THREE.Vector3(), W = new THREE.Vector3();
    var P = new THREE.Vector3(), T = new THREE.Vector3();
    var Ns = [], Bs = [], Ps = [];
    for (i = 0; i <= L; i++) { Ns.push(new THREE.Vector3()); Bs.push(new THREE.Vector3()); Ps.push(new THREE.Vector3()); }
    var prevN = new THREE.Vector3();

    function update(shoulder, wrist, xAxis, yAxis) {
      S.copy(shoulder); W.copy(wrist);
      var dl = S.distanceTo(W);
      // Control points: gentle arc from the off-screen shoulder, tangent to the cuff.
      C1.copy(S).addScaledVector(W.clone().sub(S), 0.34);
      C1.y += 0.018; C1.z -= 0.012;
      C2.copy(W).addScaledVector(xAxis, -dl * 0.25);

      // Sample Bezier.
      for (var k = 0; k <= L; k++) {
        var t = k / L, it = 1 - t;
        var b0 = it * it * it, b1 = 3 * it * it * t, b2 = 3 * it * t * t, b3 = t * t * t;
        Ps[k].set(
          b0 * S.x + b1 * C1.x + b2 * C2.x + b3 * W.x,
          b0 * S.y + b1 * C1.y + b2 * C2.y + b3 * W.y,
          b0 * S.z + b1 * C1.z + b2 * C2.z + b3 * W.z
        );
      }
      // Frames, transported from the wrist backward so the cuff lines up with the hand.
      prevN.copy(yAxis);
      for (k = L; k >= 0; k--) {
        var t2 = k / L, it2 = 1 - t2;
        if (k === L) {
          T.copy(xAxis).normalize();
        } else {
          T.set(
            3 * it2 * it2 * (C1.x - S.x) + 6 * it2 * t2 * (C2.x - C1.x) + 3 * t2 * t2 * (W.x - C2.x),
            3 * it2 * it2 * (C1.y - S.y) + 6 * it2 * t2 * (C2.y - C1.y) + 3 * t2 * t2 * (W.y - C2.y),
            3 * it2 * it2 * (C1.z - S.z) + 6 * it2 * t2 * (C2.z - C1.z) + 3 * t2 * t2 * (W.z - C2.z)
          ).normalize();
        }
        // Project previous normal onto the plane perpendicular to the tangent.
        prevN.addScaledVector(T, -prevN.dot(T));
        if (prevN.lengthSq() < 1e-6) prevN.set(0, 1, 0).addScaledVector(T, -T.y);
        prevN.normalize();
        Ns[k].copy(prevN);
        Bs[k].crossVectors(T, Ns[k]).normalize();
      }

      for (var kk = 0; kk <= L; kk++) {
        var tt = kk / L;
        var ry = 0.0350 + 0.0298 * Math.pow(1 - tt, 0.78);
        var rz = ry * 0.84;
        var cuffBunch = smooth(0.46, 0.86, tt) * (1 - smooth(0.948, 1.0, tt) * 0.95);
        var elbowBunch = Math.exp(-Math.pow((tt - 0.37) / 0.16, 2));
        var midBunch = Math.exp(-Math.pow((tt - 0.63) / 0.10, 2));
        var lowBunch = smooth(0.06, 0.22, tt) * Math.exp(-Math.pow((tt - 0.24) / 0.11, 2));
        var center = Ps[kk], N = Ns[kk], B = Bs[kk];
        for (var jj = 0; jj <= R; jj++) {
          var a = (jj / R) * TAU;
          var r1 = Math.sin(tt * 64 + 2.45 * Math.sin(a * 2 + 0.45) + 1.0 * Math.sin(a * 3 + tt * 14 + 0.3));
          var r1s = Math.sign(r1) * Math.pow(Math.abs(r1), 0.72);
          var r2 = Math.sin(tt * 35 + 1.95 * Math.cos(a * 2 - tt * 8.0) + 0.65 * a);
          var r2s = Math.sign(r2) * Math.pow(Math.abs(r2), 0.78);
          var r3 = Math.sin(a * 4 + tt * 29 + 1.55 * Math.sin(a * 2 + tt * 11));
          var fold = 0.145 * cuffBunch * r1s + 0.088 * elbowBunch * r2s + 0.060 * midBunch * r1s + 0.042 * lowBunch * r2s + 0.022 * (0.25 + 0.75 * tt) * r3;
          fold *= 1 - smooth(0.948, 1.0, tt) * 0.95;
          var mod = 1 + fold;
          var ca = Math.cos(a), sa = Math.sin(a);
          var vi = kk * (R + 1) + jj;
          pos[vi * 3] = center.x + N.x * ca * ry * mod + B.x * sa * rz * mod;
          pos[vi * 3 + 1] = center.y + N.y * ca * ry * mod + B.y * sa * rz * mod;
          pos[vi * 3 + 2] = center.z + N.z * ca * ry * mod + B.z * sa * rz * mod;
          var shade = 0.945 - 1.65 * Math.min(0, fold) + 0.16 * Math.max(0, fold) + 0.025 * sa;
          shade = clamp(shade, 0.66, 1.07);
          col[vi * 3] = shade;
          col[vi * 3 + 1] = shade * 0.985;
          col[vi * 3 + 2] = shade * 0.95;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.computeVertexNormals();
      geo.attributes.normal.needsUpdate = true;
      geo.computeBoundingSphere();
    }
    return { mesh: mesh, update: update };
  }

  /* ------------------------------------------------------------------ *
   * Magazine
   * ------------------------------------------------------------------ */
  function createMagazine(THREE, mats) {
    var g = new THREE.Group();
    g.name = 'M1911 magazine';
    function add(geo, mat, name, x, y, z) {
      var m = new THREE.Mesh(geo, mat);
      m.name = name; m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false;
      g.add(m); return m;
    }
    // Origin = top centre of the magazine; body hangs down -Y.
    add(roundedBoxGeometry(THREE, 0.032, 0.102, 0.043, 0.005, 0.0028), mats.magBody, 'Magazine body', 0, -0.051, 0);
    // Feed lips and follower.
    add(roundedBoxGeometry(THREE, 0.030, 0.010, 0.040, 0.004, 0.0018), mats.magPlate, 'Magazine feed lips', 0, -0.006, 0.001);
    add(roundedBoxGeometry(THREE, 0.026, 0.008, 0.014, 0.003, 0.0015), mats.magDark, 'Magazine follower', 0, -0.002, 0.012);
    // Top round (brass, pointing forward -Z).
    var roundGeo = new THREE.CylinderGeometry(0.0074, 0.0079, 0.030, 18);
    roundGeo.rotateX(PI / 2);
    add(roundGeo, mats.brass, 'Top cartridge case', 0.001, 0.003, -0.008);
    var tipGeo = new THREE.SphereGeometry(0.0074, 14, 10);
    tipGeo.scale(0.94, 0.94, 1.85);
    add(tipGeo, mats.brassBright, 'Top cartridge bullet', 0.001, 0.003, -0.0280);
    var rimGeo = new THREE.CylinderGeometry(0.0082, 0.0082, 0.003, 18);
    rimGeo.rotateX(PI / 2);
    add(rimGeo, mats.brassBright, 'Cartridge rim', 0.001, 0.003, 0.0065);
    // Baseplate, wider than the body.
    add(roundedBoxGeometry(THREE, 0.043, 0.012, 0.061, 0.010, 0.0032), mats.magPlate, 'Magazine baseplate', 0, -0.108, -0.001);
    add(roundedBoxGeometry(THREE, 0.030, 0.009, 0.012, 0.003, 0.002), mats.magBody, 'Magazine front lip', 0, -0.109, -0.032);
    // Witness holes and a stamped side rib (both sides).
    for (var side = -1; side <= 1; side += 2) {
      for (var i = 0; i < 4; i++) {
        var hole = add(superQuadGeometry(THREE, 0.0012, 0.0032, 0.0021, 0.65, 10, 6), mats.magDark,
          'Witness hole', side * 0.0163, -0.026 - i * 0.019, -0.006);
        hole.name = 'Witness hole ' + i;
      }
      add(superQuadGeometry(THREE, 0.0010, 0.040, 0.0022, 0.7, 10, 6), mats.magPlate,
        'Magazine side rib', side * 0.0160, -0.062, 0.014);
    }
    g.traverse(function (o) { if (o.isMesh) o.frustumCulled = false; });
    return g;
  }

  /* ------------------------------------------------------------------ *
   * Rig factory
   * ------------------------------------------------------------------ */
  function create(THREE, options) {
    if (!THREE) throw new Error('PistolHands.create requires THREE');
    options = options || {};
    var C = CONSTANTS;
    var F = C.framing;
    var mats = makeMaterials(THREE);

    var root = new THREE.Group();
    root.name = 'Pistol two-hand viewmodel';
    var armsRoot = new THREE.Group();
    armsRoot.name = 'Arms root';
    root.add(armsRoot);

    var gunSocket = new THREE.Group();
    gunSocket.name = 'Gun socket';
    armsRoot.add(gunSocket);

    // Attach the existing gun mount.
    var mount = options.mount || null;
    var mountPos = vec3(THREE, C.mountOffset.pos);
    var mountQuat = quatEuler(THREE, C.mountOffset.rot);
    if (mount) {
      gunSocket.add(mount);
      mount.position.copy(mountPos);
      mount.quaternion.copy(mountQuat);
    }

    // Hand frames.
    var rightBasis = quatFromBasis(THREE, C.hands.right.x, C.hands.right.y);
    var leftBasis = quatFromBasis(THREE, C.hands.left.x, C.hands.left.y);
    var rightHandRig = buildHandRig(THREE, mats, +1, 'Right hand');
    var leftHandRig = buildHandRig(THREE, mats, -1, 'Left hand');
    var rightHand = rightHandRig.group;
    var leftHand = leftHandRig.group;
    rightHand.position.copy(vec3(THREE, C.hands.right.pos));
    rightHand.quaternion.copy(rightBasis);
    leftHand.position.copy(vec3(THREE, C.hands.left.pos));
    leftHand.quaternion.copy(leftBasis);
    gunSocket.add(rightHand);
    gunSocket.add(leftHand);

    // Sleeve-side sealed cuffs pivot at each wrist, independent of finger pose.
    var rightCuffRig = new THREE.Group();
    rightCuffRig.name = 'Right sleeve cuff rig';
    rightCuffRig.add(createSleeveCuff(THREE, mats));
    var leftCuffRig = new THREE.Group();
    leftCuffRig.name = 'Left sleeve cuff rig';
    leftCuffRig.add(createSleeveCuff(THREE, mats));
    armsRoot.add(rightCuffRig);
    armsRoot.add(leftCuffRig);

    // Sleeves.
    var rightTube = createSleeveTube(THREE, mats.sleeve, C.sleeves.lengthSegments, C.sleeves.radialSegments, 'Right hazmat sleeve');
    var leftTube = createSleeveTube(THREE, mats.sleeve, C.sleeves.lengthSegments, C.sleeves.radialSegments, 'Left hazmat sleeve');
    armsRoot.add(rightTube.mesh);
    armsRoot.add(leftTube.mesh);

    // Magazines.
    var oldMagazine = createMagazine(THREE, mats);
    oldMagazine.name = 'Removed magazine';
    gunSocket.add(oldMagazine);
    oldMagazine.visible = false;

    var spareMagazine = createMagazine(THREE, mats);
    spareMagazine.name = 'Spare magazine';
    leftHand.add(spareMagazine);
    spareMagazine.visible = false;

    // Matrix forms of hand/mag calibration.
    // Magazine local axes: +Y = top, +X = width, +Z = depth. In hand space +Y maps to
    // the finger axis (+X hand), so the body hangs back toward the palm.
    var HOLD_LOCAL = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 0, -1)
    );
    HOLD_LOCAL.setPosition(vec3(THREE, C.hands.hold.pos));
    var HOLD_INV = HOLD_LOCAL.clone().invert();
    var holdPose = decomposePose(THREE, HOLD_LOCAL);
    spareMagazine.position.copy(holdPose.p);
    spareMagazine.quaternion.copy(holdPose.q);
    spareMagazine.scale.set(1, 1, 1);

    var MAG_SEAT = matFromPosQuat(THREE, vec3(THREE, C.hands.magSeat.pos), quatEulerArray(THREE, C.hands.magSeat.rot));
    function quatEulerArray(T, a) { return new T.Quaternion().setFromEuler(new T.Euler(a[0], a[1], a[2], 'XYZ')); }
    function magMatAt(inset, extraQuat, extraPos) {
      var m = new THREE.Matrix4().makeTranslation(0, -inset, 0);
      m.premultiply(MAG_SEAT);
      if (extraQuat) {
        var r = matFromPosQuat(THREE, extraPos || new THREE.Vector3(), extraQuat);
        m.multiply(r);
      } else if (extraPos) {
        m.multiply(new THREE.Matrix4().makeTranslation(extraPos.x, extraPos.y, extraPos.z));
      }
      return m;
    }
    function handForMag(magM) {
      return decomposePose(THREE, new THREE.Matrix4().multiplyMatrices(magM, HOLD_INV));
    }

    // Rest / reload poses.
    var REST_POSE = { p: vec3(THREE, C.hands.left.pos), q: leftBasis.clone() };
    var LOOSE_POSE = { p: REST_POSE.p.clone().add(new THREE.Vector3(-0.010, -0.010, 0.004)), q: REST_POSE.q.clone() };
    LOOSE_POSE.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.10, 0.06, 0.12, 'XYZ')));
    var GRAB_START = handForMag(magMatAt(0));
    // Exact hand pose after pulling the old magazine fully out (including the grip-seat tilt).
    var PULL_END = handForMag(magMatAt(C.reload.pull));
    // Off-screen carry pose used between discarding the empty mag and bringing the spare up.
    var INSERT_START = handForMag(magMatAt(C.reload.insertGap));
    var CARRY_OFF = decomposePose(THREE, matFromPosQuat(
      THREE,
      INSERT_START.p.clone().add(new THREE.Vector3(-0.25, -0.32, -0.04)),
      INSERT_START.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, 0.35, 0.25, 'XYZ')))
    ));
    // Slide-rack pose: left hand rolls palm-down to the left of the slide; fingers reach
    // across the top of the slide from the left while the gun cants and pulls back slightly.
    var SLIDE_Q = quatFromBasis(THREE, [1, 0, 0], [0, 0, -1]);
    SLIDE_Q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.0, -0.10, -0.10, 'XYZ')));
    var SLIDE_GRAB = { p: new THREE.Vector3(-0.138, 0.141, 0.010), q: SLIDE_Q.clone() };
    var SLIDE_BACK = { p: new THREE.Vector3(-0.134, 0.145, 0.092), q: SLIDE_Q.clone() };
    SLIDE_BACK.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.02, -0.03, -0.03, 'XYZ')));
    var SLIDE_RELEASE = { p: new THREE.Vector3(-0.148, 0.166, 0.099), q: SLIDE_BACK.q.clone() };
    SLIDE_RELEASE.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, -0.03, -0.10, 'XYZ')));

    // Target objects for pose sampling.
    var poseA = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var poseB = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var poseOut = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var tmpPose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var tmpPose2 = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
    var tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion();
    var tmpE = new THREE.Euler();

    function sampleReloadPose(t, out) {
      t = clamp(t, 0, 1);
      var R = C.reload;
      if (t <= 0.04) return copyPose(out, REST_POSE);
      if (t < 0.10) {
        var k = smooth(0.04, 0.10, t);
        return poseLerp(out, REST_POSE, LOOSE_POSE, k, null);
      }
      if (t < 0.16) {
        var k2 = smooth(0.10, 0.16, t);
        return poseLerp(out, LOOSE_POSE, GRAB_START, k2, [-0.018, 0, 0]);
      }
      if (t < 0.30) {
        var pull = R.pull * smooth(0.165, 0.30, t);
        return copyPose(out, handForMag(magMatAt(pull)));
      }
      if (t < 0.385) {
        // Hand lets go at the exact fully-pulled pose and drops toward the off-screen carry pose.
        var k3 = smooth(0.30, 0.385, t);
        copyPose(poseA, PULL_END);
        return poseLerp(out, poseA, CARRY_OFF, k3, [-0.025, -0.01, 0.01]);
      }
      if (t < 0.565) {
        var k4 = smooth(0.385, 0.565, t);
        return poseLerp(out, CARRY_OFF, INSERT_START, k4, [-0.035, 0.012, -0.035]);
      }
      if (t < 0.645) {
        var gap = R.insertGap * (1 - smoother(clamp((t - 0.565) / 0.075, 0, 1)));
        if (t > 0.64) gap = 0;
        return copyPose(out, handForMag(magMatAt(gap)));
      }
      if (t < 0.675) {
        // Push and break contact, lifting left.
        var seated = handForMag(magMatAt(0));
        poseA.p.copy(seated.p); poseA.q.copy(seated.q);
        poseB.p.copy(seated.p).add(tmpV.set(0.006, -0.028, 0.012));
        poseB.q.copy(seated.q).multiply(tmpQ.setFromEuler(tmpE.set(-0.18, 0.10, 0.14, 'XYZ')));
        return poseLerp(out, poseA, poseB, smooth(0.645, 0.675, t), null);
      }
      if (t < 0.765) {
        var k5 = smooth(0.675, 0.755, t);
        var seated2 = handForMag(magMatAt(0));
        poseA.p.copy(seated2.p).add(tmpV.set(0.006, -0.028, 0.012));
        poseA.q.copy(seated2.q).multiply(tmpQ.setFromEuler(tmpE.set(-0.18, 0.10, 0.14, 'XYZ')));
        // Sweep up the left side of the gun, clearing the trigger guard and frame.
        return poseLerp(out, poseA, SLIDE_GRAB, k5, [-0.060, 0.012, 0.035]);
      }
      if (t < 0.80) {
        var settle = smooth(0.765, 0.80, t);
        out.p.copy(SLIDE_GRAB.p); out.p.y += 0.004 * Math.sin(PI * settle);
        out.q.copy(SLIDE_GRAB.q);
        return out;
      }
      if (t < 0.85) {
        var k6 = smoother((t - 0.80) / 0.05);
        return poseLerp(out, SLIDE_GRAB, SLIDE_BACK, k6, null);
      }
      if (t < 0.878) {
        var k7 = smooth(0.85, 0.878, t);
        return poseLerp(out, SLIDE_BACK, SLIDE_RELEASE, k7, [0, 0.008, 0]);
      }
      if (t < 0.94) {
        var k8 = smooth(0.878, 0.94, t);
        return poseLerp(out, SLIDE_RELEASE, REST_POSE, k8, [-0.055, 0.0, 0.035]);
      }
      var k9 = smooth(0.94, 1.0, t);
      return poseLerp(out, REST_POSE, REST_POSE, k9, null);
    }

    // Mutable state.
    var S = {
      time: 0,
      visible: true,
      draw: 1,
      leftDraw: 1,
      aspect: 16 / 9,
      mode: 'aim',
      reloading: false,
      reloadMix: 0,
      reloadT: 0,
      reloadProgress: 0,
      leftGripBlend: 1,
      prevKick: 0,
      kickCooldown: 0,
      recoilX: 0,
      recoilV: 0,
      triggerBlend: 0,
      triggerHold: 0,
      inputKick: 0,
      low: 0,
      sway: 0,
      weight: 0,
      stride: 0,
      lastInput: null
    };

    var AIM_POS = vec3(THREE, C.aim.pos);
    var AIM_QUAT = quatEuler(THREE, C.aim.rot);
    var reloadTiltPos = vec3(THREE, C.reload.tiltPos);

    // Scratch vectors for matrices.
    var mHandR = new THREE.Matrix4(), mHandL = new THREE.Matrix4();
    var wristR = new THREE.Vector3(), wristL = new THREE.Vector3();
    var xR = new THREE.Vector3(), yR = new THREE.Vector3(), zR = new THREE.Vector3();
    var xL = new THREE.Vector3(), yL = new THREE.Vector3(), zL = new THREE.Vector3();
    var shoulderR = vec3(THREE, C.sleeves.right), shoulderL = vec3(THREE, C.sleeves.left);
    var oldMagPose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var forearmR = vec3(THREE, C.hands.right.forearm).normalize();
    var forearmL = vec3(THREE, C.hands.left.forearm).normalize();
    var tmpF = new THREE.Vector3(), tmpUp = new THREE.Vector3(), tmpOrigin = new THREE.Vector3();
    var tmpBasisM = new THREE.Matrix4();

    function poseForearm(cuffRig, handMatrix, elbowDirGun, outAttach, outX, outY, outZ) {
      tmpOrigin.set(0, 0, 0).applyMatrix4(handMatrix); // wrist centre
      tmpF.copy(elbowDirGun).applyQuaternion(gunSocket.quaternion).normalize();
      outX.copy(tmpF).negate(); // +X points toward the hand
      tmpUp.set(0, 1, 0).applyQuaternion(gunSocket.quaternion);
      tmpUp.addScaledVector(outX, -tmpUp.dot(outX));
      if (tmpUp.lengthSq() < 1e-5) tmpUp.set(0, 0, 1).addScaledVector(outX, -outX.z);
      tmpUp.normalize();
      outZ.crossVectors(outX, tmpUp).normalize();
      outY.crossVectors(outZ, outX).normalize();
      cuffRig.position.copy(tmpOrigin).addScaledVector(tmpF, 0.006);
      tmpBasisM.makeBasis(outX, outY, outZ);
      cuffRig.quaternion.setFromRotationMatrix(tmpBasisM);
      cuffRig.updateMatrix();
      outAttach.copy(cuffRig.position).addScaledVector(outX, C.sleeves.cuffAttachX);
    }

    function framingFor(aspect) {
      var ar = clamp(aspect || F.refAspect, 0.3, 5);
      var s = ar >= F.refAspect ? 1 : clamp(Math.pow(ar / F.refAspect, F.scalePower), F.minScale, 1);
      var depthTarget = -F.center[2] / s;
      var refX = F.refNdcX, refY = F.refNdcY;
      var narrowX = F.narrowNdcX, narrowY = F.narrowNdcY;
      var kx = smooth(0.50, 1.35, ar);
      var ky = smooth(0.45, 1.20, ar);
      var nx = lerp(narrowX, refX, kx);
      var ny = lerp(narrowY, refY, ky);
      // Slightly reduce NDC x on very wide displays so the arm does not hug the edge.
      if (ar > F.refAspect) {
        var wide = smooth(F.refAspect, 21 / 9, ar);
        nx = refX - 0.025 * wide;
      }
      var halfW = depthTarget * Math.tan(F.cameraFov * 0.5 * PI / 180) * ar;
      var halfH = depthTarget * Math.tan(F.cameraFov * 0.5 * PI / 180);
      return {
        s: s,
        x: nx * halfW - s * F.center[0] + F.refOffset[0] * (0.35 + 0.65 * kx),
        y: ny * halfH - s * F.center[1] + F.refOffset[1] * (0.35 + 0.65 * ky),
        z: -depthTarget + s * (-F.center[2]) + F.refOffset[2],
        nx: nx, ny: ny
      };
    }

    function updateCurlsAndVisibility(t, reloadMix) {
      // Right index follows the trigger while firing.
      var fireK = S.triggerBlend;
      var idxTarget = [
        lerp(RIGHT_CURLS_IDLE.index[0], RIGHT_CURLS_FIRE.index[0], fireK),
        lerp(RIGHT_CURLS_IDLE.index[1], RIGHT_CURLS_FIRE.index[1], fireK),
        lerp(RIGHT_CURLS_IDLE.index[2], RIGHT_CURLS_FIRE.index[2], fireK)
      ];
      var curlsR = {
        index: idxTarget,
        middle: RIGHT_CURLS_IDLE.middle,
        ring: RIGHT_CURLS_IDLE.ring,
        pinky: RIGHT_CURLS_IDLE.pinky
      };
      rightHandRig.setCurls(rightHandRig.fingerMap, curlsR, 0.0025);

      // Left hand: grip curls while holding gun, open flat over the slide during rack.
      var rack = smooth(0.675, 0.755, t) * (1 - smooth(0.878, 0.945, t));
      rack = clamp(rack * reloadMix, 0, 1);
      var tight = smooth(0.10, 0.16, t) * (1 - smooth(0.64, 0.69, t)) * reloadMix;
      var curlsL = {};
      var names = ['index', 'middle', 'ring', 'pinky'];
      for (var i = 0; i < 4; i++) {
        var n = names[i];
        var g = LEFT_CURLS_GRIP[n], sl = LEFT_CURLS_GRIP_SLIDE[n];
        var c0 = lerp(g[0], sl[0], rack) + 0.08 * tight * (1 - rack);
        var c1 = lerp(g[1], sl[1], rack) + 0.08 * tight * (1 - rack);
        var c2 = lerp(g[2], sl[2], rack) + 0.10 * tight * (1 - rack);
        curlsL[n] = [c0, c1, c2];
      }
      leftHandRig.setCurls(leftHandRig.fingerMap, curlsL, 0.003);
    }

    function update(dt, input) {
      input = input || {};
      dt = Math.max(0, Math.min(0.1, Number(dt) || 0));
      S.lastInput = input;
      if (!root.visible) {
        S.visible = false;
        // Keep the clock advancing only when visible; state resumes where it paused.
        return;
      }
      S.visible = true;
      S.time += dt;

      var aspect = Number(input.aspect) > 0 ? Number(input.aspect) : S.aspect;
      if (Math.abs(aspect - S.aspect) > 1e-6) S.aspect = aspect;
      var ar = S.aspect;

      // Smooth draw.
      var targetDraw = clamp(input.draw === undefined ? 1 : Number(input.draw), 0, 1);
      if (!isFinite(targetDraw)) targetDraw = 1;
      S.draw += (targetDraw - S.draw) * (1 - Math.exp(-dt * 13));
      S.leftDraw += (S.draw - S.leftDraw) * (1 - Math.exp(-dt * 8.5));

      var low = clamp(Number(input.low) || 0, 0, 1);
      S.low += (low - S.low) * (1 - Math.exp(-dt * 9));
      var sway = clamp(Number(input.sway) || 0, -1.5, 1.5);
      var weight = clamp(Number(input.weight) || 0, 0, 1);
      var stride = Number(input.stride) || 0;
      var bobIn = Number(input.bob) || 0;
      S.sway = sway; S.weight = weight; S.stride = stride;

      // ---- Reload state / phase ----
      var reloading = !!input.reloading;
      var progress = clamp(Number(input.reloadProgress) || 0, 0, 1);
      if (reloading) {
        if (progress < 0) progress = 0;
      }
      S.reloading = reloading;
      var mixTarget = reloading ? 1 : 0;
      S.reloadMix += (mixTarget - S.reloadMix) * (1 - Math.exp(-dt * 22));
      if (!reloading && S.reloadMix < 0.002) S.reloadMix = 0;
      if (reloading) S.reloadT = progress;
      // If not reloading but the mix is still decaying, keep the last phase pose.
      var t = S.reloadT;
      var rm = S.reloadMix;

      // ---- Kick / recoil spring ----
      var kickIn = clamp(Number(input.kick) || 0, 0, 2);
      S.inputKick = kickIn;
      S.kickCooldown = Math.max(0, S.kickCooldown - dt);
      var spike = false;
      if (S.kickCooldown <= 0) {
        if (kickIn - S.prevKick > 0.16) spike = true;
        else if (kickIn > 0.82 && S.prevKick <= 0.82) spike = true;
      }
      if (spike && !reloading) {
        S.recoilV += C.recoil.impulse;
        S.triggerHold = 0.16;
        S.kickCooldown = 0.09;
      }
      S.prevKick = kickIn;
      S.triggerHold = Math.max(0, S.triggerHold - dt);
      var trigTarget = S.triggerHold > 0 && !reloading ? 1 : 0;
      S.triggerBlend += (trigTarget - S.triggerBlend) * (1 - Math.exp(-dt * 24));
      var K = C.recoil.springK, Cd = C.recoil.springC;
      var eq = C.recoil.follow * kickIn;
      // Sub-step the recoil spring so a slow main-game frame (dt up to 0.1s) cannot
      // invert the initial impulse; 120 Hz integration stays identical at normal frame rates.
      var springRem = dt;
      while (springRem > 1e-6) {
        var springH = Math.min(springRem, 1 / 120);
        var acc = -K * (S.recoilX - eq) - Cd * S.recoilV;
        S.recoilV += acc * springH;
        S.recoilX += S.recoilV * springH;
        springRem -= springH;
      }
      if (!isFinite(S.recoilX) || !isFinite(S.recoilV)) { S.recoilX = 0; S.recoilV = 0; }
      S.recoilX = clamp(S.recoilX, -0.35, 1.65);
      var rx = S.recoilX;

      // ---- Pose the gun socket ----
      var tiltEnv = smooth(0.0, 0.10, t) * (1 - smooth(0.87, 1.0, t)) * rm * (reloading ? 1 : (rm > 0.02 ? 1 : 0));
      // Decay tilt even when progress is held at 1 while the flag flips off.
      var tilt = tiltEnv;
      var seatPulse = bump(t, 0.605, 0.645, 0.70) * rm;
      var rackPull = smooth(0.795, 0.848, t) * (1 - smooth(0.848, 0.862, t)) * rm;
      var rackRelease = bump(t, 0.850, 0.866, 0.935) * rm;
      // While the support hand climbs to the slide the gun cants strongly to its left,
      // presenting the slide serrations to the hand and keeping the forearm low-left.
      var rackCant = smooth(0.650, 0.785, t) * (1 - smooth(0.885, 0.985, t)) * rm;

      // Idle breathing.
      var tm = S.time;
      var ir = C.motion.idleRate * TAU;
      var breathY = C.motion.idleBreathY * (Math.sin(tm * ir + 0.4) + 0.28 * Math.sin(tm * ir * 2.37 + 1.1));
      var breathX = C.motion.idleBreathX * Math.sin(tm * ir * 0.63 + 2.0);
      var breathRoll = C.motion.idleRoll * Math.sin(tm * ir * 0.71 + 0.7);

      var walkBob = C.motion.walkBob * weight * Math.cos(stride * 2);
      var walkSide = C.motion.walkSide * weight * Math.sin(stride);
      var walkRoll = C.motion.walkRoll * weight * Math.sin(stride + 0.4);

      var gx = AIM_POS.x + breathX + C.motion.swayX * sway + walkSide;
      var gy = AIM_POS.y + breathY + bobIn * (0.72 - 0.10 * weight) + walkBob;
      var gz = AIM_POS.z;

      // Reload position and tilt.
      gx += reloadTiltPos.x * tilt + 0.055 * rackCant;
      gy += reloadTiltPos.y * tilt - 0.010 * seatPulse - 0.004 * rackRelease - 0.012 * rackCant;
      gz += reloadTiltPos.z * tilt + 0.010 * rackPull - 0.105 * rackCant;

      // Recoil offsets (camera/aim space; yaw is small).
      gx += C.recoil.side * rx;
      gy += C.recoil.lift * rx;
      gz += C.recoil.back * rx;

      gunSocket.position.set(gx, gy, gz);

      // Orientation: AIM * reloadTilt * rack/seat jolt * recoil * idle/walk lean.
      tmpE.set(C.recoil.pitch * rx, C.recoil.yaw * rx, C.recoil.roll * rx, 'YXZ');
      tmpQ.setFromEuler(tmpE);
      gunSocket.quaternion.copy(AIM_QUAT).multiply(tmpQ);

      tmpE.set(
        C.reload.tiltRot[0] * tilt + 0.030 * seatPulse - 0.050 * rackPull + 0.085 * rackRelease + 0.03 * rackCant,
        C.reload.tiltRot[1] * tilt + 0.020 * rackRelease,
        C.reload.tiltRot[2] * tilt + 0.020 * seatPulse + C.reload.rackCant * rackCant,
        'YXZ'
      );
      tmpQ2.setFromEuler(tmpE);
      gunSocket.quaternion.multiply(tmpQ2);

      tmpE.set(
        breathRoll * 0.55 + walkRoll * 0.40 - C.motion.swayRoll * sway + 0.010 * weight * Math.sin(stride * 2),
        C.motion.swayYaw * sway + 0.006 * weight * Math.sin(stride),
        breathRoll + C.motion.swayRoll * sway * 0.50 + walkRoll,
        'YXZ'
      );
      tmpQ.setFromEuler(tmpE);
      gunSocket.quaternion.multiply(tmpQ);

      // ---- Left hand pose ----
      var pathPose = tmpPose;
      var finalPose = tmpPose2;
      if (rm > 0.001) {
        sampleReloadPose(t, pathPose);
        if (rm < 0.999) poseLerp(finalPose, REST_POSE, pathPose, rm, null);
        else copyPose(finalPose, pathPose);
      } else {
        copyPose(finalPose, REST_POSE);
      }
      leftHand.position.copy(finalPose.p);
      leftHand.quaternion.copy(finalPose.q);
      rightHand.position.copy(vec3(THREE, C.hands.right.pos));
      rightHand.quaternion.copy(rightBasis);

      // Left grip blend (debug + driving none of the mesh transforms directly).
      var phaseBlend;
      if (t <= 0.10) phaseBlend = 1;
      else if (t < 0.16) phaseBlend = 1 - smooth(0.10, 0.16, t);
      else if (t < 0.90) phaseBlend = 0;
      else phaseBlend = smooth(0.90, 1.0, t);
      S.leftGripBlend = clamp(1 - (1 - phaseBlend) * rm, 0, 1);
      S.reloadProgress = reloading ? t : (rm > 0.01 ? t : 0);

      // ---- Magazine visibility / transforms ----
      oldMagazine.visible = rm > 0.02 && t > 0.155 && t < 0.385;
      if (oldMagazine.visible) {
        var oldInset, oldFall = 0;
        if (t < 0.30) {
          oldInset = C.reload.pull * smooth(0.165, 0.30, t);
          copyPose(oldMagPose, decomposePose(THREE, magMatAt(oldInset)));
        } else {
          oldInset = C.reload.pull;
          oldFall = smooth(0.30, 0.385, t);
          var mOld = magMatAt(oldInset);
          var fallM = matFromPosQuat(THREE,
            new THREE.Vector3(-0.055 * oldFall, -0.34 * oldFall * oldFall - 0.05 * oldFall, 0.015 * oldFall),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35 * oldFall, 0.2 * oldFall, 0.85 * oldFall, 'XYZ')));
          mOld.multiply(fallM);
          copyPose(oldMagPose, decomposePose(THREE, mOld));
        }
        oldMagazine.position.copy(oldMagPose.p);
        oldMagazine.quaternion.copy(oldMagPose.q);
        // Fade scale slightly while dropping (does not change normals since it is a rigid child).
        var sc = 1;
        if (t >= 0.30) sc = 1;
        oldMagazine.scale.setScalar(sc);
      }
      spareMagazine.visible = rm > 0.25 && t >= 0.385 && t < 0.645;
      // It is rigidly held in the left hand; keep the calibrated hold transform.
      spareMagazine.position.copy(holdPose.p);
      spareMagazine.quaternion.copy(holdPose.q);

      // ---- Trigger / finger curls ----
      updateCurlsAndVisibility(t, rm);

      // ---- Framing root ----
      var fr = framingFor(ar);
      var drawEase = S.draw * S.draw * (3 - 2 * S.draw);
      var lowEase = S.low * S.low * (3 - 2 * S.low);
      var drop = 1 - drawEase;
      root.position.set(
        fr.x + F.drawSide * drop,
        fr.y - F.drawDrop * drop - F.lowDrop * lowEase,
        fr.z + F.drawBack * drop
      );
      root.scale.setScalar(fr.s);

      // ---- Arm tubes ----
      gunSocket.updateMatrix();
      leftHand.updateMatrix();
      rightHand.updateMatrix();
      mHandR.multiplyMatrices(gunSocket.matrix, rightHand.matrix);
      mHandL.multiplyMatrices(gunSocket.matrix, leftHand.matrix);

      // Forearm cuffs pivot at each wrist; sleeve attach points are cuff-local x = cuffAttachX.
      poseForearm(rightCuffRig, mHandR, forearmR, wristR, xR, yR, zR);
      poseForearm(leftCuffRig, mHandL, forearmL, wristL, xL, yL, zL);

      // Left sleeve lags slightly during draw / raise.
      var lag = clamp((S.leftDraw - S.draw) * 0.9, -0.14, 0.14);
      shoulderL.copy(vec3(THREE, C.sleeves.left));
      shoulderL.y += C.framing.leftDrawLag * lag;
      shoulderL.x -= 0.03 * lag;
      shoulderR.copy(vec3(THREE, C.sleeves.right));

      rightTube.update(shoulderR, wristR, xR, yR);
      leftTube.update(shoulderL, wristL, xL, yL);

      // Mode label for debug.
      if (reloading) S.mode = t < 0.10 ? 'reload-tilt' : (t < 0.385 ? 'reload-mag-out' : (t < 0.645 ? 'reload-mag-in' : (t < 0.90 ? 'reload-rack' : 'reload-return')));
      else if (S.leftGripBlend < 0.97) S.mode = 'reload-return';
      else if (S.draw < 0.5) S.mode = 'lowered';
      else if (weight > 0.12) S.mode = 'walk';
      else S.mode = 'aim';

      // Keep matrices current for callers inspecting world positions before next render.
      gunSocket.updateMatrix();
      leftHand.updateMatrix();
      rightHand.updateMatrix();
    }

    // Initial pose.
    update(0, { draw: 1, aspect: 16 / 9, kick: 0 });

    var parts = {
      rightDigits: rightHandRig.digits,
      leftDigits: leftHandRig.digits,
      rightFingers: 5,
      leftFingers: 5,
      spareMagazine: spareMagazine,
      oldMagazine: oldMagazine,
      rightSleeve: rightTube.mesh,
      leftSleeve: leftTube.mesh,
      rightCuff: rightCuffRig,
      leftCuff: leftCuffRig
    };

    // Counts.
    var counts = { meshes: 0, triangles: 0 };
    root.traverse(function (o) {
      if (o.isMesh && o.geometry) {
        counts.meshes++;
        var g = o.geometry;
        var tri = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
        counts.triangles += Math.round(tri);
      }
    });
    counts.fingers = parts.rightFingers + parts.leftFingers;

    function setVisible(v) {
      S.visible = !!v;
      root.visible = !!v;
    }

    function reset(initialDraw) {
      // Optional initial draw amount; defaults to 1 (raised) for standalone use.
      // The game passes 0 on level regeneration so the next equip raises smoothly.
      var d0 = initialDraw === undefined ? 1 : clamp(Number(initialDraw) || 0, 0, 1);
      S.time = 0; S.draw = d0; S.leftDraw = d0; S.low = 0; S.sway = 0; S.weight = 0; S.stride = 0;
      S.reloading = false; S.reloadMix = 0; S.reloadT = 0; S.reloadProgress = 0; S.leftGripBlend = 1;
      S.prevKick = 0; S.kickCooldown = 0; S.recoilX = 0; S.recoilV = 0; S.triggerBlend = 0; S.triggerHold = 0;
      S.inputKick = 0;
      // Restore idle finger curls and hide any reload props immediately.
      rightHandRig.setCurls(rightHandRig.fingerMap, RIGHT_CURLS_IDLE, 0.001);
      leftHandRig.setCurls(leftHandRig.fingerMap, LEFT_CURLS_GRIP, 0.001);
      oldMagazine.visible = false;
      spareMagazine.visible = false;
      S.mode = d0 < 0.5 ? 'lowered' : 'aim';
      // Recompute the rest pose, root transform and mode even when called while hidden:
      // update() normally pauses for invisible rigs, so run this one zero-dt reset frame
      // with the root temporarily visible and restore visibility + state afterwards.
      var wasVisible = root.visible;
      if (!wasVisible) root.visible = true;
      update(0, { draw: d0, aspect: S.aspect, kick: 0 });
      if (!wasVisible) root.visible = false;
      S.visible = wasVisible;
      oldMagazine.visible = false;
      spareMagazine.visible = false;
    }

    function getState() {
      var gs = gunSocket, lh = leftHand;
      return {
        mode: S.mode,
        draw: +S.draw.toFixed(4),
        kick: +S.recoilX.toFixed(4),
        kickInput: +S.inputKick.toFixed(4),
        reloading: S.reloading,
        reloadProgress: +S.reloadProgress.toFixed(4),
        reloadMix: +S.reloadMix.toFixed(4),
        reloadPhase: S.mode,
        leftGripBlend: +S.leftGripBlend.toFixed(4),
        triggerBlend: +S.triggerBlend.toFixed(4),
        leftHandGroup: { pos: lh.position.toArray(), quat: lh.quaternion.toArray() },
        gunSocket: { pos: gs.position.toArray(), quat: gs.quaternion.toArray() },
        mountAttached: mount ? (mount.parent === gs) : false,
        root: { pos: root.position.toArray(), scale: root.scale.x, visible: root.visible },
        aspect: S.aspect,
        parts: {
          rightFingers: parts.rightFingers, leftFingers: parts.leftFingers,
          rightDigits: parts.rightDigits.length, leftDigits: parts.leftDigits.length,
          meshes: counts.meshes, triangles: counts.triangles,
          oldMagVisible: oldMagazine.visible, spareMagazineVisible: spareMagazine.visible
        },
        mags: {
          spareVisible: spareMagazine.visible, oldVisible: oldMagazine.visible
        }
      };
    }

    return {
      root: root,
      armsRoot: armsRoot,
      gunSocket: gunSocket,
      mount: mount,
      leftHand: leftHand,
      rightHand: rightHand,
      leftHandGroup: leftHand,
      rightHandGroup: rightHand,
      leftArm: leftTube.mesh,
      rightArm: rightTube.mesh,
      leftCuff: leftCuffRig,
      rightCuff: rightCuffRig,
      parts: parts,
      constants: CONSTANTS,
      palette: PALETTE,
      update: update,
      setVisible: setVisible,
      getState: getState,
      reset: reset
    };
  }

  global.PistolHands = {
    create: create,
    palette: PALETTE,
    constants: CONSTANTS,
    // Shared with field_arms.js, which drives the in-game viewmodels.
    builders: {
      makeMaterials: makeMaterials,
      buildHandRig: buildHandRig,
      buildFingerGeometry: buildFingerGeometry,
      buildThumbGeometry: buildThumbGeometry,
      createSleeveCuff: createSleeveCuff,
      createSleeveTube: createSleeveTube,
      cylinderXGeometry: cylinderXGeometry,
      THUMB_R_RADII: THUMB_R_RADII,
      THUMB_L_RADII: THUMB_L_RADII
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
