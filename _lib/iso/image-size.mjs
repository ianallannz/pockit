// Pixel size of a jpg, webp or png, read from its header (no dependencies). Used at build time to turn a book's cover
// wrap (back + spine + front, exported by /book-builder) into the spine width: wrap width / height x 160 mm, less the
// two 80 mm covers.
import { readFileSync } from "node:fs";

export function imageSize(file) {
  const d = readFileSync(file);
  if (d[0] === 0x89 && d[1] === 0x50) return { w: d.readUInt32BE(16), h: d.readUInt32BE(20) }; // png
  if (d.toString("ascii", 0, 4) === "RIFF" && d.toString("ascii", 8, 12) === "WEBP") {
    const kind = d.toString("ascii", 12, 16);
    if (kind === "VP8 ") return { w: d.readUInt16LE(26) & 0x3fff, h: d.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") { const b = d.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
    if (kind === "VP8X") return { w: d.readUIntLE(24, 3) + 1, h: d.readUIntLE(27, 3) + 1 };
    throw new Error(`unknown webp chunk ${kind} in ${file}`);
  }
  if (d[0] !== 0xff || d[1] !== 0xd8) throw new Error(`${file} is not a jpg, webp or png`);
  let i = 2;
  while (i < d.length) {
    if (d[i] !== 0xff) { i++; continue; }
    const m = d[i + 1];
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = d.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: d.readUInt16BE(i + 7), h: d.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  throw new Error(`no size found in ${file}`);
}
