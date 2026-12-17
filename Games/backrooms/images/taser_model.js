/* Reusable low-poly, fictionalized handheld electroshock device model. */
(function (root) {
  function createTaserModel(THREE) {
    const device = new THREE.Group();
    device.name = 'Taser prop';
    const yellow = new THREE.MeshStandardMaterial({ color: 0xd5a92d, roughness: .62, metalness: .18 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x20221e, roughness: .75, metalness: .18 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x77796e, roughness: .38, metalness: .72 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x171d1a, roughness: .24, metalness: .25, emissive: 0x173522, emissiveIntensity: .35 });
    const addBox = (name, size, pos, mat) => {
      // Soft, molded corners keep the chassis and grip from reading as sharp cubes.
      const [w, h, d] = size;
      const radius = Math.min(w, h, d) * .24;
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
      const bevel = Math.min(radius * .48, d * .12);
      const depth = Math.max(.002, d - bevel * 2);
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: true, bevelSegments: 3, bevelSize: bevel,
        bevelThickness: bevel, curveSegments: 4, steps: 1
      });
      geometry.translate(0, 0, -depth / 2);
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.name = name; mesh.position.set(...pos); mesh.castShadow = true; mesh.receiveShadow = true;
      device.add(mesh); return mesh;
    };
    // Body axis points forward along local -Z; handle drops below the center.
    addBox('yellow polymer chassis', [.39, .31, .67], [0, .03, -.05], yellow);
    addBox('rubberized rear spine', [.29, .16, .47], [0, .19, -.055], dark);
    // Distinct front cartridge and twin probe ports.
    addBox('removable cartridge', [.34, .22, .25], [0, -.005, -.43], dark);
    for (const x of [-.105, .105]) {
      const port = new THREE.Mesh(new THREE.CylinderGeometry(.052, .052, .018, 16), metal);
      port.rotation.x = Math.PI / 2; port.position.set(x, .015, -.56); device.add(port);
      const bore = new THREE.Mesh(new THREE.CylinderGeometry(.031, .031, .02, 12), dark);
      bore.rotation.x = Math.PI / 2; bore.position.set(x, .015, -.572); device.add(bore);
    }
    // Ergonomic tapered grip with a rounded heel, angled slightly back like a real handheld unit.
    const gripShape = new THREE.Shape();
    gripShape.moveTo(-.12, .20);
    gripShape.quadraticCurveTo(-.145, .19, -.14, .13);
    gripShape.lineTo(-.12, -.12);
    gripShape.quadraticCurveTo(-.115, -.18, -.055, -.23);
    gripShape.quadraticCurveTo(0, -.265, .055, -.23);
    gripShape.quadraticCurveTo(.12, -.19, .115, -.12);
    gripShape.lineTo(.135, .13);
    gripShape.quadraticCurveTo(.14, .19, .115, .20);
    gripShape.quadraticCurveTo(0, .235, -.12, .20);
    const gripBevel = .025;
    const gripGeometry = new THREE.ExtrudeGeometry(gripShape, {
      depth: .22 - gripBevel * 2, bevelEnabled: true, bevelSegments: 4,
      bevelSize: gripBevel, bevelThickness: gripBevel, curveSegments: 8, steps: 1
    });
    gripGeometry.translate(0, 0, -(.22 - gripBevel * 2) / 2);
    const grip = new THREE.Mesh(gripGeometry, dark);
    grip.name = 'rounded ergonomic grip';
    grip.position.set(0, -.30, .15);
    grip.castShadow = grip.receiveShadow = true;
    device.add(grip);
    // Soft inset panel and low rounded ribs, kept close to the grip surface.
    addBox('grip front inset', [.16, .28, .022], [0, -.30, .032], yellow);
    for (let i = 0; i < 4; i++) addBox('grip rib', [.17, .018, .026], [0, -.205 - i * .061, .054], metal);
    // Trigger and substantial trigger guard.
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(.045, .15, .055), metal);
    trigger.position.set(0, -.13, .11); trigger.rotation.z = -.12; device.add(trigger);
    const guard = new THREE.Mesh(new THREE.TorusGeometry(.105, .018, 8, 20, Math.PI), dark);
    guard.rotation.x = Math.PI / 2; guard.position.set(0, -.16, .105); device.add(guard);
    // Small top status screen, rubberized controls, and raised safety switch.
    addBox('status screen bezel', [.22, .025, .14], [0, .207, -.05], dark);
    addBox('dim green status display', [.17, .012, .09], [0, .224, -.05], glass);
    addBox('left rubber button', [.055, .025, .055], [-.13, .202, .19], dark);
    addBox('right rubber button', [.055, .025, .055], [.13, .202, .19], dark);
    addBox('safety switch', [.09, .055, .08], [0, .22, .255], metal);
    // Side inset and a restrained serial strip make the prop read as equipment.
    addBox('side rubber inset', [.025, .105, .28], [.205, .035, -.08], dark);
    addBox('serial label', [.008, .075, .12], [-.204, .035, -.08], metal);
    // Gentle faceted muzzle lip.
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(.172, .188, .07, 8), yellow);
    lip.rotation.x = Math.PI / 2; lip.position.set(0, .02, -.48); device.add(lip);
    device.scale.setScalar(.82);
    return device;
  }
  root.createTaserModel = createTaserModel;
})(typeof window !== 'undefined' ? window : globalThis);
