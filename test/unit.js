// 單一功能的測試
const assert = require('node:assert/strict');
const Engine = require('../engine.js');

const tests = {
  '讀接龍：沒空格、全形數字、括號、缺等級、候補'() {
    const r = Engine.parse(
      [
        '時間：20:00-22:00',
        '場地：4面',
        '費用：240元',
        '人數：6名如下',
        '01. 小明 5',
        '02. 小華7',
        '03. Kevin2 5',
        '04. 阿德 ６ (晚到)',
        '05. 小美',
        '06. ',
        '~~~~~',
        '候補：',
        '01. 小強 6',
        '02. ',
        '請接龍報名，謝謝',
      ].join('\n'),
    );
    assert.equal(r.courts, 4);
    assert.equal(r.stated, 6);
    assert.deepEqual(r.players, [
      { name: '小明', lv: 5 },
      { name: '小華', lv: 7 },
      { name: 'Kevin2', lv: 5 },
      { name: '阿德', lv: 6 },
      { name: '小美', lv: null },
    ]);
    assert.deepEqual(r.problems, ['小美']);
    assert.deepEqual(r.backup, [{ name: '小強', lv: 6 }]);
  },

  '首輪照報到順序上場'() {
    const s = night(16, 2);
    assert.deepEqual(onCourt(s, 0), [0, 1, 2, 3]);
    assert.deepEqual(onCourt(s, 1), [4, 5, 6, 7]);
  },

  '分隊會選兩隊總和最接近的'() {
    const s = Engine.create([5, 7, 4, 6].map((lv) => ({ name: 'x', lv, status: 'in' })), 1);
    assert.equal(Engine.split(s, s.players).diff, 0);
  },

  '寧可重複同場，也不排兩隊總和差超過 2 的'() {
    // 3、3、3、6 怎麼分都差 3。5 級那位跟大家都同場過 5 次，軟性扣分很高，但仍然要選他
    const s = Engine.create([3, 3, 3, 6, 5].map((lv) => ({ name: 'x', lv, status: 'in' })), 1);
    for (const id of [0, 1, 2, 3]) s.met[`${id}-4`] = 5;
    assert.ok(Engine.pick(s).includes(4));
  },

  '打完後，上場的就是預告的下一組'() {
    const s = night(32, 4);
    for (let i = 0; i < 40; i++) {
      const next = [...s.next].sort((a, b) => a - b);
      Engine.finish(s, i % 4, i);
      assert.deepEqual(onCourt(s, i % 4), next);
    }
  },

  '同一個人不會同時在兩面場'() {
    const s = night(20, 4);
    for (let i = 0; i < 40; i++) {
      Engine.finish(s, i % 4, i);
      assert.equal(new Set(s.courts.flatMap((m) => [...m.a, ...m.b])).size, 16);
    }
  },

  '遲到的人從當時最少的場數開始'() {
    const s = night(16, 2);
    for (let i = 0; i < 12; i++) Engine.finish(s, i % 2, i);
    const least = Math.min(...Engine.active(s).map((p) => p.fairCount));
    assert.ok(least > 0);
    const p = Engine.add(s, '遲到', 5);
    assert.equal(p.fairCount, least);
    assert.equal(p.playedCount, 0);
  },

  '暫停的人不會被排到'() {
    const s = night(24, 3);
    const id = Engine.waiting(s)[0].id;
    Engine.setStatus(s, id, 'pause');
    for (let i = 0; i < 30; i++) {
      Engine.finish(s, i % 3, i);
      assert.ok(!onCourt(s, i % 3).includes(id));
    }
  },

  '換人：被換下的人這場不算，補上的人算'() {
    const s = night(32, 4);
    const out = s.courts[0].a[0];
    assert.ok(Engine.swap(s, 0, out, false, 1));
    assert.ok(!onCourt(s, 0).includes(out));
    assert.equal(s.players[out].playedCount, 0);
    assert.equal(s.players.reduce((n, p) => n + p.playedCount, 0), 16);
  },

  '首輪開完，所有人的最久等待都是 0'() {
    const s = night(32, 4);
    for (const p of s.players) assert.equal(p.maxWaited, 0, p.name);
  },

  '人數不足時場地留空'() {
    const s = night(4, 1);
    s.players.slice(0, 1).forEach((p) => (p.status = 'pause'));
    assert.equal(Engine.finish(s, 0, 1), null);
    assert.equal(s.courts[0], null);
  },

  '開打時不指定首輪順序，場地先留空並可手動指定 4 人上場'() {
    const list = Array.from({ length: 12 }, (_, i) => ({
      name: 'p' + i,
      lv: 4 + (i % 4),
      status: i < 10 ? 'in' : 'late',
    }));
    const s = Engine.create(list, 2);
    Engine.start(s, [], 0);
    assert.deepEqual(s.courts, [null, null]);

    // 包含還沒到的人應拒絕
    assert.equal(Engine.assign(s, 0, [0, 1, 2, 10], 1), null);
    // 手動指定兩面空場，首波逐場指定不累加場下等待
    assert.ok(Engine.assign(s, 0, [2, 5, 7, 9], 1));
    assert.ok(Engine.assign(s, 1, [0, 1, 3, 4], 2));
    assert.equal(Engine.onCourtIds(s).size, 8);
    assert.equal(Engine.assign(s, 1, [0, 1, 3, 4], 3), null);
    for (const p of s.players) {
      assert.equal(p.waited, 0);
      assert.equal(p.maxWaited, 0);
    }
  },

  '開打後補登記繳費與未上場前取消繳費、自訂分隊'() {
    const list = Array.from({ length: 10 }, (_, i) => ({
      name: 'p' + i,
      lv: 4 + (i % 3),
      status: i < 8 ? 'in' : 'late',
      paid: i < 8,
    }));
    const s = Engine.create(list, 1);
    Engine.start(s, [], 0);
    assert.ok(Engine.assign(s, 0, [0, 1, 2, 3], 1, { a: [0, 2], b: [1, 3] }));
    assert.deepEqual(s.courts[0].a, [0, 2]);
    assert.deepEqual(s.courts[0].b, [1, 3]);
    for (let i = 0; i < 4; i++) Engine.finish(s, 0, i + 2);

    const least = Math.min(...Engine.active(s).map((p) => p.fairCount));
    assert.equal(Engine.setPaid(s, 8, true), true);
    assert.equal(s.players[8].paid, true);
    assert.equal(s.players[8].status, 'in');
    assert.equal(s.players[8].fairCount, least);

    // 尚未上場前可取消繳費，已打過球者不可取消
    assert.equal(Engine.setPaid(s, 8, false), true);
    assert.equal(s.players[8].paid, false);
    assert.equal(Engine.setPaid(s, 0, false), false);
  },
};

function night(people, courts) {
  const levels = [3, 4, 5, 5, 6, 7];
  const list = Array.from({ length: people }, (_, i) => ({ name: 'p' + i, lv: levels[i % 6], status: 'in' }));
  const s = Engine.create(list, courts);
  Engine.start(s, s.players.map((p) => p.id), 0);
  return s;
}
function onCourt(s, c) {
  return [...s.courts[c].a, ...s.courts[c].b].sort((a, b) => a - b);
}

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    run();
    console.log('通過  ' + name);
  } catch (e) {
    failed++;
    console.log('失敗  ' + name + '\n' + e.message);
  }
}
process.exitCode = failed ? 1 : 0;
