// The other players: the suited figure from images/hazmat_avatar_data.js, given a skeleton here
// because the model has none. Only loaded once there is somebody to show.
//
// Every frame a pose is described by where things are (hips, spine, wrists, ankles) and the limbs
// are solved to reach them. Feet that carry weight stay where they were put down, hands close
// around what they hold with the grips of images/field_arms.js, and a change from one kind of
// movement to another fades out what is left of the old pose.
(function () {
  'use strict';
  // Joints in metres, soles at y 0, looking along -Z, right hand at +X. Right side only; the left mirrors it.
  const CORE = { hips: [null, 0, .95, 0], spine: ['hips', 0, 1.07, 0], chest: ['spine', 0, 1.22, 0], neck: ['chest', 0, 1.50, .02], head: ['neck', 0, 1.585, .01] };
  const SIDE = {
    clav: ['chest', .05, 1.455, .02], arm: ['clav', .205, 1.47, .035], fore: ['arm', .300, 1.205, .055], wrist: [null, .338, .985, -.020],
    leg: ['hips', .100, .90, 0], shin: ['leg', .133, .49, .030], foot: ['shin', .150, .13, .060], toe: ['foot', .160, .035, -.070]
  };
  const JOINTS = { ...CORE }, WRIST = [];
  ['L', 'R'].forEach((tail, i) => {
    for (const [name, [parent, x, y, z]] of Object.entries(SIDE)) {
      const at = [i ? x : -x, y, z];
      if (name === 'wrist') WRIST[i] = at; else JOINTS[name + tail] = [parent in SIDE ? parent + tail : parent, ...at];
    }
  });
  const NAMES = Object.keys(JOINTS), EYE = 1.66, SIZE = 1.1;
  // A foot turns about its ball when the heel comes up and about the heel when the toes do.
  const ANKLE = .13, BALL = [.035, -.13], HEEL = [.02, .09];
  const step = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k, ease = (rate, dt) => 1 - Math.exp(-rate * dt);
  const near = a => Math.atan2(Math.sin(a), Math.cos(a)), TURN = Math.PI * 2;
  let loading = null, parts = null, hands = null;

  // ------------------------------------------------------------ the model
  // Which joints move a point of the suit. Each point is first given to one joint, going along the
  // surface so that a sleeve never sticks to the body beside it, then the borders are smoothed.
  function weigh(geometry, blue) {
    const { position } = geometry.attributes, index = geometry.index.array, ids = new Int32Array(position.count), points = [], known = new Map();
    for (let i = 0; i < position.count; i++) {
      const p = [position.getX(i), position.getY(i), position.getZ(i)], key = p.map(v => Math.round(v * 5000)).join();
      if (!known.has(key)) { known.set(key, points.length); points.push(p); }
      ids[i] = known.get(key);
    }
    const count = points.length, next = Array.from({ length: count }, () => new Set());
    for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = ids[index[i + k]], b = ids[index[i + (k + 1) % 3]];
      if (a !== b) { next[a].add(b); next[b].add(a); }
    }
    const links = next.map(set => [...set]), far = new Float32Array(count).fill(99), distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    // How far it is to the glove along the suit.
    let edge = [];
    for (let i = 0; i < position.count; i++) if (blue[i] && Math.abs(points[ids[i]][0]) > .2) { far[ids[i]] = 0; edge.push(ids[i]); }
    while (edge.length) {
      const more = new Set();
      for (const a of edge) for (const b of links[a]) { const d = far[a] + distance(points[a], points[b]); if (d < far[b] - 1e-5) { far[b] = d; more.add(b); } }
      edge = [...more];
    }
    const number = Object.fromEntries(NAMES.map((name, i) => [name, i]));
    const label = points.map((p, i) => {
      const [x, y, z] = p, ax = Math.abs(x), tail = x < 0 ? 'L' : 'R';
      const straight = distance([ax, y, z], [SIDE.wrist[1], SIDE.wrist[2], SIDE.wrist[3]]);
      if (y > .70 && y < 1.60 && ax > .16 && far[i] < straight + .13 && (y < 1.36 || ax > .185 - (y - 1.36) * .18)) {
        const [, ex, ey] = SIDE.fore, along = (ax - ex) * .16 - (y - ey);
        return number[(along > 0 ? 'fore' : 'arm') + tail];
      }
      if (y > 1.60 || y > 1.50 && z < -.095) return number.head;
      if (y > 1.52 && ax < .11) return number.neck;
      if (y > 1.42 && ax > .09) return number['clav' + tail];
      if (y > 1.17) return number.chest;
      if (y > 1.03) return number.spine;
      if (y > .80 + .75 * ax) return number.hips;
      if (y > .49) return number['leg' + tail];
      if (y > .155 && !(z < -.045 && y < .21)) return number['shin' + tail];
      return number[(z < -.085 ? 'toe' : 'foot') + tail];
    });
    const wide = NAMES.length;
    let weights = new Float32Array(count * wide), other = new Float32Array(count * wide);
    label.forEach((bone, i) => { weights[i * wide + bone] = 1; });
    for (let pass = 0; pass < 22; pass++) {
      for (let i = 0; i < count; i++) {
        const near = links[i], share = .6 / (near.length || 1);
        for (let b = 0; b < wide; b++) {
          let sum = 0;
          for (const j of near) sum += weights[j * wide + b];
          other[i * wide + b] = weights[i * wide + b] * .4 + sum * share;
        }
      }
      [weights, other] = [other, weights];
    }
    const skinIndex = new Uint16Array(position.count * 4), skinWeight = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const at = ids[i], [, y, z] = points[at];
      // The mask is one hard piece.
      const all = y > 1.50 && z < -.095 || y > 1.66 ? [[number.head, 1]] : [...weights.subarray(at * wide, at * wide + wide)].map((v, b) => [b, v]).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = all.reduce((s, e) => s + e[1], 0) || 1;
      all.forEach(([bone, v], n) => { skinIndex[i * 4 + n] = bone; skinWeight[i * 4 + n] = v / sum; });
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  }

  // The gloves of the model are closed lumps. They are cut off where the blue begins.
  function gloves(geometry, material) {
    const blue = new Uint8Array(geometry.attributes.position.count), image = material.map?.image, { uv } = geometry.attributes;
    if (!image || !uv) return blue;
    const canvas = document.createElement('canvas'), size = canvas.width = canvas.height = 1024, context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size), pixel = v => clamp(Math.floor(v * size), 0, size - 1);
    for (let i = 0; i < blue.length; i++) {
      const o = (pixel(uv.getY(i)) * size + pixel(uv.getX(i))) * 4, r = data[o] / 255, b = data[o + 2] / 255;
      blue[i] = b > r * 1.5 + .08 && b > .35 && r < .5 ? 1 : 0;
    }
    return blue;
  }

  function load(THREE) {
    return loading ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'images/hazmat_avatar_data.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('hazmat_avatar_data.js is missing'));
      document.head.append(script);
    }).then(() => new Promise((resolve, reject) => {
      const text = atob(window.__HAZMAT_AVATAR_B64), bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      delete window.__HAZMAT_AVATAR_B64;
      new THREE.GLTFLoader().parse(bytes.buffer, '', resolve, reject);
    })).then(({ scene }) => {
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene), size = box.max.y - box.min.y, k = 1.90 / size;
      const place = new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().makeScale(k, k, k))
        .multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2));
      const made = [];
      scene.traverse(mesh => {
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(place), blue = gloves(geometry, mesh.material), index = geometry.index.array, kept = [];
        weigh(geometry, blue);
        for (let i = 0; i < index.length; i += 3) if (blue[index[i]] + blue[index[i + 1]] + blue[index[i + 2]] < 2) kept.push(index[i], index[i + 1], index[i + 2]);
        geometry.setIndex(kept);
        made.push({ geometry, material: mesh.material, coarse: coarse(THREE, geometry, .034) });
      });
      hands = handShapes(THREE);
      parts = made;
    });
  }

  // The same shape with fewer triangles, for someone far away: points closer together than size become one.
  function coarse(THREE, geometry, size) {
    const { position, uv, skinIndex, skinWeight } = geometry.attributes, places = new Map(), corners = new Map(), kept = [], index = [];
    // Along a seam of the texture the same point exists twice. Both keep their picture but share one place, or the seam would open.
    const place = i => {
      let key = [position.getX(i), position.getY(i), position.getZ(i)].map(v => Math.round(v / size)).join();
      if (skinIndex) { let most = 0; for (let n = 1; n < 4; n++) if (skinWeight.array[i * 4 + n] > skinWeight.array[i * 4 + most]) most = n; key += '|' + skinIndex.array[i * 4 + most]; }
      if (!places.has(key)) places.set(key, i);
      return places.get(key);
    };
    const corner = (i, home) => {
      const key = home + (uv ? '|' + Math.floor(uv.getX(i) * 6) + ',' + Math.floor(uv.getY(i) * 6) : '');
      if (!corners.has(key)) { corners.set(key, kept.length); kept.push([i, home]); }
      return corners.get(key);
    };
    const count = geometry.index ? geometry.index.count : position.count, at = i => geometry.index ? geometry.index.getX(i) : i;
    for (let i = 0; i < count; i += 3) {
      const three = [at(i), at(i + 1), at(i + 2)], homes = three.map(place);
      if (homes[0] !== homes[1] && homes[1] !== homes[2] && homes[0] !== homes[2]) index.push(...three.map((one, n) => corner(one, homes[n])));
    }
    const out = new THREE.BufferGeometry();
    for (const [name, from] of Object.entries(geometry.attributes)) {
      const { itemSize, normalized } = from, array = new from.array.constructor(kept.length * itemSize), shared = name !== 'uv' && name !== 'normal';
      kept.forEach(([own, home], to) => { for (let n = 0; n < itemSize; n++) array[to * itemSize + n] = from.array[(shared ? home : own) * itemSize + n]; });
      out.setAttribute(name, new THREE.BufferAttribute(array, itemSize, normalized));
    }
    out.setIndex(index);
    return out;
  }

  // Hands in every shape they are needed in, each one mesh. Hand space as in field_arms.js:
  // +X fingertips, +Z back of the hand.
  function handShapes(THREE) {
    const build = window.PistolHands.builders, { right, left } = window.FieldArms.poses, mats = build.makeMaterials(THREE), made = {};
    const rigs = [build.buildHandRig(THREE, mats, -1, 'left'), build.buildHandRig(THREE, mats, 1, 'right')];
    const basis = def => {
      const x = new THREE.Vector3(...def.x).normalize(), z = new THREE.Vector3(...def.z);
      z.addScaledVector(x, -z.dot(x)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
    };
    function bake(side, def, trigger) {
      const rig = rigs[side], way = side ? 1 : -1, position = [], normal = [], uv = [], color = [], index = [], v = new THREE.Vector3(), turned = new THREE.Matrix3();
      const add = (geometry, matrix, shade) => {
        const g = geometry.attributes, from = position.length / 3;
        turned.getNormalMatrix(matrix);
        for (let i = 0; i < g.position.count; i++) {
          v.fromBufferAttribute(g.position, i).applyMatrix4(matrix);
          position.push(v.x, v.y, v.z);
          v.fromBufferAttribute(g.normal, i).applyMatrix3(turned).normalize();
          normal.push(v.x, v.y, v.z);
          uv.push(g.uv ? g.uv.getX(i) : 0, g.uv ? g.uv.getY(i) : 0);
          for (const part of ['getX', 'getY', 'getZ']) color.push(shade * (g.color ? g.color[part](i) : 1));
        }
        const list = geometry.index ? geometry.index.array : Array.from({ length: g.position.count }, (_, i) => i);
        for (const i of list) index.push(from + i);
      };
      const none = new THREE.Matrix4();
      for (const [name, entry] of Object.entries(rig.fingerMap)) {
        const curls = name === 'index' && trigger || def.curls[name];
        add(build.buildFingerGeometry(THREE, way, name === 'index' ? { ...entry.def, spread: def.spread } : entry.def, curls), none, 1);
      }
      let thumb = def.thumb;
      if (!thumb) {
        const back = basis(def).invert(), at = new THREE.Vector3(...def.p);
        thumb = [[.012, way * .028, -.005], ...def.thumbAt.map(p => new THREE.Vector3(...p).sub(at).applyQuaternion(back).toArray())];
      }
      add(build.buildThumbGeometry(THREE, thumb, side ? build.THUMB_R_RADII : build.THUMB_L_RADII), none, 1);
      rig.group.updateMatrixWorld(true);
      rig.group.traverse(mesh => { if (mesh.isMesh && / palm$| thenar$|knuckle|wrist base/.test(mesh.name)) add(mesh.geometry, mesh.matrixWorld, /knuckle/.test(mesh.name) ? .72 : 1); });
      return finish(position, normal, uv, color, index);
    }
    function finish(position, normal, uv, color, index) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      geometry.setIndex(index);
      return geometry.scale(SIZE, SIZE, SIZE);
    }
    const open = { ...right.flail, spread: .1 };
    const set = [
      { rest: left.rest, fist: left.fist, open: left.flail, support: left.support, magazine: left.magazine, slide: left.slide, handguard: left.handguard, rifleMagazine: left.rifleMagazine, boltCatch: left.boltCatch, foreEnd: left.foreEnd, shell: left.shell, cap: left.cap, push: left.push, reach: left.reach },
      { rest: right.rest, fist: right.fist, open, pistol: right.pistol, m4a1: right.m4a1, shotgun: right.shotgun, taser: right.taser, water: right.water }
    ];
    // Left alone, fingers hang a little bent.
    const loose = { index: [.30, .42, .24], middle: [.38, .50, .28], ring: [.44, .56, .30], pinky: [.50, .60, .32] };
    set.forEach((shapes, side) => { for (const [name, def] of Object.entries(shapes)) made[name + side] = bake(side, name === 'rest' ? { ...def, curls: loose } : def); });
    made.pistolFire1 = bake(1, { ...right.pistol, spread: .02 }, [.40, .95, .82]);
    made.m4a1Fire1 = bake(1, { ...right.m4a1, spread: .50 }, [.36, .92, .76]);
    made.shotgunFire1 = bake(1, { ...right.shotgun, spread: .32 }, [.04, .52, .72]);
    made.taserFire1 = bake(1, { ...right.taser, spread: .16 }, [.20, .85, .72]);
    const grips = {};
    set.forEach((shapes, side) => { for (const [name, def] of Object.entries(shapes)) grips[name + side] = { p: new THREE.Vector3(...def.p).multiplyScalar(SIZE), q: basis(def) }; });
    // The cuff between glove and sleeve goes with the forearm, so that a bent wrist stays closed.
    const cuff = new THREE.SphereGeometry(1, 20, 16), ring = cuff.attributes.position;
    for (let i = 0; i < ring.count; i++) {
      const x = ring.getX(i), k = x < 0 ? 1 : .92, round = Math.pow(Math.max(0, 1 - Math.abs(x) ** 5), .5) / Math.max(.05, Math.sqrt(1 - x * x));
      ring.setXYZ(i, x < 0 ? x * .10 : x * .030, ring.getY(i) * .0345 * k * Math.min(2.4, round), ring.getZ(i) * .0310 * k * Math.min(2.4, round));
    }
    cuff.computeVertexNormals();
    cuff.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ring.count * 3).fill(.9), 3));
    cuff.scale(SIZE, SIZE, SIZE);
    const rough = Object.fromEntries(Object.entries(made).map(([name, geometry]) => [name, coarse(THREE, geometry, .012)]));
    return { made, rough, grips, material: mats.glove, cuff, roughCuff: coarse(THREE, cuff, .02) };
  }

  // The muzzle flash: a ragged star with a soft edge. One picture for all.
  let star = null;
  function burst(THREE) {
    if (star) return star;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d'), light = context.createRadialGradient(64, 64, 2, 64, 64, 62);
    light.addColorStop(0, 'rgba(255,255,255,1)');
    light.addColorStop(.22, 'rgba(255,240,205,.85)');
    light.addColorStop(.5, 'rgba(255,190,110,.28)');
    light.addColorStop(1, 'rgba(255,140,60,0)');
    context.fillStyle = light;
    context.beginPath();
    for (let i = 0; i < 18; i++) {
      const a = i * Math.PI / 9, r = i % 2 ? 24 : i % 4 ? 44 : 62;
      context.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    context.fill();
    return star = new THREE.CanvasTexture(canvas);
  }

  function label(THREE, name, color) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const context = canvas.getContext('2d');
    context.font = "64px 'VT323', monospace";
    const wide = Math.min(500, context.measureText(name).width + 56);
    context.fillStyle = 'rgba(14,18,11,.72)';
    context.fillRect(256 - wide / 2, 8, wide, 78);
    context.fillStyle = color;
    context.fillRect(256 - wide / 2, 8, 8, 78);
    context.fillStyle = '#eeeacb';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(name, 260, 50, 480);
    const map = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    sprite.scale.set(1.12, .21, 1);
    return sprite;
  }

  // ------------------------------------------------------------ one player
  function create(THREE, name, color, makeItem) {
    const group = new THREE.Group(), bones = {}, list = [], tint = new THREE.Color(color);
    group.name = 'player';
    group.rotation.order = 'YXZ';
    // Vectors for the sums of one frame, used over and over.
    const ringV = Array.from({ length: 512 }, () => new THREE.Vector3()), ringQ = Array.from({ length: 256 }, () => new THREE.Quaternion());
    let usedV = 0, usedQ = 0;
    const V = (x = 0, y = 0, z = 0) => ringV[usedV = (usedV + 1) % 512].set(x, y, z), Q = () => ringQ[usedQ = (usedQ + 1) % 256].set(0, 0, 0, 1);
    const angles = new THREE.Euler(0, 0, 0, 'YXZ'), E = (x = 0, y = 0, z = 0) => Q().setFromEuler(angles.set(x, y, z, 'YXZ'));
    const matrix = new THREE.Matrix4();

    const offset = {};
    for (const [key, [parent, x, y, z]] of Object.entries(JOINTS)) {
      const bone = bones[key] = new THREE.Bone(), from = parent ? JOINTS[parent] : [0, 0, 0, 0];
      offset[key] = new THREE.Vector3(x - from[1], y - from[2], z - from[3]);
      bone.position.copy(offset[key]);
      bone.name = key;
      (parent ? bones[parent] : group).add(bone);
      list.push(bone);
    }
    group.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(list), made = [], stray = { value: new THREE.Color(0) }, pond = { value: -99 };
    // The tiled halls have almost no lamps of their own, so the suit brings its share of their light.
    const own = (material, skinning) => {
      const copy = material.clone();
      copy.skinning = skinning;
      copy.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, { stray, pond });
        shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vPlace;\nvoid main() {').replace('#include <project_vertex>',
          '#include <project_vertex>\nvPlace = (modelMatrix * vec4(transformed, 1.)).xyz;');
        shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec3 stray;\nuniform float pond;\nvarying vec3 vPlace;\nvoid main() {')
          // Under water it takes on the colour that the tiles have at the same depth.
          .replace('#include <tonemapping_fragment>', 'float under = max(0., pond - vPlace.y), path = under * (1. + 1. / max(.28, abs(normalize(cameraPosition - vPlace).y)));\n' +
          'gl_FragColor.rgb = gl_FragColor.rgb * exp(-path * vec3(.92, .085, .125)) + vec3(.005, .215, .235) * stray * (1. - exp(-path * .46));\n#include <tonemapping_fragment>')
         .replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\nfloat above = dot(normal, normalize((viewMatrix * vec4(.35, .85, .4, 0.)).xyz));\n' +
          'totalEmissiveRadiance += diffuseColor.rgb * stray * (.42 + .58 * above);');
      };
      made.push(copy);
      return copy;
    };
    const suit = [];
    for (const { geometry, material, coarse: rough } of parts) {
      const mesh = new THREE.SkinnedMesh(geometry, own(material, true));
      mesh.material.color.lerp(tint, .34);
      mesh.frustumCulled = false;
      group.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      suit.push([mesh, geometry, rough]);
    }
    const glove = own(hands.material, false), hand = [0, 1].map(side => {
      const mesh = new THREE.Mesh(hands.made['rest' + side], glove);
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    }), cuffs = [0, 1].map(() => {
      const mesh = new THREE.Mesh(hands.cuff, glove);
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    });
    let tag = label(THREE, name, color);
    group.add(tag);
    const spot = new THREE.Mesh(new THREE.CircleGeometry(.36, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: .30, depthWrite: false }));
    group.add(spot);
    // The camera every one of them carries, with its lamp.
    const beam = new THREE.ConeGeometry(.80, 3.6, 24, 6, true).rotateX(Math.PI / 2).translate(0, 0, -1.8), fade = [];
    for (let i = 0; i < beam.attributes.position.count; i++) { const v = (1 + beam.attributes.position.getZ(i) / 3.6) ** 2; fade.push(v, v, v); }
    beam.setAttribute('color', new THREE.Float32BufferAttribute(fade, 3));
    const lamp = new THREE.Mesh(beam,
      new THREE.MeshBasicMaterial({ color: 0xfff1cc, vertexColors: true, transparent: true, opacity: .10, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    lamp.position.set(0, .12, -.16);
    bones.head.add(lamp);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: burst(THREE), color: 0xffd58a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    flash.visible = false;
    group.add(flash);
    // What is held. Its own space is that of the first-person items: muzzle along -Z.
    const socket = new THREE.Group(), items = {}, now = { flat: 0, aimed: 0, ground: -99, under: 0 }, muzzle = new THREE.Vector3();
    socket.scale.setScalar(SIZE);
    group.add(socket);

    // -------------------------------------------------- state
    const S = {
      clock: Math.random() * 9, mode: '', time: 0, started: false, facing: 0, waited: 0, phase: Math.random(), moving: false, stride: 0, run: 0, brisk: false,
      vel: new THREE.Vector3(), last: new THREE.Vector3(), quick: 0, lean: 0, bank: 0, spin: 0, lastYaw: 0, health: 100,
      held: null, loose: false, whole: false, wanted: null, raise: 0, aim: 0, recoil: 0, recoilV: 0, side: 0, shot: 9, jerk: new THREE.Vector3(), jerkV: new THREE.Vector3(),
      swim: 0, dt: 0, hurt: 0, nod: 0, habit: 0, drop: 0, hipBack: 0, turning: false, struck: -9, body: 0, slope: 0, climb: 0, watch: 0, push: 0, reach: 0, look: 0
    };
    const feet = [0, 1].map(side => ({ side, way: side ? 1 : -1, at: new THREE.Vector3(), yaw: 0, heel: 0, toe: 0, lift: 0, swing: null, from: new THREE.Vector3(), fromYaw: 0, fromHeel: 0 }));

    // -------------------------------------------------- a pose
    const SPOTS = ['hips', 'hand0', 'hand1', 'bend0', 'bend1', 'foot0', 'foot1', 'knee0', 'knee1'], TURNS = ['hips', 'spine', 'chest', 'neck', 'head', 'hand0', 'hand1', 'foot0', 'foot1'];
    const pose = () => ({ p: Object.fromEntries(SPOTS.map(k => [k, new THREE.Vector3()])), q: Object.fromEntries(TURNS.map(k => [k, new THREE.Quaternion()])), toe: [0, 0] });
    const P = pose(), shown = pose(), left = pose();
    let fading = 0, fadeTime = .3;

    // back: leaning forward (+) or back; curve: how much further the chest goes than the hips.
    function torso({ back = 0, curve = 0, hipYaw = 0, chestYaw = 0, roll = 0, chestRoll = 0 }) {
      const { q } = P;
      q.hips.copy(E(-back, hipYaw, roll));
      q.spine.copy(E(-back - curve * .5, mix(hipYaw, chestYaw, .45), mix(roll, chestRoll, .5)));
      q.chest.copy(E(-back - curve, chestYaw, chestRoll));
    }
    function look(yaw, pitch, roll = 0) {
      P.q.head.copy(E(pitch, yaw, roll));
      P.q.neck.copy(P.q.chest).slerp(P.q.head, .5);
    }
    // From the hips to the top of the neck.
    function above(out, { p, q }) {
      return out.copy(offset.spine).applyQuaternion(q.hips).add(V().copy(offset.chest).applyQuaternion(q.spine))
        .add(V().copy(offset.neck).applyQuaternion(q.chest)).add(V().copy(offset.head).applyQuaternion(q.neck)).add(p.hips);
    }
    // Moves the whole body so that the head is where the player's eyes are.
    function hang(x = 0, y = 1.585, z = .03) {
      P.p.hips.set(0, 0, 0);
      const head = above(V(), P);
      P.p.hips.set(x - head.x, y - head.y, z - head.z);
    }
    function chestAt(set = P) {
      return V().copy(offset.spine).applyQuaternion(set.q.hips).add(V().copy(offset.chest).applyQuaternion(set.q.spine)).add(set.p.hips);
    }
    const UPPER = [], FORE = [];
    for (const side of [0, 1]) {
      const tail = 'LR'[side], arm = JOINTS['arm' + tail], fore = JOINTS['fore' + tail];
      UPPER[side] = Math.hypot(fore[1] - arm[1], fore[2] - arm[2], fore[3] - arm[3]);
      FORE[side] = Math.hypot(WRIST[side][0] - fore[1], WRIST[side][1] - fore[2], WRIST[side][2] - fore[3]);
    }
    // An arm by its angles: a forward, out sideways, e bent, in: forearm turned inward, twist of the hand.
    function arm(side, a, out, e, inward = 0, twist = 0, bend = 0) {
      const way = side ? 1 : -1, tail = 'LR'[side], base = Q().copy(P.q.chest).multiply(E(0, 0, way * out)).multiply(E(a));
      const turned = Q().copy(base).multiply(E(0, way * inward));
      const at = V().copy(offset['clav' + tail]).add(offset['arm' + tail]).applyQuaternion(P.q.chest).add(chestAt());
      const fore = V(0, -1, 0).applyQuaternion(Q().copy(turned).multiply(E(e)));
      P.p['hand' + side].copy(at).add(V(0, -UPPER[side], 0).applyQuaternion(base)).addScaledVector(fore, FORE[side]);
      P.p['bend' + side].set(0, 0, 1).applyQuaternion(turned);
      const x = V(0, -1, 0).applyQuaternion(Q().copy(turned).multiply(E(e + bend))), z = V(way, 0, 0).applyQuaternion(turned).applyAxisAngle(x, -way * twist);
      frame(P.q['hand' + side], x, z);
    }
    function frame(out, x, z) {
      const a = V().copy(x).normalize(), c = V().copy(z);
      c.addScaledVector(a, -c.dot(a)).normalize();
      return out.setFromRotationMatrix(matrix.makeBasis(a, V().crossVectors(c, a), c));
    }
    // A leg by its angles, from the hips: a forward, out sideways, bent at the knee.
    function leg(side, a, out, bent, foot = 0) {
      const way = side ? 1 : -1, tail = 'LR'[side], base = Q().copy(P.q.hips).multiply(E(0, 0, way * out)).multiply(E(a)), low = Q().copy(base).multiply(E(-bent));
      const at = P.p['foot' + side].copy(offset['leg' + tail]).applyQuaternion(P.q.hips).add(P.p.hips);
      at.add(V(0, -.413, 0).applyQuaternion(base)).add(V(0, -.363, 0).applyQuaternion(low));
      P.p['knee' + side].set(0, 0, -1).applyQuaternion(base);
      P.q['foot' + side].copy(low).multiply(E(foot));
      P.toe[side] = 0;
    }

    // -------------------------------------------------- walking
    // The game counts a step every 1.61 m. At a run that is one stride of the legs; slower, two short ones.
    const BEAT = 1 / .62;
    const flat = V3 => { V3.y = 0; return V3; }, ahead = new THREE.Vector3(), spotAt = new THREE.Vector3();
    const height = (s, x, z, other = s.floor) => { const y = s.ground ? s.ground(x, z) : s.floor; return Number.isFinite(y) && Math.abs(y - s.floor) < .75 ? y : other; };
    function neutral(out, foot, s, facing) {
      const c = s.crouch, x = foot.way * mix(.125, .15, c), z = .02 + (foot.side ? .17 : -.13) * c + S.hipBack * .9 + (foot.side ? .03 : -.03) * (1 - c);
      const sin = Math.sin(facing), cos = Math.cos(facing);
      return out.set(s.x + x * cos + z * sin, 0, s.z - x * sin + z * cos);
    }
    function putFeet(s) {
      for (const foot of feet) {
        neutral(foot.at, foot, s, S.facing);
        foot.at.y = height(s, foot.at.x, foot.at.z);
        Object.assign(foot, { rest: undefined, yaw: S.facing, heel: 0, toe: 0, lift: 0, swing: null });
      }
    }
    function lift(foot) {
      foot.from.copy(foot.at);
      foot.fromYaw = foot.yaw;
      foot.fromHeel = foot.heel;
    }

    function walk(dt, s) {
      const { vel } = S, speed = Math.hypot(vel.x, vel.z), c = s.crouch, was = S.moving;
      S.moving = speed > (was ? .50 : .80);
      if (was !== S.moving) for (const foot of feet) if (foot.swing) { lift(foot); foot.swing = S.moving ? { quick: true, t: 0 } : { t: 0, time: .20, high: .03 }; foot.fromLift = foot.lift; }
      S.brisk = S.brisk ? speed > 2.35 : speed > 2.75;
      S.run += ((S.brisk ? 1 : 0) - S.run) * ease(9, dt);
      const run = S.run, armed = !!s.item, tense = Math.max(s.aim, armed && s.item !== 'water' ? .35 : 0);

      // Which way the body faces: where it is going, within reason, and after the eyes when it stands.
      let rel = 0;
      if (S.moving) {
        rel = near(Math.atan2(-vel.x, -vel.z) - s.yaw);
        if (Math.abs(rel) > 1.9) rel = near(rel + Math.PI);
        const want = s.yaw + clamp(rel * .80, -1.12, 1.12) * (1 - .35 * s.aim);
        S.facing += near(want - S.facing) * ease(9, dt);
        S.waited = 0;
      } else {
        const off = near(s.yaw - S.facing);
        S.waited = Math.abs(off) > .30 ? S.waited + dt : 0;
        if (Math.abs(off) > mix(.95, .45, tense) || S.waited > .9 || S.turning) {
          S.turning = Math.abs(off) > .06;
          S.facing += clamp(near(s.yaw - S.facing), -1, 1) * ease(7, dt);
        }
      }
      if (S.moving) S.turning = false;
      const view = near(s.yaw - S.facing), stride = mix(BEAT, 2 * BEAT, run), front = mix(.30, .25, run) + .05 * c, duty = mix(.54, .25, run) + .06 * c;

      // Steps.
      if (S.moving) {
        const many = S.brisk ? 2 : 1, base = speed * dt / (S.brisk ? 2 * BEAT : BEAT);
        if (!was) S.phase = feet[0].at.distanceToSquared(spotAt.set(s.x + vel.x, feet[0].at.y, s.z + vel.z)) > feet[1].at.distanceToSquared(spotAt) ? duty * .4 + .5 : duty * .4;
        S.phase += base;
        if (s.beat !== undefined) {
          let off = s.beat - S.phase * many;
          off -= Math.round(off);
          S.phase += clamp(off / many * ease(6, dt), -.4 * base, .6 * base);
        }
        S.phase %= 1;
        const cycle = (S.brisk ? 2 * BEAT : BEAT) / Math.max(.3, speed);
        ahead.set(vel.x, 0, vel.z).normalize();
        for (const foot of feet) {
          const at = (S.phase + foot.side * .5) % 1;
          // Stretched to its limit, as after a sudden change of direction: a quick step out of turn.
          if (foot.strain && at < duty && !foot.swing) { lift(foot); foot.fromLift = foot.lift; foot.swing = { quick: true, t: 0 }; }
          foot.strain = false;
          if (foot.swing?.quick && at < duty) {
            const { swing } = foot, left = Math.max(0, .15 - (swing.t += dt)), u = Math.min(1, swing.t / .15), k = step(u, 0, 1), sin = Math.sin(S.facing), cos = Math.cos(S.facing), wide = foot.way * .10, to = V(s.x + vel.x * (left + .05) + wide * cos, 0, s.z + vel.z * (left + .05) - wide * sin);
            to.y = height(s, to.x, to.z);
            foot.at.lerpVectors(foot.from, to, k);
            foot.yaw = foot.fromYaw + near(S.facing - foot.way * .10 - foot.fromYaw) * k;
            foot.lift = .07 * Math.sin(Math.PI * u) + foot.fromLift * (1 - k);
            foot.heel = foot.fromHeel * (1 - k) + .25 * Math.sin(Math.PI * u) * (1 - k);
            foot.toe = 0;
            if (u === 1) { foot.swing = null; foot.rest = to.y; }
            continue;
          }
          if (at < duty) {
            if (foot.swing) {
              foot.swing = null;
              foot.rest = height(s, foot.at.x, foot.at.z, foot.goal?.y);
              if (foot.goal && Math.abs(foot.rest - foot.goal.y) < .25) foot.rest = foot.goal.y;
            }
            foot.at.y += ((foot.rest ?? foot.at.y) - foot.at.y) * ease(30, dt);
            foot.lift *= Math.exp(-dt * 40);
            const u = at / duty;
            foot.heel = mix(.55, .95, run) * step(u, .42, 1.02) + (1 - u) * .35 * c;
            foot.toe = mix(.22, .04, run) * (1 - c) * (1 - step(u, 0, .22));
          } else {
            const first = !foot.swing || foot.swing.quick;
            if (first) { lift(foot); foot.swing = { gait: true }; foot.begun = at; foot.fromLift = foot.lift; }
            const u = clamp((at - foot.begun) / Math.max(.1, 1 - foot.begun), 0, 1), goal = foot.goal ||= new THREE.Vector3(), remain = Math.min(.60, (1 - at) * cycle), sin = Math.sin(S.facing), cos = Math.cos(S.facing);
            // Sideways the feet pass each other with more room.
            const across = Math.abs(vel.x * cos - vel.z * sin) / Math.max(.3, speed), wide = foot.way * (mix(.105, .075, run) + .075 * across) * (1 + .4 * c), back = S.hipBack * .8;
            const reach = front * Math.min(1, speed / 1.2), to = V(s.x + vel.x * remain + ahead.x * reach + wide * cos + back * sin, 0, s.z + vel.z * remain + ahead.z * reach - wide * sin + back * cos);
            // On stairs the whole boot has to find room.
            to.y = Math.max(height(s, to.x, to.z), height(s, to.x - sin * .15, to.z - cos * .15));
            if (first) goal.copy(to); else goal.lerp(to, ease(16, dt));
            foot.goalYaw = S.facing - foot.way * .10;
            const k = step(u, 0, 1), rise = Math.max(0, goal.y - foot.from.y);
            foot.at.lerpVectors(foot.from, goal, k);
            foot.at.y = goal.y > foot.from.y ? mix(foot.from.y, goal.y, step(u, 0, .42)) : mix(foot.from.y, goal.y, step(u, .45, .95));
            foot.yaw = foot.fromYaw + near(foot.goalYaw - foot.fromYaw) * k;
            const high = mix(.085, .10 + .045 * speed, run) * (1 - .25 * c) + rise * .35;
            foot.lift = high * Math.sin(Math.PI * Math.pow(u, .72)) + foot.fromLift * (1 - k);
            foot.heel = mix(foot.fromHeel, 0, step(u, .30, .85)) + mix(.12, .45, run) * Math.sin(Math.PI * clamp(u * 1.5, 0, 1));
            foot.toe = mix(.22, .04, run) * (1 - c) * step(u, .62, 1);
          }
        }
      } else {
        // Standing: one foot at a time goes back under the body once it is too far from there.
        const busy = feet.some(foot => foot.swing), want = V();
        const off = foot => { neutral(want, foot, s, S.facing); return Math.hypot(foot.at.x - want.x, foot.at.z - want.z) + .30 * Math.abs(near(S.facing - foot.way * .12 - foot.yaw)); };
        if (!busy) {
          const worst = off(feet[0]) > off(feet[1]) ? feet[0] : feet[1];
          if (off(worst) > .115) { lift(worst); worst.swing = { t: 0, time: .30, high: .055 }; }
        }
        for (const foot of feet) {
          const { swing } = foot, rear = foot.side ? .75 * c : 0;
          foot.toe *= Math.exp(-dt * 12);
          if (!swing || swing.gait) { foot.swing = null; foot.lift *= Math.exp(-dt * 14); foot.heel += (rear - foot.heel) * ease(10, dt); continue; }
          swing.t += dt;
          const u = Math.min(1, swing.t / swing.time), k = step(u, 0, 1);
          neutral(want, foot, s, S.facing);
          want.y = height(s, want.x, want.z);
          foot.at.lerpVectors(foot.from, want, k);
          foot.yaw = foot.fromYaw + near(S.facing - foot.way * .12 - foot.fromYaw) * k;
          foot.lift = Math.max(swing.high * Math.sin(Math.PI * u), foot.lift * (1 - k));
          foot.heel = mix(foot.fromHeel, rear, k) + .25 * Math.sin(Math.PI * u) * (1 - k);
          if (u === 1) foot.swing = null;
        }
      }

      // The body over them.
      const w = S.stride += ((S.moving ? Math.min(1, speed / 1.2) : 0) - S.stride) * ease(9, dt), turn = S.phase * TURN, breath = Math.sin(S.clock * 1.55);
      const bad = S.hurt += (step(1 - (s.health ?? 100) / 100, .55, .85) - S.hurt) * ease(3, dt);
      const sway = Math.cos(turn), low = s.floor - s.y + EYE, idle = 1 - w, shift = Math.sin(S.clock * .37) * idle * (1 - c);
      const bobWalk = -.016 * Math.cos(2 * turn - .5), bobRun = -.050 * Math.cos(2 * turn - TURN * duty);
      const lean = clamp(speed * mix(.018, .036, run), 0, .22) * Math.cos(near(Math.atan2(-vel.x, -vel.z) - s.yaw)) * w + S.lean + mix(.34, .60, w) * c;
      const swing = mix(.10, .16, run) * w, blade = s.item === 'pistol' ? .10 * s.aim : s.item === 'm4a1' || s.item === 'shotgun' ? -.30 - .22 * s.aim : s.item === 'taser' ? .42 * s.aim : 0;
      const chestYaw = view * mix(mix(.55, .8, tense), 1, s.aim) + blade + swing * 1.1 * sway * (1 - .8 * s.aim), hipYaw = view * .12 - swing * sway;
      torso({
        back: lean * .55 + S.jerk.x * .3 + .10 * bad * (1 - s.aim), curve: lean * .45 + .30 * c + .30 * bad * (1 - s.aim) + (.012 + .022 * bad) * Math.sin(S.clock * (1.55 + 1.6 * bad)) - s.pitch * .22 * (1 - .3 * c) + S.jerk.x, hipYaw, chestYaw: chestYaw + S.jerk.y,
        roll: S.bank * .6 + .035 * w * Math.sin(turn) * (1 - run * .4) + .03 * shift, chestRoll: S.bank - .025 * w * Math.sin(turn) - .025 * shift + S.jerk.z + .07 * bad * (1 - s.aim) * (1 + w * Math.sin(turn))
      });
      look(clamp(view, -1.35, 1.35), s.pitch * .92 - .30 * S.look + S.nod * (.030 * Math.sin(S.clock * 9.1) + .022 * Math.sin(S.clock * 5.3)), S.bank * .4 + S.jerk.z * .5 + .02 * S.nod * Math.sin(S.clock * 3.7));
      P.p.hips.set(0, 0, 0);
      const head = above(V(), P);
      const side = -mix(.022, .012, run) * w * Math.cos(turn - Math.PI * duty) + .022 * shift;
      S.hipBack = clamp(-head.z - .035 - .05 * w * run, -.02, .34);
      P.p.hips.set(side, low + .944 - mix(.475, .345, w) * c - .055 * run * w - .024 * w + mix(bobWalk, bobRun, run) * w + .003 * breath - .028 * bad * w * Math.max(0, Math.sin(turn)), S.hipBack);
      plant(s);

      // Free arms swing against the legs.
      const reach = mix(.38, .62, run) * w * (1 - .45 * c), elbow = mix(.26 + .16 * w, 1.50, run * w), sag = .05 * Math.sin(S.clock * .8);
      for (const at of [0, 1]) {
        const way = at ? 1 : -1, beat = way * Math.cos(turn + .25);
        arm(at, reach * beat - .02 - .10 * run * w + .42 * c + .02 * breath, mix(.13, .20, run * w) + .06 * c, elbow + .22 * w * beat + .70 * c + sag * idle, mix(.12, .42, run * w) + .25 * c, .25);
      }
    }

    // The ankles of feet on the ground, and hips low enough for both legs to reach them.
    function plant(s) {
      const sin = Math.sin(-S.facing), cos = Math.cos(-S.facing), ground = s.y - EYE;
      let down = 0;
      for (const foot of feet) {
        stand(foot, s, sin, cos, ground);
        const at = P.p['foot' + foot.side], hip = V().copy(offset['leg' + 'LR'[foot.side]]).applyQuaternion(P.q.hips).add(P.p.hips);
        const short = () => { const wide = Math.hypot(at.x - hip.x, at.z - hip.z); return hip.y - at.y - Math.sqrt(Math.max(.02, .768 ** 2 - wide * wide)); };
        if (foot.swing) continue;
        // A leg stretched too far first comes up on the ball of the foot; only the rest lowers the body.
        if (short() > S.drop && foot.toe <= .01 && foot.heel < 1.15) {
          let low = foot.heel, high = 1.15;
          for (let i = 0; i < 6; i++) { foot.heel = (low + high) / 2; stand(foot, s, sin, cos, ground); if (short() > S.drop) low = foot.heel; else high = foot.heel; }
        }
        const lack = short();
        if (S.moving && (lack > .19 || foot.heel > .98 && lack > S.drop - .012)) foot.strain = true;
        down = Math.max(down, lack);
      }
      down = Math.min(.24, down);
      S.drop += (down - S.drop) * ease(down > S.drop ? 32 : 14, S.dt);
      P.p.hips.y -= S.drop;
    }
    function stand(foot, s, sin, cos, ground) {
      const x = foot.at.x - s.x, z = foot.at.z - s.z, yaw = near(foot.yaw - S.facing), at = P.p['foot' + foot.side], turned = E(0, yaw);
      const pivot = foot.toe > .01 ? HEEL : BALL, tilt = foot.toe > .01 ? foot.toe : -foot.heel;
      at.set(0, ANKLE - pivot[0], -pivot[1]).applyQuaternion(E(tilt)).add(V(0, pivot[0], pivot[1])).applyQuaternion(turned);
      at.x += x * cos + z * sin;
      at.z += -x * sin + z * cos;
      at.y += foot.at.y + foot.lift - ground;
      P.q['foot' + foot.side].copy(turned).multiply(E(tilt));
      P.toe[foot.side] = foot.heel * mix(1, .35, step(foot.lift, .01, .14));
      P.p['knee' + foot.side].set(-Math.sin(yaw) * .5 + foot.way * .10 * (1 + 2 * s.crouch), 0, -1);
    }

    // -------------------------------------------------- everything but walking
    const wave = (rate, shift = 0) => Math.sin(S.clock * rate + shift);
    function swim(dt, s) {
      const { vel } = S, speed = Math.hypot(vel.x, vel.z), all = vel.length();
      S.facing += near((speed > .5 && Math.abs(vel.y) < 1 ? Math.atan2(-vel.x, -vel.z) : s.yaw) - S.facing) * ease(4, dt);
      // Upright on the spot, stretched out along the way it goes, head first when it goes down.
      const want = all < .45 ? .12 : clamp(Math.atan2(speed, vel.y) * .82, .10, 2.35);
      S.body += (want - S.body) * ease(3, dt);
      S.swim = (S.swim + dt * mix(.62, .95, Math.min(1, all / 1.8))) % 1;
      const t = S.swim * TURN, prone = step(S.body, .3, 1.1), pull = .5 - .5 * Math.cos(t), view = near(s.yaw - S.facing);
      torso({ back: S.body, curve: -.18 * prone, chestYaw: view * .3, roll: .05 * wave(1.7) * (1 - prone), chestRoll: .04 * wave(1.3) });
      look(clamp(view, -1.2, 1.2), s.pitch * .9);
      hang();
      for (const side of [0, 1]) {
        const way = side ? 1 : -1, other = Math.sin(t * 2 + side * Math.PI), kick = Math.pow(Math.max(0, Math.sin(t + 2.6)), 1.3);
        // Breast stroke: out in front, round to the sides, back under the chin.
        const a = mix(.75 + .18 * Math.sin(t * 2), mix(2.75, 1.25, step(pull, .15, .9)), prone), out = mix(.62 + .30 * Math.cos(t * 2 + side), .10 + .85 * Math.sin(Math.PI * step(pull, 0, 1)), prone);
        arm(side, a, out, mix(.75 + .25 * Math.sin(t * 2 + 1), .12 + 1.5 * step(pull, .45, 1), prone), mix(.35, .55, prone) * way * way, mix(1.2, 1.35, prone));
        leg(side, mix(.62 + .30 * other, .10 + .95 * kick, prone), mix(.26, .08 + .42 * kick, prone), mix(1.05 + .45 * Math.cos(t * 2 + side * Math.PI), .15 + 1.5 * kick, prone), mix(-.5, -1.1 + .9 * kick, prone));
      }
    }
    function slide(dt, s) {
      const { vel } = S, speed = Math.hypot(vel.x, vel.z);
      if (speed > .5) S.facing += near(Math.atan2(-vel.x, -vel.z) - S.facing) * ease(12, dt);
      S.slope += ((speed > .3 ? clamp(Math.atan2(-vel.y, speed), -.4, 1.2) : .4) - S.slope) * ease(30, dt);
      // On the back, feet first, arms crossed; rattling over the joints.
      const down = S.slope, view = near(s.yaw - S.facing), shake = .012 * Math.min(1, speed / 6), rough = shake * wave(31), sway = clamp(S.spin * -.05, -.3, .3);
      torso({ back: down - 1.12 + rough, curve: .36, roll: sway, chestRoll: sway, chestYaw: view * .2 });
      look(clamp(view, -1, 1), s.pitch * .85 + .06, sway * .5);
      hang(0, 1.585, .02);
      // It sits on the slide, about .57 m under the eyes, and the legs lie along it.
      const sin = Math.sin(down), cos = Math.cos(down), deep = .57 * (.5 + .5 * cos), over = k => k.y * cos - k.z * sin;
      const eye = over(V(0, EYE, 0)), raise = eye - deep + .145 - over(P.p.hips);
      P.p.hips.add(V(0, cos * raise, -sin * raise));
      for (const side of [0, 1]) {
        const way = side ? 1 : -1, tail = 'LR'[side], ankle = P.p['foot' + side].copy(offset['leg' + tail]).applyQuaternion(P.q.hips).add(P.p.hips), far = side ? .765 : .735;
        ankle.x = way * (side ? .085 : .115);
        ankle.y -= sin * far;
        ankle.z -= cos * far;
        const lift = eye - deep + .125 + .006 * wave(23, side) * Math.min(1, speed / 6) - over(ankle);
        ankle.y += cos * lift;
        ankle.z -= sin * lift;
        P.p['knee' + side].set(way * .15, cos, -sin);
        P.q['foot' + side].copy(E(Math.PI / 2 - down)).multiply(E(-.18, -way * .16));
        P.toe[side] = 0;
        arm(side, .72 + .02 * wave(27, side), side ? .16 : .10, 2.05, side ? 1.05 : .95, .2);
      }
    }
    function fall(dt, s) {
      S.facing += near(s.yaw - S.facing) * ease(6, dt);
      const heavy = step(-S.vel.y, .5, 5);
      torso({ back: .10 + .22 * heavy + .10 * wave(2.3), curve: -.22 * heavy, roll: .12 * wave(1.9), chestRoll: .18 * wave(2.6, 1), chestYaw: .18 * wave(2.1) });
      look(near(s.yaw - S.facing), s.pitch * .8);
      hang();
      for (const side of [0, 1]) {
        arm(side, 1.35 + .75 * wave(6.1, side * 2.2), .95 + .45 * wave(5.2, side * 1.7 + 1), .55 + .35 * wave(7.2, side * 2), .3, .8);
        leg(side, .45 + .62 * wave(5.6, side * Math.PI), .16 + .08 * wave(3.1, side), .75 + .5 * wave(5.6, side * Math.PI + 1), -.5);
      }
    }
    function climb(dt, s) {
      S.facing += near(s.yaw - S.facing) * ease(8, dt);
      S.climb += (Math.abs(S.vel.y) * 1.5 + Math.hypot(S.vel.x, S.vel.z) * .5) * dt;
      const t = S.climb * TURN, over = step(-S.vel.y, .1, .8);
      torso({ back: .16 + .25 * over, curve: .12, roll: .06 * Math.sin(t), chestRoll: -.08 * Math.sin(t), chestYaw: .10 * Math.cos(t) });
      look(near(s.yaw - S.facing), s.pitch * .85);
      hang(0, 1.585, .03);
      for (const side of [0, 1]) {
        const k = Math.sin(t + side * Math.PI);
        arm(side, mix(1.75 + .55 * k, 1.0, over), .12 + .15 * over, mix(1.05 - .50 * k, .8, over), .25, .9);
        leg(side, mix(.72 - .55 * k, .75, over), .06, mix(1.15 - .75 * k, 1.0, over), .1);
      }
    }
    function drag(dt, s) {
      S.facing += near(s.yaw - S.facing) * ease(6, dt);
      // Held round the body: the legs are together, the arms claw for anything above.
      const fight = 1 - .5 * step(S.time, 3.2, 5);
      torso({ back: -.12 + .16 * wave(6.2) * fight, curve: .10 * wave(9.1), roll: .16 * wave(7.3) * fight, chestRoll: .22 * wave(8.4, 1) * fight, chestYaw: .30 * wave(5.7) * fight });
      look(clamp(near(s.yaw - S.facing) + .15 * wave(8), -1, 1), clamp(s.pitch * .6 + .2, -.7, .9), .15 * wave(7));
      hang();
      for (const side of [0, 1]) {
        arm(side, 2.35 + .55 * wave(9.5, side * 2.4) * fight, .30 + .22 * wave(7.1, side), .55 + .45 * wave(10.4, side * 1.8) * fight, .25, .9);
        leg(side, .18 + .40 * wave(8.2, .4 * side) * fight, .02, .45 + .40 * wave(8.2, 1 + .4 * side) * fight, -.9);
      }
    }
    // Waking up on the floor: flat, sitting, then up over a crouch.
    function rise(dt, s) {
      const up = s.y - s.floor;
      if (up > 1.0) {
        if (S.lying) { S.lying = false; S.facing = s.yaw; putFeet(s); blendFrom(.45); }
        s.crouch = clamp((EYE - up) / .62, 0, 1);
        walk(dt, s);
        return;
      }
      S.lying = true;
      S.facing += near(s.yaw - S.facing) * ease(8, dt);
      const sit = step(up, .36, .90);
      torso({ back: mix(-1.52, -.38, sit), curve: mix(0, .38, sit), chestRoll: .03 * wave(1.1) });
      look(0, mix(1.25, s.pitch * .8, sit), mix(.25, 0, sit));
      hang(0, mix(1.60, 1.585, sit), 0);
      // The floor under it, whatever the eyes do.
      const floor = s.floor - s.y + EYE;
      P.p.hips.y = Math.max(P.p.hips.y, floor + .17);
      bear(floor);
      leg(0, mix(.05, 1.25, sit), .10, mix(.12, 1.05, sit), mix(.05, .1, sit));
      leg(1, mix(.10, 1.35, sit), .12, mix(.30, 1.55, sit), 0);
      arm(0, mix(.10, -.55, sit), mix(.45, .30, sit), mix(.35, .18, sit), .2, 1.1, mix(0, .9, sit));
      arm(1, mix(.15, .75, sit), mix(.38, .15, sit), mix(.55, .80, sit), .4, 1.0);
      settle(floor);
    }
    // Shot or caught: from the pose it was in, the body goes on as a ragdoll (images/ragdoll.js).
    let doll = null;
    const DOLL = { hipL: 'legL', hipR: 'legR', waist: 'chest', armL: 'armL', armR: 'armR', kneeL: 'shinL', kneeR: 'shinR', footL: 'footL', footR: 'footR', toeL: 'toeL', toeR: 'toeR', elbowL: 'foreL', elbowR: 'foreR' };
    const HEAD = new THREE.Vector3(0, .09, -.01), hinge = [new THREE.Vector3(), new THREE.Vector3()], UPWARD = new THREE.Vector3(0, .205, -.035), CHEST = new THREE.Vector3(0, .25, .035), SOLE = new THREE.Vector3(.010, -.095, -.130);
    const RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);
    // The turn that takes one pair of directions to another; the first is met exactly.
    function onto(out, along, beside, restAlong, restBeside) {
      const made = (a, b) => { const y = V().copy(a).normalize(), x = V().copy(b); x.addScaledVector(y, -x.dot(y)).normalize(); return new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y)); };
      return out.setFromRotationMatrix(made(along, beside)).multiply(Q().setFromRotationMatrix(made(restAlong, restBeside)).invert());
    }
    function goLimp(s) {
      if (!S.started || !S.whole) {
        // Seen for the first time when it is already over: from standing.
        group.position.set(s.x, s.floor, s.z);
        group.rotation.y = S.facing;
        walk(0, { ...s, mode: 'walk', y: s.floor + EYE });
        for (const key of SPOTS) shown.p[key].copy(P.p[key]);
        for (const key of TURNS) shown.q[key].copy(P.q[key]);
        solve();
      }
      group.updateWorldMatrix(true, true);
      const start = {}, place = new THREE.Vector3();
      for (const [name, bone] of Object.entries(DOLL)) start[name] = place.setFromMatrixPosition(bones[bone].matrixWorld).toArray();
      start.head = place.copy(HEAD).applyMatrix4(bones.head.matrixWorld).toArray();
      for (const side of [0, 1]) { start['hand' + 'LR'[side]] = hand[side].getWorldPosition(place).toArray(); hinge[side].set(side ? 1 : -1, 0, 0).applyQuaternion(shown.q.chest); }
      const { x: vx, y: vy, z: vz } = S.vel, held = clamp(Math.hypot(vx, vz), 0, 6) / (Math.hypot(vx, vz) || 1);
      const bed = (x, z) => s.ground ? s.ground(x, z) : s.floor;
      doll = window.Ragdoll.create({ start, speed: [vx * held, clamp(vy, -4, 1), vz * held], blow: s.blow || null, world: s.around || { floor: bed } });
      doll.item = S.held && S.raise > .3 ? { at: socket.getWorldPosition(new THREE.Vector3()), v: new THREE.Vector3(vx * held * .8, .5, vz * held * .8), turned: 0, done: false } : null;
    }
    const inside = (name, out) => { doll.get(name, out).sub(group.position); return out.applyQuaternion(inverse.setFromAxisAngle(UP, -S.facing)); };
    function dead(dt, s) {
      if (!doll) goLimp(s); else doll.step(dt);
      group.position.set(s.x, s.y - EYE, s.z);
      const at = {};
      for (const name of doll.NAMES) at[name] = inside(name, new THREE.Vector3());
      const across = V().copy(at.hipR).sub(at.hipL), low = V().copy(at.hipL).add(at.hipR).multiplyScalar(.5), high = V().copy(at.armL).add(at.armR).multiplyScalar(.5), shoulders = V().copy(at.armR).sub(at.armL);
      onto(P.q.hips, V().copy(at.waist).sub(low), across, UP, RIGHT);
      onto(P.q.chest, V().copy(high).sub(at.waist), shoulders, CHEST, RIGHT);
      P.q.spine.copy(P.q.hips).slerp(P.q.chest, .5);
      onto(P.q.head, V().copy(at.head).sub(high), shoulders, UPWARD, RIGHT);
      P.q.neck.copy(P.q.chest).slerp(P.q.head, .5);
      P.p.hips.copy(V(0, .05, 0).applyQuaternion(P.q.hips)).add(low);
      for (const side of [0, 1]) {
        const T = 'LR'[side], way = side ? 1 : -1, hip = at['hip' + T], knee = at['knee' + T], ankle = at['foot' + T], shoulder = at['arm' + T], elbow = at['elbow' + T], wrist = at['hand' + T];
        P.p['foot' + side].copy(ankle);
        P.p['knee' + side].copy(knee).addScaledVector(hip, -.5).addScaledVector(ankle, -.5);
        const thigh = V().copy(knee).sub(hip), beside = V(1, 0, 0).applyQuaternion(P.q.hips);
        beside.addScaledVector(thigh, -beside.dot(thigh) / thigh.lengthSq());
        onto(P.q['foot' + side], V().copy(at['toe' + T]).sub(ankle), beside, SOLE, RIGHT);
        P.toe[side] = 0;
        P.p['hand' + side].copy(wrist);
        P.p['bend' + side].copy(elbow).addScaledVector(shoulder, -.5).addScaledVector(wrist, -.5);
        // The back of the hand faces outwards from the bend of the arm, or lies up when it is on the floor.
        const fore = V().copy(wrist).sub(elbow).normalize(), bent = V().crossVectors(V().copy(elbow).sub(shoulder).normalize(), fore), size = bent.length();
        if (size > .12) hinge[side].lerp(bent.multiplyScalar(way / size), ease(14, dt));
        const over = doll.get('hand' + T, V()).y - doll.floor('hand' + T), flat = 1 - step(over, .07, .22), back = V().copy(hinge[side]);
        if (flat > 0) {
          fore.y = mix(fore.y, clamp(fore.y, -(over - .025) / .19, .5), flat);
          back.lerp(V(0, back.y < -.35 ? -1 : 1, 0), flat);
        }
        frame(P.q['hand' + side], fore, back);
      }
      now.flat = step(S.time, .05, .25);
      now.under = doll.floor('hipL') - group.position.y;
    }
    // The body rests on its shoulders, not in them.
    function bear(floor) {
      let low = 9;
      for (const tail of 'LR') low = Math.min(low, V().copy(offset['clav' + tail]).add(offset['arm' + tail]).applyQuaternion(P.q.chest).add(chestAt()).y);
      P.p.hips.y += Math.max(0, floor + .085 - low);
    }
    // Nothing that lies about goes through the floor.
    function settle(floor, limp = 0) {
      for (const side of [0, 1]) {
        const ankle = P.p['foot' + side], wrist = P.p['hand' + side];
        ankle.y = mix(ankle.y, floor + .095, limp);
        // Neither the toes nor the heel.
        const turned = P.q['foot' + side], low = Math.min(V(0, -.10, -.24).applyQuaternion(turned).y, V(0, -.13, .09).applyQuaternion(turned).y, -.085);
        ankle.y = Math.max(ankle.y, floor - low + .005);
        P.p['bend' + side].y = Math.max(P.p['bend' + side].y, 1.6);
        wrist.y = mix(Math.max(wrist.y, floor + .15), floor + .08, limp);
      }
    }

    // -------------------------------------------------- hands on things
    // Puts a hand where a grip says, on top of what the arm would do on its own. k: how far.
    const grip = (side, key, k, at = socket.position, turned = socket.quaternion) => {
      if (k <= 0) return;
      const { p, q } = hands.grips[key + side];
      P.p['hand' + side].lerp(V().copy(p).applyQuaternion(turned).add(at), k);
      P.q['hand' + side].slerp(Q().copy(turned).multiply(q), k);
      P.p['bend' + side].lerp(V(side ? .55 : -.55, -1, .30).applyQuaternion(P.q.chest), k);
    };
    // In front of the eyes, for hands that do something without a thing in them.
    function gesture(side, key, x, y, z, k) {
      if (k <= .001) return;
      const eye = eyes(), turned = E(0, S.view);
      P.p['hand' + side].lerp(V(x, y, z).applyQuaternion(turned).add(eye), k);
      P.q['hand' + side].slerp(Q().copy(turned).multiply(hands.grips[key + side].q), k);
      P.p['bend' + side].lerp(V(side ? .6 : -.6, -1, .1).applyQuaternion(turned), k);
    }
    const eyes = () => V(0, .075, -.05).applyQuaternion(P.q.head).add(above(V(), P));
    const shape = ['rest', 'rest'];
    const HELD = {
      pistol: {
        low: [.050, -.275, -.345], tilt: -.40, run: [.125, -.17, -.29], runTilt: -.35, runYaw: .35, aim: [.012, -.052, -.545],
        change: [.05, -.17, -.33], turn: [.32, .30, -.45], kick: 46, jolt: .5
      },
      // Both hands stay on it while running, held across the chest.
      m4a1: {
        low: [.120, -.215, -.300], tilt: -.52, yaw: .30, run: [.110, -.235, -.285], runTilt: .42, runYaw: .75, both: true, aim: [.060, -.105, -.285],
        change: [.10, -.23, -.31], turn: [.26, .28, -.40], kick: 24, jolt: .16
      },
      shotgun: {
        low: [.125, -.215, -.315], tilt: -.50, yaw: .30, run: [.115, -.235, -.300], runTilt: .42, runYaw: .75, both: true, aim: [.062, -.085, -.330],
        change: [.10, -.21, -.33], turn: [.24, .30, -.62], kick: 50, jolt: .7
      },
      taser: { aim: [.035, -.085, -.50], low: [.175, -.275, -.300], tilt: -.30, run: [.185, -.12, -.23], runTilt: .15, runYaw: .25 },
      water: { low: [.215, -.255, -.270], tilt: .04, run: [.215, -.12, -.23], runTilt: .10, runYaw: .2 }
    };
    // What a dying player held drops, turns over onto its side and stays there.
    function lose(dt) {
      const { item } = doll, thick = S.held === 'water' ? .036 : .017;
      socket.visible = !!item;
      if (!item) return;
      if (!item.done) {
        const { at, v } = item, wide = Math.hypot(v.x, v.z), low = doll.under(at.x, at.z, at.y + .1) + thick;
        v.y -= 9.8 * dt;
        if (wide > .1 && doll.shut(at, V(v.x / wide, 0, v.z / wide), wide * dt + .1)) v.x = v.z = 0;
        at.addScaledVector(v, dt);
        item.turned = Math.max(item.turned, 1 - step(at.y - low, 0, .9));
        socket.quaternion.slerp(E(0, .7, Math.PI / 2), ease(4 + 26 * item.turned, dt));
        if (at.y <= low) {
          at.y = low;
          if (v.y < -1) { v.y *= -.22; v.x *= .5; v.z *= .5; } else { item.done = true; socket.quaternion.copy(E(0, .7, Math.PI / 2)); }
        }
      }
      socket.position.copy(item.at).sub(group.position).applyQuaternion(inverse.setFromAxisAngle(UP, -S.facing));
    }
    function hold(dt, s, free) {
      if (s.mode === 'dead') {
        lose(dt);
        S.loose = true;
        S.shot += dt;
        S.aim = now.aimed = 0;
        shape[0] = shape[1] = 'rest';
        return;
      }
      if (S.loose) {
        S.loose = false;
        S.raise = 0;
        if (items[S.held]) items[S.held].visible = false;
        S.held = null;
      }
      // Down to the belt, change, and up again.
      S.wanted = free ? s.item : null;
      if (S.held !== S.wanted) {
        S.raise = Math.max(0, S.raise - dt * (S.held ? 4.6 : 99));
        if (S.raise <= 0) {
          if (items[S.held]) items[S.held].visible = false;
          S.held = S.wanted;
          if (S.held && !items[S.held]) { items[S.held] = makeItem(S.held); if (items[S.held]) socket.add(items[S.held]); }
          if (items[S.held]) items[S.held].visible = true;
        }
      } else if (S.held) S.raise = Math.min(1, S.raise + dt * 3.6);
      S.shot += dt;
      for (let rest = dt; rest > 1e-6; rest -= 1 / 240) { const h = Math.min(rest, 1 / 240); S.recoilV += (-330 * S.recoil - 27 * S.recoilV) * h; S.recoil += S.recoilV * h; }
      const wantAim = S.shot < (gunOf(S.held)?.pump ? .70 : .45) && free ? 1 : s.aim;
      S.aim += (wantAim - S.aim) * ease(wantAim > S.aim ? 18 : 10, dt);
      now.aimed = S.held && S.held !== 'water' ? S.aim : 0;
      shape[0] = shape[1] = S.run * S.stride > .5 || s.shock ? 'fist' : s.mode === 'walk' || s.mode === 'lie' || s.mode === 'slide' || s.mode === 'dead' ? 'rest' : 'open';
      S.view = near(s.yaw - S.facing);
      const watch = S.watch += ((free && s.watch ? 1 : 0) - S.watch) * ease(8, dt), push = S.push += ((free && s.push ? 1 : 0) - S.push) * ease(9, dt), reach = S.reach += ((free && s.reach ? 1 : 0) - S.reach) * ease(9, dt);
      S.look += (Math.max(watch, s.reload ? .5 : 0) - S.look) * ease(7, dt);
      socket.visible = !!S.held && S.raise > .22;
      if (S.held) {
        const def = HELD[S.held], gun = gunOf(S.held), up = step(S.raise, 0, 1), run = S.run * S.stride * (1 - S.aim), chest = chestAt(), { chest: turned } = P.q, sway = Math.cos(S.phase * TURN + .25) * S.stride;
        const low = V(...def.low).lerp(V(...def.run), run);
        low.x += .012 * sway * (1 + run); low.y += -.012 * Math.cos(S.phase * TURN * 2) * S.stride - .03 * s.crouch; low.z += -.05 * sway * run;
        const at = low.applyQuaternion(E(0, mix(0, S.view, .55) + .0)).add(V(0, .20, 0).applyQuaternion(turned)).add(chest);
        const way = Q().copy(E(mix(def.tilt, def.runTilt, run) + s.pitch * .45, S.view * .9 + (def.yaw || 0) * (1 - run) + def.runYaw * run + .06 * sway * run, .02));
        const a = step(S.aim, 0, 1);
        if (a > 0 && S.held !== 'water') {
          const line = E(s.pitch, S.view), eye = eyes();
          at.lerp(V(...def.aim).applyQuaternion(line).add(eye), a);
          at.y -= .05 * Math.sin(Math.PI * a);
          way.slerp(line, a);
        }
        if (up < 1) { at.lerp(V(.24, -.42, -.05).applyQuaternion(turned).add(chest), 1 - up); way.slerp(E(-1.35, S.view), 1 - up); }
        at.y -= .30 * push * (1 - a) * .3;
        let support = gun ? step(S.raise, .35, .95) * (def.both ? 1 : 1 - run) : 0, plan = null, t = -1;
        if (s.reload && gun) {
          plan = window.FieldArms.plan(S.held, s.reload[1], s.reload[2]);
          t = s.reload[0];
          const end = plan.level || plan.duration, tilt = step(t, 0, .24) * (1 - step(t, end - .34, end)), seat = Math.exp(-(((t - (plan.shells ? plan.seats[window.FieldArms.shellAt(plan, t).index] : plan.seat)) / .045) ** 2));
          at.lerp(V(...def.change).applyQuaternion(E(0, S.view)).add(eyes()), tilt);
          at.y += .012 * seat;
          way.slerp(E(def.turn[0], S.view + def.turn[1], def.turn[2]), tilt);
        }
        const sip = S.held === 'water' ? s.sip || 0 : 0, st = 1 - sip;
        if (sip > 0) {
          const near = step(st, 0, .12), tip = step(st, .42, .58) * (1 - step(st, .84, 1));
          at.lerp(V(.05, -.26, -.30).applyQuaternion(E(0, S.view)).add(eyes()), near * (1 - step(st, .9, 1)));
          at.lerp(V(.012, -.075, -.265).applyQuaternion(P.q.head).add(eyes()), tip);
          way.slerp(Q().copy(P.q.head).multiply(E(1.92, .10, .06)), tip);
          S.look -= tip * .9 * ease(7, dt) * 1.4;
        }
        if (Math.abs(S.recoil) > 1e-4) {
          const k = S.recoil * mix(1.25, .8, a);
          at.add(V(0, .010 * k, .040 * k).applyQuaternion(way));
          way.multiply(E(.24 * k, .03 * k * S.side, .06 * k * S.side));
        }
        socket.position.copy(at);
        socket.quaternion.copy(way);
        if (S.raise > .2) shape[1] = S.held === 'water' ? 'water' : S.held + (S.shot < .16 || a > .7 ? 'Fire' : '');
        grip(1, S.held, step(S.raise, 0, .45));
        const pump = gun ? window.FieldArms.pump(gun, plan, t, S.shot) : 0, own = items[S.held]?.userData;
        const slid = V().copy(socket.position).add(V(0, 0, pump * (own?.pumpTravel || 0) * SIZE).applyQuaternion(socket.quaternion));
        if (support > 0) { grip(0, gun.support, support, slid); if (support > .5) shape[0] = gun.support; }
        if (sip > 0) { const k = step(st, .10, .21) * (1 - step(st, .36, .48)); grip(0, 'cap', k); if (k > .4) shape[0] = 'cap'; }
        if (gun) works(gun, plan, t, pump);
        if (plan?.shells) load(gun, plan, t, own);
        else if (plan) reload(gun, plan, t);
      }
      const quiet = free && s.mode === 'walk' && S.stride < .06 && !s.crouch && S.aim < .05 && !s.reload && !s.sip && !watch && !push && !reach;
      S.habit += ((quiet ? 1 : 0) - S.habit) * ease(quiet ? 2 : 14, dt);
      // Badly hurt, the free hand is pressed to the side.
      const ribs = free && s.mode === 'walk' ? S.hurt * (1 - Math.max(watch, push, reach)) * (gunOf(S.held) ? 0 : 1) * (1 - .6 * S.run * S.stride) : 0;
      if (ribs > .01) {
        P.p.hand0.lerp(V(-.085, -.085, -.225).applyQuaternion(P.q.chest).add(chestAt()), ribs);
        P.q.hand0.slerp(frame(Q(), V(1, -.18, .10).applyQuaternion(P.q.chest), V(.05, .15, -1).applyQuaternion(P.q.chest)), ribs);
        P.p.bend0.lerp(V(-1, -.75, .35).applyQuaternion(P.q.chest), ribs);
        if (ribs > .4) shape[0] = 'rest';
      }
      // Standing about, now and then a hand goes over the visor. Everyone sees it at the same moment.
      if (S.habit > .01 && s.time !== undefined) {
        const turn = s.time / 13 + (s.id || 0) * .37, slot = Math.floor(turn), t = (turn - slot) * 13, pick = Math.abs(Math.sin(slot * 12.9898 + (s.id || 0) * 78.233) * 43758.5453) % 1;
        const k = step(t, 0, .55) * (1 - step(t, 1.75, 2.35)) * S.habit * (1 - ribs);
        if (pick < .45 && k > .001) {
          const wipe = Math.sin(Math.PI * 2 * step(t, .5, 1.75));
          P.p.hand0.lerp(V(-.085 + .050 * wipe, -.055 + .012 * Math.cos(t * 7), -.205).applyQuaternion(P.q.head).add(eyes()), k);
          P.q.hand0.slerp(frame(Q(), V(.72, .66, -.10).applyQuaternion(P.q.head), V(-.10, .10, -1).applyQuaternion(P.q.head)), k);
          P.p.bend0.lerp(V(-.8, -1, -.1).applyQuaternion(P.q.chest), k);
          if (k > .3) shape[0] = 'rest';
        }
      }
      const gone = 1 - Math.max(0, S.held === 'pistol' && !s.reload ? .0 : 0);
      if (watch > .001) { gesture(0, 'fist', .035, -.27, -.31, watch * gone); P.q.hand0.slerp(frame(Q(), V(.95, .24, -.12).applyQuaternion(E(0, S.view)), V(-.02, .78, .62).applyQuaternion(E(0, S.view))), watch); if (watch > .4) shape[0] = 'fist'; }
      if (push > .001) { gesture(0, 'push', -.10, -.30, -.40 + .02 * wave(5), push); if (push > .4) shape[0] = 'push'; }
      if (reach > .001) { gesture(0, 'reach', -.05, -.34, -.42, reach * (1 - watch)); if (reach > .4) shape[0] = 'reach'; }
    }
    // Slide or bolt and magazine of a gun, as in the player's own hands.
    const gunOf = type => window.FieldArms.items[type]?.gun;
    function works(gun, plan, t, pump) {
      const own = items[S.held]?.userData;
      if (!own) return;
      const age = S.shot, racked = gun.pump ? pump : plan?.grab ? t < plan.letGo ? 1 : 1 - step(t, plan.letGo, plan.letGo + .05) : age < .028 ? step(age, 0, .028) : age < .105 ? 1 - step(age, .045, .105) : 0;
      if (own.slide) own.slide.position.z = (own.slideTravel || .04) * racked;
      if (own.pump) own.pump.position.z = own.pumpTravel * pump;
      if (own.shell) own.shell.visible = false;
      if (own.flash) own.flash.visible = age < .05;
      if (own.magazine) {
        own.magazine.visible = !plan || t < plan.release + .16 || t > plan.back + .05;
        const out = !plan ? 0 : t < plan.back - .05 ? gun.clear * step(t, plan.release, plan.release + .16) : (gun.clear + .01) * (1 - step(t, plan.ready, plan.seat));
        own.magazine.position.fromArray(gun.axis).multiplyScalar(out);
        if (plan && t > plan.back - .05) { const come = 1 - step(t, plan.back + .05, plan.ready + .02); own.magazine.position.x -= .10 * come; own.magazine.position.y -= .24 * come; }
      }
    }
    // Shell after shell from the belt up into the port.
    function load(gun, plan, t, own) {
      const { turn, last } = window.FieldArms.shellAt(plan, t), back = step(t, plan.loaded - .06, plan.loaded + .26);
      const belt = chestAt().add(V(-.18, -.30, -.12).applyQuaternion(P.q.chest)), down = step(t, .06, plan.start) * (1 - back);
      const near = t > plan.start ? step(turn, 0, .46) * (last ? 1 : 1 - step(turn, .80, 1)) * (1 - back) : 0, push = step(turn, .48, plan.seatAt);
      if (down > 0) P.p.hand0.lerp(belt, down);
      const at = V(0, mix(-.024, .012, push), mix(.034, -.046, push));
      if (near > 0) grip(0, gun.shell, near, V().copy(at).multiplyScalar(SIZE).applyQuaternion(socket.quaternion).add(socket.position));
      if (down > .3) shape[0] = gun.shell;
      if (!own?.shell) return;
      own.shell.visible = near > .55 && turn < plan.seatAt + .02;
      own.shell.position.fromArray(own.port).add(at);
    }
    function reload(gun, plan, t) {
      const come = [plan.back + .05, plan.ready + .02];
      const belt = chestAt().add(V(-.20, -.30, -.10).applyQuaternion(P.q.chest)), down = step(t, ...plan.away) * (1 - step(t, ...come)), own = items[S.held]?.userData;
      if (t < come[1]) { P.p.hand0.lerp(belt, down); shape[0] = t < plan.away[0] + .14 ? gun.support : t < plan.back - .03 ? 'rest' : gun.magazine; }
      const on = step(t, ...come) * (1 - step(t, plan.seat + .08, plan.grab || plan.duration));
      if (on > 0) {
        const at = V().copy(own?.magazine ? own.magazine.position : V()).multiplyScalar(SIZE).applyQuaternion(socket.quaternion).add(socket.position);
        grip(0, gun.magazine, on, at);
        shape[0] = gun.magazine;
      }
      if (plan.grab) { const k = step(t, plan.seat + .08, plan.grab) * (1 - step(t, plan.letGo + .08, plan.duration)); if (k > 0) { grip(0, gun.rack, k); if (k > .4) shape[0] = gun.rack; } }
    }

    // -------------------------------------------------- from the pose to the joints
    let distant = false;
    const REST = {}, inverse = new THREE.Quaternion(), turnOf = {};
    for (const key of NAMES) turnOf[key] = new THREE.Quaternion();
    // Turns a bone so that it points along way, its hinge along axis.
    function aligned(out, way, axis) {
      const y = V().copy(way).normalize().negate(), x = V().copy(axis);
      x.addScaledVector(y, -x.dot(y)).normalize();
      return out.setFromRotationMatrix(matrix.makeBasis(x, y, V().crossVectors(x, y)));
    }
    for (const side of [0, 1]) {
      const tail = 'LR'[side], joint = key => new THREE.Vector3(...JOINTS[key + tail].slice(1)), wrist = new THREE.Vector3(...WRIST[side]);
      for (const [key, from, to, pole] of [['arm', joint('arm'), joint('fore'), 1], ['fore', joint('fore'), wrist, 1], ['leg', joint('leg'), joint('shin'), -1], ['shin', joint('shin'), joint('foot'), -1]]) {
        const way = to.clone().sub(from), axis = way.clone().cross(new THREE.Vector3(0, 0, pole)).normalize();
        REST[key + tail] = { back: aligned(new THREE.Quaternion(), way, axis).invert(), length: way.length() };
      }
    }
    // Two bones from a to b, bent toward pole. Returns where the end really is.
    const limbEnd = new THREE.Vector3();
    function limb(first, second, a, b, pole, low = -99) {
      const one = REST[first].length, two = REST[second].length, way = V().copy(b).sub(a), far = clamp(way.length(), Math.abs(one - two) + .02, one + two - .002);
      way.normalize();
      const out = V().copy(pole).addScaledVector(way, -pole.dot(way));
      if (out.lengthSq() < 1e-6) out.set(0, 0, -1).addScaledVector(way, way.z);
      out.normalize();
      const along = (one * one - two * two + far * far) / (2 * far), wide = Math.sqrt(Math.max(0, one * one - along * along));
      // Lying down, the elbow goes round to where there is room for it.
      const up = V(0, 1, 0).addScaledVector(way, -way.y), lift = up.length() * wide, least = low - a.y - way.y * along;
      if (lift > 1e-4 && out.y / up.length() * lift < least) {
        up.normalize();
        const level = V().crossVectors(way, up), cos = Math.min(1, least / lift), sin = Math.sqrt(1 - cos * cos) * (out.dot(level) < 0 ? -1 : 1);
        out.copy(up).multiplyScalar(cos).addScaledVector(level, sin);
      }
      const joint = V().copy(a).addScaledVector(way, along).addScaledVector(out, wide), end = V().copy(a).addScaledVector(way, far), axis = V().crossVectors(way, out);
      aligned(turnOf[first], V().copy(joint).sub(a), axis).multiply(REST[first].back);
      limbEnd.copy(end).sub(joint);
      aligned(turnOf[second], V().copy(limbEnd), axis).multiply(REST[second].back);
      return end;
    }
    function solve() {
      const { p, q } = shown;
      for (const key of ['hips', 'spine', 'chest', 'neck', 'head']) turnOf[key].copy(q[key]);
      const chest = chestAt(shown);
      for (const side of [0, 1]) {
        const tail = 'LR'[side], way = side ? 1 : -1, root = V().copy(offset['clav' + tail]).applyQuaternion(q.chest).add(chest), target = p['hand' + side];
        // The shoulder goes along with an arm that is raised or stretched.
        const rest = V().copy(offset['arm' + tail]).applyQuaternion(q.chest).add(root), pull = V().copy(target).sub(rest), local = V().copy(pull).applyQuaternion(inverse.copy(q.chest).invert());
        const high = step(local.y, -.15, .45), forth = step(-local.z, .15, .50);
        turnOf['clav' + tail].copy(q.chest).multiply(E(0, way * .30 * forth, way * .42 * high));
        const at = V().copy(offset['arm' + tail]).applyQuaternion(turnOf['clav' + tail]).add(root);
        const wrist = limb('arm' + tail, 'fore' + tail, at, target, p['bend' + side], now.ground);
        hand[side].position.copy(wrist);
        hand[side].quaternion.copy(q['hand' + side]);
        // Along the forearm, a third of the way into the bend of the hand.
        const x = V(1, 0, 0).applyQuaternion(q['hand' + side]), z = V(0, 0, 1).applyQuaternion(q['hand' + side]), along = V().copy(limbEnd).normalize();
        cuffs[side].position.copy(wrist);
        frame(cuffs[side].quaternion, along.lerp(x, .3), z);
        const hip = V().copy(offset['leg' + tail]).applyQuaternion(q.hips).add(p.hips);
        limb('leg' + tail, 'shin' + tail, hip, p['foot' + side], p['knee' + side]);
        turnOf['foot' + tail].copy(q['foot' + side]);
        turnOf['toe' + tail].copy(q['foot' + side]).multiply(E(shown.toe[side]));
      }
      bones.hips.position.copy(p.hips);
      for (const key of NAMES) {
        const parent = JOINTS[key][0];
        if (parent) bones[key].quaternion.copy(inverse.copy(turnOf[parent]).invert()).multiply(turnOf[key]); else bones[key].quaternion.copy(turnOf[key]);
      }
      for (const side of [0, 1]) { const set = distant ? hands.rough : hands.made, geometry = set[shape[side] + side] || set['rest' + side]; if (hand[side].geometry !== geometry) hand[side].geometry = geometry; }
    }
    // Takes what is shown now along into the next kind of movement and lets it fade.
    let wantFade = 0;
    function blendFrom(time) { wantFade = Math.max(wantFade, time); }
    function fadeIn(dt) {
      if (wantFade && S.started) {
        for (const key of SPOTS) left.p[key].copy(shown.p[key]).sub(P.p[key]);
        for (const key of TURNS) left.q[key].copy(shown.q[key]).multiply(inverse.copy(P.q[key]).invert());
        for (const side of [0, 1]) left.toe[side] = shown.toe[side] - P.toe[side];
        fading = fadeTime = wantFade;
      }
      wantFade = 0;
      const k = fading > 0 ? 1 - step(1 - fading / fadeTime, 0, 1) : 0;
      fading = Math.max(0, fading - dt);
      for (const key of SPOTS) shown.p[key].copy(P.p[key]).addScaledVector(left.p[key], k);
      for (const key of TURNS) shown.q[key].copy(k ? Q().slerp(left.q[key], k).multiply(P.q[key]) : P.q[key]);
      for (const side of [0, 1]) shown.toe[side] = P.toe[side] + left.toe[side] * k;
    }

    // s: x, y (of the eyes), z, yaw, pitch, floor, mode, crouch, aim, item, light, health,
    //    beat (how far to the next footstep, 0–1), watch, push, reach, reload [time, empty], sip, shock,
    //    id and time (the shared clock, for habits), talk (speaking just now),
    //    ground(x, z); for a dead body blow and around, see images/ragdoll.js
    const MODES = { walk, swim, slide, fall, climb, drag, lie: rise, dead };
    function update(dt, s, camera) {
      s = { ...s };
      dt = Math.min(dt, .1);
      S.clock += dt;
      S.dt = dt;
      const mode = MODES[s.mode] ? s.mode : 'walk', jump = !S.started || Math.hypot(s.x - S.last.x, s.z - S.last.z) > 1.6 || Math.abs(s.y - S.last.y) > 2.2;
      if (jump) {
        S.vel.set(0, 0, 0);
        S.facing = s.yaw;
        S.lastYaw = s.yaw;
        S.spin = S.lean = S.bank = fading = S.stride = 0;
        S.hipBack = 0;
        S.moving = false;
        putFeet(s);
      } else if (dt > 0) {
        const k = ease(14, dt), old = Math.hypot(S.vel.x, S.vel.z);
        S.vel.x += ((s.x - S.last.x) / dt - S.vel.x) * k;
        S.vel.y += ((s.y - S.last.y) / dt - S.vel.y) * k;
        S.vel.z += ((s.z - S.last.z) / dt - S.vel.z) * k;
        S.spin += (near(s.yaw - S.lastYaw) / dt - S.spin) * ease(8, dt);
        const speed = Math.hypot(S.vel.x, S.vel.z);
        S.lean += (clamp((speed - old) / dt * .014, -.14, .14) - S.lean) * ease(7, dt);
        S.bank += (clamp(S.spin * speed * .010, -.14, .14) - S.bank) * ease(6, dt);
      }
      S.last.set(s.x, s.y, s.z);
      S.lastYaw = s.yaw;
      if (S.health - s.health >= 4 && S.clock - S.struck > .8) flinch(Math.min(1, (S.health - s.health) / 30));
      if (s.health !== undefined) S.health = s.health;
      if (s.shock) { S.jerkV.x += (Math.random() - .5) * 420 * dt; S.jerkV.y += (Math.random() - .5) * 380 * dt; S.jerkV.z += (Math.random() - .5) * 420 * dt; }
      for (let rest = dt; rest > 1e-6; rest -= 1 / 120) { const h = Math.min(rest, 1 / 120); S.jerkV.addScaledVector(S.jerk, -150 * h).multiplyScalar(Math.exp(-15 * h)); S.jerk.addScaledVector(S.jerkV, h); }
      if (mode !== S.mode) {
        if (!jump && mode !== 'dead') blendFrom(mode === 'walk' ? .38 : .30);
        if (mode === 'dead') { S.whole = !jump; fading = 0; } else doll = null;
        if (mode === 'walk' && !jump) { S.moving = false; S.stride = 0; putFeet(s); }
        if (mode === 'swim') S.body = S.mode === 'fall' ? .3 : .12;
        S.lying = mode === 'lie' && s.y - s.floor < 1;
        S.mode = mode;
        S.time = 0;
      }
      S.time += dt;
      S.nod += ((s.talk ? 1 : 0) - S.nod) * ease(10, dt);
      now.flat = 0;
      now.ground = mode === 'lie' ? s.floor - s.y + EYE + .062 : -99;
      MODES[mode](dt, s);
      hold(dt, s, mode === 'walk' || mode === 'swim');
      fadeIn(dt);
      group.position.set(s.x, s.y - EYE, s.z);
      group.rotation.y = S.facing;
      solve();
      S.started = true;

      const away = camera ? camera.position.distanceTo(group.position) : 5;
      if (distant ? away < 10 : away > 11) {
        distant = !distant;
        for (const [mesh, fine, rough] of suit) mesh.geometry = distant ? rough : fine;
        for (const cuff of cuffs) cuff.geometry = distant ? hands.roughCuff : hands.cuff;
      }
      const low = s.floor - s.y + EYE, top = above(V(), shown);
      lamp.visible = !!s.light && now.flat < .4;
      spot.visible = mode === 'walk' || mode === 'dead' || mode === 'lie';
      spot.position.set(shown.p.hips.x, (doll ? now.under : low) + .012, shown.p.hips.z);
      spot.scale.setScalar(doll ? 1 + .7 * step(S.time, .2, .8) : 1);
      const far = away, size = Math.min(2.4, Math.max(.75, far / 4));
      tag.position.set(top.x, Math.max(top.y, low + .1) + .46, top.z);
      tag.scale.set(1.12 * size, .21 * size, 1);
      tag.material.opacity = far > 45 ? 0 : 1 - .7 * step(far, 22, 45);
      flash.visible = S.shot < .055 && !!S.held;
      if (flash.visible) { group.updateMatrixWorld(true); flash.position.copy(group.worldToLocal(barrel(muzzle))); flash.material.rotation = S.side * 3; flash.scale.setScalar(.72 - 6 * S.shot); }
    }
    // way: where the blow was going, in the world.
    function flinch(strength, way) {
      S.struck = S.clock;
      if (way) {
        const sin = Math.sin(S.facing), cos = Math.cos(S.facing), forth = -way.x * sin - way.z * cos, right = way.x * cos - way.z * sin;
        S.jerkV.x += 4.6 * forth * strength;
        S.jerkV.z -= 3.6 * right * strength;
        S.jerkV.y += (forth < 0 ? 1 : -1) * (Math.random() < .5 ? -1 : 1) * 1.6 * strength;
        return;
      }
      way = Math.random() < .5 ? -1 : 1;
      S.jerkV.x += (2.2 + Math.random()) * strength;
      S.jerkV.y += way * 3.2 * strength;
      S.jerkV.z += way * -2.0 * strength;
    }
    // Where a shot leaves the weapon.
    function barrel(out) {
      socket.updateWorldMatrix(true, true);
      const end = items[S.held]?.userData.muzzle;
      return end ? end.getWorldPosition(out) : out.set(0, .04, -.16).applyMatrix4(socket.matrixWorld);
    }
    function ejection(out) {
      socket.updateWorldMatrix(true, true);
      const port = items[S.held]?.userData.ejection;
      return port ? port.getWorldPosition(out) : null;
    }
    // Where a shot can hit: the top of the head, the hips and between the feet.
    const middle = new THREE.Vector3(), ends = { top: new THREE.Vector3(), hips: new THREE.Vector3(), feet: new THREE.Vector3() };
    function spots() {
      group.updateWorldMatrix(true, true);
      ends.top.set(0, .14, -.01).applyMatrix4(bones.head.matrixWorld);
      ends.hips.setFromMatrixPosition(bones.hips.matrixWorld);
      ends.feet.setFromMatrixPosition(bones.footL.matrixWorld).add(V().setFromMatrixPosition(bones.footR.matrixWorld)).multiplyScalar(.5);
      return ends;
    }
    return {
      // The points of a dead body in the world, to compare with other screens.
      get doll() { return doll; },
      get lying() { return doll && doll.get('waist', middle); },
      group, bones, update, barrel, ejection, spots, flinch, state: S, feet, shown, hand, socket, stray: stray.value, pond,
      kick() { const { kick = 46, jolt = .5 } = HELD[S.held] || {}; S.shot = 0; S.recoilV += kick; S.side = Math.random() * 2 - 1; S.jerkV.x -= jolt; }, get pose() { return now; },
      rename(text) { group.remove(tag); tag.material.map.dispose(); tag.material.dispose(); tag = label(THREE, text, color); group.add(tag); },
      dispose() {
        group.parent?.remove(group);
        for (const own of made) own.dispose();
        tag.material.map.dispose();
        for (const mesh of [tag, spot, lamp, flash]) mesh.material.dispose();
        spot.geometry.dispose(); lamp.geometry.dispose(); skeleton.dispose();
      }
    };
  }

  window.PlayerAvatar = { load, create, EYE, get ready() { return !!parts; } };
})();
