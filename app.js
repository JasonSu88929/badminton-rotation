// 畫面與操作：支援繳費報到、開打後手動指定場上人員、中途補登記繳費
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
  const KEY = 'badminton-v2';
  let A = { text: SAMPLE, set: null, s: null, undo: [], tab: 'court' },
    lock = {},
    assignState = null,
    bindState = null,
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

  function names(t) {
    return t.map(nm).join('、');
  }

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
    const paidSet = new Set(u.paid || u.order || []);
    const miss = u.players.filter((p) => p.lv === null);
    if ($('lvfixmsg')) $('lvfixmsg').hidden = !miss.length;
    $('roll').innerHTML = u.players
      .map((p, i) => {
        const isPaid = paidSet.has(i);
        return `<button data-act="roll" data-i="${i}" aria-pressed="${isPaid}" class="${isPaid ? 'on' : ''}"><b>${esc(p.name)}</b><span>${p.lv ?? '?'}</span><small>${isPaid ? '已繳費' : '未繳費'}</small></button>`;
      })
      .join('');
    $('start').disabled = miss.length > 0;
    $('startmsg').textContent =
      `已繳費 ${paidSet.size} / ${u.players.length} 人` +
      (miss.length > 0 ? '，請先補齊缺漏的等級' : '（開始後再指定場上人員，亦可隨時補登記繳費）');
  }

  function renderAssignDialog() {
    if (!assignState || !A.s) return;
    const s = A.s;
    const c = assignState.court;
    const w = Engine.waiting(s);
    const validWaitIds = new Set(w.map((p) => p.id));
    assignState.picked = assignState.picked.filter((id) => validWaitIds.has(id));
    const picked = assignState.picked;
    const pickedSet = new Set(picked);

    const grid = w.length
      ? `<div class="grid-cards" style="margin-top:12px">` +
        w
          .sort((a, b) => b.waited - a.waited || a.id - b.id)
          .map((p) => {
            const sel = pickedSet.has(p.id);
            return `<button data-act="pickplayer" data-i="${p.id}" aria-pressed="${sel}" class="${sel ? 'sel' : ''}"><b>${esc(p.name)}</b><span>${p.lv}</span><small>${sel ? '已選取' : p.justOff ? '剛下場' : p.playedCount ? '等了 ' + p.waited + ' 場' : '尚未上場'}</small></button>`;
          })
          .join('') +
        `</div>`
      : `<p class="dim" style="margin-top:12px">目前沒有已繳費且在場下等待的球友。</p>`;

    let preview = '';
    if (picked.length === 4) {
      const opts = Engine.splitOptions(s, picked.map(N));
      const idx = assignState.splitIdx % opts.length;
      const team = opts[idx];
      preview = `<div class="pick-preview"><div><div class="dim">分隊預覽（差 ${team.diff}）</div><strong>${names(team.a)}（${sum(team.a)}）對 ${names(team.b)}（${sum(team.b)}）</strong></div><button data-act="cyclesplit">切換分隊</button></div>`;
    }

    const needMoreHint =
      w.length < 4
        ? `<p class="bad" style="margin-top:10px;font-size:14px">目前場下已繳費等待人數不足 4 人，請先到「繳費」分頁補登記已付費球友。</p>`
        : '';

    dlg(
      `<h2>指定 ${s.label[c]} 場上場人員</h2><p class="dim">請從已繳費且等待中的球友中點選 4 人（已選 ${picked.length} / 4 人）</p>${needMoreHint}${grid}${preview}`,
      [
        ['confirmassign', `確認安排上 ${s.label[c]} 場（${picked.length}/4）`, 'go', picked.length !== 4],
        ['gocheckin', '去「繳費」分頁補登記'],
      ],
    );
  }

  function renderBindDialog() {
    if (!bindState || !A.s) return;
    const s = A.s,
      on = Engine.onCourtIds(s),
      used = new Set((s.bindings || []).flat()),
      act = Engine.active(s);
    const validIds = new Set(act.filter((p) => !used.has(p.id)).map((p) => p.id));
    bindState.picked = bindState.picked.filter((id) => validIds.has(id));
    const picked = bindState.picked,
      selSet = new Set(picked);

    const grid = act.length
      ? '<div class="grid-cards" style="margin-top:12px">' +
        [...act]
          .sort((a, b) => on.has(a.id) - on.has(b.id) || a.id - b.id)
          .map((p) => {
            const isUsed = used.has(p.id),
              sel = selSet.has(p.id),
              st = isUsed ? '已在其他綁定' : sel ? '已選取' : on.has(p.id) ? '目前場上' : p.justOff ? '剛下場' : '場下等待';
            return `<button data-act="pickbind" data-i="${p.id}" aria-pressed="${sel}" class="${sel ? 'sel' : isUsed ? 'muted' : ''}" ${isUsed ? 'disabled' : ''}><b>${esc(p.name)}</b><span>${p.lv}</span><small>${st}</small></button>`;
          })
          .join('') +
        '</div>'
      : '<p class="dim" style="margin-top:12px">目前沒有已繳費在場的球友。</p>';

    const ruleText =
      picked.length < 2
        ? `請點選 2～4 位下次要綁一起的球友（已選 ${picked.length} 人）`
        : picked.length === 2
          ? `<strong>2 人同隊：</strong>${names(picked)} 下次將強制分在同一隊搭檔（系統自動補另外 2 位對手）`
          : picked.length === 3
            ? `<strong>3 人同場：</strong>${names(picked)} 下次將強制排在同一場（系統自動補第 4 位球友）`
            : `<strong>4 人同場：</strong>${names(picked)} 下次將直接這 4 人排在同一場開打`;

    dlg(
      `<h2>綁隊友（下次一起上場）</h2><p class="dim">點選 2、3 或 4 位球友；設定後為一次性綁定，下次一起上場後會自動解除。</p>${grid}<div class="bind-hint">${ruleText}</div>`,
      [['confirmbind', `確認綁定（${picked.length} 人）`, 'go', picked.length < 2 || picked.length > 4]],
    );
  }

  function renderBindings(s, on) {
    const list = s.bindings || [];
    $('bindings').hidden = !list.length;
    if (!list.length) return;
    $('bindings').innerHTML =
      '<div class="bh">已預約綁定（下次一起上場後自動解除）</div><div class="blist">' +
      list
        .map((g, idx) => {
          const mode = g.length === 2 ? '同隊' : '同場';
          const anyOff = g.some((id) => N(id).status !== 'in');
          const anyOnCourt = g.some((id) => on.has(id));
          const anyJustOff = g.some((id) => N(id).justOff);
          const status = anyOff
            ? '<small class="bad">有成員未在場／暫停</small>'
            : anyOnCourt
              ? '<small>等場上結束</small>'
              : anyJustOff
                ? '<small>等剛下場休息</small>'
                : '<small class="ready">已就緒，下次優先排</small>';
          return `<div class="bchip"><span><b>${names(g)}</b> <small>（${g.length} 人${mode}）</small> ${status}</span><button data-act="unbind" data-i="${idx}" aria-label="取消綁定">✕</button></div>`;
        })
        .join('') +
      '</div>';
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

  function renderCheckin(s, on) {
    const unpaid = s.players.filter((p) => !p.paid);
    const paid = s.players.filter((p) => p.paid);
    $('checkin-summary').textContent = `已繳費 ${paid.length} / ${s.players.length} 人，尚未繳費 ${unpaid.length} 人。登記後會從目前最少的場數接續排隊。`;
    $('unpaid-grid').innerHTML = unpaid.length
      ? unpaid
          .map(
            (p) =>
              `<button data-act="pay" data-i="${p.id}"><b>${esc(p.name)}</b><span>${p.lv}</span><small>點此登記繳費</small></button>`,
          )
          .join('')
      : '<p class="dim">名單上的球友皆已繳費</p>';

    $('checkin-backup').innerHTML = s.backup.length
      ? '<span class="dim">候補名單（點擊直接繳費加入）：</span>' +
        s.backup
          .map((b, i) => `<button data-act="bk" data-i="${i}">${esc(b.name)} ${b.lv ?? ''}</button>`)
          .join('')
      : '';

    $('paid-grid').innerHTML = paid.length
      ? paid
          .map((p) => {
            const st =
              p.status === 'pause'
                ? '已繳費・暫停中'
                : on.has(p.id)
                  ? '已繳費・場上'
                  : p.playedCount
                    ? `已繳費・已打 ${p.playedCount} 場`
                    : '已繳費・等待中';
            return `<button data-act="paidcard" data-i="${p.id}" class="on${p.status === 'pause' ? ' muted' : ''}"><b>${esc(p.name)}</b><span>${p.lv}</span><small>${st}</small></button>`;
          })
          .join('')
      : '<p class="dim">尚無已繳費球友</p>';
  }

  function render() {
    const s = A.s;
    $('v-setup').hidden = !!s;
    document.querySelector('nav').hidden = !s;
    $('undo').hidden = !s || !A.undo.length;
    for (const t of ['court', 'checkin', 'list', 'stats', 'log']) {
      $('v-' + t).hidden = !s || A.tab !== t;
      document.querySelector(`[data-tab=${t}]`).setAttribute('aria-current', A.tab === t);
    }
    if (!s) {
      $('sub').textContent = '貼上接龍，先登記已繳費人員';
      setup();
      save();
      return;
    }
    const act = Engine.active(s),
      w = Engine.waiting(s),
      cap = Engine.maxWait(s),
      on = Engine.onCourtIds(s),
      unpaidCount = s.players.filter((p) => !p.paid).length,
      now = Date.now();

    $('nav-checkin').textContent = unpaidCount ? `繳費(${unpaidCount})` : '繳費';
    $('sub').textContent =
      `已繳費在場 ${act.length} 人（未繳 ${unpaidCount} 人），${s.courts.length} 面場，已開 ${s.log.length + s.courts.filter((x) => x).length} 場`;

    if (s.next) {
      const teams = Engine.split(s, s.next.map(N));
      $('nextt').innerHTML = `${names(teams.a)}<i>對</i>${names(teams.b)}`;
    } else {
      $('nextt').textContent =
        w.length >= 4 || s.courts.some((x) => x)
          ? '請在空場手動指定上場人員，或等有場打完再排'
          : '已繳費等待人數不足 4 人，請先補登記繳費';
    }
    renderBindings(s, on);

    $('courts').innerHTML = s.courts
      .map((m, c) => {
        const l = s.label[c];
        if (!m)
          return `<div><div class="top"><b>${l} 場</b><button data-act="drop" data-c="${c}">收掉這面場</button></div><div class="court">${LINES}<div class="empty"><div class="empty-actions"><button class="go" data-act="openassign" data-c="${c}">指定場上 4 人</button><button class="ghost" data-act="fill" data-c="${c}" ${w.length < 4 ? 'disabled' : ''}>系統自動排</button></div>${w.length < 4 ? `<small style="background:var(--mat);padding:2px 6px">目前場下已繳費等待 ${w.length} 人</small>` : ''}</div></div></div>`;
        const side = (t) =>
          `<div class="side">${t.map((i) => `<button data-act="who" data-c="${c}" data-i="${i}" title="換人或暫停"><span>${nm(i)}</span><small>${N(i).lv} 級</small></button>`).join('')}</div>`;
        return `<div><div class="top"><b>${l} 場</b><span class="dim">等級 ${sum(m.a)}：${sum(m.b)}，已打 <span data-t="${m.t}">${Math.max(0, Math.floor((now - m.t) / 6e4))}</span> 分</span><button data-act="close1" data-c="${c}">收場</button></div><div class="court">${LINES}${side(m.a)}${side(m.b)}</div><button class="go" data-act="done" data-c="${c}" ${lock[c] > now ? 'disabled' : ''}>${lock[c] > now ? '換好了' : '打完，換下一組'}</button></div>`;
      })
      .join('');

    $('waith').textContent = `場下等待 ${w.length} 人（已繳費）`;
    const nx = new Set(s.next || []);
    const boundIds = new Set((s.bindings || []).flat());
    $('wait').innerHTML =
      [...w]
        .sort((a, b) => nx.has(b.id) - nx.has(a.id) || b.waited - a.waited)
        .map(
          (p) =>
            `<span class="${p.waited >= cap ? 'hot' : ''}${boundIds.has(p.id) ? ' bound' : ''}">${esc(p.name)}<small>${nx.has(p.id) ? '預備' : p.justOff ? '剛下場' : '等了 ' + p.waited + ' 場'}${boundIds.has(p.id) ? '・已綁' : ''}</small></span>`,
        )
        .join('') || '<p class="dim">沒有人在等</p>';

    renderCheckin(s, on);

    $('list').innerHTML = [...s.players]
      .sort((a, b) => (a.status !== 'in') - (b.status !== 'in') || (a.paid !== b.paid ? b.paid - a.paid : a.id - b.id))
      .map(
        (p) =>
          `<div class="li ${p.status === 'in' ? '' : 'off'}"><button data-act="edit" data-i="${p.id}" style="border:0;background:none;text-align:left;padding:4px 0"><b>${esc(p.name)}</b> <span class="dim">${p.lv} 級，${!p.paid ? '未繳費' : p.status !== 'in' ? '已繳費・暫停' : on.has(p.id) ? '已繳費・場上' : '已繳費・等了 ' + p.waited + ' 場'}</span></button><span class="n">${p.playedCount}<small> 場</small></span>${p.status === 'in' ? `<button data-act="pause" data-i="${p.id}" ${on.has(p.id) ? 'disabled' : ''}>暫停</button>` : `<button class="go" data-act="back" data-i="${p.id}">${!p.paid ? '登記繳費' : '回來'}</button>`}</div>`,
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
      (Object.keys(ct).length
        ? Object.keys(ct)
            .sort((a, b) => b - a)
            .map((n) => `${n} 場有 ${ct[n]} 人`)
            .join('、') + '。正在打的那場也算在內。'
        : '尚無在場人員。');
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
      if (A.set && (A.set.paid || []).length)
        return dlg(
          `<h2>重新讀取名單？</h2><p class="dim">已經登記 ${A.set.paid.length} 人繳費，重新讀取會清掉目前的繳費勾選。</p>`,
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
        paid: [],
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
      const paid = A.set.paid || (A.set.paid = []);
      const idx = +d.i,
        k = paid.indexOf(idx);
      k < 0 ? paid.push(idx) : paid.splice(k, 1);
    },
    all() {
      A.set.paid = A.set.players.map((_, i) => i);
    },
    none() {
      A.set.paid = [];
    },
    start() {
      const u = A.set;
      const paidSet = new Set(u.paid || u.order || []);
      A.s = Engine.create(
        u.players.map((p, i) => ({
          name: p.name,
          lv: p.lv,
          status: paidSet.has(i) ? 'in' : 'late',
          paid: paidSet.has(i),
        })),
        u.courts,
      );
      A.s.label = A.s.courts.map((_, i) => i + 1);
      A.s.backup = u.backup;
      Engine.start(A.s, [], Date.now());
      A.undo = [];
      A.tab = 'court';
      toast('已進入場地，請在各面空場指定上場人員（或按系統自動排）');
      scrollTo(0, 0);
    },
    openassign(d) {
      assignState = { court: +d.c, picked: [], splitIdx: 0 };
      renderAssignDialog();
    },
    pickplayer(d) {
      if (!assignState) return;
      const id = +d.i;
      const k = assignState.picked.indexOf(id);
      if (k >= 0) {
        assignState.picked.splice(k, 1);
      } else {
        if (assignState.picked.length >= 4) return toast('最多選 4 人，請先取消其中一位');
        assignState.picked.push(id);
      }
      assignState.splitIdx = 0;
      renderAssignDialog();
    },
    cyclesplit() {
      if (!assignState || assignState.picked.length !== 4) return;
      assignState.splitIdx = (assignState.splitIdx + 1) % 3;
      renderAssignDialog();
    },
    confirmassign() {
      if (!assignState || assignState.picked.length !== 4) return;
      const s = A.s;
      const c = assignState.court;
      const opts = Engine.splitOptions(s, assignState.picked.map(N));
      const chosen = opts[assignState.splitIdx % opts.length];
      mark();
      const ok = Engine.assign(s, c, assignState.picked, Date.now(), { a: chosen.a, b: chosen.b });
      if (!ok) {
        A.undo.pop();
        toast('指定上場失敗，請確認這 4 位皆為已繳費且未在場上');
      } else {
        toast(`${s.label[c]} 場已指定開打`);
      }
      assignState = null;
      $('dlg').close();
    },
    gocheckin() {
      assignState = null;
      bindState = null;
      if ($('dlg').open) $('dlg').close();
      A.tab = 'checkin';
      scrollTo(0, 0);
    },
    openbind() {
      bindState = { picked: [] };
      renderBindDialog();
    },
    pickbind(d) {
      if (!bindState) return;
      const id = +d.i,
        k = bindState.picked.indexOf(id);
      if (k >= 0) bindState.picked.splice(k, 1);
      else if (bindState.picked.length < 4) bindState.picked.push(id);
      else return toast('一組最多綁 4 人，請先取消其中一位');
      renderBindDialog();
    },
    confirmbind() {
      if (!bindState || bindState.picked.length < 2 || bindState.picked.length > 4) return;
      mark();
      const ok = Engine.addBinding(A.s, bindState.picked);
      if (!ok) {
        A.undo.pop();
        toast('綁定失敗，請確認球友皆在場且未重複綁定');
      } else {
        const mode = bindState.picked.length === 2 ? '同隊' : '同場';
        toast(`已綁定 ${bindState.picked.map((i) => N(i).name).join('、')} 下次${mode}`);
      }
      bindState = null;
      $('dlg').close();
    },
    unbind(d) {
      mark();
      if (!Engine.removeBinding(A.s, +d.i)) {
        A.undo.pop();
        return;
      }
      toast('已取消該組綁定');
    },
    pay(d) {
      const id = +d.i;
      mark();
      Engine.setPaid(A.s, id, true);
      toast(`${N(id).name} 已登記繳費並加入排隊`);
    },
    paidcard(d) {
      const id = +d.i,
        p = N(id);
      const on = Engine.onCourtIds(A.s);
      if (on.has(id) || p.playedCount > 0) {
        toast(`${p.name} 已經上場或有對戰紀錄，若要休息請到「名單」按暫停`);
        return;
      }
      dlg(`<h2>${esc(p.name)}</h2><p class="dim">這位球友尚未上場，要取消他的繳費登記並移回未繳費名單嗎？</p>`, [
        [`unpay" data-i="${id}`, '取消繳費登記', 'go'],
      ]);
    },
    unpay(d) {
      const id = +d.i;
      mark();
      const ok = Engine.setPaid(A.s, id, false);
      if (!ok) {
        A.undo.pop();
        toast('無法取消繳費（已上場或有紀錄）');
      } else {
        toast(`${N(id).name} 已改回未繳費`);
      }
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
      bindState = null;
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
      toast(`已新增 ${s.label[s.label.length - 1]} 場（空場，可手動指定或自動排）`);
    },
    pause(d) {
      mark();
      Engine.setStatus(A.s, +d.i, 'pause');
      toast(N(+d.i).name + ' 暫停');
    },
    back(d) {
      const id = +d.i,
        wasUnpaid = !N(id).paid;
      mark();
      Engine.setPaid(A.s, id, true);
      Engine.setStatus(A.s, id, 'in');
      toast(N(id).name + (wasUnpaid ? ' 已登記繳費並加入排隊' : ' 加入排隊'));
    },
    bk(d) {
      const b = A.s.backup[d.i];
      if (b.lv === null) {
        if (A.tab === 'checkin') {
          $('an2').value = b.name;
          $('al2').focus();
        } else {
          $('an').value = b.name;
          $('al').focus();
        }
        toast('候補未填等級，請補上等級後加入');
        return;
      }
      mark();
      A.s.backup.splice(d.i, 1);
      Engine.add(A.s, b.name, b.lv);
      toast(b.name + ' 已登記繳費並加入排隊');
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
        ...(A.s ? [['again', '只清比賽，留名單重新登記繳費']] : []),
      ]);
    },
    wipe() {
      A = { text: '', set: null, s: null, undo: [], tab: 'court' };
      lock = {};
      assignState = null;
      bindState = null;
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
        paid: s.players.filter((p) => p.paid).map((p) => p.id),
      };
      A.s = null;
      A.undo = [];
      A.tab = 'court';
      lock = {};
      assignState = null;
      bindState = null;
      $('readmsg').textContent = `名單 ${A.set.players.length} 人（已保留先前的繳費勾選）`;
      $('dlg').close();
      toast('比賽已清除，可調整繳費名單後重新開始');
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

  function handleAddSubmit(nameId, lvId) {
    return (e) => {
      e.preventDefault();
      const n = $(nameId).value.trim(),
        v = parseFloat($(lvId).value);
      if (!n || !(v > 0)) return toast('名字和等級都要填');
      mark();
      A.s.backup = A.s.backup.filter((b) => b.name !== n);
      Engine.add(A.s, n, v);
      $(nameId).value = $(lvId).value = '';
      toast(n + ' 已登記繳費並加入排隊');
      render();
    };
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tab) return show(b.dataset.tab);
    const f = acts[b.dataset.act];
    if (f) {
      f(b.dataset);
      if (
        b.dataset.act !== 'openassign' &&
        b.dataset.act !== 'pickplayer' &&
        b.dataset.act !== 'cyclesplit' &&
        b.dataset.act !== 'openbind' &&
        b.dataset.act !== 'pickbind'
      ) {
        render();
      }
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
  $('addf').addEventListener('submit', handleAddSubmit('an', 'al'));
  $('addf-checkin').addEventListener('submit', handleAddSubmit('an2', 'al2'));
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
