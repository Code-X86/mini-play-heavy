(function () {
    'use strict';

    window.createRebarMonsterModel = function (x, z, rotY, material) {
        const creature = new THREE.Group();
        creature.position.set(x, 0, z);
        creature.rotation.y = rotY;
        const rod = (parent, start, end, radius = 0.018) => {
            const a = new THREE.Vector3(...start);
            const b = new THREE.Vector3(...end);
            const delta = new THREE.Vector3().subVectors(b, a);
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.78, radius, delta.length(), 5), material);
            mesh.position.copy(a).add(b).multiplyScalar(0.5);
            mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            parent.add(mesh);
        };

        // Legs are jointed for walking, but remain still in the idle state.
        rod(creature, [0, .92, 0], [.04, 1.55, .02], .034);
        const legL = new THREE.Group();
        legL.position.set(.04, 1.55, .02);
        creature.add(legL);
        rod(legL, [0, 0, 0], [-.31, -.53, .02], .032);
        const shinL = new THREE.Group();
        shinL.position.set(-.31, -.53, .02);
        legL.add(shinL);
        // Calf angles back inward from the thigh even in a neutral pose so
        // front-on silhouettes retain a recognizable knee bend.
        rod(shinL, [0, 0, 0], [.08, -.52, .08], .026);
        const footL = new THREE.Group();
        footL.position.set(.08, -.52, .08);
        shinL.add(footL);
        rod(footL, [0, 0, 0], [-.08, -.43, .24], .021);
        const legR = new THREE.Group();
        legR.position.set(.04, 1.55, .02);
        creature.add(legR);
        rod(legR, [0, 0, 0], [.25, -.57, -.04], .032);
        const shinR = new THREE.Group();
        shinR.position.set(.25, -.57, -.04);
        legR.add(shinR);
        rod(shinR, [0, 0, 0], [-.08, -.52, -.12], .026);
        const footR = new THREE.Group();
        footR.position.set(-.08, -.52, -.12);
        shinR.add(footR);
        rod(footR, [0, 0, 0], [.08, -.43, .24], .021);

        const torso = new THREE.Group();
        torso.position.set(.04, 1.55, .02);
        creature.add(torso);
        rod(torso, [0, 0, 0], [-.07, .53, -.02], .04);
        for (const [y, width] of [[-.23, .30], [-.01, .37], [.22, .31], [.45, .22]]) {
            const skew = (y * 13) % .09;
            rod(torso, [-width, y, skew], [width * .84, y + .06, -skew], .014);
            rod(torso, [-width * .7, y - .07, -.12], [width, y + .03, .13], .012);
        }

        const armL = new THREE.Group();
        armL.position.set(-.07, .53, -.02);
        torso.add(armL);
        rod(armL, [0, 0, 0], [-.38, -.12, .03], .028);
        const elbowL = new THREE.Group();
        elbowL.position.set(-.38, -.12, .03);
        armL.add(elbowL);
        rod(elbowL, [0, 0, 0], [-.29, -.41, .07], .024);
        rod(elbowL, [-.29, -.41, .07], [-.47, -.72, .01], .018);
        rod(elbowL, [-.47, -.72, .01], [-.39, -.88, .11], .012);

        const armR = new THREE.Group();
        armR.position.set(-.07, .53, -.02);
        torso.add(armR);
        rod(armR, [0, 0, 0], [.41, -.14, -.04], .027);
        const elbowR = new THREE.Group();
        elbowR.position.set(.41, -.14, -.04);
        armR.add(elbowR);
        rod(elbowR, [0, 0, 0], [.24, -.46, -.08], .023);
        rod(elbowR, [.24, -.46, -.08], [.44, -.65, -.12], .018);
        rod(elbowR, [.44, -.65, -.12], [.31, -.82, -.04], .012);

        const head = new THREE.Group();
        head.position.set(-.02, .88, -.04);
        torso.add(head);
        rod(head, [0, -.35, 0], [-.12, -.22, .06], .022);
        rod(head, [-.12, -.22, .06], [.11, -.05, .04], .019);
        rod(head, [.11, -.05, .04], [-.04, .11, 0], .018);
        rod(head, [-.04, .11, 0], [-.12, .40, .06], .019);
        rod(head, [-.12, .40, .06], [.11, .23, .04], .018);
        rod(head, [.11, .23, .04], [.21, .13, -.02], .016);
        rod(head, [-.12, -.22, .06], [-.20, .13, -.02], .014);
        for (const side of [-1, 1]) {
            rod(head, [0, 0, 0], [side * .21, .05, .05], .012);
            rod(head, [side * .21, .05, .05], [side * .13, .40, .06], .014);
            rod(head, [side * .21, .05, .05], [side * .23, .13, -.02], .012);
        }

        const eyes = new THREE.Group();
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0x9b3216, emissive: 0x731806, emissiveIntensity: 1.2, roughness: .4 });
        for (const eyeX of [-.065, .065]) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(.026, 8, 6), eyeMat);
            eye.position.set(eyeX, .23, .12);
            eyes.add(eye);
        }
        head.add(eyes);

        creature.userData.baseYaw = rotY;
        creature.userData.phase = Math.random() * Math.PI * 2;
        creature.userData.torso = torso;
        creature.userData.head = head;
        creature.userData.armL = armL;
        creature.userData.armR = armR;
        creature.userData.elbowL = elbowL;
        creature.userData.elbowR = elbowR;
        creature.userData.legL = legL;
        creature.userData.legR = legR;
        creature.userData.shinL = shinL;
        creature.userData.shinR = shinR;
        creature.userData.footL = footL;
        creature.userData.footR = footR;
        creature.userData.eyes = eyes;
        creature.userData.eyeMaterial = eyeMat;
        creature.userData.twitchTimer = .12 + Math.random() * .35;
        creature.userData.jumpTimer = 1.4 + Math.random() * 1.8;
        creature.userData.jumpProgress = null;
        creature.userData.jumpDuration = 1.12;
        creature.userData.kicks = { headX: 0, headY: 0, headZ: 0, torsoX: 0, torsoY: 0, torsoZ: 0, armL: 0, armR: 0 };
        return creature;
    };

    window.animateRebarMonsterModel = function (creature, dt, mode = 'idle', moveSpeed = null) {
        const data = creature.userData;
        const k = data.kicks;
        data.phase += dt;
        data.twitchTimer -= dt;
        if (data.twitchTimer <= 0) {
            const idle = mode === 'idle';
            const force = Math.random() < (mode === 'chasing' ? .52 : .42) ? 1.8 : .9;
            k.headX += (Math.random() - .5) * .9 * force;
            k.headY += (Math.random() - .5) * (idle ? 3.1 : 2.2) * force;
            k.headZ += (Math.random() - .5) * 1.15 * force;
            k.torsoX += (Math.random() - .5) * .28 * force;
            k.torsoY += (Math.random() - .5) * (idle ? 1.05 : .7) * force;
            k.torsoZ += (Math.random() - .5) * .4 * force;
            k.armL += (Math.random() - .5) * 2.3 * force;
            k.armR += (Math.random() - .5) * 2.3 * force;
            data.twitchTimer = .045 + Math.random() * (idle ? .19 : mode === 'chasing' ? .16 : .3);
        }
        const settle = Math.exp(-dt * 11);
        for (const key of Object.keys(k)) k[key] *= settle;
        const t = data.phase;
        const roaming = mode === 'roaming' ? 1 : 0;
        const chasing = mode === 'chasing' ? 1 : 0;

        const gait = roaming * 1.0 + chasing * 1.32;
        const fastStrideRate = Number.isFinite(moveSpeed) ? Math.max(10.5, Math.min(22, moveSpeed * 2)) : 10.4;
        const strideRate = 4.2 + roaming * 3.6 + chasing * (fastStrideRate - 4.2);
        const strideL = Math.sin(t * strideRate);
        const strideR = Math.sin(t * strideRate + Math.PI);
        const kneeL = Math.max(0, Math.sin(t * strideRate + .45));
        const kneeR = Math.max(0, Math.sin(t * strideRate + Math.PI + .45));
        const pushL = Math.max(0, -strideL);
        const pushR = Math.max(0, -strideR);
        let jump = 0;
        let crouch = 0;
        let landing = 0;
        if (chasing) {
            if (data.jumpProgress == null) {
                data.jumpTimer -= dt;
                if (data.jumpRequested || data.jumpTimer <= 0) {
                    data.jumpProgress = 0;
                    data.jumpDuration = data.jumpRequested ? .78 + Math.random() * .12 : .9 + Math.random() * .14;
                    data.jumpTimer = 2.0 + Math.random() * 1.5;
                }
            }
            data.jumpRequested = false;
            if (data.jumpProgress != null) {
                data.jumpProgress = Math.min(1, data.jumpProgress + dt / data.jumpDuration);
                const p = data.jumpProgress;
                jump = Math.sin(Math.PI * p) ** 2;
                if (p < .20) crouch = 1 - p / .20;
                if (p > .76) landing = Math.sin(Math.PI * ((p - .76) / .24));
                if (p >= 1) data.jumpProgress = null;
            }
        } else {
            data.jumpProgress = null;
            data.jumpTimer = Math.max(data.jumpTimer, 1.0);
        }
        const tuck = Math.max(jump, crouch, landing * .55);
        // Compress the shoulders and skull during a jump so the monster folds
        // beneath the low game ceiling before its short, tucked hop.
        data.torso.position.y = 1.55 - tuck * .40;
        data.torso.rotation.x = -.04 - .19 * chasing + .035 * Math.sin(t * (2.3 + roaming * 3.1)) + k.torsoX + crouch * .16 + landing * .18;
        data.torso.rotation.y = .12 * Math.sin(t * (1.3 + roaming * 2.8)) + k.torsoY;
        data.torso.rotation.z = .08 * Math.sin(t * (1.1 + roaming * 4.5)) + k.torsoZ;
        data.head.rotation.x = .07 + .12 * roaming + .28 * chasing + .11 * Math.sin(t * (1.4 + roaming * 3.8)) + k.headX + tuck * .64;
        data.head.rotation.y = .55 * Math.sin(t * (1.3 + roaming * 2.8)) + k.headY;
        data.head.rotation.z = .09 * Math.sin(t * (1.9 + roaming * 4.1)) + k.headZ;
        data.armL.rotation.x = -.15 + .22 * Math.sin(t * (2.8 + roaming * 5.5)) + k.armL - .48 * chasing + tuck * .92;
        data.armR.rotation.x = .18 - .25 * Math.sin(t * (2.2 + roaming * 5.1)) + k.armR - .32 * chasing + tuck * .92;
        data.armL.rotation.z = -.12 + .14 * Math.sin(t * 3.2) + k.armL * .25;
        data.armR.rotation.z = .12 - .14 * Math.sin(t * 2.7) - k.armR * .25;
        data.elbowL.rotation.x = .06 + .22 * Math.max(0, Math.sin(t * 4.4 + .3)) + k.armL * .08 + tuck * .76;
        data.elbowR.rotation.x = .08 + .24 * Math.max(0, Math.sin(t * 4.4 + Math.PI + .3)) + k.armR * .08 + tuck * .76;
        // Swing the thigh forward, fold the calf during lift, then point the
        // foot down and extend it through the ground-push part of the stride.
        // Positive world Z is forward in the preview and game; invert the
        // hip swing so the foot reaches forward before planting and trailing.
        data.legL.rotation.x = -strideL * gait * .78;
        data.legR.rotation.x = -strideR * gait * .78;
        data.legL.rotation.z = strideL * gait * .14;
        data.legR.rotation.z = strideR * gait * .14;
        data.shinL.rotation.x = kneeL * gait * 1.55 + jump * .78 + crouch * .24;
        data.shinR.rotation.x = kneeR * gait * 1.55 + jump * .78 + crouch * .24;
        data.shinL.rotation.z = kneeL * gait * .58;
        data.shinR.rotation.z = -kneeR * gait * .58;
        data.footL.rotation.x = -data.shinL.rotation.x * .38 - pushL * gait * .58 - jump * .2;
        data.footR.rotation.x = -data.shinR.rotation.x * .38 - pushR * gait * .58 - jump * .2;
        data.footL.rotation.z = -data.shinL.rotation.z * .35;
        data.footR.rotation.z = -data.shinR.rotation.z * .35;
        creature.position.y = jump * .72 - crouch * .045;
        data.eyes.scale.setScalar(.92 + (mode === 'chasing' ? .22 : 0) + (Math.random() < .04 ? .65 : 0));
        data.eyeMaterial.emissiveIntensity = 1.2 + (mode === 'chasing' ? .65 : 0) + jump * .35 + (Math.random() < .08 ? .8 : 0);
    };
})();
