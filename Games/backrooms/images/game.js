'use strict';

// =========================================================================
// 1. GLOBAL CONFIGURATION & STATE
// =========================================================================
const CONFIG = {
    cellSize: 3.6,
    wallHeight: 3.25,
    wallThickness: 0.24,
    eyeHeight: 1.66,
    playerRadius: 0.36,
    walkSpeed: 3.4,
    sprintSpeed: 5.2,
    baseFov: 68,
    zoomFov: 32,
    interactionRadius: 3.25
};
CONFIG.baseFov = options.fov;
function renderScale() {
    const pixels = Math.max(1, innerWidth * innerHeight);
    return Math.min(options.scale / 100, Math.sqrt(4200000 / pixels));
}

function applyCameraOptions() {
    CONFIG.baseFov = options.fov;
    const ratio = renderScale();
    if (renderer.getPixelRatio() !== ratio) {
        renderer.setPixelRatio(ratio);
        composer?.setPixelRatio(ratio);
    }
    renderer.toneMappingExposure = options.exposure / 100;
    materials.contact.visible = options.shadows !== 'OFF';
    if (crtPass) {
        for (const key of ['grain', 'scan', 'curve', 'fringe', 'edges', 'snow']) crtPass.uniforms[key].value = options[key] / 100;
        crtPass.uniforms.pixel.value = options.pixel;
    }
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--crt-lines', Math.min(4, options.scan / 100));
    rootStyle.setProperty('--crt-edges', Math.min(1.6, options.edges / 100));
    renderer.domElement.style.filter = options.contrast === 100 && options.color === 100 ? '' :
        'contrast(' + options.contrast / 100 + ') saturate(' + options.color / 100 + ')';
    if (state.crtEnabled !== (options.crt === 'ON')) {
        state.crtEnabled = options.crt === 'ON';
        syncUIState();
    }
    soundEngine.setWaterLevel();
    const previousSize = shadowLight.shadow.mapSize.x;
    const previousEnabled = renderer.shadowMap.enabled;
    const size = options.shadows === 'FINE' ? 1024 : 512;
    if (shadowLight.shadow.mapSize.x !== size) {
        shadowLight.shadow.map?.dispose();
        shadowLight.shadow.map = null;
        shadowLight.shadow.mapSize.set(size, size);
    }
    renderer.shadowMap.enabled = options.shadows !== 'OFF';
    shadowLight.castShadow = renderer.shadowMap.enabled;
    if (previousSize !== size || previousEnabled !== renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
    if (soundEngine.masterGain && soundEngine.ctx) {
        soundEngine.masterGain.gain.setTargetAtTime(options.volume / 100, soundEngine.ctx.currentTime, .04);
    }
    if (soundEngine.fileAudioFallback) {
        const volume = options.volume / 100;
        if (soundEngine.ambientAudio) soundEngine.ambientAudio.volume = soundEngine.pool ? 0 : .14 * volume;
        if (soundEngine.micTextureAudio) soundEngine.micTextureAudio.volume = .14 * volume;
        if (soundEngine.zoomAudio) soundEngine.zoomAudio.volume = volume;
    }
    if (anomalyVoiceAudio) anomalyVoiceAudio.volume = options.volume / 100;
}

const CHUNK_SIZE = 4;
const CHUNK_SPAN = CHUNK_SIZE * CONFIG.cellSize;

const state = {
    menuOpen: true,
    crtEnabled: true,
    flashlightOn: false,
    zooming: false,
    aimHeld: false,
    triggerHeld: false,
    aiming: false,
    currentFov: CONFIG.baseFov,
    yaw: 0,
    pitch: 0,
    pos: new THREE.Vector3(0, CONFIG.eyeHeight, 0),
    keys: {},
    moveJoy: { x: 0, y: 0 },
    colliders: [],
    flickerLights: [],
    propViewpoints: [],
    currentPropIdx: 0,
    stepTimer: 0,
    elapsedSeconds: 0,
    lastLookX: 0,
    lastLookY: 0,
    lookTouchId: null,
    interactionHeld: false,
    interactionProgress: 0,
    interactionCompleted: false,
    interactionTarget: null,
    doorCinematic: null,
    fall: null,
    zone: 'level',
    floorY: 0,
    steps: 0,
    doorNeedsRelease: false,
    lostContactAt: 0,
    watchInspect: false,
    watchTouch: false,
    tapeIndexOpen: false,
    fieldLogOpen: false,
    adminPanelOpen: false,
    adminUnlocked: false,
    adminGodMode: false,
    adminNoclip: false,
    adminInstantRecharge: false,
    laserSight: true,
    crouching: false,
    crouchAmount: 0,
    crouchTouch: false,
    crouchHintShown: false,
    noiseTutorialShown: false,
    stats: { distance: 0, rewinds: 0, stuns: 0, pistolHits: 0 },
    watchLookAmount: 0,
    health: 100,
    hydration: 100,
    inventory: [null, null, null],
    selectedSlot: -1,
    lastMonsterDamage: -Infinity
};
const gramophonePosition = new THREE.Vector3();
let gramophoneRecord = null;
// Every gramophone in the world registers here. The lobby unit is the
// default playback source until the player uses another one.
const gramophones = [];
let activeGramophone = null;
let lobbyGramophone = null;
const LOBBY_GRAMOPHONE_X = -4.35;
const LOBBY_GRAMOPHONE_Z = 1.9;
const LOBBY_GRAMOPHONE_ROT = Math.PI / 2;

let scene, camera, renderer, composer, crtPass;
let ceilingBounce, levelGroup, flashlight, inspectLight, shadowLight, roomLight;
let viewScene, viewCamera;
// What sets the firearms apart. Spread is the tangent of the half-angle; gap the seconds between rounds.
const GUNS = {
    pistol: {
        name: 'PISTOL', rounds: 15, gap: .17, auto: false, shot: 'gunshot', out: 'magOut', in: 'magIn', home: 'slideForward',
        hip: .013, walk: .030, wild: .030, sights: .0008, sightsWalk: .005, sightsWild: .005, bloom: .42,
        punch: .62, climb: .0035, drift: .004, smoke: 3, flash: .11, glow: 1, shell: [1, 1, 1],
        body: 13, head: 34, shove: 1, noise: 26, zoom: .26, lens: 18
    },
    m4a1: {
        name: 'M4A1', rounds: 30, gap: .075, auto: true, shot: 'rifleShot', out: 'rifleOut', in: 'rifleIn', home: 'boltHome',
        hip: .019, walk: .034, wild: .034, sights: .0004, sightsWalk: .004, sightsWild: .0045, bloom: .13,
        punch: .30, climb: .0042, drift: .0046, smoke: 1, flash: .17, glow: .34, shell: [.84, 1.9, .84],
        body: 9, head: 22, shove: .45, noise: 34, zoom: .30, lens: 26
    },
    // Damage and spread are per pellet. Full up to 6 m, then less and less, to three tenths at 24 m. Loaded shell by shell and worked by hand after each shot.
    shotgun: {
        name: 'SHOTGUN', rounds: 6, gap: .74, auto: false, pellets: 9, shot: 'shotgunShot', in: 'shellIn', pumpBack: 'pumpBack', pumpHome: 'pumpHome',
        hip: .052, walk: .016, wild: .012, sights: .034, sightsWalk: .005, sightsWild: .004, bloom: .6,
        punch: 1.35, climb: .020, drift: .012, smoke: 5, flash: .27, glow: 1.2, shell: [1, 1, 1], hull: true,
        body: 5.2, head: 9, fade: [6, 24, .3], shove: 1.8, noise: 34, zoom: .18, lens: 14
    }
};
const isGun = (type) => Object.hasOwn(GUNS, type || '');
const newGun = (type, ammo = GUNS[type].rounds) => ({ type, ammo, magSize: GUNS[type].rounds, reloadUntil: 0, nextShotAt: 0, autoReloadAt: 0 });
const gunMounts = {};

let arms, taserMount, watchFaceTexture, watchFaceContext;
let pistolLight = null, viewFlashLight = null;
const viewLights = [];
let pistolGltfTemplate = null;
let laserFx = null;
let watchLastSecond = -1;
let watchLastGlitchBucket = -1;
let watchLastDrawTime = -Infinity;
let dustMotes = null;
let dustMotePositions = null;
const dustMoteDrift = [];
let shadowAnchorX = Infinity;
let shadowAnchorZ = Infinity;
const textures = {};
const materials = {};
const sharedGeos = {};
const lodObjects = [];
const interactionTargets = [];
const interactionRaycaster = new THREE.Raycaster();
const interactionHit = new THREE.Vector3();
const generatedChunks = new Map();
const chunkQueue = [];
const queuedChunks = new Set();
const visibleChunkKeys = new Set();
let levelRoot = null;
let lastViewSignature = '';
let worldSeed = 1;
const roomPlans = new Map();
const roomDoorStates = new Map();
const roomSurvey = { entries:new Map() };
const surveyRoomTypes = [
    { label:'SERVICE', sign:'#455a49', carpet:[.84,.96,1.04] },
    { label:'RECORDS', sign:'#744e32', carpet:[1.03,.91,.86] },
    { label:'ANNEX', sign:'#655b3c', carpet:[1.0,.97,.84] }
];

function recordSurveyRoom(plan, source) {
    const firstMark = source === 'mark' && !plan.markLogged;
    if (source === 'mark') plan.markLogged = true;
    if (roomSurvey.entries.has(plan.id)) {
        showToast(firstMark ? 'WALL MARK LOGGED' : 'ROOM ALREADY LOGGED');
        if (firstMark) speakPlayerLine('first-mark');
        return;
    }
    const label = surveyRoomTypes[plan.surveyType].label;
    roomSurvey.entries.set(plan.id,label);
    Net.survey(plan.id,label);
    const count = roomSurvey.entries.size;
    if (count === 3) {
        showToast('SURVEY COMPLETE // HOLD Q FOR LOBBY BEARING');
        speakPlayerLine('get-bearing');
    } else {
        showToast(label + ' LOGGED' + (count < 3 ? ' // SURVEY ' + count + '/3' : ''));
        speakPlayerLine(source === 'mark' ? 'first-mark' : 'found-sign');
    }
    checkMilestones();
}

function lobbyBearing(x,z,yaw) {
    const dz = .8 - z;
    const distance = Math.round(Math.hypot(x,dz));
    if (distance <= 3) return 'LOBBY';
    const points = ['↑','↗','→','↘','↓','↙','←','↖'];
    const heading = positiveModulo(Math.round((Math.atan2(-x,-dz)+yaw)/(Math.PI/4)),points.length);
    return 'LOBBY ' + points[heading] + ' ' + distance + 'm';
}
const rebarMonsters = [];
const collectedPickupKeys = new Set();
const anomalyTVs = [];
let gramophoneRoomKeys = [];
let gramophoneRoomKey = null; // first special gramophone room (legacy reference)
let monsterRoomKey = null;
let lastLodCameraX = Infinity;
let lastLodCameraZ = Infinity;
let toastTimeout = null;
let lastInventoryHudSecond = -1;

// =========================================================================
// 2. UI HELPERS & TOAST NOTIFICATIONS
// =========================================================================
function showToast(msg) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
        el.classList.remove('visible');
    }, 2200);
}

function updateSurvivalHud() {
    const health = Math.max(0, Math.min(100, Math.ceil(state.health * 100 / Rounds.full)));
    document.getElementById('survival-hud').classList.toggle('critical',health <= 30);
    const healthValue = document.getElementById('health-value');
    const healthFill = document.getElementById('health-fill');
    if (healthValue) {
        healthValue.textContent = `${health}%`;
        healthValue.style.color = health <= 30 ? '#ff8970' : '#e1ebbe';
    }
    if (healthFill) {
        healthFill.style.width = `${health}%`;
        healthFill.style.background = health <= 30 ? '#ff6755' : health <= 50 ? '#edb963' : '#bfdb92';
    }
    document.querySelectorAll('.inventory-slot').forEach((slot, index) => {
        const item = state.inventory[index];
        const glyph = slot.querySelector('.slot-glyph');
        const name = slot.querySelector('.slot-name');
        const status = slot.querySelector('.slot-state');
        slot.classList.toggle('selected', state.selectedSlot === index);
        slot.setAttribute('aria-pressed', state.selectedSlot === index ? 'true' : 'false');
        const remaining = Math.max(0,(item?.rechargeAt || 0)-state.elapsedSeconds);
        const gun = GUNS[item?.type];
        const reloadRemaining = gun ? Math.max(0, (item.reloadUntil || 0) - state.elapsedSeconds) : 0;
        const reloading = reloadRemaining > 0;
        const busy = gun ? reloading : remaining > 0;
        slot.style.setProperty('--charge', (gun ? 100 * (1 - reloadRemaining / (item.reloadDuration || 1.5)) : 100 * (1 - remaining / 60)) + '%');
        slot.classList.toggle('recharging', busy);
        slot.dataset.kind = item ? item.type : '';
        if (!item) {
            glyph.textContent = '·';
            name.textContent = 'EMPTY';
            status.textContent = '';
            slot.setAttribute('aria-label', `Empty item slot ${index + 1}`);
        } else if (item.type === 'taser') {
            glyph.textContent = '⚡';
            name.textContent = 'TASER';
            status.textContent = item.rechargeAt > state.elapsedSeconds
                ? `CHG ${Math.ceil(item.rechargeAt - state.elapsedSeconds)}s`
                : 'READY';
            slot.setAttribute('aria-label', `Taser in slot ${index + 1}, ${status.textContent.toLowerCase()}`);
        } else if (gun) {
            glyph.textContent = '▸';
            name.textContent = gun.name + (item.plus ? '+' : '');
            status.textContent = reloading ? `RELOAD ${Math.ceil(reloadRemaining)}s` : `AMMO ${item.ammo}/${item.spare ?? item.magSize}`;
            slot.setAttribute('aria-label', `${gun.name} in slot ${index + 1}, ${item.ammo} of ${item.magSize} rounds, ${reloading ? 'reloading' : 'ready'}`);
        } else {
            glyph.textContent = '◉';
            name.textContent = 'ALMOND';
            status.textContent = `WATER ×${item.count}`;
            slot.setAttribute('aria-label', `Almond Water, ${item.count} bottles, in slot ${index + 1}`);
        }
    });
    const touchFire = document.getElementById('btn-touch-fire');
    const heldType = state.inventory[state.selectedSlot]?.type;
    if (touchFire) touchFire.textContent = inGame() ? 'PEBBLE' : GUNS[heldType]?.name || 'TASER';
    const touchCrouch = document.getElementById('btn-touch-crouch');
    if (touchCrouch) touchCrouch.textContent = inGame() ? 'JUMP' : 'CROUCH';
    const touchAim = document.getElementById('btn-touch-aim');
    if (touchAim) touchAim.hidden = !isGun(heldType) && heldType !== 'taser';
}

function selectInventorySlot(index) {
    if (index < 0 || index >= state.inventory.length) return;
    if (state.menuOpen || state.doorCinematic || state.fall) return;
    if (inZombies() && (!state.inventory[index] || state.selectedSlot === index)) return;
    state.selectedSlot = !state.inventory[index] || state.selectedSlot === index ? -1 : index;
    updateSurvivalHud();
    const item = state.inventory[state.selectedSlot];
    const aimHelp = window.matchMedia('(pointer: coarse)').matches ? '' : ' // CLICK TO FIRE · RIGHT CLICK TO AIM';
    if (item && item.type === 'taser') showToast('TASER EQUIPPED' + aimHelp);
    else if (isGun(item?.type)) showToast(GUNS[item.type].name + ' EQUIPPED' + (GUNS[item.type].auto ? aimHelp.replace('CLICK TO FIRE', 'HOLD TO FIRE') : aimHelp));
    else if (item && item.type === 'water') showToast('ALMOND WATER SELECTED // H TO DRINK');
    else if (state.selectedSlot >= 0) showToast('EMPTY SLOT');
}

function stowSelectedItem() {
    state.selectedSlot = -1;
    updateSurvivalHud();
    showToast('HANDS EMPTY');
}

function updateInventoryTimers() {
    let recharged = false, selectedTaserRecharged = false, reloaded = false, reloading = false;
    for (let i = 0; i < state.inventory.length; i++) {
        const item = state.inventory[i];
        if (!item) continue;
        if (item.type === 'taser' && item.rechargeAt && item.rechargeAt <= state.elapsedSeconds) {
            item.rechargeAt = 0;
            recharged = true;
            if (i === state.selectedSlot) selectedTaserRecharged = true;
        } else if (isGun(item.type)) {
            if (item.reloadUntil && i !== state.selectedSlot) {
                // Putting the gun away interrupts the reload.
                item.reloadUntil = 0;
                updateSurvivalHud();
            } else if (item.reloadUntil) {
                reloading = item.reloadUntil > state.elapsedSeconds;
                reloaded = advanceReload(item);
            } else if (item.autoReloadAt && state.elapsedSeconds >= item.autoReloadAt) {
                item.autoReloadAt = 0;
                if (i === state.selectedSlot && item.ammo <= 0) startReload(item);
            }
        }
    }
    const anyTimers = recharged || reloaded || reloading ||
        state.inventory.some(item => item?.rechargeAt || item?.reloadUntil);
    if (!anyTimers) return;
    const displaySecond = Math.floor(state.elapsedSeconds);
    if (recharged || reloaded || displaySecond !== lastInventoryHudSecond) {
        lastInventoryHudSecond = displaySecond;
        updateSurvivalHud();
    }
    if (recharged) {
        showToast('TASER RECHARGED // READY');
        if (selectedTaserRecharged) speakPlayerLine('ready');
    }
}

function drinkAlmondWater() {
    if (state.menuOpen || state.doorCinematic || state.fall || state.watchInspect) return;
    if (motionRig.sip > 0) return;
    const item = state.inventory[state.selectedSlot];
    if (!item || item.type !== 'water') {
        showToast('SELECT AN ALMOND WATER SLOT');
        return;
    }
    if (state.health >= 100 && state.hydration >= 99) {
        showToast('HEALTH AND HYDRATION FULL');
        return;
    }
    motionRig.sip = 1;
    item.count--;
    if (item.count <= 0) {
        state.inventory[state.selectedSlot] = null;
        state.selectedSlot = -1;
    }
    const recovered = Math.min(40, 100 - state.health);
    state.health += recovered;
    state.hydration = Math.min(100,state.hydration+48);
    soundEngine.playCue('drink');
    updateSurvivalHud();
    showToast(recovered ? `ALMOND WATER // +${recovered} HEALTH` : 'ALMOND WATER // REHYDRATED');
}

const playerDialogue = {
    lines: {
        taser: 'Hmm. This should be useful.',
        water: 'Almond water. Good. I was running low.',
        rewind: 'Same room. Same gear. Okay.',
        hurt: 'Ah. Keep moving.',
        tape: 'Someone was here before me.',
        door: 'Easy. Easy.',
        chase: 'It saw me.',
        stun: 'That bought me a few seconds.',
        empty: 'Come on. Still charging.',
        ready: "It's charged.",
        sip: "Okay. That's better.",
        lamp: "Let's see what's down here.",
        'tired-a': 'Hold on. Need a second.',
        'tired-b': "I can't keep that pace.",
        'caught-breath': 'Okay. Keep moving.',
        peek: 'Just a little wider. I want to see inside.',
        backoff: 'Leave it. Keep moving.',
        watch: 'The watch is doing it again.',
        'found-sign': 'Someone put this up. I wonder if they got out.',
        'first-mark': "That looks like a warning. I'll remember this room.",
        'get-bearing': "Three places I can recognize. That's something.",
        'lost-contact': 'I think I lost it. Keep quiet.',
        'first-wound': 'That one went through the suit.'
    },
    heard: new Set(),
    incidental: new Set(['door','empty','ready','sip','lamp','peek','backoff','watch','found-sign','first-mark']),
    fatigueLines: new Set(['tired-a','tired-b','caught-breath']),
    lastStarted: -Infinity,
    audio: null,
    caption: document.getElementById('player-caption')
};

function stopPlayerDialogue() {
    if (playerDialogue.audio) {
        playerDialogue.audio.pause();
        playerDialogue.audio = null;
    }
    playerDialogue.caption.hidden = true;
}

function speakPlayerLine(id) {
    if (Net.divert(id)) return;
    const line = playerDialogue.lines[id];
    if (!line || state.menuOpen || archive.audio) return;
    const fatigueLine = playerDialogue.fatigueLines.has(id);
    const repeatable = id === 'hurt' || id === 'rewind' || fatigueLine;
    if (fatigueLine && playerDialogue.audio) return false;
    if (!repeatable && playerDialogue.heard.has(id)) return;
    if (!repeatable && playerDialogue.audio && id !== 'taser') return;
    const sinceLastLine = state.elapsedSeconds - playerDialogue.lastStarted;
    if ((id === 'hurt' && sinceLastLine < 10) ||
        (playerDialogue.incidental.has(id) && sinceLastLine < 7)) return;

    stopPlayerDialogue();
    Net.voice(id);
    const audio = playerDialogue.audio = new Audio('sounds/player/' + id + '.mp3');
    function finish() {
        if (playerDialogue.audio === audio) stopPlayerDialogue();
    }
    audio.addEventListener('ended',finish);
    audio.addEventListener('error',finish);
    playerDialogue.caption.textContent = line;
    playerDialogue.caption.hidden = false;
    playerDialogue.lastStarted = state.elapsedSeconds;
    updatePlayerDialogue();
    audio.play().then(() => {
        if (playerDialogue.audio === audio && !repeatable) playerDialogue.heard.add(id);
    }).catch(finish);
    return true;
}

// Exertion controls dialogue and breathing only. It does not change sprint speed.
const exertion = { amount:0, playedTiredLine:false, nextLineAt:0, alternate:false };

function updateExertion(dt, sprinting) {
    if (state.menuOpen) return;
    exertion.amount = Math.max(0,Math.min(9,exertion.amount + dt * (sprinting ? 1 : -1.45)));
    if (sprinting && exertion.amount >= 5.5 && state.elapsedSeconds >= exertion.nextLineAt &&
        state.elapsedSeconds - playerDialogue.lastStarted >= 4) {
        const line = exertion.alternate ? 'tired-b' : 'tired-a';
        if (speakPlayerLine(line)) {
            exertion.playedTiredLine = true;
            exertion.alternate = !exertion.alternate;
            exertion.nextLineAt = state.elapsedSeconds + 24;
        }
    }
    if (!sprinting && exertion.amount < 1 && exertion.playedTiredLine &&
        speakPlayerLine('caught-breath')) exertion.playedTiredLine = false;
}

const breathing = { active:null, clips:new Map(), nextAt:0, quietTime:0, yawned:false, variant:0 };

function resetBreathing() {
    breathing.active?.pause();
    Object.assign(breathing,{active:null,nextAt:0,quietTime:0,yawned:false,variant:0});
}

function playBreathingClip(name) {
    Net.voice('breathing/' + name);
    let clip = breathing.clips.get(name);
    if (!clip) {
        clip = new Audio('sounds/player/breathing/' + name + '.mp3');
        breathing.clips.set(name,clip);
    }
    clip.currentTime = 0;
    breathing.active = clip;
    clip.volume = soundEngine.muted ? 0 : .46 * options.volume/100;
    clip.play().catch(() => {
        if (breathing.active === clip) breathing.active = null;
    });
}

function updateBreathing(dt, sprinting, moving, monsterDistance) {
    if (state.menuOpen || state.fall) return;
    // Nobody goes thirsty in the Poolrooms.
    if (inPoolrooms()) state.hydration = 100;
    else if (!state.adminGodMode) state.hydration = Math.max(0,state.hydration-dt*(sprinting ? .30 : .16));
    const resting = !moving && !state.watchInspect && !state.doorCinematic && !state.zooming &&
        !state.interactionHeld && !state.keys.KeyE && !state.keys.KeyR &&
        motionRig.sip <= 0 && monsterDistance > 12 && state.health >= 80 && state.hydration >= 60;
    if (resting) breathing.quietTime += dt;
    else {
        breathing.quietTime = 0;
        breathing.yawned = false;
    }

    const otherVoice = !!(playerDialogue.audio || archive.audio);
    if (breathing.active?.ended) breathing.active = null;
    if (breathing.active) {
        const isYawn = breathing.active === breathing.clips.get('yawn');
        if ((isYawn && !resting) || archive.audio) {
            breathing.active.pause();
            breathing.active = null;
        } else {
            const level = isYawn ? .46 : .38 + Math.min(1,exertion.amount/6)*.28;
            breathing.active.volume = soundEngine.muted ? 0 : options.volume/100*level*(otherVoice ? .12 : 1);
        }
    }
    if (breathing.active || otherVoice || motionRig.sip > 0) return;
    const now = state.elapsedSeconds;
    if ((sprinting || exertion.amount > 1.65) && now >= breathing.nextAt) {
        const heavy = exertion.amount >= 3;
        const index = (heavy ? 3 : 1) + breathing.variant;
        breathing.variant ^= 1;
        playBreathingClip('breath-' + index);
        breathing.nextAt = now + (sprinting ? (heavy ? .92 : 1.18) : 1.38);
    } else if (resting && breathing.quietTime >= 34 && !breathing.yawned) {
        playBreathingClip('yawn');
        breathing.yawned = true;
    }
}

function updatePlayerDialogue() {
    const audio = playerDialogue.audio;
    // The files have the mask and recorder sound baked in, including for file://.
    if (audio) audio.volume = soundEngine.muted ? 0 : .92 * (options.volume/100);
}

const archive = {
    tapes: window.levelZeroTapes || [],
    index: -1, audio: null, deck: null, defaultDeck: null, cues: [], timedCaptions: null,
    captionSpeaker: null, captionText: null, captionKey: '',
    panel: document.getElementById('archive-playback'),
    heading: document.getElementById('archive-heading'),
    caption: document.getElementById('archive-caption'),
    meter: document.querySelector('#archive-meter i'),
    indexPanel: document.getElementById('tape-index'),
    indexList: document.getElementById('tape-index-list'),
    progress: document.getElementById('tape-index-progress'),
    rows: [], selected: 0, heard: new Set(), headingBase: ''
};
archive.captionSpeaker = document.createElement('span');
archive.captionSpeaker.className = 'archive-caption-speaker';
archive.captionSpeaker.hidden = true;
archive.captionText = document.createElement('span');
archive.captionText.className = 'archive-caption-text';
archive.caption.textContent = '';
archive.caption.append(archive.captionSpeaker, archive.captionText);

function setArchiveCaption(speaker, text) {
    const key = speaker + '\u0000' + text;
    if (archive.captionKey === key) return;
    archive.captionKey = key;
    archive.captionSpeaker.hidden = !speaker;
    if (archive.captionSpeaker.textContent !== speaker) archive.captionSpeaker.textContent = speaker;
    if (archive.captionText.textContent !== text) archive.captionText.textContent = text;
}

function formatTapeDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
}

const TAPE_ARCHIVE_KEY = 'level0.tapeArchive.v1';
function loadTapeArchive() {
    if (!archive.tapes.length) return; // keep saved ids untouched if the tape script failed to load
    try {
        const saved = JSON.parse(localStorage.getItem(TAPE_ARCHIVE_KEY) || '[]');
        const validIds = new Set(archive.tapes.map(clip => clip && clip.id));
        let changed = !Array.isArray(saved);
        if (Array.isArray(saved)) {
            for (const id of saved) {
                if (typeof id === 'string' && validIds.has(id)) archive.heard.add(id);
                else changed = true;
            }
            if (archive.heard.size !== saved.length) changed = true;
        }
        // Old saves may still list the retired 54 diary tapes: persist the cleaned radio-log list.
        if (changed) saveTapeArchive();
    } catch (e) {}
}
function saveTapeArchive() {
    try { localStorage.setItem(TAPE_ARCHIVE_KEY, JSON.stringify([...archive.heard])); } catch (e) {}
}
function updateTapeArchiveUi() {
    const total = archive.tapes.length;
    if (archive.progress) archive.progress.textContent = archive.heard.size + ' / ' + total + ' HEARD';
    archive.rows.forEach((row, i) => {
        const clip = archive.tapes[i];
        if (!clip) return;
        const heard = archive.heard.has(clip.id);
        row.classList.toggle('heard', heard);
        const length = row.querySelector('.len');
        if (length) length.textContent = formatTapeDuration(clip.duration) + (heard ? ' ✓' : '');
    });
}
function markTapeHeard(clip) {
    if (!clip || archive.heard.has(clip.id)) return false;
    archive.heard.add(clip.id);
    saveTapeArchive();
    updateTapeArchiveUi();
    checkMilestones();
    return true;
}

// ---- Lifetime records & Field Log ----
const LIFETIME_KEY = 'level0.lifetime.v1';
const lifetime = { runs: 0, totalSeconds: 0, totalDistance: 0, totalRewinds: 0 };
(function loadLifetime() {
    try {
        const saved = JSON.parse(localStorage.getItem(LIFETIME_KEY) || '{}');
        for (const key of Object.keys(lifetime)) if (Number.isFinite(saved[key])) lifetime[key] = Math.max(0, saved[key]);
    } catch (e) {}
})();
let lifetimeCommittedSeconds = 0, lifetimeCommittedDistance = 0, lifetimeFlushSecond = -1, fieldLogLastSecond = -1;
function saveLifetime() {
    try { localStorage.setItem(LIFETIME_KEY, JSON.stringify(lifetime)); } catch (e) {}
}
function flushLifetimeProgress() {
    const seconds = Math.max(0, state.elapsedSeconds - lifetimeCommittedSeconds);
    const distance = Math.max(0, (state.stats?.distance || 0) - lifetimeCommittedDistance);
    if (seconds > 0 || distance > 0) {
        lifetime.totalSeconds += seconds;
        lifetime.totalDistance += distance;
        lifetimeCommittedSeconds = state.elapsedSeconds;
        lifetimeCommittedDistance = state.stats?.distance || 0;
        saveLifetime();
    }
}
function formatFieldClock(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const hh = String(Math.floor(total / 3600)).padStart(2, '0');
    const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return hh + ':' + mm + ':' + ss;
}
function formatDistance(meters) {
    const value = Math.max(0, Number(meters) || 0);
    return value >= 1000 ? (value / 1000).toFixed(2) + ' km' : Math.round(value) + ' m';
}
function updateFieldLog() {
    const body = document.getElementById('field-log-body');
    if (!body) return;
    const logged = [...roomSurvey.entries.values()];
    const liveSeconds = lifetime.totalSeconds + Math.max(0, state.elapsedSeconds - lifetimeCommittedSeconds);
    const liveDistance = lifetime.totalDistance + Math.max(0, (state.stats.distance || 0) - lifetimeCommittedDistance);
    const rows = [
        ['SESSION TIME', formatFieldClock(state.elapsedSeconds)],
        ['DISTANCE', formatDistance(state.stats.distance)],
        ['RADIO LOGS HEARD', archive.heard.size + ' / ' + archive.tapes.length],
        ['ROOMS SURVEYED', roomSurvey.entries.size + ' / 3'],
        ['REWINDS', String(state.stats.rewinds)],
        ['TASER STUNS', String(state.stats.stuns)],
        ['sep', ''],
        ['LIFETIME RUNS', String(lifetime.runs)],
        ['LIFETIME TIME', formatFieldClock(liveSeconds)],
        ['LIFETIME DISTANCE', formatDistance(liveDistance)],
        ['LIFETIME REWINDS', String(lifetime.totalRewinds)],
        ['sep', ''],
        ['MILESTONES', milestoneUnlocked.size + ' / ' + MILESTONES.length]
    ];
    body.textContent = '';
    for (const [label, value] of rows) {
        if (label === 'sep') {
            const sep = document.createElement('div'); sep.className = 'field-log-sep'; body.appendChild(sep); continue;
        }
        const row = document.createElement('div'); row.className = 'field-log-row';
        const a = document.createElement('span'); a.textContent = label;
        const b = document.createElement('b'); b.textContent = value;
        row.append(a, b); body.appendChild(row);
    }
    const note = document.createElement('div'); note.className = 'field-log-note';
    note.textContent = logged.length ? 'LOGGED ROOMS: ' + logged.join(' · ') : 'LOGGED ROOMS: NONE YET — HOLD R ON A PLAQUE OR WALL MARK';
    body.appendChild(note);
    const unlockedMilestones = MILESTONES.filter(m => milestoneUnlocked.has(m.id));
    if (unlockedMilestones.length) {
        const unlockedNote = document.createElement('div'); unlockedNote.className = 'field-log-note';
        unlockedNote.textContent = 'UNLOCKED: ' + unlockedMilestones.map(m => m.title).join(' · ');
        body.appendChild(unlockedNote);
    }
    const controls = document.createElement('div'); controls.className = 'field-log-note';
    controls.textContent = 'WASD MOVE · SHIFT SPRINT (LOUD) · SPACE CROUCH · Q WATCH · R INSPECT · HOLD E TRACK · T RADIO · J LOG · L LASER · B STOP TAPE';
    body.appendChild(controls);
}
function setFieldLogOpen(open) {
    const panel = document.getElementById('field-log');
    if (!panel) return;
    const next = !!open && !state.menuOpen && !state.fall;
    state.fieldLogOpen = next;
    panel.hidden = !next;
    if (next) {
        setTapeIndexOpen(false);
        for (const key in state.keys) state.keys[key] = false;
        releaseInteractionHold();
        updateFieldLog();
    }
}
loadTapeArchive();
updateTapeArchiveUi();

// ---- What may happen on its own, and what the admin panel can set off ----
// key, label, where: 'level', 'pool' or 'court'
const EVENT_RULES_KEY = 'level0.events.v1';
const eventSpecs = [
    ['holes', 'FLOOR HOLES', 'level'], ['whirlpools', 'WHIRLPOOLS', 'pool'], ['mouths', 'SLIDE MOUTHS', 'pool'], ['drains', 'DRAIN MONSTERS', 'pool'],
    ['figures', 'FIGURES', 'court'], ['visitor', 'CORRIDOR VISITOR', 'court'], ['blackout', 'POWER FAILURES', 'court'], ['phone', 'TELEPHONES', 'court'],
    ['assembly', 'ALL WINDOWS LIT', 'court'], ['doors', 'SLAMMING DOORS', 'court'], ['steps', 'STEPS OVERHEAD', 'court']
];
const eventTriggers = [
    ['hole', 'FLOOR HOLE', 'level'], ['whirlpool', 'WHIRLPOOL', 'pool'],
    ['figures', 'FIGURES', 'court'], ['visitor', 'CORRIDOR VISITOR', 'court'], ['blackout', 'POWER FAILURE', 'court'], ['phone', 'TELEPHONE', 'court'],
    ['assembly', 'ALL WINDOWS LIT', 'court'], ['doors', 'SLAM A DOOR', 'court'], ['steps', 'STEPS OVERHEAD', 'court'], ['way', 'OPEN THE WAY OUT', 'court']
];
const EVENT_PLACES = { level: 'LEVEL 0', pool: 'POOLROOMS', court: 'LEVEL 188' };
const eventRules = Object.fromEntries(eventSpecs.map(([key]) => [key, true]));
try {
    const saved = JSON.parse(localStorage.getItem(EVENT_RULES_KEY)) || {};
    for (const key in eventRules) if (typeof saved[key] === 'boolean') eventRules[key] = saved[key];
} catch (e) {}
const currentPlace = () => !inPoolrooms() ? 'level' : inMatch() ? 'game' : inCourtyard() ? 'court' : 'pool';

// ---- Hidden Admin Panel (unlock code: "adminpanel") ----
const ADMIN_UNLOCK_KEY = 'level0.adminUnlocked';
let adminCodeBuffer = '', adminLastSecond = -1;
function adminNotice(msg) { showToast('ADMIN // ' + msg); }
function updateAdminStatus() {
    const el = document.getElementById('admin-status');
    if (!el) return;
    const tasers = state.inventory.filter((item) => item && item.type === 'taser');
    let taserText = 'NONE';
    if (tasers.length) {
        const longest = Math.max(...tasers.map((item) => Math.max(0, (item.rechargeAt || 0) - state.elapsedSeconds)));
        taserText = longest <= 0 ? 'READY' : Math.ceil(longest) + 's';
    }
    const gunText = state.inventory.filter((item) => isGun(item?.type)).map((item) =>
        ' · ' + GUNS[item.type].name + ' ' + (item.reloadUntil > state.elapsedSeconds ? 'RELOADING' : item.ammo + '/' + item.magSize)).join('');
    const place = currentPlace();
    for (const button of document.querySelectorAll('#admin-event-now [data-key]')) button.disabled = button.dataset.place !== place;
    el.textContent = 'MONSTERS ' + rebarMonsters.length + ' · HP ' + Math.ceil(state.health) + '% · H2O ' + Math.round(state.hydration) + '% · STEPS ' + state.steps + ' · TASER ' + taserText + gunText;
}
function syncAdminUi() {
    const hudBtn = document.getElementById('admin-hud-btn');
    if (hudBtn) hudBtn.hidden = !state.adminUnlocked;
    const panel = document.getElementById('admin-panel');
    if (panel) panel.hidden = !state.adminPanelOpen;
    const god = document.getElementById('admin-god');
    if (god) { god.textContent = 'GOD MODE: ' + (state.adminGodMode ? 'ON' : 'OFF'); god.classList.toggle('on', state.adminGodMode); }
    const noclip = document.getElementById('admin-noclip');
    if (noclip) { noclip.textContent = 'NOCLIP: ' + (state.adminNoclip ? 'ON' : 'OFF'); noclip.classList.toggle('on', state.adminNoclip); }
    const instant = document.getElementById('admin-instant');
    if (instant) { instant.textContent = 'INSTANT RECHARGE: ' + (state.adminInstantRecharge ? 'ON' : 'OFF'); instant.classList.toggle('on', state.adminInstantRecharge); }
    for (const button of document.querySelectorAll('#admin-event-rules [data-key]')) {
        const on = eventRules[button.dataset.key];
        button.textContent = button.dataset.label + ': ' + (on ? 'ON' : 'OFF');
        button.setAttribute('aria-pressed', on);
        button.classList.toggle('on', on);
    }
    updateAdminStatus();
}
function showAdminTab(name) {
    const panel = document.getElementById('admin-panel');
    panel.dataset.tab = name;
    for (const tab of document.querySelectorAll('#admin-tabs button')) tab.setAttribute('aria-selected', tab.dataset.tab === name);
    for (const part of document.querySelectorAll('#admin-body .admin-group')) part.hidden = part.dataset.tab !== name;
    document.getElementById('admin-body').scrollTop = 0;
}
function setAdminPanelOpen(open, recapture = true) {
    const panel = document.getElementById('admin-panel');
    if (!panel) return;
    const next = !!open && !state.menuOpen && !state.fall && state.adminUnlocked;
    if (next === state.adminPanelOpen) {
        panel.hidden = !next;
        if (!next) return;
    }
    state.adminPanelOpen = next;
    panel.hidden = !next;
    document.body.classList.toggle('admin-open', next);
    if (next) {
        setTapeIndexOpen(false);
        setFieldLogOpen(false);
        for (const key in state.keys) state.keys[key] = false;
        releaseInteractionHold();
        if (document.pointerLockElement) { try { document.exitPointerLock(); } catch (e) {} }
        syncAdminUi();
    } else if (recapture && !state.menuOpen && window.matchMedia('(any-pointer: fine)').matches) {
        try { captureMouse(); } catch (e) {}
    }
}
function unlockAdminPanel(openPanel = true) {
    const firstTime = !state.adminUnlocked;
    state.adminUnlocked = true;
    try { localStorage.setItem(ADMIN_UNLOCK_KEY, '1'); } catch (e) {}
    syncAdminUi();
    if (openPanel) setAdminPanelOpen(true);
    if (firstTime) adminNotice('PANEL UNLOCKED // PRESS P TO TOGGLE');
}
function loadAdminUnlock() {
    try { if (localStorage.getItem(ADMIN_UNLOCK_KEY) === '1') state.adminUnlocked = true; } catch (e) {}
    syncAdminUi();
}
function adminSpawnMonsters(count = 1) {
    if (state.menuOpen) return 0;
    if (inPoolrooms()) { adminNotice('LEVEL 0 ONLY'); return 0; }
    const forwardX = -Math.sin(state.yaw), forwardZ = -Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw), rightZ = -Math.sin(state.yaw);
    const isBlocked = (x, z) => state.colliders.some((b) => b.enabled !== false && (b.isWall || b.isDoorCollider) &&
        x > b.minX - .5 && x < b.maxX + .5 && z > b.minZ - .5 && z < b.maxZ + .5);
    let spawned = 0;
    for (let n = 0; n < count; n++) {
        const lateral = (n - (count - 1) / 2) * 1.7;
        const candidates = [
            [forwardX * 2.6 + rightX * lateral, forwardZ * 2.6 + rightZ * lateral],
            [rightX * (2.4 + n * 1.1), rightZ * (2.4 + n * 1.1)],
            [-rightX * (2.4 + n * 1.1), -rightZ * (2.4 + n * 1.1)],
            [-forwardX * (2.6 + n * .8), -forwardZ * (2.6 + n * .8)],
            [rightX * lateral, rightZ * lateral]
        ];
        let spot = null;
        for (const [ox, oz] of candidates) {
            const x = state.pos.x + ox, z = state.pos.z + oz;
            if (!isBlocked(x, z)) { spot = { x, z }; break; }
        }
        if (!spot) continue;
        const creature = createRebarMonster(spot.x, spot.z, Math.atan2(state.pos.x - spot.x, state.pos.z - spot.z));
        creature.userData.pauseUntil = state.elapsedSeconds + 9;
        creature.userData.alertUntil = 0;
        creature.userData.nextJointSound = state.elapsedSeconds + 1.2 + Math.random() * 2;
        Net.born(creature);
        spawned++;
    }
    adminNotice(spawned ? 'SPAWNED ' + spawned + ' MONSTER' + (spawned > 1 ? 'S' : '') : 'NO OPEN SPACE TO SPAWN');
    updateAdminStatus();
    return spawned;
}
function adminOpenHole() {
    if (state.menuOpen || state.fall) return;
    if (inPoolrooms()) { adminNotice('LEVEL 0 ONLY'); return; }
    const ahead = cell => (-Math.sin(state.yaw) * (cell.x - state.pos.x) - Math.cos(state.yaw) * (cell.z - state.pos.z)) / cell.distance;
    const spot = holeCells(3, HOLE_RULES.range).sort((a, b) => a.distance - 3 * ahead(a) - b.distance + 3 * ahead(b))[0];
    if (spot) openHole(spot);
    adminNotice(spot ? 'FLOOR HOLE OPENED // ' + Math.round(spot.distance) + ' M' : 'NO OPEN SPACE FOR A HOLE');
}
function adminClearMonsters() {
    if (inPoolrooms()) { adminNotice('LEVEL 0 ONLY'); return; }
    Net.cleared();
    for (const creature of [...rebarMonsters]) {
        const collider = creature.userData.bodyCollider;
        if (collider) {
            const index = state.colliders.indexOf(collider);
            if (index >= 0) state.colliders.splice(index, 1);
        }
        if (creature.parent) creature.parent.remove(creature);
    }
    rebarMonsters.length = 0;
    soundEngine.stopRebarAudio();
    adminNotice('MONSTERS CLEARED');
    updateAdminStatus();
}
function adminRechargeTaser(silent = false) {
    const tasers = state.inventory.filter((item) => item && item.type === 'taser');
    if (!tasers.length) { if (!silent) adminNotice('NO TASER IN INVENTORY'); return false; }
    for (const item of tasers) item.rechargeAt = 0;
    updateSurvivalHud();
    if (!silent) adminNotice('TASER RECHARGED');
    updateAdminStatus();
    return true;
}
function adminRefillAmmo() {
    const guns = state.inventory.filter((item) => isGun(item?.type));
    if (!guns.length) { adminNotice('NO FIREARM IN INVENTORY'); return false; }
    for (const gun of guns) { gun.ammo = gun.magSize; gun.reloadUntil = 0; gun.nextShotAt = 0; }
    updateSurvivalHud();
    adminNotice('AMMO REFILLED');
    updateAdminStatus();
    return true;
}
function adminHeal() {
    state.health = 100;
    state.hydration = 100;
    updateSurvivalHud();
    adminNotice('HEALTH & HYDRATION RESTORED');
    updateAdminStatus();
}
function adminTeleportLobby() {
    cancelFall();
    leavePoolrooms();
    Net.entered('level', worldSeed, 'cut');
    endDoorCinematic();
    state.pos.set(0, CONFIG.eyeHeight, 0.8);
    state.yaw = 0;
    state.pitch = -0.04;
    resolvePlayerCollisions(state.pos);
    updateCameraTransform();
    adminNotice('TELEPORTED TO LOBBY');
    updateAdminStatus();
}
function adminEnterPoolrooms() {
    if (state.menuOpen) return;
    restartPoolrooms();
    adminNotice('TELEPORTED TO POOLROOMS');
    updateAdminStatus();
}
function adminCompleteSurvey() {
    surveyRoomTypes.forEach((type, index) => roomSurvey.entries.set('admin-' + index, type.label));
    adminNotice('SURVEY COMPLETE // WATCH SHOWS LOBBY BEARING');
    checkMilestones();
    updateAdminStatus();
}
function adminHearAllTapes() {
    for (const clip of archive.tapes) archive.heard.add(clip.id);
    saveTapeArchive();
    updateTapeArchiveUi();
    checkMilestones();
    adminNotice('RADIO ARCHIVE COMPLETE // ' + archive.heard.size + '/' + archive.tapes.length);
    updateAdminStatus();
}
// Puts the player down in Level 188, on the storey with its floor at y.
function placeInCourtyard({ x, z, y, yaw }) {
    state.pos.set(x, 0, z);
    state.floorY = poolrooms.world.settle(x, z, y);
    state.pos.y = standHeight();
    state.yaw = yaw;
    state.pitch = -.05;
    poolrooms.plunge = 0;
    poolrooms.mood = null;
    updateCameraTransform();
}
const roomTour = { rooms: new Set(), halls: new Set() };
// The nearest room of the current level that has not been shown yet.
function adminNextRoom() {
    if (state.menuOpen || state.fall) return;
    if (inGame()) { course.time = 0; nextHall(); return; }
    if (inZombies()) { Rounds.skip(); return; }
    if (inCourtyard()) {
        const spot = poolrooms.world.nextRoom();
        placeInCourtyard(spot);
        adminNotice(spot.label);
    } else if (inPoolrooms()) {
        const { world } = poolrooms, { halls } = roomTour;
        calmDrain();
        let kind = null;
        const fresh = plan => !halls.has(plan.kind) && (kind = plan.kind, true);
        let spot = world.findHall(fresh);
        if (!spot) { halls.clear(); spot = world.findHall(fresh); }
        halls.add(kind);
        state.pos.set(spot.x, CONFIG.eyeHeight, spot.z);
        state.floorY = world.settle(spot.x, spot.z);
        state.pos.y = standHeight();
        state.yaw = spot.yaw;
        state.pitch = -.05;
        poolrooms.plunge = 0;
        poolrooms.mood = null;
        while (!world.ready(spot.x, spot.z)) world.update(0, state.pos, 50);
        updateCameraTransform();
        adminNotice('NEXT HALL // KIND ' + halls.size);
    } else {
        const cx = Math.floor(worldToMazeCell(state.pos.x) / 8), cz = Math.floor(worldToMazeCell(state.pos.z) / 8), { rooms } = roomTour;
        let best = null, least = Infinity;
        for (let z = cz - 5; z <= cz + 5; z++) for (let x = cx - 5; x <= cx + 5; x++) {
            const plan = getRoomPlan(x, z);
            if (!plan || rooms.has(plan.id)) continue;
            const spot = cellToWorld(plan.doorX, plan.zStart), distance = Math.hypot(spot.x - state.pos.x, spot.z - state.pos.z);
            if (distance < least) { least = distance; best = { plan, spot }; }
        }
        if (!best) { rooms.clear(); adminNotice('NO FURTHER ROOM NEARBY'); return; }
        rooms.add(best.plan.id);
        endDoorCinematic();
        state.pos.set(best.spot.x, CONFIG.eyeHeight, best.spot.z);
        state.yaw = Math.PI;
        state.pitch = -.04;
        resolvePlayerCollisions(state.pos);
        updateCameraTransform();
        adminNotice('ROOM ' + best.plan.id.replace(',', ' / ') + ' // ' + surveyRoomTypes[best.plan.surveyType].label);
    }
    Net.gather();
    updateAdminStatus();
}
// Onwards the way the level itself would do it.
function adminNextLevel() {
    if (state.menuOpen || state.fall) return;
    if (inGame()) { course.time = 0; nextHall(); return; }
    if (inZombies()) { Rounds.skip(); return; }
    if (inCourtyard()) {
        freeHands();
        state.fall = { dive: { x: state.pos.x, z: state.pos.z, water: 0 }, phase: 'under', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0, yaw: state.yaw, pitch: state.pitch, from: state.pos.clone(), counter: '' };
        soundEngine.playPoolCue('under');
        sinkBelow();
    } else if (inPoolrooms()) {
        freeHands();
        beginWaking();
    } else {
        const spot = holeCells(HOLE_RULES.radius + .6, HOLE_RULES.range).sort((a, b) => a.distance - b.distance)[0];
        if (!spot) { adminNotice('NO OPEN SPACE FOR A HOLE'); return; }
        const hole = openHole(spot);
        hole.open = 1;
        beginFall(hole);
    }
}
function adminFireEvent(key) {
    if (state.menuOpen || state.fall) return;
    if (key === 'hole') { adminOpenHole(); return; }
    if (key === 'whirlpool') {
        const { world } = poolrooms, opened = world.conjure(state.pos), spot = opened && world.findHall(plan => plan.kind === 'whirlpool');
        adminNotice(!opened ? 'NO HALL FREE FOR A WHIRLPOOL' : 'WHIRLPOOL OPENED' + (spot ? ' // ' + Math.round(Math.hypot(spot.x - state.pos.x, spot.z - state.pos.z)) + ' M' : ''));
        return;
    }
    adminNotice(poolrooms.world.fire(key, camera));
}
function buildEventButtons() {
    const fill = (id, specs, act) => {
        const grid = document.getElementById(id);
        let last = null;
        for (const [key, label, place] of specs) {
            if (place !== last) {
                const title = document.createElement('div');
                title.className = 'admin-place';
                title.textContent = EVENT_PLACES[last = place];
                grid.append(title);
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'admin-btn';
            button.textContent = label;
            Object.assign(button.dataset, { key, label, place });
            button.addEventListener('click', event => { event.stopPropagation(); button.blur(); act(key, label); });
            grid.append(button);
        }
    };
    fill('admin-event-now', eventTriggers, adminFireEvent);
    fill('admin-event-rules', eventSpecs, (key, label) => {
        eventRules[key] = !eventRules[key];
        try { localStorage.setItem(EVENT_RULES_KEY, JSON.stringify(eventRules)); } catch (e) {}
        Net.events();
        if (key === 'holes') holes.due = false;
        if (key === 'drains' && !eventRules.drains && inPoolrooms() && !state.fall) calmDrain();
        syncAdminUi();
        adminNotice(label + ' ' + (eventRules[key] ? 'ON' : 'OFF'));
    });
}
function setupAdminPanel() {
    buildEventButtons();
    for (const tab of document.querySelectorAll('#admin-tabs button')) tab.addEventListener('click', event => { event.stopPropagation(); tab.blur(); showAdminTab(tab.dataset.tab); });
    showAdminTab('spawn');
    const handlers = {
        'admin-spawn-monster': () => adminSpawnMonsters(1),
        'admin-spawn-three': () => adminSpawnMonsters(3),
        'admin-clear-monsters': adminClearMonsters,
        'admin-open-hole': adminOpenHole,
        'admin-recharge': () => adminRechargeTaser(false),
        'admin-give-taser': () => { addInventoryItem('taser'); updateAdminStatus(); },
        'admin-give-pistol': () => { addInventoryItem('pistol'); updateAdminStatus(); },
        'admin-give-m4a1': () => { addInventoryItem('m4a1'); updateAdminStatus(); },
        'admin-give-shotgun': () => { addInventoryItem('shotgun'); updateAdminStatus(); },
        'admin-refill-ammo': () => adminRefillAmmo(),
        'admin-give-water': () => { addInventoryItem('water'); updateAdminStatus(); },
        'admin-heal': adminHeal,
        'admin-god': () => { state.adminGodMode = !state.adminGodMode; syncAdminUi(); adminNotice('GOD MODE ' + (state.adminGodMode ? 'ON' : 'OFF')); },
        'admin-next-room': adminNextRoom,
        'admin-next-level': adminNextLevel,
        'admin-noclip': () => {
            state.adminNoclip = !state.adminNoclip;
            // Down onto whatever floor is there.
            if (!state.adminNoclip && inCourtyard() && !state.fall) state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z, state.floorY);
            syncAdminUi(); adminNotice('NOCLIP ' + (state.adminNoclip ? 'ON' : 'OFF')); },
        'admin-instant': () => {
            state.adminInstantRecharge = !state.adminInstantRecharge;
            if (state.adminInstantRecharge) adminRechargeTaser(true);
            syncAdminUi();
            adminNotice('INSTANT RECHARGE ' + (state.adminInstantRecharge ? 'ON' : 'OFF'));
        },
        'admin-lobby': adminTeleportLobby,
        'admin-poolrooms': adminEnterPoolrooms,
        'admin-rare-hall': () => {
            if (state.menuOpen) return;
            adminNotice(teleportToRareHall());
            updateAdminStatus();
        },
        'admin-courtyard': () => {
            if (state.menuOpen) return;
            restartCourtyard();
            adminNotice('TELEPORTED TO LEVEL 188');
            updateAdminStatus();
        },
        'admin-survey': adminCompleteSurvey,
        'admin-hear-all': adminHearAllTapes
    };
    for (const [id, handler] of Object.entries(handlers)) {
        const button = document.getElementById(id);
        if (button) button.addEventListener('click', (event) => { event.stopPropagation(); button.blur(); handler(); });
    }
    const hudButton = document.getElementById('admin-hud-btn');
    if (hudButton) hudButton.addEventListener('click', (event) => { event.stopPropagation(); hudButton.blur(); setAdminPanelOpen(!state.adminPanelOpen); });
    const closeButton = document.getElementById('admin-panel-close');
    if (closeButton) closeButton.addEventListener('click', (event) => { event.stopPropagation(); closeButton.blur(); setAdminPanelOpen(false); });
}
function startAdminCodeListener() {
    const CODE = 'adminpanel';
    window.addEventListener('keydown', (e) => {
        if (e.repeat || typing(e)) return;
        if (!/^Key[A-Z]$/.test(e.code)) return;
        adminCodeBuffer = (adminCodeBuffer + e.code.slice(3).toLowerCase()).slice(-24);
        if (adminCodeBuffer.endsWith(CODE)) {
            adminCodeBuffer = '';
            e.preventDefault();
            e.stopImmediatePropagation();
            unlockAdminPanel(true);
            return;
        }
        for (let len = Math.min(CODE.length - 1, adminCodeBuffer.length); len >= 3; len--) {
            if (adminCodeBuffer.endsWith(CODE.slice(0, len))) {
                e.preventDefault();
                e.stopImmediatePropagation();
                break;
            }
        }
    }, true);
}

// ---- Milestones ----
const MILESTONES_KEY = 'level0.milestones.v1';
const MILESTONES = [
    { id: 'first-tape', title: 'FIRST SIGNAL', test: (c) => c.tapesHeard >= 1 },
    { id: 'ten-tapes', title: 'TAPE HOUND', test: (c) => c.tapesHeard >= 3 },
    { id: 'archivist', title: 'ARCHIVIST', test: (c) => c.tapesHeard >= 6 },
    { id: 'full-archive', title: 'FULL ARCHIVE', test: (c) => c.totalTapes > 0 && c.tapesHeard >= c.totalTapes },
    { id: 'cartographer', title: 'CARTOGRAPHER', test: (c) => c.rooms >= 3 },
    { id: 'tased', title: 'LIGHTNING IN A BOTTLE', test: (c) => c.stuns >= 1 },
    { id: 'gunslinger', title: 'DIRECT HIT', test: (c) => c.pistolHits >= 1 },
    { id: 'rewind', title: 'REWIND', test: (c) => c.rewinds >= 1 },
    { id: 'long-shift', title: 'LONG SHIFT', test: (c) => c.seconds >= 300 },
    { id: 'overtime', title: 'OVERTIME', test: (c) => c.seconds >= 600 },
    { id: 'long-walk', title: 'LONG WALK', test: (c) => c.distance >= 500 }
];
const milestoneUnlocked = new Set();
const milestoneToastQueue = [];
let milestoneToastTimer = null, milestoneLastSecond = -1;
(function loadMilestones() {
    try {
        const saved = JSON.parse(localStorage.getItem(MILESTONES_KEY) || '[]');
        if (Array.isArray(saved)) for (const id of saved) if (typeof id === 'string') milestoneUnlocked.add(id);
    } catch (e) {}
})();
function saveMilestones() {
    try { localStorage.setItem(MILESTONES_KEY, JSON.stringify([...milestoneUnlocked])); } catch (e) {}
}
function showNextMilestoneToast() {
    milestoneToastTimer = null;
    if (!milestoneToastQueue.length) return;
    showToast('MILESTONE // ' + milestoneToastQueue.shift());
    if (milestoneToastQueue.length) milestoneToastTimer = setTimeout(showNextMilestoneToast, 2100);
}
function scheduleMilestoneToasts(delay = 700) {
    if (milestoneToastTimer || !milestoneToastQueue.length) return;
    milestoneToastTimer = setTimeout(showNextMilestoneToast, delay);
}
function checkMilestones() {
    const context = {
        tapesHeard: archive.heard.size,
        totalTapes: archive.tapes.length,
        rooms: roomSurvey.entries.size,
        stuns: state.stats.stuns,
        pistolHits: state.stats.pistolHits || 0,
        rewinds: state.stats.rewinds,
        seconds: state.elapsedSeconds,
        distance: lifetime.totalDistance + Math.max(0, (state.stats.distance || 0) - lifetimeCommittedDistance)
    };
    let unlockedNow = false;
    for (const milestone of MILESTONES) {
        if (milestoneUnlocked.has(milestone.id) || !milestone.test(context)) continue;
        milestoneUnlocked.add(milestone.id);
        milestoneToastQueue.push(milestone.title);
        unlockedNow = true;
    }
    if (unlockedNow) {
        saveMilestones();
        soundEngine.playCue('milestone');
        if (state.fieldLogOpen) updateFieldLog();
        scheduleMilestoneToasts();
    }
}

function stopArchiveTape() {
    if (archive.audio) {
        archive.audio.pause();
        archive.audio.removeAttribute('src');
        archive.audio.load();
        archive.audio = null;
    }
    archive.cues = [];
    archive.timedCaptions = null;
    setArchiveCaption('', '');
    if (archive.deck?.userData.tapeLamp) archive.deck.userData.tapeLamp.visible = false;
    archive.rows[archive.index]?.classList.remove('playing');
    archive.panel.hidden = true;
}

function buildTapeIndex() {
    if (archive.rows.length || !archive.indexList) return;
    archive.tapes.forEach((clip, i) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'tape-index-row';
        row.setAttribute('role', 'option');
        const number = document.createElement('span');
        number.className = 'num';
        number.textContent = String(i + 1).padStart(2, '0');
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = clip.title;
        const length = document.createElement('span');
        length.className = 'len';
        length.textContent = formatTapeDuration(clip.duration);
        row.append(number, name, length);
        row.title = clip.speaker || clip.title;
        row.addEventListener('click', (event) => {
            event.stopPropagation();
            selectArchiveTape(i);
        });
        archive.indexList.appendChild(row);
        archive.rows.push(row);
    });
    updateTapeArchiveUi();
}

function renderTapeIndexSelection() {
    buildTapeIndex();
    archive.rows.forEach((row, i) => {
        const selected = i === archive.selected;
        row.classList.toggle('sel', selected);
        row.setAttribute('aria-selected', selected ? 'true' : 'false');
        row.classList.toggle('playing', i === archive.index && !!archive.audio);
    });
    archive.rows[archive.selected]?.scrollIntoView?.({ block: 'nearest' });
}

function setTapeIndexOpen(open) {
    if (!archive.indexPanel) return;
    const next = !!open && !state.menuOpen && !state.fall;
    state.tapeIndexOpen = next;
    archive.indexPanel.hidden = !next;
    document.body.classList.toggle('tape-index-open', next);
    if (next) {
        setFieldLogOpen(false);
        archive.selected = archive.index >= 0 ? archive.index : 0;
        for (const key in state.keys) state.keys[key] = false;
        releaseInteractionHold();
        renderTapeIndexSelection();
        updateTapeArchiveUi();
    }
}

function moveTapeIndex(delta) {
    const total = archive.tapes.length;
    if (!total) return;
    archive.selected = ((archive.selected + delta) % total + total) % total;
    renderTapeIndexSelection();
}

function selectArchiveTape(index) {
    if (!archive.defaultDeck) {
        showToast('RADIO ARCHIVE // DECK UNAVAILABLE');
        return;
    }
    playArchiveTape(archive.defaultDeck, index);
    setTapeIndexOpen(false);
}

function activateTapeIndexSelection() {
    if (!state.tapeIndexOpen) return;
    selectArchiveTape(archive.selected);
}

function playArchiveTape(deck, index) {
    if (!archive.tapes.length || !deck) return;
    stopPlayerDialogue();
    stopArchiveTape();
    archive.deck = deck;
    const total = archive.tapes.length;
    archive.index = ((Math.trunc(Number(index) || 0) % total) + total) % total;
    archive.selected = archive.index;
    const clip = archive.tapes[archive.index];
    const audio = archive.audio = new Audio('sounds/tapes/' + clip.id + '.mp3');
    const timed = Array.isArray(clip.captions)
        ? clip.captions
            .filter(cue => cue && Number.isFinite(Number(cue.t)) && typeof cue.text === 'string' && cue.text.trim())
            .map(cue => ({ t: Math.max(0, Number(cue.t)), d: Math.max(0, Number(cue.d) || 0), speaker: String(cue.speaker || '').trim(), text: cue.text.trim() }))
            .sort((a, b) => a.t - b.t)
        : [];
    archive.timedCaptions = timed.length ? timed : null;
    archive.cues = archive.timedCaptions ? [] : ((clip.text || '').match(/[^.!?]+[.!?]*/g) || []).map(line => line.trim()).filter(Boolean);
    archive.headingBase = String(archive.index+1).padStart(2,'0') + ' / ' + String(total).padStart(2,'0') + '  ' + clip.title.toUpperCase();
    archive.heading.textContent = archive.headingBase + '   ▸';
    setArchiveCaption('', clip.speaker || '');
    archive.panel.hidden = false;
    deck.userData.tapeLamp.visible = true;
    Net.tape(archive.index);
    renderTapeIndexSelection();
    audio.addEventListener('ended', () => {
        if (archive.audio !== audio) return;
        const firstHeard = markTapeHeard(clip);
        const totalTapes = archive.tapes.length;
        stopArchiveTape();
        renderTapeIndexSelection();
        showToast(firstHeard
            ? (archive.heard.size >= totalTapes ? 'RADIO ARCHIVE COMPLETE // ALL ' + totalTapes + ' LOGS HEARD' : 'RADIO LOG ARCHIVED ' + archive.heard.size + '/' + totalTapes + ' // HOLD E FOR NEXT')
            : 'END OF RADIO LOG // HOLD E AT THE DECK FOR NEXT');
        speakPlayerLine('tape');
        if (state.fieldLogOpen) updateFieldLog();
    });
    function playbackFailed() {
        if (archive.audio !== audio) return;
        stopArchiveTape();
        renderTapeIndexSelection();
        showToast('RADIO LOG PLAYBACK UNAVAILABLE // ' + clip.title.toUpperCase());
    }
    audio.addEventListener('error',playbackFailed);
    updateArchivePlayback();
    if (archive.audio === audio) audio.play().catch(playbackFailed);
}

function playNextArchiveTape(deck) {
    playArchiveTape(deck, archive.index + 1);
}

function updateArchivePlayback() {
    const audio = archive.audio;
    if (!audio) return;
    const distance = state.pos.distanceTo(archive.deck.position);
    if (paused() || distance > 12 || !archive.deck.parent) {
        stopArchiveTape();
        return;
    }
    audio.volume = soundEngine.muted ? 0 : Math.min(1,(options.volume/100)*Math.max(0,1-(distance-2)/10));
    const position = audio.duration > 0 ? Math.min(1,audio.currentTime/audio.duration) : 0;
    archive.meter.style.transform = 'scaleX(' + position + ')';
    const clip = archive.tapes[archive.index];
    const elapsedClock = formatTapeDuration(audio.currentTime);
    const lengthClock = formatTapeDuration(audio.duration > 0 ? audio.duration : clip.duration);
    const heading = archive.headingBase + '  ' + elapsedClock + '/' + lengthClock;
    if (archive.heading.textContent !== heading) archive.heading.textContent = heading;
    if (archive.timedCaptions) {
        // Timed radio-log captions: show the latest cue whose start time has passed
        // (the opening clip speaker before the first cue; the last cue holds until ended).
        const now = Number(audio.currentTime) || 0;
        const cues = archive.timedCaptions;
        let active = null;
        for (let i = 0; i < cues.length; i++) {
            if (cues[i].t <= now + 0.001) active = cues[i];
            else break;
        }
        if (active) setArchiveCaption(active.speaker ? active.speaker.toUpperCase() + ': ' : '', active.text);
        else setArchiveCaption('', clip.speaker || '');
    } else {
        // Fallback for clipless caption metadata: place sentence captions by written line lengths.
        const offset = position * archive.cues.reduce((sum,line) => sum + line.length,0);
        let end = 0;
        const caption = archive.cues.find(line => (end += line.length) > offset) || clip.speaker || '';
        setArchiveCaption('', caption);
    }
}

const tape = { clips:new Set(), subject:null, seconds:0, frame:document.getElementById('tape-focus') };

function resetTapeFocus() {
    tape.subject = null;
    tape.seconds = 0;
    tape.frame.hidden = true;
}

function updateTape(dt) {
    if (!state.zooming || state.menuOpen || state.watchInspect || state.doorCinematic) {
        if (!tape.frame.hidden) resetTapeFocus();
        return;
    }
    const frame = tape.frame;
    frame.hidden = false;
    const subject = tape.subject;
    const label = subject?.recordLabel || subject?.label;
    if (subject && !subject.object.parent) return resetTapeFocus();
    if (subject && !tape.clips.has(label) && tape.clips.size < 3) {
        tape.seconds += dt;
        if (tape.seconds >= 1.25) {
            tape.clips.add(label);
            soundEngine.playClick();
            showToast(tape.clips.size === 3 ? 'REWIND READY // ITEMS PROTECTED' :
                label + ' RECORDED // ' + tape.clips.size + ' OF 3');
        }
    }
    const ready = tape.clips.size === 3;
    const saved = ready || tape.clips.has(label);
    const text = ready ? '◀◀ REWIND READY' : (subject ? (saved ? 'SAVED  ' : 'REC  ') + label : 'FRAME A PROP') + '   ' + tape.clips.size + '/3';
    if (frame.firstElementChild.textContent !== text) frame.firstElementChild.textContent = text;
    frame.classList.toggle('saved', saved);
    frame.lastElementChild.style.transform = 'scaleX(' + (saved ? 1 : tape.seconds / 1.25) + ')';
}

// Death: full health again, and the items are gone unless three recordings were saved.
// Returns true when the recordings brought the items back.
function loseRun() {
    state.health = 100;
    state.hydration = 100;
    state.lostContactAt = 0;
    resetBreathing();
    stopArchiveTape();
    stopPlayerDialogue();
    exertion.amount = 0;
    exertion.playedTiredLine = false;
    const rewind = tape.clips.size === 3;
    if (!rewind) {
        state.inventory = [null, null, null];
        state.selectedSlot = -1;
    } else {
        if (options.flicker !== 'OFF') glitchBurstTimer = options.flicker === 'REDUCED' ? .12 : .43;
        soundEngine.playCue('rewind');
        state.stats.rewinds++;
        lifetime.totalRewinds++;
        saveLifetime();
        checkMilestones();
    }
    tape.clips.clear();
    resetTapeFocus();
    return rewind;
}

function damagePlayer(amount) {
    if (state.adminGodMode || state.fall || inPoolrooms() || Net.absent) return;
    if (state.elapsedSeconds - state.lastMonsterDamage < 1.15) return;
    state.lastMonsterDamage = state.elapsedSeconds;
    soundEngine.playCue('hit');
    glitchBurstTimer = .115;
    document.getElementById('impact').animate([{opacity: .84}, {opacity: 0}], 570);
    state.health = Math.max(0, state.health - amount);
    if (state.health <= 0 && Net.live) {
        beginDeath('CAUGHT');
    } else if (state.health <= 0) {
        const rewind = loseRun();
        endDoorCinematic();
        clearPlayerInput();
        state.interactionTarget = null;
        addInteractionPrompt(document.getElementById('interaction-prompt'), null);
        state.yaw = 0;
        state.pitch = -.04;
        state.pos.set(0, CONFIG.eyeHeight, 0.8);
        state.lastMonsterDamage = state.elapsedSeconds + 4;
        resolvePlayerCollisions(state.pos);
        for (const creature of rebarMonsters) {
            creature.userData.stunnedUntil = state.elapsedSeconds + 3;
        }
        updateCameraTransform();
        showToast(rewind ? '◀◀ REWIND // ITEMS SAVED' : 'CAUGHT // ITEMS LOST // BACK AT START');
        if (rewind) speakPlayerLine('rewind');
    } else {
        showToast(`HIT // HEALTH ${state.health}%`);
        if (state.health <= 60 && !playerDialogue.heard.has('first-wound')) speakPlayerLine('first-wound');
        else speakPlayerLine('hurt');
    }
    updateSurvivalHud();
}

const aimBounds = new THREE.Box3();
const aimPoint = new THREE.Vector3();
function blockedByWall(ray, distance) {
    if (inPoolrooms()) return !!poolrooms.world.trace(ray.origin, ray.direction, distance - .05);
    for (const b of state.colliders) {
        if ((!b.isWall && !b.isDoorCollider) || b.enabled === false) continue;
        aimBounds.min.set(b.minX, 0, b.minZ);
        aimBounds.max.set(b.maxX, CONFIG.wallHeight, b.maxZ);
        if (ray.intersectBox(aimBounds, aimPoint) && ray.origin.distanceTo(aimPoint) < distance) return true;
    }
    return false;
}

// Sprinting and heavy steps make noise the rebar figure can investigate.
const noiseRay = new THREE.Ray();
function emitPlayerNoise(radius, gunshot = false) {
    if (paused()) return;
    Net.noise(radius, gunshot);
    for (const creature of rebarMonsters) {
        if (!creature.parent || Net.mirrors(creature)) continue;
        const data = creature.userData;
        const now = state.elapsedSeconds;
        if (data.stunnedUntil > now) continue;
        if (now < (data.noiseCooldownUntil || 0)) continue;
        const p = creature.position;
        const dx = state.pos.x - p.x, dz = state.pos.z - p.z;
        const distance = Math.hypot(dx, dz);
        if (distance > radius) continue;
        let reach = radius;
        if (distance > 0.001) {
            noiseRay.origin.set(p.x, p.y + 1.2, p.z);
            noiseRay.direction.set(dx, state.pos.y - (p.y + 1.2), dz).normalize();
            if (blockedByWall(noiseRay, distance)) reach *= 0.6;
        }
        if (distance > reach) continue;
        data.noiseCooldownUntil = now + 2.2;
        data.lastSeen.copy(state.pos);
        data.huntTimer = 0;
        if (now >= data.alertUntil) {
            data.alertUntil = now + 2.4;
            data.pauseUntil = 0;
            data.huntPath.length = 0;
        }
        if (gunshot) {
            data.alertUntil = Math.max(data.alertUntil, now + 4);
        } else if (!state.noiseTutorialShown) {
            state.noiseTutorialShown = true;
            showToast('IT HEARD YOUR FOOTSTEPS // SPRINTING IS LOUD');
        }
    }
}

const bulletFx = { remaining: 0, duration: 0.07, lines: null, impact: null, impactLife: 0, impactDuration: 0.12 };
const bulletDecals = { list: [], material: null, geo: null, texture: null };
function spawnBulletDecal(point, normal) {
    if (!bulletDecals.material) {
        const canvas = document.createElement('canvas');
        canvas.width = 32; canvas.height = 32;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
        grad.addColorStop(0, 'rgba(7,7,6,0.95)');
        grad.addColorStop(0.42, 'rgba(15,14,11,0.82)');
        grad.addColorStop(0.7, 'rgba(38,34,26,0.36)');
        grad.addColorStop(1, 'rgba(38,34,26,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(16, 16, 15, 0, Math.PI * 2); ctx.fill();
        bulletDecals.texture = new THREE.CanvasTexture(canvas);
        bulletDecals.material = new THREE.MeshBasicMaterial({ map: bulletDecals.texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
        bulletDecals.geo = new THREE.PlaneGeometry(1, 1);
    }
    if (bulletDecals.list.length >= 36) {
        const old = bulletDecals.list.shift();
        scene.remove(old);
        old.material.dispose();
    }
    const mesh = new THREE.Mesh(bulletDecals.geo, bulletDecals.material.clone());
    mesh.position.copy(point).addScaledVector(normal, 0.006);
    mesh.lookAt(mesh.position.clone().add(normal));
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.scale.setScalar(0.05 + Math.random() * 0.015);
    mesh.userData.life = 30;
    scene.add(mesh);
    bulletDecals.list.push(mesh);
}
function showBulletTracer(end, hit, normal, others = []) {
    if (!bulletFx.lines) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 9), 3));
        const material = new THREE.LineBasicMaterial({ color: 0xffe4a8, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
        bulletFx.lines = new THREE.LineSegments(geometry, material);
        bulletFx.lines.frustumCulled = false;
        scene.add(bulletFx.lines);
    }
    if (!bulletFx.impact) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffdca8, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
        bulletFx.impact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        bulletFx.impact.frustumCulled = false;
        scene.add(bulletFx.impact);
    }
    camera.updateMatrixWorld(true);
    const start = viewToWorld(gunMounts[arms.state.item].userData.muzzle.getWorldPosition(new THREE.Vector3()));
    const positions = bulletFx.lines.geometry.attributes.position;
    [end, ...others].slice(0, 9).forEach((to, i) => {
        positions.setXYZ(i * 2, start.x, start.y, start.z);
        positions.setXYZ(i * 2 + 1, to.x, to.y, to.z);
    });
    bulletFx.lines.geometry.setDrawRange(0, 2 * Math.min(9, 1 + others.length));
    positions.needsUpdate = true;
    bulletFx.lines.material.color.setHex(hit ? 0xffd27a : 0xfff0c0);
    bulletFx.remaining = bulletFx.duration;
    bulletFx.lines.visible = true;
    if (!hit && normal) spawnBulletDecal(end, normal);
    const impact = bulletFx.impact;
    impact.position.copy(end);
    impact.lookAt(camera.position);
    impact.scale.setScalar(hit ? 0.2 : 0.09);
    impact.material.color.setHex(hit ? 0xffc26a : 0xd8d2be);
    impact.material.opacity = 0.95;
    impact.visible = true;
    bulletFx.impactLife = bulletFx.impactDuration;
}
function animateBulletFx(dt) {
    if (bulletFx.lines) {
        bulletFx.remaining = Math.max(0, bulletFx.remaining - dt);
        if (bulletFx.remaining <= 0) bulletFx.lines.visible = false;
        else bulletFx.lines.material.opacity = Math.sqrt(bulletFx.remaining / bulletFx.duration);
    }
    if (bulletFx.impact && bulletFx.impact.visible) {
        bulletFx.impactLife = Math.max(0, bulletFx.impactLife - dt);
        if (bulletFx.impactLife <= 0) bulletFx.impact.visible = false;
        else bulletFx.impact.material.opacity = bulletFx.impactLife / bulletFx.impactDuration;
    }
    for (let i = bulletDecals.list.length - 1; i >= 0; i--) {
        const mesh = bulletDecals.list[i];
        mesh.userData.life -= dt;
        if (mesh.userData.life <= 0) {
            scene.remove(mesh);
            mesh.material.dispose();
            bulletDecals.list.splice(i, 1);
        } else {
            mesh.material.opacity = Math.min(1, mesh.userData.life / 4);
        }
    }
}

const discharge = { remaining:0, end:new THREE.Vector3(), start:new THREE.Vector3() };
function showDischarge(ray, length, hit) {
    if (!discharge.lines) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(2*16*6),3));
        const material = new THREE.LineBasicMaterial({color:0x8bdeff,transparent:true,depthWrite:false,
            toneMapped:false, blending:THREE.AdditiveBlending});
        discharge.lines = new THREE.LineSegments(geometry,material);
        discharge.lines.frustumCulled=false;
        scene.add(discharge.lines);
    }
    ray.at(length,discharge.end);
    discharge.remaining = hit ? .31 : .14;
    discharge.duration = discharge.remaining;
    discharge.lines.material.color.setHex(hit ? 0x99edff : 0x7ca5bf);
}

function animateDischarge(dt) {
    const fx = discharge;
    if (!fx.lines) return;
    fx.remaining = Math.max(0,fx.remaining-dt);
    fx.lines.visible = fx.remaining>0 && arms.state.item === 'taser' && !state.menuOpen;
    if (!fx.lines.visible) return;
    const positions=fx.lines.geometry.attributes.position;
    const muzzle=taserMount.userData.device;
    const strength = fx.remaining/fx.duration;
    fx.lines.material.opacity = Math.sqrt(strength);
    let vertex=0;
    for (const side of [-1,1]) {
        const from=viewToWorld(muzzle.localToWorld(fx.start.set(side*.105,.015,-.57)));
        let x=from.x,y=from.y,z=from.z;
        for (let i=1;i<=16;i++) {
            positions.setXYZ(vertex++,x,y,z);
            const t=i/16, arc=Math.sin(t*Math.PI);
            x=from.x+(fx.end.x-from.x)*t+arc*(Math.random()-.5)*.075;
            y=from.y+(fx.end.y-from.y)*t+arc*(side*.05-.12*(1-strength)+(Math.random()-.5)*.12);
            z=from.z+(fx.end.z-from.z)*t+arc*(Math.random()-.5)*.075;
            positions.setXYZ(vertex++,x,y,z);
        }
    }
    positions.needsUpdate=true;
}

// Direction the held weapon points, in world space, with optional random spread.
const weaponDirection = new THREE.Vector3();
function weaponRay(spread) {
    camera.updateMatrixWorld(true);
    const ratio = viewCamera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[5];
    arms.aimDirection(weaponDirection);
    weaponDirection.multiplyScalar(-1 / weaponDirection.z);
    weaponDirection.x *= ratio;
    weaponDirection.y *= ratio;
    if (spread > 0) {
        const angle = Math.random() * Math.PI * 2, radius = spread * Math.sqrt(Math.random());
        weaponDirection.x += Math.cos(angle) * radius;
        weaponDirection.y += Math.sin(angle) * radius;
    }
    const ray = interactionRaycaster.ray;
    ray.origin.setFromMatrixPosition(camera.matrixWorld);
    ray.direction.copy(weaponDirection).transformDirection(camera.matrixWorld);
    return ray;
}

// Spread as the tangent of the half-angle.
function gunSpread(gun) {
    const hip = (gun.hip + gun.walk * motionRig.weight) * (1 - .3 * state.crouchAmount) + gun.wild * motionRig.bloom;
    const sights = gun.sights + gun.sightsWalk * motionRig.weight + gun.sightsWild * motionRig.bloom;
    return hip + (sights - hip) * arms.state.aim;
}

// First surface along a ray: walls, doors, floor, ceiling, props and creatures.
// bodyRadius widens the creature for weapons that do not need precision.
const headPoint = new THREE.Vector3();
function traceShot(ray, range, bodyRadius = .36) {
    const shot = { distance: range, normal: null, monster: null, head: false, door: false, water: false };
    if (inPoolrooms()) {
        Object.assign(shot, poolrooms.world.trace(ray.origin, ray.direction, range));
        if (!inZombies()) return Net.meet(ray, shot);
        const met = poolrooms.world.hitBy(ray, shot.distance);
        return met ? Object.assign(shot, { distance: met.distance, zombie: met.zombie, head: met.head, normal: null, water: false }) : shot;
    }
    if (Math.abs(ray.direction.y) > .0001) {
        const up = ray.direction.y > 0;
        const distance = ((up ? CONFIG.wallHeight : 0) - ray.origin.y) / ray.direction.y;
        if (distance < shot.distance) {
            shot.distance = distance;
            shot.normal = new THREE.Vector3(0, up ? -1 : 1, 0);
            // Rounds fired into an opening keep going and leave no mark.
            if (!up && holeAt(ray.origin.x + ray.direction.x * distance, ray.origin.z + ray.direction.z * distance)) {
                shot.distance = range;
                shot.normal = null;
            }
        }
    }
    for (const b of state.colliders) {
        if ((!b.isWall && !b.isDoorCollider) || b.enabled === false) continue;
        aimBounds.min.set(b.minX, 0, b.minZ);
        aimBounds.max.set(b.maxX, CONFIG.wallHeight, b.maxZ);
        if (!ray.intersectBox(aimBounds, aimPoint)) continue;
        const distance = ray.origin.distanceTo(aimPoint);
        if (distance >= shot.distance) continue;
        shot.distance = distance;
        shot.door = !!b.isDoorCollider;
        const toX = Math.min(Math.abs(aimPoint.x - b.minX), Math.abs(aimPoint.x - b.maxX));
        const toZ = Math.min(Math.abs(aimPoint.z - b.minZ), Math.abs(aimPoint.z - b.maxZ));
        shot.normal = toX < toZ
            ? new THREE.Vector3(-Math.sign(ray.direction.x), 0, 0)
            : new THREE.Vector3(0, 0, -Math.sign(ray.direction.z));
    }
    for (const prop of lodObjects) {
        if (!prop.visible || ray.distanceSqToPoint(prop.position) > 9 ||
            ray.origin.distanceToSquared(prop.position) > (shot.distance + 3) ** 2) continue;
        const cover = interactionRaycaster.intersectObject(prop.levels[0].object, true)[0];
        if (!cover || cover.distance >= shot.distance) continue;
        shot.distance = cover.distance;
        shot.door = false;
        shot.normal = cover.face
            ? cover.face.normal.clone().transformDirection(cover.object.matrixWorld)
            : ray.direction.clone().negate();
        if (shot.normal.dot(ray.direction) > 0) shot.normal.negate();
    }
    for (const monster of rebarMonsters) {
        if (!monster.parent) continue;
        const p = monster.position;
        monster.userData.head.localToWorld(headPoint.set(0, .06, 0));
        const along = headPoint.sub(ray.origin).dot(ray.direction);
        const missed = headPoint.lengthSq() - along * along;
        if (along > 0 && missed < .27 ** 2) {
            const distance = along - Math.sqrt(.27 ** 2 - missed);
            if (distance < shot.distance) Object.assign(shot, { distance, monster, head: true });
        }
        aimBounds.min.set(p.x - bodyRadius, p.y + .07, p.z - bodyRadius);
        aimBounds.max.set(p.x + bodyRadius, p.y + 2.2, p.z + bodyRadius);
        if (!ray.intersectBox(aimBounds, aimPoint)) continue;
        const distance = ray.origin.distanceTo(aimPoint);
        // A head hit stands even when the body box starts slightly nearer.
        if (distance < shot.distance && !(shot.monster === monster && shot.head)) {
            Object.assign(shot, { distance, monster, head: false });
        }
    }
    return Net.meet(ray, shot);
}

function showHitMarker(head) {
    const marker = document.getElementById('hit-marker');
    marker.style.color = head ? '#ff8b61' : '#fff3cf';
    marker.animate([
        { opacity: 1, transform: `rotate(45deg) scale(${head ? 1.5 : 1.15})` },
        { opacity: 0, transform: 'rotate(45deg) scale(.85)' }
    ], head ? 340 : 230);
}

// Soft particles: impact dust and sparks in the world, muzzle smoke in the viewmodel.
const puffs = { list: [], texture: null };
function spawnPuff(parent, position, velocity, size, life, color, glow = false, opacity = .5) {
    if (!puffs.texture) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(.45, 'rgba(255,255,255,.4)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 64, 64);
        puffs.texture = new THREE.CanvasTexture(canvas);
    }
    let sprite = puffs.list.find(item => !item.visible);
    if (!sprite) {
        if (puffs.list.length >= 40) return;
        sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffs.texture, transparent: true, depthWrite: false }));
        puffs.list.push(sprite);
    }
    parent.add(sprite);
    sprite.material.color.setHex(color);
    sprite.material.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
    sprite.position.copy(position);
    sprite.visible = true;
    Object.assign(sprite.userData, { velocity: velocity.clone(), size, life, age: 0, glow, opacity });
    sprite.scale.setScalar(size);
    sprite.material.opacity = opacity;
}

function animatePuffs(dt) {
    for (const sprite of puffs.list) {
        if (!sprite.visible) continue;
        const data = sprite.userData;
        data.age += dt;
        const k = data.age / data.life;
        if (k >= 1) { sprite.visible = false; continue; }
        if (data.glow) data.velocity.y -= 6 * dt;
        else data.velocity.multiplyScalar(Math.exp(-dt * 3.5));
        sprite.position.addScaledVector(data.velocity, dt);
        sprite.scale.setScalar(data.size * (data.glow ? 1 - .5 * k : 1 + 2.4 * k));
        sprite.material.opacity = data.opacity * (1 - k);
    }
}

function showImpact(point, normal, metal, most = 9) {
    const away = new THREE.Vector3();
    const count = Math.min(most, metal ? 9 : 4);
    for (let i = 0; i < count; i++) {
        away.set(Math.random() - .5, Math.random() - .35, Math.random() - .5)
            .multiplyScalar(metal ? 3.6 : .5).addScaledVector(normal, metal ? 1.6 : .55);
        if (metal) spawnPuff(scene, point, away, .035, .18 + Math.random() * .22, 0xffb45a, true, 1);
        else spawnPuff(scene, point, away, .07 + Math.random() * .05, .4 + Math.random() * .35, inPoolrooms() ? 0xdde6e2 : 0xb8a97c, false, .42);
    }
}

function showSplash(point) {
    const away = new THREE.Vector3();
    for (let i = 0; i < 9; i++) {
        away.set(Math.random() - .5, 1.6 + Math.random() * 1.8, Math.random() - .5);
        spawnPuff(scene, point, away, .05 + Math.random() * .07, .28 + Math.random() * .3, 0xdff5f2, false, .55);
    }
    poolrooms.world.ripple(point.x, point.z, 1.5);
    if (Net.splash(point)) return;
    soundEngine.playPoolStep(.6, true);
}

// Returns true when the weapon may fire this instant. While sprinting the
// weapon comes up first and the queued shot follows.
function weaponUp(type) {
    if (!arms.ready(type)) return false;
    if (arms.state.sprint > .22) {
        motionRig.readyUntil = state.elapsedSeconds + .9;
        motionRig.shotQueuedUntil = state.elapsedSeconds + .35;
        return false;
    }
    motionRig.readyUntil = state.elapsedSeconds + .45;
    return true;
}

function handsOccupied() {
    return state.menuOpen || state.doorCinematic || state.fall || state.watchInspect || state.zooming || motionRig.sip > 0;
}

function firePlayerTaser() {
    if (handsOccupied()) return;
    const item = state.inventory[state.selectedSlot];
    if (!item || item.type !== 'taser') {
        showToast('SELECT A TASER SLOT');
        return;
    }
    if (item.rechargeAt > state.elapsedSeconds) {
        showToast(`TASER CHARGING // ${Math.ceil(item.rechargeAt - state.elapsedSeconds)}s`);
        speakPlayerLine('empty');
        return;
    }
    if (!weaponUp('taser')) return;
    item.rechargeAt = state.elapsedSeconds + (state.adminInstantRecharge ? 0 : 60);
    // Give the thin rebar a continuous target through the gaps between rods.
    const ray = weaponRay(0);
    const shot = traceShot(ray, 28, .41);
    const hitMonster = shot.monster;
    showDischarge(ray,shot.distance,!!hitMonster || !!shot.player);
    Net.shot('taser', ray, shot);
    arms.fire();
    soundEngine.playCue('zap');
    document.getElementById('reticle').animate([
        { boxShadow: '0 0 0 6px #aceeff, 0 0 22px 12px #65beff99' },
        { boxShadow: '0 0 0 14px transparent' }
    ], 235);
    if (hitMonster) {
        hitMonster.userData.stunnedUntil = Math.max(hitMonster.userData.stunnedUntil || 0, state.elapsedSeconds + 5.5);
        state.stats.stuns++;
        checkMilestones();
        hitMonster.userData.recoveryVoicePending = true;
        hitMonster.userData.pendingSpeech = null;
        hitMonster.userData.jumpRequested = false;
        Net.reportHit(hitMonster, { stun: 5.5 });
        soundEngine.playRebarSound(hitMonster,'stun');
        showHitMarker(false);
        showToast('DIRECT HIT // TARGET STUNNED');
        speakPlayerLine('stun');
    } else if (shot.player) {
        showHitMarker(false);
        Net.hitPlayer(shot, 'taser');
    } else {
        showToast('TASER FIRED // NO CONTACT');
    }
    updateSurvivalHud();
}

function fireSelectedWeapon() {
    if (inGame()) return throwPebble();
    const item = state.inventory[state.selectedSlot];
    if (isGun(item?.type)) return fireGun();
    return firePlayerTaser();
}

function startReload(item) {
    if (!isGun(item?.type) || item.reloadUntil || handsOccupied()) return;
    if (item.ammo >= item.magSize) { showToast('MAGAZINE FULL'); return; }
    // Spare rounds are only counted in the zombies game.
    if (item.spare <= 0) { showToast('NO SPARE ROUNDS // V TO STRIKE'); return; }
    if (!arms.ready(item.type)) return;
    item.reloadEmpty = item.ammo <= 0;
    // The pump is brought home first.
    if (GUNS[item.type].pellets && state.elapsedSeconds < item.nextShotAt - .16) { item.autoReloadAt = item.nextShotAt - .15; return; }
    item.reloadCount = Math.min(item.magSize - item.ammo, item.spare ?? Infinity);
    item.reloadDuration = FieldArms.plan(item.type, item.reloadEmpty, item.reloadCount).duration;
    item.reloadStart = state.elapsedSeconds;
    item.reloadUntil = state.elapsedSeconds + item.reloadDuration;
    item.reloadStage = 0;
    item.autoReloadAt = 0;
    updateSurvivalHud();
}

// A shot while shells are being loaded: the one in the hand goes in, then the gun comes up and fires.
function stopLoading(item) {
    const plan = FieldArms.plan(item.type, item.reloadEmpty, item.reloadCount), time = state.elapsedSeconds - item.reloadStart;
    if (!plan.shells) return;
    motionRig.fireAfterLoading = true;
    if (time > plan.loaded) return;
    const { index, turn } = FieldArms.shellAt(plan, time);
    item.reloadCount = Math.min(item.reloadCount, index + (turn < .8 ? 1 : 2));
    item.reloadDuration = FieldArms.plan(item.type, item.reloadEmpty, item.reloadCount).duration;
    item.reloadUntil = item.reloadStart + item.reloadDuration;
}

// Plays each step of the reload and loads the rounds when the magazine or the shell is in.
function advanceReload(item) {
    const gun = GUNS[item.type], plan = FieldArms.plan(item.type, item.reloadEmpty, item.reloadCount);
    const time = state.elapsedSeconds - item.reloadStart;
    const passed = (at) => item.reloadStage < at && time >= at;
    let seated = false;
    if (plan.shells) {
        for (const at of plan.seats) {
            if (!passed(at)) continue;
            seated = true;
            item.ammo = Math.min(item.magSize, item.ammo + 1);
            if (item.spare > 0) item.spare--;
        }
        if (seated) soundEngine.playCue(gun.in);
        if (plan.pumpBack && passed(plan.pumpBack - .10)) soundEngine.playCue(gun.pumpBack);
        if (plan.pumpHome && passed(plan.pumpHome - .06)) soundEngine.playCue(gun.pumpHome);
    } else {
        if (passed(plan.release)) soundEngine.playCue(gun.out);
        seated = passed(plan.seat);
        if (seated) {
            soundEngine.playCue(gun.in);
            const more = Math.min(item.magSize - item.ammo, item.spare ?? Infinity);
            item.ammo += more;
            if (item.spare) item.spare -= more;
        }
        if (plan.letGo && passed(plan.letGo)) soundEngine.playCue(gun.home);
    }
    item.reloadStage = time;
    if (time < plan.duration) return seated;
    item.reloadUntil = 0;
    if (motionRig.fireAfterLoading) motionRig.shotQueuedUntil = state.elapsedSeconds + .25;
    motionRig.fireAfterLoading = false;
    return true;
}

// Rebar takes a beating: body shots stagger it briefly, head shots longer,
// and enough damage puts it down for a few seconds.
function hitCreature(monster, shot, ray, point) {
    const data = monster.userData, now = state.elapsedSeconds, gun = GUNS[shot.gun] || GUNS.pistol;
    if (now - (data.lastShotAt ?? -Infinity) > 12) data.integrity = 100;
    data.lastShotAt = now;
    data.integrity -= shot.damage ?? (shot.head ? gun.head : gun.body);
    data.provoked = true;
    data.lastSeen.copy(state.pos);
    data.kicks.headX += (shot.head ? -2.4 : -.5) * gun.shove;
    data.kicks.torsoX -= .5 * gun.shove;
    data.kicks.torsoY += (Math.random() - .5) * 1.8 * gun.shove;
    // Net.acting: someone else's shot, reported to the game that moves the creature.
    if (!Net.acting) {
        showImpact(point, ray.direction.clone().negate(), true);
        showHitMarker(shot.head);
        soundEngine.playCue('pistolHit');
        state.stats.pistolHits = (state.stats.pistolHits || 0) + 1;
        checkMilestones();
        if (Net.reportHit(monster, { c: shot.gun, head: shot.head, n: shot.pellets, h: shot.heads, f: shot.force, x: ray.direction.x, z: ray.direction.z })) return;
    }

    const down = data.integrity <= 0;
    if (!down && !shot.head && now < (data.staggerReadyAt || 0)) return;
    const stun = down ? 8 : shot.head ? 2 : 1.1;
    data.stunnedUntil = Math.max(data.stunnedUntil || 0, now + stun);
    data.staggerReadyAt = data.stunnedUntil + .5;
    data.recoveryVoicePending = true;
    data.pendingSpeech = null;
    data.jumpRequested = false;
    soundEngine.playRebarSound(monster, 'stun');
    if (down) {
        data.integrity = 100;
        data.downAt = now;
        data.downUntil = data.stunnedUntil;
        Net.downed(() => {
            showToast('TARGET DOWN // MOVE');
            speakPlayerLine('stun');
        });
    }
    // Drive it back, but never through a wall.
    const length = Math.hypot(ray.direction.x, ray.direction.z) || 1;
    for (let step = 0; step < 4; step++) {
        const x = monster.position.x + ray.direction.x / length * .11;
        const z = monster.position.z + ray.direction.z / length * .11;
        if (state.colliders.some(b => b !== data.bodyCollider && b.enabled !== false && (b.isWall || b.isDoorCollider) &&
            x > b.minX - .3 && x < b.maxX + .3 && z > b.minZ - .3 && z < b.maxZ + .3)) break;
        monster.position.x = x;
        monster.position.z = z;
    }
}

const pelletForce = ({ fade: [near, far, least] }, distance) => 1 - (1 - least) * THREE.MathUtils.clamp((distance - near) / (far - near), 0, 1);
// Traces every pellet and adds up what each target took. The one that counts most goes first.
function pelletsOf(gun) {
    const all = [], spread = gunSpread(gun);
    for (let i = 0; i < gun.pellets; i++) {
        const ray = weaponRay(spread), way = ray.direction.clone(), one = traceShot(ray, 40);
        all.push(Object.assign(one, { way, point: ray.at(one.distance, new THREE.Vector3()) }));
    }
    const sums = new Map();
    for (const one of all) {
        const target = one.monster || one.player || one.zombie;
        if (!target) continue;
        const sum = sums.get(target) || { pellets: 0, heads: 0, damage: 0 };
        sum.pellets++;
        if (one.head) sum.heads++;
        sum.force = pelletForce(gun, one.distance);
        sum.damage += (one.head ? gun.head : gun.body) * sum.force;
        sums.set(target, sum);
    }
    // A blast counts as a hit to the head when a third of what struck went there.
    for (const one of all) {
        const sum = sums.get(one.monster || one.player || one.zombie);
        if (sum) Object.assign(one, sum, { head: sum.heads * 3 >= sum.pellets });
    }
    const worth = one => one.player ? 3 : one.monster || one.zombie ? 2 : one.water ? 1 : 0;
    all.sort((a, b) => worth(b) - worth(a));
    const ray = interactionRaycaster.ray;
    ray.direction.copy(all[0].way);
    return { ray, shot: all[0], others: all.slice(1) };
}

// Sounds of the pump, and the hull it throws out, at the moments the hands reach them.
function workPump() {
    const work = motionRig.pump;
    if (!work) return;
    if (arms.state.item !== work.type || state.fall) { motionRig.pump = null; return; }
    const gun = GUNS[work.type], [start, back, , home] = FieldArms.items[work.type].gun.pump, age = state.elapsedSeconds - work.from;
    if (work.stage === 0 && age >= start + .02) { work.stage = 1; soundEngine.playCue(gun.pumpBack); }
    if (work.stage === 1 && age >= back - .02) { work.stage = 2; ejectCasing(gun, gunMounts[work.type]); }
    if (work.stage === 2 && age >= home - .06) { motionRig.pump = null; soundEngine.playCue(gun.pumpHome); }
}

function fireGun() {
    if (handsOccupied()) return;
    const item = state.inventory[state.selectedSlot];
    if (!isGun(item?.type)) return;
    const gun = GUNS[item.type], mount = gunMounts[item.type];
    const now = state.elapsedSeconds;
    if (item.reloadUntil) return stopLoading(item);
    if (now < (item.nextShotAt || 0)) {
        // Remember a click made just before the action has cycled.
        if (item.nextShotAt - now < .12) motionRig.shotQueuedUntil = item.nextShotAt + .08;
        return;
    }
    if (item.ammo <= 0) {
        soundEngine.playCue('empty');
        item.nextShotAt = now + .2;
        startReload(item);
        return;
    }
    if (!weaponUp(item.type)) return;
    motionRig.shotQueuedUntil = 0;
    const { ray, shot, others } = gun.pellets ? pelletsOf(gun) : { ray: weaponRay(gunSpread(gun)), others: [] };
    const lead = shot || traceShot(ray, 40);
    lead.gun = item.type;
    const hitPoint = ray.at(lead.distance, new THREE.Vector3());

    item.ammo--;
    // Held down, the next round counts from when this one was due, so the rate does not depend on the frame rate.
    item.nextShotAt = (gun.auto && now - item.nextShotAt < .035 ? item.nextShotAt : now) + gun.gap;
    if (item.ammo <= 0) item.autoReloadAt = now + Math.max(.5, gun.gap);
    soundEngine.playCue(gun.shot);
    arms.fire();
    motionRig.flash = .055;
    motionRig.punchV += gun.punch * (1 - .4 * arms.state.aim);
    motionRig.bloom = Math.min(1, motionRig.bloom + gun.bloom);
    state.pitch = Math.min(1.35, state.pitch + gun.climb);
    state.yaw += (Math.random() - .5) * gun.drift;
    if (gun.pumpBack) motionRig.pump = { type: item.type, from: now, stage: 0 };
    else ejectCasing(gun, mount);
    const muzzle = mount.userData.muzzle.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < gun.smoke; i++) {
        spawnPuff(viewScene, muzzle, new THREE.Vector3((Math.random() - .5) * .12, .05 + Math.random() * .08, -.35 + i * .1),
            .022 + Math.random() * .014, .35 + Math.random() * .3, 0xcfc8b4, false, .2);
    }

    const marks = (one) => one.door || one.water || one.float || one.monster || one.player || one.zombie ? null : one.normal;
    showBulletTracer(hitPoint, !!(lead.monster || lead.player || lead.zombie), marks(lead), others.map(one => one.point));
    Net.shot(item.type, ray, lead, hitPoint, others.map(one => [one.point, marks(one)]));
    emitPlayerNoise(gun.noise, true);
    if (lead.monster) hitCreature(lead.monster, lead, ray, hitPoint);
    else if (lead.zombie) Rounds.hit(lead, item.type, ray.direction.clone(), hitPoint);
    else if (lead.player) { showHitMarker(lead.head); Net.hitPlayer(lead, item.type); }
    else if (lead.water) showSplash(hitPoint);
    else if (lead.normal) showImpact(hitPoint, lead.normal, !!lead.metal);
    if (lead.float) poolrooms.world.strike(lead.float, ray.direction);
    // The other pellets leave their marks. Whoever else was hit is hurt by those that reached them.
    const met = new Set([lead.monster || lead.player || lead.zombie]);
    for (const one of others) {
        if (marks(one)) spawnBulletDecal(one.point, one.normal);
        if (one.normal && !one.water) showImpact(one.point, one.normal, !!one.metal, 2);
        const target = one.monster || one.player || one.zombie;
        if (!target || met.has(target)) continue;
        met.add(target);
        one.gun = item.type;
        if (one.zombie) Rounds.hit(one, item.type, one.way, one.point);
        else if (one.monster) hitCreature(target, one, { direction: one.way }, one.point);
        else Net.hitPlayer(one, item.type);
    }
    updateSurvivalHud();
}

function syncUIState() {
    document.body.classList.toggle('crt-active', state.crtEnabled);
    document.body.classList.toggle('zooming', state.zooming);

    const pillCrt = document.getElementById('pill-crt');
    const pillTorch = document.getElementById('pill-torch');
    const pillAudio = document.getElementById('pill-audio');
    const pillMic = document.getElementById('pill-mic');
    const pillGramophone = document.getElementById('pill-gramophone');
    if (pillCrt) pillCrt.textContent = `CRT: ${state.crtEnabled ? 'ON' : 'OFF'}`;
    if (pillTorch) pillTorch.hidden = !state.flashlightOn;
    if (pillTorch) pillTorch.textContent = `TORCH: ${state.flashlightOn ? 'ON' : 'OFF'}`;
    if (pillAudio) pillAudio.textContent = `60HZ: ${soundEngine.muted ? 'MUTED' : 'ON'}`;
    if (pillMic) pillMic.textContent = `CAM MIC: ${soundEngine.micEnabled ? 'ON' : 'OFF'}`;
    if (pillGramophone) {
        const currentTrack = gramophoneTracks[soundEngine.gramophoneTrackIndex];
        pillGramophone.textContent = soundEngine.muted
            ? 'GRAMO: MUTED'
            : `GRAMO: ${currentTrack ? currentTrack.title.toUpperCase() : (soundEngine.gramophoneStarted ? 'STARTING' : 'READY')}`;
    }

    const menuCrtBtn = document.getElementById('menu-toggle-crt');
    const menuCrtVal = document.getElementById('menu-crt-val');
    if (menuCrtBtn) menuCrtBtn.classList.toggle('is-on', state.crtEnabled);
    if (menuCrtVal) menuCrtVal.textContent = state.crtEnabled ? 'ENABLED [C]' : 'DISABLED [C]';

    const menuTorchBtn = document.getElementById('menu-toggle-torch');
    const menuTorchVal = document.getElementById('menu-torch-val');
    if (menuTorchBtn) menuTorchBtn.classList.toggle('is-on', state.flashlightOn);
    if (menuTorchVal) menuTorchVal.textContent = state.flashlightOn ? 'ON [F]' : 'OFF [F]';

    const menuAudioBtn = document.getElementById('menu-toggle-audio');
    const menuAudioVal = document.getElementById('menu-audio-val');
    if (menuAudioBtn) menuAudioBtn.classList.toggle('is-on', !soundEngine.muted);
    if (menuAudioVal) menuAudioVal.textContent = soundEngine.muted ? 'MUTED [M]' : 'ACTIVE [M]';

    const menuMicBtn = document.getElementById('menu-toggle-mic');
    const menuMicVal = document.getElementById('menu-mic-val');
    if (menuMicBtn) menuMicBtn.classList.toggle('is-on', soundEngine.micEnabled);
    if (menuMicVal) menuMicVal.textContent = 'LOCKED ON';

    const touchCrt = document.getElementById('btn-touch-crt');
    const touchTorch = document.getElementById('btn-touch-torch');
    const touchZoom = document.getElementById('btn-touch-zoom');
    if (touchCrt) touchCrt.classList.toggle('active', state.crtEnabled);
    if (touchTorch) touchTorch.classList.toggle('active', state.flashlightOn);
    if (touchZoom) touchZoom.classList.toggle('active', state.zooming);
    document.getElementById('btn-touch-aim')?.classList.toggle('active', state.aimHeld);
}

function mouseCaptureFailed() {
    if (state.menuOpen || document.pointerLockElement) return;
    showToast('MOUSE FREE // CLICK VIEW TO CAPTURE');
}

function captureMouse() {
    if (state.menuOpen || !renderer || document.pointerLockElement) return;
    const canvas = renderer.domElement;
    if (!canvas.requestPointerLock) {
        showToast('MOUSE CAPTURE UNAVAILABLE // C TO FIRE');
        return;
    }
    try {
        canvas.requestPointerLock()?.catch(mouseCaptureFailed);
    } catch {
        mouseCaptureFailed();
    }
}

// With others in the same place the menu does not stop the world.
const paused = () => state.menuOpen && !Net.live;
const typing = event => event.target instanceof HTMLInputElement && event.target.type === 'text';

function setMenuOpen(open, mouseInput = window.matchMedia('(any-pointer: fine)').matches) {
    state.menuOpen = open;
    Net.menu(open);
    document.body.classList.toggle('in-menu', open);
    if (open) {
        // Hide first-person viewmodels immediately so the menu never paints over a visible arm/gun
        // before the next animation frame; closing resumes them through updateArms().
        if (arms) arms.root.visible = false;
        setTapeIndexOpen(false);
        setFieldLogOpen(false);
        setAdminPanelOpen(false, false);
        endDoorCinematic();
        clearPlayerInput();
        stopPlayerDialogue();
        resetBreathing();
        soundEngine.stopRebarAudio();
    } else if (mouseInput) captureMouse();
    if (open) {
        releaseInteractionHold();
    }
    const overlay = document.getElementById('menu-overlay');
    if (overlay) {
        overlay.classList.toggle('hidden', !open);
    }
    if (open) {
        saveRun(true);
        Menu.show('main');
    }
    if (open && document.pointerLockElement) {
        try { document.exitPointerLock(); } catch (e) {}
    }
}

// =========================================================================
// 3. WEB AUDIO SYNTHESIZER (60HZ HUM, FLICKER BUZZ & CARPET STEPS)
// =========================================================================
const gramophoneTracks = [
    { title: '12th Street Rag', file: '12th_street_rag.mp3' },
    { title: 'A Classical Spasm', file: 'classical_spasm.mp3' },
    { title: 'A Rag-Time Episode', file: 'rag_time_episode.mp3' },
    { title: 'Alamo Rag', file: 'alamo_rag.mp3' },
    { title: 'Another Rag', file: 'another_rag.mp3' },
    { title: 'Any Rags?', file: 'any_rags.mp3' },
    { title: 'Apple Blossoms', file: 'apple_blossoms.mp3' },
    { title: 'At the Jazz Band Ball', file: 'jazz_band_ball.mp3' },
    { title: 'Avalon', file: 'avalon.mp3' },
    { title: 'Chicken Walk', file: 'chicken_walk.mp3' },
    { title: "Ching-a-Ling's Jazz Bazaar", file: 'ching_a_lings_jazz_bazaar.mp3' },
    { title: 'Desecration Rag', file: 'desecration_rag.mp3' },
    { title: 'Dixieland Jass Band One-Step', file: 'dixieland_one_step.mp3' },
    { title: 'Hungarian Rag', file: 'hungarian_rag.mp3' },
    { title: 'Jazz Me Blues', file: 'jazz_me_blues.mp3' }
];
const ambientTrackFiles = [
    'Abandoned Office.mp3', 'Between Elevators.mp3', 'Camera Room.mp3',
    'Dreamcore Hallway.mp3', 'Empty Mall.mp3', 'Endless Corridors.mp3',
    'Flickering Lights.mp3', 'Infinite Stairs.mp3', 'Parking Garage.mp3',
    'Uncanny Silence.mp3'
];

const soundEngine = {
    ctx: null,
    humGain: null,
    buzzGain: null,
    masterGain: null,
    zoomGain: null,
    zoomStopTimer: null,
    zoomPlaybackId: 0,
    fileAudioFallback: false,
    gramophoneAudio: null,
    gramophonePanner: null,
    gramophoneGain: null,
    ambientAudio: null,
    ambientGain: null,
    tonearmAudio: null,
    tonearmTimer: null,
    gramophoneTrackIndex: -1,
    gramophoneStarted: false,
    gramophoneRequested: false,
    micDryGain: null,
    micWetGain: null,
    micEnabled: true,
    zoomAudio: null,
    micTextureAudio: null,
    footstepPanner: null,
    footstepGain: null,
    footstepSource: null,
    footstepBuffers: {},
    footstepPlaying: false,
    footstepPending: false,
    footstepVariant: 0,
    footstepSide: -0.11,
    footstepBag: [],
    footstepLastKey: '',
    footstepFoot: false,
    footstepPendingSprint: false,
    muted: false,
    initialized: false,

    init() {
        if (this.initialized) {
            if (this.ctx && this.ctx.state === 'suspended') {
                this.ctx.resume().catch(() => {});
            }
            return;
        }
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            this.ctx = new AudioCtx();
            // MediaElementAudioSourceNode is muted by browsers for file:// URLs.
            // Keep local MP3s on native HTMLAudio playback when opened from disk.
            this.fileAudioFallback = window.location.protocol === 'file:';

            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = this.muted ? 0 : options.volume / 100;
            this.micDryGain = this.ctx.createGain();
            this.micWetGain = this.ctx.createGain();
            this.micDryGain.gain.value = this.micEnabled ? 0 : 1;
            this.micWetGain.gain.value = this.micEnabled ? 1.1 : 0;
            this.masterGain.connect(this.micDryGain);
            this.micDryGain.connect(this.ctx.destination);

            // Small-camera mic: restricted bandwidth, scooped bass, nasal presence,
            // compressed dynamics, and a little preamp saturation.
            const micHighPass = this.ctx.createBiquadFilter();
            micHighPass.type = 'highpass';
            micHighPass.frequency.value = 220;
            micHighPass.Q.value = 0.72;
            const micLowShelf = this.ctx.createBiquadFilter();
            micLowShelf.type = 'lowshelf';
            micLowShelf.frequency.value = 360;
            micLowShelf.gain.value = -4.5;
            const micHighShelf = this.ctx.createBiquadFilter();
            micHighShelf.type = 'highshelf';
            micHighShelf.frequency.value = 2500;
            micHighShelf.gain.value = -5.5;
            const micLowPass = this.ctx.createBiquadFilter();
            micLowPass.type = 'lowpass';
            micLowPass.frequency.value = 3400;
            micLowPass.Q.value = 0.72;
            const micPresence = this.ctx.createBiquadFilter();
            micPresence.type = 'peaking';
            micPresence.frequency.value = 1350;
            micPresence.Q.value = 0.85;
            micPresence.gain.value = 4.0;
            const micDrive = this.ctx.createWaveShaper();
            const curve = new Float32Array(256);
            for (let i = 0; i < curve.length; i++) {
                const x = (i * 2) / (curve.length - 1) - 1;
                curve[i] = Math.tanh(x * 2.8) / Math.tanh(2.8);
            }
            micDrive.curve = curve;
            micDrive.oversample = '2x';
            const micCompressor = this.ctx.createDynamicsCompressor();
            micCompressor.threshold.value = -24;
            micCompressor.knee.value = 12;
            micCompressor.ratio.value = 3.5;
            micCompressor.attack.value = 0.006;
            micCompressor.release.value = 0.14;
            this.masterGain.connect(micHighPass);
            this.micInput = micHighPass;
            micHighPass.connect(micLowShelf);
            micLowShelf.connect(micHighShelf);
            micHighShelf.connect(micLowPass);
            micLowPass.connect(micPresence);
            micPresence.connect(micDrive);
            micDrive.connect(micCompressor);
            micCompressor.connect(this.micWetGain);
            this.micWetGain.connect(this.ctx.destination);

            this.zoomAudio = new Audio(new URL('sounds/zoom_in.mp3', document.baseURI).href);
            this.zoomAudio.preload = 'auto';
            this.zoomAudio.volume = this.fileAudioFallback ? options.volume / 100 : 1;
            // The camera reaches its 0.05-degree settle threshold in about 0.5 s.
            // Time-compress the motor recording to finish with that movement.
            this.zoomAudio.addEventListener('loadedmetadata', () => {
                if (Number.isFinite(this.zoomAudio.duration) && this.zoomAudio.duration > 0) {
                    this.zoomAudio.playbackRate = Math.min(4, this.zoomAudio.duration / 0.5);
                }
            });
            if (!this.fileAudioFallback) {
                this.zoomGain = this.ctx.createGain();
                this.zoomGain.gain.value = 1;
                this.ctx.createMediaElementSource(this.zoomAudio).connect(this.zoomGain);
                this.zoomGain.connect(this.masterGain);
            }
            this.micTextureAudio = new Audio(new URL('sounds/camcorder_mic_hiss.mp3', document.baseURI).href);
            this.micTextureAudio.preload = 'auto';
            this.micTextureAudio.loop = true;
            this.micTextureAudio.volume = .14 * (this.fileAudioFallback ? options.volume / 100 : 1);
            if (!this.fileAudioFallback) this.ctx.createMediaElementSource(this.micTextureAudio).connect(this.masterGain);

            // Embedded samples decode to AudioBuffers, so footsteps can be
            // placed at floor level and pass through the mic filter even on file://.
            this.footstepPanner = this.ctx.createPanner();
            this.footstepPanner.panningModel = 'HRTF';
            this.footstepPanner.distanceModel = 'inverse';
            this.footstepPanner.refDistance = 1.0;
            this.footstepPanner.maxDistance = 8;
            this.footstepPanner.rolloffFactor = 0.6;
            this.footstepGain = this.ctx.createGain();
            this.footstepGain.gain.value = 0.72;
            this.footstepPanner.connect(this.footstepGain);
            this.footstepGain.connect(this.masterGain);
            for (const [key, encoded] of Object.entries(window.__FOOTSTEP_AUDIO_B64 || {})) {
                const raw = atob(encoded);
                const bytes = new Uint8Array(raw.length);
                for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
                this.ctx.decodeAudioData(bytes.buffer).then(buffer => { this.footstepBuffers[key] = buffer; }).catch(() => {});
            }

            this.gramophoneAudio = new Audio();
            this.gramophoneAudio.preload = 'auto';
            this.gramophoneAudio.loop = false;
            this.gramophonePanner = this.ctx.createPanner();
            this.gramophonePanner.panningModel = 'HRTF';
            this.gramophonePanner.distanceModel = 'linear';
            this.gramophonePanner.refDistance = 1.5;
            this.gramophonePanner.maxDistance = 12;
            this.gramophonePanner.rolloffFactor = 2.0;
            this.gramophoneGain = this.ctx.createGain();
            this.gramophoneGain.gain.value = 0.42;
            if (!this.fileAudioFallback) {
                this.ctx.createMediaElementSource(this.gramophoneAudio).connect(this.gramophonePanner);
                this.gramophonePanner.connect(this.gramophoneGain);
                this.gramophoneGain.connect(this.masterGain);
            } else {
                this.gramophoneAudio.volume = 0;
            }
            this.gramophoneAudio.addEventListener('ended', () => this.changeGramophoneTrack());
            const tonearmFile = this.fileAudioFallback ? 'sounds/camcorder/tonearm_drop.mp3' : 'sounds/tonearm_drop.mp3';
            this.tonearmAudio = new Audio(new URL(tonearmFile, document.baseURI).href);
            this.tonearmAudio.preload = 'auto';
            if (!this.fileAudioFallback) this.ctx.createMediaElementSource(this.tonearmAudio).connect(this.gramophonePanner);
            else this.tonearmAudio.volume = 0;

            // Fluorescent tubes: a steady bed, and the fizz of one that is failing.
            this.loadEffects();
            this.humGain = this.ctx.createGain();
            this.humGain.gain.value = this.muted ? 0 : 0.032;
            this.humGain.connect(this.masterGain);
            this.playLoop('tubes', this.humGain, 7);
            const fizz = this.ctx.createBiquadFilter();
            fizz.type = 'highpass';
            fizz.frequency.value = 620;
            this.buzzGain = this.ctx.createGain();
            this.buzzGain.gain.value = 0;
            fizz.connect(this.buzzGain);
            this.buzzGain.connect(this.masterGain);
            this.playLoop('tubes', fizz, 9);

            this.initialized = true;
            this.loadRebarBuffers();
            this.setPlace(inPoolrooms() && !dryMatch(), inCourtyard());
        } catch (e) {}
    },

    setFlickerBuzz(level) {
        if (!this.initialized || !this.buzzGain || !this.ctx) return;
        const target = this.muted ? 0 : Math.min(0.035, Math.max(0, level * 0.032));
        this.buzzGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
    },

    playFootstep(sprinting = false) {
        Net.foot(sprinting, null);
        if (this.muted || !this.initialized || !this.ctx || !this.footstepPanner) return;
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        if (this.footstepPlaying) {
            this.footstepPending = true;
            this.footstepPendingSprint = sprinting;
            return;
        }
        // Shuffle-bag over the custom wet-carpet steps so consecutive
        // footfalls never repeat the same recording back to back.
        const customKeys = Object.keys(this.footstepBuffers).filter(key => /^footstep_\d+$/.test(key) && this.footstepBuffers[key]);
        let buffer, key;
        if (customKeys.length) {
            if (!this.footstepBag.length) {
                this.footstepBag = customKeys.slice();
                for (let i = this.footstepBag.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [this.footstepBag[i], this.footstepBag[j]] = [this.footstepBag[j], this.footstepBag[i]];
                }
                if (this.footstepBag.length > 1 && this.footstepBag[this.footstepBag.length - 1] === this.footstepLastKey) {
                    [this.footstepBag[0], this.footstepBag[this.footstepBag.length - 1]] = [this.footstepBag[this.footstepBag.length - 1], this.footstepBag[0]];
                }
            }
            key = this.footstepBag.pop();
            buffer = this.footstepBuffers[key];
        } else {
            const variant = this.footstepVariant;
            key = `footstep_${variant ? 'b' : 'a'}`;
            buffer = this.footstepBuffers[key];
            this.footstepVariant = 1 - variant;
        }
        if (!buffer) return;
        this.footstepLastKey = key;
        this.footstepPending = false;
        this.footstepFoot = !this.footstepFoot;
        this.footstepSide = this.footstepFoot ? 0.11 : -0.11;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = (sprinting ? 1.07 : 0.97) + Math.random() * 0.05;
        const stepGain = this.ctx.createGain();
        stepGain.gain.value = sprinting ? 1.22 : 0.98;
        source.connect(stepGain);
        stepGain.connect(this.footstepPanner);
        this.footstepSource = source;
        this.footstepPlaying = true;
        source.onended = () => {
            if (this.footstepSource === source) {
                this.footstepSource = null;
                this.footstepPlaying = false;
                if (this.footstepPending && !this.muted) this.playFootstep(this.footstepPendingSprint);
            }
            try { source.disconnect(); stepGain.disconnect(); } catch (e) {}
        };
        try {
            source.start();
        } catch (e) {
            this.footstepSource = null;
            this.footstepPlaying = false;
            this.footstepPending = false;
            this.footstepPendingSprint = false;
        }
    },

    // Synthesize two asymmetric steel impacts once. Each footfall reuses
    // the same samples and travels through the camera microphone chain.
    rebarBuffers: new Map(),
    rebarVoices: new Map(),
    nextRebarPositionUpdate: 0,

    loadRebarBuffers() {
        // Embedded MP3s can be decoded without fetching file:// URLs.
        // Keys like "step-1" are extra takes that group under "step".
        for (const [key,encoded] of Object.entries(window.rebarRecordings || {})) {
            const bytes = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
            const group = key.replace(/-\d+$/, '');
            this.ctx.decodeAudioData(bytes.buffer).then(buffer => {
                const takes = this.rebarBuffers.get(group) || [];
                takes.push({key, buffer});
                this.rebarBuffers.set(group, takes);
            }).catch(error => console.warn('Could not decode rebar sound',key,error));
        }
    },

    // Effects are finished recordings with several takes each ("splash-1", "splash-2").
    effects: new Map(),
    effectsLoaded: null,

    loadEffects() {
        const entries = Object.entries(window.effectRecordings || {}), ctx = this.ctx;
        const decode = async () => {
            for (let next; (next = entries.shift());) {
                const [key, encoded] = next, raw = atob(encoded), bytes = new Uint8Array(raw.length);
                for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
                try {
                    const buffer = await ctx.decodeAudioData(bytes.buffer), group = key.replace(/-\d+$/, '');
                    if (!this.effects.has(group)) this.effects.set(group, []);
                    this.effects.get(group).push(buffer);
                } catch (error) { console.warn('Could not decode effect', key, error); }
            }
        };
        this.effectsLoaded = Promise.all([decode(), decode(), decode(), decode()]);
    },

    // Plays one take, never the same twice in a row. With `from` it is heard from that place.
    playEffect(name, level = 1, { at = 0, from = null, side = 0, out = this.masterGain, bend = .035, rate = 1 } = {}) {
        const takes = this.effects.get(name);
        if (!takes || !this.ctx || !this.initialized || this.muted) return null;
        let pick = Math.floor(Math.random() * takes.length);
        if (takes.length > 1 && takes[pick] === takes.last) pick = (pick + 1) % takes.length;
        takes.last = takes[pick];
        const ctx = this.ctx, source = ctx.createBufferSource(), gain = ctx.createGain(), chain = [source, gain];
        source.buffer = takes[pick];
        source.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * bend);
        gain.gain.value = level;
        if (from) {
            // Air and corners take the highs first.
            const far = Math.hypot(from.x - state.pos.x, from.z - state.pos.z), dull = ctx.createBiquadFilter(), place = ctx.createPanner();
            dull.type = 'lowpass';
            dull.frequency.value = Math.max(1100, 17000 / (1 + (far / 11) ** 2));
            place.panningModel = 'HRTF';
            place.rolloffFactor = 0;
            const y = from.y ?? state.pos.y;
            if (place.positionX) {
                place.positionX.value = from.x; place.positionY.value = y; place.positionZ.value = from.z;
            } else place.setPosition(from.x, y, from.z);
            chain.push(dull, place);
        } else if (side && ctx.createStereoPanner) {
            const pan = ctx.createStereoPanner();
            pan.pan.value = side;
            chain.push(pan);
        }
        chain.push(out);
        chain.reduce((a, b) => (a.connect(b), b));
        source.onended = () => chain.slice(0, -1).forEach(node => node.disconnect());
        source.start(at ? ctx.currentTime + at : 0);
        return source;
    },

    // A bed without a seam: both ends of the file repeat the other one for a moment.
    playLoop(name, out, level = 1) {
        this.effectsLoaded.then(() => {
            const buffer = this.effects.get(name)?.[0];
            if (!buffer) return;
            const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
            source.buffer = buffer;
            source.loop = true;
            source.loopStart = .1;
            source.loopEnd = .1 + { lap: 14, rush: 9, wind: 11, tubes: 6 }[name];
            gain.gain.value = level;
            source.connect(gain); gain.connect(out);
            source.start(0, Math.random() * 5);
        });
    },

    stopRebarAudio() {
        for (const source of this.rebarVoices.keys()) source.stop();
        this.rebarVoices.clear();
        this.nextRebarPositionUpdate = 0;
    },

    updateRebarSoundPositions() {
        if (!this.rebarVoices.size || state.elapsedSeconds < this.nextRebarPositionUpdate) return;
        this.nextRebarPositionUpdate = state.elapsedSeconds + .10;
        for (const update of this.rebarVoices.values()) update?.();
    },

    // Returns whether it was played, here or for the other players.
    playRebarSound(creature, kind, variant = 0, take) {
        const ctx = this.ctx, takes = this.rebarBuffers.get(kind) || [];
        if (paused()) return false;
        // Pick a different take than last time for this creature and kind.
        const creatureData = creature.userData;
        const lastTakes = creatureData.lastRebarTake || (creatureData.lastRebarTake = {});
        let takeIndex = Math.floor(Math.random() * takes.length);
        if (takes.length > 1 && takeIndex === lastTakes[kind]) {
            takeIndex = (takeIndex + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
        }
        if (take !== undefined && takes.length) takeIndex = take % takes.length;
        const sent = Net.growl(creature, kind, variant, takeIndex);
        if (sent === 'elsewhere') return true;
        if (!ctx || !takes.length || !this.initialized || this.muted) return sent;
        const origin = creature.position.clone();
        const direction = new THREE.Vector3();
        const speaking = kind.startsWith('voice-');
        const height = speaking || kind === 'alert' || kind === 'creak' || kind === 'idle' ? 1.8 : .16;
        const range = speaking ? 21 : kind === 'alert' || kind === 'land' ? 27 : kind === 'creak' ? 17 : kind === 'idle' ? 20 : 23;
        if (origin.distanceToSquared(state.pos) > (range+2)**2 || this.rebarVoices.size >= 10) return sent;

        lastTakes[kind] = takeIndex;
        const buffer = takes[takeIndex].buffer;

        const source = ctx.createBufferSource(), gain = ctx.createGain();
        const filter = ctx.createBiquadFilter(), pan = ctx.createPanner();
        source.buffer = buffer;
        source.playbackRate.value = kind === 'idle' ? .94 + Math.random() * .12 : (variant ? 1.045 : .975) + Math.random() * .065;
        filter.type = 'lowpass';
        pan.panningModel = 'HRTF';
        pan.rolloffFactor = 0;
        gain.gain.value = 0;
        const ray = new THREE.Ray(state.pos,direction);
        const level = speaking ? .82 : { step:.36, land:.58, creak:.48, alert:.78, jump:.44, stun:.54, idle:.5 }[kind] ?? .5;
        function updateEmitter() {
            if (!creature.parent) {
                gain.gain.setTargetAtTime(0,ctx.currentTime,.03);
                return;
            }
            origin.copy(creature.position);
            origin.y += height;
            direction.copy(origin).sub(state.pos);
            const distance = direction.length();
            if (distance > .001) direction.divideScalar(distance);
            const muffled = distance > .001 && distance < range && blockedByWall(ray,distance);
            if (pan.positionX) {
                pan.positionX.value = origin.x;
                pan.positionY.value = origin.y;
                pan.positionZ.value = origin.z;
            } else {
                pan.setPosition(origin.x,origin.y,origin.z);
            }
            filter.frequency.value = muffled ? 490 : 4900 - Math.min(distance,range)*122;
            const falloff = Math.max(0,1-distance/range)**1.55;
            gain.gain.setTargetAtTime(level * (muffled ? .44 : 1) * falloff,ctx.currentTime,.01);
        }
        updateEmitter();
        source.connect(filter);
        filter.connect(pan);
        pan.connect(gain);
        gain.connect(this.masterGain);
        this.rebarVoices.set(source,speaking || kind === 'alert' || kind === 'idle' ? updateEmitter : null);
        source.onended = () => {
            this.rebarVoices.delete(source);
            source.disconnect();
            filter.disconnect();
            pan.disconnect();
            gain.disconnect();
        };
        source.start();
        return true;
    },

    // One noise loop feeds the draught rising from a hole and the rush of a fall.
    updateHoleAir(hole, near, falling) {
        if (!this.ctx || !this.initialized) return;
        if (!this.holeAir) {
            if (!near && !falling) return;
            const ctx = this.ctx, airBand = ctx.createBiquadFilter(), rushBand = ctx.createBiquadFilter();
            airBand.type = 'lowpass';
            airBand.frequency.value = 760;
            rushBand.type = 'bandpass';
            rushBand.Q.value = .3;
            const air = ctx.createGain(), rush = ctx.createGain(), panner = ctx.createPanner();
            air.gain.value = rush.gain.value = 0;
            panner.panningModel = 'HRTF';
            panner.distanceModel = 'linear';
            panner.refDistance = 1.5;
            panner.maxDistance = 16;
            airBand.connect(air); air.connect(panner); panner.connect(this.masterGain);
            rushBand.connect(rush); rush.connect(this.masterGain);
            this.playLoop('wind', airBand);
            this.playLoop('wind', rushBand, 2.4);
            this.holeAir = { air, rush, rushBand, panner };
        }
        const { air, rush, rushBand, panner } = this.holeAir, now = this.ctx.currentTime;
        if (hole && panner.positionX) {
            panner.positionX.value = hole.x;
            panner.positionY.value = -.4;
            panner.positionZ.value = hole.z;
        } else if (hole) panner.setPosition(hole.x, -.4, hole.z);
        air.gain.setTargetAtTime(near ? .34 + .1 * Math.sin(now * .9) : 0, now, .25);
        rush.gain.setTargetAtTime(falling * .55, now, falling ? .08 : .02);
        rushBand.frequency.setTargetAtTime(320 + falling * 1250, now, .08);
    },

    // The floor gives way somewhere, heard from the opening.
    playHoleOpening(hole) {
        const distance = Math.hypot(hole.x - state.pos.x, hole.z - state.pos.z);
        this.playEffect('hole', .75 * Math.max(.25, 1 - distance / 55), { from: { x: hole.x, y: 0, z: hole.z } });
    },

    // Levels that set the effects against each other; each is recorded equally loud.
    effectLevels: {
        splash: 1.5, dump: 2, gurgle: .5, under: 1.4, maelstrom: 2, slither: .8, tide: .9, seize: 1.5, retreat: .7,
        joint: .32, growl: 1.2, bite: 2.2, pry: .85, wrench: .8, burst: 1.9, land: .7, horn: .9, tip: .5,
        switch: .45, rap: .8, knock: .9, sash: .8, glass: 1.5, ring: 1.2, hook: .5, voice: 1.1, hinge: .6, latch: .7, slam: 1.6, rattle: .8,
        breaker: 1.2, overhead: .7, breath: .55, gone: .9, page: .4, chant: .45,
        drink: .35, milestone: .13, rewind: .3, hit: .7, zap: .5, magOut: .32, magIn: .4, slideForward: .45, pistolHit: .45,
        empty: .22, gunshot: 2.6, rifleShot: 2.3, rifleOut: .34, rifleIn: .42, boltHome: .48,
        shotgunShot: 3, shellIn: .42, pumpBack: .55, pumpHome: .6, hull: .16, casing: .12, tapeStop: .35, tapeResume: .3,
        zombieGroan: 1, zombieRun: 1.2, zombieAttack: 1.3, zombieDeath: 1.1, flesh: .7, swing: .5, plank: 1, hammer: .8, shutter: 1.1, buy: .5, deny: .5,
        rebuild: .7, roundStart: .95, roundEnd: .8, powerDrop: .7, powerUp: .8
    },

    // Slides, drains, the attractions, and everything behind the windows.
    playPoolCue(kind, strength = 1, from = null) {
        if (!from) Net.cue(kind, strength);
        if (!this.ctx) return;
        const wet = ['splash', 'dump', 'gurgle', 'under', 'maelstrom', 'slither', 'tide'].includes(kind);
        if (from && kind === 'overhead') from = { ...from, y: state.pos.y + 3 };
        this.playEffect(kind, this.effectLevels[kind] * strength, { from, out: wet ? this.waterBus() : this.masterGain });
    },

    // The recording holds no sound between the cut and the resume.
    setTapeSilence(silent) {
        if (this.tapeSilent === silent) return;
        this.tapeSilent = silent;
        for (const audio of [this.ambientAudio, this.gramophoneAudio, this.tonearmAudio, this.micTextureAudio]) {
            if (audio) audio.muted = silent;
        }
        if (this.masterGain) this.masterGain.gain.setTargetAtTime(silent || this.muted ? 0 : options.volume / 100, this.ctx.currentTime, .015);
        if (this.hall) this.hall.gain.gain.setTargetAtTime(this.pool && !silent ? this.echo : 0, this.ctx.currentTime, .015);
    },

    // Tiled halls ring: everything on the master bus also feeds a long reverb there.
    // Dry ones have neither water nor drips.
    setPlace(pool, dry = false) {
        this.pool = pool;
        this.dry = dry;
        this.echo = .55;
        if (this.ambientAudio && this.fileAudioFallback) this.ambientAudio.volume = pool ? 0 : .14 * options.volume / 100;
        if (!this.ctx || !this.initialized) return;
        const ctx = this.ctx, now = ctx.currentTime;
        this.humGain.gain.setTargetAtTime(dry ? .008 : pool ? .004 : .032, now, .1);
        this.ambientGain?.gain.setTargetAtTime(pool ? 0 : .15, now, .1);
        if (pool && !this.hall) {
            const room = ctx.createConvolver(), gain = ctx.createGain();
            this.effectsLoaded.then(() => { room.buffer = this.effects.get('hall')?.[0] || null; });
            gain.gain.value = 0;
            room.connect(gain); gain.connect(this.micInput);
            // Water moving against the tiles, and falling or running water nearby.
            const lap = ctx.createGain(), rush = ctx.createGain();
            lap.gain.value = rush.gain.value = 0;
            lap.connect(this.waterBus()); rush.connect(this.waterBus());
            this.playLoop('lap', lap);
            this.playLoop('rush', rush);
            this.hall = { room, gain, lap, rush, dripAt: 0 };
        }
        if (!this.hall) return;
        const { room, gain, lap, rush } = this.hall;
        if (!pool) rush.gain.setTargetAtTime(0, now, .1);
        this.masterGain[pool ? 'connect' : 'disconnect'](room);
        gain.gain.setTargetAtTime(pool && !this.tapeSilent ? .55 : 0, now, .03);
        lap.gain.setTargetAtTime(pool && !dry ? .3 : 0, now, .2);
    },

    // Everything wet runs through one fader, so that it can be set apart from the rest.
    waterBus() {
        if (!this.waterGain) {
            this.waterGain = this.ctx.createGain();
            this.waterGain.gain.value = options.water / 100;
            this.waterGain.connect(this.masterGain);
        }
        return this.waterGain;
    },

    setWaterLevel() {
        if (this.waterGain) this.waterGain.gain.setTargetAtTime(options.water / 100, this.ctx.currentTime, .04);
    },

    // How much the place rings: a tiled hall or the open court, less in a furnished corridor.
    setEcho(amount) {
        if (this.echo === amount) return;
        this.echo = amount;
        if (this.hall && this.pool && !this.tapeSilent) this.hall.gain.gain.setTargetAtTime(amount, this.ctx.currentTime, .15);
    },

    // 0 silent, 1 right under a waterfall.
    setRush(level) {
        if (this.hall && this.ctx) this.hall.rush.gain.setTargetAtTime(this.pool ? level * .55 : 0, this.ctx.currentTime, .12);
    },

    // Single drops falling somewhere out in the halls.
    updateDrips() {
        if (!this.pool || this.dry || !this.hall || !this.ctx || this.muted) return;
        const ctx = this.ctx, now = ctx.currentTime;
        if (now < this.hall.dripAt) return;
        const first = !this.hall.dripAt;
        this.hall.dripAt = now + 1.1 + Math.random() * 5;
        if (!first) this.playEffect('drop', .12 + Math.random() * .22, { side: Math.random() * 1.6 - .8, bend: .14, out: this.waterBus() });
    },

    // One falling drop, as heard in the steps through water.
    playDrop(at, pitch, level, side = 0) {
        const ctx = this.ctx, tone = ctx.createOscillator(), gain = ctx.createGain();
        tone.frequency.setValueAtTime(pitch, at);
        tone.frequency.exponentialRampToValueAtTime(pitch * 2.1, at + .055);
        gain.gain.setValueAtTime(.0001, at);
        gain.gain.exponentialRampToValueAtTime(level, at + .008);
        gain.gain.exponentialRampToValueAtTime(.0001, at + .09);
        const out = this.dry ? this.masterGain : this.waterBus();
        tone.connect(gain);
        if (ctx.createStereoPanner) {
            const pan = ctx.createStereoPanner();
            pan.pan.value = side;
            gain.connect(pan); pan.connect(out);
        } else gain.connect(out);
        tone.start(at); tone.stop(at + .1);
    },

    // A bare slap on wet tile, or a leg pushing through water.
    playPoolStep(depth, sprinting, place = null) {
        if (!place) Net.foot(sprinting, depth);
        if (!this.ctx || !this.initialized || this.muted) return;
        const ctx = this.ctx, now = ctx.currentTime, wading = depth > 0;
        const length = Math.floor(ctx.sampleRate * (wading ? .42 : .075));
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate), data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
            const k = i / length;
            data[i] = (Math.random() * 2 - 1) * (wading ? Math.sin(Math.PI * Math.min(1, k * 2.6 + .12)) ** 2 * .6 + (1 - k) ** 2 * .5 : (1 - k) ** 4);
        }
        const noise = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain();
        noise.buffer = buffer;
        noise.playbackRate.value = .9 + Math.random() * .2;
        band.type = 'bandpass';
        band.Q.value = wading ? .7 : .9;
        const tone = wading ? 900 - 380 * Math.min(1, depth) : 640;
        band.frequency.setValueAtTime(tone * (sprinting ? 1.25 : 1), now);
        band.frequency.exponentialRampToValueAtTime(tone * (wading ? 1.7 : .5), now + (wading ? .3 : .07));
        gain.gain.value = (wading ? .30 : .42) * (sprinting ? 1.35 : 1);
        noise.connect(band); band.connect(gain);
        if (place) { gain.connect(place(wading ? this.waterBus() : this.masterGain)); noise.start(now); return; }
        gain.connect(wading ? this.waterBus() : this.masterGain);
        noise.start(now);
        for (let i = 0; wading && i < 3; i++) this.playDrop(now + .08 + Math.random() * .3, 380 + Math.random() * 620, .02 + Math.random() * .025, Math.random() - .5);
    },

    playCue(kind) {
        Net.cue(kind);
        this.playEffect(kind, this.effectLevels[kind]);
    },

    playClick() {
        Net.cue('click');
        this.playEffect('click', .14);
    },

    playZoomIn() {
        if (this.muted || !this.initialized || !this.zoomAudio) return;
        try {
            this.zoomPlaybackId++;
            if (this.zoomStopTimer) clearTimeout(this.zoomStopTimer);
            if (this.fileAudioFallback) {
                this.zoomAudio.volume = this.fileAudioFallback ? options.volume / 100 : 1;
            } else {
                const now = this.ctx.currentTime;
                this.zoomGain.gain.cancelScheduledValues(now);
                this.zoomGain.gain.setValueAtTime(0, now);
                this.zoomGain.gain.linearRampToValueAtTime(1, now + 0.025);
            }
            if (Number.isFinite(this.zoomAudio.duration) && this.zoomAudio.duration > 0) {
                this.zoomAudio.playbackRate = Math.min(4, this.zoomAudio.duration / 0.5);
            }
            this.zoomAudio.currentTime = 0;
            this.zoomAudio.play().catch(() => {});
        } catch (e) {}
    },

    startGramophone() {
        this.init();
        if (!this.gramophoneAudio) return;
        this.gramophoneRequested = true;
        if (this.muted) return;
        this.startAmbient();
        if (this.micEnabled && this.micTextureAudio) this.micTextureAudio.play().catch(() => {});
        this.updateSpatialAudio(state.pos, state.yaw, state.pitch, gramophonePosition);
        if (this.gramophoneStarted) {
            if (this.gramophoneAudio.paused && this.gramophoneAudio.src) {
                this.gramophoneAudio.play().catch(() => {});
            }
            return;
        }
        this.gramophoneStarted = true;
        if (this.tonearmAudio) {
            this.tonearmAudio.currentTime = 0;
            this.tonearmAudio.play().catch(() => {});
        }
        if (this.tonearmTimer) clearTimeout(this.tonearmTimer);
        this.tonearmTimer = setTimeout(() => this.playNextGramophoneTrack(), 550);
    },

    startAmbient() {
        if (this.ambientAudio || !ambientTrackFiles.length) return;
        const pick = ambientTrackFiles[Math.floor(Math.random() * ambientTrackFiles.length)];
        this.ambientAudio = new Audio(new URL(`sounds/ambient/${encodeURIComponent(pick)}`, document.baseURI).href);
        this.ambientAudio.loop = true;
        this.ambientAudio.preload = 'auto';
        this.ambientAudio.volume = this.fileAudioFallback ? (this.pool ? 0 : .14 * options.volume / 100) : 1;
        if (!this.fileAudioFallback && this.ctx) {
            const source = this.ctx.createMediaElementSource(this.ambientAudio);
            this.ambientGain = this.ctx.createGain();
            this.ambientGain.gain.value = this.pool ? 0 : 0.15;
            source.connect(this.ambientGain);
            this.ambientGain.connect(this.masterGain);
        }
        this.ambientAudio.play().catch(() => {});
    },

    playNextGramophoneTrack() {
        if (this.muted || !this.gramophoneStarted || !this.gramophoneAudio) return;
        this.gramophoneTrackIndex = (this.gramophoneTrackIndex + 1) % gramophoneTracks.length;
        const track = gramophoneTracks[this.gramophoneTrackIndex];
        const trackPath = this.fileAudioFallback ? `sounds/camcorder/${track.file}` : `sounds/${track.file}`;
        this.gramophoneAudio.src = new URL(trackPath, document.baseURI).href;
        this.gramophoneAudio.load();
        this.gramophoneAudio.play().catch(() => {});
        syncUIState();
    },

    changeGramophoneTrack() {
        this.init();
        if (!this.gramophoneStarted) {
            this.startGramophone();
            return;
        }
        if (this.muted) return;
        if (this.gramophoneAudio) this.gramophoneAudio.pause();
        if (this.tonearmTimer) clearTimeout(this.tonearmTimer);
        if (this.tonearmAudio) {
            this.tonearmAudio.pause();
            this.tonearmAudio.currentTime = 0;
            this.tonearmAudio.play().catch(() => {});
        }
        this.tonearmTimer = setTimeout(() => this.playNextGramophoneTrack(), 550);
    },

    updateSpatialAudio(listenerPosition, yaw, pitch, sourcePosition) {
        if (!this.initialized || !this.ctx || !sourcePosition) return;
        if (this.pool) sourcePosition = poolrooms.music && inCourtyard() ? poolrooms.music.isVector3 ? poolrooms.music : poolrooms.music = new THREE.Vector3(poolrooms.court.record.x, 1.1, poolrooms.court.record.z) : poolrooms.silence;
        const listener = this.ctx.listener;
        const forwardX = -Math.sin(yaw) * Math.cos(pitch);
        const forwardY = Math.sin(pitch);
        const forwardZ = -Math.cos(yaw) * Math.cos(pitch);
        if (listener.positionX) {
            listener.positionX.value = listenerPosition.x;
            listener.positionY.value = listenerPosition.y;
            listener.positionZ.value = listenerPosition.z;
            listener.forwardX.value = forwardX;
            listener.forwardY.value = forwardY;
            listener.forwardZ.value = forwardZ;
            listener.upX.value = 0;
            listener.upY.value = 1;
            listener.upZ.value = 0;
        } else {
            listener.setPosition(listenerPosition.x, listenerPosition.y, listenerPosition.z);
            listener.setOrientation(forwardX, forwardY, forwardZ, 0, 1, 0);
        }

        // Keep the footfall source attached to the moving listener at floor level.
        if (this.footstepPanner) {
            const stepForward = 0.34;
            const stepX = listenerPosition.x - Math.sin(yaw) * stepForward + Math.cos(yaw) * this.footstepSide;
            const stepZ = listenerPosition.z - Math.cos(yaw) * stepForward - Math.sin(yaw) * this.footstepSide;
            if (this.footstepPanner.positionX) {
                this.footstepPanner.positionX.value = stepX;
                this.footstepPanner.positionY.value = 0.08;
                this.footstepPanner.positionZ.value = stepZ;
            } else {
                this.footstepPanner.setPosition(stepX, 0.08, stepZ);
            }
        }

        if (this.fileAudioFallback) {
            const dx = sourcePosition.x - listenerPosition.x;
            const dy = sourcePosition.y - listenerPosition.y;
            const dz = sourcePosition.z - listenerPosition.z;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const audibleRange = 12;
            const fade = Math.max(0, 1 - distance / audibleRange);
            const level = .42 * fade * fade * options.volume / 100;
            this.gramophoneAudio.volume = level;
            if (this.tonearmAudio) this.tonearmAudio.volume = level;
            return;
        }
        if (this.gramophonePanner) {
            if (this.gramophonePanner.positionX) {
                this.gramophonePanner.positionX.value = sourcePosition.x;
                this.gramophonePanner.positionY.value = sourcePosition.y;
                this.gramophonePanner.positionZ.value = sourcePosition.z;
            } else {
                this.gramophonePanner.setPosition(sourcePosition.x, sourcePosition.y, sourcePosition.z);
            }
        }
    },

    stopZoomIn() {
        if (!this.zoomAudio) return;
        const playbackId = ++this.zoomPlaybackId;
        if (this.zoomStopTimer) clearTimeout(this.zoomStopTimer);
        if (this.fileAudioFallback) {
            this.zoomAudio.volume = .12 * options.volume / 100;
        } else if (this.ctx && this.zoomGain) {
            const now = this.ctx.currentTime;
            this.zoomGain.gain.cancelScheduledValues(now);
            this.zoomGain.gain.setValueAtTime(this.zoomGain.gain.value, now);
            this.zoomGain.gain.linearRampToValueAtTime(0, now + 0.045);
        }
        this.zoomStopTimer = setTimeout(() => {
            if (playbackId !== this.zoomPlaybackId || !this.zoomAudio) return;
            this.zoomAudio.pause();
            this.zoomAudio.currentTime = 0;
            if (this.fileAudioFallback) {
                this.zoomAudio.volume = this.fileAudioFallback ? options.volume / 100 : 1;
            } else if (this.ctx && this.zoomGain) {
                this.zoomGain.gain.setValueAtTime(1, this.ctx.currentTime);
            }
            this.zoomStopTimer = null;
        }, 60);
    },

    toggleMicFilter() {
        this.init();
        // The camcorder microphone chain is a permanent part of this scene mix.
        this.micEnabled = true;
        if (this.ctx && this.micDryGain && this.micWetGain) {
            const now = this.ctx.currentTime;
            this.micDryGain.gain.setTargetAtTime(this.micEnabled ? 0 : 1, now, 0.06);
            this.micWetGain.gain.setTargetAtTime(this.micEnabled ? 1.1 : 0, now, 0.06);
        }
        if (this.micTextureAudio) {
            if (this.micEnabled && !this.muted) this.micTextureAudio.play().catch(() => {});
            else this.micTextureAudio.pause();
        }
        // Finish the active step with its current filter; the next alternates into the new mode.
        syncUIState();
        showToast('CAMCORDER MIC FILTER LOCKED ON');
    },

    toggleMute() {
        this.init();
        // System ambience is mandatory; retain the method only as an
        // on-lock for stale controls or saved bookmarks.
        this.muted = false;
        if (this.humGain && this.ctx) {
            this.humGain.gain.setTargetAtTime(this.pool ? .004 : 0.032, this.ctx.currentTime, 0.05);
        }
        if (this.masterGain && this.ctx) {
            this.masterGain.gain.setTargetAtTime(options.volume / 100, this.ctx.currentTime, 0.05);
        }
        if (this.gramophoneRequested) this.startGramophone();
        if (this.ambientAudio) this.ambientAudio.play().catch(() => {});
        if (this.micEnabled && this.micTextureAudio) this.micTextureAudio.play().catch(() => {});
        syncUIState();
        showToast('60HZ AMBIENCE LOCKED ON');
    }
};

// =========================================================================
// 4. PROCEDURAL PBR TEXTURES & SOBEL TANGENT-SPACE NORMAL MAPS
// =========================================================================
function heightCanvasToNormalTexture(heightCanvas, strength = 2.4, repeatX = 1, repeatY = 1) {
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const hCtx = heightCanvas.getContext('2d');
    const src = hCtx.getImageData(0, 0, w, h).data;

    const nCanvas = document.createElement('canvas');
    nCanvas.width = w;
    nCanvas.height = h;
    const nCtx = nCanvas.getContext('2d');
    const dst = nCtx.createImageData(w, h);
    const out = dst.data;

    const sample = (x, y) => {
        const wx = (x + w) % w;
        const wy = (y + h) % h;
        return src[(wy * w + wx) * 4] / 255.0;
    };

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const tl = sample(x - 1, y - 1);
            const t  = sample(x,     y - 1);
            const tr = sample(x + 1, y - 1);
            const l  = sample(x - 1, y);
            const r  = sample(x + 1, y);
            const bl = sample(x - 1, y + 1);
            const b  = sample(x,     y + 1);
            const br = sample(x + 1, y + 1);

            const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
            const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

            let nx = -dx * strength;
            let ny = -dy * strength;
            let nz = 1.0;
            const invLen = 1.0 / Math.hypot(nx, ny, nz);
            nx *= invLen;
            ny *= invLen;
            nz *= invLen;

            const idx = (y * w + x) * 4;
            out[idx]     = Math.round((nx * 0.5 + 0.5) * 255);
            out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
            out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
            out[idx + 3] = 255;
        }
    }

    nCtx.putImageData(dst, 0, 0);
    const tex = new THREE.CanvasTexture(nCanvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    return tex;
}

function createWallVariantMaterial() {
    // Code-drawn replica of Downloads/backrooms wall texture.png (554×554).
    // Palette and 138.5 px repeat are matched to the source image.
    const size = 554;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const heightCanvas = document.createElement('canvas');
    heightCanvas.width = size;
    heightCanvas.height = size;
    const hCtx = heightCanvas.getContext('2d');

    const drawPattern = (target, base, dark, light, seam) => {
        target.fillStyle = base;
        target.fillRect(0, 0, size, size);
        const repeatX = 138.5;
        const drawChevron = (cx, cy, scale, color, lineWidth = 0) => {
            target.beginPath();
            target.moveTo(cx - 9 * scale, cy - 5 * scale);
            target.lineTo(cx, cy + 4 * scale);
            target.lineTo(cx + 9 * scale, cy - 5 * scale);
            if (lineWidth) {
                target.lineWidth = lineWidth;
                target.strokeStyle = color;
                target.stroke();
            } else {
                target.lineTo(cx + 6 * scale, cy - 5 * scale);
                target.lineTo(cx, cy + 1 * scale);
                target.lineTo(cx - 6 * scale, cy - 5 * scale);
                target.closePath();
                target.fillStyle = color;
                target.fill();
            }
        };

        for (let band = -1; band < 5; band++) {
            const x = band * repeatX;
            // Narrow ornamental stripe with repeated nested chevrons.
            target.fillStyle = dark;
            target.fillRect(x, 0, 8, size);
            target.fillRect(x + 30, 0, 6, size);
            target.fillStyle = seam;
            target.fillRect(x + 7, 0, 2, size);
            target.fillRect(x + 35, 0, 2, size);
            for (let y = -20; y < size + 24; y += 36) {
                drawChevron(x + 19, y, 1.0, dark);
                drawChevron(x + 19, y + 10, 0.72, light);
            }

            // Thin panel boundary beside each wide wallpaper field.
            target.fillStyle = seam;
            target.fillRect(x + 37, 0, 2, size);
            target.fillRect(x + repeatX - 3, 0, 2, size);

            // Large repeating arrow-and-chevron damask motif.
            const cx = x + 100;
            for (let cy = -40; cy < size + 280; cy += 270) {
                target.beginPath();
                target.moveTo(cx, cy - 35);
                target.lineTo(cx + 34, cy + 4);
                target.lineTo(cx + 34, cy + 24);
                target.lineTo(cx, cy - 8);
                target.lineTo(cx - 34, cy + 24);
                target.lineTo(cx - 34, cy + 4);
                target.closePath();
                target.fillStyle = dark;
                target.fill();

                drawChevron(cx, cy + 35, 2.25, light);
                drawChevron(cx, cy + 67, 1.8, dark);
            }
        }
    };

    drawPattern(ctx, '#d7d16a', '#bcb65b', '#dfd878', 'rgba(160,151,73,0.45)');
    drawPattern(hCtx, '#808080', '#b6b6b6', '#a0a0a0', '#929292');

    // Fine paper fibres, uneven ink and a faded seam baked once per run.
    const pixels = ctx.getImageData(0, 0, size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const k = (y * size + x) * 4;
        const fibre = (Math.random() - .5) * 16 + Math.sin(x * 2.7 + Math.sin(y * .06)) * 2;
        const tint = fibre - (x < 2 ? 10 : 0);
        for (let c = 0; c < 3; c++) pixels.data[k+c] += tint;
    }
    ctx.putImageData(pixels, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    // Repeat the code-drawn 554px tile across each wall face so the
    // paper motif stays small and consistent instead of stretching.
    map.repeat.set(4.5, 6.0);
    map.encoding = THREE.sRGBEncoding;
    map.anisotropy = 4;
    const normalMap = heightCanvasToNormalTexture(heightCanvas, 1.4, 1, 1);
    normalMap.repeat.set(4.5, 6.0);
    return new THREE.MeshStandardMaterial({
        map,
        normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughness: 0.88,
        metalness: 0.0
    });
}

function createCardboardTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#9c7a4c';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(72, 52, 28, 0.35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 248);
    ctx.fillStyle = 'rgba(196, 174, 128, 0.72)';
    ctx.fillRect(0, 114, 256, 28);
    ctx.fillStyle = 'rgba(42, 30, 18, 0.65)';
    ctx.font = 'bold 16px VT323, monospace';
    ctx.fillText('ARCHIVE // BOX-04', 22, 52);
    ctx.fillText('FRAGILE', 22, 218);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createCautionSignTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e5b818';
    ctx.fillRect(0, 0, 256, 512);
    ctx.fillStyle = '#181612';
    ctx.fillRect(20, 36, 216, 58);
    ctx.fillStyle = '#e5b818';
    ctx.font = 'bold 34px VT323, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CAUTION', 128, 77);
    ctx.strokeStyle = '#181612';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(198, 254);
    ctx.lineTo(58, 254);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#181612';
    ctx.font = 'bold 30px VT323, monospace';
    ctx.fillText('WET', 128, 325);
    ctx.fillText('FLOOR', 128, 364);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createExitSignTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#160808';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#ff2a1f';
    ctx.font = 'bold 74px VT323, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('EXIT', 128, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createOutletTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 192;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d4cba8';
    ctx.fillRect(0, 0, 128, 192);
    ctx.strokeStyle = '#8b8265';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 116, 180);
    [56, 136].forEach((cy) => {
        ctx.fillStyle = '#b9b08e';
        ctx.beginPath();
        ctx.arc(64, cy, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1a1814';
        ctx.fillRect(52, cy - 10, 4, 14);
        ctx.fillRect(72, cy - 10, 4, 14);
        ctx.beginPath();
        ctx.arc(64, cy + 11, 4, 0, Math.PI * 2);
        ctx.fill();
    });
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createNoticeTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 320;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e8dfc2';
    ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = '#2c281e';
    ctx.font = 'bold 20px VT323, monospace';
    ctx.fillText('FACILITY NOTICE', 28, 46);
    ctx.fillRect(28, 56, 200, 3);
    ctx.font = '13px VT323, monospace';
    ctx.fillText('SECTOR 0-A LIGHTING', 28, 88);
    ctx.fillText('BALLAST HUM NORMAL', 28, 112);
    ctx.fillText('DO NOT REMOVE', 28, 148);
    ctx.fillText('CEILING TILES', 28, 172);
    ctx.fillStyle = 'rgba(205, 192, 140, 0.85)';
    ctx.fillRect(92, -4, 72, 22);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createCRTScreenTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 192;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#071412';
    ctx.fillRect(0, 0, 256, 192);
    const g = ctx.createRadialGradient(128, 96, 14, 128, 96, 130);
    g.addColorStop(0, 'rgba(65, 185, 145, 0.42)');
    g.addColorStop(1, 'rgba(10, 35, 30, 0.05)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 192);
    ctx.fillStyle = 'rgba(165, 255, 218, 0.86)';
    ctx.font = 'bold 14px VT323, monospace';
    ctx.fillText('CH-03  VCR', 16, 28);
    ctx.fillText('SP', 214, 28);
    ctx.textAlign = 'center';
    ctx.font = 'bold 20px VT323, monospace';
    ctx.fillText('NO SIGNAL', 128, 96);
    ctx.font = '12px VT323, monospace';
    ctx.fillStyle = 'rgba(145, 240, 200, 0.65)';
    ctx.fillText('LEVEL 0 // ARCHIVE', 128, 120);
    ctx.textAlign = 'left';
    ctx.fillText('00:00:--', 16, 174);
    for (let i = 0; i < 90; i++) {
        ctx.fillStyle = `rgba(180, 255, 235, ${Math.random() * 0.25})`;
        ctx.fillRect(Math.random() * 256, 132 + Math.random() * 16, 4 + Math.random() * 16, 2);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    for (let y = 0; y < 192; y += 3) {
        ctx.fillRect(0, y, 256, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createCabinetDrawerTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#73766c';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = '#53564e';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 152);
    ctx.strokeStyle = 'rgba(210, 214, 198, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 236, 140);
    ctx.fillStyle = '#a8aba0';
    ctx.fillRect(92, 26, 72, 34);
    ctx.fillStyle = '#e8dfc4';
    ctx.fillRect(98, 32, 60, 22);
    ctx.fillStyle = '#332f25';
    ctx.fillRect(106, 40, 42, 3);
    ctx.fillRect(112, 46, 30, 2);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
}

function createCeilingGlowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const glow = ctx.createRadialGradient(64, 64, 8, 64, 64, 63);
    glow.addColorStop(0, 'rgba(255, 231, 171, 0.42)');
    glow.addColorStop(0.28, 'rgba(255, 215, 139, 0.25)');
    glow.addColorStop(0.62, 'rgba(255, 196, 112, 0.08)');
    glow.addColorStop(1, 'rgba(255, 190, 100, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    return texture;
}

function generateProceduralPBRTextures() {
    // 1. Berber Loop-Pile Carpet + Sobel Normal
    const carpC = document.createElement('canvas');
    carpC.width = 256;
    carpC.height = 256;
    const cCtx = carpC.getContext('2d');
    const carpH = document.createElement('canvas');
    carpH.width = 256;
    carpH.height = 256;
    const chCtx = carpH.getContext('2d');

    cCtx.fillStyle = '#8b7a46';
    cCtx.fillRect(0, 0, 256, 256);
    chCtx.fillStyle = '#7a7a7a';
    chCtx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 3) {
        for (let x = 0; x < 256; x += 3) {
            const n = (Math.random() - 0.5) * 26;
            cCtx.fillStyle = `rgb(${139 + n}, ${122 + n}, ${70 + n * 0.6})`;
            cCtx.fillRect(x, y, 2, 2);
            const hv = Math.max(40, Math.min(230, 128 + n * 3.2));
            chCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
            chCtx.fillRect(x, y, 2, 2);
        }
    }
    textures.carpet = new THREE.CanvasTexture(carpC);
    textures.carpet.wrapS = THREE.RepeatWrapping;
    textures.carpet.wrapT = THREE.RepeatWrapping;
    textures.carpet.repeat.set(5, 5);
    textures.carpet.encoding = THREE.sRGBEncoding;
    textures.carpet.anisotropy = 4;
    textures.carpetNormal = heightCanvasToNormalTexture(carpH, 2.1, 5, 5);

    // 2. Acoustic Mineral-Fiber Ceiling Tile + Sobel Normal
    const ceilC = document.createElement('canvas');
    ceilC.width = 256;
    ceilC.height = 256;
    const tCtx = ceilC.getContext('2d');
    const ceilH = document.createElement('canvas');
    ceilH.width = 256;
    ceilH.height = 256;
    const thCtx = ceilH.getContext('2d');

    tCtx.fillStyle = '#cfc69e';
    tCtx.fillRect(0, 0, 256, 256);
    thCtx.fillStyle = '#909090';
    thCtx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 650; i++) {
        const fx = Math.random() * 256;
        const fy = Math.random() * 256;
        const r = 0.8 + Math.random() * 1.6;
        tCtx.fillStyle = 'rgba(116, 108, 82, 0.36)';
        tCtx.beginPath();
        tCtx.arc(fx, fy, r, 0, Math.PI * 2);
        tCtx.fill();

        thCtx.fillStyle = 'rgba(30, 30, 30, 0.65)';
        thCtx.beginPath();
        thCtx.arc(fx, fy, r, 0, Math.PI * 2);
        thCtx.fill();
    }

    // Four matching diffuse and relief tiles share one strip and one ceiling material.
    const strip = document.createElement('canvas'), relief = document.createElement('canvas');
    strip.width = relief.width = 1024;
    strip.height = relief.height = 256;
    const ink = strip.getContext('2d'), reliefInk = relief.getContext('2d');
    for (let tile=0; tile<4; tile++) {
        const x = tile*256;
        ink.drawImage(ceilC,x,0);
        reliefInk.drawImage(ceilH,x,0);
        ink.save();
        ink.translate(x,0);
        ink.beginPath(); ink.rect(0,0,256,256); ink.clip();
        if (tile === 1 || tile === 2) {
            ink.translate(tile === 1 ? 20 : 174, tile === 1 ? 185 : 44);
            ink.rotate(tile === 1 ? -.7 : .55);
            ink.scale(1,.7);
            // Uneven tide lines from successive leaks.
            for (const radius of [115,101,75,47]) {
                ink.beginPath();
                for (let j=0;j<=120;j++) {
                    const a=j*Math.PI/60;
                    const r=radius+6*Math.sin(5*a)+3*Math.cos(11*a+tile)+1.8*Math.cos(23*a+radius);
                    ink.lineTo(r*Math.cos(a),r*Math.sin(a));
                }
                ink.closePath();
                ink.fillStyle='rgba(117,74,25,.078)';
                ink.strokeStyle='rgba(103,64,18,.16)';
                ink.lineWidth=1.6;
                ink.fill(); ink.stroke();
            }
        } else if (tile === 3) {
            const layers = [[12,'#514c38',60],[15,'#ded8bc',190],[19,'#a29e86',155],[28,'#545341',80],[32,'#26271f',48]];
            for (const [d,color,h] of layers) {
                ink.fillStyle=color;
                ink.fillRect(d,d,256-2*d,256-2*d);
                reliefInk.fillStyle='rgb('+h+','+h+','+h+')';
                reliefInk.fillRect(x+d,d,256-2*d,256-2*d);
            }
            for (let y=34;y<221;y+=10) {
                ink.fillStyle='#8f8c79'; ink.fillRect(33,y,190,6);
                ink.fillStyle='#cdc6ab'; ink.fillRect(33,y,190,2);
                reliefInk.fillStyle='#999'; reliefInk.fillRect(x+33,y,190,6);
            }
            ink.fillStyle='#a6a28b'; ink.fillRect(125,30,6,196);
            for (const sx of [23,233]) for (const sy of [23,233]) {
                ink.fillStyle='#393a30'; ink.beginPath(); ink.arc(sx,sy,3,0,Math.PI*2); ink.fill();
                ink.fillStyle='#9b967a'; ink.fillRect(sx-2,sy,4,1);
            }
        }
        ink.restore();
        for (let d=0;d<10;d++) {
            ink.strokeStyle='rgba(64,46,16,'+(.15/(d+1))+')';
            ink.strokeRect(x+d+.5,d+.5,255-d*2,255-d*2);
        }
    }
    textures.ceiling = new THREE.CanvasTexture(strip);
    textures.ceiling.encoding = THREE.sRGBEncoding;
    textures.ceiling.anisotropy = 4;
    textures.ceilingNormal = heightCanvasToNormalTexture(relief, 2.2, 1, 1);

    // 3. Baseboard Scuffed Wood / Vinyl Trim + Sobel Normal
    const trimC = document.createElement('canvas');
    trimC.width = 512;
    trimC.height = 128;
    const trCtx = trimC.getContext('2d');
    const trimH = document.createElement('canvas');
    trimH.width = 512;
    trimH.height = 128;
    const trhCtx = trimH.getContext('2d');

    trCtx.fillStyle = '#4c3e26';
    trCtx.fillRect(0, 0, 512, 128);
    trhCtx.fillStyle = '#888888';
    trhCtx.fillRect(0, 0, 512, 128);

    for (let y = 0; y < 128; y += 2) {
        const shade = (Math.random() - 0.5) * 18;
        trCtx.fillStyle = `rgb(${76 + shade}, ${62 + shade * 0.8}, ${38 + shade * 0.5})`;
        trCtx.fillRect(0, y, 512, 2);
        trhCtx.fillStyle = `rgb(${136 + shade * 2}, ${136 + shade * 2}, ${136 + shade * 2})`;
        trhCtx.fillRect(0, y, 512, 2);
    }
    for (let s = 0; s < 28; s++) {
        const sx = Math.random() * 512;
        const sw = 8 + Math.random() * 24;
        trCtx.fillStyle = 'rgba(182, 152, 98, 0.58)';
        trCtx.fillRect(sx, 0, sw, 6 + Math.random() * 12);
        trhCtx.fillStyle = '#404040';
        trhCtx.fillRect(sx, 0, sw, 8);
    }

    textures.baseboard = new THREE.CanvasTexture(trimC);
    textures.baseboard.wrapS = THREE.RepeatWrapping;
    textures.baseboard.wrapT = THREE.ClampToEdgeWrapping;
    textures.baseboard.encoding = THREE.sRGBEncoding;
    textures.baseboardNormal = heightCanvasToNormalTexture(trimH, 2.3, 1, 1);

    // 4. Frosted Diffused Glass Ceiling Light Panel
    const diffC = document.createElement('canvas');
    diffC.width = 256;
    diffC.height = 256;
    const dCtx = diffC.getContext('2d');

    const diffH = document.createElement('canvas');
    diffH.width = 256;
    diffH.height = 256;
    const dhCtx = diffH.getContext('2d');

    dCtx.fillStyle = '#dcd4b6';
    dCtx.fillRect(0, 0, 256, 256);

    const radGrad = dCtx.createRadialGradient(128, 128, 12, 128, 128, 142);
    radGrad.addColorStop(0, 'rgba(255, 251, 232, 0.96)');
    radGrad.addColorStop(0.55, 'rgba(248, 240, 206, 0.72)');
    radGrad.addColorStop(1, 'rgba(195, 184, 146, 0.35)');
    dCtx.fillStyle = radGrad;
    dCtx.fillRect(0, 0, 256, 256);

    [84, 172].forEach((tx) => {
        const tubeGrad = dCtx.createLinearGradient(tx - 32, 0, tx + 32, 0);
        tubeGrad.addColorStop(0, 'rgba(255, 252, 236, 0)');
        tubeGrad.addColorStop(0.5, 'rgba(255, 253, 242, 0.55)');
        tubeGrad.addColorStop(1, 'rgba(255, 252, 236, 0)');
        dCtx.fillStyle = tubeGrad;
        dCtx.fillRect(tx - 32, 12, 64, 232);
    });

    dhCtx.fillStyle = '#808080';
    dhCtx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
        for (let x = 0; x < 256; x += 4) {
            const v = 112 + Math.floor(Math.random() * 32);
            dhCtx.fillStyle = `rgb(${v},${v},${v})`;
            dhCtx.fillRect(x, y, 4, 4);
        }
    }

    // Recessed fluorescent diffuser, with a dark gasket and prismatic ribs.
    dCtx.strokeStyle = 'rgba(62,54,31,.62)';
    dCtx.lineWidth = 8;
    dCtx.strokeRect(3,3,250,250);
    dCtx.fillStyle = 'rgba(94,80,49,.16)';
    for (let i = 9; i < 248; i += 6) {
        dCtx.fillRect(i, 7, 1, 242);
        dCtx.fillRect(7, i, 242, 1);
    }
    textures.diffusedGlass = new THREE.CanvasTexture(diffC);
    textures.diffusedGlass.encoding = THREE.sRGBEncoding;
    textures.diffusedGlassNormal = heightCanvasToNormalTexture(diffH, 1.4, 1, 1);

    // 5. Prop textures
    textures.cardboard = createCardboardTexture();
    textures.cautionSign = createCautionSignTexture();
    textures.exitSign = createExitSignTexture();
    textures.outlet = createOutletTexture();
    textures.notice = createNoticeTexture();
    textures.crtScreen = createCRTScreenTexture();
    textures.cabinetFront = createCabinetDrawerTexture();
    textures.lightGlow = createCeilingGlowTexture();
}

function initMaterials() {
    generateProceduralPBRTextures();

    materials.wallDrawingVariants = new Map();

    materials.wallVariants = [createWallVariantMaterial()];
    materials.litPaper = materials.wallVariants[0].clone();
    materials.litPaper.vertexColors = true;
    sharedGeos.wallPick = new THREE.BoxGeometry(1, 1, 1);

    materials.carpet = new THREE.MeshStandardMaterial({
        map: textures.carpet, vertexColors: true,
        normalMap: textures.carpetNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.94,
        metalness: 0.0
    });

    FloorHole.cut(THREE, materials.carpet, true);

    materials.ceilingTile = new THREE.MeshStandardMaterial({
        map: textures.ceiling,
        normalMap: textures.ceilingNormal,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.92,
        metalness: 0.02
    });

    materials.tbarMetal = new THREE.MeshStandardMaterial({
        color: 0xbab49c,
        roughness: 0.45,
        metalness: 0.65
    });

    materials.plenumDark = new THREE.MeshStandardMaterial({
        color: 0x26231c,
        roughness: 0.92,
        metalness: 0.15
    });

    materials.ductMetal = new THREE.MeshStandardMaterial({
        color: 0x7c7970,
        roughness: 0.42,
        metalness: 0.82
    });

    materials.baseboard = new THREE.MeshStandardMaterial({
        map: textures.baseboard,
        normalMap: textures.baseboardNormal,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 0.68,
        metalness: 0.05
    });

    materials.splinterWood = new THREE.MeshStandardMaterial({
        color: 0x9c8254,
        roughness: 0.88,
        metalness: 0.0
    });

    materials.diffusedLight = new THREE.MeshStandardMaterial({
        map: textures.diffusedGlass,
        normalMap: textures.diffusedGlassNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        emissive: 0xffe1a4,
        emissiveMap: textures.diffusedGlass,
        emissiveIntensity: 2.05,
        roughness: 0.32,
        metalness: 0.06,
        transparent: true,
        opacity: 0.95
    });
    materials.lightGlow = new THREE.MeshBasicMaterial({
        map: textures.lightGlow,
        color: 0xffd98a,
        transparent: true,
        opacity: 0.49,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false
    });

    materials.flickerLight = materials.diffusedLight.clone();
    materials.contact = new THREE.MeshBasicMaterial({
        map: textures.lightGlow, color: 0x120b05, transparent: true,
        opacity: .93, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1
    });
    sharedGeos.contact = new THREE.PlaneGeometry(1, 1);
    sharedGeos.contact.rotateX(-Math.PI / 2);
    materials.lampShade = new THREE.MeshStandardMaterial({
        color: 0xbba679, roughness: .93, side: THREE.DoubleSide,
        emissive: 0x5c3816, emissiveIntensity: .42
    });

    materials.chairMetal = new THREE.MeshStandardMaterial({ color: 0x56544c, roughness: 0.42, metalness: 0.78 });
    materials.chairSeat = new THREE.MeshStandardMaterial({ color: 0x3b3830, roughness: 0.68, metalness: 0.08 });
    materials.tableTop = new THREE.MeshStandardMaterial({ color: 0x76694f, roughness: 0.62, metalness: 0.04 });
    materials.cardboard = new THREE.MeshStandardMaterial({ map: textures.cardboard, roughness: 0.88, metalness: 0.0 });
    materials.cautionSign = new THREE.MeshStandardMaterial({ map: textures.cautionSign, roughness: 0.44, metalness: 0.05 });
    materials.exitHousing = new THREE.MeshStandardMaterial({ color: 0x262420, roughness: 0.5, metalness: 0.6 });
    materials.exitFace = new THREE.MeshStandardMaterial({
        map: textures.exitSign,
        emissive: 0xff2b1e,
        emissiveMap: textures.exitSign,
        emissiveIntensity: 1.35,
        roughness: 0.3
    });
    materials.outlet = new THREE.MeshStandardMaterial({ map: textures.outlet, roughness: 0.55, metalness: 0.05 });
    materials.notice = new THREE.MeshStandardMaterial({ map: textures.notice, roughness: 0.9, metalness: 0.0 });

    materials.cabinetMetal = new THREE.MeshStandardMaterial({ color: 0x676a61, roughness: 0.52, metalness: 0.55 });
    materials.cabinetFront = new THREE.MeshStandardMaterial({ map: textures.cabinetFront, roughness: 0.5, metalness: 0.48 });
    materials.manilaFolder = new THREE.MeshStandardMaterial({ color: 0x9a8050, roughness: 0.92, metalness: 0.0 });
    materials.chrome = new THREE.MeshStandardMaterial({ color: 0x777267, roughness: 0.5, metalness: 0.62 });
    materials.coolerBody = new THREE.MeshStandardMaterial({ color: 0x6d6857, roughness: 0.68, metalness: 0.08 });
    materials.coolerJug = new THREE.MeshStandardMaterial({
        color: 0x8fd0eb,
        emissive: 0x163d52,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.58,
        roughness: 0.16,
        metalness: 0.08
    });
    materials.coolerWater = new THREE.MeshStandardMaterial({ color: 0x4ca6cc, transparent: true, opacity: 0.72, roughness: 0.2 });
    materials.spigotCold = new THREE.MeshStandardMaterial({ color: 0x2665c4, roughness: 0.42 });
    materials.spigotHot = new THREE.MeshStandardMaterial({ color: 0xc42d26, roughness: 0.42 });
    materials.cartSteel = new THREE.MeshStandardMaterial({ color: 0x2c2b26, roughness: 0.46, metalness: 0.72 });
    materials.crtBeige = new THREE.MeshStandardMaterial({ color: 0x756a53, roughness: 0.7, metalness: 0.04 });
    materials.crtDark = new THREE.MeshStandardMaterial({ color: 0x201f1b, roughness: 0.55, metalness: 0.25 });
    materials.crtGlass = new THREE.MeshStandardMaterial({
        map: textures.crtScreen,
        emissive: 0x67e8b5,
        emissiveMap: textures.crtScreen,
        emissiveIntensity: 0.95,
        roughness: 0.22,
        metalness: 0.12
    });
    materials.crtLed = new THREE.MeshBasicMaterial({ color: 0x5eff7a });
    materials.mopYellow = new THREE.MeshStandardMaterial({ color: 0xdfb21e, roughness: 0.44, metalness: 0.05 });
    materials.mopWood = new THREE.MeshStandardMaterial({ color: 0x9c7b4d, roughness: 0.72, metalness: 0.04 });
    materials.mopCotton = new THREE.MeshStandardMaterial({ color: 0x9e9a8a, roughness: 0.96, metalness: 0.0 });
    materials.dirtyWater = new THREE.MeshStandardMaterial({ color: 0x475049, transparent: true, opacity: 0.85, roughness: 0.18, metalness: 0.15 });
    materials.plantPot = new THREE.MeshStandardMaterial({ color: 0xb7a582, roughness: 0.78, metalness: 0.03 });
    materials.soil = new THREE.MeshStandardMaterial({ color: 0x362a1d, roughness: 0.96, metalness: 0.0 });
    materials.plantStem = new THREE.MeshStandardMaterial({ color: 0x574c31, roughness: 0.86, metalness: 0.0 });
    materials.plantLeaf = new THREE.MeshStandardMaterial({ color: 0x4e6b3f, roughness: 0.58, metalness: 0.04, side: THREE.DoubleSide });
    materials.ladderAlum = new THREE.MeshStandardMaterial({ color: 0x77756b, roughness: 0.5, metalness: 0.58 });
    materials.ladderCap = new THREE.MeshStandardMaterial({ color: 0x2c609c, roughness: 0.52, metalness: 0.06 });
    materials.gramophoneWood = new THREE.MeshStandardMaterial({ color: 0x51351f, roughness: 0.42, metalness: 0.03 });
    materials.gramophoneTrim = new THREE.MeshStandardMaterial({ color: 0x99723b, roughness: 0.34, metalness: 0.72 });
    materials.gramophoneBlack = new THREE.MeshStandardMaterial({ color: 0x171612, roughness: 0.68, metalness: 0.18 });
    materials.gramophoneBrass = new THREE.MeshStandardMaterial({ color: 0xb28b4e, roughness: 0.3, metalness: 0.82 });
    materials.roomDoor = new THREE.MeshStandardMaterial({ color: 0x514a34, roughness: 0.72, metalness: 0.04 });
    materials.doorPanel = new THREE.MeshStandardMaterial({ color: 0x292b22, roughness: 0.82, metalness: 0.02 });
    materials.doorGlass = new THREE.MeshStandardMaterial({ color: 0x8e9770, roughness: 0.24, metalness: 0.08, transparent: true, opacity: 0.52 });
    materials.extinguisher = new THREE.MeshStandardMaterial({ color: 0x78271d, roughness: 0.5, metalness: 0.08 });
    materials.rebar = new THREE.MeshStandardMaterial({ color: 0x403b32, emissive: 0x100b06, emissiveIntensity: 0.18, roughness: 0.58, metalness: 0.74 });
    materials.lodFallback = new THREE.MeshLambertMaterial({ color: 0xa99969 });

    // Procedural damp patches (floor) and water-streak decals (walls).
    const stainCanvas = document.createElement('canvas');
    stainCanvas.width = 128; stainCanvas.height = 128;
    const sctx = stainCanvas.getContext('2d');
    const sgrad = sctx.createRadialGradient(64, 64, 5, 64, 64, 62);
    sgrad.addColorStop(0, 'rgba(26,22,10,0.78)');
    sgrad.addColorStop(0.55, 'rgba(30,26,12,0.52)');
    sgrad.addColorStop(1, 'rgba(20,18,10,0)');
    sctx.fillStyle = sgrad; sctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 42; i++) {
        const a = i * 2.399963, rr = 8 + (i * 37) % 50;
        const px = 64 + Math.cos(a) * rr, py = 64 + Math.sin(a) * rr;
        sctx.fillStyle = i % 3 ? 'rgba(14,12,6,0.25)' : 'rgba(70,64,36,0.16)';
        sctx.beginPath(); sctx.arc(px, py, 1.4 + (i % 5) * 0.8, 0, Math.PI * 2); sctx.fill();
    }
    const stainTex = new THREE.CanvasTexture(stainCanvas);
    materials.carpetStain = new THREE.MeshBasicMaterial({ map: stainTex, transparent: true, depthWrite: false, opacity: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    FloorHole.cut(THREE, materials.carpetStain, false);

    const wallStainCanvas = document.createElement('canvas');
    wallStainCanvas.width = 128; wallStainCanvas.height = 256;
    const wctx = wallStainCanvas.getContext('2d');
    const wgrad = wctx.createLinearGradient(0, 0, 0, 84);
    wgrad.addColorStop(0, 'rgba(30,24,12,0.65)'); wgrad.addColorStop(1, 'rgba(30,24,12,0)');
    wctx.fillStyle = wgrad; wctx.fillRect(0, 0, 128, 84);
    for (let i = 0; i < 20; i++) {
        const x = 8 + (i * 29) % 112, w = 1.5 + (i % 4) * 1.6, len = 60 + (i * 53) % 185;
        const g = wctx.createLinearGradient(0, 0, 0, len);
        g.addColorStop(0, 'rgba(36,28,14,0.55)'); g.addColorStop(0.6, 'rgba(44,36,18,0.26)'); g.addColorStop(1, 'rgba(50,42,22,0)');
        wctx.fillStyle = g; wctx.fillRect(x, 0, w, len);
    }
    const wallStainTex = new THREE.CanvasTexture(wallStainCanvas);
    materials.wallStain = new THREE.MeshBasicMaterial({ map: wallStainTex, transparent: true, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    sharedGeos.dampStain = new THREE.PlaneGeometry(1, 1);

    sharedGeos.shard = new THREE.BoxGeometry(0.16, 0.028, 0.018);
    // Bake fixture spill once. Wrap the distances so adjacent carpet edges match.
    const floor = sharedGeos.chunkFloor = new THREE.PlaneGeometry(CHUNK_SPAN, CHUNK_SPAN, 32, 32);
    const vertices = floor.attributes.position;
    const colors = new THREE.BufferAttribute(new Float32Array(vertices.count * 3), 3);
    // Bake the repeating ceiling layout once. The wall builder samples this same field.
    for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i), z = -vertices.getY(i);
        let spill = 0, tint = 0;
        for (let u = 0; u < 12; u++) for (let v = 0; v < 12; v++) {
            if (!hasCeilingPanel(u, v, 6)) continue;
            const dx = Math.abs(x - (u - 5.5) * 1.2);
            const dz = Math.abs(z - (v - 5.5) * 1.2);
            const d2 = Math.min(dx, CHUNK_SPAN - dx) ** 2 + Math.min(dz, CHUNK_SPAN - dz) ** 2;
            const light = Math.exp(-d2 * .48);
            spill += light;
            tint += light * fixtureAge(u,v);
        }
        ceilingField[i] = spill;
        const pile = 1 + .044*Math.sin(x*1.74533 + Math.cos(z*.872665)) + .035*Math.cos((x-z)*1.309);
        colors.setXYZ(i, pile*(.60 + .97*spill + .09*tint), pile*(.63 + .86*spill), pile*(.68 + .69*spill - .19*tint));
    }
    floor.setAttribute('color', colors);
    sharedGeos.chunkCeiling = new THREE.PlaneGeometry(CHUNK_SPAN, CHUNK_SPAN);
    sharedGeos.wallUnit = new THREE.BoxGeometry(1, 1, 1);
    sharedGeos.lightGlow = new THREE.PlaneGeometry(3.55, 3.55);
    sharedGeos.lightGlow.rotateX(Math.PI / 2);
}

// =========================================================================
// 5. COLLISION HELPERS & SCULPTED 3D "BITTEN" BASEBOARD TRIM
// =========================================================================
function addBoxCollider(cx, cz, halfW, halfD, rotY = 0, isJumpable = false) {
    // Convert the prop's local footprint into a world-aligned box. The
    // previous rotation threshold made diagonal props easy to walk through.
    const sin = Math.abs(Math.sin(rotY));
    const cos = Math.abs(Math.cos(rotY));
    const worldHalfW = cos * halfW + sin * halfD;
    const worldHalfD = sin * halfW + cos * halfD;
    const collider = {
        minX: cx - worldHalfW,
        maxX: cx + worldHalfW,
        minZ: cz - worldHalfD,
        maxZ: cz + worldHalfD,
        isJumpable
    };
    state.colliders.push(collider);
    return collider;
}

function addInteractionPrompt(prompt, target) {
    prompt.classList.toggle('visible', !!target && !state.menuOpen);
    document.getElementById('target-caption').textContent = target && !state.menuOpen
        ? (target.object.userData.pickupKey ? 'TAKE ' : target.label === 'ROOM DOOR'
            ? (target.object.userData.isOpen ? 'CLOSE ' : 'OPEN ') : '') + target.label : '';
    const key = target ? (target.key || 'R') : 'R';
    const keyEl = prompt.querySelector('span');
    if (keyEl) keyEl.textContent = key;
    if (target) prompt.setAttribute('aria-label', `Hold ${key} to interact with ${target.label.toLowerCase()}`);
    else prompt.setAttribute('aria-label', 'Hold R to inspect');
    if (target?.hint) prompt.setAttribute('aria-label', target.hint);
}

let interactionScanTimer = 0;
function releaseInteractionHold() {
    state.interactionHeld = false;
    state.interactionProgress = 0;
    state.interactionCompleted = false;
}

function updateInteraction(dt) {
    const prompt = document.getElementById('interaction-prompt');
    if (!prompt) return;
    if (state.doorCinematic || state.fall || state.watchInspect || state.menuOpen) {
        document.getElementById('target-caption').textContent = '';
        if (state.interactionTarget) {
            state.interactionTarget = null;
            releaseInteractionHold();
            addInteractionPrompt(prompt, null);
        }
        prompt.classList.remove('visible', 'charging');
        return;
    }

    interactionScanTimer -= dt;
    if (interactionScanTimer <= 0 || state.menuOpen) {
        interactionScanTimer = 0.08;
        let nextTarget = null, subject = null;
        if (!state.menuOpen) {
            camera.updateMatrixWorld(true);
            interactionRaycaster.setFromCamera({x:0,y:0}, camera);
            const candidates = interactionTargets.filter((target) => {
                if (!target.object || !target.object.parent || !target.object.visible) return false;
                // Target roots live in untransformed world chunks.
                const range = (state.zooming ? 8 : CONFIG.interactionRadius) + (target.wall ? 2.6 : 1.8);
                return state.pos.distanceToSquared(target.object.position) <= range * range &&
                    (!target.propBounds || interactionRaycaster.ray.intersectsBox(target.propBounds));
            });
            const rootToTarget = new Map(candidates.map((target) => [target.object, target]));
            // LOD also raycasts its children. Only pick the displayed geometry,
            // so the fallback box cannot intercept an item on a shelf.
            const surfaces = candidates.map(({object}) => object.isLOD ? object.levels[0].object : object);
            const hits = interactionRaycaster.intersectObjects(surfaces, true);
            for (const hit of hits) {
                let node = hit.object;
                while (node && !rootToTarget.has(node)) node = node.parent;
                if (node) {
                    if (hit.distance > (state.zooming ? 8 : CONFIG.interactionRadius)) break;
                    if (!rootToTarget.get(node).wall && !node.userData.doorCollider && blockedByWall(interactionRaycaster.ray, hit.distance)) break;
                    const candidate = rootToTarget.get(node);
                    if (state.zooming && node.isLOD && candidate.label !== 'OBJECT') subject = candidate;
                    if (hit.distance <= CONFIG.interactionRadius) nextTarget = candidate;
                    break;
                }
            }
        }
        nextTarget ||= holeInReach() || slideInReach();
        if (subject !== tape.subject) {
            tape.subject = subject;
            tape.seconds = 0;
        }
        if (nextTarget !== state.interactionTarget) {
            state.interactionTarget = nextTarget;
            state.interactionProgress = 0;
            state.interactionCompleted = false;
        }
        addInteractionPrompt(prompt, state.interactionTarget);
    }

    const targetKey = state.interactionTarget && (state.interactionTarget.key || 'R');
    const held = state.interactionHeld || (targetKey === 'E' && state.keys['KeyE']) ||
        (targetKey === 'R' && state.keys.KeyR &&
            (state.interactionTarget.label !== 'ROOM DOOR' || !state.doorNeedsRelease));
    if (state.interactionTarget && held && !state.interactionCompleted && !state.menuOpen) {
        state.interactionProgress = Math.min(1, state.interactionProgress + dt / (state.interactionTarget.holdDuration || 0.82));
        if (state.interactionProgress >= 1) {
            state.interactionCompleted = true;
            const target = state.interactionTarget;
            if (target.action) {
                target.action();
            } else {
                target.inspected = !target.inspected;
                toggleZoom(target.inspected);
                showToast(`${target.label} ${target.inspected ? 'INSPECT' : 'RELEASED'}`);
            }
            soundEngine.init();
            if (!target.silentClick) soundEngine.playClick();
        }
    }
    const fill = `${Math.min(72, state.interactionProgress * 72)}%`;
    prompt.style.setProperty('--interact-progress', fill);
    prompt.classList.toggle('charging', held && !!state.interactionTarget);
}

let anomalyScanTimer = 0;
let anomalyVoiceAudio = null;
function speakTVMessageWithSystemVoice() {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return;
    window.speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance('I SEE YOU.');
    const voices = window.speechSynthesis.getVoices();
    line.voice = voices.find((voice) => /microsoft david|david/i.test(voice.name)) || null;
    line.pitch = 1.8;
    line.rate = 2.15;
    line.volume = options.volume / 100;
    window.speechSynthesis.speak(line);
}

function speakTVMessage() {
    if (!anomalyVoiceAudio) {
        anomalyVoiceAudio = new Audio(new URL('sounds/i_see_you_voice.mp3', document.baseURI).href);
        anomalyVoiceAudio.preload = 'auto';
        anomalyVoiceAudio.volume = options.volume / 100;
    }
    anomalyVoiceAudio.pause();
    anomalyVoiceAudio.currentTime = 0;
    anomalyVoiceAudio.playbackRate = 1.65;
    anomalyVoiceAudio.preservesPitch = false;
    anomalyVoiceAudio.mozPreservesPitch = false;
    anomalyVoiceAudio.webkitPreservesPitch = false;
    anomalyVoiceAudio.play().catch(speakTVMessageWithSystemVoice);
}

function drawAnomalyTV(tv) {
    const ctx = tv.ctx;
    ctx.fillStyle = '#030605';
    ctx.fillRect(0, 0, 256, 192);
    for (let i = 0; i < 900; i++) {
        const shade = Math.random() > 0.5 ? 190 : 38;
        ctx.fillStyle = `rgba(${shade},${shade + 18},${shade + 9},${Math.random() * 0.42})`;
        ctx.fillRect(Math.random() * 256, Math.random() * 192, 1 + Math.random() * 5, 1 + Math.random() * 2);
    }
    for (let i = 0; i < 7; i++) {
        const y = Math.random() * 192;
        ctx.fillStyle = `rgba(210,255,230,${Math.random() * 0.14})`;
        ctx.fillRect(0, y, 256, 1 + Math.random() * 5);
    }

    tv.screen.updateWorldMatrix(true, false);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(tv.screen.getWorldQuaternion(new THREE.Quaternion()));
    const toPlayer = new THREE.Vector3().subVectors(state.pos, tv.screen.getWorldPosition(new THREE.Vector3()));
    const irisX = 128 + THREE.MathUtils.clamp(toPlayer.dot(right) / 2.4, -1, 1) * 25;
    const irisY = 89 + (toPlayer.y / 4) * 7;

    // The lids slowly squeeze shut, pause on a narrow slit, then snap open.
    const cycle = state.elapsedSeconds % 7.2;
    let close = 0;
    if (cycle > 4.45 && cycle < 5.05) close = (cycle - 4.45) / 0.6;
    else if (cycle >= 5.05 && cycle < 5.42) close = 1;
    else if (cycle >= 5.42 && cycle < 6.12) close = 1 - (cycle - 5.42) / 0.7;
    close = THREE.MathUtils.clamp(close, 0, 1);
    const eyeHeight = 47 * (1 - close) + 3;

    ctx.beginPath();
    ctx.ellipse(128, 89, 101, eyeHeight + 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#090b08';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(128, 89, 94, eyeHeight, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#c7c4a6';
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(128, 89, 91, Math.max(2, eyeHeight - 1), 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(100,20,14,.66)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 11; i++) {
        const side = i % 2 ? 1 : -1;
        const y = 89 + side * (8 + (i * 7) % Math.max(10, eyeHeight));
        ctx.beginPath();
        ctx.moveTo(128 + side * 73, y - 4);
        ctx.lineTo(128 + side * 52, y + 1);
        ctx.lineTo(128 + side * 42, y + (i % 3 - 1) * 5);
        ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(irisX, irisY, 30, Math.max(2, Math.min(eyeHeight - 1, 32)), 0, 0, Math.PI * 2);
    ctx.fillStyle = '#53634a';
    ctx.fill();
    ctx.beginPath(); ctx.arc(irisX, irisY, 19, 0, Math.PI * 2); ctx.fillStyle = '#1a2016'; ctx.fill();
    ctx.beginPath(); ctx.arc(irisX, irisY, 10, 0, Math.PI * 2); ctx.fillStyle = '#020302'; ctx.fill();
    ctx.fillStyle = 'rgba(245,255,221,.85)';
    ctx.beginPath(); ctx.arc(irisX - 8, irisY - 9, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#050605';
    const slit = eyeHeight + 9;
    ctx.fillRect(0, 0, 256, Math.max(0, 89 - slit));
    ctx.fillRect(0, 89 + slit, 256, Math.max(0, 103 - slit));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 36px VT323, monospace';
    ctx.fillStyle = '#dcffe1';
    ctx.shadowColor = '#9bffb2';
    ctx.shadowBlur = 10;
    ctx.fillText('I SEE YOU', 128, 161);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.36)';
    for (let y = 0; y < 192; y += 3) ctx.fillRect(0, y, 256, 1);
    tv.texture.needsUpdate = true;
}

function updateAnomalyTVs(dt) {
    anomalyScanTimer -= dt;
    if (anomalyScanTimer > 0) return;
    anomalyScanTimer = 0.12;
    const nearby = anomalyTVs.filter((tv) => {
        if (tv.triggered || !tv.screen.parent || !tv.screen.visible) return false;
        tv.screen.getWorldPosition(interactionHit);
        return state.pos.distanceToSquared(interactionHit) <= 3.5 * 3.5;
    });
    if (!state.menuOpen && nearby.length) {
        camera.updateMatrixWorld(true);
        interactionRaycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
        const hit = interactionRaycaster.intersectObjects(nearby.map((tv) => tv.screen), false)[0];
        if (hit && hit.distance <= 3.5) {
            const tv = nearby.find((candidate) => candidate.screen === hit.object);
            if (tv) {
                tv.triggered = true;
                Net.screen(tv);
                drawAnomalyTV(tv);
                speakTVMessage();
            }
        }
    }
    for (const tv of anomalyTVs) {
        if (!tv.triggered || !tv.screen.parent) continue;
        tv.drawTimer -= 0.12;
        if (tv.drawTimer <= 0) {
            tv.drawTimer = 0.12;
            drawAnomalyTV(tv);
        }
    }
}

function addLodObject(highQuality, interactionLabel = 'OBJECT') {
    const origin = highQuality.position.clone();
    highQuality.position.set(0, 0, 0);
    highQuality.updateMatrixWorld(true);

    highQuality.traverse((object) => {
        if (!object.isMesh) return;
        object.receiveShadow = true;
        const materialsForObject = Array.isArray(object.material) ? object.material : [object.material];
        const opaque = materialsForObject.every((material) => material && !material.transparent);
        const dimensions = object.geometry && object.geometry.parameters;
        const largestDimension = dimensions
            ? Math.max(dimensions.width || 0, dimensions.height || 0, dimensions.depth || 0, dimensions.radius || 0)
            : 0;
        object.castShadow = opaque && (object.geometry.userData.roomProp || largestDimension >= 0.32);
    });

    const bounds = new THREE.Box3().setFromObject(highQuality);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    if (origin.y === 0 && size.y > .01) {
        const contact = new THREE.Mesh(sharedGeos.contact, materials.contact);
        contact.scale.set(size.x * 1.48 + .17, 1, size.z * 1.48 + .17);
        contact.position.set(origin.x + center.x, .006, origin.z + center.z);
        contact.raycast = () => {};
        levelGroup.add(contact);
    }
    const lowQuality = new THREE.Mesh(
        new THREE.BoxGeometry(
            Math.max(size.x, 0.12),
            Math.max(size.y, 0.12),
            Math.max(size.z, 0.12)
        ),
        materials.lodFallback
    );
    lowQuality.position.copy(center);
    lowQuality.castShadow = false;
    lowQuality.receiveShadow = false;

    const lod = new THREE.LOD();
    lod.position.copy(origin);
    lod.addLevel(highQuality, 0);
    // Keep the detailed prop meshes active throughout the camera's view.
    lod.addLevel(lowQuality, 10000);
    levelGroup.add(lod);
    lodObjects.push(lod);
    // Reject off-axis furniture before testing its individual parts during zoom.
    const propBounds = bounds.translate(origin).expandByScalar(.12);
    interactionTargets.push({ object: lod, propBounds, label: highQuality.userData.interactionLabel || interactionLabel });
    return lod;
}

function resolveDoorLeafCollision(pos,door,radius) {
    const hinge = door.userData.hinge;
    const dx = pos.x-door.position.x-hinge.position.x;
    const dz = pos.z-door.position.z-hinge.position.z;
    const c = Math.cos(hinge.rotation.y), s = Math.sin(hinge.rotation.y);
    const x = c*dx - s*dz, z = s*dx + c*dz;
    const offsetX = x-Math.min(2.44,Math.max(0,x));
    const offsetZ = z-Math.min(.045,Math.max(-.045,z));
    const distance = Math.hypot(offsetX,offsetZ);
    if (distance >= radius) return;
    const pushX = distance > .0001 ? offsetX/distance*(radius-distance) : 0;
    const pushZ = distance > .0001 ? offsetZ/distance*(radius-distance) :
        (z < 0 ? -1 : 1)*(radius+.045-Math.abs(z));
    pos.x += c*pushX + s*pushZ;
    pos.z += -s*pushX + c*pushZ;
}

function resolvePlayerCollisions(pos) {
    const r = CONFIG.playerRadius;
    keepOffHoles(pos);
    if (inPoolrooms()) return poolrooms.world.collide(pos, r);
    for (let i = 0; i < state.colliders.length; i++) {
        const b = state.colliders[i];
        if (b.doorLeaf) {
            resolveDoorLeafCollision(pos,b.doorLeaf,r);
            continue;
        }
        if (b.enabled === false) continue;
        const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
        const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < r * r) {
            const dist = Math.sqrt(distSq);
            if (dist > 0.0001) {
                const push = (r - dist);
                pos.x += (dx / dist) * push;
                pos.z += (dz / dist) * push;
            } else {
                pos.x += r;
            }
        }
    }
}

function createBittenBaseboardStrip(length, hasBites = true) {
    const group = new THREE.Group();
    // These strips are created across many wall faces. Keep enough
    // resolution for chipped silhouettes without tessellating every wall.
    const segs = Math.max(8, Math.round(length * 2.5));
    const height = 0.145;
    const depth = 0.026;

    const geo = new THREE.BoxGeometry(length, height, depth, segs, 3, 1);
    const pos = geo.attributes.position;

    const biteCenters = [];
    if (hasBites) {
        const numBites = 1 + Math.floor(Math.random() * 2);
        for (let b = 0; b < numBites; b++) {
            biteCenters.push({
                x: (Math.random() - 0.5) * (length * 0.78),
                w: 0.08 + Math.random() * 0.14,
                d: 0.028 + Math.random() * 0.036
            });
        }
    }

    for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        let vy = pos.getY(i);
        let vz = pos.getZ(i);

        if (vy > height * 0.25 && vz > 0) {
            vz *= 0.68;
        } else if (vy > 0 && vy <= height * 0.25 && vz > 0) {
            vz *= 0.86;
        }

        if (vy > -0.01 && biteCenters.length > 0) {
            for (let b = 0; b < biteCenters.length; b++) {
                const bc = biteCenters[b];
                const dist = Math.abs(vx - bc.x);
                if (dist < bc.w) {
                    const falloff = Math.cos((dist / bc.w) * (Math.PI * 0.5));
                    const jag = 0.72 + 0.28 * Math.sin(vx * 75.0 + b * 3.1);
                    vy -= bc.d * falloff * jag;
                    if (vz > 0) vz *= (1.0 - 0.35 * falloff);
                }
            }
        }

        pos.setXYZ(i, vx, vy, vz);
    }

    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, materials.baseboard);
    mesh.position.y = height * 0.5;
    group.add(mesh);

    if (hasBites && biteCenters.length > 0) {
        const core = new THREE.Mesh(
            new THREE.BoxGeometry(length * 0.98, height * 0.72, depth * 0.55),
            materials.splinterWood
        );
        core.position.set(0, height * 0.38, -depth * 0.15);
        group.add(core);

        if (Math.random() < 0.35) {
            const shard = new THREE.Mesh(sharedGeos.shard, materials.baseboard);
            shard.position.set(biteCenters[0].x, 0.012, 0.055);
            shard.rotation.set(0.15, (Math.random() - 0.5) * 0.8, 0.08);
            group.add(shard);
        }
    }

    return group;
}

function buildWallSegment(x, z, len, rotY, addDetail = true) {
    const wallGrp = new THREE.Group();
    wallGrp.position.set(x, 0, z);
    wallGrp.rotation.y = rotY;

    const mat = materials.wallVariants[Math.floor(Math.random() * materials.wallVariants.length)];
    const wallGeo = new THREE.BoxGeometry(len, CONFIG.wallHeight, CONFIG.wallThickness);
    const wallMesh = new THREE.Mesh(wallGeo, mat);
    wallMesh.position.y = CONFIG.wallHeight * 0.5;
    wallGrp.add(wallMesh);

    const halfT = CONFIG.wallThickness * 0.5;

    const frontTrim = createBittenBaseboardStrip(len, true);
    frontTrim.position.z = halfT + 0.011;
    wallGrp.add(frontTrim);

    const backTrim = createBittenBaseboardStrip(len, true);
    backTrim.rotation.y = Math.PI;
    backTrim.position.z = -(halfT + 0.011);
    wallGrp.add(backTrim);

    const crownGeo = new THREE.BoxGeometry(len, 0.075, CONFIG.wallThickness + 0.026);
    const crown = new THREE.Mesh(crownGeo, materials.baseboard);
    crown.position.y = CONFIG.wallHeight - 0.038;
    wallGrp.add(crown);

    if (addDetail && len >= 2.2) {
        const r = Math.random();
        if (r < 0.24) {
            const outlet = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.13, 0.012), materials.outlet);
            const side = Math.random() > 0.5 ? 1 : -1;
            outlet.position.set((Math.random() - 0.5) * (len * 0.5), 0.42, side * (halfT + 0.006));
            wallGrp.add(outlet);
        } else if (r < 0.36) {
            const notice = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.30), materials.notice);
            const side = Math.random() > 0.5 ? 1 : -1;
            notice.position.set((Math.random() - 0.5) * (len * 0.45), 1.54, side * (halfT + 0.004));
            if (side < 0) notice.rotation.y = Math.PI;
            notice.rotation.z = (Math.random() - 0.5) * 0.09;
            wallGrp.add(notice);
        }
    }

    addLodObject(wallGrp);

    const isHorizontal = Math.abs(Math.cos(rotY)) > 0.5;
    const hw = isHorizontal ? len * 0.5 : CONFIG.wallThickness * 0.5;
    const hd = isHorizontal ? CONFIG.wallThickness * 0.5 : len * 0.5;
    addBoxCollider(x, z, len * 0.5, CONFIG.wallThickness * 0.5, rotY);
}

// Group opaque static surfaces by material. Keep the whole batch local
// to its render chunk so Three can still cull it at the chunk boundary.
function bakeArchitecture(group) {
    group.updateMatrixWorld(true);
    const batches = new Map();
    group.traverse(mesh => {
        if (!mesh.isMesh) return;
        if (!batches.has(mesh.material)) batches.set(mesh.material, []);
        batches.get(mesh.material).push(mesh);
    });
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3();
    for (const [material, parts] of batches) {
        const paper = material === materials.litPaper;
        const count = parts.reduce((sum,m) => sum + m.geometry.attributes.position.count,0);
        const positions = new THREE.BufferAttribute(new Float32Array(count*3),3);
        const normals = new THREE.BufferAttribute(new Float32Array(count*3),3);
        const uv = new THREE.BufferAttribute(new Float32Array(count*2),2);
        const colors = paper ? new THREE.BufferAttribute(new Float32Array(count*3),3) : null;
        const totalIndices = parts.reduce((sum,m) => sum + m.geometry.index.count,0);
        const indices = count > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);
        let base = 0, cursor = 0;
        for (const part of parts) {
            const geo = part.geometry, a = geo.attributes;
            normalMatrix.getNormalMatrix(part.matrixWorld);
            for (let i=0; i<a.position.count; i++) {
                const j = base+i;
                p.fromBufferAttribute(a.position,i).applyMatrix4(part.matrixWorld);
                n.fromBufferAttribute(a.normal,i).applyMatrix3(normalMatrix).normalize();
                positions.setXYZ(j,p.x,p.y,p.z);
                normals.setXYZ(j,n.x,n.y,n.z);
                if (paper) {
                    // Keep print scale constant on narrow pillars and align seams across walls.
                    const across = n.z*p.x - n.x*p.z;
                    uv.setXY(j,across/CONFIG.cellSize,p.y/CONFIG.wallHeight);
                    const h = p.y/CONFIG.wallHeight;
                    const lamp = wallLight(p.x,p.z);
                    const damp = Math.exp(-h*9)*(.5+.32*Math.sin(across*2.4)+.18*Math.sin(across*6));
                    const shade = .71 + .14*h + (.13+.58*h)*lamp - .33*Math.exp(-h*13) - .27*Math.exp((h-1)*22);
                    colors.setXYZ(j,shade*(1.035-.21*damp),shade*(1-.16*damp),shade*(1.01-.09*lamp-.29*damp));
                } else uv.setXY(j,a.uv.getX(i),a.uv.getY(i));
            }
            for (let i=0; i<geo.index.count; i++) indices[cursor++] = base+geo.index.getX(i);
            base += a.position.count;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position',positions);
        geometry.setAttribute('normal',normals);
        geometry.setAttribute('uv',uv);
        if (colors) geometry.setAttribute('color',colors);
        geometry.setIndex(new THREE.BufferAttribute(indices,1));
        const batch = new THREE.Mesh(geometry,material);
        batch.castShadow = paper;
        batch.receiveShadow = true;
        levelGroup.add(batch);
    }
}

const trimLibrary = new Map();
function wallTrim(length, variation) {
    const key = length + '/' + variation;
    if (!trimLibrary.has(key)) {
        trimLibrary.set(key,createBittenBaseboardStrip(length, variation !== 0));
    }
    return trimLibrary.get(key).clone();
}

function buildWallColumn(x, z, size, openSides, architecture) {
    const colGrp = new THREE.Group();
    colGrp.position.set(x, 0, z);

    const mat = materials.wallVariants[Math.floor(Math.random() * materials.wallVariants.length)];
    const key = 'wallBody' + size;
    if (!sharedGeos[key]) sharedGeos[key] = new THREE.BoxGeometry(size, CONFIG.wallHeight, size, 4, 10, 4);
    const body = new THREE.Mesh(sharedGeos[key], materials.litPaper);
    body.position.y = CONFIG.wallHeight * 0.5;
    colGrp.add(body);

    const half = size * 0.5;
    const sides = [
        { open: openSides.s, rotY: 0,           px: 0,            pz: half + 0.011 },
        { open: openSides.n, rotY: Math.PI,     px: 0,            pz: -(half + 0.011) },
        { open: openSides.e, rotY: Math.PI / 2, px: half + 0.011, pz: 0 },
        { open: openSides.w, rotY: -Math.PI / 2,px: -(half + 0.011), pz: 0 }
    ];

    sides.forEach((s,side) => {
        if (!s.open) return;
        const roll = salt => hashCell(Math.round(x*10)+side*317+salt,Math.round(z*10)-salt*13);
        const trim = wallTrim(size + .02,Math.floor(roll(107)*7));
        trim.rotation.y = s.rotY;
        trim.position.set(s.px, 0, s.pz);
        colGrp.add(trim);

        if (size >= 2.2 && roll(37) < .22) {
            const isOutlet = roll(73) < .65;
            const deco = new THREE.Mesh(
                isOutlet ? new THREE.BoxGeometry(0.085, 0.13, 0.012) : new THREE.PlaneGeometry(0.24, 0.30),
                isOutlet ? materials.outlet : materials.notice
            );
            deco.rotation.y = s.rotY;
            if (!isOutlet) deco.rotation.z = (roll(53) - 0.5) * 0.08;
            const offsetAlong = (roll(127) - 0.5) * (size * 0.45);
            if (s.rotY === 0 || s.rotY === Math.PI) {
                deco.position.set(offsetAlong, isOutlet ? 0.42 : 1.54, s.pz > 0 ? half + 0.005 : -(half + 0.005));
            } else {
                deco.position.set(s.px > 0 ? half + 0.005 : -(half + 0.005), isOutlet ? 0.42 : 1.54, offsetAlong);
            }
            colGrp.add(deco);
        }
    });

    const crown = new THREE.Mesh(new THREE.BoxGeometry(size + 0.028, 0.075, size + 0.028), materials.baseboard);
    crown.position.y = CONFIG.wallHeight - 0.038;
    colGrp.add(crown);

    architecture.add(colGrp);
    const wallTarget = new THREE.Group();
    wallTarget.position.set(x, CONFIG.wallHeight/2, z);
    const surface = new THREE.Mesh(sharedGeos.wallPick, mat);
    surface.scale.set(size,CONFIG.wallHeight,size);
    surface.visible = false;
    wallTarget.add(surface);
    levelGroup.add(wallTarget);
    interactionTargets.push({object:wallTarget,label:'WALL',wall:true});
    addBoxCollider(x, z, half, half).isWall = true;
}

function buildSimpleWallColumn(x, z, size, openSides, quality) {
    const half = size * 0.5;
    const material = quality === 0
        ? materials.lodFallback
        : materials.wallVariants[Math.floor(Math.random() * materials.wallVariants.length)];
    const body = new THREE.Mesh(sharedGeos.wallUnit, material);
    body.position.set(x, CONFIG.wallHeight * 0.5, z);
    body.scale.set(size, CONFIG.wallHeight, size);
    body.castShadow = quality > 0;
    body.receiveShadow = true;
    levelGroup.add(body);

    if (quality > 0) {
        const addTrim = (px, pz, width, depth) => {
            const trim = new THREE.Mesh(sharedGeos.wallUnit, materials.baseboard);
            trim.position.set(px, 0.0725, pz);
            trim.scale.set(width, 0.145, depth);
            levelGroup.add(trim);
        };
        if (openSides.s) addTrim(x, z + half + 0.011, size, 0.026);
        if (openSides.n) addTrim(x, z - half - 0.011, size, 0.026);
        if (openSides.e) addTrim(x + half + 0.011, z, 0.026, size);
        if (openSides.w) addTrim(x - half - 0.011, z, 0.026, size);

        const crown = new THREE.Mesh(sharedGeos.wallUnit, materials.baseboard);
        crown.position.set(x, CONFIG.wallHeight - 0.038, z);
        crown.scale.set(size + 0.028, 0.075, size + 0.028);
        levelGroup.add(crown);
    }

    addBoxCollider(x, z, half, half).isWall = true;
}

function createDetailedRoomDoor(x, roomPlan, quality = 2) {
    const door = new THREE.Group();
    // The door occupies the room's north wall cell so its frame sits
    // in the wall plane instead of floating in the entry corridor.
    const doorwayZ = roomPlan.zStart * CONFIG.cellSize - CONFIG.cellSize * 0.5;
    const remembered = roomDoorStates.get(roomPlan.id);
    door.position.set(x, 0, doorwayZ);
    const doorCollider = {
        minX: x - 1.31, maxX: x + 1.31,
        minZ: doorwayZ - 0.13, maxZ: doorwayZ + 0.13,
        enabled: Math.abs(remembered?.angle || 0) < .93
    };
    state.colliders.push(doorCollider);

    const box = (w, h, d, px, py, pz, material, parent = door) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(px, py, pz);
        parent.add(mesh);
        return mesh;
    };

    // Wall returns continue across this cell, leaving a wide opening
    // that still reads as a continuous, flush wall surface.
    box(0.42, CONFIG.wallHeight, 0.22, -1.59, CONFIG.wallHeight * 0.5, 0, materials.wallVariants[0]);
    box(0.42, CONFIG.wallHeight, 0.22, 1.59, CONFIG.wallHeight * 0.5, 0, materials.wallVariants[0]);
    addBoxCollider(x - 1.59, doorwayZ, 0.21, 0.12).isWall = true;
    addBoxCollider(x + 1.59, doorwayZ, 0.21, 0.12).isWall = true;
    // Wide, worn office frame sized for the rebar creature.
    box(0.18, 2.48, 0.22, -1.38, 1.24, 0, materials.baseboard);
    box(0.18, 2.48, 0.22, 1.38, 1.24, 0, materials.baseboard);
    box(2.82, 0.18, 0.22, 0, 2.47, 0, materials.baseboard);
    box(0.045, 2.25, 0.25, -1.25, 1.13, 0.012, materials.gramophoneTrim);
    box(0.045, 2.25, 0.25, 1.25, 1.13, 0.012, materials.gramophoneTrim);
    box(2.70, 0.035, 0.32, 0, 0.018, 0, materials.cabinetMetal);

    const hinge = new THREE.Group();
    hinge.position.set(-1.22, 0, 0.035);
    hinge.rotation.y = remembered?.angle || 0;
    door.add(hinge);
    // Solid rails around a real opening, with one shared pane.
    box(2.44, 1.57, .075, 1.22, .785, 0, materials.roomDoor, hinge);
    box(2.44, .25, .075, 1.22, 2.135, 0, materials.roomDoor, hinge);
    for (const px of [.385, 2.055]) box(.77, .44, .075, px, 1.79, 0, materials.roomDoor, hinge);
    box(.90, .44, .016, 1.22, 1.79, 0, materials.doorGlass, hinge);
    const header = CONFIG.wallHeight - 2.56;
    box(2.76, header, .22, 0, 2.56 + header / 2, 0, materials.wallVariants[0]);
    box(2.44, .12, .16, 0, 2.32, 0, materials.baseboard);
    for (const px of [-1.255, 1.255]) box(.07, 2.26, .16, px, 1.13, 0, materials.baseboard);

    door.userData.interactionLabel = 'ROOM DOOR';
    door.userData.isOpen = remembered?.open ?? false;
    door.userData.roomId = roomPlan.id;
    door.userData.hinge = hinge;
    door.userData.doorCollider = doorCollider;
    doorCollider.isDoorCollider = true;
    doorCollider.doorLeaf = door;
    placeSurveyPlaque(roomPlan,x+1.59,doorwayZ+.142);
    interactionTargets.push({
        object: door,
        label: door.userData.interactionLabel,
        holdDuration: .46,
        silentClick: true,
        action: () => beginDoorCinematic(door, hinge, doorCollider)
    });

    if (quality < 2) {
        door.traverse((object) => {
            if (!object.isMesh) return;
            object.receiveShadow = true;
            object.castShadow = !object.material.transparent;
        });
        levelGroup.add(door);
        return;
    }

    // Upper wired-glass pane and two recessed lower panels.
    const faceStart = hinge.children.length;
    for (const y of [1.57, 2.01]) box(.96, .04, .04, 1.22, y, .044, materials.baseboard, hinge);
    for (const px of [.75, 1.69]) box(.04, .44, .04, px, 1.79, .044, materials.baseboard, hinge);
    box(0.92, 0.025, 0.025, 1.22, 1.79, 0.061, materials.gramophoneTrim, hinge);
    box(0.025, 0.44, 0.025, 1.22, 1.79, 0.061, materials.gramophoneTrim, hinge);
    box(1.76, 0.48, 0.018, 1.22, 1.13, 0.047, materials.doorPanel, hinge);
    box(1.76, 0.48, 0.018, 1.22, 0.48, 0.047, materials.doorPanel, hinge);
    for (const y of [0.48, 1.13]) {
        box(1.80, 0.035, 0.03, 1.22, y - 0.26, 0.055, materials.gramophoneTrim, hinge);
        box(1.80, 0.035, 0.03, 1.22, y + 0.26, 0.055, materials.gramophoneTrim, hinge);
        box(0.035, 0.52, 0.03, 0.40, y, 0.055, materials.gramophoneTrim, hinge);
        box(0.035, 0.52, 0.03, 2.04, y, 0.055, materials.gramophoneTrim, hinge);
    }

    // Hinges, knob, strike plate, and a simple closer arm.
    for (const y of [0.38, 1.12, 1.87]) {
        box(0.12, 0.09, 0.035, 0.08, y, 0.054, materials.gramophoneBrass, hinge);
    }
    const knobPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.018, 12), materials.gramophoneTrim);
    knobPlate.rotation.x = Math.PI / 2;
    knobPlate.position.set(2.14, 1.08, 0.052);
    hinge.add(knobPlate);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), materials.gramophoneBrass);
    knob.position.set(2.14, 1.08, 0.085);
    hinge.add(knob);
    // Both sets of fittings follow the same leaf and pivot.
    for (const detail of hinge.children.slice(faceStart)) {
        const reverse = detail.clone();
        reverse.position.z *= -1;
        hinge.add(reverse);
    }
    box(0.18, 0.065, 0.04, 0.58, 2.29, 0.04, materials.cabinetMetal);
    const closerArm = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.18, 2.28, 0.045),
        new THREE.Vector3(0.05, 2.34, 0.035),
        new THREE.Vector3(0.36, 2.28, 0.04)
    ]);
    door.add(new THREE.Mesh(new THREE.TubeGeometry(closerArm, 6, 0.012, 5, false), materials.gramophoneBrass));

    door.traverse((object) => {
        if (!object.isMesh) return;
        object.receiveShadow = true;
        object.castShadow = !object.material.transparent;
    });
    levelGroup.add(door);
}

const doorGuide = document.getElementById('door-guide');
const doorHandleFocus = new THREE.Vector3();
const doorGapFocus = new THREE.Vector3();

function endDoorCinematic() {
    const motion = state.doorCinematic;
    if (motion?.started) {
        roomDoorStates.set(motion.door.userData.roomId,{
            angle:motion.hinge.rotation.y, open:motion.door.userData.isOpen
        });
        Net.door(motion.door.userData.roomId, motion.hinge.rotation.y, motion.door.userData.isOpen, true);
    }
    state.doorCinematic = null;
    doorGuide.hidden = true;
    releaseInteractionHold();
}

function beginDoorCinematic(door, hinge, collider) {
    if (state.doorCinematic) return;
    const side = state.pos.z < door.position.z ? -1 : 1;
    const opening = !door.userData.isOpen;
    if (!opening && Math.abs(state.pos.z - door.position.z) < .62) {
        showToast('STEP BACK TO CLOSE THE DOOR');
        return;
    }
    const absoluteAngle = Math.abs(hinge.rotation.y);
    state.doorCinematic = {
        door, hinge, collider, side, opening,
        direction: absoluteAngle > .015 ? Math.sign(hinge.rotation.y) : side,
        angle: absoluteAngle, focusTime:0, aligned:false, started:false
    };
    door.userData.monsterAutoOpening = false;
    state.doorNeedsRelease = !!state.keys.KeyR;
    state.interactionTarget = null;
    releaseInteractionHold();
    toggleZoom(false);
    const touch = window.matchMedia('(pointer: coarse)').matches;
    doorGuide.textContent = opening ? (touch ? 'MOVE FORWARD TO PUSH · BACK TO LET GO' :
        'W  PUSH DOOR   /   S  LET GO') : 'CLOSING DOOR';
    doorGuide.hidden = false;
}

function updateDoorCinematic(dt) {
    const motion = state.doorCinematic;
    if (!motion) return false;
    const {door,hinge,collider,opening,side} = motion;
    const forward = state.keys.KeyW || state.keys.ArrowUp ? 1 : Math.max(0,-state.moveJoy.y);
    if (!door.parent || state.keys.KeyS || state.keys.ArrowDown || state.moveJoy.y > .45) {
        endDoorCinematic();
        if (door.parent && opening && motion.started) speakPlayerLine('backoff');
        return false;
    }

    const x = door.position.x;
    const z = door.position.z;
    const oldX = state.pos.x, oldZ = state.pos.z;
    const openAngle = 1.46;
    motion.focusTime += dt;
    if (opening && forward > .12) {
        if (!motion.aligned) {
            const targetX = x + .68;
            const targetZ = z + side*Math.min(.66,Math.abs(state.pos.z-z));
            const dx = targetX-state.pos.x, dz = targetZ-state.pos.z;
            const distance = Math.hypot(dx,dz);
            const step = Math.min(1, dt*.85*forward / Math.max(.001,distance));
            state.pos.x += dx*step;
            state.pos.z += dz*step;
            resolvePlayerCollisions(state.pos);
            motion.aligned = Math.abs(targetX-state.pos.x) < .085 &&
                Math.abs(z-state.pos.z) < .76;
        }
        if (motion.aligned && motion.focusTime >= .22) {
            if (!motion.started) {
                soundEngine.playClick();
                motion.started = true;
            }
            const before = motion.angle;
            motion.angle = Math.min(openAngle,motion.angle + dt*.72*forward);
            hinge.rotation.y = motion.direction*motion.angle;
            collider.enabled = motion.angle < .93;
            Net.door(door.userData.roomId, hinge.rotation.y, door.userData.isOpen);
            // Stay on the approach side until the gap is wide enough for the player.
            const limit = motion.angle < .96 ? .52 : -.30;
            const distance = (state.pos.z-z)*side;
            state.pos.z -= side*Math.min(Math.max(0,distance-limit),dt*.64*forward);
            resolvePlayerCollisions(state.pos);
            if (before < .45 && motion.angle >= .45) speakPlayerLine('peek');
        }
    } else if (!opening) {
        if (!motion.started) {
            soundEngine.playClick();
            motion.started = true;
        }
        motion.angle = Math.max(0,motion.angle-dt*1.5);
        hinge.rotation.y = motion.angle ? motion.direction*motion.angle : 0;
        collider.enabled = motion.angle < .93;
        Net.door(door.userData.roomId, hinge.rotation.y, door.userData.isOpen);
    }

    // Track the near-side handle first, then look through the growing latch-side gap.
    doorHandleFocus.set(2.14,1.08,side*.085);
    hinge.updateWorldMatrix(true,false);
    hinge.localToWorld(doorHandleFocus);
    const openFraction = motion.angle/openAngle;
    doorGapFocus.set(x+.68,1.40 + .16*openFraction,z-side*(.10+1.25*openFraction));
    doorHandleFocus.lerp(doorGapFocus,opening ? Math.min(1,openFraction*1.8) : .35*openFraction);
    doorHandleFocus.sub(state.pos);
    const yaw = Math.atan2(-doorHandleFocus.x,-doorHandleFocus.z);
    const pitch = Math.atan2(doorHandleFocus.y,Math.hypot(doorHandleFocus.x,doorHandleFocus.z));
    const deltaYaw = yaw-state.yaw;
    const follow = 1-Math.exp(-dt*9);
    state.yaw += Math.atan2(Math.sin(deltaYaw),Math.cos(deltaYaw))*follow;
    state.pitch += (pitch-state.pitch)*follow;

    if (opening ? motion.angle >= openAngle : motion.angle <= 0) {
        door.userData.isOpen = opening;
        collider.enabled = !opening;
        endDoorCinematic();
        if (!opening) soundEngine.playClick();
    }
    const traveled = Math.hypot(state.pos.x-oldX,state.pos.z-oldZ);
    if (traveled > .001) {
        state.stepTimer += traveled*.62;
        if (state.stepTimer >= 1) {
            state.stepTimer -= 1;
            soundEngine.playFootstep();
            countStep();
        }
    }
    return traveled > .001;
}

// =========================================================================
// 6. DROP-CEILING T-BAR GRID & SCARCE DIFFUSED GLASS TROFFERS
// =========================================================================
const ceilingField = new Float32Array(33*33);
function fixtureAge(u,v) {
    return Math.sin(23.7*u + 5.1*v);
}

function wallLight(x,z) {
    // The first chunk begins half a cell behind the world origin.
    const u = (x + CONFIG.cellSize*.5)/CHUNK_SPAN;
    const v = (z + CONFIG.cellSize*.5)/CHUNK_SPAN;
    const a = (u-Math.floor(u))*32, b = (v-Math.floor(v))*32;
    const i = Math.floor(a), j = Math.floor(b), k = j*33+i;
    const f = a-i, g = b-j, L = ceilingField;
    return (1-g)*((1-f)*L[k]+f*L[k+1]) + g*((1-f)*L[k+33]+f*L[k+34]);
}

function hasCeilingPanel(x, z, center) {
    return (x === center && z === center) || (x % 3 === 1 && z % 4 === 1);
}

function buildCeilingTBarGrid(totalSpan, centerX, centerZ) {
    const tileSize = 1.20;
    const count = Math.ceil(totalSpan / tileSize);
    const startX = centerX - (count * tileSize) * 0.5;
    const startZ = centerZ - (count * tileSize) * 0.5;
    const ceilY = CONFIG.wallHeight;

    const plenum = new THREE.Mesh(
        sharedGeos.chunkCeiling,
        materials.plenumDark
    );
    plenum.rotation.x = Math.PI / 2;
    plenum.position.set(centerX, ceilY + 0.42, centerZ);
    levelGroup.add(plenum);

    for (let d = -1; d <= 1; d++) {
        const duct = new THREE.Mesh(
            new THREE.CylinderGeometry(0.22, 0.22, totalSpan, 10),
            materials.ductMetal
        );
        duct.rotation.z = Math.PI / 2;
        duct.position.set(centerX, ceilY + 0.24, centerZ + d * totalSpan / 3);
        levelGroup.add(duct);
    }

    const barCount = (count + 1) * 2;
    const barGeo = new THREE.BoxGeometry(totalSpan, 0.032, 0.038);
    const barInst = new THREE.InstancedMesh(barGeo, materials.tbarMetal, barCount);
    const dummy = new THREE.Object3D();
    let bIdx = 0;

    for (let i = 0; i <= count; i++) {
        const coordX = startX + i * tileSize;
        const coordZ = startZ + i * tileSize;
        dummy.position.set(centerX, ceilY + 0.008, coordZ);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        barInst.setMatrixAt(bIdx++, dummy.matrix);

        dummy.position.set(coordX, ceilY + 0.008, centerZ);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.updateMatrix();
        barInst.setMatrixAt(bIdx++, dummy.matrix);
    }
    barInst.instanceMatrix.needsUpdate = true;
    levelGroup.add(barInst);

    const tileTransforms = [];
    const lightFixtures = [];
    const missingSlots = [];
    const centerTile = Math.floor(count * 0.5);

    for (let tx = 0; tx < count; tx++) {
        for (let ty = 0; ty < count; ty++) {
            const wx = startX + (tx + 0.5) * tileSize;
            const wz = startZ + (ty + 0.5) * tileSize;

            const isLobbyHeroLight = (tx === centerTile && ty === centerTile);
            const seedX = Math.round(wx * 10), seedZ = Math.round(wz * 10);
            if (hasCeilingPanel(tx, ty, centerTile)) {
                const isFlicker = !isLobbyHeroLight && hashCell(seedX, seedZ) < .045;
                lightFixtures.push({ wx, wz, isFlicker, isLobbyHeroLight, age:fixtureAge(tx,ty) });
            } else if (hashCell(seedX, seedZ) < 0.004) {
                missingSlots.push({ wx, wz });
            } else {
                const age = hashCell(seedX+461,seedZ-73);
                tileTransforms.push({wx,wz, variant:age<.021 ? 3 : age<.061 ? 2 : age<.109 ? 1 : 0});
            }
        }
    }

    // Batch all tile types as one indexed surface, inset UVs to prevent atlas bleed.
    if (!sharedGeos.tile) {
        const tile = sharedGeos.tile = new THREE.PlaneGeometry(tileSize-.032,tileSize-.032);
        tile.rotateX(Math.PI/2);
        const uv = tile.attributes.uv;
        for(let i=0;i<4;i++) uv.setXY(i,(4+248*uv.getX(i))/1024,(4+248*uv.getY(i))/256);
    }
    const tileGeo = sharedGeos.tile, countTiles = tileTransforms.length;
    const batch = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(new Float32Array(countTiles*12),3);
    const normals = new THREE.BufferAttribute(new Float32Array(countTiles*12),3);
    const coords = new THREE.BufferAttribute(new Float32Array(countTiles*8),2);
    const indices = new Uint16Array(countTiles*6);
    const {position,uv} = tileGeo.attributes;
    tileTransforms.forEach(({wx,wz,variant},i)=>{
        for(let v=0;v<4;v++) {
            const j=i*4+v;
            positions.setXYZ(j,wx+position.getX(v),ceilY+.014,wz+position.getZ(v));
            normals.setXYZ(j,0,-1,0);
            coords.setXY(j,variant*.25+uv.getX(v),uv.getY(v));
        }
        for(let v=0;v<6;v++) indices[i*6+v]=4*i+tileGeo.index.getX(v);
    });
    batch.setAttribute('position',positions);
    batch.setAttribute('normal',normals);
    batch.setAttribute('uv',coords);
    batch.setIndex(new THREE.BufferAttribute(indices,1));
    levelGroup.add(new THREE.Mesh(batch,materials.ceilingTile));

    missingSlots.forEach((slot) => {
        const dislodged = new THREE.Mesh(tileGeo, materials.ceilingTile);
        dislodged.position.set(slot.wx + 0.35, ceilY + 0.06, slot.wz);
        dislodged.rotation.set(0.14, 0.25, -0.18);
        levelGroup.add(dislodged);
    });

    const panelGeo = new THREE.PlaneGeometry(tileSize - 0.045, tileSize - 0.045);
    panelGeo.rotateX(Math.PI / 2);
    const frameGeo = new THREE.BoxGeometry(tileSize - 0.025, 0.024, tileSize - 0.025);

    const steadyLights = lightFixtures.filter((l) => !l.isFlicker);
    const flickerFixtures = lightFixtures.filter((l) => l.isFlicker);

    const steadyPanelInst = new THREE.InstancedMesh(panelGeo, materials.diffusedLight, steadyLights.length);
    const glowInst = new THREE.InstancedMesh(sharedGeos.lightGlow, materials.lightGlow, steadyLights.length);
    glowInst.renderOrder = 1;
    const frameInst = new THREE.InstancedMesh(frameGeo, materials.tbarMetal, lightFixtures.length);

    steadyLights.forEach((lf, idx) => {
        dummy.position.set(lf.wx, ceilY + 0.004, lf.wz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        steadyPanelInst.setMatrixAt(idx, dummy.matrix);
        const age = lf.age;
        steadyPanelInst.setColorAt(idx, new THREE.Color(1-.09*Math.max(0,-age), .97-.045*age, .93-.23*age));
        dummy.position.set(lf.wx, ceilY - 0.012, lf.wz);
        dummy.updateMatrix();
        glowInst.setMatrixAt(idx, dummy.matrix);
    });
    steadyPanelInst.instanceMatrix.needsUpdate = true;
    glowInst.instanceMatrix.needsUpdate = true;
    levelGroup.add(steadyPanelInst);
    levelGroup.add(glowInst);

    lightFixtures.forEach((lf, idx) => {
        dummy.position.set(lf.wx, ceilY + 0.018, lf.wz);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        frameInst.setMatrixAt(idx, dummy.matrix);
    });
    frameInst.instanceMatrix.needsUpdate = true;
    levelGroup.add(frameInst);

    flickerFixtures.forEach((lf) => {
        const panel = new THREE.Mesh(panelGeo, materials.flickerLight);
        panel.position.set(lf.wx, ceilY + 0.004, lf.wz);
        levelGroup.add(panel);
    });

    for (const lf of flickerFixtures) {
        state.flickerLights.push({ pos: new THREE.Vector3(lf.wx, ceilY - .14, lf.wz) });
    }
}

function createFoldingChair(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.032, 0.42), materials.chairSeat);
    seat.position.set(0, 0.45, 0);
    g.add(seat);

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.028), materials.chairSeat);
    back.position.set(0, 0.78, -0.21);
    back.rotation.x = -0.14;
    g.add(back);

    const legGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.92, 8);
    [-0.20, 0.20].forEach((lx) => {
        const fLeg = new THREE.Mesh(legGeo, materials.chairMetal);
        fLeg.position.set(lx, 0.434, -0.08);
        fLeg.rotation.x = -0.34;
        g.add(fLeg);

        const bLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.52, 8), materials.chairMetal);
        bLeg.position.set(lx, 0.24, -0.045);
        bLeg.rotation.x = 0.44;
        g.add(bLeg);
    });

    addLodObject(g, 'FOLDING CHAIR');
    addBoxCollider(x, z, 0.26, 0.26, rotY, true);
}

function archiveFolderMaterial() {
    if (materials.archiveFolder) return materials.archiveFolder;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 640;
    const c = canvas.getContext('2d');
    c.fillStyle = '#a57239';
    c.fillRect(0,0,512,640);
    c.fillStyle = '#c89b56';
    c.fillRect(6,4,502,629);
    c.shadowColor = '#48260a99';
    c.shadowBlur = 9;
    c.shadowOffsetY = 5;
    c.translate(250,320);
    c.rotate(-.045);
    c.fillStyle = '#ded4ad';
    c.fillRect(-213,-296,426,592);
    c.shadowBlur = c.shadowOffsetY = 0;
    c.fillStyle = '#394647';
    c.font = 'bold 25px monospace';
    c.fillText('SURVEY   /   B-03',-186,-247);
    c.fillRect(-185,-232,370,4);
    c.font = '15px monospace';
    c.fillText('SERVICE LEVEL                 09.14.96',-185,-205);
    c.fillStyle = '#67766c40';
    for (let i=-180;i<=180;i+=18) {
        c.fillRect(i,-180,1,360);
        c.fillRect(-180,i,360,1);
    }
    c.fillStyle = '#405656';
    for (let j=0;j<10;j++) for(let i=0;i<10;i++) {
        const v = hashCell(i+71,j+21);
        if (v < .32) c.fillRect(i*36-180,j*36-180,6,42);
        else if (v < .65) c.fillRect(i*36-180,j*36-180,42,6);
    }
    c.strokeStyle = '#82410a40';
    c.lineWidth = 6;
    c.beginPath(); c.arc(127,184,73,.3,5.9); c.stroke();
    c.strokeStyle = c.fillStyle = '#a02d20';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(-190,122);
    for (const [x,y] of [[-56,125],[-54,50],[89,54],[94,-93],[-58,-90],[-56,122]]) c.lineTo(x,y);
    c.stroke();
    c.beginPath(); c.ellipse(-56,122,22,18,-.4,0,6.28); c.stroke();
    c.rotate(-.084);
    c.font = 'italic bold 32px cursive';
    c.fillText('back here again',-181,236);
    c.fillRect(-180,242,245,2);
    const map = new THREE.CanvasTexture(canvas);
    map.encoding = THREE.sRGBEncoding;
    map.anisotropy = 4;
    return materials.archiveFolder = new THREE.MeshStandardMaterial({map,roughness:.94});
}

function createOfficeTable(x, z, rotY, archive = false) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const top = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.045, 0.76), materials.tableTop);
    top.position.y = 0.74;
    g.add(top);

    const apron = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.66), materials.chairMetal);
    apron.position.y = 0.69;
    g.add(apron);

    const legGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.72, 8);
    [[-0.68, -0.30], [0.68, -0.30], [-0.68, 0.30], [0.68, 0.30]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(legGeo, materials.chairMetal);
        leg.position.set(lx, 0.36, lz);
        g.add(leg);
    });

    if (archive) {
        const folder = new THREE.Mesh(new THREE.PlaneGeometry(.314,.393),archiveFolderMaterial());
        folder.rotation.x = -Math.PI/2;
        folder.rotateZ(-.16);
        folder.position.set(.52,.764,0);
        g.add(folder);
    }
    addLodObject(g, 'OFFICE TABLE');
    addBoxCollider(x, z, 0.78, 0.40, rotY, true);
}

function createStackedBoxes(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.48), materials.cardboard);
    b1.position.set(-0.18, 0.22, 0.05);
    g.add(b1);

    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.42), materials.cardboard);
    b2.position.set(0.32, 0.19, -0.08);
    b2.rotation.y = 0.28;
    g.add(b2);

    const b3 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.38), materials.cardboard);
    b3.position.set(-0.14, 0.61, 0.04);
    b3.rotation.y = -0.18;
    g.add(b3);

    addLodObject(g, 'BOXES');
    addBoxCollider(x, z, 0.54, 0.42, rotY, true);
}

function createCautionSign(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const boardGeo = new THREE.BoxGeometry(0.30, 0.62, 0.022);
    const front = new THREE.Mesh(boardGeo, materials.cautionSign);
    front.position.set(0, 0.29, 0.11);
    front.rotation.x = -0.34;
    g.add(front);

    const back = new THREE.Mesh(boardGeo, materials.cautionSign);
    back.position.set(0, 0.29, -0.11);
    back.rotation.x = 0.34;
    g.add(back);

    addLodObject(g, 'CAUTION SIGN');
    addBoxCollider(x, z, 0.22, 0.22, rotY, true);
}

function createExitSign(x, y, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.07), materials.exitHousing);
    g.add(housing);

    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.41, 0.19), materials.exitFace);
    face.position.z = 0.037;
    g.add(face);

    const reverse = face.clone();
    reverse.rotation.y = Math.PI;
    reverse.position.z *= -1;
    g.add(reverse);
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.04), materials.exitHousing);
    rod.position.y = 0.22;
    g.add(rod);

    const glow = new THREE.PointLight(0xff2c1f, 0.55, 3.8);
    glow.position.set(0, -0.05, 0.25);
    g.add(glow);

    addLodObject(g, 'EXIT SIGN');
}

function createFilingCabinet(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.58), materials.cartSteel);
    base.position.set(0, 0.03, -0.01);
    g.add(base);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.28, 0.62), materials.cabinetMetal);
    body.position.set(0, 0.70, 0);
    g.add(body);

    const frontGeo = new THREE.BoxGeometry(0.44, 0.275, 0.024);
    const handleGeo = new THREE.BoxGeometry(0.12, 0.016, 0.028);
    const drawerHeights = [0.22, 0.53, 0.84, 1.15];

    drawerHeights.forEach((dy, idx) => {
        const isOpen = idx === 2;
        const zOff = isOpen ? 0.20 : 0;

        const face = new THREE.Mesh(frontGeo, materials.cabinetFront);
        face.position.set(0, dy, 0.315 + zOff);
        g.add(face);

        const handle = new THREE.Mesh(handleGeo, materials.chrome);
        handle.position.set(0, dy + 0.005, 0.338 + zOff);
        g.add(handle);

        if (isOpen) {
            const tray = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.22), materials.cartSteel);
            tray.position.set(0, dy - 0.04, 0.40);
            g.add(tray);

            for (let f = 0; f < 5; f++) {
                const folder = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.23, 0.014), materials.manilaFolder);
                folder.position.set((f % 2 === 0 ? -0.008 : 0.008), dy + 0.04, 0.34 + f * 0.035);
                folder.rotation.x = -0.14 + f * 0.04;
                g.add(folder);
            }
        }
    });

    addLodObject(g, 'FILING CABINET');
    addBoxCollider(x, z, 0.28, 0.42, rotY);
}

function createWaterCooler(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.96, 0.34), materials.coolerBody);
    base.position.set(0, 0.48, 0);
    g.add(base);

    const alcove = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.21, 0.035), materials.cartSteel);
    alcove.position.set(0, 0.72, 0.16);
    g.add(alcove);

    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.028, 0.095), materials.crtDark);
    tray.position.set(0, 0.605, 0.19);
    g.add(tray);

    const cold = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.045, 0.04), materials.spigotCold);
    cold.position.set(-0.055, 0.785, 0.185);
    g.add(cold);

    const hot = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.045, 0.04), materials.spigotHot);
    hot.position.set(0.055, 0.785, 0.185);
    g.add(hot);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.06, 16), materials.coolerBody);
    collar.position.set(0, 0.99, 0);
    g.add(collar);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.082, 0.10, 14), materials.coolerJug);
    neck.position.set(0, 1.03, 0);
    g.add(neck);

    const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.138, 0.40, 18), materials.coolerJug);
    jug.position.set(0, 1.28, 0);
    g.add(jug);

    const ribGeo = new THREE.TorusGeometry(0.138, 0.009, 6, 18);
    ribGeo.rotateX(Math.PI / 2);
    [1.18, 1.28, 1.38].forEach((ry) => {
        const rib = new THREE.Mesh(ribGeo, materials.coolerJug);
        rib.position.set(0, ry, 0);
        g.add(rib);
    });

    const jugTop = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.138, 0.055, 18), materials.coolerJug);
    jugTop.position.set(0, 1.505, 0);
    g.add(jugTop);

    const water = new THREE.Mesh(new THREE.CylinderGeometry(0.124, 0.124, 0.27, 16), materials.coolerWater);
    water.position.set(0, 1.215, 0);
    g.add(water);

    addLodObject(g, 'WATER COOLER');
    addBoxCollider(x, z, 0.24, 0.24, rotY);
}

function createCRTMonitorCart(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const wheelGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.026, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    [[-0.27, -0.20], [0.27, -0.20], [-0.27, 0.20], [0.27, 0.20]].forEach(([wx, wz]) => {
        const w = new THREE.Mesh(wheelGeo, materials.crtDark);
        w.position.set(wx, 0.04, wz);
        g.add(w);
    });

    const legGeo = new THREE.BoxGeometry(0.028, 0.86, 0.028);
    [[-0.27, -0.20], [0.27, -0.20], [-0.27, 0.20], [0.27, 0.20]].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(legGeo, materials.cartSteel);
        leg.position.set(lx, 0.48, lz);
        g.add(leg);
    });

    const shelfGeo = new THREE.BoxGeometry(0.62, 0.032, 0.48);
    [0.11, 0.50, 0.90].forEach((sy) => {
        const shelf = new THREE.Mesh(shelfGeo, materials.cartSteel);
        shelf.position.set(0, sy, 0);
        g.add(shelf);
    });

    const vcr = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.28), materials.crtDark);
    vcr.position.set(0, 0.56, 0);
    g.add(vcr);
    const tapeSlot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.024, 0.015), materials.cartSteel);
    tapeSlot.position.set(-0.07, 0.568, 0.142);
    g.add(tapeSlot);
    const vcrLed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.012), materials.crtLed);
    vcrLed.position.set(0.15, 0.56, 0.142);
    g.add(vcrLed);

    const frontHousing = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.42, 0.25), materials.crtBeige);
    frontHousing.position.set(0, 1.126, 0.06);
    g.add(frontHousing);

    const rearTube = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.32, 0.23), materials.crtBeige);
    rearTube.position.set(0, 1.11, -0.14);
    g.add(rearTube);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.33, 0.016), materials.crtDark);
    bezel.position.set(0, 1.145, 0.185);
    g.add(bezel);

    const isAnomalyTV = hashCell(Math.round(x * 100) + 383, Math.round(z * 100) - 73) < .05;
    let screenMaterial = materials.crtGlass;
    let anomalyCanvas = null;
    let anomalyTexture = null;
    let anomalyContext = null;
    if (isAnomalyTV) {
        anomalyCanvas = document.createElement('canvas');
        anomalyCanvas.width = 256;
        anomalyCanvas.height = 192;
        anomalyContext = anomalyCanvas.getContext('2d');
        anomalyContext.fillStyle = '#071412';
        anomalyContext.fillRect(0, 0, 256, 192);
        anomalyContext.fillStyle = '#9de6c2';
        anomalyContext.font = 'bold 20px VT323, monospace';
        anomalyContext.textAlign = 'center';
        anomalyContext.fillText('NO SIGNAL', 128, 100);
        anomalyTexture = new THREE.CanvasTexture(anomalyCanvas);
        anomalyTexture.encoding = THREE.sRGBEncoding;
        screenMaterial = new THREE.MeshBasicMaterial({ map: anomalyTexture, toneMapped: false });
    }
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.29), screenMaterial);
    screen.position.set(0, 1.145, 0.195);
    g.add(screen);
    if (isAnomalyTV) {
        anomalyTVs.push({ screen, canvas: anomalyCanvas, ctx: anomalyContext, texture: anomalyTexture, triggered: false, drawTimer: 0 });
    }

    const ctrlBar = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.036, 0.014), materials.cartSteel);
    ctrlBar.position.set(0, 0.952, 0.186);
    g.add(ctrlBar);

    const pwrLed = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.012, 0.012), materials.crtLed);
    pwrLed.position.set(0.18, 0.952, 0.195);
    g.add(pwrLed);

    addLodObject(g, 'CAMERA MONITOR');
    addBoxCollider(x, z, 0.34, 0.28, rotY);
}

function createMopBucket(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const wheelGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.02, 8);
    wheelGeo.rotateZ(Math.PI / 2);
    [[-0.14, -0.16], [0.14, -0.16], [-0.14, 0.16], [0.14, 0.16]].forEach(([wx, wz]) => {
        const w = new THREE.Mesh(wheelGeo, materials.crtDark);
        w.position.set(wx, 0.028, wz);
        g.add(w);
    });

    const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.40), materials.mopYellow);
    bottom.position.set(0, 0.065, 0);
    g.add(bottom);

    const sideGeo = new THREE.BoxGeometry(0.03, 0.28, 0.40);
    [-0.155, 0.155].forEach((sx) => {
        const wall = new THREE.Mesh(sideGeo, materials.mopYellow);
        wall.position.set(sx, 0.21, 0);
        g.add(wall);
    });
    const endGeo = new THREE.BoxGeometry(0.34, 0.28, 0.03);
    [-0.195, 0.195].forEach((ez) => {
        const wall = new THREE.Mesh(endGeo, materials.mopYellow);
        wall.position.set(0, 0.21, ez);
        g.add(wall);
    });

    const water = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.36), materials.dirtyWater);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0.23, 0);
    g.add(water);

    const wringer = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.19, 0.17), materials.mopYellow);
    wringer.position.set(0, 0.37, -0.12);
    g.add(wringer);

    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), materials.chrome);
    lever.position.set(0.15, 0.50, -0.12);
    lever.rotation.z = -0.22;
    g.add(lever);

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.075, 8), materials.crtDark);
    grip.position.set(0.188, 0.66, -0.12);
    grip.rotation.z = -0.22;
    g.add(grip);

    const mopGroup = new THREE.Group();
    mopGroup.position.set(0.03, 0.22, 0.07);
    mopGroup.rotation.set(0.22, 0, -0.14);

    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.095, 0), materials.mopCotton);
    head.scale.set(1.1, 0.72, 1.15);
    mopGroup.add(head);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 1.28, 8), materials.mopWood);
    handle.position.set(0, 0.65, 0);
    mopGroup.add(handle);

    const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.07, 8), materials.chrome);
    clamp.position.set(0, 0.08, 0);
    mopGroup.add(clamp);

    g.add(mopGroup);
    addLodObject(g, 'MOP BUCKET');
    addBoxCollider(x, z, 0.26, 0.28, rotY, true);
}

function createOfficePlant(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.15, 0.38, 12), materials.plantPot);
    pot.position.set(0, 0.19, 0);
    g.add(pot);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.228, 0.216, 0.048, 12), materials.plantPot);
    rim.position.set(0, 0.37, 0);
    g.add(rim);

    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.025, 12), materials.soil);
    soil.position.set(0, .39, 0);
    g.add(soil);

    const stems = [
        { h: 0.56, lx: -0.05, lz: 0.04, rx: 0.12, rz: 0.14 },
        { h: 0.78, lx: 0.06, lz: -0.04, rx: -0.10, rz: -0.12 },
        { h: 1.02, lx: -0.01, lz: -0.01, rx: 0.04, rz: 0.02 }
    ];

    // A folded blade with a raised vein and drooping tip.
    const leafGeo = new THREE.BufferGeometry();
    leafGeo.setAttribute('position',new THREE.Float32BufferAttribute([
        0,0,0, -.044,.016,.14, 0,.032,.14, .044,.016,.14,
        -.032,-.009,.29, 0,.005,.29, .032,-.009,.29, 0,-.092,.43
    ],3));
    leafGeo.setIndex([0,1,2,0,2,3,1,4,5,1,5,2,2,5,6,2,6,3,4,7,5,5,7,6]);
    leafGeo.computeVertexNormals();
    materials.plantLeaf.side = THREE.DoubleSide;
    stems.forEach((st) => {
        const trunkPivot = new THREE.Group();
        trunkPivot.position.set(st.lx, 0.35, st.lz);
        trunkPivot.rotation.set(st.rx, 0, st.rz);

        const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(0.016, 0.026, st.h, 6),
            materials.plantStem
        );
        trunk.position.y = st.h * 0.5;
        trunkPivot.add(trunk);

        for (let f = 0; f < 8; f++) {
            const yaw = (f / 8) * Math.PI * 2 + st.h;
            const leafBase = new THREE.Group();
            leafBase.position.y = st.h - 0.04 + (f % 2) * 0.05;
            leafBase.rotation.order = 'YXZ';
            leafBase.rotation.y = yaw;
            leafBase.rotation.x = -0.35 - (f % 3) * 0.16;

            const blade = new THREE.Mesh(leafGeo, materials.plantLeaf);
            blade.scale.z = .8 + .09 * (f % 4);
            leafBase.add(blade);
            trunkPivot.add(leafBase);
        }

        g.add(trunkPivot);
    });

    addLodObject(g, 'OFFICE PLANT');
    addBoxCollider(x, z, 0.26, 0.26, rotY, true);
}

function createStepLadder(x, z, rotY) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const frontRailGeo = new THREE.BoxGeometry(0.028, 1.56, 0.056);
    [-0.23, 0.23].forEach((rx) => {
        const rail = new THREE.Mesh(frontRailGeo, materials.ladderAlum);
        rail.position.set(rx, 0.76, 0.14);
        rail.rotation.x = -0.18;
        g.add(rail);
    });

    const rearRailGeo = new THREE.BoxGeometry(0.024, 1.56, 0.042);
    [-0.23, 0.23].forEach((rx) => {
        const rail = new THREE.Mesh(rearRailGeo, materials.ladderAlum);
        rail.position.set(rx, 0.76, -0.15);
        rail.rotation.x = 0.19;
        g.add(rail);
    });

    const stepGeo = new THREE.BoxGeometry(0.45, 0.022, 0.092);
    [0.30, 0.59, 0.88, 1.17].forEach((sy) => {
        const step = new THREE.Mesh(stepGeo, materials.ladderAlum);
        const sz = 0.14 - (sy - 0.76) * Math.sin(0.18);
        step.position.set(0, sy, sz + 0.01);
        g.add(step);
    });

    const braceGeo = new THREE.BoxGeometry(0.45, 0.022, 0.022);
    [0.42, 0.96].forEach((by) => {
        const bz = -0.15 + (by - 0.76) * Math.sin(0.19);
        const brace = new THREE.Mesh(braceGeo, materials.ladderAlum);
        brace.position.set(0, by, bz);
        g.add(brace);
    });

    const spreadGeo = new THREE.BoxGeometry(0.012, 0.02, 0.28);
    [-0.248, 0.248].forEach((sx) => {
        const spread = new THREE.Mesh(spreadGeo, materials.chrome);
        spread.position.set(sx, 0.78, -0.005);
        g.add(spread);
    });

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.048, 0.17), materials.ladderCap);
    topCap.position.set(0, 1.535, 0);
    g.add(topCap);

    addLodObject(g, 'STEP LADDER');
    addBoxCollider(x, z, 0.34, 0.36, rotY);
}

function createRebarMonster(x, z, rotY) {
    const creature = window.createRebarMonsterModel(x, z, rotY, materials.rebar);
    creature.userData.interactionLabel = 'REBAR FIGURE';
    creature.userData.bodyCollider = addBoxCollider(x, z, 0.42, 0.42);
    creature.userData.huntPath = [];
    creature.userData.huntPathIndex = 1;
    creature.userData.huntTimer = 0;
    creature.userData.pauseUntil = state.elapsedSeconds + 8;
    creature.userData.alertUntil = 0;
    creature.userData.lastSeen = new THREE.Vector3();
    creature.userData.seesPlayer = false;
    creature.userData.huntGoal = '';
    creature.userData.hunterActive = true;
    creature.userData.stunnedUntil = 0;
    creature.userData.strideDistance = 0;
    const shade = new THREE.Mesh(sharedGeos.contact,materials.contact);
    shade.scale.set(1.35,1,1.05);
    shade.position.y = .009;
    shade.raycast = () => {};
    creature.add(shade);
    creature.userData.groundShade = shade;
    const arcMaterial = new THREE.LineBasicMaterial({
        color: 0x9deeff, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false
    });
    const arcGeometry = new THREE.BufferGeometry();
    const arcPositions = new Float32Array(8 * 4 * 2 * 3);
    arcGeometry.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
    const shockArcs = new THREE.LineSegments(arcGeometry, arcMaterial);
    shockArcs.name = 'electric stun arcs';
    shockArcs.visible = false;
    shockArcs.frustumCulled = false;
    creature.add(shockArcs);
    creature.userData.shockArcs = shockArcs;
    creature.userData.shockArcPositions = arcPositions;
    creature.userData.shockArcTimer = 0;
    levelGroup.add(creature);
    rebarMonsters.push(creature);
    return creature;
}

function updateMonsterShockVisual(creature, behavior, dt) {
    const arcs = creature.userData.shockArcs;
    if (!arcs) return;
    const active = behavior === 'stunned' && creature.userData.stunnedUntil > state.elapsedSeconds;
    arcs.visible = active;
    if (!active) return;
    creature.userData.shockArcTimer -= dt;
    if (creature.userData.shockArcTimer > 0) return;
    creature.userData.shockArcTimer = 0.045;
    const positions = creature.userData.shockArcPositions;
    let offset = 0;
    for (let arc = 0; arc < 8; arc++) {
        const centerX = (Math.random() - 0.5) * 0.62;
        const centerZ = (Math.random() - 0.5) * 0.34;
        const yStart = 0.68 + Math.random() * 0.95;
        let prevX = centerX;
        let prevY = yStart;
        let prevZ = centerZ;
        for (let segment = 0; segment < 4; segment++) {
            const nextX = centerX + (Math.random() - 0.5) * 0.62;
            const nextY = yStart + (segment + 1) * (0.10 + Math.random() * 0.08);
            const nextZ = centerZ + (Math.random() - 0.5) * 0.42;
            positions[offset++] = prevX; positions[offset++] = prevY; positions[offset++] = prevZ;
            positions[offset++] = nextX; positions[offset++] = nextY; positions[offset++] = nextZ;
            prevX = nextX; prevY = nextY; prevZ = nextZ;
        }
    }
    arcs.geometry.attributes.position.needsUpdate = true;
}
function setActiveGramophone(entry) {
    if (!entry) return;
    activeGramophone = entry;
    gramophonePosition.set(entry.x, 1.0, entry.z);
    gramophoneRecord = entry.record;
}

function activateGramophone(entry, refreshAudio = false) {
    if (!entry) return;
    setActiveGramophone(entry);
    if (refreshAudio && soundEngine.initialized) {
        soundEngine.updateSpatialAudio(state.pos, state.yaw, state.pitch, gramophonePosition);
    }
}

function createGramophone(x, z, rotY, options = {}) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;

    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.58), materials.gramophoneWood);
    cabinet.position.y = 0.30;
    g.add(cabinet);
    const lowerPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.07, 0.62), materials.gramophoneBlack);
    lowerPlinth.position.y = 0.055;
    g.add(lowerPlinth);
    // Brass-edged feet and corner caps give the cabinet a furniture-like silhouette.
    for (const fx of [-0.29, 0.29]) for (const fz of [-0.23, 0.23]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.13), materials.gramophoneWood);
        foot.position.set(fx, 0.025, fz);
        g.add(foot);
        const footBand = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.018, 0.135), materials.gramophoneBrass);
        footBand.position.set(fx, 0.065, fz);
        g.add(footBand);
    }
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.055, 0.61), materials.gramophoneTrim);
    lid.position.y = 0.595;
    g.add(lid);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.026, 0.54), materials.gramophoneWood);
    deck.position.y = 0.635;
    g.add(deck);

    const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.025, 32), materials.gramophoneTrim);
    platter.position.set(-0.035, 0.663, -0.02);
    g.add(platter);
    const record = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.245, 0.012, 32), materials.gramophoneBlack);
    record.position.set(-0.035, 0.682, -0.02);
    g.add(record);
    const label = new THREE.Mesh(new THREE.CircleGeometry(0.071, 28), new THREE.MeshStandardMaterial({ color: 0x873a25, roughness: 0.78 }));
    label.rotation.x = -Math.PI / 2;
    label.position.y = 0.007;
    record.add(label);
    const labelRing = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.003, 5, 24), materials.gramophoneBrass);
    labelRing.rotation.x = Math.PI / 2;
    labelRing.position.y = 0.009;
    record.add(labelRing);
    const labelDot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 12), materials.gramophoneBrass);
    labelDot.position.y = 0.009;
    record.add(labelDot);
    // Fine concentric grooves make the spinning disc read as a shellac record.
    for (let i = 0; i < 7; i++) {
        const groove = new THREE.Mesh(new THREE.TorusGeometry(0.095 + i * 0.019, 0.0015, 4, 36), materials.gramophoneTrim);
        groove.rotation.x = Math.PI / 2;
        groove.position.y = 0.0075;
        record.add(groove);
    }
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.045, 10), materials.gramophoneBrass);
    spindle.position.set(-0.035, 0.699, -0.02);
    g.add(spindle);

    const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.25, 0.70, -0.18),
        new THREE.Vector3(0.31, 0.78, -0.14),
        new THREE.Vector3(0.30, 0.84, 0.00),
        new THREE.Vector3(0.19, 0.87, 0.06)
    ]);
    const tonearmPivot = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.028, 18), materials.gramophoneBrass);
    tonearmPivot.position.set(0.25, 0.663, -0.18);
    g.add(tonearmPivot);
    const pivotCap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 14), materials.gramophoneBlack);
    pivotCap.position.set(0.25, 0.684, -0.18);
    g.add(pivotCap);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 16, 0.012, 6, false), materials.gramophoneBrass));
    const soundbox = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.055, 16), materials.gramophoneBrass);
    soundbox.rotation.x = Math.PI / 2;
    soundbox.position.set(0.18, 0.86, 0.06);
    g.add(soundbox);
    const soundboxCap = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.058, 16), materials.gramophoneBlack);
    soundboxCap.rotation.x = Math.PI / 2;
    soundboxCap.position.set(0.18, 0.86, 0.091);
    g.add(soundboxCap);
    const stylusCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.18, 0.825, 0.06),
        new THREE.Vector3(0.17, 0.77, 0.052),
        new THREE.Vector3(0.155, 0.70, 0.035)
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(stylusCurve, 8, 0.004, 5, false), materials.gramophoneBlack));
    const stylusTip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), materials.gramophoneBrass);
    stylusTip.position.set(0.155, 0.692, 0.035);
    g.add(stylusTip);

    // Horn stand bolts to the rear-left cabinet corner and arches above the platter.
    const hornStandPlate = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.024, 0.105), materials.gramophoneBrass);
    hornStandPlate.position.set(-0.30, 0.66, -0.20);
    g.add(hornStandPlate);
    const hornStandCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.30, 0.672, -0.20),
        new THREE.Vector3(-0.30, 0.79, -0.20),
        new THREE.Vector3(-0.27, 0.89, -0.15),
        new THREE.Vector3(-0.15, 0.96, -0.02),
        new THREE.Vector3(0.02, 0.95, 0.022)
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(hornStandCurve, 24, 0.024, 8, false), materials.gramophoneBrass));
    const hornThroatCollar = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.012, 6, 18), materials.gramophoneTrim);
    hornThroatCollar.position.set(0.02, 0.95, 0.022);
    hornThroatCollar.rotation.x = Math.PI / 2;
    g.add(hornThroatCollar);
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.07, 0.48, 24, 1, true), materials.gramophoneBrass);
    horn.position.set(0.02, 1.13, 0.18);
    horn.rotation.x = 0.72;
    g.add(horn);
    const hornInterior = new THREE.Mesh(
        new THREE.CylinderGeometry(0.326, 0.074, 0.474, 32, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x8f6e39, roughness: 0.42, metalness: 0.58, side: THREE.DoubleSide })
    );
    hornInterior.position.copy(horn.position);
    hornInterior.rotation.copy(horn.rotation);
    g.add(hornInterior);
    const hornLip = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.018, 8, 28), materials.gramophoneBrass);
    hornLip.position.set(0.02, 1.30, 0.34);
    hornLip.rotation.x = Math.PI / 2 + 0.72;
    g.add(hornLip);
    const hornInside = new THREE.Mesh(new THREE.CircleGeometry(0.068, 24), materials.gramophoneBlack);
    hornInside.position.set(0.02, 0.95, 0.022);
    hornInside.rotation.x = 0.72 - Math.PI / 2;
    g.add(hornInside);
    // Rolled reinforcing beads along the horn flare catch the warm brass light.
    for (const t of [0.38, 0.68, 0.9]) {
        const radius = 0.07 + (0.34 - 0.07) * t;
        const bead = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.008, 6, 28), materials.gramophoneBrass);
        bead.rotation.x = 0.72 - Math.PI / 2;
        bead.position.set(0.02, 1.13 + (t - 0.5) * 0.48 * Math.cos(0.72), 0.18 + (t - 0.5) * 0.48 * Math.sin(0.72));
        g.add(bead);
    }

    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.12, 0.014), materials.gramophoneBrass);
    badge.position.set(0, 0.49, 0.298);
    g.add(badge);
    const badgeInset = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.072, 0.008), materials.gramophoneBlack);
    badgeInset.position.set(0, 0.49, 0.308);
    g.add(badgeInset);
    // Decorative front grille, framed in brass, with paired volume/governor knobs.
    const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.21, 0.014), materials.gramophoneBrass);
    grilleFrame.position.set(0, 0.245, 0.298);
    g.add(grilleFrame);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.17, 0.009), materials.gramophoneBlack);
    grille.position.set(0, 0.245, 0.309);
    g.add(grille);
    for (let i = 0; i < 7; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.008, 0.008), materials.gramophoneTrim);
        slat.position.set(0, 0.18 + i * 0.022, 0.316);
        g.add(slat);
    }
    for (const kx of [-0.27, 0.27]) {
        const knobBase = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.022, 14), materials.gramophoneBrass);
        knobBase.rotation.x = Math.PI / 2;
        knobBase.position.set(kx, 0.25, 0.31);
        g.add(knobBase);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), materials.gramophoneBlack);
        knob.position.set(kx, 0.25, 0.33);
        g.add(knob);
    }
    // Fine inlaid lines around the front panel and lid edge.
    const frontPinstripe = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.012, 0.008), materials.gramophoneBrass);
    frontPinstripe.position.set(0, 0.565, 0.298);
    g.add(frontPinstripe);
    const lidInlay = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.006, 0.008), materials.gramophoneBrass);
    lidInlay.position.set(0, 0.65, 0.24);
    g.add(lidInlay);
    const crank = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.20, 8), materials.gramophoneBrass);
    crank.rotation.z = Math.PI / 2;
    crank.position.set(0.39, 0.43, -0.12);
    g.add(crank);
    const crankHub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.035, 14), materials.gramophoneBrass);
    crankHub.rotation.z = Math.PI / 2;
    crankHub.position.set(0.39, 0.43, -0.12);
    g.add(crankHub);
    const crankHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 8), materials.gramophoneBrass);
    crankHandle.rotation.x = Math.PI / 2;
    crankHandle.position.set(0.46, 0.43, -0.01);
    g.add(crankHandle);
    const crankGrip = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), materials.gramophoneBlack);
    crankGrip.position.set(0.46, 0.43, 0.055);
    g.add(crankGrip);

    const entry = {
        kind: options.kind || 'special',
        roomKey: options.roomKey || null,
        x,
        z,
        record,
        lod: null,
        target: null
    };
    const gramophoneLod = addLodObject(g, 'GRAMOPHONE');
    entry.lod = gramophoneLod;
    const gramophoneTarget = interactionTargets.find((target) => target.object === gramophoneLod);
    if (gramophoneTarget) {
        gramophoneTarget.key = 'E';
        gramophoneTarget.silentClick = true;
        gramophoneTarget.gramophone = entry;
        gramophoneTarget.action = () => {
            // Using a gramophone moves the spatial audio source to it,
            // changes the track, and leaves that record spinning.
            activateGramophone(entry, true);
            Net.record(entry);
            soundEngine.changeGramophoneTrack();
            showToast('GRAMOPHONE TRACK CHANGED');
        };
        entry.target = gramophoneTarget;
    }
    gramophones.push(entry);
    if (options.activate || !activeGramophone) setActiveGramophone(entry);
    addBoxCollider(x, z, 0.42, 0.36, rotY);
    return entry;
}

// =========================================================================
// 8. PROCEDURAL LEVEL 0 MAZE & PROP SHOWCASE PLACEMENT
// =========================================================================
function cellToWorld(cx, cz) {
    return {
        x: cx * CONFIG.cellSize,
        z: cz * CONFIG.cellSize
    };
}

function positiveModulo(value, divisor) {
    return ((value % divisor) + divisor) % divisor;
}

function hashCell(x, z) {
    let hash = worldSeed ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
    hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function getRoomPlan(roomGridX, roomGridZ) {
    const key = `${roomGridX},${roomGridZ}`;
    if (roomPlans.has(key)) return roomPlans.get(key);
    const chance = hashCell(roomGridX * 97 + 31, roomGridZ * 131 - 47);
    if (chance < 0.63) {
        roomPlans.set(key, null);
        return null;
    }

    const baseX = roomGridX * 8;
    const corridorZ = roomGridZ * 8;
    // Keep the wall shell and a continuous route around it inside this sector.
    const width = 3, depth = 3;
    const xStart = baseX + 3;
    const zStart = corridorZ + 3;
    const plan = {
        id:key,
        surveyType:Math.floor(hashCell(roomGridX+283,roomGridZ-419)*surveyRoomTypes.length),
        xStart,
        zStart,
        width,
        depth,
        doorX: xStart + Math.floor(width / 2),
        corridorZ,
        interiorType: (() => {
            const featureRoll = hashCell(roomGridX * 109 + 7, roomGridZ * 173 + 19);
            return featureRoll < 0.42 ? 'squeeze' : featureRoll < 0.76 ? 'pillars' : 'open';
        })()
    };
    roomPlans.set(key, plan);
    return plan;
}

function chooseSpecialRoom(saltX, saltZ, excludedKey = null, minimumDistance = 38) {
    const excluded = excludedKey instanceof Set ? excludedKey
        : new Set(Array.isArray(excludedKey) ? excludedKey : (excludedKey ? [excludedKey] : []));
    const candidates = [];
    for (let gx = -4; gx <= 4; gx++) {
        for (let gz = -4; gz <= 4; gz++) {
            const key = `${gx},${gz}`;
            if (excluded.has(key) || !getRoomPlan(gx, gz)) continue;
            const centerX = (gx * 8 + 4) * CONFIG.cellSize;
            const centerZ = (gz * 8 + 4) * CONFIG.cellSize;
            const distance = Math.hypot(centerX, centerZ);
            if (distance < minimumDistance || distance > 94) continue;
            candidates.push({ gx, gz, key, score: hashCell(gx * 97 + saltX, gz * 131 + saltZ) });
        }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.length ? candidates[0] : null;
}

function chooseSpecialRooms(salts, count, excludedKeys = null, minimumDistance = 38) {
    const chosen = [];
    const excluded = new Set(excludedKeys || []);
    for (const [saltX, saltZ, minDistance] of salts) {
        if (chosen.length >= count) break;
        const pick = chooseSpecialRoom(saltX, saltZ, excluded, minDistance || minimumDistance);
        if (!pick) continue;
        chosen.push(pick);
        excluded.add(pick.key);
    }
    return chosen;
}

function spawnSpecialRoomObjectsForChunk(startX, endX, startZ, endZ) {
    const gramophoneKeys = gramophoneRoomKeys.length ? gramophoneRoomKeys
        : (gramophoneRoomKey ? [gramophoneRoomKey] : []);
    for (const key of gramophoneKeys) {
        const [gx, gz] = key.split(',').map(Number);
        const plan = getRoomPlan(gx, gz);
        if (!plan) continue;
        const x = plan.xStart + plan.width - 1;
        const z = plan.zStart + plan.depth - 1;
        if (x < startX || x >= endX || z < startZ || z >= endZ) continue;
        if (gramophones.some((entry) => entry.roomKey === key && entry.lod)) continue;
        const point = cellToWorld(x, z);
        const rotation = hashCell(gx + 311, gz - 229) * Math.PI * 2;
        createGramophone(point.x, point.z, rotation, { kind: 'special', roomKey: key });
    }
    if (monsterRoomKey) {
        const [gx, gz] = monsterRoomKey.split(',').map(Number);
        const plan = getRoomPlan(gx, gz);
        if (plan) {
            const x = plan.xStart;
            const z = plan.zStart + plan.depth - 1;
            if (x >= startX && x < endX && z >= startZ && z < endZ) {
                const point = cellToWorld(x, z);
                const rotation = hashCell(gx + 607, gz - 229) * Math.PI * 2;
                Net.born(createRebarMonster(point.x, point.z, rotation), 'home');
            }
        }
    }
}

function isSpecialRoomObjectCell(cx, cz) {
    const key = `${Math.floor(cx / 8)},${Math.floor(cz / 8)}`;
    const isGramophoneRoom = key === gramophoneRoomKey || gramophoneRoomKeys.includes(key);
    if (!isGramophoneRoom && key !== monsterRoomKey) return false;
    const [gx, gz] = key.split(',').map(Number);
    const plan = getRoomPlan(gx, gz);
    if (!plan) return false;
    const objectX = isGramophoneRoom ? plan.xStart + plan.width - 1 : plan.xStart;
    const objectZ = plan.zStart + plan.depth - 1;
    return cx === objectX && cz === objectZ;
}

function isRoomCell(cx, cz) {
    const plan = getRoomPlan(Math.floor(cx / 8), Math.floor(cz / 8));
    if (!plan) return false;
    const inRoom = cx >= plan.xStart && cx < plan.xStart + plan.width && cz >= plan.zStart && cz < plan.zStart + plan.depth;
    const inEntry = cx === plan.doorX && cz > plan.corridorZ && cz < plan.zStart;
    return inRoom || inEntry;
}

function getRoomDoorAt(cx, cz) {
    const plan = getRoomPlan(Math.floor(cx / 8), Math.floor(cz / 8));
    return plan && plan.doorX === cx && plan.zStart - 1 === cz ? plan : null;
}

function placeSurveyPlaque(plan,x,z) {
    const type = surveyRoomTypes[plan.surveyType];
    if (!materials.surveyPlaques) {
        materials.surveyPlaques = surveyRoomTypes.map(({label,sign}) => {
            const canvas = document.createElement('canvas');
            canvas.width = 256;
            canvas.height = 112;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#21241b';
            ctx.fillRect(0,0,256,112);
            ctx.fillStyle = '#a99f7d';
            ctx.fillRect(4,4,248,104);
            ctx.fillStyle = sign;
            ctx.fillRect(8,8,240,96);
            ctx.fillStyle = '#d8d1a8';
            ctx.textAlign = 'center';
            ctx.font = 'bold 36px monospace';
            ctx.fillText(label,128,66,195);
            ctx.fillRect(44,81,168,1);
            for (const sx of [20,236]) {
                ctx.fillStyle = '#24251b';
                ctx.beginPath(); ctx.arc(sx,56,5,0,Math.PI*2); ctx.fill();
                ctx.fillStyle = '#bbb694'; ctx.fillRect(sx-3,55,6,1);
            }
            for (let i=0;i<190;i++) {
                ctx.fillStyle = i%3 ? '#221b1124' : '#fff6ca21';
                const px = 9 + (i*97)%238, py = 9 + (i*37)%94;
                ctx.fillRect(px,py,1+(i%4),1);
            }
            const map = new THREE.CanvasTexture(canvas);
            map.encoding = THREE.sRGBEncoding;
            return new THREE.MeshStandardMaterial({map,roughness:.71,metalness:.23});
        });
        sharedGeos.surveyPlaque = new THREE.PlaneGeometry(.365,.16);
    }
    const mesh = new THREE.Mesh(sharedGeos.surveyPlaque,materials.surveyPlaques[plan.surveyType]);
    mesh.position.set(x,1.57,z);
    mesh.receiveShadow = true;
    levelGroup.add(mesh);
    interactionTargets.push({object:mesh,label:'SURVEY '+type.label,holdDuration:.56,
        action:() => recordSurveyRoom(plan,'plaque')});
}

function createRoomWallDrawing(roomGX, roomGZ, plan, bounds) {
    if (hashCell(roomGX * 181 + 83, roomGZ * 149 - 61) >= 0.1) return;
    const centerX = plan.xStart + Math.floor(plan.width / 2);
    const centerZ = plan.zStart + Math.floor(plan.depth / 2);
    const candidates = [
        { x: centerX, z: plan.zStart - 1, face: 'north' },
        { x: centerX, z: plan.zStart + plan.depth, face: 'south' },
        { x: plan.xStart - 1, z: centerZ, face: 'west' },
        { x: plan.xStart + plan.width, z: centerZ, face: 'east' }
    ];
    const startIndex = Math.floor(hashCell(roomGX + 531, roomGZ - 347) * candidates.length);
    let selected = null;
    for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[(startIndex + i) % candidates.length];
        if (!isCellOpen(candidate.x, candidate.z)) { selected = candidate; break; }
    }
    if (!selected || selected.x < bounds.startX || selected.x >= bounds.endX || selected.z < bounds.startZ || selected.z >= bounds.endZ) return;

    const world = cellToWorld(selected.x, selected.z);
    const half = CONFIG.cellSize * 0.5;
    const count = window.backroomsWallArtCount || 0;
    if (!count || !window.createBackroomsWallArtCanvas) return;
    const artIndex = Math.floor(hashCell(roomGX - 97, roomGZ + 223)*count);
    const artVariants = materials.wallDrawingVariants;
    if (!artVariants.has(artIndex)) {
        const texture = new THREE.CanvasTexture(window.createBackroomsWallArtCanvas(artIndex));
        texture.encoding = THREE.sRGBEncoding;
        artVariants.set(artIndex,new THREE.MeshBasicMaterial({
            map:texture, transparent:true, alphaTest:.04, depthWrite:false, toneMapped:false
        }));
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(.76,1.02),artVariants.get(artIndex));
    mesh.position.y = 1.72;
    if (selected.face === 'north') {
        mesh.position.set(world.x, 1.72, world.z + half + 0.012);
    } else if (selected.face === 'south') {
        mesh.position.set(world.x, 1.72, world.z - half - 0.012);
        mesh.rotation.y = Math.PI;
    } else if (selected.face === 'west') {
        mesh.position.set(world.x + half + 0.012, 1.72, world.z);
        mesh.rotation.y = Math.PI / 2;
    } else {
        mesh.position.set(world.x - half - 0.012, 1.72, world.z);
        mesh.rotation.y = -Math.PI / 2;
    }
    mesh.renderOrder = 2;
    mesh.userData.isRoomWallDrawing = true;
    levelGroup.add(mesh);
    interactionTargets.push({object:mesh,label:'LOG WALL MARK',holdDuration:.64,
        action:() => recordSurveyRoom(plan,'mark')});
}

function createRoomDrawingsForChunk(startX, endX, startZ, endZ) {
    const bounds = { startX, endX, startZ, endZ };
    for (let gx = Math.floor(startX / 8) - 1; gx <= Math.floor(endX / 8) + 1; gx++) {
        for (let gz = Math.floor(startZ / 8) - 1; gz <= Math.floor(endZ / 8) + 1; gz++) {
            const plan = getRoomPlan(gx, gz);
            if (plan) createRoomWallDrawing(gx, gz, plan, bounds);
        }
    }
}

function createRoomInteriorStructuresForChunk(startX, endX, startZ, endZ) {
    const minGX = Math.floor(startX / 8);
    const maxGX = Math.floor((endX - 1) / 8);
    const minGZ = Math.floor(startZ / 8);
    const maxGZ = Math.floor((endZ - 1) / 8);
    for (let gx = minGX; gx <= maxGX; gx++) {
        for (let gz = minGZ; gz <= maxGZ; gz++) {
            const plan = getRoomPlan(gx, gz);
            if (!plan || plan.interiorType === 'open') continue;
            const cx = plan.xStart + Math.floor(plan.width / 2);
            const cz = plan.zStart + Math.floor(plan.depth / 2);
            if (cx < startX || cx >= endX || cz < startZ || cz >= endZ) continue;
            const center = cellToWorld(cx, cz);
            const addStructure = (width, depth, x, z) => {
                const mesh = new THREE.Mesh(sharedGeos.wallUnit, materials.wallVariants[0]);
                mesh.position.set(x, CONFIG.wallHeight * 0.5, z);
                mesh.scale.set(width, CONFIG.wallHeight, depth);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                levelGroup.add(mesh);
                addBoxCollider(x, z, width * 0.5, depth * 0.5).isWall = true;
            };
            if (plan.interiorType === 'squeeze') {
                // Two real wall fins leave a narrow, walkable slit between them.
                const offset = 1.25;
                addStructure(0.18, 2.55, center.x - offset, center.z - 0.12);
                addStructure(0.18, 2.55, center.x + offset, center.z + 0.12);
                // Offset end returns make the opening feel like a pinched passage.
                addStructure(0.22, 0.18, center.x - 1.16, center.z - 1.22);
                addStructure(0.22, 0.18, center.x + 1.16, center.z + 1.22);
            } else {
                // Staggered wall pillars make broad rooms break into awkward bays.
                const pillar = 0.52;
                addStructure(pillar, pillar, center.x - 1.45, center.z - 0.94);
                addStructure(pillar, pillar, center.x + 1.45, center.z - 0.88);
                addStructure(pillar, pillar, center.x - 1.42, center.z + 1.12);
                addStructure(pillar, pillar, center.x + 1.44, center.z + 1.18);
            }
        }
    }
}

function isRoomFeatureCell(cx, cz) {
    if (!isRoomCell(cx, cz)) return false;
    const plan = getRoomPlan(Math.floor(cx / 8), Math.floor(cz / 8));
    if (!plan || plan.interiorType === 'open') return false;
    const centerX = plan.xStart + Math.floor(plan.width / 2);
    const centerZ = plan.zStart + Math.floor(plan.depth / 2);
    return Math.abs(cx - centerX) <= 1 && Math.abs(cz - centerZ) <= 1;
}

// Each sector spans four render chunks. Both sides of an edge use
// the same world coordinates to choose their connecting openings.
const layouts = new Map();
function passage(gx, gz, horizontal, along) {
    const seed = hashCell(gx * 67 + (horizontal ? 91 : 27), gz * 83 - 321);
    const start = 1 + Math.floor(seed * 5);
    const width = seed < .32 ? 3 : 2;
    return (along >= start && along < start + width) ||
        (seed > .65 && along === 2);
}

function sectorLayout(gx, gz) {
    const key = gx + ',' + gz;
    if (layouts.has(key)) return layouts.get(key);
    const cells = new Uint8Array(64);
    const plan = getRoomPlan(gx, gz);
    const portals = new Set();
    for (let i = 1; i <= 7; i++) {
        if (passage(gx, gz, true, i)) {
            cells[i] = 1;
            portals.add(8 + i);
        }
        if (passage(gx, gz, false, i)) {
            cells[i * 8] = 1;
            portals.add(i * 8 + 1);
        }
        if (passage(gx, gz + 1, true, i)) portals.add(56 + i);
        if (passage(gx + 1, gz, false, i)) portals.add(i * 8 + 7);
    }
    for (let z = 1; z <= 7; z++) for (let x = 1; x <= 7; x++) {
        const rim = x === 1 || x === 7 || z === 1 || z === 7;
        cells[z * 8 + x] = !plan || rim || isRoomCell(gx * 8 + x, gz * 8 + z) ? 1 : 0;
    }
    if (!plan) {
        const roll = n => hashCell(gx * 191 + n * 37, gz * 233 - n * 53);
        // Staggered office partitions, paired alcoves, column halls and doglegs.
        const patterns = [
            [[2,1,1,4],[5,4,1,4],[4,2,3,1]],
            [[1,3,3,1],[3,4,1,2],[5,2,1,3],[5,6,3,1]],
            [[2,2,1,1],[5,2,1,1],[2,5,1,1],[5,5,1,1],[7,3,1,2]],
            [[2,2,4,1],[2,3,1,2],[4,5,3,1],[6,6,1,2]],
            [[1,2,2,1],[4,1,1,3],[3,5,1,3],[5,5,2,1]],
            [[2,2,2,2],[5,5,2,2],[1,6,1,1],[7,2,1,1]]
        ];
        const turns = Math.floor(roll(2) * 4);
        const mirror = roll(3) < .5;
        const pattern = patterns[Math.floor(roll(1) * patterns.length)];
        for (const [px,pz,w,d] of pattern) {
            const changed = [];
            for (let i = px; i < px + w; i++) for (let j = pz; j < pz + d; j++) {
                let x = mirror ? 8 - i : i, z = j;
                for (let k = 0; k < turns; k++) [x,z] = [8 - z,x];
                const index = z * 8 + x;
                if (!cells[index] || portals.has(index)) continue;
                cells[index] = 0;
                changed.push(index);
            }
            // Reject partitions that isolate a pocket or cut off an exit.
            const queue = [portals.values().next().value];
            const seen = new Uint8Array(64);
            seen[queue[0]] = 1;
            for (let i = 0; i < queue.length; i++) {
                for (const n of [queue[i]-1,queue[i]+1,queue[i]-8,queue[i]+8]) {
                    if (n < 8 || !(n % 8) || !cells[n] || seen[n]) continue;
                    seen[n] = 1;
                    queue.push(n);
                }
            }
            if (cells.some((v,n) => v && n >= 8 && n % 8 && !seen[n])) {
                for (const n of changed) cells[n] = 1;
            }
        }
    }
    if (layouts.size >= 512) layouts.delete(layouts.keys().next().value);
    layouts.set(key, cells);
    return cells;
}

function isCellOpen(x, z) {
    if (Math.abs(x) <= 1 && Math.abs(z) <= 1) return true;
    const cells = sectorLayout(Math.floor(x / 8), Math.floor(z / 8));
    return cells[positiveModulo(z, 8) * 8 + positiveModulo(x, 8)] === 1;
}

function worldToMazeCell(value) {
    return Math.floor(value / CONFIG.cellSize + 0.5);
}

function monsterNavigationBlocks(minCellX, maxCellX, minCellZ, maxCellZ, creature) {
    const blocked = new Set();
    const margin = 0.34;
    const minWorldX = (minCellX - 1) * CONFIG.cellSize;
    const maxWorldX = (maxCellX + 1) * CONFIG.cellSize;
    const minWorldZ = (minCellZ - 1) * CONFIG.cellSize;
    const maxWorldZ = (maxCellZ + 1) * CONFIG.cellSize;
    for (const collider of state.colliders) {
        if (collider.enabled === false || collider.isDoorCollider || collider.isJumpable || collider === creature.userData.bodyCollider) continue;
        if (collider.maxX < minWorldX || collider.minX > maxWorldX || collider.maxZ < minWorldZ || collider.minZ > maxWorldZ) continue;
        const firstX = Math.max(minCellX, worldToMazeCell(collider.minX - margin));
        const lastX = Math.min(maxCellX, worldToMazeCell(collider.maxX + margin));
        const firstZ = Math.max(minCellZ, worldToMazeCell(collider.minZ - margin));
        const lastZ = Math.min(maxCellZ, worldToMazeCell(collider.maxZ + margin));
        for (let cx = firstX; cx <= lastX; cx++) {
            for (let cz = firstZ; cz <= lastZ; cz++) {
                const point = cellToWorld(cx, cz);
                if (point.x >= collider.minX - margin && point.x <= collider.maxX + margin &&
                    point.z >= collider.minZ - margin && point.z <= collider.maxZ + margin) {
                    blocked.add(`${cx},${cz}`);
                }
            }
        }
    }
    return blocked;
}

function findMonsterGridPath(start, goal, blocked) {
    const margin = 10;
    const minX = Math.min(start.x, goal.x) - margin;
    const maxX = Math.max(start.x, goal.x) + margin;
    const minZ = Math.min(start.z, goal.z) - margin;
    const maxZ = Math.max(start.z, goal.z) + margin;
    const key = (cell) => `${cell.x},${cell.z}`;
    const startKey = key(start);
    const goalKey = key(goal);
    const queue = [start];
    const parents = new Map([[startKey, null]]);
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let found = false;
    for (let cursor = 0; cursor < queue.length && cursor < 6000; cursor++) {
        const current = queue[cursor];
        const currentKey = key(current);
        if (currentKey === goalKey) { found = true; break; }
        for (const [dx, dz] of directions) {
            const next = { x: current.x + dx, z: current.z + dz };
            const nextKey = key(next);
            if (next.x < minX || next.x > maxX || next.z < minZ || next.z > maxZ || parents.has(nextKey)) continue;
            if (!isCellOpen(next.x, next.z) || (blocked.has(nextKey) && nextKey !== goalKey)) continue;
            parents.set(nextKey, currentKey);
            queue.push(next);
        }
    }
    if (!found) return [];
    const path = [];
    let cursor = goalKey;
    while (cursor) {
        const [x, z] = cursor.split(',').map(Number);
        path.push({ x, z });
        cursor = parents.get(cursor);
    }
    path.reverse();
    return path;
}

function updateMonsterDoorAccess(creature, dt) {
    const radiusSq = 3.0 * 3.0;
    const path = creature.userData.huntPath;
    const goal = path[creature.userData.huntPathIndex];
    for (const target of interactionTargets) {
        const door = target.object;
        if (!goal || target.label !== 'ROOM DOOR' || !door || !door.parent || door.userData.isOpen ||
            state.doorCinematic?.door === door) continue;
        if (Math.abs(goal.x*CONFIG.cellSize-door.position.x) > 1.31 ||
            (goal.z*CONFIG.cellSize-door.position.z)*(creature.position.z-door.position.z)>0) continue;
        door.getWorldPosition(interactionHit);
        if (creature.position.distanceToSquared(interactionHit) > radiusSq) continue;
        if (!creature.userData.moveSpeed ||
            (creature.userData.alertUntil>state.elapsedSeconds && !creature.userData.seesPlayer)) continue;
        door.userData.isOpen = true;
        door.userData.autoAngle = creature.position.z < interactionHit.z ? -1.46 : 1.46;
        door.userData.monsterAutoOpening = true;
        roomDoorStates.set(door.userData.roomId,{angle:door.userData.autoAngle,open:true});
        Net.door(door.userData.roomId, door.userData.autoAngle, true, true);
    }
    for (const target of interactionTargets) {
        const door = target.object;
        if (target.label !== 'ROOM DOOR' || !door || !door.parent || !door.userData.monsterAutoOpening) continue;
        const hinge = door.userData.hinge;
        const collider = door.userData.doorCollider;
        hinge.rotation.y += (door.userData.autoAngle - hinge.rotation.y) * Math.min(1, dt * 4.5);
        if (Math.abs(hinge.rotation.y) > .62) collider.enabled = false;
        if (Math.abs(hinge.rotation.y) > 1.43) {
            hinge.rotation.y = door.userData.autoAngle;
            door.userData.monsterAutoOpening = false;
        }
    }
}

const sightRay = new THREE.Raycaster();
function seesPlayer(creature, distance) {
    if (distance > 17 || distance < .001 || state.fall) return false;
    const p = creature.position;
    const forward = (state.pos.x-p.x)*Math.sin(creature.rotation.y)
        + (state.pos.z-p.z)*Math.cos(creature.rotation.y);
    if (forward < distance * .707107) return false;
    const ray = sightRay.ray;
    ray.origin.set(p.x,Math.min(2.52,p.y+2.18),p.z);
    ray.direction.subVectors(state.pos,ray.origin);
    sightRay.far = ray.direction.length();
    ray.direction.normalize();
    if (blockedByWall(ray,sightRay.far)) return false;
    for (const prop of lodObjects) {
        if (!prop.visible || ray.distanceSqToPoint(prop.position)>8 ||
            ray.origin.distanceToSquared(prop.position) > (distance+3)**2) continue;
        if (sightRay.intersectObject(prop.levels[0].object,true).length) return false;
    }
    return true;
}

function updateEncounterDialogue(creature, wasHunting, wasSeen, behavior) {
    const data = creature.userData;
    const now = state.elapsedSeconds;
    const distanceSq = creature.position.distanceToSquared(state.pos);
    if (behavior === 'stunned') return;

    if (data.recoveryVoicePending) {
        data.recoveryVoicePending = false;
        data.pendingSpeech = {kind:'recover',at:now+.25};
    }
    if (behavior === 'chasing' && data.seesPlayer && !wasSeen) {
        state.lostContactAt = 0;
        speakPlayerLine('chase');
        if (now >= (data.nextAlertSound ?? 0)) {
            soundEngine.playRebarSound(creature,'alert');
            data.nextAlertSound = now + 7.5;
        }
        if (!wasHunting && !data.pendingSpeech) {
            data.pendingSpeech = {kind:'spot',at:now+1.85};
        }
    }
    if (wasHunting && !data.wasChasing && distanceSq < 24*24) {
        state.lostContactAt = now+3;
        if (!data.pendingSpeech || data.pendingSpeech.kind === 'spot') {
            data.pendingSpeech = {kind:'search',at:now+.4};
        }
    }
    const speech = data.pendingSpeech;
    if (!speech || now < speech.at) return;
    if (now > speech.at+2 || (speech.kind === 'spot' && !data.wasChasing) ||
        (speech.kind === 'search' && data.seesPlayer)) {
        data.pendingSpeech = null;
    } else if (now >= (data.nextSpeechAt ?? 0) && distanceSq < 21*21 && !archive.audio &&
        soundEngine.playRebarSound(creature,'voice-'+speech.kind)) {
        data.pendingSpeech = null;
        data.nextSpeechAt = now+7;
    }
}

function updateMonsterHunt(creature, dt) {
    if (paused()) return 'idle';
    const data = creature.userData;
    data.seesPlayer = false;
    if (data.stunnedUntil > state.elapsedSeconds) {
        data.alertUntil = 0;
        data.huntPath.length = 0;
        data.pauseUntil = data.stunnedUntil + 1.5;
        data.moveSpeed = 0;
        data.jumpRequested = false;
        const collider = data.bodyCollider;
        collider.minX = creature.position.x - 0.42;
        collider.maxX = creature.position.x + 0.42;
        collider.minZ = creature.position.z - 0.42;
        collider.maxZ = creature.position.z + 0.42;
        return 'stunned';
    }
    if (data.provoked) {
        // It comes for whoever shot it as soon as it recovers.
        data.provoked = false;
        data.alertUntil = state.elapsedSeconds + 3;
        if (!(data.downUntil > state.elapsedSeconds - 1)) data.pauseUntil = 0;
    }
    const distanceToPlayer = Math.hypot(creature.position.x - state.pos.x, creature.position.z - state.pos.z);
    const start = { x: worldToMazeCell(creature.position.x), z: worldToMazeCell(creature.position.z) };
    const now = state.elapsedSeconds;
    const p = creature.position;
    if (distanceToPlayer>38 && data.alertUntil<=now && !data.moveSpeed) return 'idle';
    data.seesPlayer = seesPlayer(creature,distanceToPlayer);
    if (data.seesPlayer) {
        data.lastSeen.copy(state.pos);
        data.alertUntil = now + 1.85;
        data.pauseUntil = 0;
    }
    const chasing = now < data.alertUntil;
    if (chasing !== data.wasChasing) {
        data.huntPath.length = 0;
        data.huntTimer = 0;
        if (!chasing && data.wasChasing) data.pauseUntil = now + 4;
        data.wasChasing = chasing;
    }
    updateMonsterDoorAccess(creature,dt);
    if (!chasing && (distanceToPlayer > 38 || now < data.pauseUntil)) {
        data.moveSpeed = 0;
        return 'idle';
    }
    // Patrol destinations are independent of the player. Only confirmed
    // sight updates lastSeen. Losing sight freezes that destination.
    if (chasing) {
        const goal = {x:worldToMazeCell(data.lastSeen.x),z:worldToMazeCell(data.lastSeen.z)};
        const key = goal.x + ',' + goal.z;
        data.huntTimer -= dt;
        if (data.huntTimer <= 0 || key !== data.huntGoal) {
            data.huntTimer = .55;
            data.huntGoal = key;
            const blocked = monsterNavigationBlocks(start.x-9,start.x+9,start.z-9,start.z+9,creature);
            data.huntPath = findMonsterGridPath(start,goal,blocked);
            data.huntPathIndex = data.huntPath.length>1 ? 1 : 0;
        }
        if (Math.hypot(data.lastSeen.x-p.x,data.lastSeen.z-p.z)<1.02) {
            data.moveSpeed = 0;
            return data.seesPlayer ? 'chasing' : 'idle';
        }
    } else if (!data.huntPath.length) {
        const blocked = monsterNavigationBlocks(start.x-6,start.x+6,start.z-6,start.z+6,creature);
        for (let attempt=0;attempt<10;attempt++) {
            const x=start.x+Math.floor(Math.random()*9)-4, z=start.z+Math.floor(Math.random()*9)-4;
            if (!isCellOpen(x,z) || blocked.has(x+','+z) || Math.abs(x-start.x)+Math.abs(z-start.z)<2) continue;
            const route=findMonsterGridPath(start,{x,z},blocked);
            if (route.length<2 || route.length>9) continue;
            data.huntPath=route;
            data.huntPathIndex=1;
            break;
        }
        if (!data.huntPath.length) data.pauseUntil=now+3;
    }
    if (!data.huntPath.length) {
        data.moveSpeed=0;
        return 'idle';
    }

    let waypoint = data.huntPath[data.huntPathIndex];
    while (waypoint && (Math.hypot(waypoint.x * CONFIG.cellSize - creature.position.x, waypoint.z * CONFIG.cellSize - creature.position.z) < 0.42 ||
        holeAt(waypoint.x * CONFIG.cellSize, waypoint.z * CONFIG.cellSize)) && data.huntPathIndex < data.huntPath.length - 1) {
        data.huntPathIndex++;
        waypoint = data.huntPath[data.huntPathIndex];
    }
    const finalStep = data.huntPathIndex === data.huntPath.length-1;
    const targetX = chasing && finalStep ? data.lastSeen.x : waypoint.x * CONFIG.cellSize;
    const targetZ = chasing && finalStep ? data.lastSeen.z : waypoint.z * CONFIG.cellSize;
    if (!chasing && finalStep && (Math.hypot(targetX-p.x,targetZ-p.z)<.24 || holeAt(targetX,targetZ))) {
        data.huntPath.length=0;
        data.pauseUntil=now+3+Math.random()*6;
        data.moveSpeed=0;
        return 'idle';
    }
    const dx = targetX - creature.position.x;
    const dz = targetZ - creature.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0.001) {
        const dirX = dx / distance;
        const dirZ = dz / distance;
        const lookAhead = Math.min(2.0, distance);
        for (const collider of state.colliders) {
            if (!chasing || !collider.isJumpable || collider.enabled === false) continue;
            let obstacleAhead = false;
            for (let step = 0.3; step <= lookAhead; step += 0.24) {
                const sampleX = creature.position.x + dirX * step;
                const sampleZ = creature.position.z + dirZ * step;
                if (sampleX >= collider.minX - 0.34 && sampleX <= collider.maxX + 0.34 &&
                    sampleZ >= collider.minZ - 0.34 && sampleZ <= collider.maxZ + 0.34) {
                    obstacleAhead = true;
                    break;
                }
            }
            if (obstacleAhead) {
                creature.userData.jumpRequested = true;
                break;
            }
        }
    }
    const speed = chasing ? CONFIG.sprintSpeed * 2 : 1.35;
    data.moveSpeed = speed;
    const move = Math.min(distance, speed * dt);
    if (distance > .001) {
        const nx=p.x + dx/distance*move, nz=p.z + dz/distance*move;
        for (const b of state.colliders) {
            if (b.enabled===false || !(b.isWall || b.isDoorCollider)) continue;
            if (nx>b.minX-.27 && nx<b.maxX+.27 && nz>b.minZ-.27 && nz<b.maxZ+.27) {
                if (!b.isDoorCollider) {
                    data.huntPath.length=0;
                    data.huntTimer=0;
                    data.pauseUntil=now+1;
                }
                return 'idle';
            }
        }
    }
    if (distance > 0.001) {
        creature.position.x += dx / distance * move;
        creature.position.z += dz / distance * move;
        skirtHoles(creature.position, targetX, targetZ, move);
        const yaw = Math.atan2(dx, dz);
        let yawDelta = Math.atan2(Math.sin(yaw - creature.rotation.y), Math.cos(yaw - creature.rotation.y));
        creature.rotation.y += yawDelta * Math.min(1, dt * 5);
    }
    const collider = data.bodyCollider;
    collider.minX = creature.position.x - 0.42;
    collider.maxX = creature.position.x + 0.42;
    collider.minZ = creature.position.z - 0.42;
    collider.maxZ = creature.position.z + 0.42;
    return chasing ? 'chasing' : 'roaming';
}

function disposeLevelGroup(group) {
    const sharedGeometrySet = new Set(Object.values(sharedGeos));
    const geometries = new Set();
    group.traverse((object) => {
        if (object.geometry && !object.geometry.userData.roomProp && !sharedGeometrySet.has(object.geometry)) {
            geometries.add(object.geometry);
        }
    });
    geometries.forEach((geometry) => geometry.dispose());
}

function getPlayerChunk() {
    return {
        x: Math.floor((state.pos.x / CONFIG.cellSize + 0.5) / CHUNK_SIZE),
        z: Math.floor((state.pos.z / CONFIG.cellSize + 0.5) / CHUNK_SIZE)
    };
}

function getChunkQuality(chunkX, chunkZ) {
    const centerX = (chunkX * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
    const centerZ = (chunkZ * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
    return 2;
}

function enqueueVisibleChunks() {
    if (!camera || !levelRoot) return;
    const center = getPlayerChunk();
    const signature = [
        Math.floor(state.pos.x / (CONFIG.cellSize * 0.5)),
        Math.floor(state.pos.z / (CONFIG.cellSize * 0.5)),
        Math.round(state.yaw * 12),
        Math.round(state.pitch * 12),
        Math.round(camera.fov)
    ].join(':');
    if (signature === lastViewSignature) return;
    lastViewSignature = signature;

    updateCameraTransform();
    camera.updateMatrixWorld(true);
    const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(viewProjection);
    const sphere = new THREE.Sphere(new THREE.Vector3(), CHUNK_SPAN * 0.75 + 1);
    const requiredKeys = new Set();

    const range = camera.far + CHUNK_SPAN;
    const minChunkX = Math.floor((state.pos.x - range) / CHUNK_SPAN);
    const maxChunkX = Math.floor((state.pos.x + range) / CHUNK_SPAN);
    const minChunkZ = Math.floor((state.pos.z - range) / CHUNK_SPAN);
    const maxChunkZ = Math.floor((state.pos.z + range) / CHUNK_SPAN);
    for (let z = minChunkZ; z <= maxChunkZ; z++) {
        for (let x = minChunkX; x <= maxChunkX; x++) {
            const centerX = (x * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
            const centerZ = (z * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
            const dx = centerX - state.pos.x;
            const dz = centerZ - state.pos.z;
            const isCurrentChunk = x === center.x && z === center.z;
            sphere.center.set(centerX, CONFIG.wallHeight * 0.5, centerZ);
            if (isCurrentChunk || (Math.abs(x - center.x) <= 1 && Math.abs(z - center.z) <= 1) || (dx * dx + dz * dz <= range * range && frustum.intersectsSphere(sphere))) {
                requiredKeys.add(`${x},${z}`);
            }
        }
    }

    // Load the monster's home room once even if it is around a corner
    // or behind walls, so it can begin hunting instead of waiting for
    // the player to look toward its spawn chunk.
    if (monsterRoomKey && !rebarMonsters.some(creature => creature.userData.netId === 'home')) {
        const [roomGX, roomGZ] = monsterRoomKey.split(',').map(Number);
        const plan = getRoomPlan(roomGX, roomGZ);
        if (plan) {
            const monsterCellX = plan.xStart;
            const monsterCellZ = plan.zStart + plan.depth - 1;
            const monsterChunkX = Math.floor((monsterCellX + 0.5) / CHUNK_SIZE);
            const monsterChunkZ = Math.floor((monsterCellZ + 0.5) / CHUNK_SIZE);
            requiredKeys.add(`${monsterChunkX},${monsterChunkZ}`);
        }
    }

    for (let i = chunkQueue.length - 1; i >= 0; i--) {
        const chunk = chunkQueue[i];
        const loaded = generatedChunks.get(chunk.key);
        const quality = getChunkQuality(chunk.x, chunk.z);
        if (!requiredKeys.has(chunk.key) || (loaded && loaded.quality === quality)) {
            chunkQueue.splice(i, 1);
            queuedChunks.delete(chunk.key);
        } else {
            chunk.quality = quality;
        }
    }
    visibleChunkKeys.clear();
    requiredKeys.forEach((key) => {
        visibleChunkKeys.add(key);
        const [x, z] = key.split(',').map(Number);
        const quality = getChunkQuality(x, z);
        const loaded = generatedChunks.get(key);
        if (loaded && loaded.quality === quality) return;
        if (!queuedChunks.has(key)) {
            chunkQueue.push({ x, z, key, quality });
            queuedChunks.add(key);
        }
    });
    unloadDistantChunks();
}

function unloadDistantChunks() {
    const unloadDistance = camera.far + CHUNK_SPAN;
    const unloadDistanceSq = unloadDistance * unloadDistance;
    for (const [key, chunk] of generatedChunks) {
        if (chunk.monsters && chunk.monsters.some((monster) => monster.parent && monster.userData.hunterActive)) continue;
        const centerX = (chunk.x * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
        const centerZ = (chunk.z * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
        const dx = centerX - state.pos.x;
        const dz = centerZ - state.pos.z;
        if (dx * dx + dz * dz <= unloadDistanceSq) continue;

        removeLevelChunk(key, chunk);
    }
}

function removeLevelChunk(key, chunk) {
    levelRoot.remove(chunk.group);
    disposeLevelGroup(chunk.group);
    const colliderSet = new Set(chunk.colliders);
    state.colliders = state.colliders.filter((collider) => !colliderSet.has(collider));
    const lodSet = new Set(chunk.lods);
    for (let i = lodObjects.length - 1; i >= 0; i--) {
        if (lodSet.has(lodObjects[i])) lodObjects.splice(i, 1);
    }
    // Forget gramophones that lived in the unloaded chunk; if one of
    // them was the active source, fall back to the lobby gramophone.
    for (let i = gramophones.length - 1; i >= 0; i--) {
        const entry = gramophones[i];
        if (entry.kind === 'lobby' || !entry.lod || !lodSet.has(entry.lod)) continue;
        gramophones.splice(i, 1);
        if (activeGramophone === entry) {
            if (lobbyGramophone && gramophones.includes(lobbyGramophone)) setActiveGramophone(lobbyGramophone);
            else { activeGramophone = null; gramophoneRecord = null; }
        }
    }
    const flickerSet = new Set(chunk.flickerLights);
    state.flickerLights = state.flickerLights.filter((light) => !flickerSet.has(light));
    const interactionSet = new Set(chunk.interactables);
    for (let i = interactionTargets.length - 1; i >= 0; i--) {
        if (interactionSet.has(interactionTargets[i])) interactionTargets.splice(i, 1);
    }
    const monsterSet = new Set(chunk.monsters);
    for (let i = rebarMonsters.length - 1; i >= 0; i--) {
        if (monsterSet.has(rebarMonsters[i])) rebarMonsters.splice(i, 1);
    }
    const anomalySet = new Set(chunk.anomalyTVs);
    for (let i = anomalyTVs.length - 1; i >= 0; i--) {
        if (anomalySet.has(anomalyTVs[i])) {
            anomalyTVs[i].texture.dispose();
            anomalyTVs[i].screen.material.dispose();
            anomalyTVs.splice(i, 1);
        }
    }
    generatedChunks.delete(key);
}

function buildChunkCarpet(startX,endX,startZ,endZ,centerX,centerZ) {
    const plan = getRoomPlan(Math.floor(startX/8),Math.floor(startZ/8));
    const floor = sharedGeos.chunkFloor;
    if (!plan || plan.xStart >= endX || plan.zStart >= endZ ||
        plan.xStart+plan.width <= startX || plan.zStart+plan.depth <= startZ) return floor;

    const geometry = floor.clone();
    const {position,color} = geometry.attributes;
    const spacing = CONFIG.cellSize;
    const left = (plan.xStart-.5)*spacing, right = left + plan.width*spacing;
    const near = (plan.zStart-.5)*spacing, far = near + plan.depth*spacing;
    const tint = surveyRoomTypes[plan.surveyType].carpet;
    for (let i=0;i<position.count;i++) {
        const x = centerX+position.getX(i), z = centerZ-position.getY(i);
        const edge = Math.min(x-left,right-x,z-near,far-z);
        if (edge <= 0) continue;
        const fade = Math.min(1,edge/.78);
        const wear = 1 - fade*(.07+.065*Math.sin(x*1.11+Math.cos(z*.83)) *
            Math.sin(z*1.23+.45*Math.cos(x*.66)));
        color.setXYZ(i,
            color.getX(i)*wear*(1+(tint[0]-1)*fade),
            color.getY(i)*wear*(1+(tint[1]-1)*fade),
            color.getZ(i)*wear*(1+(tint[2]-1)*fade));
    }
    return geometry;
}

function placeDampnessForChunk(startX, endX, startZ, endZ) {
    if (!materials.carpetStain || !sharedGeos.dampStain) return;
    const spacing = CONFIG.cellSize;
    // Dark wet carpet patches on a few open floor cells.
    for (let z = startZ; z < endZ; z++) {
        for (let x = startX; x < endX; x++) {
            if (!isCellOpen(x, z)) continue;
            const roll = hashCell(x * 53 + 11, z * 71 - 37);
            if (roll > 0.085) continue;
            const world = cellToWorld(x, z);
            const patch = new THREE.Mesh(sharedGeos.dampStain, materials.carpetStain);
            patch.rotation.x = -Math.PI / 2;
            patch.rotation.z = hashCell(x + 7, z - 13) * Math.PI * 2;
            const sx = 1.5 + hashCell(x * 3 + 1, z * 5 - 2) * 1.7;
            const sy = 1.2 + hashCell(x * 7 - 4, z * 3 + 9) * 1.4;
            patch.scale.set(sx, sy, 1);
            patch.position.set(world.x + (hashCell(x + 41, z - 19) - .5) * 1.1, 0.013, world.z + (hashCell(x - 23, z + 29) - .5) * 1.1);
            patch.renderOrder = 1;
            levelGroup.add(patch);
            if (roll < 0.045) {
                const core = new THREE.Mesh(sharedGeos.dampStain, materials.carpetStain);
                core.rotation.x = -Math.PI / 2;
                core.rotation.z = patch.rotation.z + 1.3;
                core.scale.set(sx * .45, sy * .45, 1);
                core.position.set(patch.position.x + (hashCell(x + 3, z + 5) - .5) * .5, 0.014, patch.position.z + (hashCell(x - 4, z - 8) - .5) * .5);
                core.renderOrder = 1;
                levelGroup.add(core);
            }
        }
    }
    // Dripping water stains running down from the ceiling line.
    for (let z = startZ; z < endZ; z++) {
        for (let x = startX; x < endX; x++) {
            if (!isCellOpen(x, z)) continue;
            const world = cellToWorld(x, z);
            for (const [dx, dz, ry] of [[0, -1, 0], [0, 1, Math.PI], [-1, 0, Math.PI / 2], [1, 0, -Math.PI / 2]]) {
                const nx = x + dx, nz = z + dz;
                if (isCellOpen(nx, nz)) continue;
                // Freestanding wall pillars are thinner than a full cell, so skip those faces.
                if (isCellOpen(nx, nz - 1) && isCellOpen(nx, nz + 1) && isCellOpen(nx - 1, nz) && isCellOpen(nx + 1, nz) &&
                    !getRoomPlan(Math.floor(nx / 8), Math.floor(nz / 8))) continue;
                if (hashCell(x * 17 + dx * 91 + 5, z * 23 + dz * 73 - 11) > 0.035) continue;
                const half = spacing * 0.5;
                const w = 0.9 + hashCell(x + 31, z - 47) * 1.1;
                const h = 1.35 + hashCell(x - 13, z + 59) * 1.25;
                const stain = new THREE.Mesh(sharedGeos.dampStain, materials.wallStain);
                stain.scale.set(w, h, 1);
                stain.position.set(world.x + dx * (half - 0.012), CONFIG.wallHeight - h * 0.5 - 0.06, world.z + dz * (half - 0.012));
                stain.rotation.y = ry;
                stain.renderOrder = 1;
                levelGroup.add(stain);
            }
        }
    }
}

// Which wall has a notice or a crooked outlet is part of the place as well.
function buildLevelChunk(chunkX, chunkZ, quality) {
    const chance = Math.random;
    let k = (worldSeed ^ Math.imul(chunkX, 73856093) ^ Math.imul(chunkZ, 19349663)) >>> 0;
    Math.random = () => {
        let t = k = (k + 0x6D2B79F5) >>> 0;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    try { return layLevelChunk(chunkX, chunkZ, quality); } finally { Math.random = chance; }
}

function layLevelChunk(chunkX, chunkZ, quality) {
    const key = `${chunkX},${chunkZ}`;
    const existing = generatedChunks.get(key);
    quality = typeof quality === 'number' ? quality : getChunkQuality(chunkX, chunkZ);
    if (existing && existing.quality === quality) return;
    if (existing) removeLevelChunk(key, existing);

    const startX = chunkX * CHUNK_SIZE;
    const endX = startX + CHUNK_SIZE;
    const startZ = chunkZ * CHUNK_SIZE;
    const endZ = startZ + CHUNK_SIZE;
    const centerX = (chunkX * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
    const centerZ = (chunkZ * CHUNK_SIZE + (CHUNK_SIZE - 1) * 0.5) * CONFIG.cellSize;
    const shadowDx = centerX - state.pos.x;
    const shadowDz = centerZ - state.pos.z;
    const updatesNearbyShadowMap = shadowDx * shadowDx + shadowDz * shadowDz <= CHUNK_SPAN * CHUNK_SPAN;
    const previousGroup = levelGroup;
    const chunkGroup = new THREE.Group();
    chunkGroup.name = `level-chunk-${key}`;
    levelRoot.add(chunkGroup);
    levelGroup = chunkGroup;
    const colliderStart = state.colliders.length;
    const lodStart = lodObjects.length;
    const interactionStart = interactionTargets.length;
    const monsterStart = rebarMonsters.length;
    const anomalyTVStart = anomalyTVs.length;
    const flickerStart = state.flickerLights.length;
    // Gramophone registration can happen before a later chunk-build step throws;
    // snapshot it so the catch rollback leaves no stale entry, active source or record.
    const gramophoneStart = gramophones.length;
    const activeGramophoneBefore = activeGramophone;
    const gramophonePositionBefore = gramophonePosition.clone();
    const gramophoneRecordBefore = gramophoneRecord;

    let heroTrimView = null;
    try {
        const carpet = buildChunkCarpet(startX,endX,startZ,endZ,centerX,centerZ);
        const floor = new THREE.Mesh(carpet,materials.carpet);
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(centerX, 0, centerZ);
        floor.receiveShadow = true;
        levelGroup.add(floor);
        buildCeilingTBarGrid(CHUNK_SPAN, centerX, centerZ);
        const architecture = new THREE.Group();

        for (let z = startZ; z < endZ; z++) {
            for (let x = startX; x < endX; x++) {
                if (quality > 0) {
                    const roomDoor = getRoomDoorAt(x, z);
                    if (roomDoor) createDetailedRoomDoor(cellToWorld(x, z).x, roomDoor, quality);
                }
                if (isCellOpen(x, z)) continue;

                const wPos = cellToWorld(x, z);
                const openSides = {
                    n: isCellOpen(x, z - 1),
                    s: isCellOpen(x, z + 1),
                    w: isCellOpen(x - 1, z),
                    e: isCellOpen(x + 1, z)
                };
                const isFreestandingPillar = !getRoomPlan(Math.floor(x / 8), Math.floor(z / 8)) && openSides.n && openSides.s && openSides.w && openSides.e;
                const colSize = isFreestandingPillar ? (hashCell(x + 58, z - 71) < .7 ? .84 : 1.32) : CONFIG.cellSize;
                if (quality === 2) {
                    if (openSides.n || openSides.s || openSides.e || openSides.w) {
                        buildWallColumn(wPos.x, wPos.z, colSize, openSides, architecture);
                    } else addBoxCollider(wPos.x,wPos.z,colSize/2,colSize/2).isWall = true;
                } else {
                    buildSimpleWallColumn(wPos.x, wPos.z, colSize, openSides, quality);
                }

                if (!heroTrimView && !isFreestandingPillar && Math.abs(x) <= 2 && Math.abs(z) <= 2) {
                    const halfC = colSize * 0.5;
                    if (openSides.s) {
                        heroTrimView = { camX: wPos.x, camZ: wPos.z + halfC + 1.05, targetX: wPos.x, targetZ: wPos.z + halfC };
                    } else if (openSides.n) {
                        heroTrimView = { camX: wPos.x, camZ: wPos.z - halfC - 1.05, targetX: wPos.x, targetZ: wPos.z - halfC };
                    } else if (openSides.e) {
                        heroTrimView = { camX: wPos.x + halfC + 1.05, camZ: wPos.z, targetX: wPos.x + halfC, targetZ: wPos.z };
                    } else if (openSides.w) {
                        heroTrimView = { camX: wPos.x - halfC - 1.05, camZ: wPos.z, targetX: wPos.x - halfC, targetZ: wPos.z };
                    }
                }
            }
        }
        bakeArchitecture(architecture);
        if (quality > 0) createRoomInteriorStructuresForChunk(startX, endX, startZ, endZ);
        if (quality > 0) createRoomDrawingsForChunk(startX, endX, startZ, endZ);
        if (quality > 0) placeScatteredProps(startX, endX, startZ, endZ);
        if (quality > 0) dressWallBays(startX, endX, startZ, endZ);
        if (quality > 0) spawnGameplayPickupsForChunk(startX, endX, startZ, endZ);
        if (quality > 0) spawnSpecialRoomObjectsForChunk(startX, endX, startZ, endZ);
        if (quality > 0) placeDampnessForChunk(startX, endX, startZ, endZ);
        if (updatesNearbyShadowMap && renderer && renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
        generatedChunks.set(key, {
            group: chunkGroup,
            x: chunkX,
            z: chunkZ,
            quality,
            colliders: state.colliders.slice(colliderStart),
            lods: lodObjects.slice(lodStart),
            interactables: interactionTargets.slice(interactionStart),
            monsters: rebarMonsters.slice(monsterStart),
            anomalyTVs: anomalyTVs.slice(anomalyTVStart),
            flickerLights: state.flickerLights.slice(flickerStart)
        });
    } catch (error) {
        levelRoot.remove(chunkGroup);
        disposeLevelGroup(chunkGroup);
        state.colliders.length = colliderStart;
        lodObjects.length = lodStart;
        state.flickerLights.length = flickerStart;
        interactionTargets.length = interactionStart;
        rebarMonsters.length = monsterStart;
        anomalyTVs.length = anomalyTVStart;
        gramophones.length = gramophoneStart;
        activeGramophone = activeGramophoneBefore;
        gramophoneRecord = activeGramophoneBefore ? activeGramophoneBefore.record : gramophoneRecordBefore;
        gramophonePosition.copy(gramophonePositionBefore);
        throw error;
    } finally {
        levelGroup = previousGroup;
    }
    return heroTrimView;
}

function processChunkQueue() {
    if (chunkQueue.length === 0) return;
    const center = getPlayerChunk();
    let nearestIndex = 0;
    let nearestDistance = Infinity;
    for (let i = 0; i < chunkQueue.length; i++) {
        const chunk = chunkQueue[i];
        const distance = Math.abs(chunk.x - center.x) + Math.abs(chunk.z - center.z);
        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestIndex = i;
        }
    }
    const [chunk] = chunkQueue.splice(nearestIndex, 1);
    queuedChunks.delete(chunk.key);
    // Building a chunk is synchronous; limit this to one per frame so
    // queue bursts cannot stack multiple generation stalls together.
    buildLevelChunk(chunk.x, chunk.z, chunk.quality);
}

// =========================================================================
// FLOOR HOLES: rare openings found by walking, and the fall through them
// =========================================================================
const HOLE_RULES = { steps: 500, chance: .2, range: 40, nearest: 7, radius: 1.12, rim: .1, reach: 1.15 };
const holes = { list: [], due: false };
const holeSight = new THREE.Ray();

// An open hallway cell that holds no prop, pickup, wall furniture or room.
// Placement comes from the world seed, so unloaded cells can be checked too.
function isBareCell(x, z) {
    if (!isCellOpen(x, z) || isRoomCell(x, z) || (Math.abs(x) <= 3 && Math.abs(z) <= 3)) return false;
    if (getRoomDoorAt(x, z + 1) || getRoomDoorAt(x, z - 1)) return false;
    return hashCell(x + 193, z - 71) > .035 && hashCell(x + 1301, z - 811) >= .027 && hashCell(x + 832, z - 711) > .075;
}

function openNeighbours(x, z) {
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => isCellOpen(x + dx, z + dz)).length;
}

function holeAt(x, z, margin = 0) {
    return holes.list.find(hole => Math.hypot(x - hole.x, z - hole.z) < hole.radius + margin);
}

function holeCells(nearest, range) {
    const cx = worldToMazeCell(state.pos.x), cz = worldToMazeCell(state.pos.z);
    const reach = Math.ceil(range / CONFIG.cellSize), cells = [];
    for (let z = cz - reach; z <= cz + reach; z++) for (let x = cx - reach; x <= cx + reach; x++) {
        const spot = cellToWorld(x, z);
        const distance = Math.hypot(spot.x - state.pos.x, spot.z - state.pos.z);
        if (distance < nearest || distance > range || !isBareCell(x, z) || openNeighbours(x, z) < 3 || holeAt(spot.x, spot.z, 4)) continue;
        cells.push({ x: spot.x, z: spot.z, distance });
    }
    return cells;
}

function inPlainView(spot) {
    const dx = spot.x - state.pos.x, dz = spot.z - state.pos.z, distance = Math.hypot(dx, dz);
    const ahead = (-Math.sin(state.yaw) * dx - Math.cos(state.yaw) * dz) / distance;
    if (ahead < .45) return false;
    holeSight.origin.copy(state.pos);
    holeSight.direction.set(dx, .05 - state.pos.y, dz).normalize();
    return !blockedByWall(holeSight, distance);
}

function openHole(spot) {
    if (holes.list.length >= FloorHole.MAX) {
        const farthest = holes.list.reduce((a, b) =>
            Math.hypot(a.x - state.pos.x, a.z - state.pos.z) > Math.hypot(b.x - state.pos.x, b.z - state.pos.z) ? a : b);
        closeHole(farthest);
    }
    const hole = { x: spot.x, z: spot.z, radius: HOLE_RULES.radius, open: 0, group: FloorHole.create(THREE, HOLE_RULES.radius) };
    hole.group.position.set(hole.x, 0, hole.z);
    hole.group.userData.trim.visible = false;
    hole.target = {
        object: hole.group, label: 'JUMP IN', hint: 'Hold E to jump into the hole',
        key: 'E', holdDuration: .55, silentClick: true, action: () => beginFall(hole)
    };
    scene.add(hole.group);
    holes.list.push(hole);
    Net.hole(hole, true);
    if (Net.loading) hole.open = .99;
    else soundEngine.playHoleOpening(hole);
    return hole;
}

function closeHole(hole) {
    const index = holes.list.indexOf(hole);
    if (index < 0) return;
    holes.list.splice(index, 1);
    Net.hole(hole, false);
    scene.remove(hole.group);
    FloorHole.dispose(hole.group);
    FloorHole.setSpots(holes.list);
}

function openHoleNearby() {
    const cells = holeCells(HOLE_RULES.nearest, HOLE_RULES.range);
    for (let i = cells.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    // Keep the opening itself out of sight whenever there is somewhere hidden.
    const spot = cells.find(cell => !inPlainView(cell)) || cells[0];
    return spot ? openHole(spot) : null;
}

// In the Poolrooms a hall out of view turns into a whirlpool: after enough steps, or sooner
// for someone who has turned their back on where they were going and kept walking.
const WHIRL_RULES = { steps: 500, turned: 250, about: 2.1, eye: 1.7 };

function countPoolStep() {
    if (inCourtyard() || inMatch() || !eventRules.whirlpools) return;
    const { trail } = poolrooms, off = Math.atan2(Math.sin(state.yaw - trail.way), Math.cos(state.yaw - trail.way));
    trail.steps++;
    if (trail.steps === 1) trail.way = state.yaw;
    else if (Math.abs(off) > WHIRL_RULES.about) { trail.way = state.yaw; trail.away = 1; }
    else { trail.way += off * .06; if (trail.away) trail.away++; }
    if (trail.steps < WHIRL_RULES.steps && trail.away < WHIRL_RULES.turned) return;
    poolrooms.world.stir();
    trail.steps = trail.away = 0;
}

function countStep() {
    if (inPoolrooms()) { countPoolStep(); return; }
    state.steps++;
    if (eventRules.holes && state.steps % HOLE_RULES.steps === 0 && Math.random() < HOLE_RULES.chance) holes.due = true;
    if (holes.due && openHoleNearby()) holes.due = false;
}

function resetHoles() {
    cancelFall();
    while (holes.list.length) closeHole(holes.list[0]);
    holes.due = false;
    state.steps = 0;
}

function updateHoles(dt) {
    let nearest = null, nearestDistance = Infinity;
    for (const hole of holes.list) {
        if (hole.open < 1 && !paused()) {
            hole.open = Math.min(1, hole.open + dt / .8);
            hole.group.userData.trim.visible = hole.open === 1;
        }
        const distance = Math.hypot(hole.x - state.pos.x, hole.z - state.pos.z);
        if (distance < nearestDistance) { nearest = hole; nearestDistance = distance; }
    }
    FloorHole.setSpots(holes.list);
    const rushing = state.fall?.phase;
    const falling = rushing === 'drop' ? state.fall.speed / 20 : rushing === 'ride' || rushing === 'flight' ? Math.min(1, state.fall.speed / 17) : 0;
    soundEngine.updateHoleAir(nearest, !paused() && nearestDistance < 17, paused() ? 0 : falling);
}

function holeInReach() {
    if (state.zooming) return null;
    const hole = holeAt(state.pos.x, state.pos.z, HOLE_RULES.reach);
    return hole && hole.open === 1 ? hole.target : null;
}

function keepOffHoles(pos) {
    for (const hole of holes.list) {
        const limit = hole.radius * hole.open + HOLE_RULES.rim;
        const dx = pos.x - hole.x, dz = pos.z - hole.z, distance = Math.hypot(dx, dz);
        if (distance >= limit) continue;
        pos.x = hole.x + (distance > .001 ? dx / distance : 1) * limit;
        pos.z = hole.z + (distance > .001 ? dz / distance : 0) * limit;
    }
}

// Walk a creature around the rim toward its target instead of across the gap.
function skirtHoles(p, targetX, targetZ, move) {
    for (const hole of holes.list) {
        const limit = hole.radius + .34;
        if (Math.hypot(p.x - hole.x, p.z - hole.z) >= limit) continue;
        const angle = Math.atan2(p.z - hole.z, p.x - hole.x);
        const goal = Math.atan2(targetZ - hole.z, targetX - hole.x) - angle;
        const turn = Math.atan2(Math.sin(goal), Math.cos(goal));
        const next = angle + (turn < 0 ? -1 : 1) * Math.min(Math.abs(turn), move / limit);
        p.x = hole.x + Math.cos(next) * limit;
        p.z = hole.z + Math.sin(next) * limit;
    }
}

// ---- The Poolrooms ----
// A second place with its own layout, and no route from it back to Level 0.
// Level 0 is set aside untouched; only the admin lobby teleport picks it up again.
const poolrooms = { world: null, pools: null, court: null, kept: null, stroke: 0, plunge: 0, soak: 0, tube: null, monster: null, floor: 0, mood: null, haze: new THREE.Color(), chantAt: 0, rare: 0, trail: { steps: 0, away: 0, way: 0 }, silence: new THREE.Vector3(0, -500, 0) };
const ZONES = {
    level: {
        label: 'REC // LEVEL 0', haze: 0x2c2614, density: .024, sky: 0xfff0c2, ground: 0x5c4e2a, light: .88, sun: .28,
        arms: [[0xfff1d1, 0x786c55], [0xffebc5], [0xe6f6ff]]
    },
    pool: {
        label: 'REC // POOLROOMS', haze: 0x55807e, density: .026, sky: 0xeef8f5, ground: 0x9ccfcb, light: .30, sun: 0,
        arms: [[0xf0fbf8, 0x7fb4b0], [0xf6fffb], [0xd8fbff]]
    },
    // So does each of the games.
    game: {
        match: true, label: 'REC // STILL WATER', haze: 0x5a8583, density: .020, sky: 0xeef8f5, ground: 0x9ccfcb, light: .42, sun: 0,
        arms: [[0xf0fbf8, 0x7fb4b0], [0xf6fffb], [0xd8fbff]]
    },
    zombieRooms: {
        label: 'REC // ZOMBIES', haze: 0x211b0d, density: .034, sky: 0xffeebe, ground: 0x5c4e2a, light: .92, sun: 0, match: true, dry: true, zombies: true,
        arms: [[0xfff1d1, 0x786c55], [0xffebc5], [0xe6f6ff]]
    },
    zombiePools: {
        label: 'REC // ZOMBIES', haze: 0x1c3a3a, density: .030, sky: 0xe6f4f0, ground: 0x8fb5b0, light: .95, sun: 0, match: true, zombies: true,
        arms: [[0xf0fbf8, 0x7fb4b0], [0xf6fffb], [0xd8fbff]]
    },
    // Level 188 takes the place of the Poolrooms while someone is in it.
    court: {
        label: 'REC // LEVEL 188', haze: 0x6f6c74, density: .0062, sky: 0xe9e6ee, ground: 0x8f8d88, light: .34, sun: 0,
        arms: [[0xf1eef4, 0x8e8c86], [0xf7f3ee], [0xe4e8ff]]
    }
};

function inPoolrooms() {
    return state.zone === 'pool';
}

function inCourtyard() {
    return inPoolrooms() && !!poolrooms.court && poolrooms.world === poolrooms.court;
}

// A game has maps and creatures of its own and runs in the place of the Poolrooms. The main
// run is set aside while one is played: kept holds where it was, its health and its items.
const course = {
    world: null, kept: null, started: false, jump: false, dip: 0, dipSpeed: 0, loud: 0, time: 0, total: 0, falls: 0, whole: false,
    level: 0, ease: 1, over: false, shown: '', told: false
};
// The run being played. It belongs to one of the three saves, or to none: in a game of its own, or
// as a guest in someone else's world. first: the world made at the start, which nobody has seen yet.
const run = { slot: -1, id: '', made: 0, seconds: 0, due: 0, place: '', picture: '', snap: false, starting: false, first: '', frames: 0, saved: 0 };
const SAVE_EVERY = 30;

function countRun() {
    lifetime.runs++;
    saveLifetime();
}

// with a picture: the next frame that is drawn goes with it. Nothing is kept in the middle of a
// fall, a slide or a death: the save before it stands.
function saveRun(picture = false) {
    if (run.slot < 0 || run.starting || !inMainRun() || state.fall) return false;
    // Another window has put something else into this slot.
    const there = Saves.read(run.slot);
    if (there && there.id !== run.id) { run.slot = -1; return false; }
    const { pos, yaw, floorY, health, hydration, stats, elapsedSeconds } = state, [zone, seed] = Net.here.split(':');
    const inventory = state.inventory.map(item => item && {
        type: item.type, ...(isGun(item.type) ? { ammo: item.ammo } : item.type === 'taser' ? { rest: Math.max(0, item.rechargeAt - elapsedSeconds) } : { count: item.count })
    });
    const done = Saves.write(run.slot, {
        v: 1, id: run.id, made: run.made, saved: Date.now(), seconds: Math.round(run.seconds), zone, seed: Number(seed), level: worldSeed, changes: Net.changes(),
        x: +pos.x.toFixed(3), z: +pos.z.toFixed(3), yaw: +yaw.toFixed(4), floorY: +floorY.toFixed(3), floor: poolrooms.floor, health, hydration, inventory, slot: state.selectedSlot,
        steps: state.steps, trail: poolrooms.trail.steps, clips: [...tape.clips],
        stats: { distance: stats.distance, rewinds: stats.rewinds, stuns: stats.stuns, pistolHits: stats.pistolHits }, picture: run.picture
    });
    if (!done && run.saved >= 0) showToast('THE BROWSER HAS NO ROOM FOR THE SAVE');
    run.saved = done ? Date.now() : -1;
    run.due = SAVE_EVERY;
    if (picture) run.snap = true;
    return done;
}
const inMainRun = () => !inMatch() && !!Net.here;

function updateRun(dt) {
    if (run.slot < 0 || !inMainRun()) return;
    run.seconds += dt;
    run.due -= dt;
    if (state.fall || state.menuOpen) return;
    if (run.place !== Net.here) { run.place = Net.here; run.snap = true; }
    else if (run.due <= 0) saveRun();
}

const pictureCanvas = document.createElement('canvas');
function takePicture() {
    run.snap = false;
    if (run.slot < 0 || !inMainRun() || state.fall) return;
    const from = renderer.domElement, wide = 320, tall = 180, scale = Math.max(wide / from.width, tall / from.height);
    Object.assign(pictureCanvas, { width: wide, height: tall });
    pictureCanvas.getContext('2d').drawImage(from, (wide - from.width * scale) / 2, (tall - from.height * scale) / 2, from.width * scale, from.height * scale);
    run.picture = pictureCanvas.toDataURL('image/jpeg', .72);
    saveRun();
}

// saved: a save to go on with; without one a new run begins.
function beginRun(slot, saved) {
    run.starting = true;
    run.slot = -1;
    course.kept = null;
    cancelFall();
    clearPlayerInput();
    try {
        if (saved) loadRun(saved);
        else {
            if (Net.here !== run.first) {
                leavePoolrooms();
                generateBackroomsLevel();
            }
            countRun();
        }
    } finally { run.starting = false; }
    run.first = '';
    Object.assign(run, { slot, id: saved ? saved.id : Saves.fresh(), made: saved ? saved.made : Date.now(), seconds: saved ? saved.seconds : 0, picture: saved ? saved.picture : '', due: SAVE_EVERY, place: Net.here, saved: 0 });
    if (!saved) Saves.remove(slot);
    saveRun(true);
}

function loadRun(saved) {
    // The clock of the recording goes on from where it stopped.
    flushLifetimeProgress();
    state.elapsedSeconds = lifetimeCommittedSeconds = Math.max(state.elapsedSeconds, saved.seconds);
    Net.load(saved, () => {
        const { zone, floor, health, hydration, slot, steps, trail, clips, stats } = saved;
        if (zone !== 'level') poolrooms.floor = floor;
        putBack(zone, saved);
        Object.assign(state.stats, stats);
        lifetimeCommittedDistance = stats.distance;
        const inventory = saved.inventory.map(item => !item ? null : item.type === 'taser' ? { type: 'taser', rechargeAt: item.rest ? state.elapsedSeconds + item.rest : 0 } :
            isGun(item.type) ? newGun(item.type, item.ammo) : { ...item });
        Object.assign(state, { health, hydration, inventory, selectedSlot: slot, steps });
        poolrooms.trail.steps = trail;
        for (const clip of clips) tape.clips.add(clip);
        updateSurvivalHud();
    });
}

// Nothing is left to be built around the player, and the picture has been drawn a few times.
function runSettled() {
    return run.frames > 8 && (inPoolrooms() ? poolrooms.world.ready(state.pos.x, state.pos.z) : chunkQueue.length === 0);
}

// Keys of the main game that mean nothing here.
const GAME_KEYS = ['KeyQ', 'KeyT', 'KeyJ', 'KeyH', 'KeyN', 'KeyL', 'KeyX', 'KeyR', 'Digit0', 'Digit1', 'Digit2', 'Digit3', 'Numpad0', 'Numpad1', 'Numpad2', 'Numpad3'];
const ZOMBIE_KEYS = ['KeyQ', 'KeyT', 'KeyJ', 'KeyH', 'KeyX', 'KeyG', 'Digit0', 'Numpad0'];

// In Still Water, which has rules of its own for moving and no weapons.
function inGame() {
    return inPoolrooms() && !!course.world && poolrooms.world === course.world;
}
function inZombies() {
    return inPoolrooms() && !!course.zombies && poolrooms.world === course.zombies;
}
// In either of the games.
function inMatch() {
    return inGame() || inZombies();
}

function giveBack() {
    const { kept } = course;
    if (!kept) return;
    course.kept = null;
    const { health, hydration, inventory, selectedSlot } = kept;
    Object.assign(state, { health, hydration, inventory, selectedSlot });
    updateSurvivalHud();
}

function standHeight() {
    return CONFIG.eyeHeight + state.floorY;
}

function setZone(zone, look = ZONES[zone]) {
    state.zone = zone;
    document.body.classList.toggle('in-game', look === ZONES.game);
    document.body.classList.toggle('in-zombies', !!look.zombies);
    if (!look.match) giveBack();
    document.getElementById('zombie-hud').hidden = !look.zombies;
    document.getElementById('course-hud').hidden = look !== ZONES.game;
    state.floorY = 0;
    poolrooms.plunge = 0;
    if (poolrooms.soak) document.getElementById('canvas-container').style.filter = '';
    poolrooms.soak = 0;
    poolrooms.music = false;
    closePage();
    if (zone === 'pool') state.hydration = 100;
    document.getElementById('hud-zone').textContent = look.label;
    document.body.classList.toggle('bright-zone', zone === 'pool' && !look.zombies);
    scene.background.setHex(look.haze);
    scene.fog.color.setHex(look.haze);
    scene.fog.density = look.density;
    poolrooms.mood = null;
    poolrooms.haze.setHex(look.haze);
    poolrooms.density = look.density;
    roomLight.color.setHex(look.sky);
    roomLight.groundColor.setHex(look.ground);
    roomLight.intensity = look.light;
    shadowLight.intensity = look.sun;
    viewLights.forEach(({ light }, i) => {
        light.color.setHex(look.arms[i][0]);
        if (light.groundColor) light.groundColor.setHex(look.arms[i][1]);
    });
    levelRoot.visible = dustMotes.visible = zone === 'level';
    // Marks and smoke belong to the place they were made in.
    for (const mark of bulletDecals.list) mark.userData.life = 0;
    for (const puff of puffs.list) puff.visible = false;
    watchLastSecond = -1;
    soundEngine.setPlace(zone === 'pool' && !look.dry, look === ZONES.court);
}

// below: arrive from a slide, over the deep water of a hall further down.
// how: the way there, for the others who come along; null for a stop on the way elsewhere.
function enterPoolrooms(below = false, how = below === 'dive' ? 'dive' : below ? 'slide' : 'cut') {
    while (holes.list.length) closeHole(holes.list[0]);
    holes.due = false;
    stopArchiveTape();
    soundEngine.stopRebarAudio();
    if (inCourtyard() || inMatch()) {
        poolrooms.world.leave();
        poolrooms.world = poolrooms.pools;
    }
    if (!poolrooms.world) {
        poolrooms.world = poolrooms.pools = Poolrooms.create(THREE);
        scene.add(poolrooms.world.group);
        poolrooms.monster = DrainMonster.create(THREE, poolrooms.world.bottom, kind => soundEngine.playPoolCue(kind));
        scene.add(poolrooms.monster.group);
        viewScene.add(poolrooms.monster.arm(viewCamera));
    }
    calmDrain();
    poolrooms.chantAt = 0;
    if (!inPoolrooms()) poolrooms.kept = {
        colliders: state.colliders, flickerLights: state.flickerLights, deck: archive.defaultDeck,
        lists: [lodObjects, interactionTargets, rebarMonsters, anomalyTVs].map(list => [list, list.splice(0)])
    };
    state.colliders = [];
    state.flickerLights = [];
    archive.defaultDeck = null;
    setZone('pool');
    const seed = Net.seed('pool') ?? Math.floor(Math.random() * 2147483647) + 1, spawn = poolrooms.world.enter(seed, below);
    poolrooms.floor = below ? poolrooms.floor + 1 : 0;
    poolrooms.trail.away = 0;
    if (!below) poolrooms.trail.steps = 0;
    state.pos.set(spawn.x, .3, spawn.z);
    state.yaw = spawn.yaw;
    state.pitch = -.04;
    if (how) Net.entered('pool', seed, how, below);
    return spawn;
}

// Level 188 lies below the whirlpools. It uses the same hooks as the Poolrooms.
function enterCourtyard(how = 'cut') {
    if (!inPoolrooms()) enterPoolrooms(false, null);
    calmDrain();
    if (!poolrooms.court) {
        poolrooms.court = Courtyard.create(THREE);
        poolrooms.court.rules = eventRules;
        scene.add(poolrooms.court.group);
    }
    poolrooms.world.leave();
    poolrooms.world = poolrooms.court;
    setZone('pool', ZONES.court);
    const seed = Net.seed('court') ?? Math.floor(Math.random() * 2147483646) + 1, spawn = poolrooms.court.enter(seed);
    state.pos.set(spawn.x, .3, spawn.z);
    state.yaw = spawn.yaw;
    state.pitch = -.04;
    Net.entered('court', seed, how);
    return spawn;
}

function restartCourtyard() {
    cancelFall();
    endDoorCinematic();
    enterCourtyard();
    state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z);
    state.pos.y = standHeight();
    updateCameraTransform();
}

// ---- Games ----
const GAME_RECORDS_KEY = 'backrooms.stillWater';
const records = { best: {}, open: 0 };
try {
    const saved = JSON.parse(localStorage.getItem(GAME_RECORDS_KEY)) || {};
    if (Number.isInteger(saved.open)) records.open = Math.min(StillWater.LEVELS.length - 1, Math.max(0, saved.open));
    for (const [key, value] of Object.entries(saved.best || {})) if (Number.isFinite(value) && value > 0) records.best[key] = value;
} catch (e) {}
const clockText = seconds => Math.floor(seconds / 60) + ':' + (seconds % 60).toFixed(1).padStart(4, '0');

// What the main run is at, set aside while a game is played.
function setAside() {
    if (inMatch()) return course.kept;
    const { pos, yaw, floorY, health, hydration, inventory, selectedSlot } = state;
    return { place: Net.here, changes: Net.changes(), x: pos.x, z: pos.z, yaw, floorY, floor: poolrooms.floor, health, hydration, inventory, selectedSlot };
}

function enterGame(seed) {
    saveRun();
    const kept = setAside();
    const before = inGame() && !course.over ? { level: course.level, ease: course.ease } : null;
    if (!inPoolrooms()) enterPoolrooms(false, null);
    calmDrain();
    if (!course.world) {
        course.world = StillWater.create(THREE);
        scene.add(course.world.group);
    }
    poolrooms.world.leave();
    poolrooms.world = course.world;
    setZone('pool', ZONES.game);
    course.kept = kept;
    Object.assign(state, { health: 100, inventory: [null, null, null], selectedSlot: -1 });
    updateSurvivalHud();
    seed = Net.seed('game') ?? seed;
    const spawn = course.world.enter(seed), { level, ease } = StillWater.read(seed);
    course.world.seed = seed;
    // One hall further on: the one before has been completed, by this player or a team mate.
    const onward = before && level === before.level + 1 && ease === before.ease;
    if (onward) complete(before.level, before.ease);
    if (!onward && !(before && level === before.level)) Object.assign(course, { total: 0, falls: 0, whole: level === 0 });
    Object.assign(course, { level, ease, time: 0, loud: 0, jump: false, dip: 0, dipSpeed: 0, over: false, shown: '' });
    state.pos.set(spawn.x, CONFIG.eyeHeight, spawn.z);
    state.yaw = spawn.yaw;
    state.pitch = -.04;
    Net.entered('game', seed, 'cut');
}

function restartGame(seed) {
    cancelFall();
    endDoorCinematic();
    clearPlayerInput();
    enterGame(seed);
    state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z);
    state.pos.y = standHeight();
    updateCameraTransform();
    if (!course.told) { course.told = true; showToast('SPACE TO JUMP // CLICK TO THROW A PEBBLE // STAY OUT OF THE WATER'); }
}

// ---- Zombies ----
const zombieLook = () => course.zombies.map.basin ? ZONES.zombiePools : ZONES.zombieRooms;
const dryMatch = () => inZombies() && zombieLook().dry;
function restartZombies(seed) {
    cancelFall();
    endDoorCinematic();
    clearPlayerInput();
    saveRun();
    const kept = setAside();
    if (!inPoolrooms()) enterPoolrooms(false, null);
    calmDrain();
    if (!course.zombies) {
        course.zombies = Zombies.create(THREE);
        scene.add(course.zombies.group);
    }
    poolrooms.world.leave();
    Rounds.leave();
    poolrooms.world = course.zombies;
    seed = Net.seed('zombies') ?? seed;
    const spawn = course.zombies.enter(seed);
    course.zombies.seed = seed;
    setZone('pool', zombieLook());
    course.kept = kept;
    Object.assign(course, { over: false, dip: 0 });
    // One beside the other.
    const side = Net.live ? Net.id % 4 - 1.5 : 0;
    state.pos.set(spawn.x + side * .8, CONFIG.eyeHeight, spawn.z);
    state.yaw = spawn.yaw;
    state.pitch = -.04;
    state.floorY = 0;
    Rounds.start(seed);
    Net.entered('zombies', seed, 'cut');
    updateCameraTransform();
}

// Back to where the main run was left.
function returnToMain() {
    if (!inMatch()) return;
    Rounds.leave();
    const { place, floor, changes, ...spot } = course.kept, [zone, seed] = place.split(':');
    cancelFall();
    if (zone === 'level') { leavePoolrooms(); Net.entered('level', worldSeed, 'cut'); }
    else Net.rebuild(zone, Number(seed), zone === 'court' ? restartCourtyard : restartPoolrooms, changes);
    poolrooms.floor = floor;
    putBack(zone, spot);
}

// At the spot where the player was, on the same floor and looking the same way.
function putBack(zone, { x, z, yaw, floorY }) {
    state.pos.set(x, state.pos.y, z);
    state.yaw = yaw;
    state.pitch = -.04;
    state.floorY = zone === 'level' ? 0 : poolrooms.world.settle(x, z, floorY);
    if (zone === 'pool') while (!poolrooms.world.ready(x, z)) poolrooms.world.update(0, state.pos, 50);
    state.pos.y = standHeight();
    poolrooms.mood = null;
    updateCameraTransform();
}

function complete(level, ease) {
    const key = ease + '-' + level, last = level === StillWater.LEVELS.length - 1;
    course.total += course.time;
    const fresh = course.time > 1 && !(records.best[key] <= course.time);
    if (fresh) records.best[key] = +course.time.toFixed(2);
    if (!last) records.open = Math.max(records.open, level + 1);
    try { localStorage.setItem(GAME_RECORDS_KEY, JSON.stringify(records)); } catch (e) {}
    showToast('HALL ' + (level + 1) + ' CLEAR // ' + clockText(course.time) + (fresh ? ' // BEST TIME' : ''));
    soundEngine.playEffect('milestone', soundEngine.effectLevels.milestone);
}
function nextHall() {
    const { level, ease } = course;
    if (level < StillWater.LEVELS.length - 1) { restartGame(StillWater.seedOf(level + 1, ease)); return; }
    Net.game('end', {});
    endGame();
}
// The last door: the result, over the list of games.
function endGame() {
    if (course.over) return;
    complete(course.level, course.ease);
    course.over = true;
    const { falls } = course, result = document.getElementById('game-result');
    result.textContent = 'STILL WATER COMPLETE // ' + StillWater.EASE[course.ease].name + (course.whole ? ' // ALL HALLS IN ' + clockText(course.total) : '') + ' // CAUGHT ' + falls + (falls === 1 ? ' TIME' : ' TIMES');
    result.hidden = false;
    setMenuOpen(true);
    showGames();
    Menu.show('games');
}

function throwPebble() {
    const { world } = poolrooms;
    if (state.fall || state.menuOpen || world.wet || state.elapsedSeconds < (course.throwAt || 0)) return;
    if (!world.me.carried) { showToast('NO PEBBLES // MORE AT THE NEXT WIDE PLATFORM'); return; }
    world.me.carried--;
    course.throwAt = state.elapsedSeconds + .35;
    const way = new THREE.Vector3(-Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch) + .10, -Math.cos(state.yaw) * Math.cos(state.pitch)).normalize().multiplyScalar(12.5);
    const from = state.pos.clone().addScaledVector(way, .03);
    from.y -= .12;
    world.toss(from, way, true);
    soundEngine.playCue('switch');
    Net.game('pebble', { p: from.toArray().map(v => +v.toFixed(3)), v: way.toArray().map(v => +v.toFixed(3)) });
}

// A sound in the water, made here or by someone else.
function splashHeard({ x, z, v, kind }, own) {
    const { world } = poolrooms, near = 1 / (1 + (Math.hypot(x - state.pos.x, z - state.pos.z) / 9) ** 2);
    world.hear(x, z, v);
    const point = new THREE.Vector3(x, world.waterLevel, z), away = new THREE.Vector3();
    if (kind !== 'stroke') for (let i = 0; i < 4 + v * 7; i++) {
        away.set(Math.random() - .5, 1.2 + Math.random() * 2.2 * v, Math.random() - .5);
        spawnPuff(scene, point, away, .04 + Math.random() * .07, .28 + Math.random() * .3, 0xdff5f2, false, .55);
    }
    // Swimming has its own sound, like walking. With a place given, the sound is not passed on a second time.
    if (kind !== 'stroke' && near > .04) soundEngine.playPoolCue('splash', (kind === 'pebble' || kind === 'climb' ? .35 : v) * near, { x, z });
    if (own && kind !== 'pebble') course.loud = Math.max(course.loud, v);
}
// What the others report from the same game.
function fromGame(m, p) {
    const { world } = poolrooms, fine = list => Array.isArray(list) && list.every(Number.isFinite);
    if (m.g === 'noise') splashHeard(m, false);
    else if (m.g === 'hunters' && Array.isArray(m.v) && m.v.every(fine)) world.follow(m.v);
    else if (m.g === 'sink') world.sink(m.i, m.at);
    else if (m.g === 'valve') turnValve(m.i, p);
    else if (m.g === 'seize') world.seize(m.i, m.x, m.z, m.yaw);
    else if (m.g === 'pebble' && fine(m.p) && fine(m.v)) world.toss(new THREE.Vector3().fromArray(m.p), new THREE.Vector3().fromArray(m.v), false);
    else if (m.g === 'end') endGame();
}
function turnValve(i, by) {
    const { world } = poolrooms, before = world.valvesLeft;
    const left = world.valve(i);
    if (world.valvesLeft === before) return;
    const { x, z } = world.plan.valves[i];
    soundEngine.playPoolCue('hinge', 1 / (1 + (Math.hypot(x - state.pos.x, z - state.pos.z) / 9) ** 2), { x, z });
    showToast((by ? by.name + ' // ' : '') + (left ? 'VALVE OPEN // ' + left + ' LEFT' : 'ALL VALVES OPEN // THE GATE IS UP'));
}

function updateGame(dt) {
    const { world } = poolrooms, { me } = world, still = paused() || course.over;
    world.rules.spared = state.adminGodMode || state.adminNoclip || !!state.fall || still || Net.absent;
    if (!still) course.time += dt;
    course.loud = Math.max(0, course.loud - dt * .55);
    // The knees give a little on landing.
    course.dipSpeed += (-course.dip * 190 - course.dipSpeed * 21) * dt;
    course.dip = Math.max(0, course.dip + course.dipSpeed * dt);
    for (const event of world.events.splice(0)) {
        if (event.k === 'noise') {
            splashHeard(event, true);
            Net.game('noise', { x: +event.x.toFixed(2), z: +event.z.toFixed(2), v: +event.v.toFixed(2), kind: event.kind });
        } else if (event.k === 'sink') Net.game('sink', { i: event.i, at: event.at });
        else if (event.k === 'land') { course.dipSpeed += Math.min(2.4, event.v * .34) * options.bob / 100; soundEngine.playPoolStep(0, event.v > 4); }
        else if (event.k === 'leap') soundEngine.playPoolStep(0, false);
        else if (event.k === 'mark') showToast('CHECKPOINT // PEBBLES REFILLED');
        else if (event.k === 'valve') { turnValve(event.i); Net.game('valve', { i: event.i }, 'v:' + event.i); }
        else if (event.k === 'shove') document.getElementById('impact').animate([{ opacity: .35 }, { opacity: 0 }], 260);
    }
    const beast = !state.fall && world.catching(state.pos);
    if (beast) beginGrab(beast);
    if (world.done && !state.fall && !still) { nextHall(); return; }
    const pebbles = '●'.repeat(me.carried) + '○'.repeat(StillWater.PEBBLES - me.carried), level = Math.round(course.loud * 10), time = clockText(Math.floor(course.time * 10) / 10);
    const text = [course.level, course.ease, pebbles, level, time, world.valvesLeft].join();
    if (text === course.shown) return;
    course.shown = text;
    document.getElementById('course-hall').textContent = (course.level + 1) + '/' + StillWater.LEVELS.length + '  ' + StillWater.LEVELS[course.level].name;
    document.getElementById('course-time').textContent = time + '  ' + StillWater.EASE[course.ease].name + (world.valvesLeft ? '  VALVES LEFT ' + world.valvesLeft : '');
    document.getElementById('course-pebbles').textContent = pebbles;
    [...document.getElementById('course-loud').children].forEach((bar, i) => bar.classList.toggle('on', i < level));
}

// Caught in the water: it comes up in front of the lens, takes hold and goes down again.
function beginGrab({ i }) {
    const { x, z } = state.pos;
    freeHands();
    poolrooms.world.seize(i, x, z, state.yaw);
    Net.game('seize', { i, x: +x.toFixed(3), z: +z.toFixed(3), yaw: +state.yaw.toFixed(3) });
    state.fall = { grabbed: i, phase: 'grabbed', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0, yaw: state.yaw, pitch: state.pitch, from: state.pos.clone(), counter: '' };
    course.falls++;
    Net.fell();
    soundEngine.playPoolCue('seize');
    document.getElementById('impact').animate([{ opacity: .6 }, { opacity: 0 }], 350);
}
function updateGrab(dt) {
    const fall = state.fall, { smoothstep, lerp } = THREE.MathUtils, { world } = poolrooms, comfort = options.bob / 100;
    fall.time += dt;
    const t = fall.time;
    if (fall.phase === 'dead') {
        if (t > .7) setTapeCut('dead');
        if (t < 2.4) return;
        const spot = world.start();
        state.health = 100;
        state.pos.set(spot.x, 0, spot.z);
        state.yaw = spot.yaw;
        state.pitch = -.05;
        cancelFall();
        clearPlayerInput();
        world.me.carried = StillWater.PEBBLES;
        poolrooms.mood = null;
        return;
    }
    const surface = world.waterLevel, down = smoothstep(t, .95, 2.15), shake = (.05 * smoothstep(t, .35, .6) + .05 * down) * comfort;
    state.pos.y = lerp(lerp(fall.from.y, surface + .52, smoothstep(t, 0, .4)), surface - 2.5, down * down);
    state.pitch = lerp(fall.pitch, .06, smoothstep(t, 0, .4)) + .25 * down;
    fall.roll = .22 * down * comfort;
    fall.shakeX = (Math.random() - .5) * shake;
    fall.shakeY = (Math.random() - .5) * shake;
    const deep = surface - state.pos.y;
    setUnderwater(deep > 0 ? Math.min(1.9, .4 + deep * .6) : 0);
    if (deep > 0 && !fall.under) { fall.under = true; soundEngine.playPoolCue('under'); }
    document.getElementById('canvas-container').style.filter = deep > 0 ? 'blur(' + Math.min(5, 1 + deep * 1.6).toFixed(2) + 'px)' : '';
    if (t < 2.3) return;
    tapeCut.counter.textContent = fall.counter = document.getElementById('hud-clock').textContent;
    setTapeCut('black');
    document.getElementById('canvas-container').style.filter = '';
    Net.died('TAKEN BY THE LISTENER');
    fall.roll = fall.shakeX = fall.shakeY = 0;
    setFallPhase('dead');
}

// ---- The list of games in the menu ----
const chosen = { hall: 0, ease: 1, map: 0 };
function syncGames() {
    const { LEVELS, EASE } = StillWater;
    [...document.getElementById('game-ease').children].forEach((button, i) => button.setAttribute('aria-pressed', i === chosen.ease));
    [...document.getElementById('game-halls').children].forEach(({ firstChild: button }, i) => {
        button.disabled = i > records.open;
        button.setAttribute('aria-pressed', i === chosen.hall);
    });
    const best = records.best[chosen.ease + '-' + chosen.hall];
    document.getElementById('game-hall').textContent = LEVELS[chosen.hall].name;
    document.getElementById('game-best').textContent = best ? 'BEST ' + clockText(best) : '';
    document.getElementById('game-start').textContent = 'PLAY HALL ' + (chosen.hall + 1) + ' // ' + EASE[chosen.ease].name;
    [...document.getElementById('zombie-maps').children].forEach((button, i) => button.setAttribute('aria-pressed', i === chosen.map));
    document.getElementById('zombie-best').textContent = Rounds.best[chosen.map] ? 'BEST: ROUND ' + Rounds.best[chosen.map] : 'NOT PLAYED YET';
    document.getElementById('zombie-start').textContent = 'PLAY ' + Zombies.MAPS[chosen.map].name;
}
// The hall and the difficulty that are marked on the page of the game.
const chosenGame = () => [chosen.hall, chosen.ease], chosenMap = () => chosen.map;
function showGames() {
    chosen.hall = Math.min(chosen.hall, records.open);
    syncGames();
}
function setUpGames() {
    const button = (text, label, act) => {
        const made = document.createElement('button');
        made.type = 'button';
        made.textContent = text;
        if (label) made.setAttribute('aria-label', label);
        made.addEventListener('click', () => { soundEngine.init(); soundEngine.playClick(); act(); syncGames(); });
        return made;
    };
    StillWater.EASE.forEach(({ name }, i) => document.getElementById('game-ease').append(button(name, '', () => { chosen.ease = i; })));
    StillWater.LEVELS.forEach(({ name }, i) => {
        const item = document.createElement('li');
        item.style.display = 'flex';
        item.append(button(i + 1, 'Hall ' + (i + 1) + ': ' + name, () => { chosen.hall = i; }));
        document.getElementById('game-halls').append(item);
    });
    Zombies.MAPS.forEach(({ name }, i) => document.getElementById('zombie-maps').append(button(name, '', () => { chosen.map = i; })));
    chosen.hall = records.open;
    showGames();
}

// Straight into a fresh layout, without the fall.
function restartPoolrooms() {
    cancelFall();
    endDoorCinematic();
    enterPoolrooms();
    state.pos.y = CONFIG.eyeHeight;
    while (!poolrooms.world.ready(state.pos.x, state.pos.z)) poolrooms.world.update(0, state.pos, 50);
    updateCameraTransform();
}

// Puts the player in a doorway of the nearest hall of each rarer kind in turn.
const RARE_HALLS = [
    ['GALLERY HALL', p => p.kind === 'terraces'], ['WATERFALL HALL', p => p.kind === 'falls'], ['TOWER STAIR', p => p.kind === 'helix'],
    ['ABANDONED WATER PARK', p => p.kind === 'playground'], ['HALL OF PIERS', p => p.kind === 'piers'], ['AMBER POOL', p => p.kind === 'lounge'],
    ['SPIRAL STAIR', p => p.kind === 'spiral'], ['CURVED CORRIDOR', p => p.kind === 'bend'], ['NIGHT TUNNEL', p => p.kind === 'night'],
    ['SUNLIT HALL', p => p.sun && p.kind !== 'bend'], ['DARK HALL', p => p.mood === 'dark' && p.kind !== 'night'],
    ['RED HALL', p => p.kind === 'red'], ['WHIRLPOOL', p => p.kind === 'whirlpool'], ['DARK HALL, OCCUPIED', (p, items) => items.some(item => item.apart)]
];
function teleportToRareHall() {
    if (!inPoolrooms() || inCourtyard() || inMatch()) restartPoolrooms();
    cancelFall();
    calmDrain();
    const [label, test] = RARE_HALLS[poolrooms.rare++ % RARE_HALLS.length], { world } = poolrooms;
    let spot = world.findHall(test);
    if (!spot && label === 'WHIRLPOOL' && world.conjure(state.pos)) spot = world.findHall(test);
    if (!spot) return label + ' NOT ON THIS FLOOR';
    state.pos.set(spot.x, CONFIG.eyeHeight, spot.z);
    state.floorY = world.settle(spot.x, spot.z);
    state.yaw = spot.yaw;
    state.pitch = -.05;
    poolrooms.plunge = 0;
    poolrooms.mood = null;
    while (!world.ready(spot.x, spot.z)) world.update(0, state.pos, 50);
    updateCameraTransform();
    Net.gather();
    return label;
}

// The haze, the stray light and the light on the arms follow the hall the player is in.
function updateMood(dt) {
    const { world } = poolrooms, { fall } = state, now = state.elapsedSeconds, old = poolrooms.mood;
    if (!old || now > old.until || now < old.until - 1) {
        const eye = Math.max(state.pos.y, .4), seen = world.mood(state.pos.x, eye, state.pos.z);
        // The haze is that of the hall being looked into, which matters in a doorway.
        const ahead = world.mood(state.pos.x - Math.sin(state.yaw) * 3, eye, state.pos.z - Math.cos(state.yaw) * 3), sunny = ahead.name === 'sun' ? 1.2 : 1;
        const target = { until: now + .2, red: seen.red, density: ahead.density || seen.density || ZONES.pool.density, stray: ahead.stray.map(v => v ** .7 * sunny), arms: seen.light.map((v, k) => v + .28 * seen.stray[k]) };
        poolrooms.mood = Object.assign(target, { now: old ? old.now : [target.stray.slice(), target.arms.slice()] });
    }
    const { stray, arms: lit, now: [haze, glow], red } = poolrooms.mood, ease = 1 - Math.exp(-dt * 2.2), look = inCourtyard() ? ZONES.court : inGame() ? ZONES.game : inZombies() ? zombieLook() : ZONES.pool;
    for (let k = 0; k < 3; k++) {
        haze[k] += (stray[k] - haze[k]) * ease;
        glow[k] += (lit[k] - glow[k]) * ease * 1.6;
    }
    // Large halls are clearer, or their far walls would be lost.
    poolrooms.density = old ? poolrooms.density + (poolrooms.mood.density - poolrooms.density) * ease : poolrooms.mood.density;
    const tint = (color, hex, [r, g, b]) => { color.setHex(hex); color.r *= r; color.g *= g; color.b *= b; };
    tint(poolrooms.haze, look.haze, haze);
    if (!fall?.drain && !fall?.dive) setUnderwater(0);
    tint(roomLight.color, look.sky, haze);
    tint(roomLight.groundColor, look.ground, haze);
    const most = Math.max(...glow, .001), shade = glow.map(v => .3 + .7 * v / most);
    poolrooms.armLight = THREE.MathUtils.clamp(.04 + (glow[0] + glow[1] + glow[2]) / 3, .13, 1.1);
    viewLights.forEach(({ light }, i) => {
        tint(light.color, look.arms[i][0], shade);
        if (light.groundColor) tint(light.groundColor, look.arms[i][1], shade);
    });
    // Voices from a red hall, too far off to be made out.
    if (red > .15 && !fall && !state.menuOpen && now > poolrooms.chantAt) {
        if (poolrooms.chantAt) soundEngine.playPoolCue(Math.random() < .7 ? 'chant' : 'slither', red);
        poolrooms.chantAt = now + (poolrooms.chantAt ? 9 + Math.random() * 10 : 1.5);
    }
}

function leavePoolrooms() {
    if (!inPoolrooms()) return;
    const { kept } = poolrooms;
    calmDrain();
    poolrooms.world.leave();
    poolrooms.world = poolrooms.pools;
    poolrooms.kept = null;
    state.colliders = kept.colliders;
    state.flickerLights = kept.flickerLights;
    archive.defaultDeck = kept.deck;
    for (const [list, items] of kept.lists) list.push(...items);
    setZone('level');
    lastViewSignature = '';
}

function updateFooting(dt) {
    if (inGame() && !state.adminNoclip) {
        state.floorY = poolrooms.world.move(state.pos, dt, state.yaw, { jump: course.jump, held: !!(state.keys['ShiftLeft'] || state.keys['ShiftRight']) });
        course.jump = false;
        return;
    }
    const target = state.adminNoclip ? inCourtyard() ? state.floorY : 0 : inPoolrooms() ? poolrooms.world.ground(state.pos.x, state.pos.z) : 0;
    // Off a diving board or a deep edge: a real drop, with a splash at the surface.
    if (state.floorY - target > 1.1) poolrooms.plunge = Math.max(poolrooms.plunge, .01);
    if (poolrooms.plunge > 0) {
        const before = state.floorY;
        poolrooms.plunge += 12 * dt;
        state.floorY = Math.max(target, before - poolrooms.plunge * dt);
        const surface = inPoolrooms() ? poolrooms.world.level(state.pos.x, state.pos.z) : 0;
        if (before > surface && state.floorY <= surface && target < surface) {
            showSplash(new THREE.Vector3(state.pos.x - Math.sin(state.yaw) * .5, surface, state.pos.z - Math.cos(state.yaw) * .5));
        }
        if (state.floorY <= target) poolrooms.plunge = 0;
        return;
    }
    state.floorY += (target - state.floorY) * (1 - Math.exp(-dt * 8));
}

// 0 on dry floor, rising to 1 where the feet leave the bottom.
function waterDepth() {
    if (inGame()) return poolrooms.world.wet && !state.adminNoclip ? 1 : 0;
    return inPoolrooms() && !state.adminNoclip ? Math.min(1, poolrooms.world.depth(state.pos.x, state.pos.z)) : 0;
}

function wade(distance, depth) {
    poolrooms.stroke += distance;
    if (depth <= 0 || poolrooms.stroke < .42) return;
    poolrooms.stroke = 0;
    poolrooms.world.ripple(state.pos.x, state.pos.z, .75);
}

// Currents and waves move whoever stands or swims in them. This is not counted as walking.
function carry(dt) {
    const depth = waterDepth();
    if (depth <= 0) return;
    const [u, v] = poolrooms.world.flow(state.pos.x, state.pos.z), hold = Math.min(1, depth * 1.6);
    if (!u && !v) return;
    state.pos.x += u * hold * dt;
    state.pos.z += v * hold * dt;
    resolvePlayerCollisions(state.pos);
}

// Caught in a whirlpool: the current turns the view with it, and the eye takes one down a floor.
function ridden(dt) {
    const { world } = poolrooms, { x, z } = state.pos;
    if (state.fall || paused() || state.adminNoclip) return;
    const whirl = world.whirlAt(x, z);
    if (!whirl) return;
    const [u, v] = world.flow(x, z), round = ((x - whirl.x) * v - (z - whirl.z) * u) / Math.max(1, whirl.distance ** 2);
    state.yaw -= Math.min(2.4, round) * .5 * dt * options.bob / 100;
    if (whirl.distance < WHIRL_RULES.eye) beginDive({ x: whirl.x, z: whirl.z, water: world.level(whirl.x, whirl.z), whirl: true });
}

// Messages from Level 188, found pages, and the one who walks the corridors.
const foundPage = { screen: document.getElementById('found-page'), x: 0, z: 0, until: 0 };
function closePage() {
    foundPage.screen.hidden = true;
}
function updateCourtyard() {
    const { court } = poolrooms, { x, z } = state.pos;
    court.spared = state.adminGodMode;
    court.steady(options.flicker !== 'ON');
    soundEngine.setEcho(court.indoors(x, z) ? .14 : .55);
    for (const notice of court.notices.splice(0)) {
        if (!notice.page) { showToast(notice.text); continue; }
        foundPage.screen.firstChild.textContent = notice.page;
        foundPage.screen.lastChild.textContent = 'PAGE ' + notice.count + ' OF ' + notice.of;
        foundPage.screen.hidden = false;
        Object.assign(foundPage, { x, z, until: state.elapsedSeconds + 14 });
        soundEngine.playPoolCue('page');
    }
    if (!foundPage.screen.hidden && (state.fall || state.elapsedSeconds > foundPage.until || Math.hypot(x - foundPage.x, z - foundPage.z) > 1.1)) closePage();
    if (court.seized() && !state.fall) {
        freeHands();
        soundEngine.playPoolCue('seize');
        beginWaking(true);
    }
}

// Sounds of the attractions, and water running down the lens.
function updateAttractions(dt) {
    const { world } = poolrooms, { x, z } = state.pos;
    for (const { kind, x: a, z: b } of world.heard.splice(0)) {
        const strength = Math.max(kind === 'maelstrom' ? .4 : inCourtyard() ? .25 : 0, 1 / (1 + (Math.hypot(a - x, b - z) / 9) ** 2));
        if (strength > .12 && !state.fall) soundEngine.playPoolCue(kind, strength, { x: a, z: b });
    }
    soundEngine.setRush(world.group.visible ? world.roar(x, z) : 0);
    if (inCourtyard()) updateCourtyard();
    if (inGame()) updateGame(dt);
    else if (inZombies()) Rounds.update(dt);
    ridden(dt);
    const under = state.fall || paused() || state.adminNoclip ? 0 : world.drench(x, z), before = poolrooms.soak;
    if (under > .3 && before < .15) soundEngine.playPoolStep(.6, true);
    poolrooms.soak = Math.max(under, before - dt * .8);
    if (!state.fall && (before > 0 || poolrooms.soak > 0)) {
        if (poolrooms.soak < .02) poolrooms.soak = 0;
        const blur = 3.2 * poolrooms.soak * (.8 + .2 * Math.sin(state.elapsedSeconds * 17));
        document.getElementById('canvas-container').style.filter = blur > .05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
    }
}

// ---- The fall, the cut and the resumed recording ----
const tapeCut = {
    screen: document.getElementById('tape-cut'),
    mode: document.getElementById('tape-cut-mode'),
    counter: document.getElementById('tape-cut-counter'),
    canvas: document.getElementById('tape-cut-noise'),
    image: null
};

// Coverage 1 fills the frame with snow; lower values leave tracking bands.
function drawTapeNoise(coverage) {
    const { canvas } = tapeCut, context = canvas.getContext('2d');
    canvas.hidden = coverage <= 0 || options.flicker === 'OFF';
    if (canvas.hidden) return;
    const { width, height } = canvas;
    const image = tapeCut.image ||= context.createImageData(width, height);
    const contrast = options.flicker === 'REDUCED' ? .4 : 1;
    const top = Math.random() * height, band = height * coverage * .55;
    for (let y = 0; y < height; y++) {
        const inBand = coverage >= 1 || (y - top + height) % height < band || y > height * (1 - coverage * .3);
        const line = Math.random();
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const level = 74 + (Math.random() * 190 * (.35 + .65 * line) - 60) * contrast;
            image.data[i] = level * .97;
            image.data[i + 1] = level;
            image.data[i + 2] = level * .94;
            image.data[i + 3] = inBand && Math.random() < .3 + coverage * .7 ? 235 : 0;
        }
    }
    context.putImageData(image, 0, 0);
}

function setTapeCut(mode) {
    const { screen } = tapeCut;
    if (screen.dataset.mode === (mode || '')) return;
    screen.hidden = !mode;
    document.body.classList.toggle('tape-lost', !!mode);
    screen.dataset.mode = mode || '';
    tapeCut.mode.textContent = mode === 'pause' ? '❚❚ PAUSE' : mode === 'resume' || mode === 'clear' ? '▶ RESUME' : mode === 'dead' ? 'YOU DIED' : '';
}

function beginFall(hole) {
    if (state.fall || state.menuOpen || !holes.list.includes(hole)) return;
    freeHands();
    state.fall = {
        hole, phase: 'leap', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0,
        fromX: state.pos.x, fromZ: state.pos.z, fromY: state.pos.y, yaw: state.yaw, pitch: state.pitch,
        toYaw: Math.atan2(state.pos.x - hole.x, state.pos.z - hole.z), counter: ''
    };
}

// Puts away everything that needs the player's hands or attention.
function freeHands() {
    setTapeIndexOpen(false);
    setFieldLogOpen(false);
    setAdminPanelOpen(false, false);
    toggleZoom(false);
    clearPlayerInput();
    stopPlayerDialogue();
    resetBreathing();
    motionRig.sip = 0;
    state.crouchTouch = false;
    document.getElementById('btn-touch-crouch')?.classList.remove('active');
}

function setFallPhase(phase) {
    state.fall.phase = phase;
    state.fall.time = 0;
}

function cancelFall() {
    if (!state.fall) return;
    if (state.fall.slide) {
        poolrooms.tube?.hide();
        poolrooms.world.group.visible = inPoolrooms();
    }
    if (state.fall.drain) {
        calmDrain();
        setUnderwater(0);
        state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z);
    }
    if (state.fall.dive) {
        setUnderwater(0);
        poolrooms.world.group.visible = inPoolrooms();
        state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z);
    }
    if (state.fall.waking) state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z);
    if (state.fall.grabbed != null) { setUnderwater(0); state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z); }
    state.fall = null;
    state.pos.y = standHeight();
    setEyelids(1);
    setTapeCut(null);
    document.getElementById('canvas-container').style.filter = '';
    soundEngine.setTapeSilence(false);
}

// Every hole lets out in the Poolrooms.
function landPlayer() {
    state.stepTimer = 0;
    motionRig.stride = motionRig.weight = 0;
    for (const creature of rebarMonsters) {
        const data = creature.userData;
        data.alertUntil = data.huntTimer = data.moveSpeed = 0;
        data.wasChasing = data.seesPlayer = data.provoked = false;
        data.huntPath.length = 0;
        data.pauseUntil = state.elapsedSeconds + 4;
    }
    state.lostContactAt = 0;
    enterPoolrooms(false, 'fall');
    state.pitch = motionRig.lastPitch = .2;
    state.fall.yaw = motionRig.lastYaw = state.yaw;
}

function updateFall(dt) {
    const fall = state.fall, { smoothstep, lerp } = THREE.MathUtils;
    fall.time += dt;
    const t = fall.time, comfort = options.bob / 100;
    if (fall.phase === 'leap') {
        const k = Math.min(1, t / .7), across = smoothstep(k, .12, 1);
        state.pos.x = lerp(fall.fromX, fall.hole.x, across);
        state.pos.z = lerp(fall.fromZ, fall.hole.z, across);
        state.pos.y = lerp(fall.fromY, CONFIG.eyeHeight, across) - .16 * Math.sin(Math.PI * smoothstep(k, 0, .3)) + .30 * Math.sin(Math.PI * smoothstep(k, .24, 1));
        const turn = Math.atan2(Math.sin(fall.toYaw - fall.yaw), Math.cos(fall.toYaw - fall.yaw));
        state.yaw = fall.yaw + turn * smoothstep(k, 0, .7);
        state.pitch = lerp(fall.pitch, -1.12, smoothstep(k, 0, .9));
        if (k === 1) { fall.speed = 1.6; setFallPhase('drop'); }
    } else if (fall.phase === 'drop') {
        fall.speed = Math.min(22, fall.speed + 9.4 * dt);
        state.pos.y -= fall.speed * dt;
        const drift = smoothstep(t, .1, 1.2) * .34;
        state.pos.x = fall.hole.x + Math.sin(t * 1.7) * drift;
        state.pos.z = fall.hole.z + (1 - Math.cos(t * 1.3)) * drift * .6;
        // First the dark below, then a tumble back toward the shrinking light.
        state.pitch = lerp(lerp(-1.12, -1.42, smoothstep(t, 0, .5)), 1.4, smoothstep(t, .95, 1.75));
        state.yaw = fall.toYaw + .5 * smoothstep(t, .5, 2.3);
        fall.roll = .16 * Math.sin(t * 3.1) * smoothstep(t, 0, .6) + .85 * smoothstep(t, 1, 2.3);
        fall.shakeX = (Math.random() - .5) * fall.speed * .0016 * comfort;
        fall.shakeY = (Math.random() - .5) * fall.speed * .0016 * comfort;
        if (options.flicker !== 'OFF' && t > .8 && Math.random() < dt * (options.flicker === 'REDUCED' ? 1.6 : 5) * t) {
            glitchBurstTimer = .05 + Math.random() * .1;
        }
        if (t >= 2.25) {
            fall.counter = document.getElementById('hud-clock').textContent;
            tapeCut.counter.textContent = fall.counter;
            soundEngine.playCue('tapeStop');
            setFallPhase('cut');
            setTapeCut('static');
            fall.roll = fall.shakeX = fall.shakeY = 0;
            landPlayer();
        }
    } else if (fall.phase === 'cut') {
        if (t >= .24) soundEngine.setTapeSilence(true);
        if (t < .2) drawTapeNoise(1);
        else if (t < 1.15) { drawTapeNoise(0); setTapeCut('black'); }
        else if (!fall.resumeAt) {
            setTapeCut('pause');
            const ready = !inPoolrooms() || poolrooms.world.ready(state.pos.x, state.pos.z);
            if (t > 2.6 && (ready || t > 6)) {
                fall.resumeAt = t;
                soundEngine.setTapeSilence(false);
                soundEngine.playCue('tapeResume');
                setTapeCut('resume');
            }
        } else if (t > fall.resumeAt + .5) {
            setFallPhase('wake');
            setTapeCut('clear');
            arms.reset();
        }
    } else {
        // The picture settles while the operator gets back up.
        const clearing = 1 - smoothstep(t, 0, .85);
        drawTapeNoise(clearing > .02 ? clearing * .9 : 0);
        if (t > 1.5) setTapeCut(null);
        if (options.flicker !== 'OFF' && t < .7 && Math.random() < dt * 9) glitchBurstTimer = .06;
        const blur = 7 * (1 - smoothstep(t, .15, .8)) + 2.6 * Math.sin(Math.PI * smoothstep(t, .8, 1.5));
        document.getElementById('canvas-container').style.filter = blur > .05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
        const rise = .55 * smoothstep(t, .9, 1.7) + .45 * smoothstep(t, 1.8, 2.7);
        state.pos.y = Net.dry(state.floorY + lerp(.3, CONFIG.eyeHeight, rise));
        fall.roll = 1.22 * (1 - smoothstep(t, .85, 1.8)) - .07 * Math.sin(Math.PI * smoothstep(t, 1.6, 2.7));
        state.pitch = lerp(.2, -.04, smoothstep(t, 1, 2.6)) - .22 * Math.sin(Math.PI * smoothstep(t, 1.1, 2.5));
        state.yaw = fall.yaw + .16 * Math.sin(Math.PI * smoothstep(t, 1.4, 2.8));
        if (t >= 2.8) {
            cancelFall();
            clearPlayerInput();
            state.lastMonsterDamage = state.elapsedSeconds + 2;
            showToast(!fall.died ? 'RECORDING RESUMED // POSITION UNKNOWN' :
                fall.died === 'saved' ? '◀◀ REWIND // ITEMS SAVED' : fall.cause + ' // ITEMS LOST');
        }
    }
}

// =========================================================================
// 7c. POOLROOMS: SLIDES AND DRAINS
// =========================================================================
// A tube slide leads to a floor below. One in five ends in a mouth instead.
const SLIDE_MOUTH = .20;

function slideInReach() {
    if (!inPoolrooms() || state.fall || state.zooming || state.adminNoclip) return null;
    if (inCourtyard() || inMatch()) {
        const found = poolrooms.world.reach(state.pos, state.yaw);
        if (!found) return null;
        // One target per thing, or a key still held down would set it off again.
        const target = found.key.target ||= { object: poolrooms.world.group, key: 'E', silentClick: true };
        target.label = found.label;
        target.hint = found.hint;
        target.holdDuration = found.hold > .1 && found.hold !== true ? found.hold : found.hold || found.sink || found.vault ? .55 : .22;
        target.action = () => {
            const said = found.act?.();
            if (typeof said === 'string') showToast(said);
            if (found.vault) beginVault(found.vault);
            if (found.sink) beginDive({ ...found.sink, water: poolrooms.world.level(state.pos.x, state.pos.z) });
            if (found.music) { poolrooms.music = true; Net.record(null); soundEngine.changeGramophoneTrack(); }
        };
        return target;
    }
    if (state.floorY < -.3) {
        const shaft = poolrooms.world.shaftNear(state.pos.x, state.pos.z);
        if (!shaft || state.floorY > shaft.water - .8) return null;
        poolrooms.shaft = shaft;
        return poolrooms.deep ||= {
            object: poolrooms.world.group, label: 'DIVE DOWN', hint: 'Hold E to dive into the dark',
            key: 'E', holdDuration: .55, silentClick: true, action: () => beginDive(poolrooms.shaft)
        };
    }
    const item = poolrooms.world.slideNear(state.pos.x, state.pos.z, state.yaw);
    if (!item) return null;
    return item.target ||= {
        object: poolrooms.world.group, label: 'SLIDE DOWN', hint: 'Hold E to go down the slide',
        key: 'E', holdDuration: .55, silentClick: true, action: () => beginSlide(item)
    };
}

function beginSlide(item) {
    if (state.fall || state.menuOpen || !inPoolrooms()) return;
    freeHands();
    const tube = item.model.ride === 'tube';
    const slide = {
        item, tube, s: 0, joint: 0, below: false, growled: false, bitten: false,
        mouth: tube && eventRules.mouths && !state.adminGodMode && Math.random() < SLIDE_MOUTH,
        side: Math.random() < .5 ? 1 : -1, hall: { x: state.pos.x, z: state.pos.z }, velocity: new THREE.Vector3()
    };
    const spot = (u, y, v) => new THREE.Vector3(item.x + u * item.cos + v * item.sin, item.y + y, item.z - u * item.sin + v * item.cos);
    if (tube) {
        poolrooms.tube ||= PoolSlide.create(THREE);
        scene.add(poolrooms.tube.group);
        slide.climb = [state.pos.clone(), spot(0, 1.02, .85), spot(0, .68, .12)];
        slide.yaw = item.yaw;
        slide.length = poolrooms.tube.length;
    } else if (item.model.track) {
        // Up the stairs of a slide tower and down the lane nearest to where the climb began.
        const { climb, run, lanes } = item.model.track, dx = state.pos.x - item.x, dz = state.pos.z - item.z, u = dx * item.cos - dz * item.sin;
        const { across } = item.model.track, side = across ? dx * item.sin + dz * item.cos : u;
        const lane = lanes.reduce((best, x) => Math.abs(x - side) < Math.abs(best - side) ? x : best);
        const way = ([x, y, z], last) => across ? spot(x, y, z + (last ? lane : 0)) : spot(x + (last ? lane : 0), y, z);
        slide.climb = [state.pos.clone(), ...climb.map((point, k) => way(point, k === climb.length - 1)), way(run[0], true)];
        slide.curve = new THREE.CatmullRomCurve3(run.map(point => way(point, true)));
        slide.length = slide.curve.getLength();
        slide.yaw = slidePoint(slide, 0).yaw;
    } else {
        // Up the ladder, then down the open flume.
        slide.climb = [state.pos.clone(), spot(0, 1.62, -2.75), spot(0, 2.95, -1.95), spot(0, 2.30, -1.32)];
        slide.yaw = item.yaw + Math.PI;
        slide.curve = new THREE.CatmullRomCurve3([spot(0, 2.30, -1.32), spot(0, 2.18, -.98), spot(0, 1.58, -.30), spot(0, 1.05, .55), spot(0, .78, 1.25), spot(0, .74, 1.60)]);
        slide.length = slide.curve.getLength();
    }
    slide.rise = new THREE.CatmullRomCurve3(slide.climb, false, 'centripetal');
    state.fall = {
        slide, phase: 'mount', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0,
        yaw: state.yaw, pitch: state.pitch, counter: ''
    };
}

// Where the rider is, and which way the slide points there.
function slidePoint(slide, s, out = {}) {
    if (slide.tube) return poolrooms.tube.at(s, out);
    const u = THREE.MathUtils.clamp(s / slide.length, 0, 1), at = slide.curve.getPointAt(u), way = slide.curve.getTangentAt(u);
    return Object.assign(out, { x: at.x, y: at.y, z: at.z, yaw: slide.item.model.track ? Math.atan2(-way.x, -way.z) : slide.yaw, pitch: Math.asin(way.y) });
}

// Nothing but the tube can be seen from inside it, so the floor is exchanged here.
function leaveFloor(slide) {
    slide.below = true;
    if (slide.mouth) { poolrooms.world.group.visible = false; return; }
    const { yaw, pitch } = state;
    const end = enterPoolrooms(true);
    poolrooms.world.group.visible = false;
    state.yaw = yaw;
    state.pitch = pitch;
    slide.hall = { x: end.x, z: end.z };
    const before = poolrooms.tube.group.rotation.y;
    poolrooms.tube.lay(slide.length, end.x, end.y, end.z, end.yaw);
    const turned = poolrooms.tube.group.rotation.y - before;
    state.yaw += turned;
    motionRig.lastYaw += turned;
}

function updateSlide(dt) {
    const fall = state.fall, { slide } = fall, { smoothstep, lerp, clamp } = THREE.MathUtils;
    const comfort = options.bob / 100, near = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
    fall.time += dt;
    const t = fall.time;
    poolrooms.tube?.update(dt, slide.s);
    if (fall.phase === 'mount') {
        const k = Math.min(1, t / (slide.tube ? 1.05 : slide.item.model.track ? slide.item.model.track.mount || 3.6 : 2.3)), u = smoothstep(k, 0, 1);
        state.pos.copy(slide.rise.getPoint(u));
        state.yaw = fall.yaw + near(fall.yaw, slide.yaw) * smoothstep(k, 0, .5);
        state.pitch = lerp(fall.pitch, slide.tube ? -.30 : -.22, smoothstep(k, 0, .7));
        fall.roll = slide.tube ? .05 * Math.sin(Math.PI * k) : .03 * Math.sin(k * 16) * comfort * (1 - k);
        if (Math.floor(k * (slide.tube ? 2 : 5)) > slide.joint) {
            slide.joint++;
            soundEngine.playPoolStep(0, false);
        }
        if (k === 1) {
            fall.speed = 1.3;
            fall.pitch = state.pitch;
            slide.joint = 0;
            if (slide.tube) {
                const start = slide.climb[2];
                poolrooms.tube.begin(slide.side, slide.mouth);
                poolrooms.tube.lay(-.12, start.x, start.y - .08, start.z, slide.yaw);
                slide.s = -.12;
            }
            setFallPhase('ride');
        }
    } else if (fall.phase === 'ride') {
        const at = slidePoint(slide, slide.s);
        // Faster with every metre: the further down, the harder the pull. A steep stretch adds
        // to it, a flat one takes some of it away, but nothing ever slows the ride.
        const pull = (1.5 + .085 * Math.max(0, slide.s)) * clamp(.55 - 1.1 * Math.sin(at.pitch), .35, 1.5);
        // Those who follow someone else down come one after the other.
        if (slide.wait > 0) { slide.wait -= dt; drawTapeNoise(slide.wait > slide.blank ? 1 : 0); setTapeCut(slide.wait > slide.blank ? 'static' : slide.wait > 0 ? 'black' : null); fall.time = 0; return; }
        fall.speed = clamp(fall.speed + pull * dt, 1.3, 20);
        slide.s = Math.min(slide.length, slide.s + fall.speed * dt);
        if (slide.tube && !slide.below && slide.s > .35) leaveFloor(slide);
        slidePoint(slide, slide.s, at);
        const ahead = slidePoint(slide, slide.s + .9 + fall.speed * .04), settle = smoothstep(t, 0, .5);
        const bend = near(at.yaw, ahead.yaw) / (.9 + fall.speed * .04);
        // Riding up the wall of the tube in the bends.
        const lean = clamp(-bend * fall.speed * .12, -.5, .5) * comfort, high = slide.tube ? .08 : 0;
        state.pos.set(at.x + Math.cos(at.yaw) * lean * -.22, at.y + high, at.z - Math.sin(at.yaw) * lean * -.22);
        const turn = 1 - Math.exp(-dt * 9);
        state.yaw += near(state.yaw, slide.tube || slide.item.model.track ? ahead.yaw : slide.yaw) * turn;
        state.pitch += (lerp(fall.pitch, (slide.tube ? ahead.pitch * .92 : at.pitch * .6) + .05, settle) - state.pitch) * turn;
        fall.roll += (-lean * .8 - fall.roll) * (1 - Math.exp(-dt * 5));
        fall.shakeX = (Math.random() - .5) * fall.speed * .0011 * comfort;
        fall.shakeY = (Math.random() - .5) * fall.speed * .0011 * comfort;
        if (slide.tube && Math.floor(slide.s / 3) > slide.joint) {
            slide.joint = Math.floor(slide.s / 3);
            soundEngine.playPoolCue('joint', Math.min(1, fall.speed / 16));
        }
        const left = slide.length - slide.s;
        if (slide.mouth) {
            if (left < 17 && !slide.growled) { slide.growled = true; soundEngine.playPoolCue('growl'); }
            poolrooms.tube.open(.45 + .06 * Math.sin(t * 2.4) + .5 * smoothstep(-left, -9, -2));
        } else if (slide.tube && left < 14 && !poolrooms.world.group.visible) {
            const { x, z } = slide.hall;
            while (left < 9 && !poolrooms.world.ready(x, z)) poolrooms.world.update(0, new THREE.Vector3(x, 0, z), 50);
            poolrooms.world.group.visible = poolrooms.world.ready(x, z);
        }
        if (left <= 0) {
            slide.velocity.set(-Math.sin(at.yaw) * Math.cos(at.pitch), Math.sin(at.pitch), -Math.cos(at.yaw) * Math.cos(at.pitch));
            fall.yaw = state.yaw;
            fall.pitch = state.pitch;
            fall.shakeX = fall.shakeY = 0;
            if (slide.mouth) setFallPhase('swallow');
            else {
                slide.velocity.multiplyScalar(Math.min(8, fall.speed));
                poolrooms.tube?.hide();
                setFallPhase('flight');
            }
        }
    } else if (fall.phase === 'flight') {
        slide.velocity.y -= 9.8 * dt;
        fall.speed = slide.velocity.length();
        state.pos.addScaledVector(slide.velocity, dt);
        state.pitch += (-.5 - state.pitch) * (1 - Math.exp(-dt * 3));
        fall.roll *= Math.exp(-dt * 6);
        const surface = poolrooms.world.waterLevel;
        if (state.pos.y <= surface + .30) {
            const over = new THREE.Vector3(), ahead = -Math.sin(state.yaw), beside = -Math.cos(state.yaw);
            for (const [far, wide] of [[.5, 0], [.75, .4], [.75, -.4]]) {
                showSplash(over.set(state.pos.x + ahead * far + beside * wide, surface, state.pos.z + beside * far - ahead * wide));
            }
            soundEngine.playPoolCue('splash', slide.tube ? 1 : .5);
            slide.velocity.y = 0;
            fall.pitch = state.pitch;
            fall.speed = 0;
            setFallPhase('surface');
        }
    } else if (fall.phase === 'surface') {
        // Under for a moment, then up to where the feet find the bottom or tread water.
        slide.velocity.multiplyScalar(Math.exp(-dt * 3.2));
        state.pos.x += slide.velocity.x * dt;
        state.pos.z += slide.velocity.z * dt;
        state.floorY = poolrooms.world.settle(state.pos.x, state.pos.z);
        const surface = poolrooms.world.waterLevel;
        state.pos.y = lerp(surface + .12, standHeight(), smoothstep(t, .25, 1.2));
        state.pitch = lerp(fall.pitch, .04, smoothstep(t, .1, 1.1));
        fall.roll = .06 * Math.sin(t * 5) * (1 - smoothstep(t, .3, 1.2));
        const blur = 9 * (1 - smoothstep(t, .1, .9));
        document.getElementById('canvas-container').style.filter = blur > .05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
        if (t >= 1.2) {
            cancelFall();
            clearPlayerInput();
            if (slide.tube) showToast('POOLROOMS // ' + poolrooms.floor + (poolrooms.floor === 1 ? ' FLOOR' : ' FLOORS') + ' DOWN');
        }
    } else if (fall.phase === 'swallow') {
        // Past the teeth, a look back at the light, and the jaws meet.
        const end = slidePoint(slide, slide.length), far = 1.42 * smoothstep(t, -.35, .75) - 1.42 * smoothstep(0, -.35, .75);
        state.pos.set(end.x, end.y + .06, end.z).addScaledVector(slide.velocity, far);
        const round = smoothstep(t, .12, .72);
        state.yaw = fall.yaw + Math.PI * round;
        state.pitch = lerp(fall.pitch, -end.pitch * .96, round);
        fall.roll = .35 * Math.sin(Math.PI * round);
        poolrooms.tube.open(1 - smoothstep(t, .62, .98));
        if (t > .90 && !slide.bitten) {
            slide.bitten = true;
            soundEngine.playPoolCue('bite');
            document.getElementById('impact').animate([{ opacity: 1 }, { opacity: 0 }], 500);
        }
        if (t >= 1.12) dieOnTape('SWALLOWED');
    } else updateDeath();
}

// Down the middle of a spiral stair until nothing can be seen, and up into a pool of the floor below.
function beginDive(shaft) {
    if (state.fall || state.menuOpen || !inPoolrooms()) return;
    freeHands();
    state.fall = {
        dive: shaft, phase: 'under', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0,
        yaw: state.yaw, pitch: state.pitch, from: state.pos.clone(), counter: ''
    };
    soundEngine.playPoolStep(.8, true);
}

// 0 closed, 1 open and out of the way.
function setEyelids(open) {
    const lids = document.getElementById('eyelids');
    lids.hidden = open >= 1;
    [...lids.children].forEach((lid, i) => { lid.style.transform = 'translateY(' + ((i ? 1 : -1) * open * 125).toFixed(1) + '%)'; });
}

// Through a ground floor window of Level 188, in or out.
function beginVault(vault) {
    if (state.fall || state.menuOpen || !inCourtyard()) return;
    freeHands();
    const turn = Math.atan2(-(vault.x - vault.mx), -(vault.z - vault.mz)) - state.yaw;
    state.fall = {
        vault, phase: 'vault', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0,
        yaw: state.yaw, turn: Math.atan2(Math.sin(turn), Math.cos(turn)), pitch: state.pitch, from: state.pos.clone(), counter: ''
    };
}

function updateVault(dt) {
    const fall = state.fall, { vault, from } = fall, { smoothstep, lerp } = THREE.MathUtils;
    fall.time += dt;
    const t = fall.time, up = smoothstep(t, 0, .75), over = smoothstep(t, .7, 1.45), stand = CONFIG.eyeHeight;
    state.pos.x = lerp(lerp(from.x, vault.mx, up), vault.x, over);
    state.pos.z = lerp(lerp(from.z, vault.mz, up), vault.z, over);
    state.pos.y = lerp(lerp(from.y, vault.sill + .82, up), stand, over);
    state.yaw = fall.yaw + fall.turn * smoothstep(t, 0, .6);
    state.pitch = lerp(fall.pitch, -.08, up) - .22 * Math.sin(Math.PI * smoothstep(t, .3, 1.4));
    fall.roll = .05 * Math.sin(Math.PI * smoothstep(t, .1, 1.4)) * options.bob / 100;
    if (t < 1.45) return;
    state.floorY = poolrooms.world.settle(vault.x, vault.z);
    cancelFall();
    soundEngine.playFootstep(false);
}

// Arrives under water in a pool one floor further down.
function sinkBelow() {
    const fall = state.fall;
    fall.yaw = state.yaw;
    fall.landing = enterPoolrooms('dive');
    poolrooms.world.group.visible = false;
    state.pos.set(fall.landing.x, -2.35, fall.landing.z);
    updateMood(0);
    setUnderwater(2);
    setEyelids(1);
    setFallPhase('dark');
}

// A whirlpool ends somewhere else entirely. again: back in the middle of the same court.
function beginWaking(again = false) {
    if (again) placeInCourtyard({ ...poolrooms.court.start, y: 0 });
    else enterCourtyard('wake');
    setEyelids(0);
    soundEngine.setTapeSilence(true);
    document.getElementById('canvas-container').style.filter = '';
    state.stepTimer = 0;
    motionRig.stride = motionRig.weight = 0;
    state.fall = { waking: true, phase: 'asleep', time: 0, speed: 0, roll: .4, shakeX: 0, shakeY: 0, yaw: state.yaw, counter: '' };
    state.pitch = motionRig.lastPitch = 1.12;
    motionRig.lastYaw = state.yaw;
    updateMood(0);
}

// Flat on the back, a few heavy blinks, then up.
function updateWaking(dt) {
    const fall = state.fall, { smoothstep, lerp } = THREE.MathUtils;
    fall.time += dt;
    const t = fall.time, comfort = options.bob / 100;
    if (fall.phase === 'asleep') {
        setEyelids(0);
        if (t < 1.7) return;
        soundEngine.setTapeSilence(false);
        setFallPhase('waking');
        return;
    }
    const blink = (from, top, to, high) => high * smoothstep(t, from, top) * (1 - smoothstep(t, (top + to) / 2, to));
    setEyelids(Math.min(1, blink(.2, .8, 1.3, .20) + blink(1.4, 1.9, 2.4, .34) + smoothstep(t, 2.45, 3.5)));
    const blur = 10 * (1 - smoothstep(t, .4, 3.7));
    document.getElementById('canvas-container').style.filter = blur > .05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
    const up = CONFIG.eyeHeight + poolrooms.world.settle(state.pos.x, state.pos.z), sit = smoothstep(t, 4, 5.1), stand = smoothstep(t, 5.5, 6.7);
    state.pos.y = lerp(lerp(.34, .92, sit), up, stand);
    state.pitch = lerp(1.12, .22, smoothstep(t, 3.9, 5.2)) - .22 * smoothstep(t, 5.4, 6.8) - .20 * Math.sin(Math.PI * smoothstep(t, 5.3, 6.8));
    fall.roll = .4 * (1 - smoothstep(t, 3.8, 5.2)) - .06 * Math.sin(Math.PI * smoothstep(t, 5.4, 6.8)) * comfort;
    state.yaw = fall.yaw + .10 * Math.sin(t * .8) * (1 - smoothstep(t, 5.6, 6.8));
    if (t >= 6.9) {
        cancelFall();
        clearPlayerInput();
        showToast('LEVEL 188 // COURTYARD OF WINDOWS');
    }
}

function updateDive(dt) {
    const fall = state.fall, { dive } = fall, { world } = poolrooms, { smoothstep, lerp } = THREE.MathUtils;
    fall.time += dt;
    const t = fall.time, comfort = options.bob / 100, blurred = blur => {
        document.getElementById('canvas-container').style.filter = blur > .05 ? 'blur(' + blur.toFixed(2) + 'px)' : '';
    };
    if (fall.phase === 'under') {
        const over = smoothstep(t, 0, 1.3), down = Math.max(0, t - .9), sway = Math.sin(t * 2.1) * comfort, before = state.pos.y;
        state.pos.x = lerp(fall.from.x, dive.x, over);
        state.pos.z = lerp(fall.from.z, dive.z, over);
        state.pos.y = fall.from.y + .12 * Math.sin(Math.PI * smoothstep(t, .2, 1.1)) - (.42 * down * down + .5 * down) * (1 - .25 * smoothstep(down, 1.6, 3.4));
        state.pitch = lerp(fall.pitch, -1.25, smoothstep(t, .2, 1.5)) + .04 * sway;
        state.yaw = fall.yaw + (dive.whirl ? -(1.2 * t + .5 * t * t) * comfort : .7 * smoothstep(t, .8, 4.2));
        fall.roll = .07 * sway;
        if (before > dive.water && state.pos.y <= dive.water) {
            showSplash(new THREE.Vector3(state.pos.x, dive.water, state.pos.z));
            soundEngine.playPoolCue('under');
        }
        const deep = dive.water - state.pos.y;
        setUnderwater(deep <= 0 ? 0 : 1 + smoothstep(deep, 0, dive.whirl ? .9 : 2.4), 0x010706);
        blurred(deep > 0 ? 4 * (1 - smoothstep(deep, 0, .9)) + .8 : 0);
        if (deep >= (dive.whirl ? 1.4 : 4.6) || t > 7) {
            if (dive.whirl) beginWaking(); else sinkBelow();
        }
    } else if (fall.phase === 'dark') {
        setUnderwater(2);
        state.pitch = lerp(-1.25, 1.15, smoothstep(t, 0, 1.3));
        state.yaw = fall.yaw;
        fall.roll = .5 * Math.sin(Math.PI * smoothstep(t, 0, 1.3)) * comfort;
        if (t > 1.5 && world.ready(state.pos.x, state.pos.z)) {
            world.group.visible = true;
            fall.surfaced = false;
            soundEngine.playPoolCue('gurgle', 1);
            setFallPhase('rise');
        }
    } else {
        // Towards the light, and out.
        const { waterLevel } = world, up = smoothstep(t, 0, 2.3), stand = CONFIG.eyeHeight + world.settle(state.pos.x, state.pos.z);
        state.pos.y = lerp(-2.35, waterLevel + .10, up) + (stand - waterLevel - .10) * smoothstep(t, 2.1, 3.1);
        state.pitch = lerp(1.15, .02, smoothstep(t, 1.2, 2.9));
        fall.roll = .05 * Math.sin(t * 2.6) * (1 - smoothstep(t, 2.2, 3)) * comfort;
        const deep = waterLevel - state.pos.y;
        setUnderwater(deep > 0 ? Math.min(2, .35 + 1.65 * (1 - smoothstep(t, 0, 1.5))) : 0);
        if (deep <= 0 && !fall.surfaced) {
            fall.surfaced = true;
            showSplash(new THREE.Vector3(state.pos.x - Math.sin(state.yaw) * .5, waterLevel, state.pos.z - Math.cos(state.yaw) * .5));
            soundEngine.playPoolCue('splash', .7);
        }
        blurred(deep > 0 ? 1.6 : 7 * (1 - smoothstep(t, 2.2, 3.1)));
        if (t >= 3.1) {
            cancelFall();
            clearPlayerInput();
            showToast('POOLROOMS // ' + poolrooms.floor + (poolrooms.floor === 1 ? ' FLOOR' : ' FLOORS') + ' DOWN');
        }
    }
}

// The picture goes black, gives the verdict, and picks up in a fresh layout.
function dieOnTape(cause) {
    const fall = state.fall;
    tapeCut.counter.textContent = fall.counter = document.getElementById('hud-clock').textContent;
    setTapeCut('black');
    Net.died(cause);
    fall.cause = cause;
    fall.roll = fall.speed = fall.shakeX = fall.shakeY = 0;
    setFallPhase('dead');
}

function updateDeath() {
    const fall = state.fall;
    if (fall.time < 1) return;
    if (fall.time < 3) { setTapeCut('dead'); return; }
    fall.died = loseRun() ? 'saved' : 'lost';
    updateSurvivalHud();
    poolrooms.tube?.hide();
    document.getElementById('canvas-container').style.filter = '';
    soundEngine.setTapeSilence(true);
    fall.slide = fall.drain = fall.killed = null;
    setFallPhase('cut');
    fall.time = 1.2;
    if (!Net.comeBack()) landPlayer();
}

// Struck down among others: to the floor, the verdict, and back on the feet next to one of them.
function beginDeath(cause) {
    if (state.fall) return;
    endDoorCinematic();
    freeHands();
    state.fall = {
        killed: true, cause, phase: 'struck', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0,
        yaw: state.yaw, pitch: state.pitch, from: state.pos.clone(), way: Math.random() < .5 ? 1 : -1, counter: ''
    };
    Net.fell();
}

function updateKilled(dt) {
    const fall = state.fall, { smoothstep, lerp } = THREE.MathUtils;
    fall.time += dt;
    if (fall.phase !== 'struck') { updateDeath(); return; }
    const down = smoothstep(fall.time, 0, .75) ** 1.6;
    state.pos.y = lerp(fall.from.y, state.floorY + .24, down);
    state.pitch = lerp(fall.pitch, .5, down);
    fall.roll = fall.way * 1.25 * down;
    if (fall.time > 1.15) dieOnTape(fall.cause);
}

// Some pool drains are inhabited. Distances in metres along the water.
const DRAIN = { heard: 9, wakes: 3.4, reach: 5.6, forgets: 15 };

function calmDrain() {
    if (poolrooms.monster.item) Net.den('rest', poolrooms.monster.item);
    poolrooms.monster.rest();
    poolrooms.world.openDrain(null);
    poolrooms.dwell = 0;
}

// 0 above the surface; 1 in the murk at the bottom; 2 inside the pipe.
function setUnderwater(k, murk = poolrooms.haze.r > poolrooms.haze.g * 2 ? 0x260504 : 0x174845) {
    const density = poolrooms.density || ZONES.pool.density, { lerp, clamp } = THREE.MathUtils, deep = clamp(k, 0, 1), pipe = clamp(k - 1, 0, 1);
    scene.fog.color.copy(poolrooms.haze).lerp(new THREE.Color(murk), deep).lerp(new THREE.Color(state.fall?.dive ? 0x000101 : 0x020807), pipe);
    scene.fog.density = lerp(lerp(density, .13, deep), .5, pipe);
    scene.background.copy(scene.fog.color);
}

function inDrainReach(item, range) {
    const { x, z } = state.pos;
    return !state.adminGodMode && !state.adminNoclip && !state.fall && waterDepth() > 0 &&
        Math.hypot(item.x - x, item.z - z) < range && poolrooms.world.swims(x, z, item.x, item.z);
}

// Runs after the camera has been placed: the coils hold on to the lens itself.
function updateDrains(dt) {
    const { world, monster } = poolrooms;
    if (paused()) return;
    if (monster.item && !state.fall && Math.hypot(monster.item.x - state.pos.x, monster.item.z - state.pos.z) > DRAIN.forgets) calmDrain();
    if (!monster.item && !state.fall && eventRules.drains) {
        const near = world.denNear(state.pos.x, state.pos.z, DRAIN.heard);
        if (near && !Net.denBusy(near.item)) {
            const { item, distance } = near;
            if (monster.breathe(item, dt)) {
                world.ripple(item.x, item.z, .35);
                if (Math.random() < .4) soundEngine.playPoolCue('gurgle', 1 - distance / DRAIN.heard);
            }
            poolrooms.dwell = inDrainReach(item, DRAIN.wakes) ? poolrooms.dwell + dt : 0;
            if (poolrooms.dwell > .35) {
                monster.wake(item, state.pos);
                Net.den('wake', item);
                world.openDrain(item, DrainMonster.HOLE);
            }
        }
    }
    const lens = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
    const caught = monster.update(dt, state.pos, !!monster.item && inDrainReach(monster.item, DRAIN.reach), camera, scene.fog, lens);
    if (caught && !state.fall) beginDrag(monster.item);
}

function beginDrag(item) {
    freeHands();
    state.fall = {
        drain: item, phase: 'seized', time: 0, speed: 0, roll: 0, shakeX: 0, shakeY: 0, yaw: state.yaw, pitch: state.pitch,
        from: state.pos.clone(), counter: ''
    };
    poolrooms.monster.seize();
    Net.den('seize', item);
    soundEngine.playPoolCue('seize');
    document.getElementById('impact').animate([{ opacity: .6 }, { opacity: 0 }], 350);
}

function updateDrag(dt) {
    const fall = state.fall, { smoothstep, lerp } = THREE.MathUtils, { drain, from } = fall, { monster, world } = poolrooms;
    fall.time += dt;
    const t = fall.time, comfort = options.bob / 100, surface = world.waterLevel;
    const jolt = amount => {
        fall.shakeX = (Math.random() - .5) * amount * comfort;
        fall.shakeY = (Math.random() - .5) * amount * comfort;
    };
    const aimAt = (x, y, z, rate) => {
        const dx = x - state.pos.x, dz = z - state.pos.z, flat = Math.hypot(dx, dz), k = 1 - Math.exp(-dt * rate);
        if (flat > .15) {
            const turn = Math.atan2(-dx, -dz) - state.yaw;
            state.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
        }
        state.pitch += (Math.atan2(y - state.pos.y, Math.max(.05, flat)) - state.pitch) * k;
    };
    const blur = amount => { document.getElementById('canvas-container').style.filter = amount > .05 ? 'blur(' + amount.toFixed(2) + 'px)' : ''; };
    // Just over the opening, facing it.
    const over = Math.min(.8, (surface - drain.y) * .6), away = Math.hypot(from.x - drain.x, from.z - drain.z) || 1;
    if (fall.phase === 'seized') {
        // It winds on while the operator tries to pull away.
        monster.grip.wrap = smoothstep(t, 0, 1.75);
        monster.grip.squeeze = 1 - .10 * smoothstep(t, 1.5, 2.0) * (.6 + .4 * Math.sin(t * 24));
        const pull = .45 * smoothstep(t, .4, 2.1) - .16 * Math.sin(Math.PI * smoothstep(t, .9, 1.5));
        state.pos.x = lerp(from.x, drain.x, Math.min(.5, pull / away));
        state.pos.z = lerp(from.z, drain.z, Math.min(.5, pull / away));
        state.pos.y = lerp(from.y, surface + .22, smoothstep(t, 1.1, 2.1));
        aimAt(drain.x, lerp(state.pos.y - .3, drain.y, .4), drain.z, 1.6 * smoothstep(t, .2, 1.4));
        fall.roll = (.10 * Math.sin(t * 9) + .10 * Math.sin(t * 5.3)) * smoothstep(t, .1, .5) * comfort;
        jolt(.035 * smoothstep(t, 0, .2));
        if (Math.floor(t * 5) !== Math.floor((t - dt) * 5)) world.ripple(state.pos.x, state.pos.z, 1.2);
        if (t >= 2.15) {
            fall.start = state.pos.clone();
            showSplash(new THREE.Vector3(state.pos.x - Math.sin(state.yaw) * .4, surface, state.pos.z - Math.cos(state.yaw) * .4));
            soundEngine.playPoolCue('splash');
            soundEngine.playPoolCue('under');
            setFallPhase('dragged');
        }
    } else if (fall.phase === 'dragged') {
        // One yank under the surface, a moment of fighting it, then all the way down.
        const { start } = fall, first = smoothstep(t, 0, .42), last = smoothstep(t, 1.0, 2.0);
        const fight = Math.sin(Math.PI * smoothstep(t, .45, 1.05));
        const across = .30 * first + .70 * last - .06 * fight;
        state.pos.x = lerp(start.x, drain.x, across);
        state.pos.z = lerp(start.z, drain.z, across);
        const under = Math.max(surface - .55, drain.y + over);
        state.pos.y = lerp(lerp(start.y, under, first) + Math.min(.28, (surface - under) * .5) * fight, drain.y + over, last);
        state.pos.y = Math.max(state.pos.y, world.bottom(state.pos.x, state.pos.z) + .16);
        aimAt(drain.x, drain.y, drain.z, 5);
        fall.roll = lerp(fall.roll, .30 * Math.sin(t * 4.2) * comfort, 1 - Math.exp(-dt * 6));
        monster.grip.squeeze = lerp(.92, .78, last) + .05 * Math.sin(t * 13);
        jolt(.030 + .03 * last);
        const below = smoothstep(surface - state.pos.y, 0, .12);
        setUnderwater(below * (.6 + .4 * last));
        blur(7 * below * (1 - smoothstep(t, .15, .8)));
        if (Math.random() < dt * 45) monster.bubble(state.pos.x - Math.sin(state.yaw) * .45, state.pos.y - .2, state.pos.z - Math.cos(state.yaw) * .45, .22, .8);
        if (t >= 2.0) {
            fall.start = state.pos.clone();
            fall.yaw = state.yaw;
            fall.pitch = state.pitch;
            setFallPhase('taken');
        }
    } else if (fall.phase === 'taken') {
        // Turned over for a last look at the light, then down the pipe as the opening closes.
        const { start } = fall, round = smoothstep(t, 0, .75), sink = smoothstep(t, .55, 1.75);
        const settle = smoothstep(t, 0, .6);
        state.pos.x = lerp(start.x, drain.x, settle);
        state.pos.z = lerp(start.z, drain.z, settle);
        state.pos.y = lerp(start.y, drain.y - 1.25, sink * sink);
        state.pitch = lerp(fall.pitch, 1.50, round);
        state.yaw = fall.yaw + .5 * round;
        fall.roll = lerp(fall.roll, .55 * Math.sin(Math.PI * round) * comfort, 1 - Math.exp(-dt * 8));
        jolt(.03);
        blur(0);
        monster.grip.squeeze = lerp(.78, .60, sink);
        monster.grip.close = smoothstep(t, 1.42, 1.95);
        setUnderwater(1 + .8 * smoothstep(t, 1.35, 2.1));
        if (Math.random() < dt * 30) monster.bubble(state.pos.x, state.pos.y + .3, state.pos.z, .12, .8);
        if (t >= 2.15) {
            soundEngine.playPoolCue('bite');
            dieOnTape('DRAGGED UNDER');
        }
    } else updateDeath();
}

function generateBackroomsLevel() {
    resetHoles();
    flushLifetimeProgress();
    if (course.started && !Net.loading && !run.starting) countRun();
    Object.assign(state.stats, { distance: 0, rewinds: 0, stuns: 0, pistolHits: 0 });
    lifetimeCommittedDistance = 0;
    state.noiseTutorialShown = false;
    state.crouching = false;
    state.crouchAmount = 0;
    state.crouchTouch = false;
    state.crouchHintShown = false;
    document.getElementById('btn-touch-crouch')?.classList.remove('active');
    endDoorCinematic();
    state.lostContactAt = 0;
    stopPlayerDialogue();
    soundEngine.stopRebarAudio();
    playerDialogue.heard.clear();
    playerDialogue.lastStarted = -Infinity;
    Object.assign(exertion,{amount:0,playedTiredLine:false,nextLineAt:0,alternate:false});
    stopArchiveTape();
    archive.deck = null;
    archive.defaultDeck = null;
    archive.index = -1;
    setTapeIndexOpen(false);
    setFieldLogOpen(false);
    setAdminPanelOpen(false, false);
    if (levelRoot) {
        scene.remove(levelRoot);
        disposeLevelGroup(levelRoot);
    }
    for (const tv of anomalyTVs) {
        tv.texture.dispose();
        tv.screen.material.dispose();
    }
    levelRoot = new THREE.Group();
    levelGroup = levelRoot;
    scene.add(levelRoot);

    state.colliders = [];
    state.flickerLights = [];
    state.propViewpoints = [];
    state.currentPropIdx = 0;
    gramophoneRecord = null;
    gramophones.length = 0;
    activeGramophone = null;
    lobbyGramophone = null;
    // Audio defaults to the lobby gramophone beside the spawn point.
    gramophonePosition.set(LOBBY_GRAMOPHONE_X, 1.0, LOBBY_GRAMOPHONE_Z);
    lodObjects.length = 0;
    interactionTargets.length = 0;
    rebarMonsters.length = 0;
    anomalyTVs.length = 0;
    collectedPickupKeys.clear();
    tape.clips.clear();
    resetTapeFocus();
    Object.assign(motionRig,{stride:0,weight:0,roll:0,sway:0,sip:0,flash:0,bloom:0,punch:0,punchV:0,shotQueuedUntil:0,readyUntil:0});
    if (arms) arms.reset();
    state.health = 100;
    state.hydration = 100;
    resetBreathing();
    state.inventory = [null, null, null];
    state.selectedSlot = -1;
    state.lastMonsterDamage = -Infinity;
    lastInventoryHudSecond = -1;
    updateSurvivalHud();
    generatedChunks.clear();
    chunkQueue.length = 0;
    queuedChunks.clear();
    lastViewSignature = '';
    visibleChunkKeys.clear();
    worldSeed = Net.seed('level') ?? Math.floor(Math.random() * 4294967296) >>> 0;
    roomPlans.clear();
    roomDoorStates.clear();
    roomSurvey.entries.clear();
    layouts.clear();
    // Several distant rooms hold gramophones; the lobby unit stays the
    // default audio source until another gramophone is used.
    const selectedGramophoneRooms = chooseSpecialRooms([
        [911, -407, 38], [271, 139, 38], [-523, 719, 38],
        [53, -971, 44], [409, 661, 44], [-127, -337, 48]
    ], 3, null, 38);
    gramophoneRoomKeys = selectedGramophoneRooms.map((room) => room.key);
    gramophoneRoomKey = gramophoneRoomKeys[0] || null;
    const excludedSpecialRooms = new Set(gramophoneRoomKeys);
    const selectedMonsterRoom = chooseSpecialRoom(-733, 587, excludedSpecialRooms, 58)
        || chooseSpecialRoom(157, -449, excludedSpecialRooms, 46)
        || chooseSpecialRoom(-311, 223, excludedSpecialRooms, 38);
    monsterRoomKey = selectedMonsterRoom ? selectedMonsterRoom.key : null;
    state.pos.set(0, CONFIG.eyeHeight, 0.8);
    state.yaw = 0;
    state.pitch = -0.04;
    endDoorCinematic();
    state.interactionTarget = null;
    releaseInteractionHold();
    addInteractionPrompt(document.getElementById('interaction-prompt'), null);
    clearPlayerInput();
    const heroTrimView = buildLevelChunk(0, 0);
    placeLiminalProps(0, heroTrimView);
    updateCameraTransform();
    enqueueVisibleChunks();
    Net.entered('level', worldSeed, 'cut');
}

function placeLiminalProps(mid, heroTrimView) {
    const centerWorld = cellToWorld(mid, mid);

    // 1. CRT Monitor Cart (North center of lobby — straight ahead on spawn)
    const crtX = centerWorld.x;
    const crtZ = centerWorld.z - 4.2;
    createCRTMonitorCart(crtX, crtZ, 0);
    state.propViewpoints.push({
        type: 'crt_tv',
        label: 'CRT Monitor Cart',
        camX: centerWorld.x,
        camZ: centerWorld.z - 2.3,
        targetX: crtX,
        targetY: 1.08,
        targetZ: crtZ
    });

    // 2. Hero Bitten Trim & Wall close-up viewpoint
    const tv = heroTrimView || {
        camX: centerWorld.x,
        camZ: centerWorld.z + 2.0,
        targetX: centerWorld.x,
        targetZ: centerWorld.z + 5.4
    };
    state.propViewpoints.push({
        type: 'trim',
        label: 'Bitten Trim & Wall',
        camX: tv.camX,
        camZ: tv.camZ,
        targetX: tv.targetX,
        targetY: 0.22,
        targetZ: tv.targetZ
    });

    // 3. Folding Chair (NW lobby)
    const chairX = centerWorld.x - 2.3;
    const chairZ = centerWorld.z - 2.1;
    createFoldingChair(chairX, chairZ, 0.65);
    state.propViewpoints.push({
        type: 'chair',
        label: 'Folding Chair',
        camX: centerWorld.x - 0.8,
        camZ: centerWorld.z - 0.7,
        targetX: chairX,
        targetY: 0.52,
        targetZ: chairZ
    });

    if (window.roomFurnishings) {
        const station = window.roomFurnishings.create(1);
        station.model.position.set(-2.23,0,-4.34);
        station.model.rotation.y = .16;
        const playLamp = new THREE.Mesh(new THREE.BoxGeometry(.047,.017,.009),materials.crtLed);
        playLamp.position.set(.22,1.24,.119);
        playLamp.visible = false;
        station.model.add(playLamp);
        const deck = addLodObject(station.model,station.label);
        deck.userData.tapeLamp = playLamp;
        archive.defaultDeck = deck;
        Object.assign(interactionTargets[interactionTargets.length-1], {
            label:'PLAY / NEXT RADIO LOG', recordLabel:station.label, key:'E', holdDuration:.48,
            action:() => playNextArchiveTape(deck)
        });
        addBoxCollider(-2.23,-4.34,.71,.36,.16);
        // A slack lead from the rear of the reel deck to the VCR on the middle shelf.
        const lead = new THREE.CatmullRomCurve3([
            [-2.18,1.02,-4.58],[-2.14,.91,-4.75],[-2.1,.59,-4.82],
            [-2.03,.085,-4.87],[-1.91,.012,-4.88],[-1.28,.012,-4.76],
            [-.94,.012,-4.27],[-1.25,.012,-4.02],[-1.42,.012,-4.3],
            [-.98,.036,-4.52],[-.39,.012,-4.68],[-.16,.07,-4.63],
            [-.09,.47,-4.53],[-.08,.56,-4.33]
        ].map(p=>new THREE.Vector3(...p)));
        const cable = new THREE.Mesh(new THREE.TubeGeometry(lead,88,.009,6,false),materials.crtDark);
        cable.receiveShadow = true;
        levelGroup.add(cable);
        state.propViewpoints.push({ type:'tape', label:station.label, camX:-1.72, camZ:-2.84,
            targetX:-2.23, targetY:1.09, targetZ:-4.34 });
    }

    // 4. Office Table (NE lobby)
    const tableX = centerWorld.x + 2.4;
    const tableZ = centerWorld.z - 2.2;
    createOfficeTable(tableX, tableZ, -0.35, true);
    createAlmondWaterPickup(tableX - .38, tableZ - .14, 'lobby-water').position.y = .764;
    createTaserPickup(tableX + .16, tableZ + .06, 'lobby-taser').position.y += .764;
    createPistolPickup(tableX + .02, tableZ + .27, 'lobby-pistol').position.y += .764;
    state.propViewpoints.push({
        type: 'table',
        label: 'Office Table',
        camX: centerWorld.x + 0.7,
        camZ: centerWorld.z - 0.6,
        targetX: tableX,
        targetY: 0.68,
        targetZ: tableZ
    });

    // 5. Stacked Cardboard Boxes (SW lobby)
    const boxX = centerWorld.x - 2.3;
    const boxZ = centerWorld.z + 2.1;
    createStackedBoxes(boxX, boxZ, 0.45);
    state.propViewpoints.push({
        type: 'boxes',
        label: 'Stacked Boxes',
        camX: centerWorld.x - 0.8,
        camZ: centerWorld.z + 0.7,
        targetX: boxX,
        targetY: 0.45,
        targetZ: boxZ
    });

    // 6. Caution Wet Floor Sign (SE lobby)
    const signX = centerWorld.x + 2.0;
    const signZ = centerWorld.z + 2.0;
    createCautionSign(signX, signZ, -0.75);
    state.propViewpoints.push({
        type: 'caution',
        label: 'Wet Floor Sign',
        camX: centerWorld.x + 0.6,
        camZ: centerWorld.z + 0.7,
        targetX: signX,
        targetY: 0.36,
        targetZ: signZ
    });

    // 7. Glowing Ceiling EXIT Sign
    const exitX = centerWorld.x;
    const exitZ = centerWorld.z - 2.8;
    createExitSign(exitX, CONFIG.wallHeight - 0.24, exitZ, 0);
    state.propViewpoints.push({
        type: 'exit',
        label: 'Glowing EXIT Sign',
        camX: centerWorld.x,
        camZ: centerWorld.z - 0.5,
        targetX: exitX,
        targetY: CONFIG.wallHeight - 0.24,
        targetZ: exitZ
    });

    // 8. Office Water Cooler (East side of lobby)
    const coolerX = centerWorld.x + 4.4;
    const coolerZ = centerWorld.z + 0.1;
    createWaterCooler(coolerX, coolerZ, -Math.PI / 2);
    state.propViewpoints.push({
        type: 'water_cooler',
        label: 'Water Cooler',
        camX: centerWorld.x + 2.7,
        camZ: centerWorld.z + 0.1,
        targetX: coolerX,
        targetY: 0.86,
        targetZ: coolerZ
    });

    // 9. 4-Drawer Filing Cabinet (West side of lobby)
    const cabX = centerWorld.x - 4.4;
    const cabZ = centerWorld.z - 0.1;
    createFilingCabinet(cabX, cabZ, Math.PI / 2);
    state.propViewpoints.push({
        type: 'cabinet',
        label: 'Filing Cabinet',
        camX: centerWorld.x - 2.6,
        camZ: centerWorld.z - 0.1,
        targetX: cabX,
        targetY: 0.78,
        targetZ: cabZ
    });

    // 10. Janitor Mop & Bucket (SE corner)
    const mopX = centerWorld.x + 4.1;
    const mopZ = centerWorld.z + 4.0;
    createMopBucket(mopX, mopZ, -2.4);
    state.propViewpoints.push({
        type: 'mop_bucket',
        label: 'Mop & Bucket',
        camX: centerWorld.x + 2.6,
        camZ: centerWorld.z + 2.6,
        targetX: mopX,
        targetY: 0.56,
        targetZ: mopZ
    });

    // 11. Plastic Office Plant (NW corner)
    const plantX = centerWorld.x - 4.2;
    const plantZ = centerWorld.z - 4.1;
    createOfficePlant(plantX, plantZ, 0.7);
    state.propViewpoints.push({
        type: 'plant',
        label: 'Office Plant',
        camX: centerWorld.x - 2.6,
        camZ: centerWorld.z - 2.6,
        targetX: plantX,
        targetY: 0.92,
        targetZ: plantZ
    });

    // 12. Aluminum Step Ladder (South side of lobby)
    const ladderX = centerWorld.x - 0.1;
    const ladderZ = centerWorld.z + 4.2;
    createStepLadder(ladderX, ladderZ, Math.PI);
    state.propViewpoints.push({
        type: 'ladder',
        label: 'Step Ladder',
        camX: centerWorld.x - 0.1,
        camZ: centerWorld.z + 2.3,
        targetX: ladderX,
        targetY: 0.86,
        targetZ: ladderZ
    });

    // 13. Lobby Gramophone (west side, facing the lobby centre)
    // Default gramophone audio source so music is audible near spawn.
    const gramophoneX = centerWorld.x + LOBBY_GRAMOPHONE_X;
    const gramophoneZ = centerWorld.z + LOBBY_GRAMOPHONE_Z;
    const lobbyEntryExists = lobbyGramophone && lobbyGramophone.lod
        && lobbyGramophone.lod.parent === levelRoot && gramophones.includes(lobbyGramophone);
    if (!lobbyEntryExists) {
        lobbyGramophone = createGramophone(gramophoneX, gramophoneZ, LOBBY_GRAMOPHONE_ROT, {
            kind: 'lobby', roomKey: 'lobby', activate: true
        });
    }
    setActiveGramophone(lobbyGramophone);
    if (!state.propViewpoints.some((vp) => vp.type === 'gramophone')) {
        state.propViewpoints.push({
            type: 'gramophone',
            label: 'Gramophone',
            camX: centerWorld.x - 2.7,
            camZ: centerWorld.z + 0.95,
            targetX: gramophoneX,
            targetY: 1.05,
            targetZ: gramophoneZ,
            gramophone: lobbyGramophone
        });
    }

}

function createExtraProp(x, z, rotY, variant) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    const box = (w, h, d, px, py, pz, material) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(px, py, pz);
        g.add(mesh);
        return mesh;
    };
    const cyl = (radius, height, px, py, pz, material, sides = 12) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, sides), material);
        mesh.position.set(px, py, pz);
        g.add(mesh);
        return mesh;
    };
    const metal = materials.chairMetal;
    const wood = materials.gramophoneWood;
    let label = 'OFFICE OBJECT', halfX = 0.32, halfZ = 0.32;

    switch (variant) {
        case 0: // perforated wastebasket
            label = 'WASTEBASKET'; halfX = 0.25; halfZ = 0.25;
            cyl(.21, .025, 0, .013, 0, materials.crtDark, 16);
            for (const y of [.026,.24,.48]) {
                const rim = new THREE.Mesh(new THREE.TorusGeometry(.21,.012,5,20),metal);
                rim.rotation.x = Math.PI / 2;
                rim.position.y = y;
                g.add(rim);
            }
            for (let i = 0; i < 16; i++) {
                const a = i * Math.PI / 8;
                box(.015,.46,.015,Math.cos(a)*.21,.25,Math.sin(a)*.21,metal);
            }
            break;
        case 1: // Pedestal fan, with the axle facing forward.
            label = 'PEDESTAL FAN'; halfX = .26; halfZ = .20;
            cyl(.19,.047,0,.024,0,metal,20);
            cyl(.029,1.01,0,.54,-.09,metal);
            cyl(.084,.16,0,1.04,-.07,materials.crtDark,16).rotation.x = Math.PI / 2;
            cyl(.048,.12,0,1.04,.045,materials.gramophoneBrass).rotation.x = Math.PI / 2;
            for (const depth of [-.025,.102]) {
                const ring = new THREE.Mesh(new THREE.TorusGeometry(.226,.012,6,24),metal);
                ring.position.set(0,1.04,depth);
                g.add(ring);
            }
            for (let i = 0; i < 5; i++) {
                const a = i * Math.PI * .4;
                const blade = new THREE.Mesh(new THREE.SphereGeometry(1,10,6),materials.cabinetMetal);
                blade.position.set(Math.cos(a)*.116,1.04+Math.sin(a)*.116,.04);
                blade.scale.set(.092,.042,.012);
                blade.rotation.z = a + .25;
                g.add(blade);
                box(.45,.008,.009,0,1.04,.108,metal).rotation.z = a;
                box(.012,.012,.14,.226*Math.cos(a),1.04+.226*Math.sin(a),.04,metal);
            }
            break;
        case 2: // old office printer
            label = 'OFFICE PRINTER'; halfX = 0.40; halfZ = 0.36;
            box(.74,.34,.62,0,.17,0,materials.cabinetMetal);
            box(.65,.23,.03,0,.18,.31,materials.cabinetFront);
            box(.20,.038,.035,0,.23,.334,materials.crtDark);
            box(0.78, 0.48, 0.66, 0, 0.58, 0, materials.crtBeige);
            box(0.67, 0.055, 0.48, 0, 0.84, 0.02, materials.crtDark);
            box(0.42, 0.16, 0.035, 0, 0.43, 0.337, metal);
            box(0.23, 0.13, 0.018, 0, 0.45, 0.36, materials.crtDark);
            for (let i = 0; i < 3; i++) box(0.30, 0.012, 0.36, 0, 0.873 + i * 0.012, -0.12, materials.notice);
            break;
        case 3: // heavy clock on a bracketed plinth
            label = 'WALL CLOCK'; halfX = 0.34; halfZ = 0.28;
            box(0.56, 1.54, 0.12, 0, 0.77, 0, wood);
            cyl(0.28, 0.08, 0, 1.66, 0.06, materials.gramophoneTrim, 24).rotation.x = Math.PI / 2;
            cyl(0.235, 0.035, 0, 1.66, 0.11, materials.doorGlass, 24).rotation.x = Math.PI / 2;
            for (let i = 0; i < 12; i++) {
                const angle = i * Math.PI / 6;
                box(0.018, 0.018, 0.012, Math.sin(angle) * 0.18, 1.66 + Math.cos(angle) * 0.18, 0.14, materials.gramophoneBrass);
            }
            box(0.018, 0.17, 0.015, 0, 1.70, 0.15, materials.crtDark);
            break;
        case 4: // coat tree and abandoned coat
            label = 'COAT RACK'; halfX = 0.34; halfZ = 0.34;
            cyl(0.19, 0.08, 0, 0.04, 0, metal);
            cyl(0.035, 1.65, 0, 0.86, 0, wood, 10);
            for (let i = 0; i < 6; i++) {
                const a = i * Math.PI / 3;
                const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.42, 7), metal);
                hook.position.set(Math.cos(a) * .14, 1.62, Math.sin(a) * .14);
                hook.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),
                    new THREE.Vector3(Math.cos(a)*.72,.694,Math.sin(a)*.72).normalize());
                g.add(hook);
            }
            box(0.34, 0.48, 0.07, 0.14, 1.15, 0.02, materials.cardboard);
            break;
        case 5: // three drawer rolling file cart
            label = 'ROLLING FILE CART'; halfX = 0.40; halfZ = 0.31;
            for (const px of [-.29,.29]) for (const pz of [-.20,.20])
                cyl(.025,.21,px,.20,pz,metal);
            box(0.78, 0.68, 0.58, 0, 0.64, 0, materials.cabinetMetal);
            for (let i = 0; i < 3; i++) {
                const y = 0.40 + i * 0.22;
                box(0.70, 0.17, 0.035, 0, y, 0.30, materials.cabinetFront);
                box(0.12, 0.025, 0.028, 0, y + 0.04, 0.33, materials.gramophoneTrim);
            }
            for (const px of [-0.29, 0.29]) for (const pz of [-0.20, 0.20]) cyl(0.075, 0.035, px, 0.08, pz, materials.crtDark, 10).rotation.z = Math.PI / 2;
            break;
        case 6: // dusty desk telephone
            label = 'DESK TELEPHONE'; halfX = 0.29; halfZ = 0.25;
            box(.47,.04,.39,0,.02,0,metal);
            for (const x of [-.186,.186]) box(.095,.11,.12,x,.27,-.08,materials.roomDoor);
            box(0.52, 0.13, 0.44, 0, 0.10, 0, materials.crtDark);
            box(0.48, 0.09, 0.36, 0, 0.18, 0, materials.cabinetMetal);
            cyl(0.16, 0.045, 0, 0.25, 0.01, materials.crtDark, 16);
            for (let i = 0; i < 12; i++) {
                const a = i * Math.PI * 2 / 12;
                cyl(0.018, 0.012, Math.cos(a) * 0.10, 0.28, Math.sin(a) * 0.10, materials.doorGlass, 8);
            }
            const handset = box(0.48, 0.065, 0.095, 0, 0.34, -0.08, materials.roomDoor);
            handset.rotation.z = -0.08;
            break;
        case 7: // wall extinguisher on a low freestanding bracket
            label = 'FIRE EXTINGUISHER'; halfX = 0.24; halfZ = 0.24;
            box(.42,.04,.42,0,.02,0,metal);
            box(.12,1.05,.05,0,.55,-.18,metal);
            box(.35,.04,.34,0,.22,-.01,metal);
            cyl(.032,.10,0,1.065,0,materials.gramophoneBrass);
            cyl(0.16, 0.76, 0, 0.62, 0, materials.extinguisher, 16);
            cyl(0.10, 0.055, 0, 1.03, 0, metal);
            box(0.26, 0.11, 0.10, 0, 0.63, 0.15, materials.notice);
            cyl(0.018, 0.28, 0.10, 1.10, 0, metal, 8).rotation.z = Math.PI / 2;
            break;
        case 8: // shade floor lamp
            label = 'FLOOR LAMP'; halfX = 0.28; halfZ = 0.28;
            cyl(0.22, 0.07, 0, 0.035, 0, metal);
            cyl(0.025, 1.52, 0, 0.80, 0, metal, 8);
            const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.30, 0.32, 16, 1, true), materials.lampShade);
            cyl(.055,.13,0,1.58,0,materials.lampShade);
            box(.48,.012,.012,0,1.62,0,metal);
            shade.position.y = 1.62; g.add(shade);
            break;
        case 9: // stacked archived papers
            label = 'PAPER STACK'; halfX = 0.35; halfZ = 0.31;
            for (let i = 0; i < 12; i++) {
                const sheet = box(0.55, 0.014, 0.42, (i % 3 - 1) * 0.025, 0.007 + i * 0.014, (i % 2) * 0.018, materials.notice);
                sheet.rotation.y = (i % 2 ? 1 : -1) * 0.035;
            }
            box(0.58, 0.045, 0.45, 0, 0.1905, 0, materials.manilaFolder);
            break;
        case 10: // battered wooden shipping crate
            label = 'WOODEN CRATE'; halfX = 0.42; halfZ = 0.38;
            box(0.78, 0.64, 0.68, 0, 0.34, 0, materials.cardboard);
            for (const y of [0.12, 0.32, 0.52]) box(0.80, 0.025, 0.70, 0, y, 0, materials.splinterWood);
            for (const px of [-0.25, 0.25]) box(0.03, 0.66, 0.70, px, 0.34, 0, materials.splinterWood);
            break;
        case 11: // electrical junction box and conduit
            label = 'JUNCTION BOX'; halfX = 0.28; halfZ = 0.26;
            box(0.48, 0.62, 0.22, 0, 0.55, 0, materials.cabinetMetal);
            box(0.36, 0.40, 0.025, 0, 0.55, 0.13, materials.crtDark);
            for (let i = 0; i < 3; i++) cyl(0.025, 0.27, -0.12 + i * 0.12, 0.135, 0, materials.ladderAlum, 7);
            for (let i = 0; i < 3; i++) cyl(0.018, 0.018, -0.10 + i * 0.10, 0.68, 0.15, materials.mopYellow, 8);
            break;
        case 12: // overhead projector on a squat stand
            label = 'OVERHEAD PROJECTOR'; halfX = 0.40; halfZ = 0.36;
            box(0.75, 0.16, 0.62, 0, 0.93, 0, materials.cabinetMetal);
            box(0.55, 0.025, 0.42, 0, 1.022, 0, materials.doorGlass);
            box(0.26, 0.26, 0.28, 0, 0.72, 0, materials.crtDark);
            cyl(0.10, 0.10, 0, 0.74, 0.18, materials.gramophoneBrass, 16).rotation.x = Math.PI / 2;
            for (const px of [-0.27, 0.27]) box(0.05, 0.84, 0.05, px, 0.44, 0, metal);
            box(0.76, 0.05, 0.62, 0, 0.025, 0, metal);
            break;
        case 13: // upholstered waiting stool
            label = 'WAITING STOOL'; halfX = 0.31; halfZ = 0.31;
            box(0.54, 0.16, 0.54, 0, 0.52, 0, materials.chairSeat);
            for (const px of [-0.20, 0.20]) for (const pz of [-0.20, 0.20]) {
                const leg = box(0.045, 0.50, 0.045, px, 0.25, pz, metal);
                leg.rotation.z = px * 0.22;
            }
            break;
        case 15: { // tilted magazine / brochure rack
            label = 'BROCHURE RACK'; halfX = 0.34; halfZ = 0.26;
            box(0.58, 0.07, 0.46, 0.03, 0.035, 0.02, metal);
            const tilt = -0.13, cT = Math.cos(tilt), sT = Math.sin(tilt);
            const P = (lx, ly, lz) => [lx, 0.72 + cT * ly - sT * lz, -0.10 + sT * ly + cT * lz];
            const board = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.28, 0.035), materials.cabinetMetal);
            board.position.set(0, 0.72, -0.10); board.rotation.x = tilt; g.add(board);
            const coverMats = [materials.mopYellow, materials.extinguisher, materials.manilaFolder,
                materials.gramophoneBrass, materials.coolerBody, materials.spigotCold];
            const rowLy = [-0.50, -0.24, 0.02, 0.28];
            for (let r = 0; r < rowLy.length; r++) {
                const ly = rowLy[r];
                const shelfPos = P(0, ly - 0.07, 0.055);
                const shelf = box(0.52, 0.018, 0.11, shelfPos[0], shelfPos[1], shelfPos[2], materials.cabinetMetal);
                shelf.rotation.x = tilt;
                const lipPos = P(0, ly - 0.008, 0.115);
                const lip = box(0.52, 0.13, 0.018, lipPos[0], lipPos[1], lipPos[2], wood);
                lip.rotation.x = tilt;
                for (let m = 0; m < 3; m++) {
                    const lx = (m - 1) * 0.165;
                    const magPos = P(lx, ly + 0.06, 0.075);
                    const mag = box(0.148, 0.24, 0.02, magPos[0], magPos[1], magPos[2],
                        coverMats[(r * 3 + m) % coverMats.length]);
                    mag.rotation.x = tilt;
                    const titlePos = P(lx, ly + 0.115, 0.088);
                    const title = box(0.105, 0.034, 0.005, titlePos[0], titlePos[1], titlePos[2], materials.crtBeige);
                    title.rotation.x = tilt;
                }
            }
            break;
        }
        case 16: { // stainless floor standing ashtray
            label = 'FLOOR ASHTRAY'; halfX = 0.22; halfZ = 0.22;
            cyl(0.17, 0.03, 0, 0.015, 0, metal, 20);
            cyl(0.032, 1.02, 0, 0.54, 0, materials.gramophoneBrass, 10);
            cyl(0.045, 0.04, 0, 0.20, 0, materials.gramophoneBrass, 12);
            const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.085, 0.17, 20), materials.chrome);
            bowl.position.y = 1.095; g.add(bowl);
            cyl(0.165, 0.028, 0, 1.19, 0, materials.gramophoneBrass, 20);
            cyl(0.13, 0.016, 0, 1.188, 0, materials.crtDark, 20);
            for (const bx of [-0.075, -0.025, 0.025, 0.075])
                box(0.024, 0.02, 0.27, bx, 1.212, 0, materials.chrome);
            box(0.26, 0.018, 0.024, 0, 1.212, 0, materials.chrome);
            break;
        }
        case 17: { // wooden cable spool side table with a mug
            label = 'CABLE SPOOL TABLE'; halfX = 0.36; halfZ = 0.36;
            cyl(0.33, 0.055, 0, 0.0275, 0, materials.mopWood, 22);
            cyl(0.205, 0.44, 0, 0.275, 0, materials.gramophoneWood, 18);
            cyl(0.33, 0.055, 0, 0.5225, 0, materials.mopWood, 22);
            cyl(0.30, 0.012, 0, 0.555, 0, materials.tableTop, 22);
            for (let i = 0; i < 6; i++) {
                const a = i * Math.PI / 3;
                cyl(0.018, 0.012, Math.cos(a) * 0.26, 0.567, Math.sin(a) * 0.26, materials.gramophoneBrass, 8);
            }
            const band = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 6, 24), materials.chrome);
            band.rotation.x = Math.PI / 2; band.position.y = 0.275; g.add(band);
            cyl(0.048, 0.10, 0.13, 0.61, 0.05, materials.crtBeige, 14);
            cyl(0.040, 0.008, 0.13, 0.664, 0.05, materials.gramophoneBlack, 14);
            const mugHandle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 6, 14), materials.crtBeige);
            mugHandle.position.set(0.186, 0.61, 0.05); g.add(mugHandle);
            break;
        }
        case 18: { // hand truck carrying two archive boxes
            label = 'HAND TRUCK'; halfX = 0.34; halfZ = 0.26;
            for (const wx of [-0.30, 0.30]) {
                cyl(0.12, 0.05, wx, 0.12, -0.10, materials.crtDark, 16).rotation.z = Math.PI / 2;
                cyl(0.04, 0.06, wx, 0.12, -0.10, metal, 10).rotation.z = Math.PI / 2;
            }
            cyl(0.022, 0.62, 0, 0.12, -0.10, metal, 8).rotation.z = Math.PI / 2;
            for (const px of [-0.17, 0.17]) box(0.035, 1.20, 0.035, px, 0.68, -0.12, metal);
            for (const py of [0.28, 0.74, 1.18]) box(0.34, 0.035, 0.028, 0, py, -0.12, metal);
            box(0.50, 0.04, 0.04, 0, 1.29, -0.12, metal);
            for (const px of [-0.225, 0.225]) cyl(0.026, 0.12, px, 1.29, -0.12, materials.gramophoneBlack, 10).rotation.z = Math.PI / 2;
            box(0.42, 0.028, 0.30, 0, 0.055, 0.08, metal);
            box(0.42, 0.06, 0.018, 0, 0.085, 0.225, metal);
            box(0.40, 0.33, 0.27, 0, 0.234, 0.07, materials.cardboard);
            box(0.41, 0.025, 0.28, 0, 0.385, 0.07, materials.manilaFolder);
            box(0.38, 0.30, 0.25, 0, 0.549, 0.07, materials.cardboard);
            box(0.39, 0.025, 0.26, 0, 0.685, 0.07, materials.manilaFolder);
            box(0.16, 0.07, 0.008, 0, 0.24, 0.206, materials.crtBeige);
            box(0.16, 0.07, 0.008, 0, 0.55, 0.196, materials.crtBeige);
            const strap = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-0.17, 0.92, -0.11), new THREE.Vector3(-0.20, 0.74, 0.0),
                new THREE.Vector3(-0.185, 0.56, 0.205), new THREE.Vector3(0, 0.59, 0.215),
                new THREE.Vector3(0.185, 0.56, 0.205), new THREE.Vector3(0.20, 0.74, 0.0),
                new THREE.Vector3(0.17, 0.92, -0.11)
            ]);
            g.add(new THREE.Mesh(new THREE.TubeGeometry(strap, 24, 0.012, 5, false), materials.extinguisher));
            break;
        }
        default: // umbrella stand with several forgotten umbrellas
            label = 'UMBRELLA STAND'; halfX = 0.30; halfZ = 0.30;
            cyl(0.27, 0.40, 0, 0.20, 0, materials.cabinetMetal, 12);
            for (let i = 0; i < 4; i++) {
                const px = -0.12 + (i % 2) * 0.24;
                const pz = -0.08 + Math.floor(i / 2) * 0.16;
                const shaft = cyl(0.012, 1.14, px, 0.77, pz, materials.ladderAlum, 7);
                shaft.rotation.z = (i - 1.5) * 0.035;
                cyl(0.11, 0.035, px, 1.32, pz, materials.roomDoor, 10);
            }
    }
    addLodObject(g, label);
    addBoxCollider(x, z, halfX, halfZ, rotY, [0, 6, 9, 10, 13].includes(variant));
}

const bottleLabelCanvas = document.createElement('canvas');
bottleLabelCanvas.width = 256;
bottleLabelCanvas.height = 80;
const bottleLabelContext = bottleLabelCanvas.getContext('2d');
bottleLabelContext.fillStyle = '#44473a';
bottleLabelContext.fillRect(0, 0, 256, 80);
bottleLabelContext.strokeStyle = '#c7ba7d';
bottleLabelContext.lineWidth = 5;
bottleLabelContext.strokeRect(5, 5, 246, 70);
bottleLabelContext.fillStyle = '#e5dfbd';
bottleLabelContext.font = 'bold 28px monospace';
bottleLabelContext.textAlign = 'center';
bottleLabelContext.textBaseline = 'middle';
bottleLabelContext.fillText('ALMOND WATER', 128, 40);
const bottleLabelTexture = new THREE.CanvasTexture(bottleLabelCanvas);
bottleLabelTexture.wrapS = THREE.RepeatWrapping;
bottleLabelTexture.repeat.x = 2;
bottleLabelTexture.offset.x = .5;
bottleLabelTexture.encoding = THREE.sRGBEncoding;

const pickupVisuals = {
    bottle: new THREE.MeshStandardMaterial({ color: 0xcac9b6, roughness: 0.26, transparent: true, opacity: .5, depthWrite: false }),
    bottleWater: new THREE.MeshStandardMaterial({ color: 0x809c93, roughness: 0.24, metalness: 0.02 }),
    bottleCap: new THREE.MeshStandardMaterial({ color: 0x8c7938, roughness: 0.55, metalness: 0.12 }),
    bottleLabel: new THREE.MeshStandardMaterial({ map: bottleLabelTexture, roughness: 0.82 })
};

function addInventoryItem(type) {
    if (type === 'water') {
        const stack = state.inventory.find((item) => item && item.type === 'water' && item.count < 3);
        if (stack) {
            stack.count++;
            updateSurvivalHud();
            showToast('ALMOND WATER ADDED TO SLOT');
            return true;
        }
    }
    const emptySlot = state.inventory.findIndex((item) => !item);
    if (emptySlot < 0) {
        showToast('INVENTORY FULL');
        return false;
    }
    state.inventory[emptySlot] = type === 'taser'
        ? { type: 'taser', rechargeAt: 0 }
        : isGun(type)
            ? newGun(type)
            : { type: 'water', count: 1 };
    updateSurvivalHud();
    const storedName = type === 'taser' ? 'TASER' : GUNS[type]?.name || 'ALMOND WATER';
    showToast(`${storedName} STORED // SLOT ${emptySlot + 1}`);
    speakPlayerLine(type);
    return true;
}

function registerPickup(pickup, label, pickupKey, collectAction) {
    if (collectedPickupKeys.has(pickupKey)) return null;
    pickup.userData.pickupKey = pickupKey;
    levelGroup.add(pickup);
    const target = {
        object: pickup,
        label,
        key: 'E',
        holdDuration: 0.24,
        action: () => {
            if (collectedPickupKeys.has(pickupKey) || !collectAction()) return;
            collectedPickupKeys.add(pickupKey);
            pickup.visible = false;
            Net.take(pickupKey, label);
        }
    };
    interactionTargets.push(target);
    return pickup;
}

function createTaserPickup(x, z, pickupKey) {
    if (collectedPickupKeys.has(pickupKey)) return null;
    const pickup = new THREE.Group();
    pickup.name = 'floor Taser pickup';
    pickup.rotation.y = pickupKey === 'lobby-taser' ? Math.PI / 2 - .35 : hashCell(x * 3 + 17, z * 5 - 9) * Math.PI * 2;
    const model = window.createTaserModel(THREE);
    model.scale.setScalar(.46);
    model.rotation.z = Math.PI / 2;
    pickup.add(model);
    const bounds = new THREE.Box3().setFromObject(pickup);
    pickup.position.set(x, .003 - bounds.min.y, z);
    return registerPickup(pickup, 'TASER', pickupKey, () => {
        return addInventoryItem('taser');
    });
}

function createPistolPickup(x, z, pickupKey) {
    if (collectedPickupKeys.has(pickupKey)) return null;
    const pickup = new THREE.Group();
    pickup.name = 'floor Pistol pickup';
    pickup.rotation.y = pickupKey === 'lobby-pistol' ? Math.PI / 2 - .35 : hashCell(x * 5 + 13, z * 7 - 11) * Math.PI * 2;
    const model = createPistolModelInstance(THREE);
    model.scale.setScalar(model.userData.pickupScale || 0.5);
    model.rotation.z = Math.PI / 2;
    pickup.add(model);
    const bounds = new THREE.Box3().setFromObject(pickup);
    pickup.position.set(x, .003 - bounds.min.y, z);
    return registerPickup(pickup, 'PISTOL', pickupKey, () => {
        return addInventoryItem('pistol');
    });
}

function createRiflePickup(x, z, pickupKey) {
    if (collectedPickupKeys.has(pickupKey)) return null;
    const pickup = new THREE.Group();
    pickup.name = 'floor M4A1 pickup';
    pickup.rotation.y = hashCell(x * 11 - 7, z * 3 + 19) * Math.PI * 2;
    const model = M4A1.create(THREE);
    // On its side, the port upwards, turned about the middle of its length.
    model.rotation.z = Math.PI / 2;
    model.position.z = .115;
    pickup.add(model);
    const bounds = new THREE.Box3().setFromObject(pickup);
    pickup.position.set(x, .003 - bounds.min.y, z);
    return registerPickup(pickup, 'M4A1', pickupKey, () => {
        return addInventoryItem('m4a1');
    });
}

function createShotgunPickup(x, z, pickupKey) {
    if (collectedPickupKeys.has(pickupKey)) return null;
    const pickup = new THREE.Group();
    pickup.name = 'floor shotgun pickup';
    pickup.rotation.y = hashCell(x * 5 + 3, z * 13 - 11) * Math.PI * 2;
    const model = Shotgun.create(THREE);
    // On its right side, the spare shells upwards, turned about the middle of its length.
    model.rotation.z = -Math.PI / 2;
    model.position.z = .12;
    pickup.add(model);
    const bounds = new THREE.Box3().setFromObject(pickup);
    pickup.position.set(x, .003 - bounds.min.y, z);
    return registerPickup(pickup, 'SHOTGUN', pickupKey, () => {
        return addInventoryItem('shotgun');
    });
}

function makeBottle() {
    const pickup = new THREE.Group();
    pickup.name = 'Almond Water bottle pickup';
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.071, 0.28, 12), pickupVisuals.bottle);
    bottle.position.y = 0.14;
    bottle.castShadow = true;
    pickup.add(bottle);
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.16, 12), pickupVisuals.bottleWater);
    liquid.position.y = 0.115;
    pickup.add(liquid);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.062, 0.055, 12), pickupVisuals.bottle);
    neck.position.y = .3075;
    pickup.add(neck);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.045, 10), pickupVisuals.bottleCap);
    cap.position.y = 0.355;
    pickup.userData.cap = cap;
    pickup.userData.liquid = liquid;
    pickup.add(cap);
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.070, 0.095, 20, 1, true), pickupVisuals.bottleLabel);
    label.position.y = 0.205;
    pickup.add(label);
    return pickup;
}

function createAlmondWaterPickup(x, z, pickupKey) {
    if (collectedPickupKeys.has(pickupKey)) return null;
    const pickup = makeBottle();
    pickup.position.set(x,0,z);
    return registerPickup(pickup, 'ALMOND WATER', pickupKey, () => {
        return addInventoryItem('water');
    });
}

function spawnGameplayPickupsForChunk(startX, endX, startZ, endZ) {
    for (let z = startZ; z < endZ; z++) {
        for (let x = startX; x < endX; x++) {
            if (!isCellOpen(x, z) || isRoomFeatureCell(x, z) || isSpecialRoomObjectCell(x, z) ||
                (Math.abs(x) <= 1 && Math.abs(z) <= 1)) continue;
            if (hashCell(x + 193, z - 71) <= 0.035 || getRoomDoorAt(x, z) || getRoomDoorAt(x, z + 1)) continue;
            const roll = hashCell(x + 1301, z - 811);
            const pos = cellToWorld(x, z);
            const pickupKey = `${x},${z}`, faraway = Math.hypot(x, z) > 9;
            if (roll < 0.0035) {
                createTaserPickup(pos.x, pos.z, `taser:${pickupKey}`);
            } else if (roll < 0.0050) {
                createPistolPickup(pos.x, pos.z, `pistol:${pickupKey}`);
            } else if (roll < 0.0060) {
                if (faraway) createRiflePickup(pos.x, pos.z, `m4a1:${pickupKey}`);
            } else if (roll < 0.0070) {
                if (faraway) createShotgunPickup(pos.x, pos.z, `shotgun:${pickupKey}`);
            } else if (roll < 0.028) {
                createAlmondWaterPickup(pos.x, pos.z, `water:${pickupKey}`);
            }
        }
    }
}

// Face each assembly toward the centre of a walkable cell. Its entire
// footprint stays inside that cell, away from the navigation centreline.
function dressWallBays(startX, endX, startZ, endZ) {
    if (!window.roomFurnishings) return;
    const faces = [[0,-1,0],[1,0,-Math.PI/2],[0,1,Math.PI],[-1,0,Math.PI/2]];
    for (let z=startZ;z<endZ;z++) for (let x=startX;x<endX;x++) {
        if (!isCellOpen(x,z) || isSpecialRoomObjectCell(x,z) ||
            (Math.abs(x)<=1 && Math.abs(z)<=1)) continue;
        const plan = getRoomPlan(Math.floor(x/8),Math.floor(z/8));
        const inside = plan && x>=plan.xStart && x<plan.xStart+plan.width &&
            z>=plan.zStart && z<plan.zStart+plan.depth;
        if (inside) {
            // Reserve the central walls for drawings and the middle aisle for the door.
            if (x===plan.doorX || z===plan.zStart+1) continue;
        } else if (hashCell(x+832,z-711)>.075) continue;
        if (getRoomDoorAt(x,z) || getRoomDoorAt(x,z+1) || getRoomDoorAt(x,z-1)) continue;
        if (!isRoomFeatureCell(x,z) && (hashCell(x+193,z-71)<=.035 || hashCell(x+1301,z-811)<.025)) continue;
        const offset = Math.floor(hashCell(x+237,z-274)*4);
        for (let i=0;i<4;i++) {
            const [dx,dz,angle]=faces[(i+offset)%4];
            const wx=x+dx, wz=z+dz;
            if (isCellOpen(wx,wz)) continue;
            if (!getRoomPlan(Math.floor(wx/8),Math.floor(wz/8)) &&
                faces.every(([a,b])=>isCellOpen(wx+a,wz+b))) continue;
            // Adjacent corners share a function, with variation across sectors.
            const sets = [[0,1,7,4],[2,3,9,4],[8,10,11,5],[6,11,0,1],[12,16,14,17],[13,15,18,19]];
            const theme = Math.floor(hashCell(Math.floor(x/8)+472,Math.floor(z/8)-357)*sets.length);
            const kind = inside ? sets[theme][(x===plan.xStart?0:1)+(z===plan.zStart?0:2)] :
                Math.floor(hashCell(x-411,z+843)*window.roomFurnishings.names.length);
            const asset=window.roomFurnishings.create(kind);
            const center=cellToWorld(x,z);
            const inset=CONFIG.cellSize*.5-.12-asset.depth*.5;
            const cx=center.x+dx*inset, cz=center.z+dz*inset;
            asset.model.rotation.y=angle;
            asset.model.position.set(cx+dx*asset.centerZ,0,cz+dz*asset.centerZ);
            addLodObject(asset.model,asset.label);
            addBoxCollider(cx,cz,asset.width*.5,asset.depth*.5,angle);
            break;
        }
    }
}

function placeScatteredProps(startX, endX, startZ, endZ) {
    for (let z = startZ; z < endZ; z++) {
        for (let x = startX; x < endX; x++) {
            if (isCellOpen(x, z) && !isRoomFeatureCell(x, z) && !isSpecialRoomObjectCell(x, z) && (Math.abs(x) > 1 || Math.abs(z) > 1)) {
                // Derive every placement from the world seed and cell so
                // chunk unloads and LOD rebuilds cannot reshuffle props.
                if (hashCell(x + 193, z - 71) > 0.035 || getRoomDoorAt(x, z) || getRoomDoorAt(x, z + 1)) continue;
                const pos = cellToWorld(x, z);
                const ox = pos.x + (hashCell(x + 317, z + 29) - 0.5) * 0.8;
                const oz = pos.z + (hashCell(x - 43, z + 271) - 0.5) * 0.8;
                const r = hashCell(x + 509, z - 113);
                const rot = hashCell(x - 229, z + 401) * Math.PI * 2;
                const kind = Math.floor(r * 29);
                if (kind === 0) createFoldingChair(ox, oz, rot);
                else if (kind === 1) createOfficeTable(ox, oz, rot);
                else if (kind === 2) createStackedBoxes(ox, oz, rot);
                else if (kind === 3) createCautionSign(ox, oz, rot);
                else if (kind === 4) createFilingCabinet(ox, oz, rot);
                else if (kind === 5) createWaterCooler(ox, oz, rot);
                else if (kind === 6) createCRTMonitorCart(ox, oz, rot);
                else if (kind === 7) createMopBucket(ox, oz, rot);
                else if (kind === 8) createOfficePlant(ox, oz, rot);
                else if (kind === 9) createStepLadder(ox, oz, rot);
                else createExtraProp(ox, oz, rot, kind - 10);
            }
        }
    }
}

function warpToProp(propTypeOrIndex) {
    if (!state.propViewpoints.length) return;
    if (inPoolrooms()) { showToast('NO PROPS IN THIS AREA'); return; }
    let vp = null;
    if (typeof propTypeOrIndex === 'number') {
        state.currentPropIdx = propTypeOrIndex % state.propViewpoints.length;
        vp = state.propViewpoints[state.currentPropIdx];
    } else {
        const idx = state.propViewpoints.findIndex((p) => p.type === propTypeOrIndex);
        state.currentPropIdx = idx >= 0 ? idx : 0;
        vp = state.propViewpoints[state.currentPropIdx];
    }
    if (!vp) return;
    cancelFall();
    endDoorCinematic();

    state.pos.set(vp.camX, CONFIG.eyeHeight, vp.camZ);
    resolvePlayerCollisions(state.pos);

    const dx = vp.targetX - state.pos.x;
    const dy = vp.targetY - state.pos.y;
    const dz = vp.targetZ - state.pos.z;
    const horiz = Math.hypot(dx, dz) || 0.001;

    state.yaw = Math.atan2(-dx, -dz);
    state.pitch = Math.max(-1.1, Math.min(1.1, Math.atan2(dy, horiz)));
    updateCameraTransform();

    setMenuOpen(false);
    soundEngine.init();
    soundEngine.playClick();
    if (vp.type === 'gramophone') {
        const entry = vp.gramophone || lobbyGramophone || activeGramophone;
        if (entry && gramophones.includes(entry)) activateGramophone(entry, true);
        soundEngine.startGramophone();
    }
    showToast(`INSPECTING: ${vp.label.toUpperCase()}`);
}

// =========================================================================
// 9. CRT MONITOR GLSL SHADER & THREE.JS SCENE SETUP
// =========================================================================
const CRTShader = {
    uniforms: {
        tDiffuse: { value: null },
        time: { value: 0.0 },
        grain: { value: .25 },
        scan: { value: 1 },
        curve: { value: 1 },
        fringe: { value: 1 },
        edges: { value: 1 },
        snow: { value: 1 },
        pixel: { value: 1 },
        glitchAmp: { value: 0.0 }
    },
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time;
        uniform float grain, scan, curve, fringe, edges, snow, pixel;
        uniform float glitchAmp;
        varying vec2 vUv;

        vec2 curveUV(vec2 uv) {
            vec2 c = uv * 2.0 - 1.0;
            vec2 offset = abs(c.yx) / vec2(7.5, 6.2);
            c = c + c * offset * offset * curve;
            return c * 0.5 + 0.5;
        }

        float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        void main() {
            vec2 uv = curveUV(vUv);
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
                gl_FragColor = vec4(0.02, 0.018, 0.012, 1.0);
                return;
            }

            // Occasional old VHS recorder horizontal sync twitch + tracking snow line
            float trackingY = fract(time * 0.14);
            float band = 1.0 - smoothstep(0.0, 0.035, abs(uv.y - trackingY));
            float lineNoise = (hash(vec2(floor(uv.y * 280.0), floor(time * 24.0))) - 0.5);
            uv.x += lineNoise * (0.0012 * snow + glitchAmp * 0.018 + band * 0.004 * snow);
            if (pixel > 1.5) { vec2 cells = vec2(960., 540.) / pixel; uv = (floor(uv * cells) + .5) / cells; }

            // Chromatic aberration toward monitor edges + glitch pulse
            vec2 centerDist = uv - 0.5;
            float edge = dot(centerDist, centerDist);
            float shift = (0.0014 + edge * 0.0045) * fringe + glitchAmp * 0.009;

            float r = texture2D(tDiffuse, uv + vec2(shift, 0.0)).r;
            float g = texture2D(tDiffuse, uv).g;
            float b = texture2D(tDiffuse, uv - vec2(shift, 0.0)).b;
            vec3 col = vec3(r, g, b);

            // Convert linear render-target buffer back to sRGB so CRT brightness matches non-CRT mode
            col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

            // Subtle tape tracking snow specks
            if (band > 0.1 || glitchAmp > 0.05) {
                float speck = step(0.985, hash(uv * 320.0 + time * 19.0));
                col += vec3(speck * (0.18 * band * snow + 0.35 * glitchAmp));
            }

            // Scanlines & gentle vignette
            // Slight green-black pedestal and a soft shoulder in the tube highlights.
            float luma = dot(col, vec3(.299,.587,.114));
            col += vec3(.010,.017,.016)*(1.0-smoothstep(.0,.38,luma));
            col = mix(col, vec3(luma)*vec3(1.02,1.0,.946), .29*smoothstep(.68,1.0,luma));
            float lines = 1.0 - 0.055 * scan * (1.0 - sin(uv.y * 720.0));
            float vig = max(0.0, 1.0 - edge * 0.38 * edges);
            // Slightly cool the shadows and keep the yellow highlights warm.
            float luminance = dot(col, vec3(.299,.587,.114));
            col = mix(vec3(luminance), col, .92);
            col += vec3(-.012,.008,.018) * (1.0 - smoothstep(.08,.52,luminance));
            float noise = fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711,.00584)) + floor(time*24.)*.017));
            col += (noise - .5) * grain * (.09 - .055 * clamp(luminance,0.,1.));
            col *= lines * vig;

            gl_FragColor = vec4(col, 1.0);
        }
    `
};

function initScene() {
    const container = document.getElementById('canvas-container');
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2c2614);
    scene.fog = new THREE.FogExp2(0x2c2614, 0.024);

    camera = new THREE.PerspectiveCamera(CONFIG.baseFov, window.innerWidth / window.innerHeight, 0.08, 110);
    camera.rotation.order = 'YXZ';

    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(renderScale());
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    container.appendChild(renderer.domElement);

    roomLight = new THREE.HemisphereLight(0xfff0c2, 0x5c4e2a, 0.88);
    scene.add(roomLight);

    // One low-resolution shadow light follows the player, keeping the
    // nearby scene grounded without shadowing every ceiling fixture.
    shadowLight = new THREE.DirectionalLight(0xffdfaa, 0.28);
    shadowLight.castShadow = true;
    shadowLight.shadow.mapSize.set(512, 512);
    shadowLight.shadow.camera.left = -8;
    shadowLight.shadow.camera.right = 8;
    shadowLight.shadow.camera.top = 8;
    shadowLight.shadow.camera.bottom = -8;
    shadowLight.shadow.camera.near = 0.5;
    shadowLight.shadow.camera.far = 22;
    shadowLight.shadow.camera.updateProjectionMatrix();
    shadowLight.shadow.bias = -0.0007;
    shadowLight.shadow.normalBias = 0.018;
    shadowLight.shadow.radius = 2;
    scene.add(shadowLight);
    scene.add(shadowLight.target);

    flashlight = new THREE.SpotLight(0xfff6dc, 0, 22, Math.PI / 5.2, 0.45, 1.3);
    flashlight.position.set(0, 0, 0);
    flashlight.target.position.set(0, 0, -1);
    camera.add(flashlight);
    camera.add(flashlight.target);

    inspectLight = new THREE.PointLight(0xfff3cf, 0, 4.5, 1.5);
    camera.add(inspectLight);

    scene.add(camera);
    ceilingBounce = new THREE.PointLight(0xffdd9b, 0, 7, 1.5);
    scene.add(ceilingBounce);

    // World-space specks drift through light pools instead of rotating with the lens.
    const moteCount = 180;
    dustMotePositions = new Float32Array(moteCount * 3);
    for (let i=0;i<moteCount;i++) {
        dustMotePositions[i*3] = Math.random()*16-8;
        dustMotePositions[i*3+1] = Math.random()*CONFIG.wallHeight;
        dustMotePositions[i*3+2] = Math.random()*16-8;
        dustMoteDrift.push(.014+Math.random()*.045);
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position',new THREE.BufferAttribute(dustMotePositions,3));
    moteGeo.setAttribute('color',new THREE.BufferAttribute(new Float32Array(moteCount*3),3));
    const moteMat = new THREE.PointsMaterial({
        color:0xffedbc, vertexColors:true, size:1.55, transparent:true, opacity:.42,
        depthWrite:false, sizeAttenuation:false, blending:THREE.AdditiveBlending, toneMapped:false
    });
    dustMotes = new THREE.Points(moteGeo,moteMat);
    dustMotes.frustumCulled = false;
    scene.add(dustMotes);
    // Composite the arm before the CRT filter, with its own depth and fixed FOV.
    viewScene = new THREE.Scene();
    viewCamera = new THREE.PerspectiveCamera(68,camera.aspect,.015,4);
    viewScene.add(new THREE.HemisphereLight(0xfff1d1,0x786c55,.68));
    const key = new THREE.DirectionalLight(0xffebc5,.88);
    key.position.set(-3,5,2);
    const rim = new THREE.DirectionalLight(0xe6f6ff,1.14);
    rim.position.set(3,2,-4);
    viewScene.add(key, rim);
    viewLights.push(...viewScene.children.map(light => ({ light, base: light.intensity })));
    viewFlashLight = new THREE.PointLight(0xffb868, 0, 1.6, 2);
    viewScene.add(viewFlashLight);
    createFirstPersonArms();
    pistolLight = new THREE.PointLight(0xffc27a, 0, 9, 1.6);
    pistolLight.position.set(0.05, -0.05, -0.7);
    camera.add(pistolLight);

    try {
        if (typeof THREE.EffectComposer !== 'undefined' && typeof THREE.ShaderPass !== 'undefined') {
            // Water in the Poolrooms has a layer of its own.
            camera.layers.enable(1);
            composer = new THREE.EffectComposer(renderer);
            const renderPass = new THREE.RenderPass(scene, camera);
            composer.addPass(renderPass);
            const armPass = new THREE.RenderPass(viewScene,viewCamera);
            armPass.clear = false;
            armPass.clearDepth = true;
            composer.addPass(armPass);

            crtPass = new THREE.ShaderPass(CRTShader);
            composer.addPass(crtPass);
        }
    } catch (e) {
        composer = null;
        crtPass = null;
    }

    initMaterials();
    generateBackroomsLevel();
    updateShadowFocus(true);
}

function updateShadowFocus(force = false) {
    if (!shadowLight || !renderer) return;
    const dx = state.pos.x - shadowAnchorX;
    const dz = state.pos.z - shadowAnchorZ;
    if (!force && dx * dx + dz * dz < 1.0) return;
    shadowAnchorX = state.pos.x;
    shadowAnchorZ = state.pos.z;
    shadowLight.position.set(state.pos.x - 3, CONFIG.wallHeight + 3, state.pos.z + 4);
    shadowLight.target.position.set(state.pos.x, 0.45, state.pos.z);
    shadowLight.target.updateMatrixWorld(true);
    renderer.shadowMap.needsUpdate = true;
}

const motionRig = {
    stride: 0, weight: 0, roll: 0, sway: 0, sip: 0, sprinting: false, bottle: null,
    flash: 0, bloom: 0, punch: 0, punchV: 0, shotQueuedUntil: 0, readyUntil: 0, lastYaw: 0, lastPitch: 0
};
const casings = { list: [], next: 0, gravity: new THREE.Vector3(), turn: new THREE.Quaternion() };

function updateCameraTransform() {
    camera.position.copy(state.pos);
    camera.rotation.y = state.yaw + state.watchLookAmount * 0.10;
    camera.rotation.x = state.pitch - state.watchLookAmount * 0.22 + motionRig.punch;
    camera.rotation.z = state.watchLookAmount * -0.035 + motionRig.roll;
    if (state.fall) {
        camera.rotation.z += state.fall.roll;
        camera.rotation.x += state.fall.shakeX;
        camera.rotation.y += state.fall.shakeY;
    }
}

function createFirstPersonArms() {
    arms = FieldArms.create(THREE, { watchTexture: createWatchFace() });
    viewScene.add(arms.root);
    taserMount = createPlayerTaserViewmodel();
    arms.addItem('taser', taserMount);
    gunMounts.pistol = createPlayerPistolViewmodel();
    gunMounts.m4a1 = createPlayerRifleViewmodel();
    gunMounts.shotgun = createPlayerShotgunViewmodel();
    for (const [type, mount] of Object.entries(gunMounts)) arms.addItem(type, mount, mount.userData);
    const bottle = makeBottle();
    bottle.scale.setScalar(.5);
    bottle.position.y = -.095;
    bottle.traverse(part => { part.castShadow = false; });
    motionRig.bottle = bottle;
    const bottleMount = new THREE.Group();
    bottleMount.add(bottle);
    arms.addItem('water', bottleMount);

    const casingGeometry = new THREE.CylinderGeometry(0.0058, 0.006, 0.023, 10);
    const casingMaterial = new THREE.MeshStandardMaterial({ color: 0xd9ad52, roughness: .32, metalness: .7, emissive: 0x3a2404 });
    for (let i = 0; i < 14; i++) {
        const casing = new THREE.Mesh(casingGeometry, casingMaterial);
        casing.visible = false;
        casing.userData = { velocity: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
        viewScene.add(casing);
        casings.list.push(casing);
    }
    casings.brass = { geometry: casingGeometry, material: casingMaterial };
    // The hull of a shell: brass at the foot, red plastic above.
    const hull = new THREE.CylinderGeometry(.0092, .0096, .058, 14, 8), paint = [], { position } = hull.attributes;
    for (let i = 0; i < position.count; i++) paint.push(...(position.getY(i) < -.012 ? [.62, .42, .13] : [.42, .035, .025]));
    hull.setAttribute('color', new THREE.Float32BufferAttribute(paint, 3));
    casings.hull = { geometry: hull, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45, metalness: .15 }) };
}

function ejectCasing(gun, mount) {
    const casing = casings.list[casings.next++ % casings.list.length], data = casing.userData;
    mount.userData.ejection.getWorldPosition(casing.position);
    Object.assign(casing, gun.hull ? casings.hull : casings.brass);
    data.sound = gun.hull ? 'hull' : 'casing';
    casing.scale.fromArray(gun.shell);
    casing.rotation.set(Math.PI / 2, 0, 0);
    data.velocity.set(.75 + Math.random() * .4, .85 + Math.random() * .3, .18 + Math.random() * .2);
    data.spin.set(14 + Math.random() * 12, Math.random() * 8, 10 + Math.random() * 10);
    data.life = .8;
    casing.visible = true;
}

function animateCasings(dt) {
    // Fall along world gravity even while the camera is pitched.
    casings.turn.copy(camera.quaternion).invert();
    casings.gravity.set(0, -5.6, 0).applyQuaternion(casings.turn);
    for (const casing of casings.list) {
        if (!casing.visible) continue;
        const data = casing.userData, before = data.life;
        data.life -= dt;
        if (before > .3 && data.life <= .3 && state.elapsedSeconds - (casings.heardAt || 0) > .12) {
            casings.heardAt = state.elapsedSeconds;
            soundEngine.playCue(data.sound || 'casing');
        }
        if (data.life <= 0) { casing.visible = false; continue; }
        data.velocity.addScaledVector(casings.gravity, dt);
        casing.position.addScaledVector(data.velocity, dt);
        casing.rotation.x += data.spin.x * dt;
        casing.rotation.y += data.spin.y * dt;
        casing.rotation.z += data.spin.z * dt;
    }
}

// Free space straight ahead, used to pull the weapon in near walls.
const clearanceRay = new THREE.Ray();
function wallProximity() {
    clearanceRay.origin.copy(state.pos);
    clearanceRay.direction.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    let clear = 2;
    if (inPoolrooms()) clear = poolrooms.world.trace(clearanceRay.origin, clearanceRay.direction, 2)?.distance ?? 2;
    for (const b of state.colliders) {
        if ((!b.isWall && !b.isDoorCollider) || b.enabled === false) continue;
        if (b.minX > state.pos.x + 2 || b.maxX < state.pos.x - 2 || b.minZ > state.pos.z + 2 || b.maxZ < state.pos.z - 2) continue;
        aimBounds.min.set(b.minX, 0, b.minZ);
        aimBounds.max.set(b.maxX, CONFIG.wallHeight, b.maxZ);
        if (clearanceRay.intersectBox(aimBounds, aimPoint)) clear = Math.min(clear, clearanceRay.origin.distanceTo(aimPoint));
    }
    return 1 - THREE.MathUtils.smoothstep(clear, .4, .85);
}

function updateArms(dt) {
    state.watchInspect = !inGame() && !state.menuOpen && !state.doorCinematic && !state.fall &&
        !!(state.keys.KeyQ || state.watchTouch);
    const fall = state.fall;
    arms.root.visible = !state.menuOpen && fall?.phase !== 'cut' && fall?.phase !== 'dead' && !(fall?.phase === 'wake' && fall.time < 1.7) &&
        fall?.phase !== 'asleep' && !(fall?.phase === 'waking' && fall.time < 4.6);
    const rig = motionRig;
    if (state.menuOpen) return;
    const now = state.elapsedSeconds;
    const selected = state.inventory[state.selectedSlot];
    if (rig.sip > 0) {
        rig.sip = Math.max(0, rig.sip - dt / 2.4);
        if (rig.sip === 0) speakPlayerLine('sip');
    }
    const type = rig.sip > 0 ? 'water' : selected?.type || null;
    const armed = isGun(type) || type === 'taser';
    const reloading = isGun(type) && selected.reloadUntil > now;
    state.aiming = state.aimHeld && armed && !reloading && !handsOccupied();
    state.watchLookAmount += ((state.watchInspect ? 1 : 0) - state.watchLookAmount) * (1 - Math.exp(-dt * 6));

    // Camera punch and accuracy recover between shots.
    for (let left = dt; left > 1e-6; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        rig.punchV += (-260 * rig.punch - 25 * rig.punchV) * h;
        rig.punch += rig.punchV * h;
    }
    rig.bloom *= Math.exp(-dt * 4.2);
    rig.flash = Math.max(0, rig.flash - dt);

    const turn = Math.atan2(Math.sin(state.yaw - rig.lastYaw), Math.cos(state.yaw - rig.lastYaw));
    const lookY = state.pitch - rig.lastPitch;
    rig.lastYaw = state.yaw;
    rig.lastPitch = state.pitch;
    arms.update(dt, {
        item: type,
        aim: state.aiming,
        sprint: rig.sprinting && now > rig.readyUntil,
        crouch: state.crouchAmount,
        near: armed ? wallProximity() : 0,
        zoom: state.zooming,
        watch: state.watchInspect,
        push: !!state.doorCinematic,
        fall: ['leap', 'drop', 'flight', 'swallow', 'seized', 'dragged', 'taken'].includes(fall?.phase),
        reach: state.interactionHeld && !!state.interactionTarget && !state.interactionTarget.hint && !state.doorCinematic,
        sip: rig.sip,
        reload: reloading ? { time: now - selected.reloadStart, empty: selected.reloadEmpty, count: selected.reloadCount } : null,
        slideLocked: isGun(type) && selected.ammo <= 0,
        lookX: turn,
        lookY,
        weight: rig.weight,
        stride: rig.stride,
        aspect: camera.aspect
    });
    if (!reloading) rig.fireAfterLoading = false;
    // Struck out with the gun, or a board pressed home: forward and across, and back.
    if (rig.bash > 0 || arms.root.position.z) {
        rig.bash = Math.max(0, (rig.bash || 0) - dt / .42);
        const out = Math.sin(Math.PI * Math.min(1, (1 - rig.bash) * 1.0) ** .6) * (rig.bash > 0 ? 1 : 0);
        arms.root.position.set(-.10 * out, .035 * out, -.20 * out);
        arms.root.rotation.set(.10 * out, .34 * out, .30 * out);
    }
    workPump();
    if (now < rig.shotQueuedUntil && armed) fireSelectedWeapon();
    else if (state.triggerHeld && GUNS[type]?.auto && selected.ammo > 0 && now >= selected.nextShotAt) fireGun();

    // The arms sit in the same light as the room around the player.
    let room = THREE.MathUtils.clamp(inPoolrooms() ? poolrooms.armLight ?? 1 : .62 + .5 * wallLight(state.pos.x, state.pos.z), inPoolrooms() ? .13 : .62, 1.1) + (state.flashlightOn ? .12 : 0);
    if (fall?.slide?.below && (fall.phase === 'ride' || fall.phase === 'swallow')) room *= .72;
    rig.roomLight = (rig.roomLight ?? room) + (room - (rig.roomLight ?? room)) * (1 - Math.exp(-dt * 5));
    for (const { light, base } of viewLights) light.intensity = base * rig.roomLight;

    updateBottle(rig);
    updateTaserDisplay(selected);
    const mount = gunMounts[arms.state.item];
    const flashing = rig.flash > 0 && !!mount;
    if (mount) {
        const { flash } = mount.userData;
        flash.visible = flashing;
        if (flashing) {
            flash.rotation.z = Math.random() * Math.PI * 2;
            flash.scale.setScalar(.75 + Math.random() * .5);
        }
    }
    // An automatic lights the room far less with each round, so that a burst does not flicker.
    const glow = flashing ? GUNS[arms.state.item].glow : 0;
    viewFlashLight.intensity = 2.2 * glow;
    if (flashing) mount.userData.muzzle.getWorldPosition(viewFlashLight.position);
    pistolLight.intensity = 3 * glow;
    animateCasings(dt);
}

function updateBottle(rig) {
    const { cap, liquid } = rig.bottle.userData;
    const progress = 1 - rig.sip;
    const drinking = rig.sip > 0;
    cap.visible = !drinking || progress < .36 || progress > .96;
    cap.rotation.y = drinking ? 5 * THREE.MathUtils.smoothstep(progress, .20, .36) : 0;
    cap.position.y = .355 + (drinking && progress < .5 ? .04 * THREE.MathUtils.smoothstep(progress, .26, .36) : 0);
    liquid.scale.y = drinking ? 1 - .88 * THREE.MathUtils.smoothstep(progress, .54, .84) : 1;
    liquid.position.y = .035 + .08 * liquid.scale.y;
}

function updateTaserDisplay(selected) {
    const lamp = taserMount.userData.chargeLamp;
    if (!lamp || selected?.type !== 'taser') return;
    const charging = selected.rechargeAt > state.elapsedSeconds;
    const bars = taserMount.userData.bars;
    const ratio = charging ? 1 - (selected.rechargeAt - state.elapsedSeconds) / 60 : 1;
    bars[0].material.color.setHex(charging ? 0xffae47 : 0x90f8ba);
    for (let i = 0; i < bars.length; i++) {
        bars[i].visible = i + 1 <= ratio * 5 || (i === Math.floor(ratio * 5) && Math.sin(state.elapsedSeconds * 7) > 0);
    }
    lamp.material.emissive.setHex(charging ? 0xff5018 : 0x77ffac);
    lamp.material.emissiveIntensity = charging ? .55 + .3 * Math.sin(state.elapsedSeconds * 6) : .86;
}

function updateCrosshair() {
    const type = arms.state.item;
    const armed = (isGun(type) || type === 'taser') && arms.ready(type) && !handsOccupied() &&
        !state.inventory[state.selectedSlot]?.reloadUntil && arms.state.sprint < .4;
    const classes = document.body.classList;
    classes.toggle('armed', armed);
    classes.toggle('aiming', armed && isGun(type) && arms.state.aim > .35);
    classes.toggle('sights', isGun(type) && arms.state.aim > .35);
    if (!armed) return;
    const spread = isGun(type) ? gunSpread(GUNS[type]) : .016 + .02 * motionRig.weight * (1 - arms.state.aim);
    const pixels = spread * camera.projectionMatrix.elements[5] * window.innerHeight * .5;
    document.getElementById('crosshair').style.setProperty('--gap', `${(6 + pixels).toFixed(1)}px`);
}

function createPlayerTaserViewmodel() {
    const root = new THREE.Group();
    root.name = 'Taser mount';
    const bezelMaterial = new THREE.MeshStandardMaterial({ color: 0x0e1110, roughness: .85, metalness: .07 });
    if (typeof window.createTaserModel === 'function') {
        const taser = window.createTaserModel(THREE);
        taser.name = 'Held Taser';
        root.userData.device = taser;
        const bezel = new THREE.Mesh(new THREE.BoxGeometry(.253,.092,.035),bezelMaterial);
        bezel.position.set(0,.104,.309);
        taser.add(bezel);
        const indicator = new THREE.MeshBasicMaterial({color:0x9bf4c2,toneMapped:false});
        root.userData.bars = [];
        for (let i=0;i<5;i++) {
            const segment = new THREE.Mesh(new THREE.BoxGeometry(.029,.041,.008),indicator);
            segment.position.set((i-2)*.041,.104,.33);
            root.userData.bars.push(segment);
            taser.add(segment);
        }
        taser.scale.setScalar(.17);
        taser.traverse(part => { part.castShadow = false; });
        const lamp = taser.getObjectByName('dim green status display');
        if (lamp) {
            lamp.position.y = .279;
            lamp.position.z = .082;
            root.userData.chargeLamp = lamp;
        }
        root.add(taser);
    }
    return root;
}

// Loads the CC0 "M1911 pistol" GLB by goldenranger915 (Summer Engine) from the embedded copy.
// Falls back to the procedural pistol in images/pistol_model.js if parsing is unavailable.
function prepareGltfPistol(callback) {
    let finished = false;
    const done = (ok) => {
        if (finished) return;
        finished = true;
        if (!ok) console.warn('M1911 Pistol GLB unavailable; using procedural fallback pistol.');
        callback();
    };
    try {
        if (!window.__PISTOL_GLB_B64 || typeof THREE.GLTFLoader !== 'function') { done(false); return; }
        const binary = atob(window.__PISTOL_GLB_B64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        new THREE.GLTFLoader().parse(bytes.buffer, '', (gltf) => {
            try {
                const raw = gltf.scene;
                raw.updateMatrixWorld(true);
                // The M1911 model already points -Z; just centre it at its bounding-box centre.
                const preBox = new THREE.Box3().setFromObject(raw);
                const center = preBox.getCenter(new THREE.Vector3());
                raw.position.sub(center);
                const pivot = new THREE.Group();
                pivot.name = 'M1911 Pistol';
                pivot.add(raw);
                pivot.updateMatrixWorld(true);
                // Gentle self-illumination lift from the base-colour map so the PBR pistol reads
                // clearly under the game's dim lighting and CRT filter (geometry/textures unchanged).
                const tunedMaterials = new Map();
                raw.traverse(part => {
                    if (!part.isMesh) return;
                    part.castShadow = true; part.receiveShadow = true;
                    const baseMat = part.material;
                    if (!tunedMaterials.has(baseMat.uuid)) {
                        const mat = baseMat.clone();
                        if (mat.name === 'WPN_1911' || mat.name === 'WPN_1911.001') {
                            if (mat.map) {
                                mat.emissive = new THREE.Color(0xffffff);
                                mat.emissiveMap = mat.map;
                                mat.emissiveIntensity = 0.17;
                            }
                            if (mat.color) mat.color.multiplyScalar(1.08);
                        } else if (mat.name === 'WPN_ATT_GlowSight.006') {
                            mat.toneMapped = false;
                        }
                        tunedMaterials.set(baseMat.uuid, mat);
                    }
                    part.material = tunedMaterials.get(baseMat.uuid);
                });
                pistolGltfTemplate = PistolParts.articulate(THREE, pivot);
                done(!!pistolGltfTemplate);
            } catch (e) { console.warn('M1911 Pistol setup failed', e); done(false); }
        }, (err) => { console.warn('M1911 Pistol parse failed', err); done(false); });
        setTimeout(() => done(false), 6000);
    } catch (e) { console.warn('M1911 Pistol loader failed', e); done(false); }
}

function createPistolModelInstance(THREE) {
    if (!pistolGltfTemplate) return window.createPistolModel(THREE);
    const gun = pistolGltfTemplate.clone(true);
    gun.userData = { isGltf: true, pickupScale: 1.25 };
    gun.traverse(part => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
    return gun;
}

// Match screen coordinates across the fixed arm lens and variable world lens.
function viewToWorld(point) {
    const ratio = viewCamera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[5];
    point.x *= ratio;
    point.y *= ratio;
    return camera.localToWorld(point);
}

function updatePistolLaser(active) {
    if (!laserFx) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, .16, .1, .12, .015, .01]), 3));
        const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
        laserFx = { line: new THREE.Line(geo, mat), dot: null };
        laserFx.line.frustumCulled = false;
        scene.add(laserFx.line);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0xff2c1c, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
        laserFx.dot = new THREE.Mesh(new THREE.CircleGeometry(.5, 14), dotMat);
        laserFx.dot.frustumCulled = false;
        scene.add(laserFx.dot);
    }
    if (!active || !state.laserSight) {
        laserFx.line.visible = false; laserFx.dot.visible = false; return;
    }
    camera.updateMatrixWorld(true);
    const start = viewToWorld(gunMounts.pistol.userData.laserEmitter.getWorldPosition(new THREE.Vector3()));
    const ray = weaponRay(0);
    const shot = traceShot(ray, 36);
    const closest = Math.max(.1, shot.distance - .015);
    const end = ray.at(closest, new THREE.Vector3());
    const positions = laserFx.line.geometry.attributes.position;
    positions.setXYZ(0, start.x, start.y, start.z);
    positions.setXYZ(1, end.x, end.y, end.z);
    positions.needsUpdate = true;
    laserFx.line.visible = true;
    laserFx.dot.position.copy(end);
    laserFx.dot.scale.setScalar(.012 + closest * .0032);
    laserFx.dot.lookAt(camera.position);
    laserFx.dot.visible = true;
    laserFx.reach = closest;
}

function createPlayerPistolViewmodel() {
    const root = new THREE.Group();
    root.name = 'Pistol mount';
    const pistol = createPistolModelInstance(THREE);
    pistol.name = 'Held Pistol';
    pistol.traverse(part => { part.castShadow = false; });
    root.add(pistol);
    const spec = PistolParts.spec;
    if (pistol.userData.isGltf) {
        Object.assign(root.userData, PistolParts.assembliesOf(pistol));
    } else {
        // The procedural stand-in is modelled larger; bring its grip into the same place.
        pistol.scale.setScalar(.19);
        pistol.position.set(0, .024, .01);
    }
    const { flash, anchor } = gunFittings(root, spec.muzzle, GUNS.pistol.flash);
    Object.assign(root.userData, {
        device: pistol, flash,
        muzzle: anchor(spec.muzzle), ejection: anchor(spec.ejection), laserEmitter: anchor(spec.laser),
        slideTravel: spec.slideTravel, triggerTravel: spec.triggerTravel,
        sight: spec.sight, rearSight: spec.rearSight
    });
    return root;
}

function createPlayerRifleViewmodel() {
    const root = new THREE.Group(), { spec } = M4A1;
    root.name = 'M4A1 mount';
    const rifle = M4A1.create(THREE), parts = M4A1.partsOf(rifle);
    rifle.name = 'Held M4A1';
    rifle.traverse(part => { part.castShadow = false; });
    root.add(rifle);
    const { flash, anchor } = gunFittings(root, spec.muzzle, GUNS.m4a1.flash);
    Object.assign(root.userData, {
        device: rifle, flash, muzzle: anchor(spec.muzzle), ejection: anchor(spec.ejection),
        slide: parts.bolt, magazine: parts.magazine, trigger: parts.trigger,
        slideTravel: spec.boltTravel, triggerTravel: spec.triggerTravel, sight: spec.sight
    });
    return root;
}

function createPlayerShotgunViewmodel() {
    const root = new THREE.Group(), { spec } = Shotgun;
    root.name = 'Shotgun mount';
    const shotgun = Shotgun.create(THREE), parts = Shotgun.partsOf(shotgun);
    shotgun.name = 'Held Shotgun';
    shotgun.traverse(part => { part.castShadow = false; });
    root.add(shotgun);
    const { flash, anchor } = gunFittings(root, spec.muzzle, GUNS.shotgun.flash);
    Object.assign(root.userData, {
        device: shotgun, flash, muzzle: anchor(spec.muzzle), ejection: anchor(spec.ejection),
        slide: parts.bolt, pump: parts.pump, shell: parts.shell, trigger: parts.trigger,
        slideTravel: spec.boltTravel, pumpTravel: spec.pumpTravel, triggerTravel: spec.triggerTravel,
        port: spec.port, sight: spec.sight, rearSight: spec.rearSight
    });
    return root;
}

// The muzzle flash of a held gun, and fixed points on it.
function gunFittings(root, muzzle, size) {
    const anchor = (at) => {
        const point = new THREE.Object3D();
        point.position.fromArray(at);
        root.add(point);
        return point;
    };
    const flashCanvas = document.createElement('canvas');
    flashCanvas.width = 64; flashCanvas.height = 64;
    const fctx = flashCanvas.getContext('2d');
    const grad = fctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,250,220,1)');
    grad.addColorStop(0.3, 'rgba(255,210,120,0.95)');
    grad.addColorStop(0.65, 'rgba(255,140,50,0.45)');
    grad.addColorStop(1, 'rgba(255,100,20,0)');
    fctx.fillStyle = grad;
    fctx.beginPath();
    for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, r = i % 2 ? 10 : 31;
        const px = 32 + Math.cos(a) * r, py = 32 + Math.sin(a) * r;
        if (i === 0) fctx.moveTo(px, py); else fctx.lineTo(px, py);
    }
    fctx.closePath(); fctx.fill();
    const flashMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(flashCanvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(size, size), flashMat);
    flash.position.fromArray(muzzle);
    flash.position.z -= .012;
    flash.visible = false;
    flash.renderOrder = 4;
    root.add(flash);
    return { flash, anchor };
}

// =========================================================================
// 10. DESKTOP & MOBILE / PHONE INPUT CONTROLS
// =========================================================================
function toggleFlashlight() {
    state.flashlightOn = !state.flashlightOn;
    if (flashlight) {
        flashlight.intensity = state.flashlightOn ? 2.15 : 0;
    }
    soundEngine.init();
    soundEngine.playClick();
    syncUIState();
    showToast(state.flashlightOn ? 'FLASHLIGHT ON' : 'FLASHLIGHT OFF');
    if (state.flashlightOn) speakPlayerLine('lamp');
}

function toggleCRT() {
    options.crt = state.crtEnabled ? 'OFF' : 'ON';
    optionsChanged();
    refreshOptionRows();
}

function holdingWeapon() {
    const type = state.inventory[state.selectedSlot]?.type;
    return isGun(type) || type === 'taser';
}

function setAimHeld(held) {
    state.aimHeld = held;
    document.getElementById('btn-touch-aim')?.classList.toggle('active', held);
}

// Look input slows down with the magnification of the current lens.
function lookScale() {
    return (state.zooming ? .5 : 1 - .36 * arms.state.aim) * options.look / 100;
}

function toggleZoom(forceVal) {
    if (state.fall) return;
    const wasZooming = state.zooming;
    state.zooming = typeof forceVal === 'boolean' ? forceVal : !state.zooming;
    if (wasZooming !== state.zooming) {
        resetTapeFocus();
        interactionScanTimer = 0;
    }
    if (!wasZooming && state.zooming) {
        soundEngine.init();
        soundEngine.playZoomIn();
    } else if (wasZooming && !state.zooming) {
        soundEngine.stopZoomIn();
    }
    syncUIState();
}

function regenerateSector() {
    soundEngine.init();
    soundEngine.playClick();
    // A new layout of wherever the player is.
    const pool = inPoolrooms(), court = inCourtyard();
    if (inGame()) { restartGame(poolrooms.world.seed); setMenuOpen(false); return; }
    if (inZombies()) { restartZombies(Zombies.seedOf(Rounds.game.map)); setMenuOpen(false); return; }
    if (court) restartCourtyard();
    else if (pool) restartPoolrooms();
    else generateBackroomsLevel();
    setMenuOpen(false);
    showToast(court ? 'GENERATED NEW LEVEL 188 SECTOR' : pool ? 'GENERATED NEW POOLROOMS SECTOR' : 'GENERATED NEW LEVEL 0 SECTOR');
}

function createWatchFace() {
    const watchCanvas = document.createElement('canvas');
    watchCanvas.width = 256;
    watchCanvas.height = 128;
    watchFaceContext = watchCanvas.getContext('2d');
    watchFaceTexture = new THREE.CanvasTexture(watchCanvas);
    watchFaceTexture.encoding = THREE.sRGBEncoding;
    return watchFaceTexture;
}

function updateWristWatchDisplay(totalSeconds, monsterDistance) {
    if (!watchFaceContext || !watchFaceTexture) return;
    const proximity = Number.isFinite(monsterDistance)
        ? THREE.MathUtils.clamp((30 - monsterDistance) / 28, 0, 1)
        : 0;
    const glitchBucket = Math.round(proximity * 16);
    if (totalSeconds === watchLastSecond && glitchBucket === watchLastGlitchBucket &&
        state.elapsedSeconds - watchLastDrawTime < (proximity > 0.03 ? 0.09 : 0.5)) return;
    watchLastSecond = totalSeconds;
    watchLastGlitchBucket = glitchBucket;
    watchLastDrawTime = state.elapsedSeconds;
    const ctx = watchFaceContext;
    ctx.fillStyle = '#07110c';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = 'rgba(106, 193, 123, 0.18)';
    for (let y = 4; y < 128; y += 5) ctx.fillRect(0, y, 256, 1);
    ctx.strokeStyle = '#b1c18a';
    ctx.lineWidth = 3;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = '#d9e6aa';
    ctx.font = 'bold 47px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const hh = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const ss = String(totalSeconds % 60).padStart(2, '0');
    const timeDigits = `${hh}:${mm}:${ss}`.split('');
    for (let i = 0; i < timeDigits.length; i++) {
        if (/\d/.test(timeDigits[i]) && Math.random() < proximity * 0.72) {
            timeDigits[i] = String(Math.floor(Math.random() * 10));
        }
    }
    const timeText = timeDigits.join('');
    if (proximity > 0.12 && Math.random() < proximity * 0.8) {
        ctx.globalAlpha = 0.2 + proximity * 0.35;
        ctx.fillStyle = '#d9e6aa';
        ctx.fillText(timeText, 128 + (Math.random() - 0.5) * 34 * proximity, 68 + (Math.random() - 0.5) * 14 * proximity);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#d9e6aa';
    ctx.fillText(timeText, 128 + (Math.random() - 0.5) * 3 * proximity, 68);
    if (proximity > 0.08) {
        const tearCount = 1 + Math.floor(proximity * 9);
        for (let i = 0; i < tearCount; i++) {
            const y = 24 + Math.random() * 83;
            ctx.fillStyle = Math.random() < 0.5 ? 'rgba(205,230,170,.62)' : 'rgba(14,38,23,.9)';
            ctx.fillRect(Math.random() * 190, y, 24 + Math.random() * 62 * proximity, 1 + Math.random() * 4 * proximity);
        }
        const noiseCount = Math.floor(proximity * 100);
        for (let i = 0; i < noiseCount; i++) {
            ctx.fillStyle = Math.random() < 0.5 ? 'rgba(215,235,184,.68)' : 'rgba(90,125,86,.72)';
            ctx.fillRect(Math.random() * 256, Math.random() * 128, 1 + Math.random() * 3, 1 + Math.random() * 2);
        }
    }
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'right';
    ctx.font = 'bold 17px monospace';
    ctx.fillText(tape.clips.size === 3 ? 'REWIND READY' : 'TAPE ' + tape.clips.size + '/3', 239, 107);
    ctx.textAlign = 'left';
    ctx.fillText('H2O ' + Math.round(state.hydration) + '%', 14, 107);
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(proximity > 0.45 && Math.random() < proximity ? 'ERR' : 'REC', 15, 20);
    ctx.textAlign = 'right';
    ctx.fillText(inPoolrooms() ? 'NO SIGNAL' :
        roomSurvey.entries.size >= 3 ? lobbyBearing(state.pos.x,state.pos.z,state.yaw) :
        'SURVEY ' + roomSurvey.entries.size + '/3', 240, 20);
    ctx.globalAlpha = 1;
    watchFaceTexture.needsUpdate = true;
}

function clearPlayerInput() {
    state.keys = {};
    state.doorNeedsRelease = false;
    state.watchTouch = false;
    state.lookTouchId = null;
    state.moveJoy.x = state.moveJoy.y = 0;
    releaseInteractionHold();
    setAimHeld(false);
    state.triggerHeld = false;
    if (state.zooming && !state.doorCinematic) toggleZoom(false);
}

function setupEvents() {
    window.addEventListener('blur', clearPlayerInput);
    const interactionPrompt = document.getElementById('interaction-prompt');
    if (interactionPrompt) {
        interactionPrompt.addEventListener('pointerdown', (event) => {
            if (!state.interactionTarget || state.menuOpen) return;
            event.preventDefault();
            state.interactionHeld = true;
            interactionPrompt.setPointerCapture(event.pointerId);
        });
        interactionPrompt.addEventListener('pointerup', releaseInteractionHold);
        interactionPrompt.addEventListener('pointercancel', releaseInteractionHold);
        interactionPrompt.addEventListener('lostpointercapture', releaseInteractionHold);
    }
    window.addEventListener('pointerup', releaseInteractionHold);

    setUpGames();

    const menuHudBtn = document.getElementById('menu-hud-btn');
    if (menuHudBtn) {
        menuHudBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            soundEngine.init();
            soundEngine.playClick();
            setMenuOpen(!state.menuOpen);
        });
    }

    const menuTorch = document.getElementById('menu-toggle-torch');
    if (menuTorch) menuTorch.addEventListener('click', toggleFlashlight);

    const menuRegen = document.getElementById('menu-regen-btn');
    if (menuRegen) menuRegen.addEventListener('click', regenerateSector);

    document.querySelectorAll('.prop-warp-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const pType = btn.getAttribute('data-prop-type');
            warpToProp(pType);
        });
    });

    const btnNextProp = document.getElementById('btn-next-prop');
    if (btnNextProp) {
        btnNextProp.addEventListener('click', (e) => {
            e.stopPropagation();
            warpToProp(state.currentPropIdx + 1);
        });
    }

    const btnTouchZoom = document.getElementById('btn-touch-zoom');
    if (btnTouchZoom) {
        btnTouchZoom.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleZoom();
            showToast(state.zooming ? 'INSPECT ZOOM (2.1X)' : 'STANDARD VIEW');
        });
    }

    const btnTouchWatch = document.getElementById('btn-touch-watch');
    if (btnTouchWatch) {
        btnTouchWatch.addEventListener('pointerdown',(event) => {
            if (state.menuOpen) return;
            event.preventDefault();
            btnTouchWatch.setPointerCapture(event.pointerId);
            state.watchTouch = true;
        });
        for (const type of ['pointerup','pointercancel','lostpointercapture']) {
            btnTouchWatch.addEventListener(type,() => { state.watchTouch = false; });
        }
    }
    const btnTouchTapes = document.getElementById('btn-touch-tapes');
    if (btnTouchTapes) btnTouchTapes.addEventListener('click', (e) => {
        e.stopPropagation();
        setTapeIndexOpen(!state.tapeIndexOpen);
    });
    const tapeIndexClose = document.getElementById('tape-index-close');
    if (tapeIndexClose) tapeIndexClose.addEventListener('click', (e) => {
        e.stopPropagation();
        setTapeIndexOpen(false);
    });
    const btnTouchLog = document.getElementById('btn-touch-log');
    if (btnTouchLog) btnTouchLog.addEventListener('click', (e) => {
        e.stopPropagation();
        setFieldLogOpen(!state.fieldLogOpen);
    });
    const btnTouchCrouch = document.getElementById('btn-touch-crouch');
    if (btnTouchCrouch) btnTouchCrouch.addEventListener('click', (e) => {
        e.stopPropagation();
        if (inGame()) { course.jump = true; return; }
        state.crouchTouch = !state.crouchTouch;
        btnTouchCrouch.classList.toggle('active', state.crouchTouch);
    });
    const fieldLogClose = document.getElementById('field-log-close');
    if (fieldLogClose) fieldLogClose.addEventListener('click', (e) => {
        e.stopPropagation();
        setFieldLogOpen(false);
    });

    const btnTouchTorch = document.getElementById('btn-touch-torch');
    if (btnTouchTorch) {
        btnTouchTorch.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFlashlight();
        });
    }

    const btnTouchRegen = document.getElementById('btn-touch-regen');
    if (btnTouchRegen) {
        btnTouchRegen.addEventListener('click', (e) => {
            e.stopPropagation();
            regenerateSector();
        });
    }

    const btnTouchFire = document.getElementById('btn-touch-fire');
    if (btnTouchFire) {
        // An automatic weapon goes on for as long as the finger stays down.
        const automatic = () => !inGame() && GUNS[state.inventory[state.selectedSlot]?.type]?.auto;
        btnTouchFire.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!automatic()) fireSelectedWeapon();
        });
        btnTouchFire.addEventListener('pointerdown', () => {
            if (!automatic()) return;
            state.triggerHeld = true;
            fireSelectedWeapon();
        });
        for (const over of ['pointerup', 'pointercancel', 'pointerleave']) btnTouchFire.addEventListener(over, () => { state.triggerHeld = false; });
    }
    const btnTouchAim = document.getElementById('btn-touch-aim');
    if (btnTouchAim) btnTouchAim.addEventListener('click', (e) => {
        e.stopPropagation();
        setAimHeld(!state.aimHeld);
    });
    document.getElementById('btn-touch-knife').addEventListener('click', (e) => { e.stopPropagation(); Rounds.knife(); });
    const btnTouchDrink = document.getElementById('btn-touch-drink');
    if (btnTouchDrink) btnTouchDrink.addEventListener('click', (e) => {
        e.stopPropagation();
        drinkAlmondWater();
    });
    document.querySelectorAll('.inventory-slot').forEach((slot) => {
        slot.addEventListener('click', (e) => {
            e.stopPropagation();
            selectInventorySlot(Number(slot.dataset.slot));
        });
    });

    window.addEventListener('keydown', (e) => {
        const code = e.code;
        if (typing(e)) return;
        if (inGame() && GAME_KEYS.includes(code) || inZombies() && ZOMBIE_KEYS.includes(code)) { e.preventDefault(); return; }
        if ((state.menuOpen || state.fall) && code !== 'Escape' && code !== 'Tab' || !course.started) return;
        if (e.repeat && (code === 'Escape' || code === 'Tab' || code === 'KeyG' || code === 'KeyF')) return;
        if (state.adminPanelOpen) {
            if (code === 'KeyP' || code === 'Escape') {
                e.preventDefault();
                if (!e.repeat) setAdminPanelOpen(false);
            } else if (code === 'KeyB') {
                if (archive.audio) { Net.tape(-1); stopArchiveTape(); }
            }
            return;
        }
        if (code === 'KeyP' && state.adminUnlocked) {
            e.preventDefault();
            if (!e.repeat) setAdminPanelOpen(true);
            return;
        }
        if (state.tapeIndexOpen) {
            if (code === 'KeyT' || code === 'Escape') {
                e.preventDefault();
                setTapeIndexOpen(false);
            } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'ArrowLeft' || code === 'KeyA') {
                e.preventDefault();
                if (!e.repeat) moveTapeIndex(-1);
            } else if (code === 'ArrowDown' || code === 'KeyS' || code === 'ArrowRight' || code === 'KeyD') {
                e.preventDefault();
                if (!e.repeat) moveTapeIndex(1);
            } else if (code === 'PageUp') {
                e.preventDefault();
                if (!e.repeat) moveTapeIndex(-10);
            } else if (code === 'PageDown') {
                e.preventDefault();
                if (!e.repeat) moveTapeIndex(10);
            } else if (code === 'Home') {
                e.preventDefault();
                archive.selected = 0;
                renderTapeIndexSelection();
            } else if (code === 'End') {
                e.preventDefault();
                archive.selected = Math.max(0, archive.tapes.length - 1);
                renderTapeIndexSelection();
            } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space' || code === 'KeyE') {
                e.preventDefault();
                if (!e.repeat) activateTapeIndexSelection();
            } else if (code === 'KeyB') {
                if (archive.audio) { Net.tape(-1); stopArchiveTape(); }
            }
            return;
        }
        if (code === 'KeyT') {
            e.preventDefault();
            if (!e.repeat) setTapeIndexOpen(true);
            return;
        }
        if (state.fieldLogOpen) {
            if (code === 'KeyJ' || code === 'Escape') {
                e.preventDefault();
                if (!e.repeat) setFieldLogOpen(false);
            } else if (code === 'KeyB') {
                if (archive.audio) { Net.tape(-1); stopArchiveTape(); }
            }
            return;
        }
        if (code === 'KeyJ') {
            e.preventDefault();
            if (!e.repeat) setFieldLogOpen(true);
            return;
        }
        state.keys[code] = true;

        if (code === 'Digit1' || code === 'Numpad1' || code === 'Digit2' || code === 'Numpad2' || code === 'Digit3' || code === 'Numpad3') {
            if (!e.repeat) selectInventorySlot(Number(code.slice(-1)) - 1);
        } else if (code === 'Digit0' || code === 'Numpad0' || code === 'KeyX') {
            if (!e.repeat) stowSelectedItem();
        } else if (code === 'KeyE' || code === 'KeyR') {
            const neededKey = state.interactionTarget && (state.interactionTarget.key || 'R');
            if ((code === 'KeyE' && neededKey === 'E') || (code === 'KeyR' && neededKey === 'R')) {
                e.preventDefault();
            }
            // R belongs to doors and tags first; with neither in reach it reloads.
            const heldItem = state.inventory[state.selectedSlot];
            if (code === 'KeyR' && !e.repeat && neededKey !== 'R' && !state.doorCinematic && isGun(heldItem?.type)) {
                startReload(heldItem);
            }
        } else if (code === 'Escape' || code === 'Tab') {
            e.preventDefault();
            setMenuOpen(!state.menuOpen);
        } else if (code === 'KeyF') {
            toggleFlashlight();
        } else if (code === 'KeyV' && inZombies()) {
            if (!e.repeat) Rounds.knife();
        } else if (code === 'KeyV') {
            soundEngine.toggleMicFilter();
        } else if (code === 'KeyG') {
            regenerateSector();
        } else if (code === 'KeyZ') {
            toggleZoom(true);
        } else if (code === 'KeyC') {
            if (!e.repeat) {
                state.triggerHeld = true;
                fireSelectedWeapon();
            }
        } else if (code === 'KeyN') {
            if (!e.repeat) {
                const heldItem = state.inventory[state.selectedSlot];
                if (isGun(heldItem?.type)) startReload(heldItem);
                else showToast('NO FIREARM EQUIPPED');
            }
        } else if (code === 'KeyL') {
            if (!e.repeat) {
                state.laserSight = !state.laserSight;
                showToast('LASER SIGHT ' + (state.laserSight ? 'ON' : 'OFF'));
            }
        } else if (code === 'KeyB') {
            if (archive.audio) { Net.tape(-1); stopArchiveTape(); }
        } else if (code === 'KeyH') {
            if (!e.repeat) drinkAlmondWater();
        } else if (code === 'Space') {
            e.preventDefault();
            if (!e.repeat) course.jump = true;
        }
    });

    window.addEventListener('keyup', (e) => {
        state.keys[e.code] = false;
        if (e.code === 'KeyC') state.triggerHeld = false;
        if (e.code === 'KeyR') state.doorNeedsRelease = false;
        if (e.code === 'KeyE' || e.code === 'KeyR') {
            releaseInteractionHold();
        }
        if (e.code === 'KeyZ') {
            toggleZoom(false);
        }
    });

    const canvasEl = renderer.domElement;
    let hadCapture = false;
    document.addEventListener('pointerlockerror', mouseCaptureFailed);
    document.addEventListener('pointerlockchange', () => {
        const locked = document.pointerLockElement === canvasEl;
        const lost = hadCapture && !locked;
        hadCapture = locked;
        if (locked && state.menuOpen) document.exitPointerLock();
        else if (lost && !state.menuOpen && !state.adminPanelOpen) setMenuOpen(true);
    });
    window.addEventListener('pagehide', () => { saveRun(); flushLifetimeProgress(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) saveRun(); });
    window.addEventListener('beforeunload', flushLifetimeProgress);
    canvasEl.addEventListener('wheel', (event) => {
        if (state.menuOpen || state.tapeIndexOpen || state.fieldLogOpen || state.adminPanelOpen || !event.deltaY) return;
        event.preventDefault();
        const slots = [-1, 0, 1, 2].filter(i => i === -1 ? !inZombies() : state.inventory[i]);
        if (slots.length === 1) return;
        const next = slots[positiveModulo(slots.indexOf(state.selectedSlot) + Math.sign(event.deltaY), slots.length)];
        if (next === -1) stowSelectedItem();
        else selectInventorySlot(next);
    }, { passive: false });
    canvasEl.addEventListener('mousedown', (e) => {
        if (state.menuOpen || state.tapeIndexOpen || state.fieldLogOpen || state.adminPanelOpen || e.sourceCapabilities?.firesTouchEvents) return;
        if (e.button === 0 && document.pointerLockElement !== canvasEl && canvasEl.requestPointerLock) {
            captureMouse();
            return;
        }
        soundEngine.init();
        if (e.button === 2) {
            if (holdingWeapon()) setAimHeld(true);
            else toggleZoom(true);
        }
        if (inGame()) { if (e.button === 0) throwPebble(); return; }
        if (e.button === 0 && holdingWeapon()) {
            state.triggerHeld = true;
            fireSelectedWeapon();
        }
    });

    window.addEventListener('mouseup', (e) => {
        if (e.button === 0) state.triggerHeld = false;
        if (e.button === 2) {
            setAimHeld(false);
            if (!state.keys.KeyZ) toggleZoom(false);
        }
    });

    window.addEventListener('mousemove', (e) => {
        if (state.menuOpen || state.tapeIndexOpen || state.fieldLogOpen || state.adminPanelOpen || state.doorCinematic || state.fall || state.lookTouchId !== null || e.sourceCapabilities?.firesTouchEvents) return;
        // Embedded browsers can deny pointer lock. Still allow free look inside the view.
        if (document.pointerLockElement !== canvasEl && e.target !== canvasEl) return;
        const sens = 0.0024 * lookScale();
        state.yaw -= e.movementX * sens;
        state.pitch = Math.max(-1.35, Math.min(1.35, state.pitch - e.movementY * sens));
    });

    canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

    setupTouchControls(canvasEl);

    window.addEventListener('resize', () => {
        if (!renderer || !camera) return;
        const w = window.innerWidth;
        const h = window.innerHeight;
        camera.aspect = w / h;
        viewCamera.aspect = camera.aspect;
        viewCamera.updateProjectionMatrix();
        camera.updateProjectionMatrix();
        applyCameraOptions();
        renderer.setSize(w, h);
        if (composer) {
            composer.setSize(w, h);
        }
    });
}

function setupTouchControls(canvasEl) {
    const joyZone = document.getElementById('joystick-zone');
    const joyKnob = document.getElementById('joystick-knob');
    let joyTouchId = null;

    if (joyZone && joyKnob) {
        const updateJoy = (clientX, clientY) => {
            const rect = joyZone.getBoundingClientRect();
            const cx = rect.left + rect.width * 0.5;
            const cy = rect.top + rect.height * 0.5;
            const maxR = rect.width * 0.38;
            let dx = clientX - cx;
            let dy = clientY - cy;
            const dist = Math.hypot(dx, dy);
            if (dist > maxR) {
                dx = (dx / dist) * maxR;
                dy = (dy / dist) * maxR;
            }
            joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
            state.moveJoy.x = dx / maxR;
            state.moveJoy.y = dy / maxR;
        };

        const resetJoy = () => {
            joyTouchId = null;
            state.moveJoy.x = 0;
            state.moveJoy.y = 0;
            joyKnob.style.transform = 'translate(-50%, -50%)';
        };

        joyZone.addEventListener('touchstart', (e) => {
            e.preventDefault();
            soundEngine.init();
            if (joyTouchId === null && e.changedTouches.length > 0) {
                const t = e.changedTouches[0];
                joyTouchId = t.identifier;
                updateJoy(t.clientX, t.clientY);
            }
        }, { passive: false });

        joyZone.addEventListener('touchmove', (e) => {
            e.preventDefault();
            for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                if (t.identifier === joyTouchId) {
                    updateJoy(t.clientX, t.clientY);
                }
            }
        }, { passive: false });

        joyZone.addEventListener('touchend', (e) => {
            for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === joyTouchId) {
                    resetJoy();
                }
            }
        });

        joyZone.addEventListener('touchcancel', resetJoy);
    }

    canvasEl.addEventListener('touchstart', (e) => {
        if (state.menuOpen || state.fall) return;
        e.preventDefault();
        soundEngine.init();
        if (state.lookTouchId === null && e.changedTouches.length > 0) {
            const t = e.changedTouches[0];
            state.lookTouchId = t.identifier;
            state.lastLookX = t.clientX;
            state.lastLookY = t.clientY;
        }
    }, { passive: false });

    canvasEl.addEventListener('touchmove', (e) => {
        if (state.menuOpen || state.fall) return;
        e.preventDefault();
        const sens = 0.0044 * lookScale();
        for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (t.identifier === state.lookTouchId) {
                const dx = t.clientX - state.lastLookX;
                const dy = t.clientY - state.lastLookY;
                state.lastLookX = t.clientX;
                state.lastLookY = t.clientY;
                state.yaw -= dx * sens;
                state.pitch = Math.max(-1.35, Math.min(1.35, state.pitch - dy * sens));
            }
        }
    }, { passive: false });

    const clearLookTouch = (e) => {
        for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === state.lookTouchId) {
                state.lookTouchId = null;
            }
        }
    };
    canvasEl.addEventListener('touchend', clearLookTouch);
    canvasEl.addEventListener('touchcancel', clearLookTouch);
}

// =========================================================================
// 11. MAIN ANIMATION LOOP, VHS MICRO-GLITCHES & SAFE RENDERING
// =========================================================================
let lastFrameTime = performance.now();
let nextFrameTime = 0;
let glitchBurstTimer = 0;
let nextGlitchCountdown = 2.8;

function updateCRTGlitches(dt, nowSec) {
    const rootStyle = document.documentElement.style;
    const trackingBar = document.getElementById('crt-tracking-bar');

    if (!state.crtEnabled) {
        rootStyle.setProperty('--crt-jitter-x', '0px');
        rootStyle.setProperty('--crt-jitter-y', '0px');
        rootStyle.setProperty('--crt-aberration', '0px');
        if (crtPass) crtPass.uniforms.glitchAmp.value = 0.0;
        return;
    }

    if (trackingBar) {
        const pct = ((nowSec * 14) % 100).toFixed(2);
        trackingBar.style.top = `${pct}%`;
    }

    nextGlitchCountdown -= dt;
    if (nextGlitchCountdown <= 0) {
        glitchBurstTimer = 0.045 + Math.random() * 0.085;
        nextGlitchCountdown = 2.2 + Math.random() * 4.5;
    }

    if (glitchBurstTimer > 0) {
        const amount = options.glitch / 100;
        glitchBurstTimer -= dt;
        const jx = ((Math.random() - 0.5) * 3.2 * amount).toFixed(2);
        const jy = ((Math.random() - 0.5) * 1.4 * amount).toFixed(2);
        const ab = (.75 + (.85 + Math.random() * 1.8) * amount).toFixed(2);
        rootStyle.setProperty('--crt-jitter-x', `${jx}px`);
        rootStyle.setProperty('--crt-jitter-y', `${jy}px`);
        rootStyle.setProperty('--crt-aberration', `${ab}px`);
        if (crtPass) crtPass.uniforms.glitchAmp.value = 0.75 * amount;
    } else {
        rootStyle.setProperty('--crt-jitter-x', '0px');
        rootStyle.setProperty('--crt-jitter-y', '0px');
        rootStyle.setProperty('--crt-aberration', '0.75px');
        if (crtPass) crtPass.uniforms.glitchAmp.value = 0.0;
    }
}

function renderWithoutCRT() {
    renderer.render(scene, camera);
    renderer.autoClear = false;
    try {
        renderer.clearDepth();
        renderer.render(viewScene, viewCamera);
    } finally {
        renderer.autoClear = true;
    }
}

function animate(now) {
    requestAnimationFrame(animate);

    if (now + .5 < nextFrameTime) return;
    const interval = 1000 / options.fps;
    nextFrameTime = (now - nextFrameTime >= interval ? now : nextFrameTime) + interval;
    const dtRaw = (now - lastFrameTime) * 0.001;
    const dt = Number.isFinite(dtRaw) ? Math.max(0, Math.min(0.05, dtRaw)) : 0;
    lastFrameTime = now;
    if (!paused()) state.elapsedSeconds += dt;
    if (!paused()) updateInventoryTimers();

    if (dustMotes?.visible && dustMotePositions) {
        const p = dustMotePositions, attrs = dustMotes.geometry.attributes;
        for (let i=0; i<dustMoteDrift.length; i++) {
            const j=i*3;
            p[j] += Math.sin(state.elapsedSeconds*.63+i)*dt*.024;
            p[j+1] = (p[j+1]+dustMoteDrift[i]*dt)%CONFIG.wallHeight;
            const dx = p[j]-state.pos.x, dz = p[j+2]-state.pos.z;
            p[j] -= 16*Math.round(dx/16);
            p[j+2] -= 16*Math.round(dz/16);
            const fade = Math.max(0,1-(dx*dx+dz*dz)/64);
            const power = fade*(.12+.72*wallLight(p[j],p[j+2])+(state.flashlightOn ? .27 : 0));
            attrs.color.setXYZ(i,power,power,power);
        }
        attrs.position.needsUpdate = attrs.color.needsUpdate = true;
    }

    const totalSecs = Math.floor(state.elapsedSeconds);
    const hh = String(Math.floor(totalSecs / 3600)).padStart(2, '0');
    const mm = String(Math.floor((totalSecs % 3600) / 60)).padStart(2, '0');
    const ss = String(totalSecs % 60).padStart(2, '0');
    const clockEl = document.getElementById('hud-clock');
    const clockText = `${hh}:${mm}:${ss}`;
    if (clockEl && clockEl.textContent !== clockText) {
        clockEl.textContent = clockText;
        document.getElementById('inventory-bar').classList.toggle('quiet',totalSecs > 15);
    }
    if (state.fieldLogOpen && totalSecs !== fieldLogLastSecond) {
        fieldLogLastSecond = totalSecs;
        updateFieldLog();
    }
    if (state.adminPanelOpen && totalSecs !== adminLastSecond) {
        adminLastSecond = totalSecs;
        updateAdminStatus();
    }
    if (!paused() && totalSecs !== lifetimeFlushSecond && totalSecs % 5 === 0) {
        lifetimeFlushSecond = totalSecs;
        flushLifetimeProgress();
    }
    if (!paused() && totalSecs !== milestoneLastSecond) {
        milestoneLastSecond = totalSecs;
        checkMilestones();
    }
    let nearestMonsterDistance = Infinity;
    for (const creature of rebarMonsters) {
        if (!creature.parent) continue;
        nearestMonsterDistance = Math.min(nearestMonsterDistance,
            Math.hypot(creature.position.x - state.pos.x, creature.position.z - state.pos.z));
    }
    if (inMatch()) poolrooms.world.advance(paused() ? 0 : dt, Net.live ? Net.time : null, state.pos, !state.fall && !state.adminNoclip);
    const crouchIntent = !inGame() && !state.menuOpen && !state.doorCinematic && !state.fall && (!!state.keys['Space'] || state.crouchTouch);
    state.crouching = crouchIntent;
    state.crouchAmount += ((state.crouching ? 1 : 0) - state.crouchAmount) * (1 - Math.exp(-dt * 12));
    if (state.crouching && !state.crouchHintShown) {
        state.crouchHintShown = true;
        showToast('CROUCHED // QUIETER STEPS · LOW COVER');
    }
    const crouchPill = document.getElementById('pill-crouch');
    if (crouchPill) {
        const showCrouch = state.crouchAmount > .5;
        if (crouchPill.hidden === showCrouch) crouchPill.hidden = !showCrouch;
    }
    let walkWeight = 0, sprinting = false, moving = false;
    updateArms(dt);
    if (arms.root.visible) updateWristWatchDisplay(totalSecs, nearestMonsterDistance);
    if (state.watchInspect && nearestMonsterDistance < 11) speakPlayerLine('watch');

    const wasPushingDoor = !!state.doorCinematic;
    if (!paused()) moving = updateDoorCinematic(dt);
    if (state.fall && !paused()) (state.fall.down ? Rounds.fallen : state.fall.killed ? updateKilled : state.fall.grabbed != null ? updateGrab : state.fall.slide ? updateSlide : state.fall.drain ? updateDrag : state.fall.dive ? updateDive : state.fall.vault ? updateVault : state.fall.waking ? updateWaking : updateFall)(dt);
    else if (!paused() && !wasPushingDoor && !state.watchInspect) {
        // An open menu has let go of all keys.
        let forwardInput = state.moveJoy.y;
        let rightInput = state.moveJoy.x;

        if (state.keys['KeyW'] || state.keys['ArrowUp']) forwardInput -= 1;
        if (state.keys['KeyS'] || state.keys['ArrowDown']) forwardInput += 1;
        if (state.keys['KeyD'] || state.keys['ArrowRight']) rightInput += 1;
        if (state.keys['KeyA'] || state.keys['ArrowLeft']) rightInput -= 1;

        const mag = Math.hypot(forwardInput, rightInput);
        if (mag > 1) {
            forwardInput /= mag;
            rightInput /= mag;
        }

        const isSprint = !state.aiming && !!(state.keys['ShiftLeft'] || state.keys['ShiftRight']);
        const speed = (isSprint && state.crouchAmount < 0.25 ? CONFIG.sprintSpeed : CONFIG.walkSpeed) *
            (1 - state.crouchAmount * 0.55) * (1 - .4 * arms.state.aim) * (1 - .46 * waterDepth()) * Net.pace();

        const sinY = Math.sin(state.yaw);
        const cosY = Math.cos(state.yaw);

        const moveX = (-sinY * -forwardInput + cosY * rightInput) * speed;
        const moveZ = (-cosY * -forwardInput - sinY * rightInput) * speed;

        if (inPoolrooms()) carry(dt);
        const oldX = state.pos.x, oldZ = state.pos.z;
        state.pos.x += moveX * dt;
        state.pos.z += moveZ * dt;
        if (!inGame()) Net.elbow(dt);
        if (!state.adminNoclip) resolvePlayerCollisions(state.pos);
        updateFooting(dt);
        const depth = waterDepth();
        // The lens stays clear of the surface, even crouched or out of depth.
        const airborne = inGame() && !poolrooms.world.me.on && !poolrooms.world.wet;
        const eyeLine = inPoolrooms() && depth > 0
            ? Math.max(standHeight() - 0.62 * state.crouchAmount, poolrooms.world.level(state.pos.x, state.pos.z) + .3)
            : standHeight() - 0.62 * state.crouchAmount;

        const movingSpeed = Math.min(speed, Math.hypot(state.pos.x - oldX, state.pos.z - oldZ) / Math.max(dt,.001));
        const traveledStep = Math.hypot(state.pos.x - oldX, state.pos.z - oldZ);
        if (traveledStep > 0.0005) state.stats.distance += traveledStep;
        if (inPoolrooms() && !inGame()) wade(traveledStep, depth);

        sprinting = isSprint && movingSpeed > CONFIG.walkSpeed * 1.08;
        moving = mag > .1 || movingSpeed > .25;
        if (movingSpeed > 0.25 && !airborne) {
            walkWeight = Math.min(1,movingSpeed/CONFIG.sprintSpeed) * options.bob/100;
            motionRig.stride += dt*movingSpeed*.62*Math.PI;
            state.stepTimer += dt * movingSpeed * 0.62;
            state.pos.y = eyeLine + Math.sin(state.stepTimer * Math.PI * 2) * .024 * options.bob / 100 * (1 - state.crouchAmount * 0.45);
            if (state.stepTimer >= 1.0) {
                state.stepTimer -= 1.0;
                if (inPoolrooms() && !(inCourtyard() && depth <= 0) && !dryMatch()) soundEngine.playPoolStep(depth, sprinting);
                else soundEngine.playFootstep(sprinting);
                countStep();
                emitPlayerNoise(sprinting ? 9.5 : (state.crouching ? 1.5 : 3.2));
            }
        } else {
            soundEngine.footstepPending = false;
            state.pos.y += (eyeLine - state.pos.y) * (inGame() ? 1 : Math.min(1, dt * 10));
        }
        if (inGame()) state.pos.y -= course.dip;


    }

    updateExertion(dt,sprinting);
    updateBreathing(dt,sprinting,moving,nearestMonsterDistance);
    const rig = motionRig;
    rig.sprinting = sprinting;
    const targetWeight = state.zooming ? 0 : walkWeight;
    rig.weight += (targetWeight-rig.weight)*(1-Math.exp(-dt*10));
    rig.sway = Math.sin(rig.stride)*rig.weight;
    rig.roll = .009*rig.sway*(1-.8*arms.state.aim);
    // The view widens with the speed of a slide.
    const stretch = state.fall?.phase === 'ride' ? 1 + .010 * state.fall.speed * options.bob / 100 : 1;
    const targetFov = state.zooming ? CONFIG.zoomFov * options.fov / 68 :
        CONFIG.baseFov * stretch * (1 - (GUNS[arms.state.item]?.zoom ?? .14) * arms.state.aim);
    if (Math.abs(state.currentFov - targetFov) > 0.05) {
        state.currentFov += (targetFov - state.currentFov) * Math.min(1, dt * 11);
        camera.fov = state.currentFov;
        camera.updateProjectionMatrix();
    }
    // The arms share part of the aiming magnification, so hands and sights stay in proportion.
    const armFov = 68 - (GUNS[arms.state.item]?.lens ?? 6) * arms.state.aim;
    if (Math.abs(viewCamera.fov - armFov) > .01) {
        viewCamera.fov = armFov;
        viewCamera.updateProjectionMatrix();
    }
    if (inspectLight) {
        inspectLight.intensity = state.zooming ? 0.65 : 0;
    }

    updateCameraTransform();
    Net.update(dt);
    const pistolItem = state.inventory[state.selectedSlot];
    updatePistolLaser(arms.root.visible && arms.ready('pistol') && !pistolItem?.reloadUntil &&
        !state.zooming && !state.doorCinematic && !state.fall && !state.watchInspect && arms.state.sprint < .3);
    updateCrosshair();
    animateDischarge(dt);
    animateBulletFx(dt);
    animatePuffs(dt);
    updateAnomalyTVs(dt);
    updateInteraction(dt);
    updateTape(dt);
    updateArchivePlayback();
    updatePlayerDialogue();
    soundEngine.updateSpatialAudio(state.pos, state.yaw, state.pitch, gramophonePosition);
    if (gramophoneRecord) gramophoneRecord.rotation.y += dt * (Math.PI * 2 * 78 / 60);
    for (const creature of rebarMonsters) {
        if (!creature.parent) continue;
        if (paused()) continue;
        const data = creature.userData, p = creature.position;
        // Another player's game moves this one; here it is only shown.
        const mirrored = Net.mirrors(creature), prey = mirrored ? null : Net.prey(creature);
        if (!mirrored && p.distanceToSquared(prey ? prey.eye : state.pos)>42*42 && !data.moveSpeed &&
            !data.shockArcs.visible && !data.wasChasing) continue;
        const x0 = p.x, z0 = p.z, wasHigh = p.y > .18;
        const wasSeen = data.seesPlayer, wasHunting = data.wasChasing;
        const behavior = mirrored ? Net.steer(creature, dt) : Net.as(prey, () => updateMonsterHunt(creature, dt));
        const time = state.elapsedSeconds;
        if (!mirrored) Net.as(prey, () => updateEncounterDialogue(creature,wasHunting,wasSeen,behavior));
        const idleNearby = !mirrored && (behavior === 'idle' || behavior === 'roaming') && p.distanceToSquared(state.pos) < 19*19;
        if (idleNearby) {
            if (data.nextJointSound === undefined) data.nextJointSound = time + 1.4 + Math.random() * 2.6;
            if (time >= data.nextJointSound) {
                const idleKind = Math.random() < .72 ? 'idle' : 'creak';
                soundEngine.playRebarSound(creature, idleKind);
                data.nextJointSound = time + 3.6 + Math.random() * 4.4;
            }
        } else if (!mirrored && behavior === 'chasing' && data.seesPlayer) {
            if (data.nextChaseVoiceSound === undefined) data.nextChaseVoiceSound = time + 4 + Math.random() * 3;
            if (time >= data.nextChaseVoiceSound) {
                soundEngine.playRebarSound(creature, 'idle');
                data.nextChaseVoiceSound = time + 6.5 + Math.random() * 4;
            }
        }
        if (!wasHigh && p.y > .18) soundEngine.playRebarSound(creature,'jump');
        const travel = Math.hypot(p.x-x0,p.z-z0);
        // A hop once begun is finished, whatever the creature turns to next.
        const mode = data.mode = data.jumpProgress != null && behavior !== 'stunned' ? 'chasing' : behavior === 'chasing' && travel < .001 ? 'idle' : behavior;
        window.animateRebarMonsterModel(creature,dt,mode,data.moveSpeed);
        data.groundShade.position.y = .009 - p.y;
        data.groundShade.scale.set(1.35 + p.y*.55,1,1.05 + p.y*.55);
        if (behavior === 'chasing' || behavior === 'roaming' || wasHigh) {
            data.strideDistance += travel;
            const landed = wasHigh && p.y <= .18;
            if (landed || (p.y < .08 && data.strideDistance >= (behavior === 'roaming' ? .86 : 2.08))) {
                data.strideDistance = 0;
                data.leftStep = !data.leftStep;
                soundEngine.playRebarSound(creature,landed ? 'land' : 'step', landed ? 0 : Number(data.leftStep));
            }
        }
        if (behavior === 'stunned') {
            const down = Math.min(1, Math.max(0, ((data.downUntil || 0) - time) * 2, 0)) *
                Math.min(1, Math.max(0, (time - (data.downAt || 0)) * 4));
            data.torso.rotation.x = .38 + .07*Math.sin(data.phase*63) + .95*down;
            data.torso.position.y -= .34*down;
            data.head.rotation.z = .35*Math.sin(data.phase*45);
            data.armL.rotation.x = -.95 + .22*Math.cos(data.phase*39);
            data.armR.rotation.x = -.95 - .22*Math.cos(data.phase*39);
        }
        updateMonsterShockVisual(creature, behavior, dt);
        const caught = prey ? prey.eye : state.pos;
        if (!mirrored && behavior === 'chasing' && data.seesPlayer &&
            Math.hypot(creature.position.x - caught.x, creature.position.z - caught.z) < 1.25) {
            if (prey) Net.bite(prey, 20); else damagePlayer(20);
        }
    }
    if (!state.menuOpen && state.lostContactAt && state.elapsedSeconds >= state.lostContactAt &&
        (playerDialogue.heard.has('lost-contact') || state.elapsedSeconds > state.lostContactAt+5 ||
            (!rebarMonsters.some(monster => monster.userData.wasChasing) && speakPlayerLine('lost-contact')))) {
        state.lostContactAt = 0;
    }
    soundEngine.updateRebarSoundPositions();
    updateHoles(dt);
    // The maze is out of sight on the way down; build again after landing.
    if (inPoolrooms()) {
        // Behind the black screen the halls can take most of each frame to build.
        const { slide, phase } = state.fall || {};
        poolrooms.world.update(dt, slide?.tube && phase !== 'surface' ? slide.hall : state.pos, phase === 'cut' || phase === 'dark' ? 24 : phase === 'ride' ? 7 : 3,
            state.fall || paused() || state.adminNoclip || poolrooms.monster.item ? null : camera);
        updateDrains(dt);
        Net.watchPlace(dt);
        updateAttractions(dt);
        updateMood(dt);
        if (!state.fall && !paused()) poolrooms.world.watch(dt, camera);
        soundEngine.updateDrips();
    } else if (state.fall?.phase !== 'drop') {
        enqueueVisibleChunks();
        processChunkQueue();
    }
    // Refresh moving silhouettes at a bounded rate when they are close.
    if (renderer.shadowMap.enabled && !paused() &&
        (nearestMonsterDistance < 9 || state.doorCinematic) &&
        Math.floor(state.elapsedSeconds*9) !== Math.floor((state.elapsedSeconds-dt)*9)) {
        renderer.shadowMap.needsUpdate = true;
    }
    updateShadowFocus();
    const lodDx = state.pos.x - lastLodCameraX;
    const lodDz = state.pos.z - lastLodCameraZ;
    if (lodDx * lodDx + lodDz * lodDz > 0.16) {
        for (let i = 0; i < lodObjects.length; i++) {
            lodObjects[i].update(camera);
        }
        lastLodCameraX = state.pos.x;
        lastLodCameraZ = state.pos.z;
    }

    // A single moving fill keeps props lit without adding lights per chunk.
    ceilingBounce.position.set(state.pos.x, CONFIG.wallHeight - .18, state.pos.z);
    const poolX = Math.cos(state.pos.x * Math.PI * 2 / 3.6);
    ceilingBounce.intensity = inPoolrooms() ? 0 : 1.35 + .48 * poolX;
    let maxBuzz = 0;
    if (state.flickerLights.length > 0) {
        const beat = Net.time, fWave = Math.sin(beat * 34.0) * Math.cos(beat * 19.3);
        const flickerMul = fWave <= .65 || options.flicker === 'OFF' ? 1 : options.flicker === 'REDUCED' ? .82 : .28;
        if (materials.flickerLight) {
            materials.flickerLight.emissiveIntensity = 2.05 * flickerMul;
        }
        for (let i = 0; i < state.flickerLights.length; i++) {
            const fl = state.flickerLights[i];

            const dist = state.pos.distanceTo(fl.pos);
            if (dist < 9.0) {
                maxBuzz = Math.max(maxBuzz, (1 - dist / 9.0) * (flickerMul < 0.5 ? 1.0 : 0.35));
            }
        }
    }
    soundEngine.setFlickerBuzz(maxBuzz);

    updateCRTGlitches(dt, state.elapsedSeconds);
    if (crtPass) {
        crtPass.uniforms.time.value = state.elapsedSeconds;
    }

    poolrooms.court?.torch(state.flashlightOn);
    // Nothing of the picture shows through the cut tape. A frame now and then is enough to
    // have the next place ready, and the time goes into building it.
    updateRun(paused() ? 0 : dt);
    if (Menu.covered) return;
    run.frames++;
    const cover = tapeCut.screen.dataset.mode;
    tapeCut.frames = cover && cover !== 'clear' ? (tapeCut.frames || 0) + 1 : 0;
    if (tapeCut.frames % 6) return;
    if (inPoolrooms()) poolrooms.world.reflect(renderer, scene, camera);
    const { density } = scene.fog;
    scene.fog.density = density * options.haze / 100;
    try {
        if (state.crtEnabled && composer) {
            composer.render();
        } else {
            renderWithoutCRT();
        }
    } catch (e) {
        composer = null;
        renderWithoutCRT();
    }
    scene.fog.density = density;
    if (run.snap) takePicture();
}

// Called by the menu when everything has been loaded.
function startGame() {
    return new Promise((done, failed) => prepareGltfPistol(() => {
        try {
            initScene();
            applyOptions = applyCameraOptions;
            applyCameraOptions();
            setupEvents();
            setupAdminPanel();
            loadAdminUnlock();
            startAdminCodeListener();
            syncUIState();
            run.first = Net.here;
            lastFrameTime = performance.now();
            requestAnimationFrame(animate);
            Net.begin();
            done();
        } catch (err) { failed(err); }
    }));
}
