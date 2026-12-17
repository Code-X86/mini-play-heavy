(function () {
    'use strict';

    const variantCount = 300;
    window.backroomsWallArtCount = variantCount;
    window.createBackroomsWallArtCanvas = function (variant) {
            const canvas = document.createElement('canvas');
            canvas.width = 192;
            canvas.height = 256;
            const ctx = canvas.getContext('2d');
            // Keep the established 384x512 composition coordinates while
            // cutting per-variant canvas and texture memory to one quarter.
            ctx.scale(0.5, 0.5);
            let seed = (0x71a39 + variant * 0x91f31) >>> 0;
            const random = () => {
                seed = (Math.imul(seed ^ (seed >>> 15), 1 | seed) + 0x6d2b79f5) >>> 0;
                let t = seed;
                t = Math.imul(t ^ (t >>> 7), 61 | t);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
            const ink = (alpha = 0.94) => `rgba(5,4,3,${alpha})`;

            // Repeatedly redraw shaky paths with hand-like point wobble. The
            // inconsistent pressure and overdraw make these read as marker scrawls.
            const scratch = (points, width = 6, passes = 3, wobble = 4, alpha = 0.9) => {
                for (let pass = 0; pass < passes; pass++) {
                    ctx.beginPath();
                    ctx.lineWidth = Math.max(1.2, width + (random() - 0.5) * width * 0.5);
                    ctx.strokeStyle = ink(alpha * (0.7 + random() * 0.3));
                    ctx.lineCap = random() > 0.5 ? 'round' : 'square';
                    ctx.lineJoin = 'round';
                    points.forEach(([x, y], index) => {
                        const px = x + (random() - 0.5) * wobble;
                        const py = y + (random() - 0.5) * wobble;
                        if (index === 0) ctx.moveTo(px, py);
                        else {
                            const mx = (px + points[index - 1][0]) * 0.5 + (random() - 0.5) * wobble * 1.4;
                            const my = (py + points[index - 1][1]) * 0.5 + (random() - 0.5) * wobble * 1.4;
                            ctx.quadraticCurveTo(mx, my, px, py);
                        }
                    });
                    ctx.stroke();
                }
            };
            const scribbleRing = (cx, cy, rx, ry, passes = 4, width = 5) => {
                for (let pass = 0; pass < passes; pass++) {
                    const pts = [];
                    const count = 27 + Math.floor(random() * 10);
                    for (let i = 0; i <= count; i++) {
                        const a = (i / count) * Math.PI * 2;
                        const rough = 0.78 + random() * 0.43;
                        pts.push([cx + Math.cos(a) * rx * rough, cy + Math.sin(a) * ry * rough]);
                    }
                    scratch(pts, width * (0.65 + random() * 0.7), 1, 3, 0.86);
                }
            };
            const hatch = (x, y, count, dx, dy, spacing, width = 2.4) => {
                for (let i = 0; i < count; i++) {
                    const off = (i - count * 0.5) * spacing;
                    scratch([[x + off, y], [x + off + dx * 0.42, y + dy * 0.45], [x + off + dx, y + dy]], width * (0.5 + random()), 1, 5, 0.72);
                }
            };

            if (variant >= 4) {
                // Seeded layouts provide 296 stable drawings while cycling
                // through ten hand-sketched compositions. Every canvas gets a
                // separate seed, so proportions, placement, pressure, and
                // overdraw vary even when a base composition repeats.
                const motif = (variant - 4) % 10;
                const cx = 105 + random() * 170;
                const cy = 125 + random() * 240;
                const eye = (x, y, scale = 1) => {
                    scribbleRing(x, y, 22 * scale, 10 * scale, 4, 4 + random() * 3);
                    scratch([[x - 8 * scale, y], [x + 2 * scale, y - 3 * scale], [x + 10 * scale, y + 1 * scale]], 3.5 * scale, 2, 4, 0.95);
                };
                const figure = (x, y, scale = 1, lean = 0) => {
                    const p = (dx, dy) => [x + (dx + lean * dy) * scale, y + dy * scale];
                    scribbleRing(...p(0, -82), 21 * scale, 26 * scale, 5, 6 * scale);
                    scratch([p(-3, -55), p(-20, -8), p(-14, 42), p(-35, 116)], 8 * scale, 4, 9, 0.94);
                    scratch([p(4, -52), p(26, -6), p(18, 44), p(46, 112)], 8 * scale, 4, 9, 0.94);
                    scratch([p(-16, -28), p(-60, 4), p(-79, 50)], 7 * scale, 3, 8, 0.9);
                    scratch([p(17, -25), p(56, 5), p(82, 37)], 7 * scale, 3, 8, 0.9);
                    hatch(x, y - 1 * scale, 12, 48 * scale, 68 * scale, 7 * scale, 2.5 * scale);
                };
                // A seeded margin treatment changes the drawing's silhouette
                // and density without adding another full composition pass.
                const edgeTreatment = Math.floor(random() * 4);
                if (edgeTreatment === 0) {
                    scratch([[12 + random() * 32, 20], [20 + random() * 25, 260], [12 + random() * 32, 500]], 3 + random() * 3, 2, 14, .72);
                } else if (edgeTreatment === 1) {
                    for (let i = 0; i < 5; i++) {
                        const ex = 18 + random() * 348;
                        const ey = 18 + random() * 470;
                        scratch([[ex, ey], [ex + (random() - .5) * 55, ey + 35 + random() * 65]], 2 + random() * 3, 1, 16, .7);
                    }
                } else if (edgeTreatment === 2) {
                    scratch([[20, 480], [80 + random() * 60, 488], [240 + random() * 70, 470], [360, 490]], 2 + random() * 4, 2, 18, .68);
                }
                if (motif === 0) {
                    // Crooked door with too many attempts at a handle and gap.
                    for (let i = 0; i < 6; i++) {
                        const j = (i - 2.5) * 5;
                        scratch([[cx - 74 + j, cy - 120], [cx - 82 + j, cy + 130], [cx + 70 + j, cy + 126], [cx + 75 + j, cy - 116]], 5 + random() * 3, 1, 9, 0.82);
                    }
                    scratch([[cx + 34, cy - 102], [cx + 22, cy + 112], [cx + 53, cy + 120]], 9, 5, 7, 0.95);
                    scribbleRing(cx + 44, cy + 10, 8, 11, 5, 4);
                    for (let i = 0; i < 18; i++) scratch([[cx - 100 + random() * 190, cy - 100 + random() * 220], [cx - 65 + random() * 150, cy - 90 + random() * 190]], 2 + random() * 3, 1, 12, 0.75);
                } else if (motif === 1) {
                    // A badly proportioned figure seen from behind.
                    figure(cx, cy, .82 + random() * .24, (random() - .5) * .35);
                    for (let i = 0; i < 7; i++) eye(60 + random() * 265, 45 + random() * 420, .5 + random() * .6);
                    scratch([[cx - 105, cy + 8], [cx + 108, cy - 4]], 3, 4, 23, .8);
                } else if (motif === 2) {
                    // Face scribbled, erased, and drawn over again.
                    for (let i = 0; i < 5; i++) scribbleRing(cx + (random() - .5) * 28, cy + (random() - .5) * 34, 62 + random() * 15, 84 + random() * 20, 3, 5 + random() * 3);
                    eye(cx - 26, cy - 5, 1.0); eye(cx + 28, cy - 11, .9);
                    scratch([[cx - 16, cy + 8], [cx + 3, cy + 36], [cx - 5, cy + 47], [cx + 20, cy + 51]], 5, 4, 8, .95);
                    for (let i = 0; i < 20; i++) scratch([[cx - 72 + random() * 145, cy + 50 + random() * 100], [cx - 68 + random() * 145, cy + 45 + random() * 115]], 4 + random() * 6, 2, 18, .9);
                } else if (motif === 3) {
                    // Reaching arms with ragged fingers, pushed into the margins.
                    for (const side of [-1, 1]) {
                        const sx = cx + side * 95;
                        scratch([[sx, 510], [sx - side * 8, 390], [cx + side * 62, 300], [cx + side * 46, 220], [cx + side * 60, 145]], 11, 4, 12, .96);
                        for (let f = 0; f < 5; f++) scratch([[cx + side * (43 + f * 9), 150], [cx + side * (35 + f * 15), 68 - random() * 35]], 5 + random() * 3, 3, 8, .96);
                    }
                    hatch(cx, cy + 30, 20, 72, -80, 6, 3.1);
                } else if (motif === 4) {
                    // A hallway that collapses into an overdrawn black knot.
                    for (let i = 0; i < 8; i++) {
                        const shift = (i - 3.5) * 7;
                        scratch([[35 + shift, 30], [80 + shift, 180], [cx + (random() - .5) * 50, cy], [80 + shift, 340], [35 + shift, 490]], 4 + random() * 5, 2, 12, .9);
                        scratch([[350 - shift, 25], [300 - shift, 190], [cx + (random() - .5) * 50, cy], [300 - shift, 330], [350 - shift, 490]], 4 + random() * 5, 2, 12, .9);
                    }
                    scribbleRing(cx, cy, 20, 18, 12, 8);
                } else if (motif === 5) {
                    // Unreadable handwritten warning marks and frantic underlines.
                    for (let row = 0; row < 8; row++) {
                        const y = 55 + row * 56 + (random() - .5) * 18;
                        let x = 24 + random() * 30;
                        while (x < 350) {
                            const w = 8 + random() * 28;
                            scratch([[x, y + random() * 10], [x + w * .35, y - 12 - random() * 17], [x + w * .62, y + 12 + random() * 9], [x + w, y - 5]], 3 + random() * 3, 2, 8, .94);
                            x += w + 9 + random() * 12;
                        }
                        scratch([[25, y + 20], [180 + random() * 80, y + 24], [350, y + 15]], 2 + random() * 3, 2, 15, .86);
                    }
                } else if (motif === 6) {
                    // A nest of spirals and sightless eyes.
                    for (let ring = 0; ring < 5; ring++) scribbleRing(cx, cy, 24 + ring * 20, 30 + ring * 27, 3, 4 + random() * 3);
                    for (let i = 0; i < 12; i++) {
                        const a = random() * Math.PI * 2;
                        eye(cx + Math.cos(a) * (50 + random() * 95), cy + Math.sin(a) * (65 + random() * 130), .45 + random() * .75);
                    }
                    hatch(cx - 30, cy + 10, 21, 125, 73, 6, 3);
                } else if (motif === 7) {
                    // A crawling thing: joints, bent limbs, and a low uneven spine.
                    const nodes = [];
                    for (let i = 0; i < 7; i++) nodes.push([35 + i * 52 + (random() - .5) * 22, 270 + (random() - .5) * 90]);
                    scratch(nodes, 15, 5, 12, .95);
                    nodes.forEach(([x, y], i) => {
                        scribbleRing(x, y, 12 + random() * 8, 13 + random() * 8, 3, 4);
                        const dir = i % 2 ? -1 : 1;
                        scratch([[x, y], [x - 12, y + dir * 55], [x - 34 + random() * 15, y + dir * 120]], 8, 4, 12, .94);
                        scratch([[x, y], [x + 10, y - dir * 46], [x + 33, y - dir * 105]], 7, 4, 11, .93);
                    });
                } else if (motif === 8) {
                    // Repeated arrows that tilt into a scribbled void.
                    for (let i = 0; i < 22; i++) {
                        const x = 25 + random() * 330;
                        const y = 22 + random() * 470;
                        const dx = cx - x;
                        const dy = cy - y;
                        const length = 30 + random() * 100;
                        const mag = Math.hypot(dx, dy) || 1;
                        const ex = x + dx / mag * length;
                        const ey = y + dy / mag * length;
                        scratch([[x, y], [ex, ey]], 3 + random() * 4, 2, 10, .9);
                        scratch([[ex, ey], [ex - 12, ey - 3], [ex - 5, ey - 14]], 3, 2, 6, .9);
                    }
                    scribbleRing(cx, cy, 34, 48, 8, 7);
                } else {
                    // A lopsided shadow figure covered in frantic strike-throughs.
                    figure(cx, cy + 18, .92, (random() - .5) * .5);
                    for (let i = 0; i < 26; i++) {
                        const y = random() * 512;
                        const x = random() * 384;
                        scratch([[x, y], [x + (random() - .5) * 170, y + (random() - .5) * 65], [x + (random() - .5) * 230, y + (random() - .5) * 100]], 2 + random() * 7, 2, 18, .88);
                    }
                    hatch(cx + 10, cy + 70, 19, -95, 120, 6, 3.3);
                }
            } else if (variant === 0) {
                // Tall, crooked thing with a scratched-over face.
                scribbleRing(191, 83, 37, 45, 6, 8);
                scratch([[184, 119], [147, 160], [163, 207], [132, 267], [147, 330], [117, 405], [93, 459]], 13, 5, 9, 0.95);
                scratch([[202, 120], [239, 162], [218, 211], [256, 270], [235, 329], [271, 391], [283, 455]], 12, 5, 9, 0.94);
                scratch([[167, 148], [115, 180], [90, 238], [65, 276]], 8, 5, 10, 0.95);
                scratch([[222, 150], [270, 188], [293, 240], [323, 264]], 8, 5, 10, 0.95);
                hatch(192, 184, 17, 80, 92, 8, 2.8);
                scratch([[150, 74], [173, 62], [194, 86], [214, 60], [229, 91], [207, 101], [187, 86], [169, 104]], 5, 6, 7, 0.94);
                for (let i = 0; i < 13; i++) scratch([[35 + random() * 50, 85 + i * 23], [80 + random() * 25, 70 + i * 25]], 2.6, 2, 11, 0.78);
            } else if (variant === 1) {
                // Unsteady cluster of eyes, dragged marker and angry cross-outs.
                for (let i = 0; i < 8; i++) {
                    const x = 76 + random() * 230;
                    const y = 72 + random() * 350;
                    scribbleRing(x, y, 28 + random() * 29, 9 + random() * 14, 4, 5 + random() * 4);
                    ctx.fillStyle = ink(0.94);
                    ctx.beginPath();
                    ctx.ellipse(x + (random() - 0.5) * 9, y + (random() - 0.5) * 7, 4 + random() * 5, 8 + random() * 6, random(), 0, Math.PI * 2);
                    ctx.fill();
                }
                for (let i = 0; i < 17; i++) {
                    const y = random() * 512;
                    scratch([[random() * 130, y], [75 + random() * 125, y + (random() - 0.5) * 35], [215 + random() * 140, y - 10 + random() * 35]], 2 + random() * 5, 2, 11, 0.8);
                }
                scratch([[43, 99], [123, 166], [72, 192], [190, 223], [108, 274], [245, 310], [80, 377]], 7, 4, 13, 0.94);
                hatch(208, 321, 16, -114, 83, 7, 3.4);
            } else if (variant === 2) {
                // A room drawn over and over until the perspective stops making sense.
                for (let i = 0; i < 7; i++) {
                    const j = i * 4;
                    scratch([[37 + j, 68 - j * 0.4], [43 + j, 442], [344 - j, 449 - j * 0.5], [336 - j, 60 + j]], 5 + random() * 4, 2, 12, 0.86);
                }
                scratch([[38, 69], [145, 176], [242, 166], [336, 60]], 6, 5, 8, 0.94);
                scratch([[43, 440], [146, 329], [236, 336], [343, 451]], 7, 5, 9, 0.92);
                for (let i = 0; i < 8; i++) {
                    const y = 182 + i * 27;
                    scratch([[143 + random() * 12, y], [234 - random() * 10, y + (random() - 0.5) * 14]], 3 + random() * 3, 2, 9, 0.85);
                }
                scratch([[159, 181], [165, 245], [156, 330], [211, 329], [204, 246], [213, 178]], 8, 6, 9, 0.96);
                hatch(187, 255, 20, 55, 62, 6, 3);
            } else {
                // A badly drawn reaching hand surrounded by restless scratches.
                scratch([[71, 461], [89, 382], [102, 311], [118, 250], [116, 188], [108, 129], [117, 94], [135, 91], [148, 148], [155, 206], [166, 107], [178, 88], [195, 96], [193, 164], [196, 201], [215, 122], [231, 110], [246, 126], [226, 229], [222, 292], [251, 210], [270, 203], [285, 221], [256, 318], [241, 382], [226, 455]], 10, 5, 9, 0.96);
                scratch([[78, 448], [130, 468], [182, 464], [230, 444]], 8, 5, 10, 0.9);
                for (let i = 0; i < 18; i++) {
                    const x = 30 + random() * 325;
                    const y = random() * 512;
                    scratch([[x, y], [x + (random() - 0.5) * 70, y + 12 + random() * 80], [x + (random() - 0.5) * 100, y + 50 + random() * 90]], 2 + random() * 4, 2, 14, 0.8);
                }
                hatch(176, 334, 18, 102, 66, 7, 3.2);
            }

            // Desperate wayfinding graffiti appears on a portion of the art:
            // shaky marker lettering, crossed underlines, and arrows that
            // disagree about which way the exit is.
            if (random() < 0.58) {
                const messageX = 135 + random() * 114;
                const messageY = 88 + random() * 330;
                const angle = (random() - 0.5) * 0.22;
                ctx.save();
                ctx.translate(messageX, messageY);
                ctx.rotate(angle);
                ctx.font = `bold ${38 + Math.floor(random() * 18)}px Courier New, monospace`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';
                ctx.fillStyle = ink(.36);
                ctx.fillText('SAVE US', (random() - 0.5) * 4, (random() - 0.5) * 4);
                for (let pass = 0; pass < 3; pass++) {
                    ctx.strokeStyle = ink(0.82 + random() * 0.15);
                    ctx.lineWidth = 2.4 + random() * 3.6;
                    ctx.strokeText('SAVE US', (random() - 0.5) * 7, (random() - 0.5) * 7);
                }
                ctx.restore();
                scratch([[messageX - 105, messageY + 30], [messageX - 18, messageY + 34 + random() * 12], [messageX + 105, messageY + 27]], 3 + random() * 4, 2, 11, .9);
                if (random() < .55) {
                    scratch([[messageX - 78, messageY + 40], [messageX + 33, messageY + 45], [messageX + 95, messageY + 37]], 2 + random() * 3, 1, 9, .75);
                }
            }
            if (random() < 0.82) {
                const arrowCount = 1 + Math.floor(random() * 4);
                for (let arrow = 0; arrow < arrowCount; arrow++) {
                    const ax = 30 + random() * 324;
                    const ay = 35 + random() * 440;
                    const angle = Math.floor(random() * 8) * Math.PI / 4 + (random() - 0.5) * 0.3;
                    const length = 44 + random() * 80;
                    const tipX = ax + Math.cos(angle) * length;
                    const tipY = ay + Math.sin(angle) * length;
                    const headLength = 18 + random() * 12;
                    const headAngle = 0.62 + random() * 0.22;
                    scratch([[ax, ay], [ax + Math.cos(angle) * length * 0.38 + (random() - 0.5) * 10, ay + Math.sin(angle) * length * 0.38], [tipX, tipY]], 5 + random() * 5, 2 + Math.floor(random() * 2), 8, .93);
                    for (const side of [-1, 1]) {
                        scratch([
                            [tipX, tipY],
                            [tipX - Math.cos(angle - side * headAngle) * headLength, tipY - Math.sin(angle - side * headAngle) * headLength]
                        ], 4 + random() * 4, 2, 7, .92);
                    }
                    if (random() < .35) scratch([[ax - 12, ay + 10], [ax + 14, ay - 8]], 2.5, 2, 12, .72);
                }
            }

            // Dirty finger-like smears and stray marker strokes around the drawing.
            for (let i = 0; i < 28; i++) {
                const x = random() * 384;
                const y = random() * 512;
                scratch([[x, y], [x + (random() - 0.5) * 30, y + 5 + random() * 23]], 1.5 + random() * 3.5, 1, 8, 0.46);
            }
            return canvas;
    };
    window.createBackroomsWallArtCanvases = function () {
        return Array.from({ length: variantCount }, (_, variant) =>
            window.createBackroomsWallArtCanvas(variant));
    };
})();
