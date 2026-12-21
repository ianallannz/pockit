// Builds the /book hero figure at Eleventy build time: the first Pockit Books standing in a row on a flat plane, fronts to the
// viewer, with a large smartphone standing upright behind them. Drawn isometric with the Anatomy kit
// (src/_lib/iso/iso-kit.mjs). Everything that is printed on a book comes from src/_data/books.js and the cover wraps
// exported by /book-builder, so editing a title, a colour or an image redraws the row.
// World is in mm: x runs front to back (the viewer is at +x), y across the books (each spine at +y, the viewer's left
// of the front cover), z up. A book stands 160 mm tall, 80 mm wide and its own spine width deep.
import * as k from "./iso-kit.mjs";
import { existsSync } from "node:fs";

const BW = 160, BD = 80, BT = 9, COVER = 0.5, SPINE = 1.2;      // a Pockit Book: 80 x 160 mm; BT is the default spine width (mm), each book can set its own
const PH = 163, PWD = 78, PT = 8.5;                             // a large smartphone, standing up
const PULL = 52;                                                // how far a book slides out sideways (along +y, spine first)
const GAP = 0.6;                                                // air between neighbouring books
const BACK = 36, SHIFT = -78;                                   // the phone stands this far behind the row, and this far to the right of it
const SHELF = 2;                                               // thickness of the plane the books stand on
//                                               // shelf board thickness
const VB = [760, 620];
const CAM = { azimuth: 33, elevation: 24 };

// casual row: [dy, degrees of yaw] per book, front book first
const NUDGE = [[-0.8, 0.5], [1.2, -0.4], [-0.4, 0.3], [1.6, -0.6], [-1.2, 0.4], [0.6, -0.3]];
const EDGE = "src/images/book/edge.jpg"; // optional photo of a paperback page edge; a book can set its own with `edge`

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const tones = (bg) => {
  const c = hex(bg), black = [8, 7, 5], white = [255, 250, 235];
  return `--paper:${bg};--s0:${toHex(mix(c, black, 0.5))};--s1:${toHex(mix(c, black, 0.3))};--s2:${toHex(mix(c, black, 0.12))};--s3:${bg};--top:${toHex(mix(c, white, 0.14))}`;
};
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f1 = (n) => (Math.round(n * 100) / 100).toString();
const f5 = (n) => (Math.round(n * 1e5) / 1e5).toString(); // matrix terms: unit vectors are tiny, so keep precision

// convex hull (monotone chain) of screen points, for the silhouette of a prism
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

// A convex profile in the (y, z) plane extruded along x, from x0 (back) to x1 (front, towards the viewer). The kit's
// extrude() only goes up, so the phone, which stands with its screen facing +x, is built here in the same shape.
function prismX(ring, x0, x1, P) {
  const { sinA, cosA, sinE, cosE } = k.cameraOf(P);
  const n = ring.length;
  let area = 0;
  ring.forEach(([y, z], i) => { const [y2, z2] = ring[(i + 1) % n]; area += y * z2 - y2 * z; });
  const norms = ring.map(([y, z], i) => {
    const [y2, z2] = ring[(i + 1) % n], dy = y2 - y, dz = z2 - z, l = Math.hypot(dy, dz) || 1;
    return area > 0 ? [dz / l, -dy / l] : [-dz / l, dy / l];
  });
  const facing = norms.map(([ny, nz]) => ny * sinA * cosE + nz * sinE > 1e-9);
  const F = ring.map(([y, z]) => k.iso([x1, y, z], P)), B = ring.map(([y, z]) => k.iso([x0, y, z], P));
  const buckets = Array.from({ length: k.SHADES }, () => []);
  const outline = [k.pathOf(F, true)];
  norms.forEach(([ny, nz], i) => {
    if (!facing[i]) return;
    const j = (i + 1) % n, lit = Math.max(0, Math.min(0.999, (ny * cosA + nz * 0.9 + 1) / 2));
    buckets[Math.floor(lit * k.SHADES)].push(k.pathOf([F[i], F[j], B[j], B[i]], true));
    outline.push(k.pathOf([B[i], B[j]]));
    if (!facing[(i + n - 1) % n]) outline.push(k.pathOf([F[i], B[i]]));
    if (!facing[j]) outline.push(k.pathOf([F[j], B[j]]));
  });
  return { fill: k.pathOf(hull([...F, ...B]), true), outline: outline.join(""), crease: "", top: k.pathOf(F, true), shades: buckets.map((p) => p.join("")) };
}

