// One rigid block. The end of the arm is the pivot for both the watch
// animation and the mounted item, including recoil and drinking.
(function () {
    const metal = (color, roughness = .52, metalness = .32) =>
        new THREE.MeshStandardMaterial({color:new THREE.Color(color).convertSRGBToLinear(), roughness, metalness});
    const palette = {
        shell: metal(0x576460), edge: metal(0xa9afa0, .38, .55),
        rubber: metal(0x222826, .85, .07), joint: metal(0x353d3c),
        orange: metal(0xe98b38), paint: metal(0xd5d0b7)
    };
    const cube = new THREE.BoxGeometry(1,1,1);
    function panel(parent, mat, w,h,d, x,y,z) {
        const mesh = new THREE.Mesh(cube, mat);
        mesh.scale.set(w,h,d);
        mesh.position.set(x,y,z);
        parent.add(mesh);
        return mesh;
    }
    const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.64,0,.64,'ZXY'));
    function create(faceTexture, withWatch = true) {
        const {shell, edge, rubber, joint, orange} = palette;
        const arm = new THREE.Group();
        arm.name = 'Survey arm';
        panel(arm,shell,.218,.68,.19, 0,-.34,0);
        panel(arm,edge,.22,.013,.192,0,-.026,0);
        panel(arm,orange,.22,.02,.192,0,-.352,0);
        panel(arm,rubber,.22,.012,.192,0,-.37,0);
        if (withWatch) {
            const dial = new THREE.Group();
            arm.add(dial);
            // Continuous band around all four faces, with a clasp on the back.
            panel(arm,rubber,.236,.096,.208,0,-.22,0);
            for (const y of [-.261,-.179]) panel(arm,joint,.238,.005,.21,0,y,0);
            panel(arm,edge,.083,.088,.012,0,-.22,-.107);
            panel(arm,joint,.055,.064,.014,0,-.22,-.11);
            for (const x of [-.095,.095]) {
                for (const y of [-.256,-.184]) panel(arm,edge,.023,.014,.021,x,y,.108);
            }
            dial.position.set(0,-.22,.116);
            dial.name = 'Watch case';
            panel(dial, rubber, .193,.126,.035, 0,0,0);
            panel(dial, edge, .18,.111,.014, 0,0,.02);
            panel(dial, joint, .169,.098,.009, 0,0,.027);
            panel(dial, orange, .012,.038,.02, .098,.012,0);
            for (const x of [-.083,.083]) for (const y of [-.047,.047])
                panel(dial,rubber,.006,.006,.004,x,y,.027);
            const face = new THREE.Mesh(new THREE.PlaneGeometry(.156,.08),
                new THREE.MeshBasicMaterial({map:faceTexture,toneMapped:false}));
            face.position.z = .032;
            dial.add(face);
        }
        const mount = new THREE.Group();
        mount.name = 'Arm end';
        mount.position.set(0,.012,0);
        mount.rotation.set(.05,.32,-.045,'YXZ');
        mount.quaternion.premultiply(base.clone().invert());
        arm.add(mount);
        arm.userData.mount = mount;
        return arm;
    }

    const raised = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.174,.38,.185,'ZXY'));
    const action = new THREE.Euler(), delta = new THREE.Quaternion();
    function pose(arm, t, aspect, sway=0, bob=0, kick=0, reload=0, sip=0, low=0) {
        const width = Math.min(1,aspect/1.22);
        const rest = 1-t;
        const narrow = Math.max(0,1-aspect);
        const depth = Math.max(0,.78/aspect-1);
        arm.position.set((.32*width + .21*narrow + .012*sway)*rest - (.115-.106*narrow)*t - .22*width*sip,
            (-.397 - .295*depth)*rest + .128*t + bob - .028*reload + .26*sip - .033*low,
            -.79 + .184*t + .035*kick + .105*sip - .48*depth);
        arm.quaternion.copy(base).slerp(raised,t);
        action.set(.18*kick + .21*reload*rest + 1.19*sip - .12*low,
            .025*sway - .25*sip, .41*reload*rest + .32*sip,'YXZ');
        arm.quaternion.premultiply(delta.setFromEuler(action));
    }
    window.SurveyArm = {create, pose, panel, palette};
})();
