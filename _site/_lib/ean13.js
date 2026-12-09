// ── EAN-13 barcodes ──────────────────────────────────────────────
// ISBN-13 *is* EAN-13 (same digits, same check digit), so a book's ISBN
// encodes directly. Pure, DOM-free, shared browser + Node like the other
// _lib modules: ean13Barcode(value) takes a raw ISBN (hyphens/spaces
// tolerated) and returns an SVG string, or '' when it cannot make a valid
// code. A 12-digit input gets its check digit computed; a 13-digit input
// is verified and rejected on mismatch, so a typo never draws a wrong
// barcode. ISBN-10 is not converted — out of scope on purpose.

// Left-half odd parity.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
// Left-half even parity.
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
// Right half (always even-parity complement).
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
// Left-half parity pattern per leading digit.
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLGL', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLLG'];

export function ean13CheckDigit(digits12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits12[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

// 95 symbol modules ('0'/'1' string) for 12 digits (check computed) or 13
// (check verified); null when invalid. Structure: start guard + six left
// + middle guard + six right + end guard.
export function ean13Modules(value) {
  // Only hyphens/spaces are tolerated — anything else (an ISBN-10's X,
  // say) rejects rather than silently encoding different digits.
  const digits = String(value ?? '').replace(/[-\s]/g, '');
  if (!/^[0-9]{12,13}$/.test(digits)) return null;
  const full = digits.length === 12 ? digits + ean13CheckDigit(digits) : digits;
  if (ean13CheckDigit(full.slice(0, 12)) !== full[12]) return null;
  const sets = { L, G };
  const left = PARITY[Number(full[0])];
  let out = '101';
  for (let i = 0; i < 6; i++) out += sets[left[i]][Number(full[i + 1])];
  out += '01010';
  for (let i = 0; i < 6; i++) out += R[Number(full[i + 7])];
  out += '101';
  return { modules: out, digits: full };
}

// Inline SVG: 9-module quiet zones either side (113 wide), bars 76 tall
// with guards descending to 84, digits tucked just under the bars
// between the descenders. Scales cleanly — the caller sizes it with CSS.
export function ean13Svg(value) {
  const encoded = ean13Modules(value);
  if (!encoded) return '';
  const { modules, digits } = encoded;
  const QUIET = 9;
  const BAR_H = 76;
  const GUARD_H = 84;
  const FONT = 10;
  const BASELINE = 86;
  const isGuard = index => index < 3 || (index >= 45 && index < 50) || index >= 92;
  let bars = '';
  let i = 0;
  while (i < modules.length) {
    const bit = modules[i];
    const guardRun = isGuard(i);
    let run = 1;
    // Split at guard/data transitions too: a data run flowing into a guard
    // (or vice versa) must not share one height.
    while (i + run < modules.length && modules[i + run] === bit && isGuard(i + run) === guardRun) run++;
    if (bit === '1') {
      bars += `<rect x="${QUIET + i}" y="0" width="${run}" height="${guardRun ? GUARD_H : BAR_H}"/>`;
    }
    i += run;
  }
  const digitAt = (d, cx) => `<text x="${cx}" y="${BASELINE}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${FONT}">${d}</text>`;
  let text = digitAt(digits[0], QUIET / 2);
  for (let d = 0; d < 6; d++) text += digitAt(digits[d + 1], QUIET + 3 + d * 7 + 3.5);
  for (let d = 0; d < 6; d++) text += digitAt(digits[d + 7], QUIET + 3 + 42 + 5 + d * 7 + 3.5);
  // slice (not meet) anchored to the bottom: uniform scale fills the slot
  // exactly, overflowing barcode scaling off the top — bar widths never
  // distort, digits stay visible. Vertical quiet zones aren't spec.
  return `<svg viewBox="0 0 113 90" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ISBN ${digits}"><g fill="#000">${bars}</g><g fill="#000">${text}</g></svg>`;
}

// One-call rendering for the cover slot: SVG or '' (slot stays empty).
export function ean13Barcode(value) {
  return ean13Svg(value);
}