export function buildStack(books) {
  const n = books.length;
  const total = books.reduce((t, b) => t + thick(b) + GAP, 0);
  const xP1 = -BACK, xP0 = xP1 - PT;               // the phone's back and front faces
  const xFront = total, xBack = xP0;
  // fit the camera to the shelf, the phone and the furthest pulled-out position
  // The plane is drawn at the same camera angle but is far bigger than the figure. The camera is fitted to the books and the
  // phone only; the plane runs off the right and bottom of the hero (the svg is overflow:visible and the hero clips it),
  // so it reads as a structural shape of the page that happens to be at the same angle, with a back edge behind the phone
  // and a left edge just past the furthest a book slides out.
  const PX0 = xP0 - 34, PX1 = xFront + 1200, PY0 = -1200, PY1 = BD / 2 + PULL + 26;
  const pts = [];
  for (const x of [xP0, xFront + 4]) for (const y of [Math.min(-BD / 2, SHIFT - PWD / 2) - 4, BD / 2 + PULL * 0.75 + 4]) for (const z of [0, PH + 2]) pts.push([x, y, z]);
  const P = k.fitProjection(pts, VB[0], VB[1], { pad: 14, ...CAM });
  const at = (p) => k.iso(p, P);
  const S = (paths, style) => k.solidSvg(paths, style);
  const pathOf = (pts3) => "M" + pts3.map((p) => at(p).map(f1).join(" ")).join("L") + "Z";
  const flat = (ring2, x) => k.pathOf(ring2.map(([y, z]) => at([x, y, z])), true);

  const parts = [];
  // ---- the plane
  const plane = { x: PX0, y: PY0, w: PX1 - PX0, d: PY1 - PY0, r: 0.8 };
  parts.push(`<g class="pk-shelf">${S(k.extrude(k.roundedPlan(plane, 3), -SHELF, SHELF, P, { bevel: 0.3 }), { tone: "lo" })}</g>`);

  // ---- the phone, standing at the back with its screen towards the viewer
  const yc = SHIFT, prof = (inset, r) => k.roundedPlan({ x: yc - PWD / 2 + inset, y: inset, w: PWD - 2 * inset, d: PH - 2 * inset, r: Math.max(0, r - inset) }, 8);
  const edgeX = xP1 + 0.02, yEdge = yc + PWD / 2;
  const ph = [];
  ph.push(`<path class="iso-halo pk-halo" d="${prismX(prof(-1.5, 11.5), xP0 - 1.5, xP1 + 1.5, P).fill}"/>`);
  // side buttons on the +y edge (power above, volume below it): thin slabs on that face
  for (const [z0, z1] of [[104, 122], [78, 92], [58, 72]]) ph.push(S(k.extrude(k.roundedPlan({ x: xP0 + 3, y: yEdge - 0.1, w: PT - 6, d: 1, r: 0.3 }, 2), z0, z1 - z0, P, { bevel: 0 }), { tone: "lo", crease: "none" }));
  ph.push(`<g class="pk-phone">${S(prismX(prof(0, 11), xP0, xP1, P), { tone: "lo" })}</g>`);
  ph.push(`<path class="pk-glass" d="${flat(prof(1.4, 9.6), edgeX)}"/>`);
  ph.push(`<path class="iso-line iso-edge" data-tone="faint" d="${flat(prof(1.4, 9.6), edgeX)}"/>`);
  // a camera dot and speaker slot at the top of the screen, a home pill at the bottom
  ph.push(k.dotsSvg([at([edgeX, yc + 10, PH - 6])], { size: 0.9, tone: "mid" }));
  ph.push(k.lineSvg(k.segment([edgeX, yc - 8, PH - 6], [edgeX, yc + 2, PH - 6], P), { tone: "lo" }));
  ph.push(k.lineSvg(k.segment([edgeX, yc - 12, 5], [edgeX, yc + 12, 5], P), { tone: "hi" }).replace("<path", '<path class="pk-pill"'));
  parts.push(...ph);

  // ---- the books, back to front
  const geo = { pull: k.axisVector(P, [0, PULL, 0]) };
  const out = [], defs = [];
  let xc = 0;
  for (let i = n - 1; i >= 0; i--) {
    const b = books[i], [dy, deg] = NUDGE[i % NUDGE.length], th = (deg * Math.PI) / 180;
    const T = thick(b), a0 = xc, a1 = a0 + T; xc = a1 + GAP;
    const mx = (a0 + a1) / 2;
    const W = (a, v) => [mx + (a - mx) * Math.cos(th) - v * Math.sin(th), dy + (a - mx) * Math.sin(th) + v * Math.cos(th)];
    const ring = (p0, p1, v0, v1, r = 0.3) => k.roundedPlan({ x: p0, y: v0, w: p1 - p0, d: v1 - v0, r }, 3).map(([a, v]) => W(a, v));
    const box = (p0, p1, v0, v1, style, bevel = 0, r = 0.3) => S(k.extrude(ring(p0, p1, v0, v1, r), 0, BW, P, { bevel }), style);
    const v0 = -BD / 2, v1 = BD / 2, zt = BW, wmm = b.wrapMm || 2 * BD + T;
    const g = [];
    g.push(`<path class="iso-halo" d="${k.extrude(ring(a0, a1, v0, v1), 0, BW, P).fill}"/>`);
    g.push(box(a0, a0 + COVER, v0, v1, { tone: "lo" }));                                                   // back board
    g.push(`<g class="pk-paper">${box(a0 + COVER, a1 - COVER, v0, v1 - SPINE, { tone: "lo", crease: "none" }, 0, 0.2)}</g>`); // the paper block
    // the head of the page block, on the top face: a photo strip (or seeded hairlines) mapped in mm, then multiplied onto the face
    {
      const eo = at([...W(a0 + COVER, v0), zt]);
      const ex = ((q) => [q[0] - eo[0], q[1] - eo[1]])(at([...W(a0 + COVER, v0 + 1), zt]));
      const ey = ((q) => [q[0] - eo[0], q[1] - eo[1]])(at([...W(a0 + COVER + 1, v0), zt]));
      const em = `matrix(${f5(ex[0])} ${f5(ex[1])} ${f5(ey[0])} ${f5(ey[1])} ${f1(eo[0])} ${f1(eo[1])})`;
      const src = b.edge || (existsSync(EDGE) ? "/images/book/edge.jpg" : null), id = `bk-edge-${i}`;
      if (src) defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="40" height="8"><image href="${esc(src)}" width="40" height="8" preserveAspectRatio="none"/></pattern>`);
      else { const t = edgeTile(1000 + i * 77); defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${t.w}" height="${t.h}">${t.body}</pattern>`); }
      g.push(`<g transform="${em}" class="bk-edge"><rect x="0.15" y="0.1" width="${BD - SPINE - 0.3}" height="${T - 2 * COVER - 0.2}" fill="url(#${id})"/></g>`);
    }
    g.push(box(a0, a1, v1 - SPINE, v1, { tone: "lo" }, 0.2, 0.4));                                         // spine board
    g.push(box(a1 - COVER, a1, v0, v1, { tone: "lo" }));                                                   // front board

    // the real spine, on the +v face: the middle T mm of the wrap. Image x runs front-ward (back cover at the rear),
    // image y runs down the book, so the title reads top to bottom as it prints.
    {
      const so = at([...W(a0, v1), zt]);
      const ax = ((q) => [q[0] - so[0], q[1] - so[1]])(at([...W(a0 + 1, v1), zt]));
      const ay = ((q) => [q[0] - so[0], q[1] - so[1]])(at([...W(a0, v1), zt - 1]));
      const sm = `matrix(${f5(ax[0])} ${f5(ax[1])} ${f5(ay[0])} ${f5(ay[1])} ${f1(so[0])} ${f1(so[1])})`;
      g.push(`<g transform="${sm}"><svg x="0" y="0" width="${T}" height="${BW}" viewBox="${BD} 0 ${T} ${BW}" preserveAspectRatio="none"><image href="${esc(b.cover)}" x="0" y="0" width="${wmm}" height="${BW}" preserveAspectRatio="none"/></svg>`
        + `<rect x="0" y="0" width="${T}" height="${BW}" fill="#000" opacity=".16"/></g>`);
      g.push(`<path class="iso-line iso-edge" data-tone="lo" d="${pathOf([[...W(a0, v1), 0], [...W(a1, v1), 0], [...W(a1, v1), zt], [...W(a0, v1), zt]])}"/>`);
    }

    // the front cover, on the +x face: image x runs along -v (spine at the left), image y runs down
    {
      const co = at([...W(a1, v1), zt]);
      const ca = ((q) => [q[0] - co[0], q[1] - co[1]])(at([...W(a1, v1 - 1), zt]));
      const cb = ((q) => [q[0] - co[0], q[1] - co[1]])(at([...W(a1, v1), zt - 1]));
      const cm = `matrix(${f5(ca[0])} ${f5(ca[1])} ${f5(cb[0])} ${f5(cb[1])} ${f1(co[0])} ${f1(co[1])})`;
      g.push(`<g transform="${cm}"><svg x="0" y="0" width="${BD}" height="${BW}" viewBox="${wmm - BD} 0 ${BD} ${BW}" preserveAspectRatio="none"><image href="${esc(b.cover)}" x="0" y="0" width="${wmm}" height="${BW}" preserveAspectRatio="none"/></svg></g>`);
      g.push(`<path class="iso-line iso-edge" data-tone="lo" d="${pathOf([[...W(a1, v0), 0], [...W(a1, v1), 0], [...W(a1, v1), zt], [...W(a1, v0), zt]])}"/>`);
    }

    out.push(`<g class="bk-book" data-book="${i}" data-slug="${esc(b.slug)}" data-title="${esc(b.title)}" data-sub="${esc(b.sub)}" role="button" tabindex="0" aria-label="${esc(b.title)}, ${esc(b.sub)}, ${esc(b.author)}" style="${tones(b.bg)}">${g.join("")}</g>`);
  }
  if (defs.length) parts.unshift(`<defs>${defs.join("")}</defs>`);
  parts.push(...out);

  const svg = `<svg class="bk-iso" viewBox="0 0 ${VB[0]} ${VB[1]}" role="group" aria-label="The first Pockit Books standing in a row on a flat plane, with a smartphone of almost the same size standing behind them" data-geo='${JSON.stringify(geo)}'>${parts.join("")}</svg>`;
  return { svg, geo };
}

