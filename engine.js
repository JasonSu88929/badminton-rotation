/* 羽球排場引擎：場地一空，試遍場下所有四人組合，選分數最低的 */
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
  // g:公平場數  real:實際場數  w:下場後別人開了幾場  rest:剛下場還沒休息過
  const player = (id, name, lv, status) => ({ id, name, lv, status, g: 0, real: 0, w: 0, rest: false });
  function create(list, courts) {
    return {
      players: list.map((p, i) => player(i, p.name, p.lv, p.status || 'in')),
      on: Array(courts).fill(null),
      met: {},
      mate: {},
      log: [],
      next: null,
    };
  }
  const P = (s, id) => s.players[id];
  const active = (s) => s.players.filter((p) => p.status === 'in');
  const playing = (s) => new Set(s.on.flatMap((m) => (m ? [...m.a, ...m.b] : [])));
  const waiting = (s) => {
    const b = playing(s);
    return active(s).filter((p) => !b.has(p.id));
  };
  const minG = (s) => Math.min(...active(s).map((p) => p.g));
  function waitCap(s) {
    return Math.max(1, Math.ceil((active(s).length - 4 * s.on.length) / 4)) + 2;
  }

  // ---------- 分隊與軟性扣分 ----------
  function split(s, q) {
    let best = null;
    for (const [a, b, c, d] of SPLITS) {
      const diff = Math.abs(q[a].lv + q[b].lv - q[c].lv - q[d].lv);
      const mates = (s.mate[key(q[a].id, q[b].id)] || 0) + (s.mate[key(q[c].id, q[d].id)] || 0);
      const c0 = {
        bad: +(diff > MAX_DIFF),
        cost: 2 * diff ** 1.5 + 4 * mates,
        diff,
        a: [q[a].id, q[b].id],
        b: [q[c].id, q[d].id],
      };
      if (!best || c0.bad < best.bad || (c0.bad === best.bad && c0.cost < best.cost)) best = c0;
    }
    return best;
  }
  function matchCost(s, q) {
    // [違規?, 扣分]
    const sp = split(s, q),
      lv = q.map((p) => p.lv);
    let soft = sp.cost + 3 * Math.max(0, Math.max(...lv) - Math.min(...lv) - 1) ** 2;
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) soft += 3 * (s.met[key(q[i].id, q[j].id)] || 0) ** 1.5;
    return [sp.bad, soft];
  }

  // ---------- 預看：這輪剩下的人配不配得起來 ----------
  function lookahead(rest, cost) {
    const n = rest.length;
    if (n < 4 || n > 8) return [0, 0];
    if (n === 4) return cost(rest);
    let best = [9, 1e9];
    const take = (c) => {
      if (c[0] < best[0] || (c[0] === best[0] && c[1] < best[1])) best = c;
    };
    if (n === 8) {
      for (let i = 1; i < 8; i++)
        for (let j = i + 1; j < 8; j++)
          for (let k = j + 1; k < 8; k++) {
            const x = cost([rest[0], rest[i], rest[j], rest[k]]),
              y = cost(rest.filter((_, z) => z && z !== i && z !== j && z !== k));
            take([x[0] + y[0], x[1] + y[1]]);
          }
    } else {
      // 5~7 人：至少要湊得出一場好的
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++)
          for (let k = j + 1; k < n; k++)
            for (let l = k + 1; l < n; l++) take(cost([rest[i], rest[j], rest[k], rest[l]]));
    }
    return best;
  }

  // ---------- 選下一場 ----------
  // must：一定要在場的人，ban：不能選的人（都是換人時用）
  function pick(s, must = [], ban = []) {
    const wait = waiting(s).filter((p) => !must.includes(p.id));
    const need = 4 - must.length;
    const can = wait.filter((p) => !ban.includes(p.id));
    let fresh = can.filter((p) => !p.rest),
      tired = can.filter((p) => p.rest),
      forced = [];
    if (fresh.length < need) {
      // 休息夠的人不夠，才讓剛下場的補
      if (fresh.length + tired.length < need) return null;
      forced = fresh;
      fresh = tired;
    }
    // 場下只剩 4~5 個休息夠的人時，不放寬就會整晚同一組：允許最多 2 人連打，每人扣分
    const mix = !forced.length && !must.length && fresh.length <= 5;
    if (mix) fresh = [...fresh, ...tired];
    // 洗牌：同分時才不會永遠偏好名單前面的人
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }
    // 人太多時只看最該上場的 24 人，免得組合爆炸
    if (fresh.length > 24) fresh = fresh.sort((x, y) => x.g - y.g || y.w - x.w).slice(0, 24);
    const base = [...must.map((id) => P(s, id)), ...forced]; // 已經確定要上場的人
    const act = active(s);
    const least = minG(s); // 全體最少的場數，場上的人也算
    const notPlayedThisRound = act.filter((p) => p.g === least);
    const cap = waitCap(s); // 最多等幾場

    // 預看會反覆算到同樣的四個人，所以記下來
    const cache = new Map();
    const cost = (q) => {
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
      const again = mix ? q.filter((p) => p.rest).length : 0;
      if (again > 2) return;

      // 1. 場數：選完之後，這四個人比最少的人多出幾場（多 1 場以內不算）
      const leastAfter = notPlayedThisRound.every(inQ) ? Math.min(...act.map((p) => p.g + inQ(p))) : least;
      let gap = 0;
      for (const p of q) gap += Math.max(0, p.g + 1 - leastAfter - 1);
      if (best && gap > best[0]) return; // 已經輸了，不用再算

      // 2. 等待：slack 是沒被選到的人還能再等幾場，0 代表下一場一定要上
      let over = 0;
      const deadline = Array(cap + 1).fill(0); // deadline[n]：slack 剛好是 n 的人數
      for (const p of wait) {
        if (inQ(p)) continue;
        const slack = cap - p.w - 1;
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
      let [bad, soft] = cost(q);
      soft += again * AGAIN;
      if (notPlayedThisRound.length <= 12) {
        const left = notPlayedThisRound.filter((p) => !inQ(p));
        const [leftBad, leftSoft] = lookahead(left, cost);
        bad += leftBad;
        soft += leftSoft;
      }

      const score = [gap, over, bad, soft];
      if (!best || less(score, best)) {
        best = score;
        bestQ = q;
      }
    };

    // 從 fresh 挑人補滿 4 個，試遍所有組合
    const tryAll = (start, q) => {
      if (q.length === 4) return consider(q);
      for (let i = start; i <= fresh.length - (4 - q.length); i++) tryAll(i + 1, [...q, fresh[i]]);
    };
    tryAll(0, base);
    return bestQ && bestQ.map((p) => p.id);
  }

  // ---------- 動作 ----------
  function begin(s, court, ids, now) {
    const q = ids.map((id) => P(s, id)),
      sp = split(s, q),
      inQ = new Set(ids);
    for (const p of waiting(s))
      if (!inQ.has(p.id)) {
        p.w++;
        p.rest = false;
      }
    const waits = q.map((p) => p.w);
    for (const p of q) {
      p.g++;
      p.real++;
      p.mw = Math.max(p.mw || 0, p.w);
      p.w = 0;
      p.rest = false;
    }
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) {
        const k = key(ids[i], ids[j]);
        s.met[k] = (s.met[k] || 0) + 1;
      }
    for (const t of [sp.a, sp.b]) {
      const k = key(...t);
      s.mate[k] = (s.mate[k] || 0) + 1;
    }
    s.on[court] = { a: sp.a, b: sp.b, t: now, diff: sp.diff };
    return waits;
  }
  function refreshNext(s) {
    const ok =
      s.next && s.next.length === 4 && s.next.every((id) => P(s, id).status === 'in' && !playing(s).has(id));
    if (ok) return;
    s.next = waiting(s).filter((p) => !p.rest).length >= 6 ? pick(s) : null; // 人少時等打完再排
  }
  function fill(s, court, now) {
    // 空場補人
    refreshNext(s);
    const ids = s.next || pick(s);
    if (!ids) return null;
    s.next = null;
    const w = begin(s, court, ids, now);
    refreshNext(s);
    return w;
  }
  function start(s, order, now) {
    // 首輪：照報到順序
    for (let c = 0; c < s.on.length && order.length >= 4 * (c + 1); c++) {
      const ids = order.slice(4 * c, 4 * c + 4),
        sp = split(
          s,
          ids.map((id) => P(s, id)),
        );
      begin(s, c, ids, now);
    }
    for (const p of s.players) {
      p.w = 0;
    }
    refreshNext(s);
  }
  function release(s, court, now) {
    const m = s.on[court];
    if (!m) return;
    s.log.push({ c: (s.label || [])[court] || court + 1, a: m.a, b: m.b, t: m.t, e: now, diff: m.diff });
    s.on[court] = null;
    for (const id of [...m.a, ...m.b]) {
      P(s, id).w = 0;
      P(s, id).rest = true;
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
    const m = s.on[court],
      stay = [...m.a, ...m.b].filter((x) => x !== id);
    const p = P(s, id);
    undoCount(s, m);
    s.on[court] = null;
    for (const x of [...stay, id]) {
      P(s, x).g--;
      P(s, x).real--;
    }
    if (pause) p.status = 'pause';
    const ids = pick(s, stay, [id]);
    const re = ids || [...stay, id];
    if (!ids) p.status = 'in';
    const save = s.players.map((x) => [x.w, x.rest]);
    begin(s, court, re, m.t);
    s.players.forEach((x, i) => {
      if (!re.includes(x.id)) [x.w, x.rest] = save[i];
    });
    refreshNext(s);
    return !!ids;
  }
  function setStatus(s, id, status) {
    const p = P(s, id);
    if (p.status === status) return;
    if (status === 'in') {
      const o = active(s);
      if (o.length) p.g = Math.max(p.g, Math.min(...o.map((x) => x.g)));
      p.w = 0;
      p.rest = false;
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
    finish,
    fill,
    release,
    swap,
    setStatus,
    add,
    refreshNext,
    waiting,
    playing,
    active,
    waitCap,
    split,
    pick,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
