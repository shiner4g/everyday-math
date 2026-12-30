/* QR코드 만들기. 짧은 주소만 다루므로 버전 1~6, 오류 복원 수준 M, 바이트 모드만 지원한다(106바이트까지). */
const makeQR = (() => {
  // 버전별 [블록 수, 블록당 데이터 바이트, 블록당 오류 정정 바이트]
  const SPEC = [null, [1, 16, 10], [1, 28, 16], [1, 44, 26], [2, 32, 18], [2, 43, 24], [4, 27, 16]];

  // GF(256) 곱셈표
  const EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11D; }
  const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;

  function errorBytes(data, n) {
    let gen = [1];
    for (let i = 0; i < n; i++) {
      const next = [...gen, 0];
      gen.forEach((g, j) => { next[j + 1] ^= mul(g, EXP[i]); });
      gen = next;
    }
    const rem = [...data, ...Array(n).fill(0)];
    for (let i = 0; i < data.length; i++) {
      const f = rem[i];
      gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); });
    }
    return rem.slice(data.length);
  }

  function codewords(bytes, [blocks, size, ec]) {
    const bits = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1); };
    put(4, 4); put(bytes.length, 8); bytes.forEach(b => put(b, 8));
    const total = blocks * size * 8;
    put(0, Math.min(4, total - bits.length));
    while (bits.length % 8) bits.push(0);
    for (let p = 0xEC; bits.length < total; p ^= 0xEC ^ 0x11) put(p, 8);
    const data = Array.from({ length: total / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));
    const D = Array.from({ length: blocks }, (_, i) => data.slice(i * size, (i + 1) * size)), E = D.map(d => errorBytes(d, ec));
    const mix = (list, n) => Array.from({ length: n }, (_, i) => list.map(b => b[i])).flat();
    return [...mix(D, size), ...mix(E, ec)];
  }

  const MASKS = [
    (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3,
    (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2,
  ];

  // 규격의 네 가지 벌점. 낮을수록 읽기 쉽다.
  function penalty(m) {
    const n = m.length, lines = [...m.map(r => r.join('')), ...m.map((_, x) => m.map(r => r[x]).join(''))];
    let p = 0;
    for (const s of lines) {
      for (const run of s.match(/0{5,}|1{5,}/g) || []) p += run.length - 2;
      for (let i = 0; i + 11 <= n; i++) if (['10111010000', '00001011101'].includes(s.slice(i, i + 11))) p += 40;
    }
    for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
    const dark = m.flat().reduce((a, b) => a + b) / (n * n);
    return p + Math.floor(Math.abs(dark * 100 - 50) / 5) * 10;
  }

  return text => {
    const bytes = [...new TextEncoder().encode(text)];
    const ver = SPEC.findIndex(s => s && s[0] * s[1] >= bytes.length + 2);
    if (ver < 0) return null;
    const n = ver * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(0)), fixed = m.map(r => r.map(() => false));
    const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < n && y < n) { m[y][x] = v ? 1 : 0; fixed[y][x] = true; } };

    // 찾기·정렬·타이밍 무늬
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]])
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
    if (ver > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);

    const format = mask => {
      let r = mask; // 수준 M 의 표시는 00
      for (let i = 0; i < 10; i++) r = r << 1 ^ (r >> 9) * 0x537;
      const f = (mask << 10 | r) ^ 0x5412, bit = i => f >> i & 1;
      for (let i = 0; i < 6; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
      set(8, n - 8, 1);
    };
    format(0);

    // 데이터는 오른쪽 아래부터 두 칸씩 지그재그로
    const code = codewords(bytes, SPEC[ver]);
    let i = 0;
    for (let right = n - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < n; v++) for (const x of [right, right - 1]) {
        const y = (right + 1 & 2) === 0 ? n - 1 - v : v;
        if (!fixed[y][x] && i < code.length * 8) { m[y][x] = code[i >> 3] >> 7 - (i & 7) & 1; i++; }
      }
    }

    const flip = k => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[k](x, y) === 0) m[y][x] ^= 1; };
    const score = MASKS.map((_, k) => { format(k); flip(k); const p = penalty(m); flip(k); return p; });
    const best = score.indexOf(Math.min(...score));
    format(best); flip(best);
    return m;
  };
})();
