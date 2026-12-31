'use strict';
// The options of the camera and the picture. They are read before the game is loaded, because the
// menu shows them and its scenes follow them.

// Pixel count scales with the square of this value. Cap the internal
// render size to keep full-screen filtering and dense scenes responsive.
const optionSpecs = [
    ['scale','RESOLUTION',80,50,125,5,'%'],
    ['fps','FRAME LIMIT',60,[30,45,60,90,120]],
    ['shadows','SHADOWS','SOFT',['OFF','SOFT','FINE']],
    ['exposure','EXPOSURE',108,70,145,1,'%'],
    ['grain','TAPE GRAIN',25,0,100,5,'%'],
    ['flicker','LIGHT FLICKER','ON',['ON','REDUCED','OFF']],
    ['fov','FIELD OF VIEW',68,55,95,1,'°'],
    ['look','LOOK SPEED',100,25,200,5,'%'],
    ['bob','HEAD BOB',75,0,100,5,'%'],
    ['volume','GAME VOLUME',100,5,100,5,'%'],
    ['water','WATER VOLUME',45,0,100,5,'%']
];
// Shown in the admin panel only. 100% is the look of the tape as it was made.
const pictureSpecs = [
    ['crt','CRT FILTER','ON',['ON','OFF']],
    ['scan','SCANLINES',100,0,300,10,'%'],
    ['curve','SCREEN CURVE',100,0,300,10,'%'],
    ['fringe','COLOR FRINGE',100,0,400,10,'%'],
    ['edges','DARK EDGES',100,0,300,10,'%'],
    ['snow','TRACKING NOISE',100,0,400,10,'%'],
    ['glitch','GLITCHES',100,0,200,10,'%'],
    ['pixel','PIXEL SIZE',1,1,8,1,'x'],
    ['contrast','CONTRAST',100,50,180,5,'%'],
    ['color','COLOR',100,0,200,5,'%'],
    ['haze','FOG',100,0,250,10,'%']
];
const picturePresets = {
    'STANDARD': {},
    'CLEAN': { crt: 'OFF', grain: 0, flicker: 'REDUCED' },
    'WORN TAPE': { scan: 200, curve: 160, fringe: 260, edges: 180, snow: 300, glitch: 200, color: 70, contrast: 110, grain: 80 },
    'BLACK AND WHITE': { fringe: 0, color: 0, contrast: 120, grain: 60, edges: 160 }
};
const preferenceKey = 'level0.camera.v1';
const options = {};
let savedOptions;
try { savedOptions = JSON.parse(localStorage.getItem(preferenceKey)); } catch {}
for (const [key,,fallback,min,max] of [...optionSpecs, ...pictureSpecs]) {
    const value = savedOptions?.[key];
    const valid = Array.isArray(min) ? min.includes(value) : Number.isFinite(value) && value >= min && value <= max;
    options[key] = valid ? value : fallback;
}
// Set by the game once there is a picture to apply them to.
let applyOptions = null;
function optionsChanged() {
    try { localStorage.setItem(preferenceKey, JSON.stringify(options)); } catch {}
    applyOptions?.();
}

let refreshOptionRows = () => {};
function setupCameraOptions() {
    const refresh = [], crtOnly = [];
    const addRow = (panel, [key,title,fallback,min,max,step,unit]) => {
        const row = document.createElement('label');
        row.textContent = title;
        const choice = Array.isArray(min);
        const input = document.createElement(choice ? 'select' : 'input');
        const output = document.createElement('output');
        input.setAttribute('aria-label', title);
        if (choice) {
            for (const item of min) input.add(new Option(item + (key === 'fps' ? ' FPS' : ''), item));
        } else Object.assign(input, {type:'range', min, max, step});
        row.append(input);
        if (!choice) row.append(output);
        panel.append(row);
        const sync = () => {
            input.value = options[key];
            if (!choice) output.value = options[key] + unit;
        };
        refresh.push(sync);
        sync();
        input.addEventListener('input', () => {
            options[key] = typeof fallback === 'number' ? Number(input.value) : input.value;
            if (key !== 'scale') optionsChanged();
            refreshOptionRows();
        });
        if (key === 'scale') input.addEventListener('change', optionsChanged);
        return row;
    };
    refreshOptionRows = () => {
        refresh.forEach(sync => sync());
        crtOnly.forEach(row => row.classList.toggle('idle', options.crt !== 'ON'));
    };
    const row = key => [...optionSpecs, ...pictureSpecs].find(spec => spec[0] === key);
    optionSpecs.forEach(spec => addRow(document.getElementById('camera-controls'), spec));
    for (const [id, keys] of [
        ['admin-crt-options', ['crt', 'scan', 'curve', 'fringe', 'edges', 'snow', 'glitch', 'grain', 'pixel']],
        ['admin-picture-options', ['exposure', 'contrast', 'color', 'haze', 'fov', 'flicker']],
        ['admin-performance-options', ['scale', 'shadows', 'fps']]
    ]) for (const key of keys) {
        const label = addRow(document.getElementById(id), row(key));
        if (id === 'admin-crt-options' && key !== 'crt') crtOnly.push(label);
    }
    const tabSpecs = [...pictureSpecs, ...['exposure', 'grain', 'flicker', 'fov'].map(row)];
    for (const [name, values] of Object.entries(picturePresets)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'admin-btn';
        button.textContent = name;
        button.addEventListener('click', event => {
            event.stopPropagation();
            button.blur();
            for (const [key,,fallback] of tabSpecs) options[key] = values[key] ?? fallback;
            optionsChanged();
            refreshOptionRows();
        });
        document.getElementById('admin-presets').append(button);
    }
    document.getElementById('reset-options').onclick = () => {
        for (const [key,,fallback] of optionSpecs) options[key] = fallback;
        optionsChanged();
        refreshOptionRows();
    };
    refreshOptionRows();
}
