// 畫面與操作。排場邏輯都在 engine.js，這裡只負責顯示、按鈕和存檔。
// 流程：acts 裡的動作改變狀態 A，然後 render() 依狀態重畫整頁。
{
  const $ = (i) => document.getElementById(i),
    esc = (t) => String(t).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const SAMPLE = `場地：4面
人數：32名如下

01. 小明 5
02. 小華7
03. 小美 4
04. 阿德 5
05. 小強 6
06. 阿寶4
07. 小玉3
08. 阿雄3
09. 阿虎 5
10. 阿輝 6
11. 小靜 6
12. 阿福 5
13. Kevin 7
14. Amy 4
15. Jack6
16. Lily4
17. Leo 6
18. Mia 5
19. Ben 4
20. Zoe 7
21. Sam 4
22. Ivy 7
23. Max 7
24. 老王 9
25. 阿嬌5
26. 老陳 8
27. 小芳 3
28. 阿勇 5
29. 阿珠 5
30. Eric 6
31. Gina 7
32. Hank 5
~~~~~~~~~~~~~
候補：
01. `;
  const KEY = 'badminton-v2'; // 欄位改名後舊存檔不相容，換新的 key
  let A = { text: SAMPLE, set: null, s: null, undo: [], tab: 'court' },
    lock = {},
    assignState = null,
    tt;
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(A));
    } catch {}
  };
  const toast = (t) => {
    $('toast').textContent = t;
    $('toast').hidden = false;
    clearTimeout(tt);
    tt = setTimeout(() => ($('toast').hidden = true), 3200);
  };
  const N = (id) => A.s.players[id],
    nm = (id) => esc(N(id).name),
    sum = (t) => t.reduce((a, i) => a + N(i).lv, 0);
  const mark = () => {
    A.undo.push(JSON.stringify(A.s));
    if (A.undo.length > 12) A.undo.shift();
  };
  const LINES =
    '<svg viewBox="0 0 134 68" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width=".7" preserveAspectRatio="none"><path d="M3 3H131V65H3ZM3 7.5H131M3 60.5H131M10.500 3V65M123.500 3V65M47 3V65M87 3V65M3 34H47M87 34H131"/><path d="M67 0V68" stroke-width="1.6" stroke-opacity="1" stroke-dasharray="1.6 .8"/></svg>';
  const dlg = (h, btns) => {
    $('dlg').innerHTML =
      h +
      '<div class="b">' +
      btns.map(([a, t, c, dis]) => `<button class="${c || ''}" data-act="${a}" ${dis ? 'disabled' : ''}>${t}</button>`).join('') +
      '<button data-act="close">取消</button></div>';
    if (!$('dlg').open) $('dlg').showModal();
  };

  // 點名畫面。補等級的輸入框只在 setup() 重建；改值時只呼叫 setupRest()，輸入框才不會失去焦點
  function setup() {
    const u = A.set;
    $('ready').hidden = !u;
    if (!u) return;
    const fixing = u.players.some((p) => p.lv === null || p.fix);
    $('lvfix').innerHTML = fixing
      ? `<p class="bad" id="lvfixmsg" style="margin-top:12px">這幾位沒寫等級，請補上：</p>` +
        u.players
          .map((p, i) =>
            p.lv === null || p.fix
              ? `<label class="row" style="margin-top:8px"><span style="flex:1">${esc(p.name)}</span><input style="width:96px" type="number" inputmode="decimal" id="fix${i}" data-fix="${i}" value="${p.lv ?? ''}"></label>`
              : '',
          )
          .join('')
      : '';
    setupRest();
  }
  function setupRest() {
    const u = A.set;
    $('cn').textContent = u.courts;
    const miss = u.players.filter((p) => p.lv === null);
    if ($('lvfixmsg')) $('lvfixmsg').hidden = !miss.length;
    $('roll').innerHTML = u.players
      .map((p, i) => {
        const o = u.order.indexOf(i);
        return `<button data-act="roll" data-i="${i}" aria-pressed="${o >= 0}" class="${o < 0 ? '' : 'on'}"><b>${esc(p.name)}</b><span>${p.lv ?? '?'}</span><small>${o < 0 ? '還沒到' : '已到／可排隊'}</small></button>`;
      })
      .join('');
    $('start').disabled = miss.length > 0;
    $('startmsg').textContent = `已到 ${u.order.length} 人` + (miss.length > 0 ? '，請先補上等級' : '（開打後再指定場上人員）');
  }
  function renderAssignDialog() {
    if (!assignState || !A.s) return;
    const s = A.s,
      c = assignState.court,
      w = Engine.waiting(s),
      valid = new Set(w.map((p) => p.id));
    assignState.picked = assignState.picked.filter((id) => valid.has(id));
    const picked = assignState.picked,
      selSet = new Set(picked);
    const grid = w.length
      ? '<div class="assign-grid">' +
        w
          .sort((a, b) => b.waited - a.waited || a.id - b.id)
          .map(
            (p) =>
              `<button data-act="pickplayer" data-i="${p.id}" aria-pressed="${selSet.has(p.id)}" class="${selSet.has(p.id) ? 'sel' : ''}"><b>${esc(p.name)}</b><span>${p.lv}</span><small>${selSet.has(p.id) ? '已選取' : p.justOff ? '剛下場' : p.playedCount ? '等了 ' + p.waited + ' 場' : '場下等待'}</small></button>`,
          )
          .join('') +
        '</div>'
      : '<p class="dim" style="margin-top:12px">目前沒有在場下等待的球友</p>';
    const preview =
      picked.length === 4
        ? (() => {
            const t = Engine.split(s, picked.map(N));
            return `<p style="margin-top:12px"><b>分隊預覽：</b>${names(t.a)}（${sum(t.a)}）對 ${names(t.b)}（${sum(t.b)}）</p>`;
          })()
        : '';
    dlg(
      `<h2>指定 ${s.label[c]} 場上場人員</h2><p class="dim">請從場下等待的球友中點選 4 人（已選 ${picked.length} / 4 人）</p>${grid}${preview}`,
      [['confirmassign', `確認上場（${picked.length}/4）`, 'go', picked.length !== 4]],
    );
  }
  function names(t) {
    return t.map(nm).join('、');
  }
  function stats() {
    const s = A.s,
      d = A.asc ? 1 : -1;
    return s.players
      .filter((p) => p.status === 'in' || p.playedCount)
      .map((p) => ({
        ...p,
        met: Object.keys(s.met).filter((k) => s.met[k] > 0 && k.split('-').includes(String(p.id))).length,
      }))
      .sort((a, b) => d * (a.playedCount - b.playedCount) || a.id - b.id);
  }
  function render() {
    const s = A.s;
    $('v-setup').hidden = !!s;
    document.querySelector('nav').hidden = !s;
    $('undo').hidden = !s || !A.undo.length;
    for (const t of ['court', 'list', 'stats', 'log']) {
      $('v-' + t).hidden = !s || A.tab !== t;
      document.querySelector(`[data-tab=${t}]`).setAttribute('aria-current', A.tab === t);
    }
    if (!s) {
      $('sub').textContent = '貼上接龍，點名後開打';
      setup();
      save();
      return;
    }
    const act = Engine.active(s),
      w = Engine.waiting(s),
      cap = Engine.maxWait(s),
      now = Date.now();
    $('sub').textContent =
      `在場 ${act.length} 人，${s.courts.length} 面場，已開 ${s.log.length + s.courts.filter((x) => x).length} 場`;
    if (s.next) {
      const teams = Engine.split(s, s.next.map(N));
      $('nextt').innerHTML = `${names(teams.a)}<i>對</i>${names(teams.b)}`;
    } else
      $('nextt').textContent =
        w.length >= 4 || s.courts.some((x) => x) ? '場下人不多，有場打完再決定' : '人數不足';
    $('courts').innerHTML = s.courts
      .map((m, c) => {
        const l = s.label[c];
        if (!m)
          return `<div><div class="top"><b>${l} 場</b><button data-act="drop" data-c="${c}">收掉這面場</button></div><div class="court">${LINES}<div class="empty"><div class="empty-actions"><button class="go" data-act="openassign" data-c="${c}">指定場上 4 人</button><button class="ghost" data-act="fill" data-c="${c}" ${w.length < 4 ? 'disabled' : ''}>${w.length < 4 ? '等待人數不足 4 人' : '開新的一場'}</button></div></div></div></div>`;
        const side = (t) =>
          `<div class="side">${t.map((i) => `<button data-act="who" data-c="${c}" data-i="${i}" title="換人或暫停"><span>${nm(i)}</span><small>${N(i).lv} 級</small></button>`).join('')}</div>`;
        return `<div><div class="top"><b>${l} 場</b><span class="dim">等級 ${sum(m.a)}：${sum(m.b)}，已打 <span data-t="${m.t}">${Math.max(0, Math.floor((now - m.t) / 6e4))}</span> 分</span><button data-act="close1" data-c="${c}">收場</button></div><div class="court">${LINES}${side(m.a)}${side(m.b)}</div><button class="go" data-act="done" data-c="${c}" ${lock[c] > now ? 'disabled' : ''}>${lock[c] > now ? '換好了' : '打完，換下一組'}</button></div>`;
      })
      .join('');
    $('waith').textContent = `場下等待 ${w.length} 人`;
    const nx = new Set(s.next || []);
    $('wait').innerHTML =
      [...w]
        .sort((a, b) => nx.has(b.id) - nx.has(a.id) || b.waited - a.waited)
        .map(
          (p) =>
            `<span class="${p.waited >= cap ? 'hot' : ''}">${esc(p.name)}<small>${nx.has(p.id) ? '預備' : p.justOff ? '剛下場' : '等了 ' + p.waited + ' 場'}</small></span>`,
        )
        .join('') || '<p class="dim">沒有人在等</p>';
    const on = Engine.onCourtIds(s);
    $('list').innerHTML = [...s.players]
      .sort((a, b) => (a.status !== 'in') - (b.status !== 'in') || a.id - b.id)
      .map(
        (p) =>
          `<div class="li ${p.status === 'in' ? '' : 'off'}"><button data-act="edit" data-i="${p.id}" style="border:0;background:none;text-align:left;padding:4px 0"><b>${esc(p.name)}</b> <span class="dim">${p.lv} 級，${p.status === 'late' ? '還沒到' : p.status !== 'in' ? '暫停' : on.has(p.id) ? '場上' : '等了 ' + p.waited + ' 場'}</span></button><span class="n">${p.playedCount}<small> 場</small></span>${p.status === 'in' ? `<button data-act="pause" data-i="${p.id}" ${on.has(p.id) ? 'disabled' : ''}>暫停</button>` : `<button class="go" data-act="back" data-i="${p.id}">${p.status === 'late' ? '到了' : '回來'}</button>`}</div>`,
      )
      .join('');
    $('backup').innerHTML = s.backup.length
      ? '<span class="dim">候補：</span>' +
        s.backup
          .map((b, i) => `<button data-act="bk" data-i="${i}">${esc(b.name)} ${b.lv ?? ''}</button>`)
          .join('')
      : '';
    const pl = act.filter((p) => p.playedCount),
      met = pl.map(
        (p) => Object.keys(s.met).filter((k) => s.met[k] > 0 && k.split('-').includes(String(p.id))).length,
      );
    const re = act.map((p) => p.playedCount);
    $('stat').innerHTML = [
      [s.log.length, '場已打完'],
      [re.length ? `${Math.min(...re)}–${Math.max(...re)}` : '0', '每人上場次數'],
      [met.length ? (met.reduce((a, b) => a + b, 0) / met.length).toFixed(1) : '0', '平均同場過幾人'],
    ]
      .map(([a, b]) => `<div><b>${a}</b><span class="dim">${b}</span></div>`)
      .join('');
    const st = stats(),
      top = Math.max(1, ...st.map((p) => p.playedCount));
    $('sort').textContent = A.asc ? '目前：少到多' : '目前：多到少';
    const ct = {};
    re.forEach((n) => (ct[n] = (ct[n] || 0) + 1));
    $('dist').textContent =
      '在場的人：' +
      Object.keys(ct)
        .sort((a, b) => b - a)
        .map((n) => `${n} 場有 ${ct[n]} 人`)
        .join('、') +
      '。正在打的那場也算在內。';
    $('bars').innerHTML = st
      .map(
        (p) =>
          `<div class="br"><b>${esc(p.name)}</b><span><i style="width:${(p.playedCount / top) * 100}%"></i></span><strong>${p.playedCount} 場</strong><small>${p.lv} 級，同場過 ${p.met} 人，最久等 ${Math.max(p.maxWaited, p.waited)} 場${p.status === 'in' ? '' : '，暫停中'}</small></div>`,
      )
      .join('');
    $('log').innerHTML =
      [...s.log]
        .reverse()
        .map(
          (m) =>
            `<div><span class="dim">${m.c} 場<br>${Math.max(1, Math.round((m.e - m.t) / 6e4))} 分</span><span>${names(m.a)}（${m.sumA}）<br>對 ${names(m.b)}（${m.sumB}）</span></div>`,
        )
        .join('') || '<p class="dim">還沒有打完的場次</p>';
    save();
  }
  const show = (o) => {
    A.tab = o;
    render();
    scrollTo(0, 0);
  };
  function free(c) {
    const s = A.s;
    mark();
    if (s.courts[c]) Engine.release(s, c, Date.now());
    s.courts.splice(c, 1);
    s.label.splice(c, 1);
    lock = {};
    Engine.refreshNext(s);
  }
  const acts = {
    read() {
      if (A.set && A.set.order.length)
        return dlg(
          `<h2>重新讀取名單？</h2><p class="dim">已經點名 ${A.set.order.length} 人，重新讀取會清掉點名。</p>`,
          [['reread', '重新讀取', 'go']],
        );
      acts.reread();
    },
    reread() {
      if ($('dlg').open) $('dlg').close();
      const r = Engine.parse($('paste').value);
      if (!r.players.length) {
        $('readmsg').textContent = '讀不到名單，每行要像「01. 小明 5」';
        return;
      }
      A.set = {
        courts: r.courts || 4,
        players: r.players.map((p) => ({ ...p, fix: p.lv === null })),
        backup: r.backup,
        order: [],
      };
      $('readmsg').textContent =
        `讀到 ${r.players.length} 人` +
        (r.backup.length ? `、候補 ${r.backup.length} 人` : '') +
        (r.courts ? `、${r.courts} 面場` : '，沒寫場地數，先當 4 面') +
        (r.stated && r.stated !== r.players.length ? `。接龍寫 ${r.stated} 名，數字不同，請確認` : '');
    },
    clear() {
      $('paste').value = '';
      A.text = '';
      A.set = null;
      $('readmsg').textContent = '';
      $('paste').focus();
    },
    cm() {
      A.set.courts = Math.max(1, A.set.courts - 1);
    },
    cp() {
      A.set.courts = Math.min(12, A.set.courts + 1);
    },
    roll(d) {
      const o = A.set.order,
        k = o.indexOf(+d.i);
      k < 0 ? o.push(+d.i) : o.splice(k, 1);
    },
    all() {
      const o = A.set.order;
      for (let i = 0; i < A.set.players.length; i++) if (!o.includes(i)) o.push(i);
    },
    none() {
      A.set.order = [];
    },
    start() {
      const u = A.set;
      A.s = Engine.create(
        u.players.map((p, i) => ({ name: p.name, lv: p.lv, status: u.order.includes(i) ? 'in' : 'late' })),
        u.courts,
      );
      A.s.label = A.s.courts.map((_, i) => i + 1);
      A.s.backup = u.backup;
      Engine.start(A.s, [], Date.now());
      A.undo = [];
      A.tab = 'court';
      scrollTo(0, 0);
    },
    openassign(d) {
      assignState = { court: +d.c, picked: [] };
      renderAssignDialog();
    },
    pickplayer(d) {
      if (!assignState) return;
      const id = +d.i,
        k = assignState.picked.indexOf(id);
      if (k >= 0) assignState.picked.splice(k, 1);
      else if (assignState.picked.length < 4) assignState.picked.push(id);
      else return toast('最多選 4 人，請先取消其中一位');
      renderAssignDialog();
    },
    confirmassign() {
      if (!assignState || assignState.picked.length !== 4) return;
      const c = assignState.court;
      mark();
      if (!Engine.assign(A.s, c, assignState.picked, Date.now())) {
        A.undo.pop();
        toast('指定上場失敗');
      } else toast(`${A.s.label[c]} 場已開打`);
      assignState = null;
      $('dlg').close();
    },
    done(d) {
      const c = +d.c;
      if (lock[c] > Date.now()) return;
      mark();
      const ok = Engine.finish(A.s, c, Date.now());
      lock[c] = Date.now() + 800;
      setTimeout(render, 850);
      toast(ok ? `${A.s.label[c]} 場換好了，按錯可以按右上角復原` : '等待人數不足，先空著');
    },
    fill(d) {
      mark();
      if (!Engine.fill(A.s, +d.c, Date.now())) {
        A.undo.pop();
        toast('等待人數不足 4 人');
      }
    },
    undo() {
      if (A.undo.length) {
        A.s = JSON.parse(A.undo.pop());
        lock = {};
        toast('已復原上一步');
      }
    },
    who(d) {
      dlg(`<h2>${nm(+d.i)}</h2><p class="dim">換下來後，由系統補上最適合的人，這場不算他上場。</p>`, [
        [`swap" data-p="0" data-c="${d.c}" data-i="${d.i}`, '換下來，繼續排隊', 'go'],
        [`swap" data-p="1" data-c="${d.c}" data-i="${d.i}`, '換下來，暫停休息'],
      ]);
    },
    swap(d) {
      mark();
      const ok = Engine.swap(A.s, +d.c, +d.i, d.p === '1', Date.now());
      if (!ok) {
        A.undo.pop();
        toast('場下沒有人可以換');
      } else toast('已換人');
      $('dlg').close();
    },
    close() {
      assignState = null;
      $('dlg').close();
    },
    close1(d) {
      dlg(`<h2>${A.s.label[d.c]} 場打完就收？</h2><p class="dim">這場會記入紀錄，之後不再排這面場。</p>`, [
        [`drop" data-c="${d.c}`, '打完並收場', 'go'],
      ]);
    },
    drop(d) {
      $('dlg').open && $('dlg').close();
      if (A.s.courts.length < 2) return toast('至少要留一面場');
      free(+d.c);
    },
    addcourt() {
      const s = A.s;
      mark();
      s.courts.push(null);
      s.label.push(Math.max(...s.label) + 1);
      if (Engine.waiting(s).filter((p) => !p.justOff).length >= 4) Engine.fill(s, s.courts.length - 1, Date.now());
    },
    pause(d) {
      mark();
      Engine.setStatus(A.s, +d.i, 'pause');
      toast(N(+d.i).name + ' 暫停');
    },
    back(d) {
      mark();
      Engine.setStatus(A.s, +d.i, 'in');
      toast(N(+d.i).name + ' 加入排隊');
    },
    bk(d) {
      const b = A.s.backup[d.i];
      if (b.lv === null) {
        $('an').value = b.name;
        $('al').focus();
        return;
      }
      mark();
      A.s.backup.splice(d.i, 1);
      Engine.add(A.s, b.name, b.lv);
      toast(b.name + ' 加入排隊');
    },
    edit(d) {
      dlg(
        `<h2>${nm(+d.i)}</h2><label>等級<input id="el" type="number" inputmode="decimal" min="1" max="20" step="0.5" value="${N(+d.i).lv}"></label>`,
        [[`lv" data-i="${d.i}`, '儲存', 'go']],
      );
    },
    lv(d) {
      const v = parseFloat($('el').value);
      if (!(v > 0)) return;
      mark();
      N(+d.i).lv = v;
      A.s.next = null;
      Engine.refreshNext(A.s);
      $('dlg').close();
    },
    reset() {
      dlg('<h2>要重置嗎？</h2><p class="dim">重置後不能復原。</p>', [
        ['wipe', '全部清空，包含接龍名單', 'go'],
        ...(A.s ? [['again', '只清比賽，留名單重新點名']] : []),
      ]);
    },
    wipe() {
      A = { text: '', set: null, s: null, undo: [], tab: 'court' };
      lock = {};
      $('paste').value = '';
      $('readmsg').textContent = '';
      $('dlg').close();
      toast('已全部清空');
      scrollTo(0, 0);
    },
    again() {
      const s = A.s;
      A.set = {
        courts: s.courts.length,
        players: s.players.map((p) => ({ name: p.name, lv: p.lv })),
        backup: s.backup,
        order: [],
      };
      A.s = null;
      A.undo = [];
      A.tab = 'court';
      lock = {};
      $('readmsg').textContent = `名單 ${A.set.players.length} 人`;
      $('dlg').close();
      toast('比賽已清除，請重新點名');
      scrollTo(0, 0);
    },
    sort() {
      A.asc = !A.asc;
    },
    copystat() {
      (
        navigator.clipboard?.writeText(
          '上場次數\n' +
            stats()
              .map((p) => `${p.name} ${p.playedCount} 場`)
              .join('\n'),
        ) || Promise.reject()
      ).then(
        () => toast('已複製，可以貼到 LINE'),
        () => toast('這個瀏覽器不能複製'),
      );
    },
    copy() {
      const s = A.s,
        t = (m) => `${m.a.map((i) => N(i).name).join('、')} 對 ${m.b.map((i) => N(i).name).join('、')}`;
      const x = s.courts.map((m, c) => m && `${s.label[c]} 場：${t(m)}`).filter(Boolean);
      if (s.next) x.push('下一組：' + t(Engine.split(s, s.next.map(N))));
      (navigator.clipboard?.writeText(x.join('\n')) || Promise.reject()).then(
        () => toast('已複製，可以貼到 LINE'),
        () => toast('這個瀏覽器不能複製'),
      );
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tab) return show(b.dataset.tab);
    const f = acts[b.dataset.act];
    if (f) {
      f(b.dataset);
      if (b.dataset.act !== 'openassign' && b.dataset.act !== 'pickplayer') render();
    }
  });
  $('paste').addEventListener('input', (e) => {
    A.text = e.target.value;
    save();
  });
  $('lvfix').addEventListener('change', (e) => {
    const i = e.target.dataset.fix,
      v = parseFloat(e.target.value);
    A.set.players[i].lv = v > 0 ? v : null;
    setupRest();
    save();
  });
  $('addf').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = $('an').value.trim(),
      v = parseFloat($('al').value);
    if (!n || !(v > 0)) return toast('名字和等級都要填');
    mark();
    A.s.backup = A.s.backup.filter((b) => b.name !== n);
    Engine.add(A.s, n, v);
    $('an').value = $('al').value = '';
    toast(n + ' 加入排隊');
    render();
  });
  setInterval(
    () =>
      document
        .querySelectorAll('[data-t]')
        .forEach((x) => (x.textContent = Math.floor((Date.now() - x.dataset.t) / 6e4))),
    15000,
  );
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    if (o) A = { ...A, ...o };
  } catch {}
  $('paste').value = A.text;
  if (!A.s && !A.set && A.text.trim()) acts.read();
  render();
}
