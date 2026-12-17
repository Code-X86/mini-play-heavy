/* Detailed low-poly, fictionalized Beretta M9 / 92FS-style semi-automatic pistol model. */
(function (root) {
  function createPistolModel(THREE) {
    const gun = new THREE.Group();
    gun.name = 'M9-style Pistol prop';

    // Bruniton-style dark slide/frame, brushed steel controls and barrel, checkered black grips.
    const slideMat = new THREE.MeshStandardMaterial({ color: 0x1a1e23, roughness: .36, metalness: .62 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x111417, roughness: .58, metalness: .32 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x737c84, roughness: .3, metalness: .82 });
    const bright = new THREE.MeshStandardMaterial({ color: 0x9ba5ad, roughness: .22, metalness: .9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: .5, metalness: .3 });
    const sightDot = new THREE.MeshBasicMaterial({ color: 0xeef4da, toneMapped: false });
    const redDot = new THREE.MeshBasicMaterial({ color: 0xff5a3c, toneMapped: false });

    // Procedural diamond-checkering for the grip panels.
    const gripCanvas = document.createElement('canvas');
    gripCanvas.width = 64; gripCanvas.height = 64;
    const gctx = gripCanvas.getContext('2d');
    gctx.fillStyle = '#0b0d0f'; gctx.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 7; col++) {
        const cx = col * 9 + (row % 2 ? 4.5 : 0) + 2;
        const cy = row * 9 + 2;
        gctx.fillStyle = (row + col) % 2 ? '#3b424a' : '#2a2f35';
        gctx.beginPath();
        gctx.moveTo(cx, cy - 3.4); gctx.lineTo(cx + 3.4, cy); gctx.lineTo(cx, cy + 3.4); gctx.lineTo(cx - 3.4, cy);
        gctx.closePath(); gctx.fill();
      }
    }
    const gripTex = new THREE.CanvasTexture(gripCanvas);
    gripTex.wrapS = gripTex.wrapT = THREE.RepeatWrapping;
    gripTex.repeat.set(1.4, 2.4);
    const gripMat = new THREE.MeshStandardMaterial({ map: gripTex, roughness: .86, metalness: .06 });
    const gripBuf = new THREE.BoxGeometry(1, 1, 1);
    const addRaw = (parent, name, size, pos, mat) => {
      const mesh = new THREE.Mesh(gripBuf, mat);
      mesh.name = name;
      mesh.scale.set(size[0], size[1], size[2]);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Rounded extruded box (soft bevels) for the main chassis pieces.
    const addBox = (parent, name, size, pos, mat) => {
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
      const bevel = Math.min(radius * .42, d * .09);
      const depth = Math.max(.002, d - bevel * 2);
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel,
        bevelThickness: bevel, curveSegments: 3, steps: 1
      });
      geometry.translate(0, 0, -depth / 2);
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.name = name;
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // ================= SLIDE (Beretta open-top style) =================
    const slide = new THREE.Group();
    slide.name = 'slide assembly';
    gun.add(slide);
    const sl = (name, size, pos, mat) => addBox(slide, name, size, pos, mat);

    // Lower slide beam and rear/front upper bridges leave the barrel exposed on top.
    sl('slide lower beam', [.17, .082, .665], [0, .157, -.10], slideMat);
    sl('slide rear bridge', [.17, .074, .215], [0, .212, .122], slideMat);
    sl('slide front bridge', [.17, .06, .105], [0, .203, -.383], slideMat);
    for (const side of [-1, 1]) {
      sl('slide open-top rail', [.03, .044, .365], [side * .068, .203, -.155], slideMat);
    }
    // Subtle nose bevel/step under the slide front (Beretta slide nose profile).
    sl('slide nose lip', [.13, .022, .06], [0, .124, -.415], slideMat);

    // Exposed barrel running through the open top, protruding at the muzzle.
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(.048, .048, .56, 20), bright);
    barrel.name = 'exposed barrel';
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, .192, -.235);
    barrel.castShadow = true;
    gun.add(barrel);
    // Chamber block/flutes near the ejection area.
    sl('barrel chamber block', [.092, .074, .095], [0, .202, .012], steel);
    const muzzleRing = new THREE.Mesh(new THREE.CylinderGeometry(.051, .051, .018, 20), bright);
    muzzleRing.name = 'crowned muzzle';
    muzzleRing.rotation.x = Math.PI / 2;
    muzzleRing.position.set(0, .192, -.518);
    gun.add(muzzleRing);
    const bore = new THREE.Mesh(new THREE.CylinderGeometry(.026, .026, .012, 16), dark);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, .192, -.528);
    gun.add(bore);
    // Recoil spring guide rod beneath the barrel.
    const guideRod = new THREE.Mesh(new THREE.CylinderGeometry(.014, .014, .22, 12), steel);
    guideRod.rotation.x = Math.PI / 2;
    guideRod.position.set(0, .122, -.31);
    gun.add(guideRod);
    const rodCap = new THREE.Mesh(new THREE.CylinderGeometry(.021, .021, .02, 12), steel);
    rodCap.rotation.x = Math.PI / 2;
    rodCap.position.set(0, .122, -.425);
    gun.add(rodCap);

    // Slide serrations, both sides (rear).
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        addRaw(slide, 'slide serration', [.013, .06, .011], [side * .085, .212, .138 + i * .0125], i % 2 ? dark : steel);
      }
    }
    // Extractor (right side of the open-top rail).
    addRaw(slide, 'extractor', [.012, .018, .15], [.084, .212, -.11], steel);

    // Ambidextrous safety/decocker (signature Beretta slide-mounted levers).
    for (const side of [-1, 1]) {
      const safety = new THREE.Mesh(new THREE.CylinderGeometry(.026, .026, .024, 14), steel);
      safety.name = 'safety decocker';
      safety.rotation.z = Math.PI / 2;
      safety.position.set(side * .094, .214, .188);
      slide.add(safety);
      addRaw(slide, 'safety lever', [.016, .032, .056], [side * .101, .223, .166], slideMat);
      addRaw(slide, 'safety red dot', [.011, .011, .006], [side * .045, .222, .231], redDot);
    }
    // Decocker firing pin block (centre rear face).
    addRaw(slide, 'firing pin block', [.05, .032, .012], [0, .212, .231], steel);

    // Three-dot sights.
    addBox(slide, 'rear sight base', [.105, .012, .05], [0, .252, .182], frameMat);
    for (const x of [-.042, .042]) {
      addBox(slide, 'rear sight wing', [.032, .036, .034], [x, .266, .184], frameMat);
      addRaw(slide, 'rear sight dot', [.013, .013, .006], [x, .268, .203], sightDot);
    }
    addBox(slide, 'front sight blade', [.02, .042, .046], [0, .257, -.385], frameMat);
    addRaw(slide, 'front sight dot', [.013, .013, .006], [0, .261, -.36], sightDot);
    // Recessed muzzle-end top seam (small darker strip on the front bridge).
    addRaw(slide, 'front bridge seam', [.104, .006, .07], [0, .234, -.385], dark);

    // ================= FRAME =================
    addBox(gun, 'polymer frame', [.158, .056, .48], [0, .09, -.065], frameMat);
    addBox(gun, 'dust cover lip', [.146, .024, .09], [0, .118, -.39], frameMat);
    addBox(gun, 'frame beavertail', [.126, .032, .13], [0, .114, .238], frameMat);
    // Frame accessory grooves under the front dust cover (subtle rail-like steps).
    for (let i = 0; i < 2; i++) addRaw(gun, 'rail groove', [.108, .005, .018], [0, .071, -.345 - i * .03], dark);

    // Rounded Beretta trigger guard (TorusGeometry arc oriented downward in the YZ plane).
    const guardGeo = new THREE.TorusGeometry(.07, .012, 8, 24, Math.PI * 1.34);
    guardGeo.rotateZ(Math.PI * .83);
    guardGeo.rotateY(Math.PI / 2);
    const guard = new THREE.Mesh(guardGeo, frameMat);
    guard.name = 'rounded trigger guard';
    guard.position.set(0, -.032, .06);
    guard.castShadow = true;
    gun.add(guard);
    // Trigger guard front spur meets frame.
    addBox(gun, 'trigger guard front lug', [.05, .024, .04], [0, -.008, -.008], frameMat);

    // Curved trigger.
    const trigger = addBox(gun, 'trigger', [.026, .078, .03], [0, -.016, .062], steel);
    trigger.rotation.x = .2;
    addRaw(gun, 'trigger pin', [.008, .024, .024], [-.083, .058, .085], steel);

    // Left-side frame controls: takedown lever, slide stop, magazine release.
    const takedown = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .02, 14), steel);
    takedown.name = 'takedown lever';
    takedown.rotation.z = Math.PI / 2;
    takedown.position.set(-.086, .108, -.002);
    gun.add(takedown);
    addRaw(gun, 'takedown lever tab', [.014, .034, .036], [-.096, .108, .014], steel);
    addBox(gun, 'slide stop lever', [.015, .022, .13], [-.086, .11, .07], steel);
    addBox(gun, 'slide stop thumb pad', [.018, .03, .032], [-.094, .112, .128], steel);
    const magRelease = new THREE.Mesh(new THREE.CylinderGeometry(.021, .021, .022, 14), steel);
    magRelease.name = 'magazine release';
    magRelease.rotation.z = Math.PI / 2;
    magRelease.position.set(-.086, .072, .132);
    gun.add(magRelease);

    // Hammer (rounded spur behind the slide).
    const hammer = addBox(gun, 'hammer', [.034, .072, .032], [0, .205, .242], steel);
    hammer.rotation.x = -.28;
    const hammerSpur = addBox(gun, 'hammer spur', [.03, .018, .05], [0, .238, .258], steel);
    hammerSpur.rotation.x = -.5;

    // ================= GRIP =================
    const grip = new THREE.Group();
    grip.name = 'grip';
    grip.position.set(0, -.148, .188);
    grip.rotation.x = .2;
    gun.add(grip);
    addBox(grip, 'grip frame core', [.15, .345, .195], [0, 0, 0], frameMat);
    for (const side of [-1, 1]) {
      const panel = addRaw(grip, 'checkered grip panel', [.013, .268, .148], [side * .0775, -.006, .012], gripMat);
      panel.name = 'checkered grip panel ' + (side < 0 ? 'L' : 'R');
      addRaw(grip, 'grip backing plate', [.004, .286, .164], [side * .072, -.006, .012], dark);
      // Grip screws + Beretta-style medallion.
      for (const y of [-.092, .072]) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .012, 10), steel);
        screw.rotation.z = Math.PI / 2;
        screw.position.set(side * .086, y, .014);
        grip.add(screw);
      }
      const medallion = new THREE.Mesh(new THREE.CylinderGeometry(.023, .023, .01, 18), bright);
      medallion.rotation.z = Math.PI / 2;
      medallion.position.set(side * .086, -.012, .026);
      grip.add(medallion);
    }
    addBox(grip, 'backstrap', [.095, .31, .032], [0, -.008, .098], dark);
    // Lanyard loop on the butt.
    const lanyard = new THREE.Mesh(new THREE.TorusGeometry(.022, .0075, 8, 14), steel);
    lanyard.name = 'lanyard loop';
    lanyard.position.set(0, -.185, .104);
    lanyard.castShadow = true;
    grip.add(lanyard);
    addBox(grip, 'magazine base plate', [.162, .028, .22], [0, -.183, .004], steel);
    addRaw(grip, 'magazine front lip', [.12, .02, .02], [0, -.183, -.107], steel);

    // Forward finger swell on front strap (subtle rounded block).
    addBox(grip, 'front strap swell', [.085, .22, .026], [0, -.02, -.1], frameMat);

    // Muzzle marker for effects.
    const muzzle = new THREE.Object3D();
    muzzle.name = 'muzzle marker';
    muzzle.position.set(0, .192, -.545);
    gun.add(muzzle);
    gun.userData.muzzle = muzzle;
    gun.userData.slide = slide;

    return gun;
  }
  root.createPistolModel = createPistolModel;
})(window);
