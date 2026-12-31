// The room all players of a game are in: passes their messages on, puts moves from place to place
// into one order and remembers what late arrivals need. Used by server.js and, when a game is
// hosted from the page itself, by the browser of the player who started it.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.Room = make();
})(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';
  const LONGEST = 256 * 1024;

  // link: { send(text, spare), close() } for each player. spare: may be dropped on a slow line.
  function create({ most = 8, addresses = () => [], log = () => {} } = {}) {
    // world: what every player's level is made from. n counts the moves from place to place, so that
    // two moves at the same time cannot both take effect. kept: the last word on everything that has
    // changed in it, by place, for those who join later.
    const players = new Map(), kept = new Map();
    let world = null, count = 0, host = 0, rules = { friendly: true };

    const plain = p => ({ id: p.id, name: p.name, playing: p.playing, away: p.away });
    const roster = () => ({ t: 'players', host, rules, list: [...players.values()].map(plain) });
    function tell(message, except, spare) {
      const text = JSON.stringify(message);
      for (const p of players.values()) if (p.id !== except) p.link.send(text, spare);
    }
    // Whoever has been here longest and is actually playing looks after what belongs to nobody.
    function choose() {
      const all = [...players.values()], old = players.get(host);
      if (old && old.playing && !old.away) return;
      host = (all.find(p => p.playing && !p.away) || all.find(p => p.playing) || old || all[0] || { id: 0 }).id;
    }
    const tidy = name => String(name ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 14);
    function free(name, id) {
      const taken = new Set([...players.values()].filter(p => p.id !== id).map(p => p.name.toLowerCase()));
      let own = name || 'PLAYER ' + id;
      for (let k = 2; taken.has(own.toLowerCase()); k++) own = (name || 'PLAYER').slice(0, 11) + ' ' + k;
      return own;
    }

    function hear(p, text) {
      if (!players.has(p.id) || text.length > LONGEST) return;
      let m;
      try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      switch (m.t) {
        case 'ping': p.link.send(JSON.stringify({ t: 'pong', at: m.at })); return;
        case 'me':
          if ('name' in m) p.name = free(tidy(m.name), p.id);
          if ('playing' in m) p.playing = !!m.playing;
          if ('away' in m) p.away = !!m.away;
          choose();
          tell(roster());
          return;
        case 'rules':
          if (p.id !== host || typeof m.friendly !== 'boolean') return;
          rules = { friendly: m.friendly };
          tell(roster());
          return;
        // The first move from a world is the one that counts.
        case 'move':
          if (!m.world || typeof m.world !== 'object' || m.n !== (world ? world.n : 0)) return;
          world = { ...m.world, n: (world ? world.n : 0) + 1 };
          for (const place of Array.isArray(m.fresh) ? m.fresh : []) kept.delete(place);
          tell({ t: 'move', from: p.id, how: m.how, extra: m.extra, world });
          return;
        // Movement: several times a second, not worth keeping.
        case 's': m.from = p.id; tell(m, p.id, true); return;
        // What happens in the world. Nothing else is passed on.
        case 'do': break;
        default: return;
      }
      m.from = p.id;
      if (Array.isArray(m.keep) && m.keep.length === 2) {
        const [place, key] = m.keep.map(String);
        delete m.keep;
        if (!kept.has(place)) kept.set(place, new Map());
        const list = kept.get(place);
        list.delete(key);
        if (!m.drop && list.size < 5000) list.set(key, m);
        delete m.drop;
      }
      if (m.to) { players.get(m.to)?.link.send(JSON.stringify(m)); return; }
      // echo: the sender wants to know its place in the order as well.
      tell(m, m.echo ? 0 : p.id);
    }

    function join(link, from = '') {
      if (players.size >= most) return null;
      const p = { id: ++count, name: '', playing: false, away: false, link };
      p.name = 'PLAYER ' + p.id;
      players.set(p.id, p);
      choose();
      log('+ ' + from + ' connected (' + players.size + ' of ' + most + ')');
      link.send(JSON.stringify({ t: 'welcome', id: p.id, world, most, addresses: addresses(), kept: [...kept].map(([place, list]) => [place, [...list.values()]]) }));
      tell(roster());
      return p;
    }

    function leave(p) {
      if (!players.delete(p.id)) return;
      log('- ' + p.name + ' left (' + players.size + ' connected)');
      if (!players.size) { world = null; host = 0; kept.clear(); return; }
      choose();
      tell({ t: 'left', id: p.id });
      tell(roster());
    }

    return { hear, join, leave, get full() { return players.size >= most; }, get size() { return players.size; }, close() { for (const p of [...players.values()]) p.link.close(); } };
  }
  return { create, LONGEST };
});
