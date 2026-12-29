/**
 * Zero-dependency ISO/IEC 18004 QR Code Model 2 encoder (Byte mode, ECC Level M,
 * Versions 1–10 — up to 213 UTF-8 bytes) for offline TOTP `otpauth://` QR rendering.
 * Never contacts any external API so TOTP secrets never leave the browser.
 */

interface QrVersionSpec {
  version: number;
  size: number;
  eccPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  alignmentCenters: readonly number[];
}

// ISO/IEC 18004 Table 9 (Error Correction Level M, Versions 1..10)
const QR_M_SPECS: readonly QrVersionSpec[] = [
  { version: 1, size: 21, eccPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, alignmentCenters: [] },
  { version: 2, size: 25, eccPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, alignmentCenters: [6, 18] },
  { version: 3, size: 29, eccPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, alignmentCenters: [6, 22] },
  { version: 4, size: 33, eccPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, alignmentCenters: [6, 26] },
  { version: 5, size: 37, eccPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, alignmentCenters: [6, 30] },
  { version: 6, size: 41, eccPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, alignmentCenters: [6, 34] },
  { version: 7, size: 45, eccPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, alignmentCenters: [6, 22, 38] },
  { version: 8, size: 49, eccPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, alignmentCenters: [6, 24, 42] },
  { version: 9, size: 53, eccPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, alignmentCenters: [6, 26, 46] },
  { version: 10, size: 57, eccPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, alignmentCenters: [6, 28, 50] },
];

// GF(256) multiplication modulo primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsComputeDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < degree) {
        result[j] ^= result[j + 1];
      }
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function rsComputeRemainder(
  data: Uint8Array,
  divisor: Uint8Array
): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (const b of data) {
    const factor = b ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < divisor.length; i++) {
      result[i] ^= gfMultiply(divisor[i], factor);
    }
  }
  return result;
}

function appendBits(out: number[], val: number, bitLength: number): void {
  for (let i = bitLength - 1; i >= 0; i--) {
    out.push((val >>> i) & 1);
  }
}

function selectSpec(byteLen: number): QrVersionSpec {
  for (const spec of QR_M_SPECS) {
    const totalDataBytes =
      spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
    const headerBits = 4 + (spec.version <= 9 ? 8 : 16);
    const maxBytes = Math.floor((totalDataBytes * 8 - headerBits) / 8);
    if (byteLen <= maxBytes) {
      return spec;
    }
  }
  throw new Error('QR payload exceeds supported Version 10-M capacity (213 bytes).');
}

function buildCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const totalDataBytes =
    spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const bits: number[] = [];

  // Byte mode indicator (0100) + character count
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) {
    appendBits(bits, b, 8);
  }

  // Terminator (up to 4 zero bits) & byte alignment
  const capacityBits = totalDataBytes * 8;
  appendBits(bits, 0, Math.min(4, capacityBits - bits.length));
  appendBits(bits, 0, (8 - (bits.length % 8)) % 8);

  // Pad alternating 0xEC / 0x11 codewords
  for (let padByte = 0xec; bits.length < capacityBits; padByte ^= 0xec ^ 0x11) {
    appendBits(bits, padByte, 8);
  }

  const dataBytes = new Uint8Array(totalDataBytes);
  for (let i = 0; i < bits.length; i++) {
    dataBytes[i >>> 3] |= bits[i] << (7 - (i & 7));
  }

  // Split into RS blocks and interleave data + ECC codewords
  const divisor = rsComputeDivisor(spec.eccPerBlock);
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let b = 0; b < spec.g1Blocks; b++) {
    const slice = dataBytes.subarray(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeRemainder(slice, divisor));
  }
  for (let b = 0; b < spec.g2Blocks; b++) {
    const slice = dataBytes.subarray(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeRemainder(slice, divisor));
  }

  const totalCodewords =
    totalDataBytes + (spec.g1Blocks + spec.g2Blocks) * spec.eccPerBlock;
  const interleaved = new Uint8Array(totalCodewords);
  let pos = 0;
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);

  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved[pos++] = blk[i];
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const ecc of eccBlocks) {
      interleaved[pos++] = ecc[i];
    }
  }
  return interleaved;
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number
): void {
  const size = modules.length;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const r = centerRow + dy;
      const c = centerCol + dx;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      modules[r][c] = dist !== 2 && dist !== 4;
      isFunction[r][c] = true;
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number
): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      modules[centerRow + dy][centerCol + dx] = dist !== 1;
      isFunction[centerRow + dy][centerCol + dx] = true;
    }
  }
}

