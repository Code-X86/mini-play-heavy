// Games hosted from the page itself: the browser that starts one is the server, and the others
// connect straight to it (WebRTC). A room code finds it: the public PeerJS service passes the
// first few messages between two browsers that do not know each other's address yet, and nothing
// after that. Where the network keeps the two apart, the messages go by way of relay.js instead.
const Direct = (() => {
  'use strict';
  const BROKER = 'wss://0.peerjs.com/peerjs?key=peerjs&version=1.5.4', PREFIX = 'backrooms-level0-';
  // No letters or digits that look alike.
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', LENGTH = 6, PART = 15000;
  const FULL = '{"t":"full"}', POSSIBLE = typeof RTCPeerConnection === 'function';
  // Public STUN servers tell a browser its address outside its own network. Nothing else goes there.
  const ICE = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };
  const HEAD_START = 4000, ANSWER = 12000;   // ms for the direct way alone, ms for the host to answer on the other
  const plain = peer => ({ type: peer.localDescription.type, sdp: peer.localDescription.sdp });
  const pick = length => [...crypto.getRandomValues(new Uint32Array(length))].map(v => LETTERS[v % LETTERS.length]).join('');
  const tidy = text => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  // The line to the service, which takes messages in the form PeerJS itself uses. on: open(), taken(), message(m), gone().
  function broker(id, token, on) {
    const line = new WebSocket(BROKER + '&id=' + encodeURIComponent(id) + '&token=' + token);
    const beat = setInterval(() => { if (line.readyState === 1) line.send('{"type":"HEARTBEAT"}'); }, 5000);
    let over = false;
    const end = () => { if (over) return; over = true; clearInterval(beat); on.gone(); };
    line.onmessage = event => {
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      if (over || !m) return;
      if (m.type === 'OPEN') on.open();
      else if (m.type === 'ID-TAKEN') { over = true; clearInterval(beat); line.close(); on.taken?.(); }
      else on.message(m);
    };
    line.onclose = end;
    return {
      send: (type, dst, payload) => { if (line.readyState === 1) line.send(JSON.stringify({ type, dst, payload })); },
      close() { over = true; clearInterval(beat); line.close(); }
    };
  }

  // All addresses go into one message, so there is only one to send each way.
  const gathered = peer => new Promise(done => {
    if (peer.iceGatheringState === 'complete') { done(); return; }
    setTimeout(done, 1500);
    // The first outside address is enough; the answers of further servers say the same.
    peer.addEventListener('icecandidate', ({ candidate }) => { if (candidate?.type === 'srflx') setTimeout(done, 60); });
    peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') done(); });
  });

  // A data channel that takes messages of any length: long ones go in parts ('+' more to come, '.' last).
  function wrap(channel, peer, onText, onClose) {
    let parts = '', over = false;
    const end = () => { if (over) return; over = true; try { peer.close(); } catch (e) { /* closed already */ } onClose(); };
    channel.onmessage = ({ data }) => {
      if (over || typeof data !== 'string') return;
      if (data[0] !== '+' && data[0] !== '.') { onText(data); return; }
      parts += data.slice(1);
      if (parts.length > 4 * Room.LONGEST) { end(); return; }
      if (data[0] === '.') { const text = parts; parts = ''; onText(text); }
    };
    channel.onclose = end;
    peer.addEventListener('connectionstatechange', () => { if (peer.connectionState === 'failed' || peer.connectionState === 'closed') end(); });
    return {
      send(text, spare) {
        if (over || channel.readyState !== 'open' || spare && channel.bufferedAmount > 200000) return;
        try {
          if (text.length <= PART) { channel.send(text); return; }
          for (let i = 0; i < text.length; i += PART) channel.send((i + PART < text.length ? '+' : '.') + text.slice(i, i + PART));
        } catch (e) { end(); }
      },
      close: end
    };
  }

  // Starts a room in this browser. ready(code, socket) once it can be found; socket is this
  // player's own way in and behaves like a WebSocket.
  function host({ most = 8, ready, failed, reachable }) {
    const room = Room.create({ most }), token = pick(12), peers = new Set();
    let code = pick(LENGTH), service = null, way = null, started = false, over = false, timer = 0;
    const found = { direct: false, relay: false };
    const late = setTimeout(() => { if (!started) { stop(); failed('MATCHMAKING SERVICE NOT REACHABLE'); } }, 25000);
    // One of the two ways is enough to be found.
    function reach(which, yes) {
      if (over) return;
      found[which] = yes;
      reachable?.(found.direct || found.relay);
      if (!yes || started) return;
      clearTimeout(late);
      started = true;
      ready(code, own());
    }
    function around() {
      way?.stop();
      way = Relay.possible ? Relay.host(code, { join: link => room.join(link), hear: (p, text) => room.hear(p, text), leave: p => room.leave(p), reachable: yes => reach('relay', yes) }) : null;
    }

    async function answer(m) {
      const offer = m.payload?.sdp;
      if (typeof m.src !== 'string' || offer?.type !== 'offer' || typeof offer.sdp !== 'string') return;
      if (peers.size >= most + 4) return;
      const peer = new RTCPeerConnection(ICE);
      peers.add(peer);
      const drop = setTimeout(() => { if (peer.connectionState !== 'connected') { peers.delete(peer); peer.close(); } }, 20000);
      peer.ondatachannel = ({ channel }) => {
        let p = null;
        const line = wrap(channel, peer, text => { if (p) room.hear(p, text); }, () => { clearTimeout(drop); peers.delete(peer); if (p) room.leave(p); });
        const enter = () => { p = room.join(line); if (!p) { line.send(FULL); setTimeout(line.close, 500); } };
        if (channel.readyState === 'open') enter(); else channel.onopen = enter;
      };
      try {
        await peer.setRemoteDescription(offer);
        await peer.setLocalDescription(await peer.createAnswer());
        await gathered(peer);
        service.send('ANSWER', m.src, { sdp: plain(peer), type: 'data', connectionId: m.payload.connectionId });
      } catch (error) { peers.delete(peer); peer.close(); }
    }

    function call() {
      service = broker(PREFIX + code, token, {
        open() { reach('direct', true); },
        taken() { if (!started) { code = pick(LENGTH); around(); } timer = setTimeout(call, started ? 5000 : 200); },
        message(m) { if (m.type === 'OFFER') answer(m); },
        // Those who are in already do not notice; the room only cannot be found for a moment.
        gone() { if (over) return; reach('direct', false); timer = setTimeout(call, 3000); }
      });
    }

    function own() {
      let p = null;
      const socket = {
        readyState: 1, onmessage: null, onclose: null,
        send(text) { queueMicrotask(() => { if (p && socket.readyState === 1) room.hear(p, text); }); },
        close() { if (socket.readyState === 3) return; socket.readyState = 3; stop(); socket.onclose?.(); }
      };
      queueMicrotask(() => { p = room.join({ send: text => queueMicrotask(() => { if (socket.readyState === 1) socket.onmessage?.({ data: text }); }), close() {} }); });
      return socket;
    }

    function stop() {
      if (over) return;
      over = true;
      clearTimeout(late);
      clearTimeout(timer);
      service?.close();
      way?.stop();
      room.close();
      for (const peer of peers) peer.close();
      peers.clear();
    }
    around();
    if (POSSIBLE) call();
    return { stop };
  }

  // Connects to a room. The result behaves like a WebSocket; reason says why it closed, if known, and
  // relayed whether the messages take the way round. The direct way has a head start; whichever is
  // open first is used.
  function join(text) {
    const code = tidy(text), socket = { readyState: 0, relayed: false, reason: '', onmessage: null, onclose: null, send: () => {}, close: () => end('') };
    let straight = null, around = null, over = false, unknown = false;
    const soon = setTimeout(goAround, HEAD_START);
    if (Relay.possible) Relay.prepare(code).catch(() => {});   // so that the way round is ready when it is needed
    function end(reason) {
      if (over) return;
      over = true;
      clearTimeout(soon);
      socket.readyState = 3;
      socket.reason = reason;
      straight?.close();
      if (around) around.close();
      socket.onclose?.();
    }
    const hear = data => { if (data === FULL) end('THE ROOM IS FULL'); else if (!over) socket.onmessage?.({ data }); };
    function open(send, relayed) {
      if (over || socket.readyState) return;
      clearTimeout(soon);
      Object.assign(socket, { readyState: 1, relayed, send });
      if (relayed) { straight?.close(); straight = null; } else { if (around) around.close(); around = null; }
    }
    // One way has failed; what is said in the end depends on both.
    function lost(which, reason) {
      if (over) return;
      if (socket.readyState) { if (socket.relayed === (which === 'around')) end(reason); return; }
      if (reason === 'THE ROOM IS FULL') { end(reason); return; }
      if (which === 'straight') { straight = null; unknown ||= reason === 'NO ROOM WITH THIS CODE'; if (around === null) goAround(); }
      else around = false;
      if (!straight && !around) end(unknown ? 'NO ROOM WITH THIS CODE' : reason || 'COULD NOT CONNECT');
    }
    function goAround() {
      clearTimeout(soon);
      if (over || socket.readyState || around !== null) return;
      if (!Relay.possible) { around = false; if (!straight) lost('around', ''); return; }
      let silent = 0;
      const way = Relay.join(code, {
        open() { clearTimeout(silent); open((data, spare) => way.send(data, spare), true); },
        // Only the host is timed. The time this device needs to get as far as this does not count.
        asked() { clearTimeout(silent); silent = setTimeout(() => { unknown = true; way.close(); lost('around', ''); }, ANSWER); },
        hear, gone(reason) { clearTimeout(silent); lost('around', reason); }
      });
      around = { close() { clearTimeout(silent); way.close(); } };
    }

    function goStraight() {
      const peer = new RTCPeerConnection(ICE), channel = peer.createDataChannel('game'), id = PREFIX + 'guest-' + pick(16), room = PREFIX + code;
      let service = null, done = false;
      const late = setTimeout(() => fail('COULD NOT CONNECT'), 20000);
      function close() { done = true; clearTimeout(late); service?.close(); line.close(); peer.close(); }
      function fail(reason) { if (done) return; close(); lost('straight', reason); }
      const line = wrap(channel, peer, hear, () => fail(socket.readyState ? '' : 'COULD NOT CONNECT'));
      channel.onopen = () => {
        if (done) return;
        clearTimeout(late);
        service.close();
        open(data => line.send(data), false);
      };
      service = broker(id, pick(12), {
        async open() {
          try {
            await peer.setLocalDescription(await peer.createOffer());
            await gathered(peer);
            service.send('OFFER', room, { sdp: plain(peer), type: 'data', connectionId: 'dc_' + pick(12), label: 'game', reliable: true, serialization: 'raw' });
          } catch (error) { fail('COULD NOT CONNECT'); }
        },
        taken: () => fail('COULD NOT CONNECT'),
        message(m) {
          if (m.type === 'EXPIRE') fail('NO ROOM WITH THIS CODE');
          else if (m.type === 'ANSWER' && m.src === room) {
            if (m.payload?.sdp?.type === 'answer') peer.setRemoteDescription(m.payload.sdp).catch(() => fail('COULD NOT CONNECT'));
          }
        },
        gone() { if (channel.readyState !== 'open') fail('MATCHMAKING SERVICE NOT REACHABLE'); }
      });
      straight = { close };
    }
    if (POSSIBLE) goStraight(); else goAround();
    return socket;
  }
  return { host, join, tidy, LENGTH };
})();
