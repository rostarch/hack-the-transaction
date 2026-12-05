// Tiny QR encoder: byte mode, ECC level M, versions 1-6. Returns array of rows (arrays of 0/1). MIT-style, self-contained.
const EXP = new Array(512), LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rsRem(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const ng = new Array(g.length + 1).fill(0); g.forEach((c, j) => { ng[j] ^= c; ng[j + 1] ^= mul(c, EXP[i]); }); g = ng; }
  const r = new Array(n).fill(0);
  for (const d of data) { const f = d ^ r.shift(); r.push(0); if (f) for (let i = 0; i < n; i++) r[i] ^= mul(g[i + 1], f); }
  return r;
}
// [total codewords, ec per block, blocks] for ECC M
const VER = [null, [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1; while (v <= 6 && bytes.length > VER[v][0] - VER[v][1] * VER[v][2] - 2) v++;
  if (v > 6) throw new Error('QR text too long');
  const [total, ecLen, blocks] = VER[v], dataLen = total - ecLen * blocks;
  const bits = []; const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, dataLen * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < dataLen; pad ^= 0xec ^ 0x11) data.push(pad);
  const per = dataLen / blocks, dBlocks = [], eBlocks = [];
  for (let b = 0; b < blocks; b++) { const d = data.slice(b * per, (b + 1) * per); dBlocks.push(d); eBlocks.push(rsRem(d, ecLen)); }
  const cw = [];
  for (let i = 0; i < per; i++) dBlocks.forEach((d) => cw.push(d[i]));
  for (let i = 0; i < ecLen; i++) eBlocks.forEach((e) => cw.push(e[i]));
  const stream = []; cw.forEach((c) => { for (let i = 7; i >= 0; i--) stream.push((c >> i) & 1); });

  const N = 17 + 4 * v, M = Array.from({ length: N }, () => new Array(N).fill(0)), F = Array.from({ length: N }, () => new Array(N).fill(false));
  const set = (r, c, val) => { if (r >= 0 && c >= 0 && r < N && c < N) { M[r][c] = val; F[r][c] = true; } };
  const finder = (r, c) => { for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) set(r + i, c + j, i >= 0 && i <= 6 && j >= 0 && j <= 6 && (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4)) ? 1 : 0); };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  const al = ALIGN[v];
  for (const r of al) for (const c of al) {
    if (F[r][c]) continue;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1 ? 1 : 0);
  }
  for (let i = 8; i < N - 8; i++) { set(6, i, i % 2 ? 0 : 1); set(i, 6, i % 2 ? 0 : 1); }
  set(N - 8, 8, 1);
  for (let i = 0; i < 9; i++) { if (!F[8][i]) set(8, i, 0); if (!F[i][8]) set(i, 8, 0); }
  for (let i = 0; i < 8; i++) { if (!F[8][N - 1 - i]) set(8, N - 1 - i, 0); if (!F[N - 1 - i][8]) set(N - 1 - i, 8, 0); }
  const reserved = F.map((r) => r.slice());
  // place data (zigzag)
  let k = 0, up = true;
  for (let c = N - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let n = 0; n < N; n++) { const r = up ? N - 1 - n : n; for (const cc of [c, c - 1]) if (!reserved[r][cc]) { M[r][cc] = stream[k++] || 0; } }
    up = !up;
  }
  const masks = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (((r >> 1) + Math.floor(c / 3)) % 2) === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => ((((r * c) % 2) + ((r * c) % 3)) % 2) === 0, (r, c) => ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0];
  const fmtBits = (mask) => { const d = (0 << 3) | mask; let r = d << 10; for (let i = 14; i >= 10; i--) if ((r >> i) & 1) r ^= 0x537 << (i - 10); return ((d << 10) | r) ^ 0x5412; };
  const build = (mask) => {
    const Q = M.map((row, r) => row.map((x, c) => (!reserved[r][c] && masks[mask](r, c) ? x ^ 1 : x)));
    const f = fmtBits(mask), bit = (i) => (f >> i) & 1;
    for (let i = 0; i < 6; i++) Q[i][8] = bit(i); Q[7][8] = bit(6); Q[8][8] = bit(7); Q[8][7] = bit(8);
    for (let i = 9; i < 15; i++) Q[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) Q[8][N - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) Q[N - 15 + i][8] = bit(i);
    Q[N - 8][8] = 1; return Q;
  };
  const penalty = (Q) => {
    let p = 0;
    for (let a = 0; a < 2; a++) for (let i = 0; i < N; i++) { let run = 1; for (let j = 1; j < N; j++) { const x = a ? Q[j][i] : Q[i][j], y = a ? Q[j - 1][i] : Q[i][j - 1]; if (x === y) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) if (Q[r][c] === Q[r][c + 1] && Q[r][c] === Q[r + 1][c] && Q[r][c] === Q[r + 1][c + 1]) p += 3;
    const dark = Q.flat().reduce((s, x) => s + x, 0); p += Math.floor(Math.abs(dark * 20 / (N * N) - 10)) * 10; return p;
  };
  let best = null, bp = 1e9; for (let m = 0; m < 8; m++) { const Q = build(m), p = penalty(Q); if (p < bp) { bp = p; best = Q; } }
  return best;
}
