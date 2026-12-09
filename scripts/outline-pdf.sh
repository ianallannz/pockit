#!/usr/bin/env bash
# Converts every bit of text in a PDF to vector outlines, so the file has
# no embedded/missing-font dependency at all — some print shops require
# this before accepting a file. book-builder's own Publish flow is just
# the browser's print-to-PDF (no outlining option of its own by design),
# so this is the manual step to run on the exported PDF afterwards.
#
# Ghostscript's -dNoOutputFonts re-renders the page content so every
# glyph becomes a native path-fill operator instead of a font resource —
# confirmed with `pdffonts`: the output has zero font entries, and the
# rendered page is pixel-identical to the original.
#
# Usage: scripts/outline-pdf.sh input.pdf [output.pdf]
# Default output: <input>.outlined.pdf alongside the input.
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 input.pdf [output.pdf]" >&2
  exit 1
fi

input="$1"
output="${2:-${input%.pdf}.outlined.pdf}"

if ! command -v gs >/dev/null 2>&1; then
  echo "Ghostscript (gs) not found — install it first (e.g. 'sudo apt install ghostscript')." >&2
  exit 1
fi

gs -o "$output" -sDEVICE=pdfwrite -dNoOutputFonts "$input"
echo "Outlined PDF written to: $output"