function drawFormatBits(
  modules: boolean[][],
  isFunction: boolean[][],
  mask: number
): void {
  const size = modules.length;
  // ECC Level M indicator = 0b00
  const data = (0b00 << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if ((rem >>> (i + 10)) & 1) {
      rem ^= 0x537 << i;
    }
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  const set = (r: number, c: number, bitIdx: number) => {
    modules[r][c] = Boolean((bits >>> bitIdx) & 1);
    isFunction[r][c] = true;
  };

  // Copy 1 (around top-left finder)
  for (let i = 0; i <= 5; i++) set(8, i, 14 - i);
  set(8, 7, 8);
  set(8, 8, 7);
  set(7, 8, 6);
  for (let i = 0; i <= 5; i++) set(5 - i, 8, 5 - i);

  // Copy 2 (bottom-left vertical + top-right horizontal)
  for (let i = 0; i <= 6; i++) set(size - 1 - i, 8, 14 - i);
  for (let i = 0; i <= 7; i++) set(8, size - 8 + i, 7 - i);

  // Always-dark fixed module
  modules[size - 8][8] = true;
  isFunction[size - 8][8] = true;
}

function drawVersionBits(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number
): void {
  if (version < 7) return;
  const size = modules.length;
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if ((rem >>> (i + 12)) & 1) {
      rem ^= 0x1f25 << i;
    }
  }
  const bits = (version << 12) | rem;

  for (let i = 0; i < 18; i++) {
    const dark = Boolean((bits >>> i) & 1);
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[a][b] = dark;
    isFunction[a][b] = true;
    modules[b][a] = dark;
    isFunction[b][a] = true;
  }
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: adjacent modules in row/column of same color
  for (let r = 0; r < size; r++) {
    let runColor = false;
    let runLen = 0;
    for (let c = 0; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runColor = modules[r][c];
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < size; c++) {
    let runColor = false;
    let runLen = 0;
    for (let r = 0; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) penalty += 3;
        else if (runLen > 5) penalty += 1;
      } else {
        runColor = modules[r][c];
        runLen = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c];
      if (
        color === modules[r][c + 1] &&
        color === modules[r + 1][c] &&
        color === modules[r + 1][c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const total = size * size;
  const k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  penalty += Math.max(0, k) * 10;

  return penalty;
}

export interface QrMatrixResult {
  version: number;
  size: number;
  modules: boolean[][];
  svgPath: string;
  viewBoxSize: number;
}

/**
 * Encodes a UTF-8 string (such as an `otpauth://totp/...` URI) into a
 * standards-compliant QR Code matrix and a compact SVG `<path>` with a
 * 4-module quiet zone.
 */
export function encodeQrCodeMatrix(text: string, quietZone = 4): QrMatrixResult {
  const bytes = new TextEncoder().encode(text);
  const spec = selectSpec(bytes.length);
  const codewords = buildCodewords(bytes, spec);
  const size = spec.size;

  const baseModules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false)
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false)
  );

  // Timing patterns
  for (let i = 0; i < size; i++) {
    baseModules[6][i] = i % 2 === 0;
    isFunction[6][i] = true;
    baseModules[i][6] = i % 2 === 0;
    isFunction[i][6] = true;
  }

  // Finder patterns & separators
  drawFinderPattern(baseModules, isFunction, 3, 3);
  drawFinderPattern(baseModules, isFunction, 3, size - 4);
  drawFinderPattern(baseModules, isFunction, size - 4, 3);

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (!isCorner) {
        drawAlignmentPattern(baseModules, isFunction, centers[i], centers[j]);
      }
    }
  }

  // Reserve format & version regions
  drawFormatBits(baseModules, isFunction, 0);
  drawVersionBits(baseModules, isFunction, spec.version);

  // Place data & ECC bits in standard upward/downward zigzag
  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let vert = 0; vert < 2; vert++) {
        const col = right - vert;
        if (!isFunction[row][col]) {
          let dark = false;
          if (bitIndex < codewords.length * 8) {
            dark = Boolean(
              (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1
            );
          }
          baseModules[row][col] = dark;
          bitIndex += 1;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and select the lowest-penalty pattern
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row) => [...row]);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskBit(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    drawFormatBits(candidate, isFunction, mask);
    const score = computePenaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Build compact single-path SVG (1x1 unit square per dark module, offset by quietZone)
  const pathParts: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (bestModules[r][c]) {
        pathParts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  // Keep bestMask referenced cleanly (already drawn into bestModules)
  void bestMask;

  return {
    version: spec.version,
    size,
    modules: bestModules,
    svgPath: pathParts.join(''),
    viewBoxSize: size + quietZone * 2,
  };
}
