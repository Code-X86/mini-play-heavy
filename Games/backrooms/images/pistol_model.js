/* Reusable low-poly, fictionalized semi-automatic pistol model. */
(function (root) {
  function createPistolModel(THREE) {
    const gun = new THREE.Group();
    gun.name = 'Pistol prop';

    const slideMat = new THREE.MeshStandardMaterial({ color: 0x343a41, roughness: .28, metalness: .86 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: .62, metalness: .28 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x7c858d, roughness: .3, metalness: .88 });
    const bright = new THREE.MeshStandardMaterial({ color: 0xaeb7bf, roughness: .22, metalness: .92 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x4d3726, roughness: .84, metalness: .06 });
    const gripDark = new THREE.MeshStandardMaterial({ color: 0x2c2119, roughness: .88, metalness: .04 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0d0f11, roughness: .5, metalness: .35 });
    const sightDot = new THREE.MeshBasicMaterial({ color: 0xe8f3d2, toneMapped: false });

    const addBox = (name, size, pos, mat) => {
      const [w, h, d] = size;
      const radius = Math.min(w, h, d) * .22;
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2 + radius, -h / 2);
      shape.lineTo(w / 2 - radius, -h / 2);
      shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + radius);
      shape.lineTo(w / 2, h / 2 - radius);
      shape.quadraticCurveTo(w / 2, h / 2, w / 2 - radius, h / 2);
      shape.lineTo(-w / 2 + radius, h / 2);
      shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - radius);
      shape.lineTo(-w / 2, -h / 2 + radius);
      shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + radius, -h / 2);
      const bevel = Math.min(radius * .45, d * .1);
      const depth = Math.max(.002, d - bevel * 2);
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel,
        bevelThickness: bevel, curveSegments: 3, steps: 1
      });
      geometry.translate(0, 0, -depth / 2);
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.name = name;
      mesh.position.set(...pos);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      gun.add(mesh);
      return mesh;
    };

    // Slide / upper: runs forward along local -Z.
    addBox('steel slide', [.17, .145, .62], [0, .165, -.10], slideMat);
    addBox('slide top rib', [.09, .02, .56], [0, .242, -.11], frameMat);
    addBox('polymer frame', [.16, .075, .5], [0, .058, -.07], frameMat);
    addBox('rail under barrel', [.105, .035, .24], [0, .012, -.30], frameMat);
    addBox('beavertail', [.125, .035, .13], [0, .10, .235], frameMat);
    addBox('ejection port', [.07, .014, .13], [.036, .243, -.06], dark);

    // Barrel and crowned muzzle.
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.042, .042, .14, 16), steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, .168, -.47);
    barrel.castShadow = true;
    gun.add(barrel);
    const muzzleRing = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .02, 16), bright);
    muzzleRing.rotation.x = Math.PI / 2;
    muzzleRing.position.set(0, .168, -.535);
    gun.add(muzzleRing);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(.028, .028, .012, 14), dark);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, .168, -.548);
    gun.add(bore);
    const guideRod = new THREE.Mesh(new THREE.CylinderGeometry(.015, .015, .05, 10), steel);
    guideRod.rotation.x = Math.PI / 2;
    guideRod.position.set(0, .125, -.47);
    gun.add(guideRod);

    // Trigger guard, trigger and slide stop.
    const guard = new THREE.Mesh(new THREE.TorusGeometry(.088, .014, 8, 22, Math.PI * 1.2), frameMat);
    guard.rotation.set(0, Math.PI / 2, Math.PI * -0.1);
    guard.position.set(0, -.035, .045);
    gun.add(guard);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(.028, .085, .04), steel);
    trigger.position.set(0, -.012, .04);
    trigger.rotation.x = .18;
    gun.add(trigger);
    addBox('slide stop lever', [.018, .03, .15], [-.086, .105, -.02], steel);
    const magRelease = new THREE.Mesh(new THREE.CylinderGeometry(.024, .024, .026, 12), steel);
    magRelease.rotation.z = Math.PI / 2;
    magRelease.position.set(-.086, .07, .085);
    gun.add(magRelease);

    // Grip: tilted polymer frame, walnut-toned panels, magazine base plate.
    const grip = new THREE.Group();
    grip.position.set(0, -.135, .155);
    grip.rotation.x = .26;
    gun.add(grip);
    const gripCore = addBox('grip core', [.155, .35, .215], [0, 0, 0], frameMat);
    gripCore.position.set(0, 0, 0);
    gun.remove(gripCore);
    grip.add(gripCore);
    for (const side of [-1, 1]) {
      const panel = addBox('grip panel ' + (side < 0 ? 'L' : 'R'), [.014, .27, .155], [side * .078, -.015, .012], gripMat);
      gun.remove(panel);
      grip.add(panel);
      for (let i = 0; i < 5; i++) {
        const rib = addBox('grip rib', [.016, .01, .145], [side * .086, -.115 + i * .05, .012], gripDark);
        gun.remove(rib);
        grip.add(rib);
      }
    }
    const backstrap = addBox('backstrap', [.115, .30, .028], [0, -.005, .105], gripDark);
    gun.remove(backstrap);
    grip.add(backstrap);
    const magPlate = addBox('magazine base plate', [.17, .032, .235], [0, -.188, 0], steel);
    gun.remove(magPlate);
    grip.add(magPlate);
    const magSpine = addBox('magazine spine', [.06, .3, .02], [0, .02, .117], steel);
    gun.remove(magSpine);
    grip.add(magSpine);

    // Slide serrations on both sides, rear.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        addBox('slide serration', [.012, .105, .012], [side * .088, .165, .095 + i * .022], i % 2 ? dark : steel);
      }
    }

    // Sights, hammer and glowing sight dots.
    addBox('front sight', [.022, .042, .045], [0, .272, -.37], frameMat);
    addBox('rear sight L', [.032, .04, .035], [-.042, .268, .165], frameMat);
    addBox('rear sight R', [.032, .04, .035], [.042, .268, .165], frameMat);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(.012, .012, .006), sightDot);
    dot.position.set(0, .282, -.394); gun.add(dot);
    for (const x of [-.042, .042]) {
      const rd = new THREE.Mesh(new THREE.BoxGeometry(.012, .012, .006), sightDot);
      rd.position.set(x, .282, .146); gun.add(rd);
    }
    const hammer = addBox('hammer', [.04, .075, .05], [0, .225, .245], steel);
    hammer.rotation.x = -.32;

    // Empty marker for muzzle effects.
    const muzzle = new THREE.Object3D();
    muzzle.name = 'muzzle marker';
    muzzle.position.set(0, .168, -.56);
    gun.add(muzzle);
    gun.userData.muzzle = muzzle;

    return gun;
  }
  root.createPistolModel = createPistolModel;
})(window);
