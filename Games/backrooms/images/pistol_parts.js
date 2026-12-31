/*
 * pistol_parts.js
 * Splits the bundled M1911 GLB into its moving assemblies.
 *
 * The source model ships as four meshes, but its slide, hammer, trigger,
 * barrel and magazine are disconnected shells. They are recovered here by
 * welding coincident vertices and grouping connected triangles.
 *
 * Gun space (metres, origin at the bounding-box centre):
 *   -Z muzzle, +X right side, +Y up.
 */
(function (global) {
  'use strict';

  // Mesh name -> { shell vertex count: assembly }. Anything unlisted is frame.
  var ASSIGN = {
    pistol_1911_1: { 1739: 'bracket' },
    pistol_1911_2: {
      2035: 'slide', 34: 'slide', 65: 'slide', 73: 'slide', 31: 'slide',
      363: 'barrel', 224: 'barrel',
      472: 'hammer', 142: 'trigger', 260: 'slideStop', 723: 'magazine'
    },
    pistol_1911_3: { 292: 'magazine', 104: 'magazine' },
    pistol_1911_4: { 8: 'slide' }
  };

  var SPEC = {
    muzzle: [0.0015, 0.0625, -0.119],
    ejection: [0.012, 0.064, -0.008],
    laser: [0.0008, 0.0240, -0.0665],
    // Top edge of the front post: the point of aim when the sights are level.
    sight: [0.0013, 0.0783, -0.103],
    rearSight: [0.0013, 0.0797, 0.0850],
    slideTravel: 0.040,
    hammerPivot: [0.001, 0.037, 0.088],
    triggerTravel: 0.0045,
    // Direction the magazine leaves the grip, bottom first.
    magazineAxis: [0, -0.935, 0.355]
  };

  function shells(mesh) {
    var position = mesh.geometry.attributes.position, index = mesh.geometry.index;
    var parent = new Int32Array(position.count), i;
    for (i = 0; i < parent.length; i++) parent[i] = i;
    function find(a) {
      while (parent[a] !== a) a = parent[a] = parent[parent[a]];
      return a;
    }
    var welded = new Map();
    for (i = 0; i < position.count; i++) {
      var key = Math.round(position.getX(i) * 1e5) + ',' + Math.round(position.getY(i) * 1e5) + ',' + Math.round(position.getZ(i) * 1e5);
      if (welded.has(key)) parent[find(i)] = find(welded.get(key));
      else welded.set(key, i);
    }
    for (i = 0; i < index.count; i += 3) {
      parent[find(index.getX(i))] = find(index.getX(i + 1));
      parent[find(index.getX(i + 1))] = find(index.getX(i + 2));
    }
    var sizes = new Map(), triangles = new Map();
    for (i = 0; i < position.count; i++) {
      var r = find(i);
      sizes.set(r, (sizes.get(r) || 0) + 1);
    }
    for (i = 0; i < index.count; i += 3) {
      var root = find(index.getX(i));
      if (!triangles.has(root)) triangles.set(root, []);
      triangles.get(root).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    }
    var out = [];
    triangles.forEach(function (list, k) { out.push({ size: sizes.get(k), index: list }); });
    return out;
  }

  // Returns a new group with one child group per assembly, or null if the
  // model does not contain the expected shells.
  function articulate(THREE, source) {
    source.updateMatrixWorld(true);
    var toSource = new THREE.Matrix4().copy(source.matrixWorld).invert();
    var gun = new THREE.Group();
    gun.name = 'M1911 Pistol';
    var assemblies = {};
    ['frame', 'slide', 'barrel', 'hammer', 'trigger', 'slideStop', 'magazine'].forEach(function (name) {
      var group = new THREE.Group();
      group.name = 'pistol ' + name;
      gun.add(group);
      assemblies[name] = group;
    });
    var hammerPivot = new THREE.Vector3().fromArray(SPEC.hammerPivot);
    assemblies.hammer.position.copy(hammerPivot);

    source.traverse(function (mesh) {
      if (!mesh.isMesh || !mesh.geometry.index) return;
      var table = ASSIGN[mesh.name] || {};
      var byAssembly = {};
      shells(mesh).forEach(function (shell) {
        var name = table[shell.size] || 'frame';
        byAssembly[name] = (byAssembly[name] || []).concat(shell.index);
      });
      var matrix = new THREE.Matrix4().multiplyMatrices(toSource, mesh.matrixWorld);
      Object.keys(byAssembly).forEach(function (name) {
        // The scope bracket wraps the slide and covers the iron sights.
        if (name === 'bracket') return;
        var geometry = new THREE.BufferGeometry();
        Object.keys(mesh.geometry.attributes).forEach(function (key) {
          geometry.setAttribute(key, mesh.geometry.attributes[key]);
        });
        geometry.setIndex(byAssembly[name]);
        var part = new THREE.Mesh(geometry, mesh.material);
        part.name = 'pistol ' + name + ' mesh';
        part.applyMatrix4(matrix);
        if (name === 'hammer') part.position.sub(hammerPivot);
        assemblies[name].add(part);
      });
    });
    var complete = Object.keys(assemblies).every(function (name) { return assemblies[name].children.length > 0; });
    if (!complete) return null;

    // Night-sight inserts on the rear blade, matching the front post.
    var glow = new THREE.MeshBasicMaterial({ color: 0x9dffb0, toneMapped: false });
    var dot = new THREE.CircleGeometry(0.00085, 12);
    [-0.0043, 0.0069].forEach(function (x) {
      var insert = new THREE.Mesh(dot, glow);
      insert.name = 'rear sight insert';
      insert.position.set(x, 0.0752, 0.0885);
      assemblies.slide.add(insert);
    });

    // Compact laser module below the dust cover.
    var housing = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.62, metalness: 0.25 });
    var lens = new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false });
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.0165, 0.0135, 0.036), housing);
    body.name = 'laser module';
    body.position.set(0.0008, 0.0250, -0.047);
    assemblies.frame.add(body);
    var clamp = new THREE.Mesh(new THREE.BoxGeometry(0.0195, 0.006, 0.024), housing);
    clamp.position.set(0.0008, 0.0340, -0.047);
    assemblies.frame.add(clamp);
    var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.004, 14), housing);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0.0008, 0.0240, -0.0662);
    assemblies.frame.add(barrel);
    var aperture = new THREE.Mesh(new THREE.CircleGeometry(0.0022, 12), lens);
    aperture.rotation.y = Math.PI;
    aperture.position.set(0.0008, 0.0240, -0.0683);
    assemblies.frame.add(aperture);
    return gun;
  }

  // Looks up the assemblies on a clone of the articulated template.
  function assembliesOf(gun) {
    var found = {};
    ['frame', 'slide', 'barrel', 'hammer', 'trigger', 'slideStop', 'magazine'].forEach(function (name) {
      found[name] = gun.getObjectByName('pistol ' + name) || null;
    });
    return found;
  }

  global.PistolParts = { articulate: articulate, assembliesOf: assembliesOf, spec: SPEC };
})(typeof window !== 'undefined' ? window : globalThis);
