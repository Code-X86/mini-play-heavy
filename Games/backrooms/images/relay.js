// The way round for a room code when two browsers cannot reach each other directly: a public MQTT
// service that anybody may use without an account. It lets ten messages a second through for each
// connection and drops the rest without a word, so everything is gathered into parcels, and the
// parcels are numbered: whoever misses one asks for it again. All of it is encrypted with a key made
// from the room code; the service sees only the size and the time of the parcels.
const Relay = (() => {
  'use strict';
  const SERVICE = 'wss://broker.emqx.io:8084/mqtt';
  const GAP = 125, BEAT = 2000, ASK = 450;           // ms between parcels, signs of life, repeated questions
  const LARGEST = 90000, KEPT = 400, PART = 15000;   // characters in a parcel, parcels kept for repeating, characters in a part
  // ms without a sign of life. A slow computer can stand still for 20 seconds while a game begins, and
  // browsers slow down hidden pages. Whoever closes the page is reported at once by the service.
  const QUIET = 45000, QUIET_HIDDEN = 130000;
  const possible = typeof WebSocket === 'function' && !!(globalThis.crypto && crypto.subtle);
  const bytes = new TextEncoder(), letters = new TextDecoder();
  const name = () => [...crypto.getRandomValues(new Uint8Array(6))].map(v => v.toString(16).padStart(2, '0')).join('');

  // Making the key is slow on purpose, against guessing. A busy computer can need a second or
  // more for it, so it is begun early with prepare() and made once for each code.
  let made = { code: '', secret: null };
  function prepare(code) {
    if (made.code !== code) {
      const secret = secrets(code), mine = made = { code, secret };
      secret.catch(() => { if (made === mine) made = { code: '', secret: null }; });
    }
    return made.secret;
  }
  async function secrets(code) {
    const from = await crypto.subtle.importKey('raw', bytes.encode(code), 'PBKDF2', false, ['deriveBits']);
    // 256 bits are one round of the work; asking for more would double it. 50000 take a laptop about a second.
    const root = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes.encode('backrooms-level0'), iterations: 50000 }, from, 256);
    const part = async use => new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...new Uint8Array(root), ...bytes.encode(use)])));
    const topic = (await part('topic')).slice(0, 16);
    return { key: await crypto.subtle.importKey('raw', await part('key'), 'AES-GCM', false, ['encrypt', 'decrypt']), topic: 'br1/' + [...topic].map(v => v.toString(16).padStart(2, '0')).join('') };
  }

  // ---------------------------------------------------------------- MQTT 3.1.1, as much as is needed
  const word = text => { const b = bytes.encode(text); return [b.length >> 8, b.length & 255, ...b]; };
  function packet(kind, ...pieces) {
    let size = pieces.reduce((sum, piece) => sum + piece.length, 0);
    const head = [kind];
    do { let digit = size % 128; size = Math.floor(size / 128); if (size) digit |= 128; head.push(digit); } while (size);
    const all = new Uint8Array(head.length + pieces.reduce((sum, piece) => sum + piece.length, 0));
    let at = 0;
    for (const piece of [head, ...pieces]) { all.set(piece, at); at += piece.length; }
    return all;
  }

  // One connection. inbox, outbox: '/up' to the host, '/down' from the host. last: what the others
  // are told when it breaks. on: open(), hear(message), gone().
  function connect(code, inbox, outbox, last, on) {
    let socket = null, over = false, late = 0, key = null, topic = '', sending = Promise.resolve(), hearing = Promise.resolve(), waiting = new Uint8Array(0);
    const end = () => { if (over) return; over = true; clearTimeout(late); try { socket?.close(); } catch (e) { /* closed already */ } on.gone(); };
    async function seal(message) {
      const iv = crypto.getRandomValues(new Uint8Array(12)), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes.encode(JSON.stringify(message))));
      const all = new Uint8Array(12 + body.length);
      all.set(iv);
      all.set(body, 12);
      return all;
    }
    async function unseal(data) {
      let message;
      try { message = JSON.parse(letters.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12)))); } catch (e) { return; }
      if (!over && message && typeof message === 'object') on.hear(message);
    }
    function read(data) {
      const all = new Uint8Array(waiting.length + data.length);
      all.set(waiting);
      all.set(data, waiting.length);
      waiting = all;
      for (;;) {
        let at = 1, size = 0, factor = 1, digit;
        do { if (at >= waiting.length || at > 4) return; digit = waiting[at++]; size += (digit & 127) * factor; factor *= 128; } while (digit & 128);
        if (waiting.length < at + size) return;
        const kind = waiting[0] >> 4, body = waiting.slice(at, at + size);
        waiting = waiting.slice(at + size);
        if (kind === 2) { if (body[1]) { end(); return; } socket.send(packet(0x82, [0, 1], word(topic + inbox), [0])); }
        else if (kind === 9) { clearTimeout(late); on.open(); }
        else if (kind === 3) { const text = body.subarray(2 + (body[0] << 8 | body[1])); hearing = hearing.then(() => unseal(text)); }
      }
    }
    (async () => {
      ({ key, topic } = await prepare(code));
      const will = await seal(last);
      if (over) return;
      late = setTimeout(end, 12000);
      socket = new WebSocket(SERVICE, 'mqtt');
      socket.binaryType = 'arraybuffer';
      socket.onopen = () => socket.send(packet(0x10, word('MQTT'), [4, 6, 0, 120], word('br0' + name()), word(topic + outbox), [will.length >> 8, will.length & 255], will));
      socket.onmessage = event => read(new Uint8Array(event.data));
      socket.onclose = end;
    })().catch(end);
    return {
      post(message) { sending = sending.then(async () => { const body = await seal(message); if (socket?.readyState === 1) socket.send(packet(0x30, word(topic + outbox), body)); }).catch(end); },
      // The farewell goes out first.
      close(farewell) {
        if (over) return;
        over = true;
        clearTimeout(late);
        if (farewell && key && socket?.readyState === 1) this.post(farewell);
        sending.finally(() => { try { socket?.close(); } catch (e) { /* closed already */ } });
      }
    };
  }

  // ---------------------------------------------------------------- parcels
  // Speaks with one numbered series of parcels: d: [{ s: number, e: entries, w: those for whom the
  // series begins here }], l: the last number so far, q: [from, to] wanted again, n: notes, h: hidden page.
  function speaker(line, extra) {
    let entries = [], weight = 0, begins = [], notes = {}, noted = false, wanted = null, count = 0, past = -1e9, timer = 0;
    const kept = [], again = new Set();
    function flush(force) {
      const now = performance.now();
      if (!force && !entries.length && !begins.length && !again.size && !noted && !wanted) return;
      if (now - past < GAP) { timer ||= setTimeout(() => { timer = 0; flush(force); }, GAP - (now - past)); return; }
      past = now;
      const message = { ...extra, d: [] };
      let room = LARGEST;
      for (const number of [...again].sort((a, b) => a - b)) {
        const old = kept.find(one => one.s === number);
        again.delete(number);
        if (!old) continue;
        message.d.push(old);
        if ((room -= old.size) <= 0) break;
      }
      if ((entries.length || begins.length) && room > 0) {
        const next = { s: ++count, e: [], size: 0 };
        if (begins.length) { next.w = begins; begins = []; }
        while (entries.length && next.size < room) { const entry = entries.shift(); next.size += entry[1].length; weight -= entry[1].length; next.e.push(entry); }
        kept.push(next);
        if (kept.length > KEPT) kept.shift();
        message.d.push(next);
      }
      message.l = count;
      if (wanted) { message.q = wanted; wanted = null; }
      if (noted) { message.n = notes; notes = {}; noted = false; }
      if (document.hidden) message.h = 1;
      line.post(message);
      if (entries.length || again.size) flush();
    }
    return {
      say(to, text, spare) {
        if (spare && weight > 200000) return;
        const before = entries[entries.length - 1];
        if (to && before && before[1] === text) { before[0].push(to); return; }
        entries.push([to ? [to] : 0, text]);
        weight += text.length;
        flush();
      },
      begin(who) { begins.push(who); flush(); },
      note(who, what) { notes[who] = what; noted = true; flush(); },
      want(from, to) { wanted = [from, to]; flush(); },
      // Whether everything asked for is still there.
      repeat([from, to]) {
        if (!(from >= 1 && to >= from) || !kept.length || from < kept[0].s) return false;
        for (let s = from; s <= Math.min(to, count); s++) again.add(s);
        flush();
        return true;
      },
      beat() { if (performance.now() - past > BEAT) flush(true); else flush(); },
      stop() { clearTimeout(timer); timer = -1; }
    };
  }
  // Puts the parcels of one speaker back in order and asks for what is missing.
  function listener(deliver, want) {
    let next = 1, asked = -1e9;
    const early = new Map();
    return {
      from(number) { next = number; early.clear(); },
      take(message) {
        for (const one of Array.isArray(message.d) ? message.d : []) if (one && one.s >= next && one.s < next + 2 * KEPT) early.set(one.s, one);
        while (early.has(next)) { const one = early.get(next); early.delete(next++); deliver(one); }
        if (!(message.l >= next)) return;
        const now = performance.now();
        if (now - asked < ASK) return;
        asked = now;
        want(next, early.size ? Math.min(...early.keys()) - 1 : message.l);
      }
    };
  }
  const patience = hidden => hidden ? QUIET_HIDDEN : QUIET;
  // Long texts go in parts: '+' more to come, '.' the last one.
  function split(text, send) {
    if (text.length <= PART) { send(text); return; }
    for (let i = 0; i < text.length; i += PART) send((i + PART < text.length ? '+' : '.') + text.slice(i, i + PART));
  }
  function joiner(onText) {
    let parts = '';
    return part => {
      if (part[0] !== '+' && part[0] !== '.') { onText(part); return; }
      parts += part.slice(1);
      if (parts.length > 4 * Room.LONGEST) parts = '';
      if (part[0] === '.') { const text = parts; parts = ''; onText(text); }
    };
  }

  // ---------------------------------------------------------------- the two ends
  // For the host: makes the room findable. join(link) lets somebody in and returns the player or
  // null, hear(player, text), leave(player), reachable(yes).
  function host(code, { join, hear, leave, reachable }) {
    const guests = new Map();
    let line = null, voice = null, over = false, again = 0;
    function dismiss(id) {
      const guest = guests.get(id);
      if (!guest) return;
      guests.delete(id);
      if (guest.p) leave(guest.p);
    }
    function admit(id) {
      dismiss(id);
      const guest = { p: null, heard: performance.now(), hidden: false };
      const link = { send: (text, spare) => { if (guests.get(id) === guest) split(text, part => voice.say(id, part, spare)); }, close: () => { voice.note(id, 'again'); dismiss(id); } };
      const take = joiner(text => { if (guest.p) hear(guest.p, text); });
      guest.listen = listener(one => { for (const entry of one.e || []) take(String(entry[1])); }, (from, to) => voice.note(id, [from, to]));
      guests.set(id, guest);
      voice.begin(id);
      guest.p = join(link);
      if (!guest.p) { guests.delete(id); voice.note(id, 'full'); }
    }
    function open() {
      again = 0;
      const mine = connect(code, '/up', '/down', { x: 1 }, {
        open() { reachable(true); },
        hear(m) {
          const id = m.g;
          if (typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id)) return;
          if (m.x) { dismiss(id); return; }
          if (m.hi) { if (!(guests.get(id)?.heard > performance.now() - 1500)) admit(id); return; }
          const guest = guests.get(id);
          if (!guest) { voice.note(id, 'again'); return; }
          guest.heard = performance.now();
          guest.hidden = !!m.h;
          if (Array.isArray(m.q) && !voice.repeat(m.q)) { voice.note(id, 'again'); dismiss(id); return; }
          guest.listen.take(m);
          voice.beat();
        },
        gone() {
          if (over || line !== mine) return;
          voice.stop();
          for (const id of [...guests.keys()]) dismiss(id);
          reachable(false);
          again = setTimeout(open, 4000);
        }
      });
      line = mine;
      voice = speaker(line, {});
    }
    const beat = setInterval(() => {
      const now = performance.now();
      for (const [id, guest] of [...guests]) if (now - guest.heard > patience(guest.hidden || document.hidden)) dismiss(id);
      if (guests.size) voice.beat();
    }, 1000);
    open();
    return {
      stop() { if (over) return; over = true; clearInterval(beat); clearTimeout(again); voice.stop(); line.close({ x: 1 }); guests.clear(); }
    };
  }

  // For those who join: open(), hear(text), gone(reason, met), asked(). met: the room was there.
  // asked: the service has answered and the host is being called. reached: the same, to be read.
  function join(code, { open, hear, gone, asked }) {
    const id = name();
    let met = false, reached = false, over = false, heard = performance.now(), hidden = false, hello = 0;
    const line = connect(code, '/down', '/up', { g: id, x: 1 }, {
      open() { reached = true; heard = performance.now(); const call = () => { if (!met && !over) line.post({ g: id, hi: 1 }); }; call(); hello = setInterval(call, 2500); asked?.(); },
      hear(m) {
        const note = m.n && m.n[id];
        if (note === 'full') { end('THE ROOM IS FULL'); return; }
        if (!met) {
          const first = (Array.isArray(m.d) ? m.d : []).find(one => Array.isArray(one.w) && one.w.includes(id));
          if (!first) return;
          met = true;
          clearInterval(hello);
          ear.from(first.s);
          open();
        } else if (m.x || note === 'again') { end(''); return; }
        heard = performance.now();
        hidden = !!m.h;
        if (Array.isArray(note) && !voice.repeat(note)) { end(''); return; }
        ear.take(m);
        if (!over) voice.beat();
      },
      gone() { end(''); }
    });
    const voice = speaker(line, { g: id }), take = joiner(hear);
    const ear = listener(one => { for (const [to, text] of one.e || []) if (!over && Array.isArray(to) && to.includes(id)) take(String(text)); }, voice.want);
    const beat = setInterval(() => { if (!met) return; if (performance.now() - heard > patience(hidden || document.hidden)) end(''); else voice.beat(); }, 1000);
    function stop() { over = true; clearInterval(beat); clearInterval(hello); voice.stop(); line.close({ g: id, x: 1 }); }
    function end(reason) { if (over) return; stop(); gone(reason, met); }
    return { send(text, spare) { if (met && !over) split(text, part => voice.say(0, part, spare)); }, close() { if (!over) stop(); }, get reached() { return reached; } };
  }
  return { possible, prepare, host, join };
})();
