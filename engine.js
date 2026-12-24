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
  // maxWaited:當晚最久等過幾場  justOff:剛下場還沒休息過
  const player = (id, name, lv, status) => ({
    id,
    name,
    lv,
    status,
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
      players: list.map((p, i) => player(i, p.name, p.lv, p.status)),
      courts: Array(courts).fill(null),
      met: {},
      mate: {},
      log: [],
      next: null,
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
  function split(s, q) {
    let best = null;
    for (const [a, b, c, d] of SPLITS) {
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
  // rest：這輪還沒上場、扣掉這組之後剩下的人。回傳 { bad, soft }，格式同 matchCost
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
            // 第一場固定含 rest[0]，再挑 i、j、k；其餘四人是第二場
            const firstIdx = [0, i, j, k];
            const first = cost(firstIdx.map((z) => rest[z])),
              second = cost(rest.filter((_, z) => !firstIdx.includes(z)));
            keepBetter({ bad: first.bad + second.bad, soft: first.soft + second.soft });
          }
    } else {
      // 5~7 人：至少要湊得出一場好的
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          for (let k = j + 1; k < n; k++)
            for (let l = k + 1; l < n; l++) keepBetter(cost([rest[i], rest[j], rest[k], rest[l]]));
    }
    return best;
  }

  // ---------- 選下一場 ----------
  // must：一定要在場的人，ban：不能選的人（都是換人時用）
  function pick(s, must = [], ban = []) {
    const wait = waiting(s).filter((p) => !must.includes(p.id));
    const need = 4 - must.length;
    const can = wait.filter((p) => !ban.includes(p.id));
    let candidates = can.filter((p) => !p.justOff),
      tired = can.filter((p) => p.justOff),
      forced = [];
    if (candidates.length < need) {
      // 休息夠的人不夠，才讓剛下場的補
      if (candidates.length + tired.length < need) return null;
      forced = candidates;
      candidates = tired;
    }
    // 場下只剩 4~5 個休息夠的人時，不放寬就會整晚同一組：允許最多 2 人連打，每人扣分
    const mix = !forced.length && !must.length && candidates.length <= 5;
    if (mix) candidates = [...candidates, ...tired];
    // 洗牌：同分時才不會永遠偏好名單前面的人
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    // 場下超過 24 人時，先留下場數少、等得久的 24 人當候選，組合數才不會太多
    if (candidates.length > 24)
      candidates = candidates.sort((x, y) => x.fairCount - y.fairCount || y.waited - x.waited).slice(0, 24);
    const base = [...must.map((id) => getPlayer(s, id)), ...forced]; // 已經確定要上場的人
    const activePlayers = active(s);
    const least = minFairCount(s); // 全體最少的場數，場上的人也算
    const notPlayedThisRound = activePlayers.filter((p) => p.fairCount === least);
    const cap = maxWait(s); // 最多等幾場

    // 預看會反覆算到同樣的四個人，所以記下來
    const cache = new Map();
    const cachedMatchCost = (q) => {
      const ids = q.map((p) => p.id).sort((a, b) => a - b);
      const k = ids.join();
      if (!cache.has(k)) cache.set(k, matchCost(s, q));
      return cache.get(k);
    };

    // 分數從左邊開始比，前面一樣才比後面
    const less = (x, y) => {
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i];
      return false;
    };

    let best = null;
    let bestQ = null;

    // 幫一組四個人打分，比目前最好的低就留下
    const consider = (q) => {
      const inQ = (p) => q.includes(p);
      const again = mix ? q.filter((p) => p.justOff).length : 0;
      if (again > 2) return;

      // 1. 場數：選完之後，這四個人比最少的人多出幾場（多 1 場以內不算）
      const leastAfter = notPlayedThisRound.every(inQ)
        ? Math.min(...activePlayers.map((p) => p.fairCount + inQ(p)))
        : least;
      let gap = 0;
      for (const p of q) gap += Math.max(0, p.fairCount + 1 - leastAfter - 1);
      if (best && gap > best[0]) return; // 已經輸了，不用再算

      // 2. 等待：slack 是沒被選到的人還能再等幾場，0 代表下一場一定要上
      let over = 0;
      const deadline = Array(cap + 1).fill(0); // deadline[n]：slack 剛好是 n 的人數
      for (const p of wait) {
        if (inQ(p)) continue;
        const slack = cap - p.waited - 1;
        if (slack < 0) over++; // 已經超時
        deadline[Math.max(0, slack)]++;
      }
      // 接下來 n+1 場只有 4*(n+1) 個位子，必須上場的人更多就塞不下
      let mustPlay = 0;
      for (let n = 0; n <= cap; n++) {
        mustPlay += deadline[n];
        over += Math.max(0, mustPlay - 4 * (n + 1));
      }
      if (best && gap === best[0] && over > best[1]) return;

      // 3、4. 這場的等級違規和軟性扣分，一輪快結束時再加上剩下的人
      let { bad, soft } = cachedMatchCost(q);
      soft += again * AGAIN;
      if (notPlayedThisRound.length <= 12) {
        const left = notPlayedThisRound.filter((p) => !inQ(p));
        const leftover = lookahead(left, cachedMatchCost);
        bad += leftover.bad;
        soft += leftover.soft;
      }

      const score = [gap, over, bad, soft];
      if (!best || less(score, best)) {
        best = score;
        bestQ = q;
      }
    };

    // 從 candidates 挑人補滿 4 個，試遍所有組合
    const tryAll = (start, q) => {
      if (q.length === 4) return consider(q);
      for (let i = start; i <= candidates.length - (4 - q.length); i++) tryAll(i + 1, [...q, candidates[i]]);
    };
    tryAll(0, base);
    return bestQ && bestQ.map((p) => p.id);
  }

  // ---------- 動作 ----------
  function begin(s, court, ids, now) {
    const q = ids.map((id) => getPlayer(s, id)),
      teams = split(s, q),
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
    // 開打當下兩隊的等級總和，之後改等級也不影響這場的紀錄
    const sum = (t) => t.reduce((n, id) => n + getPlayer(s, id).lv, 0);
    s.courts[court] = { a: teams.a, b: teams.b, t: now, diff: teams.diff, sumA: sum(teams.a), sumB: sum(teams.b) };
    return waits;
  }
  function refreshNext(s) {
    const ok =
      s.next &&
      s.next.length === 4 &&
      s.next.every((id) => getPlayer(s, id).status === 'in' && !onCourtIds(s).has(id));
    if (ok) return;
    s.next = waiting(s).filter((p) => !p.justOff).length >= 6 ? pick(s) : null; // 人少時等打完再排
  }
  function fill(s, court, now) {
    // 空場補人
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
  function assign(s, court, ids, now) {
    // 手動指定 4 人上空場
    if (court < 0 || court >= s.courts.length || s.courts[court]) return null;
    if (!Array.isArray(ids) || ids.length !== 4 || new Set(ids).size !== 4) return null;
    const on = onCourtIds(s);
    for (const id of ids) {
      const p = getPlayer(s, id);
      if (!p || p.status !== 'in' || on.has(id)) return null;
    }
    const initialWave = s.log.length === 0;
    const w = begin(s, court, ids, now);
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
    // 若傳入 order 則照報到順序上首輪；若傳空陣列則場地先留空，進入後手動指定
    for (let c = 0; c < s.courts.length && order.length >= 4 * (c + 1); c++) {
      const ids = order.slice(4 * c, 4 * c + 4);
      begin(s, c, ids, now);
    }
    // 首輪是同時開打的，begin() 途中累加的等待不算數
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
    // 把一場從紀錄中扣回
    const ids = [...m.a, ...m.b];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) s.met[key(ids[i], ids[j])]--;
    s.mate[key(...m.a)]--;
    s.mate[key(...m.b)]--;
  }
  function swap(s, court, id, pause, now) {
    // 換掉場上一人，由系統補最適合的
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
    }
    p.status = status;
    refreshNext(s);
  }
  function add(s, name, lv) {
    const p = player(s.players.length, name, lv, 'new');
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
    add,
    refreshNext,
    waiting,
    onCourtIds,
    active,
    maxWait,
    split,
    pick,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
