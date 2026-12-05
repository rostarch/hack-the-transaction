/* Byte-mode QR, versions 1–6, level M, fixed mask 0. */
export function qrMatrix(value) {
  const bytes = new TextEncoder().encode(value);
  // Total data codewords, number of equal-sized blocks, parity words per block.
  const layouts = [[16, 1, 10], [28, 1, 16], [44, 1, 26], [64, 2, 18], [86, 2, 24], [108, 4, 16]];
  const version = layouts.findIndex(([capacity]) => bytes.length + 2 <= capacity) + 1;
  if (!version) throw new RangeError('QR payload exceeds version 6-M');
  const [capacity, blocks, parity] = layouts[version - 1];
  const bits = [];
  function append(value, width) {
    for (let i = width - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  }
  append(4, 4);
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  append(0, 4);
  for (let i = bits.length / 8; i < capacity; i++) append(i % 2 === (bytes.length + 2) % 2 ? 236 : 17, 8);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((a, b) => 2 * a + b, 0));

  function multiply(a, b) {
    let result = 0;
    while (b) {
      if (b & 1) result ^= a;
      a = (a << 1) ^ (a & 128 ? 285 : 0);
      b >>>= 1;
    }
    return result;
  }
  // Reed–Solomon generator coefficients in descending degree order.
  let generator = [1];
  for (let i = 0, root = 1; i < parity; i++, root = multiply(root, 2)) {
    generator = [...generator, 0].map((c, j) => c ^ multiply(generator[j - 1] ?? 0, root));
  }
  const blockSize = capacity / blocks;
  const data = [], checks = [];
  for (let i = 0; i < blocks; i++) {
    const block = words.slice(i * blockSize, (i + 1) * blockSize);
    const remainder = [...block, ...Array(parity).fill(0)];
    for (let j = 0; j < blockSize; j++) {
      const leading = remainder[j];
      generator.forEach((c, k) => { remainder[j + k] ^= multiply(leading, c); });
    }
    data.push(block);
    checks.push(remainder.slice(blockSize));
  }
  const stream = [];
  for (const group of [data, checks]) {
    for (let i = 0; i < group[0].length; i++) for (const block of group) stream.push(block[i]);
  }

  const size = 17 + 4 * version;
  const matrix = Array.from({ length: size }, () => Array(size).fill(null));
  function square(cx, cy, radius, pattern) {
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      if (matrix[cy + y]?.[cx + x] !== undefined) matrix[cy + y][cx + x] = pattern(Math.max(Math.abs(x), Math.abs(y)));
    }
  }
  for (let i = 0; i < size; i++) matrix[6][i] = matrix[i][6] = i % 2 === 0;
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    square(x, y, 4, (distance) => distance !== 2 && distance !== 4);
  }
  if (version > 1) square(size - 7, size - 7, 2, (distance) => distance !== 1);
  // The BCH-encoded, XOR-masked format word for M and mask 0 is 0x5412.
  const formatBit = (i) => Boolean((0x5412 >>> i) & 1);
  for (let i = 0; i < 15; i++) {
    if (i < 6) matrix[i][8] = formatBit(i);
    else if (i < 8) matrix[i + 1][8] = formatBit(i);
    else matrix[8][i === 8 ? 7 : 14 - i] = formatBit(i);
    if (i < 8) matrix[8][size - 1 - i] = formatBit(i);
    else matrix[size - 15 + i][8] = formatBit(i);
  }
  matrix[size - 8][8] = true;
  let index = 0;
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const y = up ? size - 1 - i : i;
      for (let x = right; x >= right - 1; x--) {
        if (matrix[y][x] !== null) continue;
        const bit = (stream[index >> 3] >>> (7 - (index & 7))) & 1;
        matrix[y][x] = Boolean(bit ^ ((x + y) % 2 === 0));
        index++;
      }
    }
    up = !up;
  }
  return matrix;
}

const join = globalThis.document?.querySelector('.join-code');
if (join) {
  try {
    const matrix = qrMatrix(`${location.origin}/join`);
    const size = matrix.length + 8;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('shape-rendering', 'crispEdges');
    path.setAttribute('d', matrix.flatMap((row, y) => row.map(
      (dark, x) => dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '',
    )).join(''));
    svg.append(path);
    join.prepend(svg);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    join.textContent = 'Join the table';
  }
}
