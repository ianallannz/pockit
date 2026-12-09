// ── Book param defaults ────────────────────────────────────────
// Everything here belongs to one book — the page-design subset of
// course-builder's own params (see course-builder/js/params-defaults.js),
// same shape on purpose so storage merges the same way. Card-only settings
// (punch mark, card numbers, lesson count, cover system) are dropped;
// pageOutline mirrors cardOutline under a book name. Fresh books start
// pocket-card sized, matching the course default.
export const defaults = {
  pageWidth: 80,
  pageHeight: 160,
  gridSize: 4,
  dots: false,
  dotSize: 0.4,
  dotColor: '#cccccc',
  // Table cell borders — the settings UI toggles the grid on and off.
  tableLines: true,
  header: true,
  headerHeight: 12,
  headerLine: false,
  headerLineColor: '#dedede',
  headerTextColor: '#000000',
  footer: true,
  footerHeight: 12,
  footerLine: false,
  footerLineColor: '#dedede',
  footerTextColor: '#000000',
  footerText: '',
  pageOutline: true,
  pageOutlineColor: '#dedede',
  pageOutlineWeight: 0.2,
  // Printed stock in GSM — the settings UI constrains this to a fixed set.
  paperWeight: 80,
  // Publish format: 'perfect' (default) or 'saddle'. Lives in the publish
  // panel rather than Book Settings — it changes only how the book prints,
  // never the on-screen pages.
  printFormat: 'perfect',
  // Publish target: 'book' (default) or 'cover'. Same panel — what the
  // Publish button sends to the printer.
  printTarget: 'book',
  // Gutter shifts the content box away from the spine for the binding
  // edge — real geometry, 0 until that requirement lands (no UI yet).
  gutterMm: 0,
  // Publish panel's "Bleed (3mm)" checkbox — grows each publish sheet by
  // BLEED_MM on all four sides (see currentBleedMm() in book-builder.js).
  // Defaults on: the printer asked for 3mm bleed on every PDF.
  bleedEnabled: true,
  // Publish panel's "Creep (mm)" input, saddle stitch only — total
  // push-out compensation across the whole nested booklet, distributed
  // from 0mm at the outermost sheet to this full value at the center
  // spread (see buildPublishPages()'s saddle branch). No effect on
  // perfect binding — there's no nesting to compensate for.
  creepMm: 0,
  // A contents page (H2 list with page numbers) of its own, right after the
  // copyright leaf — followed by a blank leaf so content still opens on a
  // right-hand page.
  contentsPage: true,
  // Cover thickness in mm — drives the spine panel's own width, independent
  // of page size (how thick it needs to be depends on the book's page
  // count, not on any single page's dimensions).
  spineWidth: 7,

  // Book cover — same whole/per-side design as course-builder's own cover
  // (see renderCoverView()/buildCoverFillRow() in book-builder.js). "whole"
  // paints one image or color across the whole flat back/spine/front spread
  // with no seam at the fold lines; "perSide" gives each of the three its
  // own independent fill, so both stay set (whichever isn't currently
  // active is just unused, not cleared).
  coverMode: 'whole',
  coverWholeFillType: 'color',
  coverWholeColor: '#ffffff',
  // 0-100 — transparency of a solid fill color (100 = opaque). Applies to
  // every cover* color below; plain <input type="color"> has no alpha
  // channel of its own, so each is stored as separate hex/alpha params.
  coverWholeColorAlpha: 100,
  coverWholeImage: '',
  // 0-100 each — where the visible window sits along the image's overflow
  // past the panel once it's scaled to cover (never stretched); 50 is
  // centered, same reading as a plain CSS background-position percentage.
  coverWholeImageOffsetX: 50,
  coverWholeImageOffsetY: 50,
  // Whole-cover mode's spine gets an optional colour tint layered on top of
  // the shared image/color rather than a fill of its own — stays fully
  // transparent (alpha 0) until deliberately turned on.
  coverWholeSpineColor: '#ffffff',
  coverWholeSpineColorAlpha: 0,
  coverBackFillType: 'color',
  coverBackColor: '#ffffff',
  coverBackColorAlpha: 100,
  coverBackImage: '',
  coverBackImageOffsetX: 50,
  coverBackImageOffsetY: 50,
  // Whether the back cover's text box shows at all.
  coverBackTextEnabled: true,
  // Markdown for the back cover's text box.
  coverBackText: '',
  // Height in whole grid units (mm = this × gridSize). Resized in
  // grid-unit steps by dragging #cover-back-resize.
  coverBackTextHeightGrids: 10,
  // 'top' or 'bottom' — which edge of the back cover the box is anchored to.
  coverBackTextAlign: 'bottom',
  // Per-side mode's spine is colour-only — no image toggle, no upload.
  coverSpineColor: '#ffffff',
  coverSpineColorAlpha: 100,
  coverFrontFillType: 'color',
  coverFrontColor: '#ffffff',
  coverFrontColorAlpha: 100,
  coverFrontImage: '',
  coverFrontImageOffsetX: 50,
  coverFrontImageOffsetY: 50,
};
