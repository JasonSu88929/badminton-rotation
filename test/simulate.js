// 模擬整晚賽況。違反規則的比例超過標準就算失敗。
// 用法：node test/simulate.js [每種人數模擬幾晚，預設 20]
const Engine = require('../engine.js');

const NIGHTS = Number(process.argv[2]) || 20;
const LEVELS = [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 8, 9];

// gap、wait、level：允許違規的場次比例。met：每人平均至少要同場過幾人。
// changes：中途有人暫停、遲到、換人。
const CASES = [
  { people: 18, courts: 4, gap: 0.35, wait: 0.02, level: 0.05, met: 10, backToBack: true },
  { people: 20, courts: 4, gap: 0.2, wait: 0.02, level: 0.03, met: 10, backToBack: true },
  { people: 22, courts: 4, gap: 0.17, wait: 0.03, level: 0.03, met: 9 },
  { people: 24, courts: 4, gap: 0.05, wait: 0.03, level: 0.02, met: 9 },
  { people: 26, courts: 4, gap: 0.04, wait: 0.02, level: 0.02, met: 10 },
  { people: 28, courts: 4, gap: 0.01, wait: 0.02, level: 0.02, met: 10 },
  { people: 30, courts: 4, gap: 0.01, wait: 0.02, level: 0.02, met: 10 },
  { people: 31, courts: 4, gap: 0.01, wait: 0.02, level: 0.02, met: 10 },
  { people: 32, courts: 4, gap: 0.01, wait: 0.01, level: 0.01, met: 10 },
  { people: 33, courts: 4, gap: 0.01, wait: 0.01, level: 0.01, met: 9 },
  { people: 36, courts: 4, gap: 0.01, wait: 0.01, level: 0.01, met: 8 },
  { people: 16, courts: 2, gap: 0.01, wait: 0.01, level: 0.02, met: 7 },
  { people: 24, courts: 3, gap: 0.01, wait: 0.01, level: 0.02, met: 9 },
  { people: 40, courts: 5, gap: 0.01, wait: 0.01, level: 0.01, met: 9 },
  { people: 32, courts: 4, gap: 0.05, wait: 0.03, level: 0.02, met: 9, changes: true },
  // 新增的放最後，放中間會改變後面各組的亂數
  { people: 48, courts: 4, gap: 0.01, wait: 0.01, level: 0.01, met: 6 },
];

// 固定的亂數，讓每次執行結果一樣
let seed = 1;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
Math.random = random;

const pickOne = (list) => list[Math.floor(random() * list.length)];
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const matchMinutes = () => 10 + 7 * random();

function randomChange(s, now) {
  const x = random();
  const waiting = Engine.waiting(s);
  if (x < 0.4 && waiting.length > 5) Engine.setStatus(s, pickOne(waiting).id, 'pause');
  else if (x < 0.7) {
    const paused = s.players.find((p) => p.status === 'pause');
    if (paused) Engine.setStatus(s, paused.id, 'in');
  } else if (x < 0.85) Engine.add(s, 'late', pickOne(LEVELS));
  else {
    const court = s.courts.findIndex((m) => m);
    Engine.swap(s, court, s.courts[court].a[0], random() < 0.5, now);
  }
}

function playNight({ people, courts, changes }) {
  const levels = [...shuffle(LEVELS), ...shuffle(LEVELS)].slice(0, people);
  const s = Engine.create(levels.map((lv, i) => ({ name: 'p' + i, lv, status: 'in' })), courts);
  Engine.start(s, shuffle(s.players.map((p) => p.id)), 0);

  const r = { matches: 0, gap: 0, wait: 0, level: 0, again: 0, longest: 0 };
  const endsAt = s.courts.map(matchMinutes);
  for (;;) {
    const court = endsAt.indexOf(Math.min(...endsAt));
    const now = endsAt[court];
    if (now > 110) break;
    if (changes && random() < 0.15) randomChange(s, now);

    const before = s.courts[court] ? [...s.courts[court].a, ...s.courts[court].b] : [];
    const cap = Engine.maxWait(s);
    const waits = Engine.finish(s, court, now);
    endsAt[court] = now + matchMinutes();
    if (!waits) continue;

    const m = s.courts[court];
    const counts = Engine.active(s).map((p) => p.fairCount);
    r.matches++;
    r.gap += Math.max(...counts) - Math.min(...counts) > 1;
    r.wait += waits.some((w) => w > cap);
    r.level += m.diff > 2;
    r.again += [...m.a, ...m.b].some((id) => before.includes(id));
    r.longest = Math.max(r.longest, ...waits);
  }
  const pairs = Object.values(s.met).filter((n) => n > 0).length;
  r.met = (pairs * 2) / s.players.length;
  return r;
}

const percent = (x) => (x * 100).toFixed(1) + '%';
let failed = 0;
for (const c of CASES) {
  const nights = Array.from({ length: NIGHTS }, () => playNight(c));
  const sum = (k) => nights.reduce((n, r) => n + r[k], 0);
  const matches = sum('matches');
  const got = {
    gap: sum('gap') / matches,
    wait: sum('wait') / matches,
    level: sum('level') / matches,
    met: sum('met') / NIGHTS,
  };
  const problems = [];
  if (got.gap > c.gap) problems.push(`場數差標準 ${percent(c.gap)}`);
  if (got.wait > c.wait) problems.push(`等待標準 ${percent(c.wait)}`);
  if (got.level > c.level) problems.push(`等級標準 ${percent(c.level)}`);
  if (got.met < c.met) problems.push(`同場人數標準 ${c.met}`);
  // 中途有人進出時，人數可能變少，連打是允許的
  if (!c.backToBack && !c.changes && sum('again')) problems.push('不該有人連打');
  if (problems.length) failed++;

  console.log(
    `${problems.length ? '失敗' : '通過'}  ${c.people} 人 ${c.courts} 場${c.changes ? '，中途有人進出' : ''}：` +
      `場數差超過 1 ${percent(got.gap)}，等太久 ${percent(got.wait)}，兩隊差超過 2 ${percent(got.level)}，` +
      `平均同場過 ${got.met.toFixed(1)} 人，最久等 ${Math.max(...nights.map((r) => r.longest))} 場` +
      (problems.length ? `\n      未達：${problems.join('、')}` : ''),
  );
}
process.exitCode = failed ? 1 : 0;
