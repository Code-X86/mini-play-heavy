/*
 * field_arms.js
 * First-person arms shared by every held item: guns, taser, bottle, wrist
 * watch and empty hands. Hand meshes come from PistolHands.builders.
 *
 * Units are metres at life size. View space: camera at the origin, -Z forward.
 * Item space: -Z muzzle / forward, +Y up, +X right.
 * Hand space: +X fingertips, +Z back of the hand, index side +Y (right) or -Y (left).
 *
 *   const arms = FieldArms.create(THREE, { watchTexture });
 *   arms.addItem('pistol', object3D, parts);
 *   viewScene.add(arms.root);
 *   arms.update(dt, input);
 */
(function (global) {
  'use strict';

  var FINGERS = ['index', 'middle', 'ring', 'pinky'];

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function damp(rate, dt) { return 1 - Math.exp(-rate * dt); }

  /* ---------------------------------------------------------------- *
   * Poses. p: wrist, x: finger direction, z: back of the hand,
   * elbow: view space, thumb: hand space control points,
   * or thumbAt: the last four of them in item space.
   * ---------------------------------------------------------------- */
  var ELBOW_R = [0.27, -0.44, 0.02];
  var ELBOW_L = [-0.27, -0.44, 0.02];

  var RIGHT = {
    pistol: { // web of the hand high behind the grip, wrist in line with the bore
      p: [0.0000, 0.0150, 0.1430], x: [0.41, -0.24, -0.88], z: [0.90, 0.0, 0.42],
      curls: { index: [0.55, 0.15, 0.05], middle: [0.50, 1.45, 0.95], ring: [0.52, 1.45, 0.95], pinky: [0.56, 1.45, 0.95] },
      spread: 0.30, elbow: [0.17, -0.38, 0.10],
      thumbAt: [[-0.012, 0.036, 0.114], [-0.025, 0.036, 0.094], [-0.031, 0.034, 0.068], [-0.032, 0.031, 0.042]]
    },
    m4a1: { // web of the hand high behind the grip, three fingers round its front, thumb along the left
      p: [0.0066, -0.0681, 0.1316], x: [0.395, -0.219, -0.892], z: [0.908, 0.241, 0.343],
      curls: { index: [0.02, 0.58, 0.60], middle: [1.15, 1.00, 0.95], ring: [1.25, 0.80, 0.95], pinky: [1.25, 0.35, 0.90] },
      spread: 0.46, elbow: [0.22, -0.42, 0.12],
      thumbAt: [[0.000, -0.0388, 0.0960], [-0.0190, -0.0440, 0.0774], [-0.0220, -0.0460, 0.0500], [-0.0205, -0.0500, 0.0260]]
    },
    shotgun: { // over the wrist of the stock, thumb across the top
      p: [0.0454, -0.0225, 0.1437], x: [-0.126, -0.535, -0.836], z: [0.992, -0.054, -0.115],
      curls: { index: [0.02, 0.30, 0.42], middle: [1.35, 1.05, 0.65], ring: [1.35, 1.08, 0.35], pinky: [1.35, 0.90, 0.20] },
      spread: 0.36, elbow: [0.25, -0.40, 0.14],
      thumbAt: [[0.0190, -0.0130, 0.1070], [0.0080, -0.0120, 0.0960], [-0.0080, -0.0100, 0.0856], [-0.0227, -0.0127, 0.0740]]
    },
    taser: {
      p: [0.0300, -0.0500, 0.1130], x: [0.13, -0.10, -0.985], z: [0.99, 0.02, 0.13],
      curls: { index: [0.10, 0.22, 0.16], middle: [0.40, 1.36, 0.86], ring: [0.42, 1.36, 0.86], pinky: [0.46, 1.32, 0.86] },
      spread: 0.20, elbow: ELBOW_R,
      thumb: [[0.012, 0.028, -0.004], [0.020, 0.044, -0.030], [0.038, 0.048, -0.058], [0.060, 0.044, -0.070], [0.080, 0.038, -0.070]]
    },
    water: {
      p: [0.0600, -0.0100, 0.0560], x: [-0.16, 0.05, -0.985], z: [0.985, 0.0, -0.16],
      curls: { index: [0.72, 0.84, 0.50], middle: [0.74, 0.86, 0.52], ring: [0.76, 0.88, 0.54], pinky: [0.82, 0.92, 0.56] },
      spread: 0.07, elbow: [0.30, -0.44, 0.02],
      thumb: [[0.014, 0.028, -0.006], [0.022, 0.042, -0.032], [0.030, 0.044, -0.062], [0.046, 0.040, -0.086], [0.066, 0.034, -0.098]]
    },
    fist: {
      view: true, p: [0.2050, -0.2250, -0.3300], x: [-0.26, 0.20, -0.94], z: [0.95, 0.12, 0.28],
      curls: { index: [1.50, 1.70, 0.75], middle: [1.52, 1.72, 0.75], ring: [1.55, 1.72, 0.75], pinky: [1.58, 1.70, 0.75] },
      spread: 0.0, elbow: [0.27, -0.42, 0.10],
      thumb: [[0.014, 0.030, -0.006], [0.038, 0.038, -0.028], [0.062, 0.030, -0.050], [0.078, 0.013, -0.060], [0.084, -0.006, -0.060]]
    },
    rest: {
      view: true, p: [0.24, -0.50, -0.22], x: [-0.10, 0.10, -0.98], z: [0.80, 0.60, 0.0],
      curls: { index: [0.62, 0.80, 0.45], middle: [0.74, 0.92, 0.50], ring: [0.80, 0.96, 0.52], pinky: [0.84, 0.98, 0.52] },
      spread: 0.05, elbow: [0.30, -0.60, 0.05],
      thumb: [[0.014, 0.030, -0.004], [0.034, 0.044, -0.016], [0.056, 0.046, -0.032], [0.076, 0.036, -0.044], [0.092, 0.022, -0.050]]
    }
  };
  // Open hand thrown out for balance.
  RIGHT.flail = {
    view: true, p: [0.2050, -0.1350, -0.3900], x: [0.30, 0.52, -0.80], z: [0.34, 0.70, 0.62],
    curls: { index: [0.20, 0.34, 0.22], middle: [0.28, 0.42, 0.26], ring: [0.34, 0.50, 0.30], pinky: [0.30, 0.46, 0.28] },
    spread: 0.17, elbow: [0.30, -0.44, 0.06],
    thumb: [[0.012, 0.030, -0.004], [0.032, 0.054, -0.012], [0.052, 0.074, -0.022], [0.070, 0.088, -0.034], [0.084, 0.098, -0.044]]
  };
  // Trigger finger once it is inside the guard.
  var TRIGGER_CURLS = { pistol: [0.35, 0.90, 0.80], m4a1: [0.33, 0.87, 0.72], shotgun: [0.02, 0.46, 0.68], taser: [0.16, 0.80, 0.70] };
  var TRIGGER_SPREAD = { pistol: 0.02, m4a1: 0.50, shotgun: 0.32, taser: 0.16 };

  var FIST = RIGHT.rest.curls;
  var THUMB_L_REST = RIGHT.rest.thumb.map(function (p) { return [p[0], -p[1], p[2]]; });

  var LEFT = {
    support: { // heel of the palm on the open grip panel, fingers over the right hand
      p: [-0.0420, 0.0030, 0.0950], x: [-0.05, -0.48, -0.87], z: [-0.98, 0.12, 0.0],
      curls: { index: [0.40, 1.20, 0.70], middle: [0.40, 1.18, 0.70], ring: [0.40, 1.18, 0.70], pinky: [0.44, 1.18, 0.70] },
      spread: 0.05, elbow: [-0.19, -0.40, 0.06],
      thumbAt: [[-0.050, 0.022, 0.080], [-0.042, 0.029, 0.058], [-0.037, 0.030, 0.032], [-0.033, 0.029, 0.006]]
    },
    magazine: { // relative to the seated magazine
      p: [-0.0300, -0.1650, 0.0920], x: [0.10, 0.92, -0.36], z: [-0.84, -0.05, -0.54],
      curls: { index: [0.55, 0.80, 0.45], middle: [0.62, 0.92, 0.50], ring: [0.66, 0.95, 0.52], pinky: [0.70, 0.98, 0.52] },
      spread: 0.05, elbow: [-0.22, -0.50, 0.02],
      thumb: [[0.014, -0.030, -0.006], [0.034, -0.046, -0.022], [0.056, -0.048, -0.042], [0.078, -0.040, -0.054], [0.094, -0.030, -0.058]]
    },
    slide: {
      p: [-0.0760, 0.1080, 0.0840], x: [0.955, -0.02, -0.29], z: [0.05, 0.99, 0.08],
      curls: { index: [0.46, 0.86, 0.50], middle: [0.46, 0.88, 0.50], ring: [0.46, 0.88, 0.50], pinky: [0.48, 0.88, 0.50] },
      spread: 0.03, elbow: [-0.40, -0.34, 0.02],
      thumb: [[0.014, -0.030, -0.006], [0.034, -0.042, -0.020], [0.054, -0.044, -0.036], [0.074, -0.038, -0.044], [0.090, -0.030, -0.046]]
    },
    handguard: { // from below, fingers up the far side, thumb along the near one
      p: [-0.0523, -0.0595, -0.1886], x: [0.9265, 0.1175, -0.3575], z: [0.102, -0.993, -0.062],
      curls: { index: [0.85, 0.60, 1.00], middle: [1.00, 0.60, 0.95], ring: [1.20, 0.38, 0.90], pinky: [1.35, 0.25, 0.40] },
      spread: 0.07, elbow: [-0.25, -0.46, -0.04],
      thumbAt: [[-0.0400, -0.0370, -0.2340], [-0.0410, -0.0180, -0.2500], [-0.0392, 0.0010, -0.2620], [-0.0330, 0.0175, -0.2740]]
    },
    rifleMagazine: { // round its lower half, relative to the seated magazine
      p: [-0.0619, -0.1483, -0.0042], x: [0.355, 0.255, -0.899], z: [-0.930, 0.002, -0.367],
      curls: { index: [0.35, 1.30, 0.95], middle: [0.45, 1.55, 0.85], ring: [0.50, 1.50, 0.85], pinky: [0.40, 1.25, 0.75] },
      spread: 0.07, elbow: [-0.26, -0.50, 0.02],
      thumbAt: [[-0.0310, -0.1220, -0.0250], [-0.0240, -0.1080, -0.0400], [-0.0212, -0.0950, -0.0560], [-0.0196, -0.0840, -0.0720]]
    },
    foreEnd: { // the pump, from below
      p: [-0.0752, -0.0925, -0.2998], x: [0.9225, 0.258, -0.287], z: [0.270, -0.963, 0.002],
      curls: { index: [0.35, 0.72, 0.45], middle: [0.45, 0.88, 0.42], ring: [0.60, 0.70, 0.66], pinky: [0.65, 0.58, 0.40] },
      spread: 0.07, elbow: [-0.26, -0.48, -0.04],
      thumbAt: [[-0.0470, -0.0600, -0.3340], [-0.0400, -0.0420, -0.3500], [-0.0360, -0.0240, -0.3640], [-0.0310, -0.0080, -0.3740]]
    },
    shell: { // a shell between thumb and fingers, below the loading port
      p: [-0.0560, -0.1480, 0.0130], x: [0.25, 0.54, -0.80], z: [-0.75, -0.42, -0.51],
      curls: { index: [0.22, 0.42, 0.26], middle: [0.28, 0.50, 0.30], ring: [0.46, 0.72, 0.40], pinky: [0.62, 0.86, 0.46] },
      spread: 0.05, elbow: [-0.24, -0.50, 0.02],
      thumbAt: [[-0.0370, -0.1080, -0.0160], [-0.0260, -0.0900, -0.0400], [-0.0180, -0.0740, -0.0640], [-0.0150, -0.0650, -0.0860]]
    },
    pouch: { // at the belt, just out of sight
      view: true, p: [-0.150, -0.400, -0.200], x: [0.22, -0.30, -0.93], z: [-0.85, 0.35, -0.30],
      curls: { index: [0.42, 0.62, 0.36], middle: [0.46, 0.66, 0.38], ring: [0.60, 0.80, 0.44], pinky: [0.70, 0.90, 0.48] },
      spread: 0.05, elbow: [-0.30, -0.52, 0.08],
      thumb: [[0.012, -0.030, -0.004], [0.034, -0.046, -0.020], [0.058, -0.046, -0.038], [0.082, -0.036, -0.050], [0.102, -0.024, -0.056]]
    },
    boltCatch: { // the palm strikes the button on the left of the receiver
      p: [-0.0520, -0.0760, 0.0420], x: [0.10, 0.55, -0.83], z: [-0.98, 0.06, -0.10],
      curls: { index: [0.10, 0.22, 0.14], middle: [0.12, 0.24, 0.16], ring: [0.16, 0.28, 0.18], pinky: [0.22, 0.34, 0.20] },
      spread: 0.10, elbow: [-0.30, -0.44, 0.04],
      thumb: [[0.012, -0.030, -0.004], [0.032, -0.052, -0.010], [0.052, -0.068, -0.018], [0.070, -0.080, -0.026], [0.086, -0.088, -0.032]]
    },
    cap: { // on the bottle cap
      p: [-0.0700, 0.1050, 0.0500], x: [0.80, -0.05, -0.60], z: [-0.10, 0.98, -0.15],
      curls: { index: [0.70, 0.90, 0.40], middle: [0.74, 0.94, 0.42], ring: [0.86, 1.02, 0.50], pinky: [0.94, 1.06, 0.50] },
      spread: 0.02, elbow: [-0.40, -0.40, 0.02],
      thumb: [[0.014, -0.030, -0.006], [0.036, -0.044, -0.022], [0.058, -0.042, -0.042], [0.078, -0.030, -0.054], [0.092, -0.018, -0.058]]
    },
    watch: {
      view: true, p: [0.0450, -0.0480, -0.3000], x: [0.955, 0.26, -0.10], z: [0.07, 0.30, 0.95],
      curls: FIST, spread: 0.04, elbow: [-0.40, -0.23, -0.26], thumb: THUMB_L_REST
    },
    reach: {
      view: true, p: [-0.0900, -0.1500, -0.3600], x: [0.24, 0.26, -0.93], z: [-0.38, 0.88, 0.16],
      curls: { index: [0.16, 0.24, 0.16], middle: [0.20, 0.28, 0.18], ring: [0.26, 0.32, 0.20], pinky: [0.32, 0.36, 0.22] },
      spread: 0.12, elbow: [-0.27, -0.46, 0.04],
      thumb: [[0.012, -0.030, -0.004], [0.032, -0.052, -0.010], [0.052, -0.070, -0.018], [0.070, -0.082, -0.026], [0.086, -0.090, -0.032]]
    },
    push: {
      view: true, p: [-0.1100, -0.1300, -0.3400], x: [0.16, 0.95, -0.26], z: [-0.16, 0.28, 0.94],
      curls: { index: [0.10, 0.14, 0.10], middle: [0.08, 0.12, 0.10], ring: [0.10, 0.14, 0.10], pinky: [0.14, 0.18, 0.12] },
      spread: 0.12, elbow: [-0.24, -0.46, 0.00],
      thumb: [[0.012, -0.030, -0.004], [0.032, -0.054, -0.006], [0.052, -0.074, -0.010], [0.070, -0.088, -0.014], [0.084, -0.098, -0.018]]
    },
    fist: {
      view: true, p: [-0.2050, -0.2250, -0.3300], x: [0.26, 0.20, -0.94], z: [-0.95, 0.12, 0.28],
      curls: { index: [1.50, 1.70, 0.75], middle: [1.52, 1.72, 0.75], ring: [1.55, 1.72, 0.75], pinky: [1.58, 1.70, 0.75] },
      spread: 0.0, elbow: [-0.27, -0.42, 0.10],
      thumb: [[0.014, -0.030, -0.006], [0.038, -0.038, -0.028], [0.062, -0.030, -0.050], [0.078, -0.013, -0.060], [0.084, 0.006, -0.060]]
    },
    rest: {
      view: true, p: [-0.24, -0.50, -0.22], x: [0.10, 0.10, -0.98], z: [-0.80, 0.60, 0.0],
      curls: FIST, spread: 0.05, elbow: [-0.30, -0.60, 0.05], thumb: THUMB_L_REST
    }
  };

  function mirrorX(v) { return [-v[0], v[1], v[2]]; }
  LEFT.flail = {
    view: true, p: mirrorX(RIGHT.flail.p), x: mirrorX(RIGHT.flail.x), z: mirrorX(RIGHT.flail.z),
    curls: RIGHT.flail.curls, spread: RIGHT.flail.spread, elbow: mirrorX(RIGHT.flail.elbow),
    thumb: RIGHT.flail.thumb.map(function (p) { return [p[0], -p[1], p[2]]; })
  };

  // Item placement: position of the item origin plus pitch, yaw, roll.
  var ITEMS = {
    pistol: {
      hip: { p: [0.088, -0.128, -0.400], r: [0.030, 0.085, -0.035] },
      sprint: { p: [0.078, -0.187, -0.390], r: [0.22, 0.15, 0.02] },
      lowered: { p: [0.110, -0.480, -0.270], r: [-0.75, 0.25, -0.10] },
      aimDistance: 0.50, // eye to item origin
      pivot: [0.012, -0.010, 0.095],
      recoil: { back: 0.024, lift: 0.004, pitch: 0.17, yaw: 0.022, roll: 0.045, aimScale: 0.55 },
      gun: {
        support: 'support', magazine: 'magazine', rack: 'slide', axis: [0, -0.935, 0.355], clear: 0.15,
        // How the gun is turned while the magazine changes, and while the slide is worked.
        tilt: { p: [-0.040, 0.112, 0.030], r: [0.34, 0.26, -0.42] }, racked: { p: [0, -0.062, 0], r: [-0.24, -0.05, 0.52] }
      }
    },
    m4a1: {
      hip: { p: [0.104, -0.112, -0.350], r: [0.035, 0.075, -0.045] },
      sprint: { p: [0.050, -0.165, -0.330], r: [0.40, 0.80, 0.34] },
      lowered: { p: [0.130, -0.520, -0.200], r: [-0.85, 0.30, -0.10] },
      aimDistance: 0.168,
      pivot: [0, -0.030, 0.240], // the shoulder
      recoil: { kick: 26, back: 0.022, lift: 0.001, pitch: 0.030, yaw: 0.010, roll: 0.018, aimScale: 0.50 },
      raise: 2.7,
      gun: {
        holographic: true,
        support: 'handguard', magazine: 'rifleMagazine', rack: 'boltCatch', axis: [0, -0.998, -0.060], clear: 0.17,
        tilt: { p: [-0.030, 0.078, 0.010], r: [0.26, 0.14, -0.46] }, racked: { p: [0, 0, 0], r: [0, 0, 0.08] }
      }
    },
    shotgun: {
      hip: { p: [0.110, -0.112, -0.350], r: [0.035, 0.080, -0.050] },
      sprint: { p: [0.055, -0.165, -0.330], r: [0.40, 0.78, 0.32] },
      lowered: { p: [0.130, -0.540, -0.200], r: [-0.85, 0.30, -0.10] },
      aimDistance: 0.440,
      pivot: [0, -0.060, 0.340],
      recoil: { kick: 50, back: 0.044, lift: 0.004, pitch: 0.105, yaw: 0.012, roll: 0.030, aimScale: 0.60 },
      raise: 2.5,
      gun: {
        support: 'foreEnd', shell: 'shell',
        // Seconds after a shot: the pump starts back, is back, starts forward, is home.
        pump: [0.22, 0.35, 0.41, 0.54],
        tilt: { p: [-0.045, 0.075, 0.020], r: [0.24, 0.22, -0.72] }, racked: { p: [0, 0, 0], r: [0, 0, 0] }
      }
    },
    taser: {
      hip: { p: [0.115, -0.108, -0.385], r: [0.030, 0.090, -0.040] },
      aim: { p: [0.000, -0.066, -0.360], r: [0.0, 0.0, 0.0] },
      sprint: { p: [0.125, -0.185, -0.370], r: [0.18, 0.16, 0.02] },
      lowered: { p: [0.130, -0.480, -0.270], r: [-0.75, 0.25, -0.10] },
      pivot: [0.012, -0.050, 0.060],
      recoil: { back: 0.010, lift: 0.001, pitch: 0.06, yaw: 0.010, roll: 0.020, aimScale: 0.7 }
    },
    water: {
      hip: { p: [0.150, -0.140, -0.400], r: [0.080, 0.25, -0.10] },
      sprint: { p: [0.170, -0.215, -0.360], r: [-0.10, 0.35, -0.20] },
      lowered: { p: [0.160, -0.500, -0.270], r: [-0.40, 0.30, -0.10] },
      pivot: [0.03, 0, 0.04],
      recoil: { back: 0, lift: 0, pitch: 0, yaw: 0, roll: 0, aimScale: 1 }
    }
  };

  // Reload schedules in seconds. away: the free hand leaves for the belt; back: it returns with a
  // magazine; ready: the magazine is lined up. The last section only runs on an empty gun.
  var RELOADS = {
    pistol: {
      tactical: { duration: 1.55, release: 0.20, away: [0.06, 0.44], back: 0.55, ready: 0.90, seat: 1.05 },
      empty: { duration: 2.05, release: 0.20, away: [0.06, 0.44], back: 0.55, ready: 0.90, seat: 1.05, grab: 1.36, pull: 1.46, letGo: 1.54 }
    },
    m4a1: {
      tactical: { duration: 2.10, release: 0.28, away: [0.10, 0.62], back: 0.78, ready: 1.26, seat: 1.46 },
      empty: { duration: 2.50, release: 0.24, away: [0.08, 0.60], back: 0.76, ready: 1.24, seat: 1.44, grab: 1.76, pull: 1.80, letGo: 1.86 }
    },
    // One shell after the other: first at the port after start, then one every so often; seat is the
    // point within each turn at which it is in. An empty gun is pumped at the end.
    shotgun: { start: 0.44, each: 0.58, seat: 0.68, end: 0.38, pumped: 0.76 }
  };
  var shellPlans = {};
  // The schedule of a reload. count: shells to load, for guns that are loaded one by one.
  function planOf(type, empty, count) {
    var r = RELOADS[type];
    if (!r.each) return r[empty ? 'empty' : 'tactical'];
    count = clamp(Math.round(count) || 1, 1, 12);
    var key = type + count + (empty ? 'e' : '');
    if (shellPlans[key]) return shellPlans[key];
    var loaded = r.start + count * r.each, seats = [];
    for (var i = 0; i < count; i++) seats.push(r.start + (i + r.seat) * r.each);
    return shellPlans[key] = {
      shells: count, start: r.start, each: r.each, seats: seats, seatAt: r.seat, loaded: loaded, level: loaded + 0.32,
      duration: loaded + (empty ? r.pumped : r.end), pumpBack: empty ? loaded + 0.42 : 0, pumpHome: empty ? loaded + 0.60 : 0
    };
  }
  // How far back the pump is, 0 to 1.
  function pumpOf(gun, plan, time, age) {
    if (!gun || !gun.pump) return 0;
    if (plan) return plan.pumpBack ? smooth(plan.pumpBack - 0.12, plan.pumpBack, time) * (1 - smooth(plan.pumpHome - 0.12, plan.pumpHome, time)) : 0;
    return smooth(gun.pump[0], gun.pump[1], age) * (1 - smooth(gun.pump[2], gun.pump[3], age));
  }
  // Which shell is being loaded, and how far through its turn.
  function shellAt(plan, time) {
    var i = clamp(Math.floor((time - plan.start) / plan.each), 0, plan.shells - 1);
    return { index: i, turn: (time - plan.start) / plan.each - i, last: i === plan.shells - 1 };
  }

  function create(THREE, options) {
    options = options || {};
    var B = global.PistolHands.builders;
    var mats = B.makeMaterials(THREE);
    var root = new THREE.Group();
    root.name = 'First-person arms';
    var socket = new THREE.Group();
    socket.name = 'Item socket';
    root.add(socket);

    function V(a) { return new THREE.Vector3(a[0], a[1], a[2]); }
    function quat(r) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], 'YXZ')); }
    function basis(xa, za) {
      var x = V(xa).normalize(), z = V(za);
      z.addScaledVector(x, -z.dot(x)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
    }
    function thumbOf(def) {
      if (def.thumb) return def.thumb;
      var toHand = basis(def.x, def.z).invert(), origin = V(def.p);
      var root = [0.012, (Object.keys(RIGHT).some(function (k) { return RIGHT[k] === def; }) ? 1 : -1) * 0.028, -0.005];
      return [root].concat(def.thumbAt.map(function (p) {
        return V(p).sub(origin).applyQuaternion(toHand).toArray();
      }));
    }
    // Finger curls, index spread and thumb points flattened for cheap blending.
    function shapeOf(def) {
      var out = [];
      FINGERS.forEach(function (f) { out.push.apply(out, def.curls[f]); });
      out.push(def.spread);
      thumbOf(def).forEach(function (p) { out.push.apply(out, p); });
      return out;
    }
    function compile(def) {
      return { view: !!def.view, p: V(def.p), q: basis(def.x, def.z), e: V(def.elbow), s: shapeOf(def) };
    }
    function blank() {
      return { p: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Vector3(), s: new Float32Array(28) };
    }
    function compileAll(set) {
      var out = {};
      Object.keys(set).forEach(function (k) { out[k] = compile(set[k]); });
      return out;
    }
    var R = compileAll(RIGHT), L = compileAll(LEFT);

    /* ---- Hands, cuffs and sleeves ---- */
    function buildArm(side, name) {
      var hand = B.buildHandRig(THREE, mats, side, name + ' hand');
      var cuff = new THREE.Group();
      cuff.name = name + ' cuff';
      cuff.add(B.createSleeveCuff(THREE, mats));
      var sleeve = B.createSleeveTube(THREE, mats.sleeve, 26, 20, name + ' sleeve');
      root.add(hand.group, cuff, sleeve.mesh);
      return {
        side: side, hand: hand, cuff: cuff, sleeve: sleeve, pose: blank(), shape: new Float32Array(28).fill(9),
        radii: side > 0 ? B.THUMB_R_RADII : B.THUMB_L_RADII
      };
    }
    var right = buildArm(1, 'Right'), left = buildArm(-1, 'Left');

    // Rebuild only the digits whose shape changed enough to be seen.
    function applyShape(arm, s) {
      var i, k, changed;
      for (i = 0; i < 4; i++) {
        changed = i === 0 && Math.abs(s[12] - arm.shape[12]) > 0.006;
        for (k = 0; k < 3; k++) changed = changed || Math.abs(s[i * 3 + k] - arm.shape[i * 3 + k]) > 0.006;
        if (!changed) continue;
        var entry = arm.hand.fingerMap[FINGERS[i]];
        var def = i === 0 ? Object.assign({}, entry.def, { spread: s[12] }) : entry.def;
        entry.mesh.geometry.dispose();
        entry.mesh.geometry = B.buildFingerGeometry(THREE, arm.side, def, [s[i * 3], s[i * 3 + 1], s[i * 3 + 2]]);
        for (k = 0; k < 3; k++) arm.shape[i * 3 + k] = s[i * 3 + k];
        if (i === 0) arm.shape[12] = s[12];
      }
      changed = false;
      for (i = 13; i < 28; i++) changed = changed || Math.abs(s[i] - arm.shape[i]) > 0.0006;
      if (changed) {
        var pts = [];
        for (i = 0; i < 5; i++) pts.push([s[13 + i * 3], s[14 + i * 3], s[15 + i * 3]]);
        var mesh = arm.hand.thumbGroup.userData.mesh;
        mesh.geometry.dispose();
        mesh.geometry = B.buildThumbGeometry(THREE, pts, arm.radii);
        for (i = 13; i < 28; i++) arm.shape[i] = s[i];
      }
    }

    /* ---- Wrist watch, worn over the left cuff ---- */
    if (options.watchTexture) {
      var watch = new THREE.Group();
      watch.name = 'Wrist watch';
      var rubber = mats.magDark, metal = mats.steel;
      var strap = new THREE.Mesh(B.cylinderXGeometry(THREE, 0.0408, 0.0350, 0.022, 28, false), rubber);
      watch.add(strap);
      var part = function (w, h, d, z, mat) {
        var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        mesh.position.z = z;
        watch.add(mesh);
      };
      part(0.0700, 0.0430, 0.0100, 0.0370, rubber);
      part(0.0660, 0.0390, 0.0030, 0.0425, metal);
      part(0.0620, 0.0345, 0.0020, 0.0436, rubber);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(0.0590, 0.0300),
        new THREE.MeshBasicMaterial({ map: options.watchTexture, toneMapped: false }));
      face.position.z = 0.0450;
      watch.add(face);
      watch.position.x = -0.0605;
      left.cuff.add(watch);
    }

    /* ---- Items ---- */
    var items = {};
    function addItem(name, object, parts) {
      var def = ITEMS[name];
      var entry = { def: def, object: object, parts: parts || {}, pivot: V(def.pivot), poses: {} };
      ['hip', 'aim', 'sprint', 'lowered'].forEach(function (k) {
        if (def[k]) entry.poses[k] = { p: V(def[k].p), q: quat(def[k].r) };
      });
      if (def.gun && def.gun.holographic) {
        // The eye goes behind the middle of the glass; the reticle marks the line of the bore.
        var glass = entry.parts.sight;
        entry.poses.aim = { p: new THREE.Vector3(-glass[0], -glass[1], -def.aimDistance), q: new THREE.Quaternion() };
      } else if (def.gun) {
        // Level the sight line on the optical axis.
        var front = V(entry.parts.sight), rear = V(entry.parts.rearSight);
        var pitch = Math.atan2(rear.y - front.y, rear.z - front.z);
        var q = quat([pitch, 0, 0]);
        var at = front.clone().applyQuaternion(q);
        entry.sight = front;
        entry.poses.aim = { p: new THREE.Vector3(-at.x, -at.y, -def.aimDistance), q: q };
      }
      object.visible = false;
      socket.add(object);
      items[name] = entry;
      return entry;
    }

    /* ---- Mutable state ---- */
    var S = {
      time: 0, item: null, wanted: null, raise: 0, aim: 0, sprint: 0, near: 0, crouch: 0,
      watch: 0, reach: 0, push: 0, support: 0, run: 0, zoom: 0, fall: 0,
      lagX: 0, lagY: 0, pump: 0, rec: 0, recV: 0, recSide: 0, shotAge: 9, trigger: 0, slideLocked: false, reloadT: -1, sip: 0, lowReady: 0
    };
    var tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
    var basePose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    var scratch = blank(), leftPose = blank(), rightPose = blank();
    var forward = new THREE.Vector3(), aimed = new THREE.Vector3();
    var magP = new THREE.Vector3(), magQ = new THREE.Quaternion();
    var magAxis = new THREE.Vector3(), slidePull = new THREE.Vector3();

    // Resolve a compiled pose into root space.
    function resolve(out, pose) {
      out.p.copy(pose.p); out.q.copy(pose.q); out.e.copy(pose.e);
      for (var i = 0; i < 28; i++) out.s[i] = pose.s[i];
      if (!pose.view) {
        out.p.applyQuaternion(socket.quaternion).add(socket.position);
        out.q.premultiply(socket.quaternion);
      }
      return out;
    }
    function blend(out, to, t) {
      if (t <= 0) return out;
      out.p.lerp(to.p, t); out.q.slerp(to.q, t); out.e.lerp(to.e, t);
      for (var i = 0; i < 28; i++) out.s[i] = lerp(out.s[i], to.s[i], t);
      return out;
    }

    var xAxis = new THREE.Vector3(), yAxis = new THREE.Vector3(), zAxis = new THREE.Vector3();
    var handX = new THREE.Vector3(), attach = new THREE.Vector3(), basisM = new THREE.Matrix4();
    function placeArm(arm, pose) {
      applyShape(arm, pose.s);
      arm.hand.group.position.copy(pose.p);
      arm.hand.group.quaternion.copy(pose.q);
      // The forearm runs to the elbow, limited to a plausible wrist bend.
      xAxis.subVectors(pose.p, pose.e).normalize();
      handX.set(1, 0, 0).applyQuaternion(pose.q);
      var bend = xAxis.angleTo(handX), limit = 0.95;
      if (bend > limit) xAxis.lerp(handX, (bend - limit) / bend).normalize();
      zAxis.set(0, 0, 1).applyQuaternion(pose.q);
      zAxis.addScaledVector(xAxis, -zAxis.dot(xAxis)).normalize();
      yAxis.crossVectors(zAxis, xAxis);
      arm.cuff.position.copy(pose.p).addScaledVector(xAxis, -0.006);
      arm.cuff.quaternion.setFromRotationMatrix(basisM.makeBasis(xAxis, yAxis, zAxis));
      attach.copy(arm.cuff.position).addScaledVector(xAxis, -0.0675);
      arm.sleeve.update(pose.e, attach, xAxis, yAxis);
    }

    /* ---- Reload: drives the magazine, slide and left hand ---- */
    function magazineAt(t, plan, gun) {
      magP.set(0, 0, 0); magQ.set(0, 0, 0, 1);
      magAxis.set(gun.axis[0], gun.axis[1], gun.axis[2]);
      if (t < plan.release) return true;
      if (t < plan.back) {
        var fall = t - plan.release;
        var slid = Math.min(gun.clear, 0.25 * fall + 3.4 * fall * fall);
        magP.copy(magAxis).multiplyScalar(slid);
        if (slid >= gun.clear) {
          var free = fall - (Math.sqrt(0.0625 + 13.6 * gun.clear) - 0.25) / 6.8;
          magP.y -= 0.9 * free + 4.9 * free * free;
          magQ.setFromEuler(tmpE.set(free * 2.5, 0, free * 1.2, 'YXZ'));
        }
        return t < plan.back - 0.02;
      }
      // Fresh magazine: up from the belt, line up below the grip, then push home.
      var come = smooth(plan.back, plan.ready, t), push = smooth(plan.ready, plan.seat, t);
      var gap = gun.clear * (1 - push);
      magP.copy(magAxis).multiplyScalar(gap);
      magP.x -= 0.09 * (1 - come);
      magP.y -= 0.30 * (1 - come);
      magP.z += 0.05 * (1 - come);
      magQ.setFromEuler(tmpE.set(0.35 * (1 - come), 0, -0.45 * (1 - come), 'YXZ'));
      return true;
    }
    function leftForReload(t, plan, gun) {
      // Start from the support grip, reach to the belt, come back with a magazine.
      if (t < plan.back) {
        blend(leftPose, resolve(scratch, L.rest), smooth(plan.away[0], plan.away[1], t));
        return;
      }
      var held = L[gun.magazine];
      resolve(scratch, held);
      scratch.p.copy(held.p).applyQuaternion(magQ).add(magP);
      scratch.p.applyQuaternion(socket.quaternion).add(socket.position);
      scratch.q.copy(socket.quaternion).multiply(magQ).multiply(held.q);
      var hold = blank();
      hold.p.copy(scratch.p); hold.q.copy(scratch.q); hold.e.copy(scratch.e); hold.s.set(scratch.s);
      var after = plan.seat + 0.08;
      if (plan.grab) {
        var toSlide = smooth(after, plan.grab, t);
        resolve(scratch, L[gun.rack]);
        if (gun.rack === 'slide') {
          var drag = 0.012 * smooth(plan.grab, plan.pull, t) + 0.030 * smooth(plan.letGo - 0.02, plan.letGo + 0.10, t);
          slidePull.set(-0.02 * smooth(plan.letGo, plan.letGo + 0.1, t), 0.05 * Math.sin(Math.PI * toSlide), 0.036 + drag);
        } else {
          // Swings in from the side and strikes.
          slidePull.set(-0.05 * (1 - smooth(plan.grab, plan.letGo, t)) - 0.02 * smooth(plan.letGo + 0.03, plan.letGo + 0.12, t), -0.02 * Math.sin(Math.PI * toSlide), 0);
        }
        scratch.p.add(slidePull.applyQuaternion(socket.quaternion));
        blend(hold, scratch, toSlide);
        blend(hold, leftPose, smooth(plan.letGo + 0.08, plan.duration, t));
      } else {
        blend(hold, leftPose, smooth(after, plan.duration, t));
      }
      leftPose.p.copy(hold.p); leftPose.q.copy(hold.q); leftPose.e.copy(hold.e); leftPose.s.set(hold.s);
    }

    // From the pump to the belt, then shell after shell up into the port, and back to the pump.
    var shellHold = null, shellTurn = new THREE.Quaternion(), carried = blank(), away = blank();
    function leftForShells(t, plan, gun, parts) {
      var pose = L[gun.shell], at = shellAt(plan, t);
      carried.p.copy(leftPose.p); carried.q.copy(leftPose.q); carried.e.copy(leftPose.e); carried.s.set(leftPose.s);
      blend(carried, resolve(away, L.pouch), smooth(0.06, plan.start, t));
      if (t > plan.start) {
        var near = smooth(0, 0.46, at.turn) * (at.last ? 1 : 1 - smooth(0.80, 1, at.turn));
        var push = smooth(0.48, plan.seatAt, at.turn);
        resolve(scratch, pose);
        scratch.p.add(slidePull.set(0, lerp(-0.024, 0.012, push), lerp(0.034, -0.046, push)).applyQuaternion(socket.quaternion));
        blend(carried, scratch, near);
      }
      blend(carried, leftPose, smooth(plan.loaded - 0.06, plan.loaded + 0.26, t));
      leftPose.p.copy(carried.p); leftPose.q.copy(carried.q); leftPose.e.copy(carried.e); leftPose.s.set(carried.s);
      // The shell stays where the fingers have it.
      if (!shellHold) {
        shellTurn.copy(pose.q).invert();
        shellHold = V(parts.port).sub(pose.p).applyQuaternion(shellTurn);
      }
      parts.shell.visible = t > plan.start - 0.1 && at.turn < plan.seatAt + 0.02;
      tmpQ.copy(socket.quaternion).invert();
      parts.shell.position.copy(shellHold).applyQuaternion(leftPose.q).add(leftPose.p).sub(socket.position).applyQuaternion(tmpQ);
      parts.shell.quaternion.copy(tmpQ).multiply(leftPose.q).multiply(shellTurn);
    }

    /* ---- Frame update ---- */
    function update(dt, input) {
      if (!root.visible) return;
      dt = clamp(dt || 0, 0, 0.05);
      S.time += dt;
      S.wanted = input.item || null;

      // Swap items at the bottom of the lower/raise motion.
      if (S.item !== S.wanted) {
        S.raise = Math.max(0, S.raise - dt * 5.5);
        if (S.raise <= 0 || !S.item) {
          if (S.item) items[S.item].object.visible = false;
          S.item = S.wanted;
          S.raise = 0;
          S.rec = S.recV = S.recSide = 0;
          S.shotAge = 9;
          S.aim = 0;
          if (S.item) items[S.item].object.visible = true;
        }
      } else {
        S.raise = Math.min(1, S.raise + dt * (S.item && items[S.item].def.raise || 3.4));
      }
      var entry = S.item ? items[S.item] : null;
      var gun = entry && entry.def.gun || null;
      var reloading = !!input.reload && !!gun;
      var plan = reloading ? planOf(S.item, input.reload.empty, input.reload.count) : null;
      var rt = reloading ? input.reload.time : -1;
      S.reloadT = rt;
      S.pump = pumpOf(gun, plan, rt, S.shotAge);

      var busy = reloading || input.watch || input.sip > 0 || S.raise < 0.9 || input.push || input.fall || input.zoom;
      var canAim = input.aim && !busy && entry && entry.poses.aim;
      S.aim += ((canAim ? 1 : 0) - S.aim) * damp(canAim ? 13 : 16, dt);
      if (S.aim < 0.002) S.aim = 0; else if (S.aim > 0.998) S.aim = 1;
      S.sprint += ((input.sprint && !input.aim && !reloading && !(input.sip > 0) ? 1 : 0) - S.sprint) * damp(9, dt);
      if (S.shotAge < 0.35) S.sprint *= Math.exp(-dt * 30);
      S.near += ((canAim ? 0 : clamp(input.near || 0, 0, 1)) - S.near) * damp(10, dt);
      S.crouch = input.crouch || 0;
      S.zoom += ((input.zoom ? 1 : 0) - S.zoom) * damp(11, dt);
      S.watch += ((input.watch ? 1 : 0) - S.watch) * damp(9, dt);
      S.push += ((input.push ? 1 : 0) - S.push) * damp(9, dt);
      S.fall += ((input.fall ? 1 : 0) - S.fall) * damp(6, dt);
      S.reach += ((input.reach && !reloading ? 1 : 0) - S.reach) * damp(11, dt);
      S.sip = input.sip || 0;

      // The item trails the view while turning.
      var lagLimit = lerp(0.075, 0.012, S.aim);
      var lookX = dt > 0 ? clamp((input.lookX || 0) / dt * 0.016, -1, 1) : 0;
      var lookY = dt > 0 ? clamp((input.lookY || 0) / dt * 0.016, -1, 1) : 0;
      S.lagX += (lookX * lagLimit - S.lagX) * damp(11, dt);
      S.lagY += (lookY * lagLimit - S.lagY) * damp(11, dt);

      // Recoil spring, sub-stepped so slow frames stay stable.
      for (var left_ = dt; left_ > 1e-6;) {
        var h = Math.min(left_, 1 / 240);
        S.recV += (-330 * S.rec - 27 * S.recV) * h;
        S.rec += S.recV * h;
        left_ -= h;
      }
      S.shotAge += dt;
      S.trigger += ((input.trigger || S.shotAge < 0.10 ? 1 : 0) - S.trigger) * damp(26, dt);

      var weight = input.weight || 0, stride = input.stride || 0;
      var steady = (1 - 0.86 * S.aim) * (1 - 0.35 * S.crouch);
      var narrow = clamp((input.aspect || 1.78) / 1.6, 0.3, 1);

      if (entry) {
        /* Item pose */
        var hip = entry.poses.hip;
        basePose.p.copy(hip.p); basePose.q.copy(hip.q);
        basePose.p.x *= narrow;
        basePose.p.z -= 0.16 * (1 - narrow);
        if (entry.poses.aim && S.aim > 0) {
          var a = S.aim * S.aim * (3 - 2 * S.aim);
          basePose.p.lerp(entry.poses.aim.p, a);
          basePose.q.slerp(entry.poses.aim.q, a);
          basePose.p.y -= 0.012 * Math.sin(Math.PI * a);
        }
        socket.position.copy(basePose.p);
        socket.quaternion.copy(basePose.q);

        var down = 1 - smooth(0, 1, S.raise);
        var sprintW = smooth(0, 1, S.sprint) * (1 - S.aim); // eased, so a run never starts with a jerk
        if (sprintW > 0.001) {
          tmpP.copy(entry.poses.sprint.p);
          tmpP.x *= narrow;
          tmpP.z -= 0.16 * (1 - narrow);
          socket.position.lerp(tmpP, sprintW);
          socket.quaternion.slerp(entry.poses.sprint.q, sprintW);
        }
        // Camera zoom, door pushes and the watch lower the item out of the way.
        var stow = Math.max(down, 0.78 * S.zoom, 0.62 * S.push, 0.55 * S.watch);
        if (stow > 0.001) {
          socket.position.lerp(entry.poses.lowered.p, stow);
          socket.quaternion.slerp(entry.poses.lowered.q, stow);
        }

        // Breathing, footsteps and turning lag.
        var t = S.time;
        if (S.fall > 0.001) {
          tmpP.set(0.07 + 0.035 * Math.sin(t * 6.1), 0.015 + 0.045 * Math.sin(t * 7.7 + 1), 0.03 * Math.sin(t * 5.2));
          socket.position.addScaledVector(tmpP, S.fall);
          tmpE.set(0.42 + 0.20 * Math.sin(t * 7.1), -0.35 + 0.18 * Math.sin(t * 5.7), -0.30 + 0.22 * Math.sin(t * 6.4 + 2), 'YXZ');
          socket.quaternion.slerp(tmpQ.setFromEuler(tmpE).premultiply(socket.quaternion), S.fall);
        }
        var run = 1 + 1.5 * sprintW;
        socket.position.x += steady * (0.0014 * Math.sin(t * 0.9 + 2) + 0.0070 * run * weight * Math.sin(stride)) - 0.10 * S.lagX;
        socket.position.y += steady * (0.0026 * Math.sin(t * 1.55) - 0.0042 * run * weight * Math.sin(stride * 2 - 0.7)) + 0.08 * S.lagY - 0.010 * S.crouch * (1 - S.aim);
        socket.position.z += 0.075 * S.near;
        socket.position.y -= 0.045 * S.near;
        tmpE.set(
          steady * (0.005 * Math.sin(t * 1.55 + 0.8) + 0.009 * run * weight * Math.sin(stride * 2 - 1.4)) + 0.9 * S.lagY - 0.20 * S.near + 0.0012 * S.aim * Math.sin(t * 1.3),
          steady * (0.004 * Math.sin(t * 0.8) + 0.010 * weight * Math.sin(stride)) - 0.9 * S.lagX + 0.0012 * S.aim * Math.sin(t * 0.9 + 1),
          steady * (0.006 * Math.sin(t * 0.7) + 0.016 * run * weight * Math.sin(stride - 0.5)) - 0.8 * S.lagX - 0.07 * S.crouch * (1 - S.aim),
          'YXZ');
        socket.quaternion.multiply(tmpQ.setFromEuler(tmpE));

        if (reloading) {
          // Bring the magazine well up into view, then level out.
          var tilt = smooth(0, 0.24, rt) * (1 - smooth((plan.level || plan.duration) - 0.34, plan.level || plan.duration, rt));
          var seat = Math.exp(-Math.pow((rt - (plan.shells ? plan.seats[shellAt(plan, rt).index] : plan.seat)) / 0.045, 2)) * (plan.shells ? 0.6 : 1);
          var rack = plan.grab ? smooth(plan.seat + 0.05, plan.grab, rt) * (1 - smooth(plan.letGo + 0.02, plan.duration, rt)) : 0;
          var snap = plan.grab ? Math.exp(-Math.pow((rt - plan.letGo - 0.03) / 0.04, 2)) : 0;
          var tp = gun.tilt.p, tr = gun.tilt.r, rp = gun.racked.p, rr = gun.racked.r;
          socket.position.x += tp[0] * tilt + rp[0] * rack;
          socket.position.y += tp[1] * tilt + rp[1] * rack + 0.010 * seat;
          socket.position.z += tp[2] * tilt + rp[2] * rack - 0.012 * snap;
          tmpE.set(tr[0] * tilt + rr[0] * rack + 0.03 * seat - 0.05 * snap, tr[1] * tilt + rr[1] * rack, tr[2] * tilt + rr[2] * rack, 'YXZ');
          socket.quaternion.multiply(tmpQ.setFromEuler(tmpE));
        }

        if (S.item === 'water' && S.sip > 0) {
          // sip runs 1 -> 0: open, tip back, lower.
          var st = 1 - S.sip;
          var tip = smooth(0.42, 0.58, st) * (1 - smooth(0.84, 1, st));
          tmpP.set(0.012, -0.022 + 0.004 * Math.sin(st * 40) * tip, -0.235);
          socket.position.lerp(tmpP, tip);
          socket.quaternion.slerp(tmpQ.setFromEuler(tmpE.set(1.92, 0.10, 0.06, 'YXZ')), tip);
        }

        if (S.pump > 0.001) {
          // Working the pump draws the gun back and lets it dip.
          var pk = S.pump * (1 - 0.45 * S.aim);
          socket.position.x -= 0.004 * pk;
          socket.position.y -= 0.007 * pk;
          socket.position.z += 0.016 * pk;
          socket.quaternion.multiply(tmpQ.setFromEuler(tmpE.set(0.035 * pk, 0.012 * pk, -0.055 * pk, 'YXZ')));
        }

        // Recoil turns the item about the web of the hand.
        var rc = entry.def.recoil, k = S.rec * lerp(1, rc.aimScale, S.aim);
        if (Math.abs(k) > 1e-4) {
          tmpQ.setFromEuler(tmpE.set(rc.pitch * k, rc.yaw * k * S.recSide, rc.roll * k * S.recSide, 'YXZ'));
          tmpP.copy(entry.pivot).applyQuaternion(tmpQ).negate().add(entry.pivot);
          tmpP.y += rc.lift * k;
          tmpP.z += rc.back * k;
          socket.position.add(tmpP.applyQuaternion(socket.quaternion));
          socket.quaternion.multiply(tmpQ);
        }
      }

      /* Right hand */
      S.run += ((!entry && input.sprint ? 1 : 0) - S.run) * damp(8, dt);
      if (entry) {
        resolve(rightPose, R[S.item]);
        var curls = TRIGGER_CURLS[S.item];
        if (curls) {
          // Finger rests on the frame until aiming or firing.
          var on = Math.max(S.trigger, 0.86 * S.aim) * (reloading ? 0 : 1);
          var press = S.trigger * 0.10;
          for (var c = 0; c < 3; c++) rightPose.s[c] = lerp(rightPose.s[c], curls[c] + press, on);
          rightPose.s[12] = lerp(rightPose.s[12], TRIGGER_SPREAD[S.item], on);
        }
      } else {
        resolve(rightPose, R.rest);
        swing(rightPose, 1, stride, narrow);
        flail(rightPose, R.flail, 1, narrow);
      }

      /* Left hand */
      resolve(leftPose, L.rest);
      if (!entry) swing(leftPose, -1, stride, narrow);
      if (gun) {
        S.support = smooth(0.15, 0.95, S.raise);
        resolve(scratch, L[gun.support]);
        if (S.pump > 0.001) scratch.p.add(slidePull.set(0, 0, entry.parts.pumpTravel * S.pump).applyQuaternion(socket.quaternion));
        blend(leftPose, scratch, S.support);
      }
      var parts = entry ? entry.parts : null;
      if (gun) animateGun(parts, plan, rt, input, gun);
      if (reloading && plan.shells) leftForShells(rt, plan, gun, parts);
      else if (reloading) leftForReload(rt, plan, gun);
      else if (parts && parts.shell) parts.shell.visible = false;
      if (S.item === 'water' && S.sip > 0) {
        var s2 = 1 - S.sip;
        blend(leftPose, resolve(scratch, L.cap), smooth(0.10, 0.21, s2) * (1 - smooth(0.36, 0.48, s2)));
      }
      blend(leftPose, resolve(scratch, L.reach), S.reach * (1 - S.watch));
      if (S.push > 0.001) {
        resolve(scratch, L.push);
        scratch.p.z += 0.03 * Math.sin(S.time * 5) * S.push;
        blend(leftPose, scratch, S.push);
      }
      if (S.watch > 0.001) {
        resolve(scratch, L.watch);
        scratch.p.y += 0.0025 * Math.sin(S.time * 1.7);
        scratch.p.x *= narrow;
        scratch.p.z -= 0.22 * (1 - narrow);
        blend(leftPose, scratch, smooth(0, 1, S.watch));
      }
      flail(leftPose, L.flail, -1, narrow);
      placeArm(right, rightPose);
      placeArm(left, leftPose);
      root.updateMatrixWorld(true);
    }

    // Empty hands only come into view while running: closed fists, thumbs up,
    // pumping forward and in from the lower corners in opposite phase.
    function swing(pose, side, stride, narrow) {
      if (S.run < 0.002) return;
      var run = smooth(0, 1, S.run);
      var phase = Math.sin(stride) * side;
      var fist = side > 0 ? R.fist : L.fist;
      tmpP.copy(fist.p);
      tmpP.x *= narrow;
      tmpP.z -= 0.16 * (1 - narrow);
      tmpP.x -= side * 0.030 * phase;
      tmpP.y += 0.045 * phase;
      tmpP.z -= 0.075 * phase;
      pose.p.lerp(tmpP, run);
      tmpQ.setFromEuler(tmpE.set(0.22 * phase, side * 0.10 * phase, 0, 'YXZ'));
      pose.q.slerp(tmpQ.multiply(fist.q), run);
      pose.e.lerp(fist.e, run);
      for (var i = 0; i < 28; i++) pose.s[i] = lerp(pose.s[i], fist.s[i], run);
    }

    // Free hands wave out of step while falling.
    function flail(pose, open, side, narrow) {
      if (S.fall < 0.002) return;
      var t = S.time + (side > 0 ? 0 : 1.9);
      resolve(scratch, open);
      scratch.p.x = scratch.p.x * narrow + 0.034 * Math.sin(t * 6.3);
      scratch.p.y += 0.050 * Math.sin(t * 7.9 + 0.6);
      scratch.p.z += 0.040 * Math.sin(t * 5.1) - 0.10 * (1 - narrow);
      scratch.q.premultiply(tmpQ.setFromEuler(tmpE.set(0.26 * Math.sin(t * 7.2), 0.16 * Math.sin(t * 5.6), 0.24 * Math.sin(t * 6.6 + 1), 'YXZ')));
      blend(pose, scratch, smooth(0, 1, S.fall));
    }

    function animateGun(parts, plan, rt, input, gun) {
      var locked = !!input.slideLocked;
      var age = S.shotAge;
      var slide = age < 0.028 ? smooth(0, 0.028, age) : 1 - smooth(0.045, 0.105, age);
      if (age > 0.105) slide = 0;
      if (plan) {
        if (plan.grab) slide = rt < plan.letGo ? 1 + 0.10 * smooth(plan.grab, plan.pull, rt) : 1 - smooth(plan.letGo, plan.letGo + 0.05, rt);
      } else if (locked && age > 0.028) slide = 1;
      if (gun.pump) slide = S.pump;
      if (parts.pump) parts.pump.position.z = parts.pumpTravel * S.pump;
      if (parts.slide) parts.slide.position.z = parts.slideTravel * slide;
      if (parts.barrel) {
        // Short recoil: the barrel follows briefly, then unlocks and tips.
        parts.barrel.position.z = 0.004 * Math.min(1, slide * 4);
        parts.barrel.rotation.x = 0.010 * smooth(0.2, 0.7, slide);
      }
      if (parts.hammer) parts.hammer.rotation.x = age < 0.014 ? -0.55 * (1 - age / 0.014) : 0.10 * slide;
      if (parts.trigger) parts.trigger.position.z = parts.triggerTravel * S.trigger;
      if (parts.magazine) {
        var shown = true;
        if (plan) shown = magazineAt(rt, plan, gun);
        else { magP.set(0, 0, 0); magQ.set(0, 0, 0, 1); }
        parts.magazine.visible = shown;
        parts.magazine.position.copy(magP);
        parts.magazine.quaternion.copy(magQ);
      }
    }

    // View-space direction the weapon is really pointing at, normalised.
    function aimDirection(out) {
      out.set(0, 0, -1);
      var entry = S.item && items[S.item];
      if (!entry) return out;
      forward.set(0, 0, -1).applyQuaternion(socket.quaternion);
      aimed.set(0, 0, -1).applyQuaternion(basePose.q);
      out.x = clamp(forward.x - aimed.x, -0.5, 0.5);
      out.y = clamp(forward.y - aimed.y, -0.5, 0.5);
      if (entry.def.gun && entry.def.gun.holographic) {
        // The reticle lies on the bore line at any distance, so the round goes where it is seen.
        out.x = lerp(out.x, -forward.x / forward.z, S.aim);
        out.y = lerp(out.y, -forward.y / forward.z, S.aim);
      } else if (entry.sight && S.aim > 0) {
        // Down the sights the round goes where the front post sits on screen.
        aimed.copy(entry.sight).applyQuaternion(socket.quaternion).add(socket.position);
        aimed.multiplyScalar(-1 / aimed.z);
        out.x = lerp(out.x, aimed.x, S.aim);
        out.y = lerp(out.y, aimed.y, S.aim);
      }
      return out.normalize();
    }

    function fire() {
      S.shotAge = 0;
      S.recV += S.item && items[S.item].def.recoil.kick || 46;
      S.recSide = Math.random() * 2 - 1;
    }

    function reset() {
      if (S.item) items[S.item].object.visible = false;
      S.item = S.wanted = null;
      S.raise = S.aim = S.sprint = S.near = S.watch = S.reach = S.push = S.zoom = S.run = S.fall = 0;
      S.rec = S.recV = S.lagX = S.lagY = S.trigger = 0;
      S.shotAge = 9;
    }

    root.traverse(function (o) { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; } });
    placeArm(right, resolve(rightPose, R.rest));
    placeArm(left, resolve(leftPose, L.rest));

    return {
      root: root, socket: socket, items: items, state: S, left: left, right: right, materials: mats,
      addItem: addItem, update: update, fire: fire, reset: reset, aimDirection: aimDirection,
      poses: { right: R, left: L },
      ready: function (name) { return S.item === name && S.wanted === name && S.raise > 0.85; }
    };
  }

  global.FieldArms = { create: create, reloads: RELOADS, plan: planOf, pump: pumpOf, shellAt: shellAt, items: ITEMS, poses: { right: RIGHT, left: LEFT } };
})(typeof window !== 'undefined' ? window : globalThis);
