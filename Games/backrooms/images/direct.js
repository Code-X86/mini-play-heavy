// Games hosted from the page itself: the browser that starts one is the server, and the others
// connect straight to it (WebRTC). A room code finds it: the public PeerJS service passes the
// first few messages between two browsers that do not know each other's address yet, and nothing
// after that.
const Direct = (() => {
  'use strict';
  const BROKER = 'wss://0.peerjs.com/peerjs?key=peerjs&version=1.5.4', PREFIX = 'backrooms-level0-';
  // No letters or digits that look alike.
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', LENGTH = 6, PART = 15000;
  const FULL = '{"t":"full"}';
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
    setTimeout(done, 2500);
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
    let code = pick(LENGTH), service = null, started = false, over = false, timer = 0;
    const late = setTimeout(() => { if (!started) { stop(); failed('MATCHMAKING SERVICE NOT REACHABLE'); } }, 12000);

    async function answer(m) {
      const offer = m.payload?.sdp;
      if (typeof m.src !== 'string' || offer?.type !== 'offer' || typeof offer.sdp !== 'string') return;
      if (peers.size >= most + 4) return;
      const peer = new RTCPeerConnection();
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
        open() {
          clearTimeout(late);
          reachable?.(true);
          if (started) return;
          started = true;
          ready(code, own());
        },
        taken() { if (!started) code = pick(LENGTH); timer = setTimeout(call, started ? 5000 : 200); },
        message(m) { if (m.type === 'OFFER') answer(m); },
        // Those who are in already do not notice; the room only cannot be found for a moment.
        gone() { if (over) return; reachable?.(false); timer = setTimeout(call, 3000); }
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
      room.close();
      for (const peer of peers) peer.close();
      peers.clear();
    }
    call();
    return { stop };
  }

  // Connects to a room. The result behaves like a WebSocket; reason says why it closed, if known.
  function join(text) {
    const socket = { readyState: 0, onmessage: null, onclose: null, reason: '', send: () => {}, close: () => end('') };
    const peer = new RTCPeerConnection(), channel = peer.createDataChannel('game'), id = PREFIX + 'guest-' + pick(16), room = PREFIX + tidy(text);
    let line = null, service = null, over = false;
    const late = setTimeout(() => { if (socket.readyState === 0) end('COULD NOT CONNECT'); }, 20000);
    function end(reason) {
      if (over) return;
      over = true;
      clearTimeout(late);
      socket.readyState = 3;
      socket.reason = reason;
      service?.close();
      line?.close();
      peer.close();
      socket.onclose?.();
    }
    line = wrap(channel, peer, data => { if (data === FULL) end('THE ROOM IS FULL'); else socket.onmessage?.({ data }); }, () => end(socket.readyState === 0 ? 'COULD NOT CONNECT' : ''));
    channel.onopen = () => {
      clearTimeout(late);
      socket.readyState = 1;
      socket.send = data => line.send(data);
      service.close();
    };
    service = broker(id, pick(12), {
      async open() {
        try {
          await peer.setLocalDescription(await peer.createOffer());
          await gathered(peer);
          service.send('OFFER', room, { sdp: plain(peer), type: 'data', connectionId: 'dc_' + pick(12), label: 'game', reliable: true, serialization: 'raw' });
        } catch (error) { end('COULD NOT CONNECT'); }
      },
      taken: () => end('COULD NOT CONNECT'),
      message(m) {
        if (m.type === 'EXPIRE') end('NO ROOM WITH THIS CODE');
        else if (m.type === 'ANSWER' && m.src === room) {
          if (m.payload?.sdp?.type === 'answer') peer.setRemoteDescription(m.payload.sdp).catch(() => end('COULD NOT CONNECT'));
        }
      },
      gone() { if (socket.readyState === 0) end('MATCHMAKING SERVICE NOT REACHABLE'); }
    });
    return socket;
  }
  return { host, join, tidy, LENGTH };
})();
