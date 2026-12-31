/*
 * gun_kit.js
 * Tools for building guns from code. Shapes are drawn in millimetres as [f, y]: f forward of the
 * trigger, y above the bore. In the finished gun (metres) -Z is the muzzle, +X right, +Y up.
 *
 *   const kit = GunKit.workshop(THREE, materials);
 *   kit.side('body', 'metal', [[0, 0], [90, 0], [90, 30]], 20);
 *   const gun = kit.finish('Name', 'prefix', ['body', 'trigger']);
 */
(function (global) {
  'use strict';

  var MM = 0.001, PI = Math.PI;

  function grain(THREE, low, high, seed) {
    var size = 128, canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    var context = canvas.getContext('2d'), image = context.createImageData(size, size), s = seed;
    var next = function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (var i = 0; i < size * size; i++) {
      var v = low + (high - low) * next();
      image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = v;
      image.data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    // Handling marks: a few faint scratches.
    context.lineWidth = 0.6;
    for (var k = 0; k < 9; k++) {
      var x = next() * size, y = next() * size, a = next() * PI;
      context.strokeStyle = 'rgba(255,255,255,' + (0.05 + 0.10 * next()) + ')';
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + Math.cos(a) * 26, y + Math.sin(a) * 26);
      context.stroke();
    }
    var texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  }

  function workshop(THREE, mats) {
    var buckets = {};

    // Adds a geometry in millimetres to a part, by material.
    function put(part, material, geometry, matrix) {
      if (matrix) geometry.applyMatrix4(matrix);
      var key = part + '|' + material;
      (buckets[key] = buckets[key] || []).push(geometry.index ? geometry.toNonIndexed() : geometry);
    }
    function outline(points) {
      var shape = new THREE.Shape();
      points.forEach(function (p, i) { if (i) shape.lineTo(p[0], p[1]); else shape.moveTo(p[0], p[1]); });
      shape.closePath();
      return shape;
    }
    // A side view given thickness: across the gun, centred on x.
    function side(part, material, points, width, bevel, x, holes) {
      var shape = points instanceof THREE.Shape ? points : outline(points), b = bevel === undefined ? 1 : bevel;
      (holes || []).forEach(function (h) { shape.holes.push(outline(h)); });
      var geometry = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.01, width - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: b > 3 ? 4 : 2, curveSegments: 10
      });
      geometry.translate(0, 0, -Math.max(0.01, width - 2 * b) / 2);
      geometry.rotateY(PI / 2);
      geometry.translate(x || 0, 0, 0);
      put(part, material, geometry);
    }
    // A front view given length: along the gun, from f to f + length.
    function along(part, material, shape, f, length, bevel) {
      var b = bevel || 0;
      var geometry = new THREE.ExtrudeGeometry(shape instanceof THREE.Shape ? shape : outline(shape), {
        depth: length - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 8
      });
      geometry.translate(0, 0, -f - length + b);
      put(part, material, geometry);
    }
    // Round, along the bore. r2: radius at the front end.
    function round(part, material, f, length, r, r2, y, x, sides, open) {
      var geometry = new THREE.CylinderGeometry(r, r2 === undefined ? r : r2, length, sides || 28, 1, !!open);
      geometry.rotateX(PI / 2);
      geometry.translate(x || 0, y || 0, -f - length / 2);
      put(part, material, geometry);
    }
    // Round, across the gun.
    function pin(part, material, f, y, r, from, to, sides) {
      var geometry = new THREE.CylinderGeometry(r, r, to - from, sides || 16);
      geometry.rotateZ(PI / 2);
      geometry.translate((from + to) / 2, y, -f);
      put(part, material, geometry);
    }
    function rect(w, h, r, cx, cy) {
      var s = new THREE.Shape(), x = (cx || 0) - w / 2, y = (cy || 0) - h / 2;
      s.moveTo(x + r, y);
      s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
      s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
      return s;
    }
    function box(part, material, f, y, x, length, h, w, bevel) {
      along(part, material, rect(w, h, Math.min(w, h) * 0.12, x, y), f, length, bevel === undefined ? 0.8 : bevel);
    }
    // One mesh for each part and material, in a group for each part.
    function finish(title, prefix, parts) {
      var root = new THREE.Group(), groups = {};
      root.name = title;
      parts.forEach(function (name) {
        groups[name] = new THREE.Group();
        groups[name].name = prefix + ' ' + name;
        root.add(groups[name]);
      });
      Object.keys(buckets).forEach(function (key) {
        var at = key.split('|'), mesh = new THREE.Mesh(merge(THREE, buckets[key]), mats[at[1]]);
        mesh.name = prefix + ' ' + at[0] + ' ' + at[1];
        mesh.castShadow = mesh.receiveShadow = true;
        groups[at[0]].add(mesh);
      });
      return root;
    }
    return { put: put, outline: outline, side: side, along: along, round: round, pin: pin, rect: rect, box: box, finish: finish };
  }

  // Joins geometries, in metres, with a texture laid on along whichever axis a face looks.
  function merge(THREE, list) {
    var total = list.reduce(function (n, g) { return n + g.attributes.position.count; }, 0);
    var position = new Float32Array(total * 3), normal = new Float32Array(total * 3), uv = new Float32Array(total * 2), at = 0;
    list.forEach(function (g) {
      var p = g.attributes.position, n = g.attributes.normal;
      for (var i = 0; i < p.count; i++, at++) {
        var x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
        position[at * 3] = x * MM; position[at * 3 + 1] = y * MM; position[at * 3 + 2] = z * MM;
        normal[at * 3] = nx; normal[at * 3 + 1] = ny; normal[at * 3 + 2] = nz;
        var ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
        uv[at * 2] = (ax >= ay && ax >= az ? z : x) / 46;
        uv[at * 2 + 1] = (ay > ax && ay > az ? z : y) / 46;
      }
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }

  // Engraved lettering, filled with white, on the left (x < 0) or right of a part.
  function marking(THREE, part, lines, w, h, f, y, x, size) {
    var canvas = document.createElement('canvas'), scale = 12;
    canvas.width = w * scale; canvas.height = h * scale;
    var context = canvas.getContext('2d');
    context.fillStyle = 'rgba(226,228,222,.80)';
    context.font = '600 ' + size * scale + 'px Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    lines.forEach(function (line, i) { context.fillText(line, canvas.width / 2, canvas.height * (i + 0.5) / lines.length); });
    var texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 4;
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(w * MM, h * MM),
      new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    mesh.name = 'marking';
    mesh.rotation.y = x < 0 ? -PI / 2 : PI / 2;
    mesh.position.set(x * MM, y * MM, -f * MM);
    part.add(mesh);
  }

  global.GunKit = { grain: grain, workshop: workshop, marking: marking };
})(typeof window !== 'undefined' ? window : globalThis);