// ---- helpers added for per-book thickness, page edges and art position
const thick = (b) => Math.max(2, Math.min(40, +b.spine || BT)); // from the cover wrap, see src/_data/books.js
// seeded page-edge hairlines: one tile (mm), repeated across the end face; each line wanders a little and fades in and out
function edgeTile(seed) {
  let a = seed >>> 0; const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  const TW = 40, TH = 3, N = 30, out = [];
  for (let i = 0; i < N; i++) {
    const y = (i + 0.5) * (TH / N) + (r() - 0.5) * 0.04, pts = [];
    const y0 = y + (r() - 0.5) * 0.025;
    for (let j = 0; j <= 8; j++) pts.push([(TW * j) / 8, j === 8 ? y0 : y + (r() - 0.5) * 0.025]);
    if (pts[8]) pts[0][1] = y0;
    out.push(`<path d="M${pts.map((p) => p[0].toFixed(2) + " " + p[1].toFixed(3)).join("L")}" stroke="#6f6652" stroke-opacity="${(0.18 + r() * 0.5).toFixed(2)}" stroke-width="${(0.025 + r() * 0.03).toFixed(3)}" fill="none"/>`);
  }
  return { w: TW, h: TH, body: `<rect width="${TW}" height="${TH}" fill="#f4eedd"/>` + out.join("") };
}
const posOf = (pos = "center") => {
  const t = String(pos).split(/\s+/);
  const x = t.includes("left") ? "xMin" : t.includes("right") ? "xMax" : "xMid", y = t.includes("top") ? "YMin" : t.includes("bottom") ? "YMax" : "YMid";
  return `${x}${y} slice`;
};
