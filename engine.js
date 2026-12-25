/* 羽球排場引擎：場地一空，試遍場下所有四人組合，選分數最低的 */
// 縮寫：s 是整晚的狀態（create() 的回傳值），q 是一組四個人（player 物件的陣列）
const Engine = (() => {
  const SPLITS = [
    [0, 1, 2, 3],
    [0, 2, 1, 3],
    [0, 3, 1, 2],
  ];
  const MAX_DIFF = 2; // 兩隊等級總和差上限
  const AGAIN = 12; // 連打扣分（只在人少時用到）
  const key = (a, b) => (a < b ? a + '-' + b : b + '-' + a);

  // ---------- 讀 LINE 接龍 ----------
  function parse(text) {
    const out = { courts: 0, stated: 0, players: [], backup: [], problems: [] };
    let backup = false;
    const seen = {};
    for (const raw of text.normalize('NFKC').split(/\r?\n/)) {
      const line = raw.trim();
      let m;
      if (/^候補/.test(line)) {
        backup = true;
        continue;
      }
      if ((m = line.match(/^場地\s*:?\s*(\d+)/))) {
        out.courts = +m[1];
        continue;
      }
      if ((m = line.match(/^人數\s*:?\s*(\d+)/))) {
        out.stated = +m[1];
        continue;
      }
      if (!(m = line.match(/^\d{1,2}\s*[.、):]\s*(.+)$/))) continue;
      const body = m[1].replace(/\([^)]*\)/g, ' ').trim();
      if (!body) continue;
      const k = body.match(/^(.*?)\s*(\d{1,2}(?:\.\d)?)\D*$/);
      let name = (k ? k[1] : body).replace(/[\s:,-]+$/, '').trim() || body,
        lv = k && k[1].trim() ? +k[2] : null;
      if (seen[name]) name += '(' + ++seen[name] + ')';
      else seen[name] = 1;
      if (lv === null) out.problems.push(name);
      (backup ? out.backup : out.players).push({ name, lv });
    }
    return out;
  }

  // ---------- 狀態 ----------
  // fairCount:排場用的場數  playedCount:實際場數  waited:下場後別人開了幾場
  // maxWaited:當晚最久等過幾場  justOff:剛下場還沒休息過  paid:是否已繳費
  const player = (id, name, lv, status, paid) => ({
    id,
    name,
    lv,
    status,
    paid: typeof paid === 'boolean' ? paid : status !== 'late',
    fairCount: 0,
    playedCount: 0,
    waited: 0,
    maxWaited: 0,
    justOff: false,
  });
  // id 等於陣列位置，所以不能從 players 刪人，要離開就改 status
  function create(list, courts) {
    for (const p of list) if (!p.status) throw new Error(`create()：${p.name} 沒有 status`);
    return {
      players: list.map((p, i) => player(i, p.name, p.lv, p.status, p.paid)),
      courts: Array(courts).fill(null),
      met: {},
      mate: {},
      log: [],
      next: null,
      bindings: [],
    };
  }
  const getPlayer = (s, id) => s.players[id];
  const active = (s) => s.players.filter((p) => p.status === 'in');
  function onCourtIds(s) {
    const ids = new Set();
    for (const m of s.courts) {
      if (!m) continue;
      for (const id of [...m.a, ...m.b]) ids.add(id);
    }
    return ids;
  }
  const waiting = (s) => {
    const onCourt = onCourtIds(s);
    return active(s).filter((p) => !onCourt.has(p.id));
  };
  const minFairCount = (s) => {
    const a = active(s);
    return a.length ? Math.min(...a.map((p) => p.fairCount)) : 0;
  };
  function maxWait(s) {
    return Math.max(1, Math.ceil((active(s).length - 4 * s.courts.length) / 4)) + 2;
  }

  // ---------- 分隊與軟性扣分 ----------
  function validSplitsFor(s, q) {
    const qIds = new Set(q.map((p) => p.id));
    const mustPairs = (s.bindings || []).filter((g) => g.length === 2 && g.every((id) => qIds.has(id)));
    if (!mustPairs.length) return SPLITS;
    const ok = SPLITS.filter(([a, b, c, d]) => {
      const teamA = [q[a].id, q[b].id],
        teamB = [q[c].id, q[d].id];
      return mustPairs.every(
        ([x, y]) => (teamA.includes(x) && teamA.includes(y)) || (teamB.includes(x) && teamB.includes(y)),
      );
    });
    return ok.length ? ok : SPLITS;
  }
  function splitOptions(s, q) {
    return validSplitsFor(s, q).map(([a, b, c, d]) => {
      const diff = Math.abs(q[a].lv + q[b].lv - q[c].lv - q[d].lv);
      const mates = (s.mate[key(q[a].id, q[b].id)] || 0) + (s.mate[key(q[c].id, q[d].id)] || 0);
      return {
        bad: diff > MAX_DIFF ? 1 : 0,
        cost: 2 * diff ** 1.5 + 4 * mates,
        diff,
        a: [q[a].id, q[b].id],
        b: [q[c].id, q[d].id],
      };
    }).sort((x, y) => x.bad - y.bad || x.cost - y.cost);
  }
  function split(s, q) {
    let best = null;
    for (const [a, b, c, d] of validSplitsFor(s, q)) {
      const diff = Math.abs(q[a].lv + q[b].lv - q[c].lv - q[d].lv);
      const mates = (s.mate[key(q[a].id, q[b].id)] || 0) + (s.mate[key(q[c].id, q[d].id)] || 0);
      const option = {
        bad: diff > MAX_DIFF ? 1 : 0,
        cost: 2 * diff ** 1.5 + 4 * mates,
        diff,
        a: [q[a].id, q[b].id],
        b: [q[c].id, q[d].id],
      };
      if (!best || option.bad < best.bad || (option.bad === best.bad && option.cost < best.cost)) best = option;
    }
    return best;
  }
  // 回傳 { bad: 違規數, soft: 軟性扣分 }
  function matchCost(s, q) {
    const teams = split(s, q),
      lv = q.map((p) => p.lv);
    let soft = teams.cost + 3 * Math.max(0, Math.max(...lv) - Math.min(...lv) - 1) ** 2;
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) soft += 3 * (s.met[key(q[i].id, q[j].id)] || 0) ** 1.5;
    return { bad: teams.bad, soft };
  }

  // ---------- 預看：這輪剩下的人配不配得起來 ----------
  function lookahead(rest, cost) {
    const n = rest.length;
    if (n < 4 || n > 8) return { bad: 0, soft: 0 };
    if (n === 4) return cost(rest);
    let best = { bad: 9, soft: 1e9 };
    const keepBetter = (c) => {
      if (c.bad < best.bad || (c.bad === best.bad && c.soft < best.soft)) best = c;
    };
    if (n === 8) {
      for (let i = 1; i < 8; i++)
        for (let j = i + 1; j < 8; j++)
          for (let k = j + 1; k < 8; k++) {
            const firstIdx = [0, i, j, k];
            const first = cost(firstIdx.map((z) => rest[z])),
              second = cost(rest.filter((_, z) => !firstIdx.includes(z)));
            keepBetter({ bad: first.bad + second.bad, soft: first.soft + second.soft });
          }
    } else {
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          for (let k = j + 1; k < n; k++)
            for (let l = k + 1; l < n; l++) keepBetter(cost([rest[i], rest[j], rest[k], rest[l]]));
    }
    return best;
  }

  // ---------- 選下一場 ----------
  function pick(s, must = [], ban = []) {
    const wait = waiting(s).filter((p) => !must.includes(p.id));
    const need = 4 - must.length;
    const can = wait.filter((p) => !ban.includes(p.id));
    let candidates = can.filter((p) => !p.justOff),
      tired = can.filter((p) => p.justOff),
      forced = [];
    if (candidates.length < need) {
      if (candidates.length + tired.length < need) return null;
      forced = candidates;
      candidates = tired;
    }
    const mix = !forced.length && !must.length && candidates.length <= 5;
    if (mix) candidates = [...candidates, ...tired];
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const base = [...must.map((id) => getPlayer(s, id)), ...forced];
    const activeBindings = (s.bindings || []).filter(
      (g) => g.length >= 2 && g.length <= 4 && g.every((id) => getPlayer(s, id)?.status === 'in'),
    );
    const poolIds = new Set([...base.map((p) => p.id), ...candidates.map((p) => p.id)]);
    const readyBindings = activeBindings.filter(
      (g) => g.every((id) => poolIds.has(id)) && g.filter((id) => !base.some((p) => p.id === id)).length <= need,
    );
    if (candidates.length > 24) {
      const keepIds = new Set(readyBindings.flat());
      const pri = candidates.filter((p) => keepIds.has(p.id));
      const rest = candidates
        .filter((p) => !keepIds.has(p.id))
        .sort((x, y) => x.fairCount - y.fairCount || y.waited - x.waited);
      candidates = [...pri, ...rest].slice(0, Math.max(24, pri.length));
    }
    const activePlayers = active(s);
    const least = minFairCount(s);
    const notPlayedThisRound = activePlayers.filter((p) => p.fairCount === least);
    const cap = maxWait(s);

    const cache = new Map();
    const cachedMatchCost = (q) => {
      const ids = q.map((p) => p.id).sort((a, b) => a - b);
      const k = ids.join();
      if (!cache.has(k)) cache.set(k, matchCost(s, q));
      return cache.get(k);
    };

    const less = (x, y) => {
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i];
      return false;
    };

    let best = null;
    let bestQ = null;

    const consider = (q) => {
      const inQ = (p) => q.includes(p);
      const again = mix ? q.filter((p) => p.justOff).length : 0;
      if (again > 2) return;

      // 0. 綁定完整度：盡量不拆散綁定組，且優先排已就緒的綁定組
      let broken = 0;
      let matchedBinds = 0;
      if (activeBindings.length) {
        const qIds = new Set(q.map((p) => p.id));
        for (const g of activeBindings) {
          let hit = 0;
          for (const id of g) if (qIds.has(id)) hit++;
          if (hit > 0 && hit < g.length) broken++;
          else if (hit === g.length) matchedBinds++;
        }
      }
      if (best && broken > best[0]) return;
      const bindMiss = readyBindings.length && matchedBinds === 0 ? 1 : 0;
      if (best && broken === best[0] && bindMiss > best[1]) return;

      const leastAfter = notPlayedThisRound.every(inQ)
        ? Math.min(...activePlayers.map((p) => p.fairCount + inQ(p)))
        : least;
      let gap = 0;
      for (const p of q) gap += Math.max(0, p.fairCount + 1 - leastAfter - 1);
      if (best && broken === best[0] && bindMiss === best[1] && gap > best[2]) return;

      let over = 0;
      const deadline = Array(cap + 1).fill(0);
      for (const p of wait) {
        if (inQ(p)) continue;
        const slack = cap - p.waited - 1;
        if (slack < 0) over++;
        deadline[Math.max(0, slack)]++;
      }
      let mustPlay = 0;
      for (let n = 0; n <= cap; n++) {
        mustPlay += deadline[n];
        over += Math.max(0, mustPlay - 4 * (n + 1));
      }
      if (best && broken === best[0] && bindMiss === best[1] && gap === best[2] && over > best[3]) return;

      let { bad, soft } = cachedMatchCost(q);
      soft += again * AGAIN;
      if (notPlayedThisRound.length <= 12) {
        const left = notPlayedThisRound.filter((p) => !inQ(p));
        const leftover = lookahead(left, cachedMatchCost);
        bad += leftover.bad;
        soft += leftover.soft;
      }

      const score = [broken, bindMiss, gap, over, bad, soft];
      if (!best || less(score, best)) {
        best = score;
        bestQ = q;
      }
    };

    const tryAll = (start, q) => {
      if (q.length === 4) return consider(q);
      for (let i = start; i <= candidates.length - (4 - q.length); i++) tryAll(i + 1, [...q, candidates[i]]);
    };
    tryAll(0, base);
    return bestQ && bestQ.map((p) => p.id);
  }

  // ---------- 動作 ----------
  function begin(s, court, ids, now, customTeams = null) {
    const q = ids.map((id) => getPlayer(s, id)),
      sum = (t) => t.reduce((n, id) => n + getPlayer(s, id).lv, 0),
      teams = customTeams
        ? {
            a: [...customTeams.a],
            b: [...customTeams.b],
            diff: Math.abs(sum(customTeams.a) - sum(customTeams.b)),
          }
        : split(s, q),
      inQ = new Set(ids);
    for (const p of waiting(s))
      if (!inQ.has(p.id)) {
        p.waited++;
        p.justOff = false;
      }
    const waits = q.map((p) => p.waited);
    for (const p of q) {
      p.fairCount++;
      p.playedCount++;
      p.maxWaited = Math.max(p.maxWaited, p.waited);
      p.waited = 0;
      p.justOff = false;
    }
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const k = key(ids[i], ids[j]);
        s.met[k] = (s.met[k] || 0) + 1;
      }
    for (const t of [teams.a, teams.b]) {
      const k = key(...t);
      s.mate[k] = (s.mate[k] || 0) + 1;
    }
    s.courts[court] = { a: teams.a, b: teams.b, t: now, diff: teams.diff, sumA: sum(teams.a), sumB: sum(teams.b) };
    // 一次性綁定：只要該綁定組所有成員一起上場了，就自動消耗解除
    if (s.bindings && s.bindings.length) {
      s.bindings = s.bindings.filter((g) => !g.every((id) => inQ.has(id)));
    }
    return waits;
  }
  function refreshNext(s) {
    const on = onCourtIds(s);
    const ok =
      s.next &&
      s.next.length === 4 &&
      s.next.every((id) => getPlayer(s, id).status === 'in' && !on.has(id));
    if (ok) return;
    const rested = waiting(s).filter((p) => !p.justOff);
    const restedIds = new Set(rested.map((p) => p.id));
    const hasReady4 = (s.bindings || []).some((g) => g.length === 4 && g.every((id) => restedIds.has(id)));
    s.next = rested.length >= 6 || hasReady4 ? pick(s) : null;
  }
  function fill(s, court, now) {
    if (s.courts[court]) return null;
    refreshNext(s);
    const ids = s.next || pick(s);
    if (!ids) return null;
    const initialWave = s.log.length === 0;
    s.next = null;
    const w = begin(s, court, ids, now);
    if (initialWave) {
      for (const p of s.players) {
        p.waited = 0;
        p.maxWaited = 0;
      }
    }
    refreshNext(s);
    return w;
  }
  function assign(s, court, ids, now, customTeams = null) {
    if (court < 0 || court >= s.courts.length || s.courts[court]) return null;
    if (!Array.isArray(ids) || ids.length !== 4 || new Set(ids).size !== 4) return null;
    const on = onCourtIds(s);
    for (const id of ids) {
      const p = getPlayer(s, id);
      if (!p || p.status !== 'in' || on.has(id)) return null;
    }
    if (customTeams) {
      const pairIds = [...(customTeams.a || []), ...(customTeams.b || [])];
      if (pairIds.length !== 4 || new Set(pairIds).size !== 4 || !pairIds.every((id) => ids.includes(id))) {
        return null;
      }
    }
    const initialWave = s.log.length === 0;
    const w = begin(s, court, ids, now, customTeams);
    if (initialWave) {
      for (const p of s.players) {
        p.waited = 0;
        p.maxWaited = 0;
      }
    }
    if (s.next && s.next.some((id) => ids.includes(id))) s.next = null;
    refreshNext(s);
    return w;
  }
  function start(s, order = [], now = Date.now()) {
    for (let c = 0; c < s.courts.length && order.length >= 4 * (c + 1); c++) {
      const ids = order.slice(4 * c, 4 * c + 4);
      begin(s, c, ids, now);
    }
    for (const p of s.players) {
      p.waited = 0;
      p.maxWaited = 0;
    }
    refreshNext(s);
  }
  function release(s, court, now) {
    const m = s.courts[court];
    if (!m) return;
    s.log.push({
      c: (s.label || [])[court] || court + 1,
      a: m.a,
      b: m.b,
      t: m.t,
      e: now,
      diff: m.diff,
      sumA: m.sumA,
      sumB: m.sumB,
    });
    s.courts[court] = null;
    for (const id of [...m.a, ...m.b]) {
      getPlayer(s, id).waited = 0;
      getPlayer(s, id).justOff = true;
    }
  }
  function finish(s, court, now) {
    release(s, court, now);
    return fill(s, court, now);
  }
  function undoCount(s, m) {
    const ids = [...m.a, ...m.b];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) s.met[key(ids[i], ids[j])]--;
    s.mate[key(...m.a)]--;
    s.mate[key(...m.b)]--;
  }
  function swap(s, court, id, pause, now) {
    const m = s.courts[court],
      stay = [...m.a, ...m.b].filter((x) => x !== id);
    const p = getPlayer(s, id);
    undoCount(s, m);
    s.courts[court] = null;
    for (const x of [...stay, id]) {
      getPlayer(s, x).fairCount--;
      getPlayer(s, x).playedCount--;
    }
    if (pause) p.status = 'pause';
    const ids = pick(s, stay, [id]);
    const re = ids || [...stay, id];
    if (!ids) p.status = 'in';
    const save = s.players.map((x) => [x.waited, x.justOff]);
    begin(s, court, re, m.t);
    s.players.forEach((x, i) => {
      if (!re.includes(x.id)) [x.waited, x.justOff] = save[i];
    });
    refreshNext(s);
    return !!ids;
  }
  function setStatus(s, id, status) {
    const p = getPlayer(s, id);
    if (p.status === status) return;
    if (status === 'in') {
      const o = active(s);
      if (o.length) p.fairCount = Math.max(p.fairCount, Math.min(...o.map((x) => x.fairCount)));
      p.waited = 0;
      p.justOff = false;
      p.paid = true;
    }
    p.status = status;
    refreshNext(s);
  }
  function setPaid(s, id, paid) {
    const p = getPlayer(s, id);
    if (!p) return false;
    if (paid) {
      p.paid = true;
      if (p.status === 'late') setStatus(s, id, 'in');
      else refreshNext(s);
      return true;
    }
    if (onCourtIds(s).has(id) || p.playedCount > 0) return false;
    p.paid = false;
    p.status = 'late';
    if (s.next && s.next.includes(id)) s.next = null;
    refreshNext(s);
    return true;
  }
  // 新增一次性綁定（2 人強制同隊，3~4 人強制同場，下次一起上場後自動解除）
  function addBinding(s, ids) {
    if (!Array.isArray(ids) || ids.length < 2 || ids.length > 4) return false;
    const uniq = [...new Set(ids)];
    if (uniq.length !== ids.length) return false;
    if (!s.bindings) s.bindings = [];
    const used = new Set(s.bindings.flat());
    for (const id of uniq) {
      const p = getPlayer(s, id);
      if (!p || p.status !== 'in' || used.has(id)) return false;
    }
    s.bindings.push(uniq);
    s.next = null;
    refreshNext(s);
    return true;
  }
  function removeBinding(s, index) {
    if (!s.bindings || index < 0 || index >= s.bindings.length) return false;
    s.bindings.splice(index, 1);
    s.next = null;
    refreshNext(s);
    return true;
  }
  function add(s, name, lv) {
    const p = player(s.players.length, name, lv, 'new', true);
    s.players.push(p);
    setStatus(s, p.id, 'in');
    return p;
  }
  return {
    parse,
    create,
    start,
    assign,
    finish,
    fill,
    release,
    swap,
    setStatus,
    setPaid,
    addBinding,
    removeBinding,
    add,
    refreshNext,
    waiting,
    onCourtIds,
    active,
    maxWait,
    split,
    splitOptions,
    pick,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
