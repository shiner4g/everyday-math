/* 문제 생성 엔진
 *
 * 문제지번호 = 유형코드(4자리) + "-" + 시드(4글자). 번호가 같으면 언제나 같은 문제가 나온다.
 * 그래서 이미 있는 유형의 코드나 생성 규칙을 바꾸면 예전에 인쇄한 문제지의 정답을 다시 찾을 수 없다.
 * 유형을 추가할 때는 새 코드를 쓰면 된다.
 *
 * 문제 종류(k)
 *   h    가로셈·문장식 { t: 토큰[], e?: 검증용 식 }
 *   v    세로셈        { op, a, b, ans }
 *   vu   단위 세로셈   { op, a:[큰,작은], b, ans, u:[단위,단위], base }
 *   ld   나눗셈 세로셈 { a, b, q, r }
 *   seq  수의 순서     { t }
 *   bond 모으기·가르기 { w, a, b, hide }
 *   color 분수만큼 색칠 { n, d, all, cols, shape }
 *   story 남은 양 문장제 { s, all, n, d, ans }
 *   cond 조건에 맞는 분수 { kind, sum, diff, ans:[분자,분모] }
 */
const MathGen = (() => {
  // ───── 난수 ─────
  const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // 헷갈리는 I L O U 제외
  const SEEDS = 32 ** 4;

  function makeRng(code, seed) {
    let s = 2166136261;
    for (const ch of code + ':' + seed) s = Math.imul(s ^ ch.charCodeAt(0), 16777619);
    s >>>= 0;
    const next = () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const base = s; // 문제지마다 다른 출발점
    for (let i = 0; i < 4; i++) next();
    const i = (a, b) => a + Math.floor(next() * (b - a + 1));
    const p = arr => arr[i(0, arr.length - 1)];
    // 조건에 맞을 때까지 다시 뽑기
    const u = (make, ok) => {
      for (let n = 0; n < 100000; n++) { const v = make(); if (ok(...v)) return v; }
      throw new Error('조건을 만족하는 수가 없음: ' + code);
    };
    return { i, p, u, base };
  }

  const seedToText = n => {
    let s = '';
    for (let i = 0; i < 4; i++) { s = ABC[n % 32] + s; n = Math.floor(n / 32); }
    return s;
  };
  const sheetId = (code, seed) => code + '-' + seedToText(seed);
  function parseId(text) {
    const s = String(text).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (s.length !== 8 || !topics[s.slice(0, 4)]) return null;
    let n = 0;
    for (const ch of s.slice(4)) { const d = ABC.indexOf(ch); if (d < 0) return null; n = n * 32 + d; }
    return { code: s.slice(0, 4), seed: n };
  }

  // ───── 수 도우미 ─────
  const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
  const lcm = (a, b) => a / gcd(a, b) * b;
  const carries = (a, b) => { let c = 0, n = 0; while (a || b) { c = a % 10 + b % 10 + c >= 10 ? 1 : 0; n += c; a = Math.floor(a / 10); b = Math.floor(b / 10); } return n; };
  const borrows = (a, b) => { let c = 0, n = 0; while (a || b) { c = a % 10 - b % 10 - c < 0 ? 1 : 0; n += c; a = Math.floor(a / 10); b = Math.floor(b / 10); } return n; };
  const mulCarries = (a, d) => { let c = 0, n = 0; while (a) { c = Math.floor((a % 10 * d + c) / 10); if (c) n++; a = Math.floor(a / 10); } return n; };
  // 정수 n 을 소수점 아래 p자리 소수 글자로
  const dec = (n, p) => { if (!p) return String(n); const s = String(n).padStart(p + 1, '0'); return s.slice(0, -p) + '.' + s.slice(-p); };
  // 끝자리 0을 떼어 낸 소수
  const decTrim = (n, p) => { while (p && n % 10 === 0) { n /= 10; p--; } return dec(n, p); };
  const sign = (a, b) => a > b ? '>' : a < b ? '<' : '=';

  // ───── 토큰 ─────
  const B = b => ({ b });              // 네모 빈칸
  const O = o => ({ o });              // 식을 쓰는 열린 답란
  const C = c => ({ c });              // >, <, = 를 쓰는 동그라미
  const F = (n, d) => ({ f: [n, d] }); // 분수
  const M = (w, n, d) => ({ m: [w, n, d] }); // 대분수
  // 약분하지 않고 대분수로만 (4학년), 약분까지 (5학년 이상)
  const same = (n, d) => n % d === 0 ? n / d : n < d ? F(n, d) : M(Math.floor(n / d), n % d, d);
  const red = (n, d) => { const g = gcd(n, d); return same(n / g, d / g); };
  const h = (...t) => ({ k: 'h', t });
  const he = (t, e) => ({ k: 'h', t, e });
  const v = (op, a, b, ans) => ({ k: 'v', op, a: String(a), b: String(b), ans: String(ans) });
  const ld = (a, b, q, r = 0) => ({ k: 'ld', a: String(a), b, q: String(q), r });

  // ───── 배치: 열 수, 고를 수 있는 줄 수(적게·보통·많이) ─────
  const L = {
    h3: { cols: 3, rows: [8, 10, 12], size: 5.8 },
    h2: { cols: 2, rows: [8, 10, 12], size: 5.8 },
    t2: { cols: 2, rows: [6, 8, 10], size: 5 },
    f2: { cols: 2, rows: [5, 6, 8], size: 5.8 },
    s2: { cols: 2, rows: [8, 10, 12], size: 4.6 },
    s1: { cols: 1, rows: [8, 10, 12], size: 5.2 },
    b4: { cols: 4, rows: [4, 5, 6], size: 5.6 },
    v4: { cols: 4, rows: [4, 5, 6], size: 6 },
    v3: { cols: 3, rows: [3, 4, 5], size: 5.6 },
    u3: { cols: 3, rows: [4, 5, 6], size: 5 },
    d3: { cols: 3, rows: [2, 3, 4], size: 5.4 },
    d3L: { cols: 3, rows: [2, 3], size: 5.4 },
    w2: { cols: 2, rows: [3, 4, 5], size: 5.6 },
    p2: { cols: 2, rows: [3, 4, 5], size: 5 },
    p2L: { cols: 2, rows: [2, 3, 4], size: 5 },
    // 종합: 여러 모양이 섞이므로 가장 큰 문제가 들어가는 크기
    c3: { cols: 3, rows: [5, 6, 7], size: 5.4 },
    c2: { cols: 2, rows: [4, 5, 6], size: 5.6 },
    cm: { cols: 3, rows: [3, 4, 5], size: 5.4 },
    cm2: { cols: 2, rows: [3, 4, 5], size: 5.4 },
    cd: { cols: 3, rows: [2, 3, 4], size: 5 },
  };

  const CALC = '계산을 하세요.', BLANK = '빈칸에 알맞은 수를 쓰세요.', COMP = '○ 안에 >, =, <를 알맞게 쓰세요.';
  const FRAC = '계산을 하여 기약분수로 나타내세요. 가분수는 대분수로 고치세요.';

  // ───── 여러 유형이 함께 쓰는 생성기 ─────
  const bond = (r, lo, hi, hides) => {
    const w = r.i(lo, hi), a = r.i(Math.max(1, w - 9), Math.min(9, w - 1));
    return { k: 'bond', w, a, b: w - a, hide: r.p(hides) };
  };
  const seq = (r, start, step, len, blanks) => {
    const hide = new Set();
    while (hide.size < blanks) hide.add(r.i(1, len - 1));
    return { k: 'seq', t: Array.from({ length: len }, (_, i) => hide.has(i) ? B(start + step * i) : start + step * i) };
  };
  const compare = (r, lo, hi) => {
    // 절반은 앞자리가 같은 수끼리 비교
    let a = r.i(lo, hi), b;
    do {
      b = r.i(0, 1) ? r.i(lo, hi) : a + r.p([-1, 1]) * r.i(1, 9) * r.p([1, 10]);
    } while (b === a || b < lo || b > hi);
    return h(a, C(sign(a, b)), b);
  };
  const vadd = (r, lo, hi, ok) => { const [a, b] = r.u(() => [r.i(lo, hi), r.i(lo, hi)], ok); return v('+', a, b, a + b); };
  const vsub = (r, lo, hi, ok) => { const [a, b] = r.u(() => [r.i(lo, hi), r.i(lo, hi)], (a, b) => a > b && ok(a, b)); return v('−', a, b, a - b); };
  const vmul = (r, A, Bb, ok = () => true) => { const [a, b] = r.u(() => [r.i(...A), r.i(...Bb)], ok); return v('×', a, b, a * b); };
  const times = (r, dans) => { const a = r.p(dans), b = r.i(1, 9); return h(a, '×', b, '=', B(a * b)); };
  const units = (r, op, u, base, big, step, carry) => {
    const [a, b] = r.u(() => [[r.i(...big), r.i(1, base / step - 1) * step], [r.i(...big), r.i(1, base / step - 1) * step]], (a, b) =>
      op === '+' ? carry === undefined || (a[1] + b[1] >= base) === carry
        : a[0] > b[0] && a[1] !== b[1] && (carry === undefined || (a[1] < b[1]) === carry));
    const A = a[0] * base + a[1], Bv = b[0] * base + b[1], s = op === '+' ? A + Bv : A - Bv;
    return { k: 'vu', op, a, b, ans: [Math.floor(s / base), s % base], u, base };
  };
  const divs = (r, A, D, ok) => { const [a, b] = r.u(() => [r.i(...A), r.i(...D)], ok); return ld(a, b, Math.floor(a / b), a % b); };
  // 기약 진분수
  const prop = (r, lo, hi) => r.u(() => { const d = r.i(lo, hi); return [r.i(1, d - 1), d]; }, (n, d) => gcd(n, d) === 1);
  // 대분수 [정수, 분자, 분모]
  const mix = (r, wlo, whi, lo, hi) => [r.i(wlo, whi), ...prop(r, lo, hi)];
  const imp = ([w, n, d]) => [w * d + n, d];
  const eun = n => '136780'.includes(String(n).slice(-1)) ? '은' : '는';
  const diffPair = (r, ok) => r.u(() => [prop(r, 2, 12), prop(r, 2, 12)], (a, b) => a[1] !== b[1] && lcm(a[1], b[1]) <= 60 && ok(a[0] * b[1], b[0] * a[1], a[1] * b[1]));
  const mixPair = (r, ok) => r.u(() => [mix(r, 1, 5, 2, 9), mix(r, 1, 5, 2, 9)], (a, b) => a[2] !== b[2] && lcm(a[2], b[2]) <= 45 && ok(a[1] * b[2], b[1] * a[2], a, b));
  const nz = (r, a, b) => r.u(() => [r.i(a, b)], n => n % 10 !== 0)[0]; // 끝자리가 0이 아닌 수

  // 남은 양을 묻는 이야기. {N} 전체, {을}·{은} 분수와 조사, 끝은 답의 단위
  const STORIES = [
    ['끈 {N} m 중에서 {을} 상자를 묶는 데 썼습니다. 남은 끈은 몇 m일까요?', 'm'],
    ['사탕 {N}개 중에서 {을} 친구에게 주었습니다. 남은 사탕은 몇 개일까요?', '개'],
    ['색종이 {N}장 중에서 {을} 꽃을 접는 데 썼습니다. 남은 색종이는 몇 장일까요?', '장'],
    ['{N}쪽짜리 동화책의 {을} 읽었습니다. 더 읽어야 할 쪽수는 몇 쪽일까요?', '쪽'],
    ['귤 {N}개 중에서 {을} 먹었습니다. 남은 귤은 몇 개일까요?', '개'],
    ['학생 {N}명 중에서 {은} 안경을 썼습니다. 안경을 쓰지 않은 학생은 몇 명일까요?', '명'],
    ['연필 {N}자루 중에서 {을} 동생에게 주었습니다. 남은 연필은 몇 자루일까요?', '자루'],
    ['구슬 {N}개 중에서 {은} 빨간색이고 나머지는 파란색입니다. 파란색 구슬은 몇 개일까요?', '개'],
    ['{N} km인 길의 {을} 걸었습니다. 더 걸어야 할 길은 몇 km일까요?', 'km'],
    ['물 {N}컵 중에서 {을} 화분에 주었습니다. 남은 물은 몇 컵일까요?', '컵'],
  ];

  // ───── 교육과정 ─────
  const topics = {};
  const units_ = [];
  const unit = (grade, sem, name, list) => {
    const U = { grade, sem, name, topics: [] };
    for (const [code, title, layout, gen, inst = CALC, note = ''] of list) {
      if (topics[code]) throw new Error('유형코드 중복: ' + code);
      topics[code] = { code, title, note, layout: L[layout], gen, inst, unit: U };
      U.topics.push(topics[code]);
    }
    units_.push(U);
  };

  // 1학년 ────────────────────
  unit(1, 1, '덧셈과 뺄셈', [
    ['1101', '9까지의 수 모으기', 'b4', r => bond(r, 2, 9, ['w']), '두 수를 모아 빈칸에 쓰세요.'],
    ['1102', '9까지의 수 가르기', 'b4', r => bond(r, 2, 9, ['a', 'b']), '수를 갈라 빈칸에 쓰세요.'],
    ['1103', '합이 9까지인 덧셈', 'h3', r => { const [a, b] = r.u(() => [r.i(1, 8), r.i(1, 8)], (a, b) => a + b <= 9); return h(a, '+', b, '=', B(a + b)); }],
    ['1104', '9까지의 뺄셈', 'h3', r => { const a = r.i(2, 9), b = r.i(1, a); return h(a, '−', b, '=', B(a - b)); }],
    ['1105', '9까지의 덧셈과 뺄셈', 'h3', r => { const [a, b] = r.u(() => [r.i(1, 8), r.i(1, 8)], (a, b) => a + b <= 9); return r.i(0, 1) ? h(a, '+', b, '=', B(a + b)) : h(a + b, '−', b, '=', B(a)); }],
    ['1106', '□가 있는 덧셈과 뺄셈', 'h3', r => { const [a, b] = r.u(() => [r.i(1, 8), r.i(1, 8)], (a, b) => a + b <= 9); return r.p([() => h(B(a), '+', b, '=', a + b), () => h(a, '+', B(b), '=', a + b), () => h(a + b, '−', B(b), '=', a), () => h(B(a + b), '−', b, '=', a)])(); }, BLANK, '9까지의 수'],
  ]);
  unit(1, 1, '50까지의 수', [
    ['1111', '10 모으기와 가르기', 'b4', r => bond(r, 10, 10, ['w', 'a', 'b']), BLANK],
    ['1112', '19까지의 수 모으기와 가르기', 'b4', r => bond(r, 11, 18, ['w', 'a', 'b']), BLANK],
    ['1113', '50까지의 수의 순서', 's2', r => seq(r, r.i(1, 46), 1, 5, 2), '순서에 맞게 빈칸에 알맞은 수를 쓰세요.'],
  ]);
  unit(1, 2, '100까지의 수', [
    ['1201', '100까지의 수의 순서', 's2', r => seq(r, r.i(48, 96), 1, 5, 3), '순서에 맞게 빈칸에 알맞은 수를 쓰세요.'],
    ['1202', '두 자리 수의 크기 비교', 'h3', r => compare(r, 10, 99), COMP],
  ]);
  unit(1, 2, '덧셈과 뺄셈', [
    ['1211', '세 수의 덧셈', 'h2', r => { const [a, b, c] = r.u(() => [r.i(1, 7), r.i(1, 7), r.i(1, 7)], (a, b, c) => a + b + c <= 9); return h(a, '+', b, '+', c, '=', B(a + b + c)); }, CALC, '합이 9까지'],
    ['1212', '세 수의 뺄셈', 'h2', r => { const [a, b, c] = r.u(() => [r.i(3, 9), r.i(1, 7), r.i(1, 7)], (a, b, c) => a - b - c >= 0); return h(a, '−', b, '−', c, '=', B(a - b - c)); }, CALC, '9까지의 수'],
    ['1213', '10이 되는 더하기', 'h3', r => { const a = r.i(1, 9); return r.p([() => h(a, '+', B(10 - a), '=', 10), () => h(B(a), '+', 10 - a, '=', 10), () => h(a, '+', 10 - a, '=', B(10))])(); }, BLANK],
    ['1214', '10에서 빼기', 'h3', r => { const a = r.i(1, 9); return r.i(0, 2) ? h(10, '−', a, '=', B(10 - a)) : h(10, '−', B(a), '=', 10 - a); }, BLANK],
    ['1215', '10을 만들어 더하기', 'h2', r => { const a = r.i(1, 9), c = r.i(1, 9), t = r.p([[a, 10 - a, c], [c, a, 10 - a], [a, c, 10 - a]]); return h(t[0], '+', t[1], '+', t[2], '=', B(10 + c)); }, CALC, '세 수의 덧셈'],
    ['1216', '(몇) + (몇) = (십몇)', 'h3', r => { const [a, b] = r.u(() => [r.i(2, 9), r.i(2, 9)], (a, b) => a + b > 10); return h(a, '+', b, '=', B(a + b)); }, CALC, '받아올림 있음'],
    ['1217', '(십몇) − (몇) = (몇)', 'h3', r => { const [a, b] = r.u(() => [r.i(11, 18), r.i(2, 9)], (a, b) => a - b < 10); return h(a, '−', b, '=', B(a - b)); }, CALC, '받아내림 있음'],
    ['1218', '받아올림·받아내림 섞어 풀기', 'h3', r => { const [a, b] = r.u(() => [r.i(2, 9), r.i(2, 9)], (a, b) => a + b > 10); return r.i(0, 1) ? h(a, '+', b, '=', B(a + b)) : h(a + b, '−', b, '=', B(a)); }, CALC, '20까지의 수'],
    ['1221', '(몇십몇) + (몇)', 'h3', r => { const [a, b] = r.u(() => [r.i(11, 98), r.i(1, 8)], (a, b) => a % 10 && a % 10 + b < 10); return h(a, '+', b, '=', B(a + b)); }, CALC, '받아올림 없음'],
    ['1222', '(몇십몇) + (몇십몇)', 'v4', r => vadd(r, 10, 88, (a, b) => a + b < 100 && !carries(a, b)), CALC, '받아올림 없음'],
    ['1223', '(몇십몇) − (몇)', 'h3', r => { const [a, b] = r.u(() => [r.i(11, 99), r.i(1, 9)], (a, b) => a % 10 >= b); return h(a, '−', b, '=', B(a - b)); }, CALC, '받아내림 없음'],
    ['1224', '(몇십몇) − (몇십몇)', 'v4', r => vsub(r, 10, 99, (a, b) => !borrows(a, b)), CALC, '받아내림 없음'],
  ]);

  // 2학년 ────────────────────
  unit(2, 1, '세 자리 수', [
    ['2101', '세 자리 수 뛰어 세기', 's2', r => { const s = r.p([1, 10, 100]); return seq(r, r.i(100, 999 - s * 4), s, 5, 2); }, '뛰어 세어 빈칸에 알맞은 수를 쓰세요.'],
    ['2102', '세 자리 수의 크기 비교', 'h3', r => compare(r, 100, 999), COMP],
  ]);
  unit(2, 1, '덧셈과 뺄셈', [
    ['2111', '(두 자리 수) + (한 자리 수)', 'h3', r => { const [a, b] = r.u(() => [r.i(12, 89), r.i(2, 9)], (a, b) => a % 10 + b >= 10); return h(a, '+', b, '=', B(a + b)); }, CALC, '받아올림 있음'],
    ['2112', '(두 자리 수) + (두 자리 수) ①', 'v4', r => vadd(r, 11, 89, (a, b) => a + b < 100 && carries(a, b) === 1), CALC, '일의 자리에서 받아올림'],
    ['2113', '(두 자리 수) + (두 자리 수) ②', 'v4', r => vadd(r, 11, 99, (a, b) => a % 10 + b % 10 < 10 && a + b >= 100), CALC, '십의 자리에서 받아올림'],
    ['2114', '(두 자리 수) + (두 자리 수) ③', 'v4', r => vadd(r, 11, 99, (a, b) => carries(a, b) === 2), CALC, '받아올림 두 번'],
    ['2115', '(두 자리 수) − (한 자리 수)', 'h3', r => { const [a, b] = r.u(() => [r.i(20, 98), r.i(2, 9)], (a, b) => a % 10 < b); return h(a, '−', b, '=', B(a - b)); }, CALC, '받아내림 있음'],
    ['2116', '(몇십) − (몇십몇)', 'v4', r => { const a = r.i(3, 9) * 10, [b] = r.u(() => [r.i(11, a - 1)], b => b % 10); return v('−', a, b, a - b); }],
    ['2117', '(두 자리 수) − (두 자리 수)', 'v4', r => vsub(r, 11, 98, (a, b) => a % 10 && borrows(a, b) === 1), CALC, '받아내림 있음'],
    ['2118', '세 수의 계산', 'h2', r => {
      const [a, b, c, f] = r.u(() => [r.i(11, 79), r.i(11, 59), r.i(11, 59), r.i(0, 3)], (a, b, c, f) =>
        f === 0 ? a + b + c < 150 : f === 1 ? a - b > 0 && a - b - c >= 0 : f === 2 ? a + b < 100 && a + b - c >= 0 : a - b > 0);
      const s = [['+', '+', a + b + c], ['−', '−', a - b - c], ['+', '−', a + b - c], ['−', '+', a - b + c]][f];
      return h(a, s[0], b, s[1], c, '=', B(s[2]));
    }],
    ['2119', '□의 값 구하기', 'h3', r => { const a = r.i(11, 69), b = r.i(5, 29); return r.p([() => h(B(a), '+', b, '=', a + b), () => h(a, '+', B(b), '=', a + b), () => h(a + b, '−', B(b), '=', a), () => h(B(a + b), '−', b, '=', a)])(); }, BLANK],
  ]);
  unit(2, 1, '곱셈', [
    ['2121', '덧셈식을 곱셈식으로', 'h2', r => { const a = r.i(2, 9), n = r.i(2, 5); return h(...Array.from({ length: n }, () => a).flatMap((x, i) => i ? ['+', x] : [x]), '=', a, '×', B(n)); }, BLANK],
  ]);
  unit(2, 2, '네 자리 수', [
    ['2201', '네 자리 수 뛰어 세기', 's2', r => { const s = r.p([1, 10, 100, 1000]); return seq(r, r.i(1000, 9999 - s * 4), s, 5, 2); }, '뛰어 세어 빈칸에 알맞은 수를 쓰세요.'],
    ['2202', '네 자리 수의 크기 비교', 'h3', r => compare(r, 1000, 9999), COMP],
  ]);
  unit(2, 2, '곱셈구구', [
    ['2211', '2단, 5단 곱셈구구', 'h3', r => times(r, [2, 5])],
    ['2212', '3단, 6단 곱셈구구', 'h3', r => times(r, [3, 6])],
    ['2213', '4단, 8단 곱셈구구', 'h3', r => times(r, [4, 8])],
    ['2214', '7단, 9단 곱셈구구', 'h3', r => times(r, [7, 9])],
    ['2215', '1단 곱셈구구와 0의 곱', 'h3', r => { const a = r.i(0, 1), b = r.i(0, 9), t = r.i(0, 1) ? [a, b] : [b, a]; return h(t[0], '×', t[1], '=', B(a * b)); }],
    ['2216', '곱셈구구 섞어 풀기', 'h3', r => times(r, [2, 3, 4, 5, 6, 7, 8, 9]), CALC, '2단~9단'],
    ['2217', '곱셈구구에서 □ 구하기', 'h3', r => { const a = r.i(2, 9), b = r.i(2, 9); return r.i(0, 1) ? h(a, '×', B(b), '=', a * b) : h(B(a), '×', b, '=', a * b); }, BLANK],
  ]);
  unit(2, 2, '길이 재기', [
    ['2221', 'm와 cm로 나타내기', 'h2', r => { const m = r.i(1, 9), c = r.i(1, 99), t = m * 100 + c; return r.i(0, 1) ? he([m, 'm', c, 'cm', '=', B(t), 'cm'], [m, '×', 100, '+', c, '=', t]) : he([t, 'cm', '=', B(m), 'm', B(c), 'cm'], [t, '=', m, '×', 100, '+', c]); }, BLANK],
    ['2222', '길이의 합', 'u3', r => units(r, '+', ['m', 'cm'], 100, [1, 8], 1, false), CALC, '받아올림 없음'],
    ['2223', '길이의 차', 'u3', r => units(r, '−', ['m', 'cm'], 100, [1, 9], 1, false), CALC, '받아내림 없음'],
  ]);
  unit(2, 2, '시각과 시간', [
    ['2231', '시간과 분으로 나타내기', 'h2', r => { const H = r.i(1, 3), m = r.i(1, 11) * 5, t = H * 60 + m; return r.i(0, 1) ? he([H, '시간', m, '분', '=', B(t), '분'], [H, '×', 60, '+', m, '=', t]) : he([t, '분', '=', B(H), '시간', B(m), '분'], [t, '=', H, '×', 60, '+', m]); }, BLANK],
  ]);

  // 3학년 ────────────────────
  unit(3, 1, '덧셈과 뺄셈', [
    ['3101', '세 자리 수의 덧셈 ①', 'v4', r => vadd(r, 100, 899, (a, b) => a + b < 1000 && !carries(a, b)), CALC, '받아올림 없음'],
    ['3102', '세 자리 수의 덧셈 ②', 'v4', r => vadd(r, 100, 899, (a, b) => a + b < 1000 && carries(a, b) === 1), CALC, '받아올림 한 번'],
    ['3103', '세 자리 수의 덧셈 ③', 'v4', r => vadd(r, 100, 999, (a, b) => carries(a, b) >= 2), CALC, '받아올림 여러 번'],
    ['3104', '세 자리 수의 뺄셈 ①', 'v4', r => vsub(r, 100, 999, (a, b) => a - b > 9 && !borrows(a, b)), CALC, '받아내림 없음'],
    ['3105', '세 자리 수의 뺄셈 ②', 'v4', r => vsub(r, 100, 999, (a, b) => borrows(a, b) === 1), CALC, '받아내림 한 번'],
    ['3106', '세 자리 수의 뺄셈 ③', 'v4', r => vsub(r, 100, 999, (a, b) => borrows(a, b) === 2), CALC, '받아내림 두 번'],
  ]);
  unit(3, 1, '나눗셈', [
    ['3111', '곱셈과 나눗셈의 관계', 'h2', r => { const a = r.i(2, 9), b = r.i(2, 9); return { k: 'h', t: [b, '×', B(a), '=', a * b, '➜', a * b, '÷', b, '=', B(a)], e: [a * b, '÷', b, '=', a] }; }, BLANK],
    ['3112', '곱셈구구로 나눗셈의 몫 구하기', 'h3', r => { const a = r.i(2, 9), b = r.i(1, 9); return h(a * b, '÷', a, '=', B(b)); }],
  ]);
  unit(3, 1, '곱셈', [
    ['3121', '(몇십) × (몇)', 'h3', r => { const a = r.i(1, 9) * 10, b = r.i(2, 9); return h(a, '×', b, '=', B(a * b)); }],
    ['3122', '(몇십몇) × (몇) ①', 'v4', r => vmul(r, [11, 49], [2, 9], (a, b) => a % 10 && !mulCarries(a, b)), CALC, '올림 없음'],
    ['3123', '(몇십몇) × (몇) ②', 'v4', r => vmul(r, [21, 94], [2, 9], (a, b) => a % 10 && a % 10 * b < 10 && a * b >= 100), CALC, '십의 자리에서 올림'],
    ['3124', '(몇십몇) × (몇) ③', 'v4', r => vmul(r, [12, 49], [2, 8], (a, b) => a % 10 * b >= 10 && a * b < 100), CALC, '일의 자리에서 올림'],
    ['3125', '(몇십몇) × (몇) ④', 'v4', r => vmul(r, [12, 99], [2, 9], (a, b) => a % 10 * b >= 10 && a * b >= 100), CALC, '올림 두 번'],
  ]);
  unit(3, 1, '길이와 시간', [
    ['3131', 'cm와 mm, km와 m로 나타내기', 'h2', r => {
      const [big, small, base, w, s] = r.i(0, 1) ? ['cm', 'mm', 10, r.i(1, 30), r.i(1, 9)] : ['km', 'm', 1000, r.i(1, 9), r.i(1, 99) * 10], t = w * base + s;
      return r.i(0, 1) ? he([w, big, s, small, '=', B(t), small], [w, '×', base, '+', s, '=', t]) : he([t, small, '=', B(w), big, B(s), small], [t, '=', w, '×', base, '+', s]);
    }, BLANK],
    ['3132', '시간의 덧셈', 'u3', r => units(r, '+', ['분', '초'], 60, [1, 25], 1), CALC, '분과 초'],
    ['3133', '시간의 뺄셈', 'u3', r => units(r, '−', ['분', '초'], 60, [1, 45], 1), CALC, '분과 초'],
  ]);
  unit(3, 1, '분수와 소수', [
    ['3141', '분수의 크기 비교', 'f2', r => {
      if (r.i(0, 1)) { const d = r.i(4, 12), [a, b] = r.u(() => [r.i(1, d - 1), r.i(1, d - 1)], (a, b) => a !== b); return h(F(a, d), C(sign(a, b)), F(b, d)); }
      const [a, b] = r.u(() => [r.i(2, 15), r.i(2, 15)], (a, b) => a !== b); return h(F(1, a), C(sign(b, a)), F(1, b));
    }, COMP, '분모가 같은 분수, 단위분수'],
    ['3142', '소수의 크기 비교', 'h3', r => { const [a, b] = r.u(() => { const a = r.i(1, 99); return [a, r.i(0, 1) ? r.i(1, 99) : a + r.i(-6, 6)]; }, (a, b) => a !== b && b > 0 && b < 100 && a % 10 && b % 10); return h(dec(a, 1), C(sign(a, b)), dec(b, 1)); }, COMP, '소수 한 자리 수'],
  ]);
  unit(3, 2, '곱셈', [
    ['3201', '(세 자리 수) × (한 자리 수) ①', 'v4', r => vmul(r, [101, 444], [2, 4], (a, b) => a % 10 && !mulCarries(a, b)), CALC, '올림 없음'],
    ['3202', '(세 자리 수) × (한 자리 수) ②', 'v4', r => vmul(r, [102, 989], [2, 9], (a, b) => a % 10 && mulCarries(a, b) >= 1), CALC, '올림 있음'],
    ['3203', '(몇십) × (몇십), (몇십몇) × (몇십)', 'h3', r => { const a = r.i(0, 1) ? r.i(2, 9) * 10 : r.i(11, 49), b = r.i(2, 9) * 10; return h(a, '×', b, '=', B(a * b)); }],
    ['3204', '(몇) × (몇십몇)', 'v4', r => vmul(r, [2, 9], [12, 99], (a, b) => b % 10)],
    ['3205', '(몇십몇) × (몇십몇) ①', 'v3', r => vmul(r, [11, 49], [11, 49], (a, b) => a % 10 && b % 10 && mulCarries(a, b % 10) + mulCarries(a, Math.floor(b / 10)) <= 1), CALC, '올림이 한 번까지'],
    ['3206', '(몇십몇) × (몇십몇) ②', 'v3', r => vmul(r, [13, 99], [13, 99], (a, b) => a % 10 && b % 10 && mulCarries(a, b % 10) + mulCarries(a, Math.floor(b / 10)) >= 2), CALC, '올림이 여러 번'],
  ]);
  unit(3, 2, '나눗셈', [
    ['3211', '(몇십) ÷ (몇)', 'd3', r => divs(r, [20, 90], [2, 6], (a, b) => a % 10 === 0 && a % b === 0 && a / b >= 10), CALC, '나머지 없음'],
    ['3212', '(몇십몇) ÷ (몇) ①', 'd3', r => divs(r, [22, 99], [2, 4], (a, b) => a % 10 && a % b === 0 && Math.floor(a / 10) % b === 0), CALC, '내림 없고 나머지 없음'],
    ['3213', '(몇십몇) ÷ (몇) ②', 'd3', r => divs(r, [24, 98], [2, 8], (a, b) => a % 10 && a % b === 0 && a / b >= 10 && Math.floor(a / 10) % b), CALC, '내림 있고 나머지 없음'],
    ['3214', '(몇십몇) ÷ (몇) ③', 'd3', r => divs(r, [11, 89], [2, 9], (a, b) => a % b && a / b < 10 && a > b * 2), '몫과 나머지를 구하세요.', '몫이 한 자리, 나머지 있음'],
    ['3215', '(몇십몇) ÷ (몇) ④', 'd3', r => divs(r, [23, 99], [2, 8], (a, b) => a % b && a / b >= 10 && Math.floor(a / 10) % b), '몫과 나머지를 구하세요.', '내림 있고 나머지 있음'],
    ['3216', '(세 자리 수) ÷ (한 자리 수) ①', 'd3L', r => divs(r, [104, 999], [2, 9], (a, b) => a % b === 0), CALC, '나머지 없음'],
    ['3217', '(세 자리 수) ÷ (한 자리 수) ②', 'd3L', r => divs(r, [104, 999], [2, 9], (a, b) => a % b), '몫과 나머지를 구하세요.', '나머지 있음'],
  ]);
  unit(3, 2, '분수', [
    ['3229', '전체의 분수만큼 색칠하기', 'p2', r => {
      const [d, k] = r.u(() => [r.i(3, 9), r.i(2, 4)], (d, k) => d * k <= 30), all = d * k;
      const cols = r.i(0, 1) ? d : r.p([3, 4, 5, 6, 7, 8, 9, 10].filter(c => all % c === 0 && all / c >= 2 && all / c <= 4));
      return { k: 'color', n: r.i(1, d - 1), d, all, cols, shape: r.p(['heart', 'star', 'circle', 'square']) };
    }, '전체의 분수만큼 색칠하세요.'],
    ['3221', '어떤 수의 분수만큼 구하기 ①', 'f2', r => { const d = r.i(2, 9), q = r.i(2, 9); return he([d * q, '의', F(1, d), '은', B(q), '입니다.'], [d * q, '×', F(1, d), '=', q]); }, BLANK, '단위분수'],
    ['3222', '어떤 수의 분수만큼 구하기 ②', 'f2', r => { const d = r.i(3, 9), n = r.i(2, d - 1), q = r.i(2, 9); return he([d * q, '의', F(n, d), eun(n), B(n * q), '입니다.'], [d * q, '×', F(n, d), '=', n * q]); }, BLANK, '진분수'],
    ['3226', '분수만큼을 알 때 전체 구하기 ①', 'f2', r => { const d = r.i(2, 9), q = r.i(2, 9); return he([B(d * q), '의', F(1, d), '은', q, '입니다.'], [d * q, '×', F(1, d), '=', q]); }, BLANK, '단위분수'],
    ['3227', '분수만큼을 알 때 전체 구하기 ②', 'f2', r => { const [n, d] = r.u(() => { const d = r.i(3, 9); return [r.i(2, d - 1), d]; }, () => true), q = r.i(2, 9); return he([B(d * q), '의', F(n, d), eun(n), n * q, '입니다.'], [d * q, '×', F(n, d), '=', n * q]); }, BLANK, '진분수'],
    ['3241', '쓰고 남은 양 구하기', 'p2L', (r, i) => {
      const [d, k] = r.u(() => [r.i(3, 9), r.i(2, 6)], (d, k) => d * k >= 10 && d * k <= 48), n = r.i(1, d - 1);
      return { k: 'story', s: (r.base + i * 3) % STORIES.length, all: d * k, n, d, ans: (d - n) * k }; // 이야기가 차례로 돌아가게
    }, '문제를 읽고 답을 구하세요.', '분수 문장제'],
    ['3223', '대분수를 가분수로', 'f2', r => { const [w, n, d] = mix(r, 1, 6, 2, 9); return h(M(w, n, d), '=', F(B(w * d + n), d)); }, BLANK],
    ['3224', '가분수를 대분수로', 'f2', r => { const [w, n, d] = mix(r, 1, 6, 2, 9); return h(F(w * d + n, d), '=', M(B(w), B(n), d)); }, BLANK],
    ['3242', '조건을 만족하는 분수 찾기', 'p2', r => {
      const [a, b] = r.u(() => [r.i(2, 9), r.i(3, 14)], (a, b) => a < b && b - a < 10 && a + b < 20), top = r.i(0, 1);
      return { k: 'cond', kind: top ? '가분수' : '진분수', sum: a + b, diff: b - a, ans: top ? [b, a] : [a, b] };
    }, '조건을 모두 만족하는 분수를 구하세요.', '분자와 분모의 합과 차'],
    ['3228', '가분수끼리, 대분수끼리의 크기 비교', 'f2', r => {
      // 절반은 자연수 부분이 같거나 하나 차이 나는 가까운 수끼리 비교
      const d = r.i(3, 9), near = r.i(0, 1);
      const [a, b] = r.u(() => [r.i(d + 1, d * 10 - 1), r.i(d + 1, d * 10 - 1)], (a, b) => a !== b && a % d && b % d && (!near || Math.abs(a - b) < d));
      return r.i(0, 1) ? h(F(a, d), C(sign(a, b)), F(b, d)) : h(same(a, d), C(sign(a, b)), same(b, d));
    }, '○ 안에 >, <를 알맞게 쓰세요.', '분모가 같음'],
    ['3225', '분모가 같은 분수의 크기 비교', 'f2', r => {
      const d = r.i(3, 9), [a, b] = r.u(() => [r.i(d + 1, d * 5), r.i(d + 1, d * 5)], (a, b) => a % d && b % d && Math.abs(a - b) <= d);
      const A = [F(a, d), same(a, d)], Bq = [F(b, d), same(b, d)], f = r.i(0, 2);
      return h(A[f === 0 ? 0 : 1], C(sign(a, b)), Bq[f === 1 ? 0 : 1]);
    }, COMP, '가분수와 대분수'],
  ]);
  unit(3, 2, '들이와 무게', [
    ['3231', '들이의 덧셈', 'u3', r => units(r, '+', ['L', 'mL'], 1000, [1, 8], 50), CALC, 'L와 mL'],
    ['3232', '들이의 뺄셈', 'u3', r => units(r, '−', ['L', 'mL'], 1000, [1, 9], 50), CALC, 'L와 mL'],
    ['3233', '무게의 덧셈', 'u3', r => units(r, '+', ['kg', 'g'], 1000, [1, 8], 50), CALC, 'kg과 g'],
    ['3234', '무게의 뺄셈', 'u3', r => units(r, '−', ['kg', 'g'], 1000, [1, 9], 50), CALC, 'kg과 g'],
  ]);

  // 4학년 ────────────────────
  unit(4, 1, '큰 수', [
    ['4101', '큰 수 뛰어 세기', 's1', r => { const s = r.p([1000, 10000, 100000, 1000000]); return seq(r, r.i(11, 59) * s + r.i(1, 9) * s / 10, s, 5, 2); }, '뛰어 세어 빈칸에 알맞은 수를 쓰세요.'],
    ['4102', '큰 수의 크기 비교', 'h2', r => { const p = 10 ** r.i(2, 5); const x = compare(r, 100, 999), k = r.i(0, p - 1), m = r.i(0, p - 1); const a = x.t[0] * p + k, b = x.t[2] * p + m; return h(a, C(sign(a, b)), b); }, COMP],
  ]);
  unit(4, 1, '각도', [
    ['4111', '각도의 합과 차', 'h2', r => { const a = r.i(4, 34) * 5, b = r.i(3, 30) * 5; if (r.i(0, 1) || a === b) return he([a + '°', '+', b + '°', '=', B(a + b + '°')], [a, '+', b, '=', a + b]); const [x, y] = a > b ? [a, b] : [b, a]; return he([x + '°', '−', y + '°', '=', B(x - y + '°')], [x, '−', y, '=', x - y]); }],
    ['4112', '삼각형에서 나머지 한 각', 't2', r => { const [a, b] = r.u(() => [r.i(4, 24) * 5, r.i(4, 24) * 5], (a, b) => a + b <= 160); return he([a + '°', ',', b + '°', '➜', B(180 - a - b + '°')], [180, '−', a, '−', b, '=', 180 - a - b]); }, '삼각형의 두 각의 크기를 보고 나머지 한 각의 크기를 구하세요.'],
  ]);
  unit(4, 1, '곱셈과 나눗셈', [
    ['4121', '(세 자리 수) × (몇십)', 'v4', r => { const [a] = r.u(() => [r.i(101, 989)], a => a % 10), b = r.i(2, 9) * 10; return v('×', a, b, a * b); }],
    ['4122', '(세 자리 수) × (두 자리 수)', 'v3', r => vmul(r, [102, 989], [12, 98], (a, b) => a % 10 && b % 10)],
    ['4123', '(몇백몇십) ÷ (몇십)', 'd3', r => { const b = r.i(2, 9) * 10, q = r.i(2, 9), m = r.i(0, 1) ? r.i(1, b / 10 - 1) * 10 : 0; return b * q + m < 100 ? ld(b * 5 + m, b, 5, m) : ld(b * q + m, b, q, m); }, '몫과 나머지를 구하세요.', '나머지가 없으면 몫만 쓰기'],
    ['4124', '(두 자리 수) ÷ (두 자리 수)', 'd3', r => divs(r, [34, 99], [11, 45], (a, b) => a >= b * 2 && b % 10), '몫과 나머지를 구하세요.'],
    ['4125', '(세 자리 수) ÷ (두 자리 수) ①', 'd3', r => divs(r, [100, 890], [12, 98], (a, b) => b % 10 && a / b < 10 && a / b >= 2), '몫과 나머지를 구하세요.', '몫이 한 자리'],
    ['4126', '(세 자리 수) ÷ (두 자리 수) ②', 'd3', r => divs(r, [132, 999], [11, 79], (a, b) => b % 10 && a % b === 0 && a / b >= 10), CALC, '몫이 두 자리, 나머지 없음'],
    ['4127', '(세 자리 수) ÷ (두 자리 수) ③', 'd3', r => divs(r, [132, 999], [11, 79], (a, b) => b % 10 && a % b && a / b >= 10), '몫과 나머지를 구하세요.', '몫이 두 자리, 나머지 있음'],
  ]);
  const FR4 = '계산을 하세요. 가분수는 대분수로 고치세요.';
  unit(4, 2, '분수의 덧셈과 뺄셈', [
    ['4201', '진분수의 덧셈 ①', 'f2', r => { const [d, a, b] = r.u(() => { const d = r.i(4, 12); return [d, r.i(1, d - 2), r.i(1, d - 2)]; }, (d, a, b) => a + b <= d); return h(F(a, d), '+', F(b, d), '=', O(same(a + b, d))); }, CALC, '합이 1까지, 분모가 같음'],
    ['4202', '진분수의 덧셈 ②', 'f2', r => { const [d, a, b] = r.u(() => { const d = r.i(4, 12); return [d, r.i(2, d - 1), r.i(2, d - 1)]; }, (d, a, b) => a + b > d); return h(F(a, d), '+', F(b, d), '=', O(same(a + b, d))); }, FR4, '합이 1보다 큼, 분모가 같음'],
    ['4203', '진분수의 뺄셈', 'f2', r => { const [d, a, b] = r.u(() => { const d = r.i(4, 12); return [d, r.i(2, d - 1), r.i(1, d - 2)]; }, (d, a, b) => a > b); return h(F(a, d), '−', F(b, d), '=', O(same(a - b, d))); }, CALC, '분모가 같음'],
    ['4204', '대분수의 덧셈', 'f2', r => { const d = r.i(3, 11), a = [r.i(1, 6), r.i(1, d - 1), d], b = [r.i(1, 6), r.i(1, d - 1), d]; return h(M(...a), '+', M(...b), '=', O(same(imp(a)[0] + imp(b)[0], d))); }, FR4, '분모가 같음'],
    ['4205', '대분수의 뺄셈 ①', 'f2', r => { const [d, a, b] = r.u(() => { const d = r.i(4, 11); return [d, r.i(2, d - 1), r.i(1, d - 2)]; }, (d, a, b) => a > b); const y = r.i(1, 5), x = y + r.i(0, 4); return h(M(x, a, d), '−', M(y, b, d), '=', O(same((x - y) * d + a - b, d))); }, CALC, '받아내림 없음, 분모가 같음'],
    ['4206', '(자연수) − (분수)', 'f2', r => { const d = r.i(3, 11), n = r.i(1, d - 1), x = r.i(1, 8), y = x > 2 ? r.i(0, x - 2) : 0; return h(x, '−', y ? M(y, n, d) : F(n, d), '=', O(same((x - y) * d - n, d))); }],
    ['4207', '대분수의 뺄셈 ②', 'f2', r => { const [d, a, b] = r.u(() => { const d = r.i(4, 11); return [d, r.i(1, d - 2), r.i(2, d - 1)]; }, (d, a, b) => a < b); const y = r.i(1, 5), x = y + r.i(1, 4); return h(M(x, a, d), '−', M(y, b, d), '=', O(same((x - y) * d + a - b, d))); }, CALC, '받아내림 있음, 분모가 같음'],
  ]);
  const vdec = (r, op, pa, pb, max) => {
    const P = Math.max(pa, pb), A = 10 ** (P - pa), Bq = 10 ** (P - pb);
    const [a, b] = r.u(() => [r.i(2, max * 10 ** pa - 1), r.i(2, max * 10 ** pb - 1)], (a, b) => (pa === 0 || a % 10) && (pb === 0 || b % 10) && (op === '+' || a * A > b * Bq));
    return v(op, dec(a, pa), dec(b, pb), decTrim(op === '+' ? a * A + b * Bq : a * A - b * Bq, P));
  };
  unit(4, 2, '소수의 덧셈과 뺄셈', [
    ['4211', '소수의 크기 비교', 'h2', r => { const [a, pa, b, pb] = r.u(() => { const a = r.i(101, 9999), pa = r.i(2, 3), pb = r.i(2, 3); return [a, pa, Math.round(a * 10 ** (pb - pa)) + r.i(-9, 9), pb]; }, (a, pa, b, pb) => a % 10 && b % 10 && b > 0 && a * 10 ** pb !== b * 10 ** pa); return h(dec(a, pa), C(sign(a * 10 ** (3 - pa), b * 10 ** (3 - pb))), dec(b, pb)); }, COMP, '소수 두 자리·세 자리 수'],
    ['4212', '소수 사이의 관계', 'h2', r => { const n = nz(r, 11, 999), p = r.i(1, 2), k = r.i(1, 2); return r.i(0, 1) ? h(dec(n, p), '×', 10 ** k, '=', B(p >= k ? dec(n, p - k) : n * 10 ** (k - p))) : he([dec(n, p), '의', F(1, 10 ** k), '➜', B(dec(n, p + k))], [dec(n, p), '×', F(1, 10 ** k), '=', dec(n, p + k)]); }, BLANK, '10배, 100배, 1/10, 1/100'],
    ['4213', '소수의 덧셈 ①', 'v4', r => vdec(r, '+', 1, 1, 10), CALC, '소수 한 자리 수'],
    ['4214', '소수의 덧셈 ②', 'v4', r => vdec(r, '+', 2, 2, 10), CALC, '소수 두 자리 수'],
    ['4215', '소수의 덧셈 ③', 'v4', r => { const p = r.p([[1, 2], [2, 1], [0, 2], [0, 1]]); return vdec(r, '+', p[0], p[1], 10); }, CALC, '자릿수가 다른 수'],
    ['4216', '소수의 뺄셈 ①', 'v4', r => vdec(r, '−', 1, 1, 10), CALC, '소수 한 자리 수'],
    ['4217', '소수의 뺄셈 ②', 'v4', r => vdec(r, '−', 2, 2, 10), CALC, '소수 두 자리 수'],
    ['4218', '소수의 뺄셈 ③', 'v4', r => { const p = r.p([[1, 2], [2, 1], [0, 2], [0, 1]]); return vdec(r, '−', p[0], p[1], 10); }, CALC, '자릿수가 다른 수'],
  ]);

  // 5학년 ────────────────────
  // 식의 각 단계가 0 이상의 자연수가 되도록 고른다
  const mixed = (r, forms) => {
    for (;;) {
      const n = Array.from({ length: 5 }, () => r.i(2, 9)), big = r.i(12, 60);
      const out = r.p(forms)(n, big);
      if (out && Number.isInteger(out[1]) && out[1] >= 0) return h(...out[0], '=', O(out[1]));
    }
  };
  unit(5, 1, '자연수의 혼합 계산', [
    ['5101', '덧셈과 뺄셈이 섞인 식', 'w2', r => mixed(r, [
      ([a, b], x) => { const y = a * b; return x + y - 17 >= 0 && [[x, '+', y, '−', 17 - a], x + y - 17 + a]; },
      ([a, b, c], x) => x > a + b * c && [[x, '−', '(', a, '+', b * c, ')'], x - a - b * c],
      ([a, b, c], x) => x > a * 3 && [[x, '−', a * 3, '+', b * c], x - a * 3 + b * c],
      ([a, b, c], x) => b * c > a && x > b * c - a && [[x, '−', '(', b * c, '−', a, ')'], x - b * c + a],
    ])],
    ['5102', '곱셈과 나눗셈이 섞인 식', 'w2', r => mixed(r, [
      ([a, b, c]) => a !== b && [[a * b, '÷', a, '×', c], b * c],
      ([a, b, c, d]) => c !== b && [[a * c, '×', b, '÷', c], a * b],
      ([a, b, c]) => a * b <= 40 && [[a * b * c, '÷', '(', a, '×', b, ')'], c],
      ([a, b, c]) => b !== c && [[a, '×', '(', b * c, '÷', b, ')'], a * c],
    ])],
    ['5103', '덧셈, 뺄셈, 곱셈이 섞인 식', 'w2', r => mixed(r, [
      ([a, b, c], x) => x + b * c >= a && [[x, '+', b, '×', c, '−', a], x + b * c - a],
      ([a, b, c], x) => x >= b * c && [[x, '−', b, '×', c, '+', a], x - b * c + a],
      ([a, b, c, d], x) => (a + b) * c >= x && [['(', a, '+', b, ')', '×', c, '−', x], (a + b) * c - x],
      ([a, b, c], x) => b > c && x >= a * (b - c) && [[x, '−', a, '×', '(', b, '−', c, ')'], x - a * (b - c)],
    ])],
    ['5104', '덧셈, 뺄셈, 나눗셈이 섞인 식', 'w2', r => mixed(r, [
      ([a, b, c], x) => x + b >= a && [[x, '+', b * c, '÷', c, '−', a], x + b - a],
      ([a, b, c], x) => [[x, '−', b * c, '÷', c, '+', a], x - b + a],
      ([a, b, c, d], x) => c * d > x && c >= a && [['(', x, '+', c * d - x, ')', '÷', d, '−', a], c - a],
      ([a, b, c], x) => b * c > a && [[x, '−', '(', a, '+', b * c - a, ')', '÷', c], x - b],
    ])],
    ['5105', '네 가지 연산이 섞인 식', 'w2', r => mixed(r, [
      ([a, b, c, d, e]) => a + b * c >= d && [[a, '+', b, '×', c, '−', d * e, '÷', e], a + b * c - d],
      ([a, b, c, d, e]) => a * b >= c && c * d > e && [[a, '×', b, '−', '(', c * d - e, '+', e, ')', '÷', d], a * b - c],
      ([a, b, c, d, e]) => a > b && [['(', a, '−', b, ')', '×', c, '+', d * e, '÷', e], (a - b) * c + d],
      ([a, b, c, d, e]) => a + c * d >= e && [[a * b, '÷', b, '+', c, '×', d, '−', e], a + c * d - e],
    ])],
  ]);
  const divisors = n => Array.from({ length: n }, (_, i) => i + 1).filter(d => n % d === 0);
  const pairWithGcd = (r, max) => r.u(() => { const g = r.i(2, 12); return [g * r.i(1, 8), g * r.i(1, 8)]; }, (a, b) => a !== b && a <= max && b <= max && a > 3 && b > 3);
  unit(5, 1, '약수와 배수', [
    ['5111', '약수 구하기', 't2', r => { const [n] = r.u(() => [r.i(6, 60)], n => divisors(n).length <= 10); return { k: 'h', t: [n, '➜', O(divisors(n).join(', '))], chk: ['약수', n] }; }, '약수를 모두 구하세요.'],
    ['5112', '배수 구하기', 't2', r => { const n = r.i(3, 25); return { k: 'h', t: [n, '➜', O([1, 2, 3, 4, 5].map(i => i * n).join(', '))], chk: ['배수', n] }; }, '배수를 가장 작은 수부터 차례로 5개 쓰세요.'],
    ['5113', '최대공약수 구하기', 'w2', r => { const [a, b] = pairWithGcd(r, 72); return { k: 'h', t: ['(', a, ',', b, ')', '➜', B(gcd(a, b))], chk: ['최대공약수', a, b] }; }, '두 수의 최대공약수를 구하세요.'],
    ['5114', '최소공배수 구하기', 'w2', r => { const [a, b] = r.u(() => pairWithGcd(r, 48), (a, b) => lcm(a, b) <= 240); return { k: 'h', t: ['(', a, ',', b, ')', '➜', B(lcm(a, b))], chk: ['최소공배수', a, b] }; }, '두 수의 최소공배수를 구하세요.'],
  ]);
  unit(5, 1, '약분과 통분', [
    ['5121', '크기가 같은 분수', 'f2', r => { const [n, d] = prop(r, 2, 9), k = r.i(2, 9), up = r.i(0, 1), top = r.i(0, 1); const big = top ? F(B(n * k), d * k) : F(n * k, B(d * k)), small = top ? F(B(n), d) : F(n, B(d)); return up ? h(F(n, d), '=', big) : h(F(n * k, d * k), '=', small); }, BLANK],
    ['5122', '기약분수로 나타내기', 'f2', r => { const [n, d] = prop(r, 2, 12), k = r.i(2, 9); return h(F(n * k, d * k), '=', O(F(n, d))); }, '기약분수로 나타내세요.'],
    ['5123', '통분하기', 'f2', r => { const [a, b] = diffPair(r, () => true), m = lcm(a[1], b[1]); return { k: 'h', t: ['(', F(...a), ',', F(...b), ')', '➜', '(', F(B(a[0] * m / a[1]), B(m)), ',', F(B(b[0] * m / b[1]), B(m)), ')'], chk: ['통분', a, b, m] }; }, '두 분모의 최소공배수를 공통분모로 하여 통분하세요.'],
    ['5124', '분모가 다른 분수의 크기 비교', 'f2', r => { const [a, b] = diffPair(r, (x, y) => x !== y); return h(F(...a), C(sign(a[0] * b[1], b[0] * a[1])), F(...b)); }, COMP],
    ['5125', '분수와 소수의 관계', 'f2', r => { const [d, n] = r.u(() => { const d = r.p([2, 4, 5, 8, 20, 25, 50]); return [d, r.i(1, d - 1)]; }, (d, n) => gcd(d, n) === 1), s = decTrim(n * 1000 / d, 3); return r.i(0, 1) ? h(F(n, d), '=', O(s)) : h(s, '=', O(F(n, d))); }, '분수는 소수로, 소수는 기약분수로 나타내세요.'],
  ]);
  const fadd = (a, b) => red(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
  const fsub = (a, b) => red(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
  unit(5, 1, '분수의 덧셈과 뺄셈', [
    ['5131', '진분수의 덧셈 ①', 'f2', r => { const [a, b] = diffPair(r, (x, y, d) => x + y < d); return h(F(...a), '+', F(...b), '=', O(fadd(a, b))); }, FRAC, '합이 1보다 작음'],
    ['5132', '진분수의 덧셈 ②', 'f2', r => { const [a, b] = diffPair(r, (x, y, d) => x + y > d); return h(F(...a), '+', F(...b), '=', O(fadd(a, b))); }, FRAC, '합이 1보다 큼'],
    ['5133', '대분수의 덧셈', 'f2', r => { const [a, b] = mixPair(r, () => true); return h(M(...a), '+', M(...b), '=', O(fadd(imp(a), imp(b)))); }, FRAC],
    ['5134', '진분수의 뺄셈', 'f2', r => { const [a, b] = diffPair(r, (x, y) => x > y); return h(F(...a), '−', F(...b), '=', O(fsub(a, b))); }, FRAC],
    ['5135', '대분수의 뺄셈 ①', 'f2', r => { const [a, b] = mixPair(r, (x, y, a, b) => x > y && a[0] >= b[0]); return h(M(...a), '−', M(...b), '=', O(fsub(imp(a), imp(b)))); }, FRAC, '받아내림 없음'],
    ['5136', '대분수의 뺄셈 ②', 'f2', r => { const [a, b] = mixPair(r, (x, y, a, b) => x < y && a[0] > b[0]); return h(M(...a), '−', M(...b), '=', O(fsub(imp(a), imp(b)))); }, FRAC, '받아내림 있음'],
  ]);
  const PLACE = { 10: '십의 자리', 100: '백의 자리', 1000: '천의 자리' };
  unit(5, 2, '수의 범위와 어림하기', [
    ['5201', '올림, 버림, 반올림', 't2', r => { const u = r.p([10, 100, 1000]), [n] = r.u(() => [r.i(1001, 59999)], n => n % u), w = r.p(['올림', '버림', '반올림']); const a = (w === '올림' ? Math.ceil(n / u) : w === '버림' ? Math.floor(n / u) : Math.floor((n + u / 2) / u)) * u; return { k: 'h', t: [n, `(${w}, ${PLACE[u]})`, '➜', B(a)], chk: [w, n, u] }; }, '괄호 안의 방법으로 어림하여 주어진 자리까지 나타내세요.'],
  ]);
  const fmul = (a, b) => red(a[0] * b[0], a[1] * b[1]);
  unit(5, 2, '분수의 곱셈', [
    ['5211', '(진분수) × (자연수)', 'f2', r => { const a = prop(r, 2, 12), n = r.i(2, 15); return h(F(...a), '×', n, '=', O(fmul(a, [n, 1]))); }, FRAC],
    ['5212', '(자연수) × (진분수)', 'f2', r => { const a = prop(r, 2, 12), n = r.i(2, 20); return h(n, '×', F(...a), '=', O(fmul(a, [n, 1]))); }, FRAC],
    ['5213', '(대분수) × (자연수)', 'f2', r => { const a = mix(r, 1, 4, 2, 9), n = r.i(2, 9); return r.i(0, 1) ? h(M(...a), '×', n, '=', O(fmul(imp(a), [n, 1]))) : h(n, '×', M(...a), '=', O(fmul(imp(a), [n, 1]))); }, FRAC, '(자연수) × (대분수) 포함'],
    ['5214', '(진분수) × (진분수)', 'f2', r => { const a = prop(r, 2, 12), b = prop(r, 2, 12); return h(F(...a), '×', F(...b), '=', O(fmul(a, b))); }, FRAC],
    ['5215', '(대분수) × (대분수)', 'f2', r => { const a = mix(r, 1, 4, 2, 8), b = mix(r, 1, 4, 2, 8); return h(M(...a), '×', M(...b), '=', O(fmul(imp(a), imp(b)))); }, FRAC],
    ['5216', '세 분수의 곱셈', 'f2', r => { const a = prop(r, 2, 9), b = prop(r, 2, 9), c = prop(r, 2, 9); return h(F(...a), '×', F(...b), '×', F(...c), '=', O(red(a[0] * b[0] * c[0], a[1] * b[1] * c[1]))); }, FRAC],
  ]);
  const vmdec = (r, A, pa, Bq, pb) => { const [a, b] = r.u(() => [r.i(...A), r.i(...Bq)], (a, b) => a % 10 && b % 10 && a * b % 10); return v('×', dec(a, pa), dec(b, pb), dec(a * b, pa + pb)); };
  unit(5, 2, '소수의 곱셈', [
    ['5221', '(소수) × (자연수) ①', 'v4', r => { const p = r.i(1, 2); return vmdec(r, p === 1 ? [2, 9] : [11, 99], p, [2, 9], 0); }, CALC, '1보다 작은 소수'],
    ['5222', '(소수) × (자연수) ②', 'v3', r => { const p = r.i(1, 2); return vmdec(r, p === 1 ? [11, 99] : [101, 899], p, r.i(0, 1) ? [2, 9] : [11, 39], 0); }, CALC, '1보다 큰 소수'],
    ['5223', '(자연수) × (소수)', 'v3', r => { const p = r.i(1, 2); return vmdec(r, [3, 49], 0, p === 1 ? [2, 59] : [11, 99], p); }],
    ['5224', '(소수) × (소수) ①', 'v4', r => { const p = r.i(1, 2); return vmdec(r, p === 1 ? [2, 9] : [11, 99], p, [2, 9], 1); }, CALC, '1보다 작은 소수'],
    ['5225', '(소수) × (소수) ②', 'v3', r => { const p = r.i(1, 2); return vmdec(r, p === 1 ? [11, 99] : [101, 699], p, [11, 79], 1); }, CALC, '1보다 큰 소수'],
    ['5226', '곱의 소수점 위치', 'h2', r => { const p = r.i(1, 3), n = nz(r, 11, 9999), k = r.i(1, 3); return r.i(0, 1) ? h(dec(n, p), '×', 10 ** k, '=', B(p >= k ? dec(n, p - k) : n * 10 ** (k - p))) : h(n, '×', dec(1, p), '=', B(dec(n, p))); }],
  ]);
  unit(5, 2, '평균과 가능성', [
    ['5231', '평균 구하기', 't2', r => { const [a] = r.u(() => { const m = r.i(3, 5); return [Array.from({ length: m }, () => r.i(5, 60))]; }, a => a.reduce((x, y) => x + y) % a.length === 0 && Math.max(...a) - Math.min(...a) < 30 && new Set(a).size > 1); const m = a.reduce((x, y) => x + y) / a.length; return { k: 'h', t: [a.join(', '), '➜', B(m)], chk: ['평균', a] }; }, '수들의 평균을 구하세요.'],
  ]);

  // 6학년 ────────────────────
  const fdiv = (a, b) => red(a[0] * b[1], a[1] * b[0]);
  unit(6, 1, '분수의 나눗셈', [
    ['6101', '(자연수) ÷ (자연수)의 몫을 분수로', 'f2', r => { const [a, b] = r.u(() => [r.i(1, 20), r.i(2, 15)], (a, b) => a % b); return h(a, '÷', b, '=', O(red(a, b))); }, FRAC],
    ['6102', '(진분수) ÷ (자연수)', 'f2', r => { const a = prop(r, 3, 15), n = r.i(2, 9); return h(F(...a), '÷', n, '=', O(fdiv(a, [n, 1]))); }, FRAC],
    ['6103', '(대분수) ÷ (자연수)', 'f2', r => { const a = mix(r, 1, 6, 2, 9), n = r.i(2, 9); return h(M(...a), '÷', n, '=', O(fdiv(imp(a), [n, 1]))); }, FRAC],
  ]);
  // 몫 q(소수점 아래 pq자리)를 먼저 고르고 나누어지는 수를 만든다
  const lddec = (r, Q, pq, D, ok) => { const [q, b] = r.u(() => [r.i(...Q), r.i(...D)], (q, b) => q % 10 && ok(q * b, q, b)); return ld(decTrim(q * b, pq), b, dec(q, pq)); };
  unit(6, 1, '소수의 나눗셈', [
    ['6111', '(소수) ÷ (자연수) ①', 'd3L', r => { const p = r.i(1, 2); return lddec(r, p === 1 ? [11, 199] : [111, 499], p, [2, 9], n => n % 10 && n < 10 ** (p + 2)); }, CALC, '몫이 1보다 큼'],
    ['6112', '(소수) ÷ (자연수) ②', 'd3', r => lddec(r, [11, 99], 2, [2, 9], n => n % 10), CALC, '몫이 1보다 작음'],
    ['6113', '(소수) ÷ (자연수) ③', 'd3L', r => lddec(r, [105, 499], 2, [2, 8], n => n % 10 === 0 && n % 100 !== 0), CALC, '소수점 아래 0을 내려 계산'],
    ['6114', '(소수) ÷ (자연수) ④', 'd3L', r => lddec(r, [101, 909], 2, [2, 9], (n, q) => Math.floor(q / 10) % 10 === 0 && n % 10), CALC, '몫의 소수 첫째 자리에 0'],
    ['6115', '(자연수) ÷ (자연수)', 'd3L', r => { const p = r.i(1, 2); return lddec(r, p === 1 ? [12, 199] : [105, 999], p, [2, 8], n => n % 10 ** p === 0 && n / 10 ** p <= 60); }, '나누어떨어질 때까지 계산하여 몫을 소수로 나타내세요.', '몫이 소수'],
  ]);
  unit(6, 1, '비와 비율', [
    ['6121', '비율을 분수로 나타내기', 'f2', r => { const [a, b] = r.u(() => [r.i(1, 20), r.i(2, 25)], (a, b) => a < b); return he([a, ':', b, '➜', O(red(a, b))], [a, '÷', b, '=', red(a, b)]); }, '비율을 기약분수로 나타내세요.'],
    ['6122', '비율을 백분율로 나타내기', 'f2', r => { if (r.i(0, 1)) { const n = r.i(1, 99); return he([decTrim(n, 2), '➜', B(n), '%'], [decTrim(n, 2), '×', 100, '=', n]); } const d = r.p([2, 4, 5, 10, 20, 25, 50]), n = r.i(1, d - 1); return he([F(n, d), '➜', B(n * 100 / d), '%'], [F(n, d), '×', 100, '=', n * 100 / d]); }, BLANK],
  ]);
  unit(6, 2, '분수의 나눗셈', [
    ['6201', '(진분수) ÷ (진분수) ①', 'f2', r => { const [d, a, b] = r.u(() => { const d = r.i(5, 15); return [d, r.i(1, d - 1), r.i(1, d - 1)]; }, (d, a, b) => a !== b && gcd(a, d) === 1 && gcd(b, d) === 1); return h(F(a, d), '÷', F(b, d), '=', O(red(a, b))); }, FRAC, '분모가 같음'],
    ['6202', '(진분수) ÷ (진분수) ②', 'f2', r => { const [a, b] = diffPair(r, () => true); return h(F(...a), '÷', F(...b), '=', O(fdiv(a, b))); }, FRAC, '분모가 다름'],
    ['6203', '(자연수) ÷ (진분수)', 'f2', r => { const n = r.i(2, 15), b = prop(r, 2, 9); return h(n, '÷', F(...b), '=', O(fdiv([n, 1], b))); }, FRAC],
    ['6204', '(대분수) ÷ (분수)', 'f2', r => { const a = mix(r, 1, 5, 2, 9); if (r.i(0, 1)) { const b = prop(r, 2, 9); return h(M(...a), '÷', F(...b), '=', O(fdiv(imp(a), b))); } const b = mix(r, 1, 4, 2, 9); return h(M(...a), '÷', M(...b), '=', O(fdiv(imp(a), imp(b)))); }, FRAC, '대분수끼리의 나눗셈 포함'],
  ]);
  unit(6, 2, '소수의 나눗셈', [
    ['6211', '(소수) ÷ (소수) ①', 'w2', r => { const [b, q] = r.u(() => [r.i(2, 49), r.i(2, 28)], (b, q) => b % 10 && b * q % 10 && b * q < 1000); return h(dec(b * q, 1), '÷', dec(b, 1), '=', O(q)); }, CALC, '소수 한 자리 수끼리'],
    ['6212', '(소수) ÷ (소수) ②', 'w2', r => { const [b, q] = r.u(() => [r.i(11, 199), r.i(2, 28)], (b, q) => b % 10 && b * q % 10 && b * q < 3000); return h(dec(b * q, 2), '÷', dec(b, 2), '=', O(q)); }, CALC, '소수 두 자리 수끼리'],
    ['6213', '(소수) ÷ (소수) ③', 'w2', r => { const [b, q] = r.u(() => [r.i(2, 49), r.i(11, 99)], (b, q) => b % 10 && q % 10 && b * q % 10 && b * q < 3000); return h(dec(b * q, 2), '÷', dec(b, 1), '=', O(dec(q, 1))); }, CALC, '자릿수가 다름'],
    ['6214', '(자연수) ÷ (소수)', 'w2', r => { const p = r.i(1, 2), [b, q] = r.u(() => [r.i(2, p === 1 ? 95 : 175), r.i(2, 60)], (b, q) => b % 10 && b * q % 10 ** p === 0 && b * q / 10 ** p <= 99); return h(b * q / 10 ** p, '÷', dec(b, p), '=', O(q)); }],
    ['6215', '몫을 반올림하여 나타내기', 'w2', r => { const [a, b] = r.u(() => [r.i(5, 99), r.p([3, 6, 7, 9, 11, 13])], (a, b) => a % b && a > b && a * 100 % b), q = Math.floor((a * 20 + b) / (2 * b)); return { k: 'h', t: [a, '÷', b, '➜', O(dec(q, 1))], chk: ['몫반올림', a, b] }; }, '몫을 반올림하여 소수 첫째 자리까지 나타내세요.'],
  ]);
  unit(6, 2, '비례식과 비례배분', [
    ['6221', '간단한 자연수의 비로 나타내기', 'f2', r => {
      const [a, b] = r.u(() => [r.i(1, 9), r.i(1, 9)], (a, b) => a !== b && gcd(a, b) === 1), f = r.i(0, 2);
      if (f === 0) { const k = r.i(2, 9); return { k: 'h', t: [a * k, ':', b * k, '➜', B(a), ':', B(b)], chk: ['비', [a * k, 1], [b * k, 1], a, b] }; }
      if (f === 1) { const k = r.i(1, 4); return { k: 'h', t: [decTrim(a * k, 1), ':', decTrim(b * k, 1), '➜', B(a), ':', B(b)], chk: ['비', [a * k, 10], [b * k, 10], a, b] }; }
      const [x, y] = diffPair(r, (p, q) => p !== q), p = x[0] * y[1], q = y[0] * x[1], g = gcd(p, q);
      return { k: 'h', t: [F(...x), ':', F(...y), '➜', B(p / g), ':', B(q / g)], chk: ['비', x, y, p / g, q / g] };
    }, '가장 간단한 자연수의 비로 나타내세요.'],
    ['6222', '비례식에서 □ 구하기', 'h2', r => { const [a, b] = r.u(() => [r.i(2, 12), r.i(2, 12)], (a, b) => a !== b && gcd(a, b) === 1), k = r.i(2, 9), t = [a, b, a * k, b * k], i = r.i(0, 3); const s = t.map((n, j) => j === i ? B(n) : n); return { k: 'h', t: [s[0], ':', s[1], '=', s[2], ':', s[3]], e: [a, '×', b * k, '=', b, '×', a * k] }; }, BLANK],
    ['6223', '비례배분', 't2', r => { const [a, b] = r.u(() => [r.i(1, 9), r.i(1, 9)], (a, b) => a !== b && gcd(a, b) === 1), k = r.i(2, 12); return { k: 'h', t: [(a + b) * k, '➜', '(', a, ':', b, ')', '➜', '(', B(a * k), ',', B(b * k), ')'], chk: ['비례배분', (a + b) * k, a, b, a * k, b * k] }; }, '수를 주어진 비로 나누어 (  ,  ) 안에 쓰세요.'],
  ]);

  // 종합 연산 ─────────────────
  // 학기마다 덧셈·뺄셈·곱셈·나눗셈·연산 종합(코드 뒷자리 91~95). 위에 있는 유형의 문제를 골고루 섞는다.
  // 그 학기에 없는 연산은 앞 학기 유형으로 채우고, 아직 배우지 않은 연산은 만들지 않는다.
  // '1106+' 처럼 연산 기호를 붙이면 그 유형에서 그 연산 문제만 쓴다.
  const from = (src, r, i) => {
    if (typeof src === 'function') return src(r);
    const op = src[4], other = op === '+' ? '−' : '+';
    for (;;) { const p = topics[src.slice(0, 4)].gen(r, i); if (!op || (p.t.includes(op) && !p.t.includes(other))) return p; }
  };
  // 묶음마다 한 번씩 돌아가며 나오되, 순서는 문제지와 바퀴마다 다르게
  const blend = groups => (r, i) => {
    const n = groups.length, o = makeRng('종합' + r.base, Math.floor(i / n)), order = groups.map((_, k) => k);
    for (let k = n - 1; k > 0; k--) { const j = o.i(0, k); [order[k], order[j]] = [order[j], order[k]]; }
    const g = groups[order[i % n]];
    return from(Array.isArray(g) ? r.p(g) : g, r, i);
  };
  // 2학년 1학기 곱셈은 같은 수를 여러 번 더하는 뜻까지만 배운다
  const repeated = form => r => {
    const a = r.i(2, 9), n = r.i(2, 5), sum = Array.from({ length: n * 2 - 1 }, (_, k) => k % 2 ? '+' : a);
    return form ? h(B(a), '×', n, '=', ...sum) : h(...sum, '=', B(a * n));
  };
  const REM = '계산을 하세요. 나누어떨어지지 않으면 나머지도 구하세요.';
  const MIXF = '계산을 하세요. 분수는 기약분수로, 가분수는 대분수로 나타내세요.';
  const MIXR = '계산을 하세요. 분수는 기약분수나 대분수로, 나눗셈은 나머지도 구하세요.';
  const MIXD = '계산을 하세요. 가로셈의 답은 기약분수나 대분수로, 세로셈의 답은 소수로 쓰세요.';
  const s1 = ['5132', '5133', '4215'], s2 = ['5135', '5136', '4218'];
  // [학년, 학기, 덧셈, 뺄셈, 곱셈, 나눗셈, 연산] 순서. 각 칸은 [배치, 유형들, 지시문]
  const SUMS = [
    [1, 1, ['h3', ['1103', '1103', '1106+'], BLANK], ['h3', ['1104', '1104', '1106−'], BLANK], null, null, ['h3', null, BLANK]],
    [1, 2, ['c3', ['1211', '1213', '1215', '1216', '1221', '1222'], BLANK], ['c3', ['1212', '1214', '1217', '1223', '1224'], BLANK], null, null, ['c3', null, BLANK]],
    [2, 1, ['c3', ['2111', '2112', '2113', '2114', '2118+', '2119+']], ['c3', ['2115', '2116', '2117', '2118−', '2119−']], ['h2', ['2121', repeated(0), repeated(1)], BLANK], null, ['c2', null]],
    [2, 2, ['c3', ['2111', '2112', '2113', '2114', '2222']], ['c3', ['2115', '2116', '2117', '2223']], ['h3', ['2216', '2216', '2215', '2217'], BLANK], null, ['c3', null]],
    [3, 1, ['c3', ['3101', '3102', '3103', '3132']], ['c3', ['3104', '3105', '3106', '3133']], ['c3', ['3121', '3122', '3123', '3124', '3125']], ['h2', ['3112', '3112', '3111'], BLANK], ['c3', [['3101', '3102', '3103', '3132'], ['3104', '3105', '3106', '3133'], ['3121', '3122', '3123', '3124', '3125'], '3112']]],
    [3, 2, ['c3', ['3102', '3103', '3231', '3233']], ['c3', ['3105', '3106', '3232', '3234']], ['cm', ['3201', '3202', '3203', '3204', '3205', '3206']], ['cd', ['3211', '3212', '3213', '3214', '3215', '3216', '3217'], REM], ['cd', null, REM]],
    [4, 1, ['c3', ['3102', '3103', '4111+']], ['c3', ['3105', '3106', '4111−']], ['cm', ['4121', '4122']], ['cd', ['4123', '4124', '4125', '4126', '4127'], REM], ['cd', null, REM]],
    [4, 2, ['c2', ['4201', '4202', '4204', '4213', '4214', '4215'], FR4], ['c2', ['4203', '4205', '4206', '4207', '4216', '4217', '4218'], FR4], ['cm', ['4121', '4122']], ['cd', ['4124', '4125', '4126', '4127'], REM], ['cd', null, '계산을 하세요. 가분수는 대분수로 고치고, 나눗셈은 나머지도 구하세요.']],
    [5, 1, ['c2', ['5131', '5132', '5133'], FRAC], ['c2', ['5134', '5135', '5136'], FRAC], ['cm', ['4121', '4122']], ['cd', ['4125', '4126', '4127'], REM], ['cm2', [['5131', '5132', '5133'], ['5134', '5135', '5136'], ['5101', '5102'], ['5103', '5104', '5105']], MIXF]],
    [5, 2, ['c2', s1, MIXF], ['c2', s2, MIXF], ['cm2', ['5211', '5212', '5213', '5214', '5215', '5216', '5221', '5222', '5223', '5224', '5225', '5226'], MIXF], ['cd', ['4125', '4126', '4127'], REM], ['cd', null, MIXR]],
    [6, 1, ['c2', s1, MIXF], ['c2', s2, MIXF], ['cm2', ['5213', '5214', '5215', '5222', '5224', '5225'], MIXF], ['cd', ['6101', '6102', '6103', '6111', '6112', '6113', '6114', '6115'], MIXD], ['cd', null, MIXD]],
    [6, 2, ['c2', s1, MIXF], ['c2', s2, MIXF], ['cm2', ['5213', '5214', '5215', '5216', '5222', '5225'], MIXF], ['cm2', ['6201', '6202', '6203', '6204', '6211', '6212', '6213', '6214'], MIXF], ['cm2', null, MIXF]],
  ];
  for (const [g, s, ...kinds] of SUMS) {
    const learned = kinds.slice(0, 4).filter(Boolean).map(k => k[1]);
    unit(g, s, '종합 연산', kinds.flatMap((k, j) => {
      if (!k) return [];
      const groups = k[1] || learned, codes = groups.flat().filter(x => typeof x === 'string');
      const old = codes.filter(c => c.slice(0, 2) !== `${g}${s}`).length;
      const note = old === codes.length ? '앞 학기에 배운 내용' : old ? '앞 학기 내용 포함' : '';
      return [[`${g}${s}9${j + 1}`, ['덧셈', '뺄셈', '곱셈', '나눗셈', '연산'][j] + ' 종합', k[0], blend(groups), k[2], note]];
    }));
  }

  // ───── 문제지 만들기 ─────
  function makeSheet(code, seed, count) {
    const T = topics[code], r = makeRng(code, seed), out = [];
    let seen = new Set();
    for (let i = 0; i < count; i++) {
      let p, key, n = 0;
      do { p = T.gen(r, i); key = JSON.stringify(p); } while (seen.has(key) && ++n < 300);
      // 나올 수 있는 문제를 다 쓴 유형은 처음부터 다시 섞되, 방금 나온 것은 피한다
      if (n >= 300) { seen = new Set([...seen].slice(-4)); do { p = T.gen(r, i); key = JSON.stringify(p); } while (seen.has(key)); }
      seen.delete(key); seen.add(key);
      out.push(p);
    }
    return out;
  }

  // ───── 그리기 ─────
  const OPS = new Set(['+', '−', '×', '÷', '=', ':', '➜']);
  const ans = s => `<span class="ans">${s}</span>`;
  const frac = (n, d) => `<span class="fr"><span>${tok(n)}</span><span>${tok(d)}</span></span>`;
  function tok(t) {
    if (typeof t === 'number') return `<span class="n">${t}</span>`;
    if (typeof t === 'string') {
      if (OPS.has(t)) return `<span class="op">${t}</span>`;
      if (t === '(' || t === ')') return `<span class="pa">${t}</span>`;
      if (t === ',') return '<span class="cm">,</span>';
      return `<span class="${/^[\d.]/.test(t) ? 'n' : 'tx'}">${t}</span>`;
    }
    if ('b' in t) return `<span class="bx${String(t.b).length > 3 ? ' wide' : ''}">${ans(t.b)}</span>`;
    if ('o' in t) return `<span class="open">${ans(typeof t.o === 'object' ? tok(t.o) : t.o)}</span>`;
    if ('c' in t) return `<span class="ci">${ans(t.c === '<' ? '&lt;' : t.c === '>' ? '&gt;' : '=')}</span>`;
    if (t.f) return frac(...t.f);
    return `<span class="mx">${tok(t.m[0])}${frac(t.m[1], t.m[2])}</span>`;
  }

  // 격자 한 칸. row·col 은 1부터, dot 은 숫자 뒤 소수점
  const cell = (row, col, s, cls = '') => `<i class="${cls}" style="grid-area:${row}/${col}">${s}</i>`;
  const places = s => { const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
  function digits(row, end, s, cls = '') {
    const p = places(s), d = s.replace('.', '');
    return [...d].map((ch, i) => cell(row, end - d.length + 1 + i, ch, cls + (p && i === d.length - p - 1 ? ' dot' : ''))).join('');
  }
  const rule = (row, from, to, cls = '') => `<b class="${cls}" style="grid-area:${row}/${from}/auto/${to + 1}"></b>`;

  function drawV({ op, a, b, ans: s }) {
    const add = op !== '×', P = add ? Math.max(places(a), places(b), places(s)) : 0;
    const len = x => x.replace('.', '').length + (add ? P - places(x) : 0);
    const n = Math.max(len(a), len(b) + 1, len(s)) + 1, end = x => add ? n - P + places(x) : n;
    let html = digits(1, end(a), a) + cell(2, 1, op, 'o') + digits(2, end(b), b) + rule(3, 1, n), row = 3;
    const A = Number(a.replace('.', '')), Bv = b.replace('.', '').replace(/^0+/, '');
    if (!add && Bv.length > 1 && !Bv.endsWith('0')) {
      [...Bv].reverse().forEach((d, i) => { html += digits(row++, n - i, String(A * d), 'ans'); });
      html += rule(row, 1, n, 'ans');
    }
    html += digits(row, end(s), s, 'ans');
    return `<div class="grid" style="--n:${n}">${html}</div>`;
  }

  function drawVU({ op, a, b, ans: s, u }) {
    const line = (row, v, cls = '') => [v[0], u[0], v[1], u[1]].map((x, i) => cell(row, i + 2, x, (i % 2 ? 'u ' : '') + (i % 2 ? '' : cls))).join('');
    return `<div class="grid units">${line(1, a)}${cell(2, 1, op, 'o')}${line(2, b)}${rule(3, 1, 5)}${line(3, s, 'ans')}</div>`;
  }

  function longDivision({ a, b, q }) {
    const pa = places(a), P = Math.max(pa, places(q)), given = a.replace('.', '').length;
    const D = (a.replace('.', '') + '0'.repeat(P - pa)), ones = D.length - P - 1;
    const quo = [], rows = [];
    let rem = 0, cur = null, started = false;
    [...D].forEach((ch, i) => {
      const x = rem * 10 + Number(ch), d = Math.floor(x / b);
      if (cur) { cur.text = String(x); cur.end = i; }
      if (d || started || i >= ones) quo.push([i, d]);
      if (d) {
        started = true;
        rows.push({ text: String(d * b), end: i });
        cur = { text: String(x - d * b), end: i, line: true };
        rows.push(cur);
      }
      rem = x - d * b;
    });
    return { D, P, pa, given, ones, quo, rows, rem };
  }
  function drawLD(p) {
    const { D, P, pa, given, ones, quo, rows } = longDivision(p), n = D.length, off = 2;
    let html = quo.map(([i, d]) => cell(1, off + 1 + i, d, 'ans' + (P && i === ones ? ' dot' : ''))).join('');
    html += `<i class="dv" style="grid-area:2/1">${p.b}</i><svg style="grid-area:2/2" viewBox="0 0 10 30" preserveAspectRatio="none"><path d="M1 0Q9 15 1 30"/></svg>${rule(2, off, off + n)}`;
    html += [...D].map((ch, i) => cell(2, off + 1 + i, ch + (P && !pa && i === ones ? '<s class="ans">.</s>' : ''), (i >= given ? 'ans' : '') + (pa && i === ones ? ' dot' : ''))).join('');
    rows.forEach((w, k) => {
      const row = 3 + k, end = off + 1 + w.end;
      if (w.line) html += rule(row, Math.min(end - w.text.length, off + 1 + rows[k - 1].end - rows[k - 1].text.length) + 1, end, 'ans');
      html += digits(row, end, w.text, 'ans');
    });
    return `<div class="grid ld" style="--n:${n}">${html}</div>${p.r ? `<div class="cap ans">${p.q} ··· ${p.r}</div>` : ''}`;
  }

  function drawBond({ w, a, b, hide }) {
    const box = (k, val, cls) => `<span class="${cls}">${hide === k ? ans(val) : val}</span>`;
    const up = hide === 'w'; // 모으기는 위에서 아래로, 가르기는 전체를 위에
    const line = up ? 'M22 0L50 30M78 0L50 30' : 'M50 0L22 30M50 0L78 30';
    const parts = `<div>${box('a', a, 'bx')}${box('b', b, 'bx')}</div>`, whole = `<div>${box('w', w, 'bx')}</div>`;
    return `<div class="bond">${up ? parts : whole}<svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d="${line}"/></svg>${up ? whole : parts}</div>`;
  }

  // 10×10 칸에 그린 모양
  const SHAPES = {
    heart: 'M5 8.8C1.6 6.2.9 4.8.9 3.6A2.2 2.2 0 0 1 5 2.7A2.2 2.2 0 0 1 9.1 3.6C9.1 4.8 8.4 6.2 5 8.8Z',
    star: 'M' + Array.from({ length: 10 }, (_, i) => { const a = Math.PI * (i / 5 - .5), q = i % 2 ? 1.9 : 4.4; return (5 + q * Math.cos(a)).toFixed(2) + ' ' + (5.3 + q * Math.sin(a)).toFixed(2); }).join('L') + 'Z',
    circle: 'M5 1.2A3.8 3.8 0 0 1 5 8.8A3.8 3.8 0 0 1 5 1.2Z',
    square: 'M1.5 1.5h7v7h-7z',
  };
  function drawColor({ n, d, all, cols, shape }) {
    const rows = all / cols, fill = all / d * n;
    // 한 줄이 분모만큼이면 묶음이 보이도록 세로줄로, 아니면 앞에서부터 칠한다. 개수만 맞으면 정답이다.
    const on = (x, y) => cols === d ? x < n : y * cols + x < fill;
    const cells = Array.from({ length: all }, (_, i) => { const x = i % cols, y = Math.floor(i / cols), at = `d="${SHAPES[shape]}" transform="translate(${x * 10} ${y * 10})"`; return `<path ${at}/>${on(x, y) ? `<path class="ans" ${at}/>` : ''}`; }).join('');
    return `<div class="eq">${tok('전체의')}${frac(n, d)}<span class="cnt">${ans(fill + '개')}</span></div><svg class="shapes" viewBox="0 0 ${cols * 10} ${rows * 10}" style="width:${cols * 1.25}em">${cells}</svg>`;
  }
  const blankLine = (a, unitName = '') => `<p class="line">(<span>${a}</span>)${unitName && ' ' + unitName}</p>`;
  function drawStory({ s, all, n, d, ans: left }) {
    const [text, unitName] = STORIES[s], with_ = j => `<span class="nb">${frac(n, d)}${j}</span>`, end = eun(n) === '은';
    const body = text.replace('{N}', all).replace('{을}', with_(end ? '을' : '를')).replace('{은}', with_(eun(n)));
    return `<div class="story"><p>${body}</p>${blankLine(ans(left), unitName)}<p class="how">${ans(`${all}의 ${frac(n, d)} ➜ ${all - left}, ${all} − ${all - left} = ${left}`)}</p></div>`;
  }
  function drawCond({ kind, sum, diff, ans: [n, d] }) {
    const small = Math.min(n, d), how = `${sum} − ${diff} = ${sum - diff}, ${sum - diff} ÷ 2 = ${small},<br>${small} + ${diff} = ${small + diff}`;
    return `<div class="story"><ul><li>${kind}입니다.</li><li>분자와 분모의 합은 ${sum}입니다.</li><li>분자와 분모의 차는 ${diff}입니다.</li></ul><div class="foot"><p class="how">${ans(how)}</p>${blankLine(ans(frac(n, d)))}</div></div>`;
  }

  function draw(p) {
    if (p.k === 'v') return drawV(p);
    if (p.k === 'vu') return drawVU(p);
    if (p.k === 'ld') return drawLD(p);
    if (p.k === 'bond') return drawBond(p);
    if (p.k === 'color') return drawColor(p);
    if (p.k === 'story') return drawStory(p);
    if (p.k === 'cond') return drawCond(p);
    if (p.k === 'seq') return `<div class="seq">${p.t.map(t => typeof t === 'object' ? tok(t) : `<span class="kn">${t}</span>`).join('<u></u>')}</div>`;
    return `<div class="eq">${p.t.map(tok).join('')}</div>`;
  }

  return { units: units_, topics, SEEDS, sheetId, parseId, makeSheet, draw, longDivision };
})();
