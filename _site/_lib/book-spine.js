// ── Book spine estimate ──────────────────────────────────────────
// The standard trade formula: text-block thickness is the sheet count
// (pages ÷ 2, one leaf carrying two pages) times the paper's per-sheet
// thickness (caliper). Calipers below are published uncoated-stock figures;
// anything off-table falls back to thickness = gsm × bulk ÷ 1000 with the
// usual 1.25 bulk for uncoated paper. Rounded *up* to the nearest 0.5mm —
// binder tolerance wants the cover to err roomy, never tight. Pure,
// DOM-free, shared browser + Node like the other _lib modules.

export const PAPER_THICKNESS_MM = {
  70: 0.088,
  80: 0.098,
  100: 0.118,
  110: 0.129,
  120: 0.14,
};

const UNCOATED_BULK = 1.25;

// Standard perfect-binding glue/hinge allowance, added to the text block
// before rounding.
const GLUE_ALLOWANCE_MM = 0.5;

export function sheetThicknessMm(gsm) {
  if (PAPER_THICKNESS_MM[gsm] != null) return PAPER_THICKNESS_MM[gsm];
  return gsm * UNCOATED_BULK / 1000;
}

export function spineWidthMm(pageCount, gsm) {
  if (!(pageCount > 0)) return 0;
  const raw = (pageCount / 2) * sheetThicknessMm(gsm) + GLUE_ALLOWANCE_MM;
  // Round up to the nearest 0.5mm; epsilon guards floats like 9.9999999.
  return Math.ceil(raw * 2 - 1e-9) / 2;
}
