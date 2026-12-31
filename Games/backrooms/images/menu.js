// The menu. It is all there is at first: the scenes behind it, the settings and the list of saves.
// The game is fetched when MAIN GAME or GAMES is chosen, and starts when one of them is begun.
const Menu = (() => {
  'use strict';
  const VERSION = new URL(document.currentScript.src).search;   // see the end of the page
  const CDN = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';
  // In this order, because each builds on those before it.
  const SCRIPTS = [
    ...['shaders/CopyShader', 'postprocessing/EffectComposer', 'postprocessing/RenderPass', 'postprocessing/ShaderPass', 'loaders/GLTFLoader'].map(name => CDN + name + '.js'),
    ...['footstep_buffers', 'level_zero_tapes', 'rebar_recordings', 'effects'].map(name => 'sounds/' + name + '.js'),
    ...['wall_art', 'taser_model', 'pistol_model', 'pistol_glb_data', 'room_furnishings', 'pistol_viewmodel', 'pistol_parts', 'gun_kit', 'm4a1', 'shotgun', 'field_arms', 'floor_hole', 'pool_slide', 'drain_monster',
      'water_park', 'pool_halls', 'great_halls', 'pool_props', 'poolrooms', 'courtyard_rooms', 'courtyard', 'still_water', 'zombie', 'zombies', 'ragdoll', 'player_avatar', 'room', 'relay', 'direct', 'multiplayer', 'zombies_mode', 'game'].map(name => 'images/' + name + '.js')
  ];
  const $ = id => document.getElementById(id), body = document.body, PAGES = ['main', 'saves', 'games', 'settings'];
  // ready: the game has been loaded. started: something of it has been begun. busy: about to begin.
  let page = 'main', from = 'main', ready = false, started = false, busy = false, scenes = null, loading = null, loaded = 0, trouble = '';
  let saves = Saves.all(), chosen = -1, note = '', ask = null;

  // ------------------------------------------------------------ scenes
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function openScenes() {
    try {
      scenes = MenuScenes.start($('menu-scenes'), () => {
        const crt = options.crt === 'ON' ? 1 : 0;
        return { bob: still.matches ? .15 : options.bob / 100, calm: still.matches || options.flicker !== 'ON', grain: options.grain / 100, fringe: crt * options.fringe / 100, curve: crt * options.curve / 100, fps: options.fps, scale: options.scale / 100 };
      }, name => { $('scene-name').textContent = name; });
    } catch (error) {
      console.warn('The scenes of the menu cannot be shown: ' + error.message);
      $('menu-scenes').hidden = true;
    }
  }
  function closeScenes() {
    scenes?.stop();
    scenes = null;
    $('menu-scenes').hidden = $('scene-name').hidden = true;
  }

  // ------------------------------------------------------------ loading
  function script(address) {
    return new Promise((done, failed) => {
      const tag = document.createElement('script');
      tag.src = address.startsWith('https:') ? address : address + VERSION;
      tag.async = false;
      tag.onload = () => { loaded++; sync(); done(); };
      tag.onerror = () => failed(new Error(address.split('/').pop() + ' COULD NOT BE LOADED'));
      document.head.append(tag);
    });
  }
  function load() {
    return loading ||= (async () => {
      try {
        if (typeof THREE === 'undefined') throw new Error('THREE.JS COULD NOT BE LOADED');
        await Promise.all(SCRIPTS.map(script));
        await startGame();
        ready = true;
      } catch (error) {
        console.error('The game did not load:', error);
        trouble = (error.message || 'THE GAME DID NOT LOAD').toUpperCase() + '. CHECK THE CONNECTION AND RELOAD THE PAGE.';
        throw error;
      } finally { sync(); }
    })();
  }
  const hour = when => new Date(when).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).toUpperCase();
  const portion = () => Math.min(99, Math.round(loaded / SCRIPTS.length * 100));
  const frame = () => new Promise(done => requestAnimationFrame(() => setTimeout(done, 0)));

  // Loads what is missing, lets build() make the place, and uncovers it once it stands.
  async function begin(build, mouse) {
    if (busy) return;
    busy = true;
    ask = null;
    body.classList.add('loading');
    scenes?.hold(true);
    sync();
    try {
      await load();
      await frame();
      await frame();
      build();
      run.frames = 0;
      const last = performance.now() + 15000;
      do await frame(); while (!runSettled() && performance.now() < last);
    } catch (error) {
      if (ready) { console.error(error); note = 'THIS GAME COULD NOT BE STARTED'; }
      busy = false;
      body.classList.remove('loading');
      scenes?.hold(false);
      sync();
      return;
    }
    busy = false;
    body.classList.remove('loading');
    enter(mouse);
  }
  function enter(mouse) {
    started = course.started = true;
    body.classList.remove('no-game');
    if (scenes) closeScenes();
    setMenuOpen(false, mouse);
    soundEngine.init();
    soundEngine.playClick();
    soundEngine.startGramophone();
  }

  // ------------------------------------------------------------ pages
  function show(name) {
    page = name;
    for (const one of PAGES) $('menu-' + one).classList.toggle('hidden', one !== name);
    if (name === 'saves') { saves = Saves.all(); if (chosen < 0 || !saves[chosen]) chosen = latest(); }
    if (name !== 'saves') { ask = null; note = ''; }
    $('scene-name').hidden = name !== 'main' || !scenes;
    // The players are listed where a game is chosen, and beside the menu of the one being played.
    if (name === 'saves' || name === 'main' && started) $('menu-' + name).append($('lobby'));
    sync();
  }
  const latest = () => saves.reduce((best, save, i) => save && (best < 0 || save.saved > saves[best].saved) ? i : best, -1);

  function sync() {
    const own = ready ? Net.choice : 'own', side = started && inMatch(), used = saves.some(Boolean), picked = saves[chosen];
    $('enter-btn').textContent = started ? 'RESUME' : 'MAIN GAME';
    $('main-btn').hidden = !side;
    $('quit-btn').hidden = !started;
    $('quit-btn').textContent = started && run.slot >= 0 ? 'SAVE AND QUIT' : 'MAIN MENU';
    $('save-line').hidden = !started || side;
    $('save-line').textContent = !started ? '' : run.slot < 0 ? 'THIS GAME IS NOT BEING SAVED' : 'SLOT ' + (run.slot + 1) + (run.saved > 0 ? ' // SAVED ' + hour(run.saved) : '');

    // Choosing a game: one's own, or the one the others are playing.
    $('continue-btn').hidden = own !== 'own' || !used;
    for (const id of ['new-btn', 'import-btn', 'export-btn']) { $(id).hidden = own !== 'own'; $(id).disabled = busy || !!ask; }
    $('continue-btn').disabled = busy || !!ask || !picked || !!trouble;
    if (trouble) $('new-btn').disabled = true;
    if (!picked) $('export-btn').disabled = true;
    $('join-btn').hidden = own === 'own';
    $('join-btn').disabled = busy || own !== 'join';
    $('save-slots').hidden = own !== 'own';
    drawSlots();
    $('save-note').textContent = trouble || (busy ? ready ? 'STARTING…' : 'LOADING ' + portion() + '%' : ask ? ask.text : own === 'wait' ? 'WAITING FOR ' + (Net.hostName || 'THE HOST') + ' TO START' : note || (ready ? '' : loading ? 'LOADING ' + portion() + '%' : ''));
    $('save-ask').hidden = !ask;
    if (ask) $('save-yes').textContent = ask.yes;

    $('game-start').disabled = $('zombie-start').disabled = busy || !ready;
    if (!ready || busy) $('game-start').textContent = $('zombie-start').textContent = trouble ? 'NOT AVAILABLE' : busy ? 'STARTING…' : 'LOADING ' + portion() + '%';
    else if (page === 'games') showGames();
    $('game-trouble').hidden = !trouble;
    $('game-trouble').textContent = trouble;
  }

  let drawn = '';
  function drawSlots() {
    const text = JSON.stringify([busy, !!ask, chosen, saves.map(save => save && [save.id, save.saved])]);
    if (text === drawn) return;
    drawn = text;
    const focus = document.activeElement?.id, part = (tag, name, content) => Object.assign(document.createElement(tag), { className: name, textContent: content });
    $('save-slots').replaceChildren(...saves.map((save, i) => {
      const item = document.createElement('li'), card = part('button', 'save-card', ''), view = part('span', 'save-view', save && save.picture ? '' : save ? 'NO PICTURE' : 'EMPTY');
      Object.assign(card, { type: 'button', id: 'save-card-' + (i + 1), disabled: busy });
      card.setAttribute('aria-pressed', i === chosen);
      if (save?.picture) view.append(Object.assign(new Image(), { src: save.picture, alt: '' }));
      card.append(view, part('span', 'save-name', 'SLOT ' + (i + 1) + (save ? '  ' + Saves.place(save) : '')));
      if (save) {
        const when = new Date(save.saved);
        card.append(part('span', 'save-line', Saves.clock(save.seconds) + ' PLAYED // HEALTH ' + Math.ceil(save.health)), part('span', 'save-line', when.toLocaleDateString() + ' ' + hour(when)));
      }
      card.addEventListener('click', () => pick(i));
      item.append(card);
      if (save) {
        const remove = part('button', 'save-delete', 'DELETE');
        Object.assign(remove, { type: 'button', disabled: busy, id: 'save-delete-' + (i + 1) });
        remove.setAttribute('aria-label', 'Delete slot ' + (i + 1));
        remove.addEventListener('click', () => { chosen = i; ask = { kind: 'delete', text: 'DELETE SLOT ' + (i + 1) + '? THIS CANNOT BE UNDONE.', yes: 'DELETE', run: () => { Saves.remove(i); note = 'SLOT ' + (i + 1) + ' DELETED'; chosen = -1; show('saves'); } }; sync(); $('save-no').focus(); });
        item.append(remove);
      }
      return item;
    }));
    if (focus) $(focus)?.focus();
  }
  function pick(slot) {
    chosen = slot;
    note = '';
    if (ask?.again) ask.again(); else ask = null;
    sync();
  }

  // Where something new goes: the empty slot that has been picked, or the first empty one. With all
  // three in use the picked one makes room, once that has been confirmed.
  function place(what, then) {
    const free = chosen >= 0 && !saves[chosen] ? chosen : saves.findIndex(save => !save);
    if (free >= 0) { ask = null; then(free); return; }
    if (chosen < 0) chosen = latest();
    const slot = chosen;
    ask = {
      kind: 'replace', yes: 'REPLACE SLOT ' + (slot + 1), again: () => place(what, then), run: () => then(slot),
      text: 'ALL THREE SLOTS ARE IN USE. ' + what + ' REPLACES SLOT ' + (slot + 1) + ', ' + Saves.place(saves[slot]) + '. OR PICK ANOTHER SLOT.'
    };
    sync();
  }

  // ------------------------------------------------------------ buttons
  const click = () => { if (ready) { soundEngine.init(); soundEngine.playClick(); } };
  const on = (id, act) => $(id).addEventListener('click', event => { click(); act(event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents); });

  function setUp() {
    body.classList.toggle('crt-active', options.crt === 'ON');
    setupCameraOptions();
    openScenes();

    // Capture is asked for in the click itself, before the sound starts.
    $('enter-btn').addEventListener('click', event => {
      if (started) enter(event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents);
      else { click(); show('saves'); load().catch(() => {}); }
    });
    on('games-btn', () => { $('game-result').hidden = true; show('games'); load().catch(() => {}); });
    on('settings-open-btn', () => show('settings'));
    for (const id of ['saves-back-btn', 'games-back-btn', 'settings-back-btn']) on(id, () => { if (!busy) show('main'); });
    on('quit-btn', () => { saveRun(); location.reload(); });
    on('main-btn', mouse => {
      // Without a run that was set aside there is one to be chosen first.
      if (run.slot < 0 && Net.choice === 'own') { show('saves'); return; }
      returnToMain();
      enter(mouse);
    });
    const play = (id, restart) => on(id, mouse => {
      if (!started) begin(restart, mouse);
      // The menu closes first: with it the player joins the others, and moves them along.
      else { enter(mouse); restart(); }
    });
    play('game-start', () => restartGame(StillWater.seedOf(...chosenGame())));
    play('zombie-start', () => restartZombies(Zombies.seedOf(chosenMap())));

    on('continue-btn', mouse => { const slot = chosen, save = Saves.read(slot); if (save) begin(() => beginRun(slot, save), mouse); });
    on('new-btn', mouse => { note = ''; place('A NEW GAME', slot => begin(() => beginRun(slot, null), mouse)); });
    on('join-btn', mouse => begin(() => {}, mouse));
    on('export-btn', () => { const name = Saves.toFile(chosen); note = name ? 'EXPORTED AS ' + name.toUpperCase() : 'THIS SLOT CANNOT BE READ'; sync(); });
    on('import-btn', () => $('import-file').click());
    $('import-file').addEventListener('change', async event => {
      const [file] = event.target.files;
      event.target.value = '';
      if (!file) return;
      try {
        const save = await Saves.fromFile(file);
        place('THE IMPORTED GAME', slot => {
          note = Saves.write(slot, save) ? 'IMPORTED INTO SLOT ' + (slot + 1) : 'THE BROWSER HAS NO ROOM FOR THIS SAVE';
          chosen = slot;
          show('saves');
        });
      } catch (error) { ask = null; note = error.message; sync(); }
    });
    on('save-yes', () => { const { run: act } = ask; ask = null; act(); sync(); });
    on('save-no', () => { ask = null; sync(); });
    // Saves made in another window appear here as well.
    addEventListener('storage', () => { if (page === 'saves' && !busy) { saves = Saves.all(); sync(); } });
    addEventListener('keydown', event => { if (event.key === 'Escape' && !started && !busy && page !== 'main') show('main'); });
    show('main');
  }

  setUp();
  return {
    show, sync, load,
    // The scenes still hide the game: it need not be drawn.
    get covered() { return !started && !busy; },
    get ready() { return ready; }, get started() { return started; }, get busy() { return busy; }, get scenes() { return scenes; }, get page() { return page; }
  };
})();
