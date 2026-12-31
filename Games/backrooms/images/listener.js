// The Listener: a long, pale, eyeless swimmer that finds its way by ear. Body and tail follow the
// head like a chain; ears, jaw and arms are posed by whoever moves it. All of it is generated here.
(function () {
  'use strict';
  const LINKS = 17, LINK = .29, AROUND = 10;
  const PALE = [.60, .57, .55], DARK = [.17, .15, .17], FLESH = [.30, .07, .08], BONE = [.78, .74, .62], WEB = [.42, .25, .27];
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const ease = (t, a, b) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
  function along(stops, t) {
    for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
      const [a, ...p] = stops[i - 1], [b, ...q] = stops[i], k = (t - a) / (b - a || 1);
      return p.map((v, j) => v + (q[j] - v) * k);
    }
    return stops[stops.length - 1].slice(1);
  }

  // Wet skin. Below the surface it takes on the colour of the water, like the tiles around it.
  function skin(THREE, pond, side) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .36, metalness: 0, side });
    material.onBeforeCompile = shader => {
      shader.uniforms.pond = { value: pond };
      shader.vertexShader = 'varying vec3 vWet;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWet = (modelMatrix * vec4(transformed, 1.)).xyz;');
      shader.fragmentShader = 'varying vec3 vWet; uniform float pond;\n' + shader.fragmentShader
        .replace('#include <color_fragment>', [
          '#include <color_fragment>',
          'float vein = sin(vWet.x * 31. + 4. * sin(vWet.z * 17.)) * sin(vWet.z * 27. + 3. * sin(vWet.y * 23.));',
          'diffuseColor.rgb *= .90 + .14 * vein;'
        ].join('\n'))
        .replace('#include <tonemapping_fragment>', [
          'float sunk = max(0., pond - vWet.y); vec3 up = normalize(cameraPosition - vWet);',
          'float path = sunk * (1. + 1. / max(.28, abs(up.y)));',
          'gl_FragColor.rgb = gl_FragColor.rgb * exp(-path * vec3(.62, .075, .11)) + vec3(.003, .050, .055) * (1. - exp(-path * .46));',
          '#include <tonemapping_fragment>'
        ].join('\n'));
    };
    material.customProgramCacheKey = () => 'listener';
    return material;
  }

  function sheet() {
    const g = { position: [], color: [], index: [] };
    g.point = (p, c) => { g.position.push(...p); g.color.push(...c); return g.position.length / 3 - 1; };
    // A skin over rows of points; each row has the same number of them.
    g.skin = (rows, columns, at) => {
      const first = g.position.length / 3;
      for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) { const [p, c] = at(i / rows, j / columns); g.point(p, c); }
      for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
        const a = first + i * (columns + 1) + j, b = a + columns + 1;
        g.index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    };
    g.spike = (root, tip, width, tone) => {
      const base = [0, 1, 2].map(k => { const a = k / 3 * Math.PI * 2; return g.point([root[0] + Math.cos(a) * width, root[1], root[2] + Math.sin(a) * width], mix(tone, DARK, .35)); }), top = g.point(tip, tone);
      for (let k = 0; k < 3; k++) g.index.push(base[k], top, base[(k + 1) % 3]);
    };
    g.done = THREE => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(g.position, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(g.color, 3));
      geometry.setIndex(g.index);
      geometry.computeVertexNormals();
      return geometry;
    };
    return g;
  }

  // Sections of the skull from the neck to the snout: half width, half height, middle.
  const SKULL = [[0, .13, .15, 0], [.18, .19, .20, .03], [.42, .215, .205, .055], [.66, .175, .15, .04], [.86, .115, .085, .012], [1, .03, .025, 0]];
  const JAW = [[0, .12, .05, 0], [.35, .165, .075, -.012], [.7, .125, .055, 0], [1, .03, .02, .015]];

  function headShapes(THREE) {
    const skull = sheet(), jaw = sheet(), ear = sheet(), throat = sheet();
    skull.skin(16, 22, (t, a) => {
      const [w, h, y] = along(SKULL, t), turn = a * Math.PI * 2, s = Math.sin(turn), c = Math.cos(turn);
      // Flat underneath, where the mouth is, with two hollows where eyes would be.
      const low = s < 0 && t > .3 ? .30 : 1, hollow = .032 * Math.exp(-((t - .60) ** 2) / .006 - ((Math.abs(c) - .74) ** 2) / .03) * (s > 0 ? 1 : 0);
      return [[c * (w - hollow), y + s * h * low - hollow * .6, .30 - t * .95], mix(PALE, DARK, Math.min(1, hollow * 22 + (s < 0 ? .25 : 0) + .30 * ease(t, .8, 1)))];
    });
    for (let k = 0; k < 18; k++) {
      const u = k / 17 * 2 - 1, t = 1 - .62 * u * u, [w] = along(SKULL, .34 + .62 * t), z = .30 - (.34 + .62 * t) * .95, x = Math.sign(u || 1) * w * .84;
      const long = .055 + .05 * ((k * 7) % 5) / 5;
      skull.spike([x, -.02, z], [x * .92, -.03 - long, z - .012], .008, BONE);
    }
    jaw.skin(10, 14, (t, a) => {
      const [w, h, y] = along(JAW, t), turn = a * Math.PI * 2, s = Math.sin(turn), c = Math.cos(turn);
      return [[c * w, y + (s > 0 ? s * h * .25 : s * h), -t * .62], s > .1 ? FLESH : mix(PALE, DARK, .2 + .2 * t)];
    });
    for (let k = 0; k < 14; k++) {
      const u = k / 13 * 2 - 1, t = .95 - .7 * u * u, [w] = along(JAW, t), x = Math.sign(u || 1) * w * .86;
      jaw.spike([x, .012, -t * .62], [x * .9, .075 + .035 * ((k * 5) % 4) / 4, -t * .62 - .01], .007, BONE);
    }
    throat.skin(6, 10, (t, a) => { const c = Math.cos(a * 6.2832), s = Math.sin(a * 6.2832), r = .125 * (1 - t * .75); return [[c * r, s * r * .6 - .01, -.16 + t * .34], mix(FLESH, [.02, .005, .006], t)]; });
    // One ear, spread to the side: a web between seven ribs.
    ear.skin(12, 6, (a, r) => {
      const rib = Math.abs(Math.cos(a * Math.PI * 6)), turn = -.35 + a * 2.35, long = (.40 + .20 * Math.sin(a * Math.PI)) * (.86 + .14 * rib) * r;
      return [[Math.cos(turn) * long, Math.sin(turn) * long, .10 * r * r + .025 * (1 - rib) * r], mix(mix(WEB, PALE, rib * .55), DARK, .35 * r * r)];
    });
    return { skull: skull.done(THREE), jaw: jaw.done(THREE), ear: ear.done(THREE), throat: throat.done(THREE) };
  }

  function limb(THREE, long, thick, thin) {
    const g = sheet();
    g.skin(8, 8, (t, a) => {
      const c = Math.cos(a * 6.2832), s = Math.sin(a * 6.2832), r = (thick + (thin - thick) * t) * (1 + .22 * Math.sin(t * Math.PI) - .10 * Math.exp(-((t - .5) ** 2) / .01));
      return [[c * r, s * r, -t * long], mix(PALE, DARK, .18 + .30 * Math.abs(t - .5))];
    });
    return g.done(THREE);
  }

  function create(THREE, pond) {
    const front = skin(THREE, pond, THREE.FrontSide), both = skin(THREE, pond, THREE.DoubleSide), shapes = headShapes(THREE);
    const upper = limb(THREE, .62, .055, .042), fore = limb(THREE, .74, .044, .026), bone = limb(THREE, .20, .014, .009), tip = limb(THREE, .17, .010, .003);

    function one() {
      const group = new THREE.Group(), head = new THREE.Group(), chest = new THREE.Group();
      const jaw = new THREE.Mesh(shapes.jaw, both), ears = [-1, 1].map(side => { const ear = new THREE.Mesh(shapes.ear, both); ear.position.set(side * .15, .08, .10); ear.scale.x = side; head.add(ear); return ear; });
      head.add(new THREE.Mesh(shapes.skull, both), new THREE.Mesh(shapes.throat, both), jaw);
      jaw.position.set(0, -.045, .0);
      const arms = [-1, 1].map(side => {
        const shoulder = new THREE.Group(), elbow = new THREE.Group(), wrist = new THREE.Group(), fingers = [];
        shoulder.position.set(side * .13, -.05, 0);
        elbow.position.z = -.62; wrist.position.z = -.74;
        shoulder.add(new THREE.Mesh(upper, front), elbow); elbow.add(new THREE.Mesh(fore, front), wrist);
        for (let k = 0; k < 4; k++) {
          const finger = new THREE.Group(), end = new THREE.Group();
          finger.position.x = side * (k - 1.5) * .024; end.position.z = -.20;
          finger.add(new THREE.Mesh(bone, front), end); end.add(new THREE.Mesh(tip, front));
          wrist.add(finger); fingers.push({ finger, end });
        }
        chest.add(shoulder);
        return { side, shoulder, elbow, wrist, fingers };
      });
      const body = new THREE.BufferGeometry(), count = LINKS * (AROUND + 1), spots = new Float32Array(count * 3), ways = new Float32Array(count * 3), tones = new Float32Array(count * 3), index = [];
      for (let i = 0; i < LINKS; i++) for (let j = 0; j <= AROUND; j++) {
        const t = i / (LINKS - 1), up = Math.sin(j / AROUND * Math.PI * 2), tone = mix(mix(PALE, DARK, .15 + .55 * t), WEB, up > .9 || up < -.9 ? .5 * t : 0);
        tones.set(tone, (i * (AROUND + 1) + j) * 3);
        if (i + 1 < LINKS && j < AROUND) { const a = i * (AROUND + 1) + j, b = a + AROUND + 1; index.push(a, b, a + 1, b, b + 1, a + 1); }
      }
      body.setAttribute('position', new THREE.BufferAttribute(spots, 3).setUsage(THREE.DynamicDrawUsage));
      body.setAttribute('normal', new THREE.BufferAttribute(ways, 3).setUsage(THREE.DynamicDrawUsage));
      body.setAttribute('color', new THREE.BufferAttribute(tones, 3));
      body.setIndex(index);
      const trunk = new THREE.Mesh(body, both);
      trunk.frustumCulled = false;
      group.add(trunk, head, chest);
      head.rotation.order = chest.rotation.order = 'YXZ';
      const chain = Array.from({ length: LINKS }, () => new THREE.Vector3()), neck = new THREE.Vector3(), way = new THREE.Vector3(), aside = new THREE.Vector3(), up = new THREE.Vector3(), at = new THREE.Vector3();
      let laid = false, stroke = 0;
      const now = { ears: 0, jaw: 0, reach: 0 };

      return {
        group,
        // s: x, y, z of the head, yaw, pitch, pace (m/s), and ears, jaw and reach from 0 to 1.
        pose(s, dt, time) {
          for (const key in now) now[key] += (s[key] - now[key]) * (1 - Math.exp(-dt * (key === 'jaw' ? 7 : 5)));
          stroke += dt * (1.1 + s.pace * 1.15);
          head.position.set(s.x, s.y, s.z);
          // It tilts its head while it listens.
          head.rotation.set(s.pitch, s.yaw, .22 * Math.sin(time * .7) * now.ears * (1 - now.reach));
          head.updateMatrixWorld();
          neck.set(0, 0, .27).applyMatrix4(head.matrixWorld);
          way.set(Math.sin(s.yaw), -.12 - .8 * Math.max(0, s.pitch), Math.cos(s.yaw)).normalize();
          if (!laid || chain[0].distanceTo(neck) > 3) { chain.forEach((p, i) => p.copy(neck).addScaledVector(way, i * LINK)); laid = true; }
          chain[0].copy(neck);
          chain[1].copy(neck).addScaledVector(way, LINK);
          for (let i = 2; i < LINKS; i++) {
            // Each link is drawn after the one before it, and drifts back to its depth.
            chain[i].y += (Math.min(chain[1].y - .10, pond - .35) - chain[i].y) * (1 - Math.exp(-dt * 1.6));
            at.copy(chain[i]).sub(chain[i - 1]);
            chain[i].copy(chain[i - 1]).addScaledVector(at, LINK / (at.length() || 1));
          }
          for (let i = 0; i < LINKS; i++) {
            const t = i / (LINKS - 1), a = chain[Math.max(0, i - 1)], b = chain[Math.min(LINKS - 1, i + 1)];
            way.copy(b).sub(a).normalize();
            aside.set(way.z, 0, -way.x).normalize();
            up.crossVectors(way, aside).normalize();
            if (up.y < 0) up.negate();
            const sway = .26 * t * t * Math.sin(stroke * 3.1 - t * 5.2), wide = (.13 + .085 * Math.sin(Math.min(1, t * 2.6) * Math.PI)) * (1 - t) ** .75 + .008;
            // Towards the tail the body turns into a tall fin.
            const tall = wide * (1 + .25 * t) + .17 * ease(t, .55, .82) * (1 - ease(t, .9, 1));
            for (let j = 0; j <= AROUND; j++) {
              const turn = j / AROUND * Math.PI * 2, c = Math.cos(turn), h = Math.sin(turn), k = (i * (AROUND + 1) + j) * 3;
              const spine = h > .95 ? .025 * Math.abs(Math.sin(i * 1.7)) : 0;
              for (let n = 0; n < 3; n++) {
                const e = 'xyz'[n];
                spots[k + n] = chain[i][e] + aside[e] * (c * wide + sway) + up[e] * (h * tall + spine);
                ways[k + n] = aside[e] * c * tall + up[e] * h * wide;
              }
              const l = Math.hypot(ways[k], ways[k + 1], ways[k + 2]) || 1;
              ways[k] /= l; ways[k + 1] /= l; ways[k + 2] /= l;
            }
          }
          body.attributes.position.needsUpdate = body.attributes.normal.needsUpdate = true;
          jaw.rotation.x = -.06 - .92 * now.jaw + .05 * Math.sin(time * 9) * now.jaw;
          ears.forEach((ear, i) => { const side = i ? 1 : -1; ear.rotation.y = side * (1.35 - 1.20 * now.ears) + .10 * Math.sin(time * 5 + i) * now.ears; ear.scale.set(side * (.55 + .45 * now.ears), .55 + .45 * now.ears, 1); });
          chest.position.copy(chain[1]);
          chest.rotation.set(s.pitch * .5, s.yaw, 0);
          for (const { side, shoulder, elbow, wrist, fingers } of arms) {
            // Pulling through the water, or held out in front with the fingers spread.
            const pull = Math.sin(stroke * 1.55 + (side > 0 ? Math.PI : 0)), r = now.reach;
            shoulder.rotation.set((-.50 + .55 * pull) * (1 - r) + .30 * r, (-side * (1.75 + .85 * pull)) * (1 - r) - side * .34 * r, 0, 'YXZ');
            elbow.rotation.set((.35 + .30 * pull) * (1 - r) - .10 * r, side * ((.45 + .35 * pull) * (1 - r) + .46 * r), 0);
            wrist.rotation.set(-.25 * (1 - r) - .10 * r, side * .25 * r, 0);
            fingers.forEach(({ finger, end }, k) => { finger.rotation.set(-.10 + .06 * Math.sin(time * 6 + k), -side * (k - 1.5) * (.10 + .20 * r), 0); end.rotation.x = -.18 - .45 * r; });
          }
        },
        lay() { laid = false; }
      };
    }
    return { one };
  }
  window.Listener = { create };
})();
