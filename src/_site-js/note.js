import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./common.js";

gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const motion = document.documentElement.classList.contains("motion");
const MM = 96 / 25.4;

/* the owner's true-size (mm) Note mockup is scaled with zoom so its proportions never change */
const pv = $(".nt-hero__plate .pv");
function fitHero() {
  const plate = pv.parentElement;
  const [w, h] = pv.dataset.fit.split("x").map(Number);
  const k = Math.min((plate.clientWidth * 0.5) / (w * MM), (plate.clientHeight * 0.82) / (h * MM), 1.6);
  pv.style.setProperty("--k", Math.max(0.3, k).toFixed(3));
}
fitHero();
addEventListener("resize", fitHero);

if (motion) {
  gsap.from($$(".nt-h1 span"), { yPercent: 40, opacity: 0, duration: 1, ease: "expo.out", stagger: 0.12 });
  gsap.from([".nt-hero__sub", ".nt-hero__cta"], { y: 20, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.1, delay: 0.3 });
  gsap.from(pv, { y: 50, opacity: 0, duration: 1.2, ease: "expo.out", delay: 0.15 });
  $$("[data-reveal]").forEach((el, i) => {
    gsap.from(el, { y: 36, opacity: 0, duration: 0.8, ease: "expo.out", delay: (i % 3) * 0.08, scrollTrigger: { trigger: el, start: "top 92%", once: true } });
  });
  /* idle: the cover leans a degree either way, on the one clock, only while the hero is visible */
  let heroLive = true;
  ScrollTrigger.create({ trigger: ".nt-hero", start: "top bottom", end: "bottom top", onToggle: (s) => (heroLive = s.isActive) });
  gsap.ticker.add((t) => { if (heroLive) pv.style.rotate = `${-3 + Math.sin(t * 0.6) * 0.9}deg`; });
}

/* THE PAGE: every option starts off; press one and it appears on the page, like ticking it in the builder */
const lab = $("[data-nt-lab]");
if (lab) {
  const page = $("[data-nt-page]"), slot = $("[data-nt-slot]"), status = $("[data-nt-status]");
  const opts = $$("[data-opt]", lab), sizes = $$("[data-g]", lab);
  const labels = { dots: "Dot grid", header: "Header", footer: "Footer", numbers: "Page numbers", quote: "Quote", rows: "Row numbers", column: "Column line" };
  const fitPage = () => {
    const k = Math.min((slot.clientWidth * 0.92) / (80 * MM), (slot.clientHeight * 0.96) / (160 * MM));
    page.style.setProperty("--k", Math.max(0.25, k).toFixed(3));
  };
  /* row numbers sit between the dot rows (dots are at (n - .5) g down the page): number n is centred n g down, and only
     numbers that fit wholly between the header (8mm) and footer (12mm) edges are made */
  const rowsEl = $(".nt-page__rows", page);
  const setRows = (g) => {
    const first = Math.ceil(8 / g + 0.5), last = Math.floor((160 - 12) / g - 0.5);
    rowsEl.style.top = `${(first - 0.5) * g - 8}mm`;
    rowsEl.innerHTML = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => `<li>${i + 1}</li>`).join("");
  };
  setRows(4);
  const setOpt = (btn, on, say = true) => {
    btn.setAttribute("aria-pressed", String(on));
    page.dataset[btn.dataset.opt] = on ? "on" : "off";
    if (say) status.textContent = `${labels[btn.dataset.opt]} ${on ? "on" : "off"}.`;
  };
  opts.forEach((b) => b.addEventListener("click", () => setOpt(b, b.getAttribute("aria-pressed") !== "true")));
  sizes.forEach((b) => b.addEventListener("click", () => {
    sizes.forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    page.style.setProperty("--g", `${b.dataset.g}mm`);
    setRows(+b.dataset.g);
    status.textContent = `Grid ${b.dataset.g} millimetres.`;
  }));
  fitPage();
  addEventListener("resize", fitPage);
  addEventListener("load", fitPage);
  /* footer is a frame for page numbers and quote: turning either on turns the footer rule on with it */
  const syncFooter = () => { page.dataset.footer = opts.some((b) => ["footer", "numbers", "quote"].includes(b.dataset.opt) && b.getAttribute("aria-pressed") === "true") ? "on" : "off"; };
  opts.forEach((b) => b.addEventListener("click", syncFooter));

  if (motion) {
    /* until the first press, the buttons nudge in turn to say "press me" */
    let touched = false, inView = false;
    opts.forEach((c) => c.addEventListener("click", () => (touched = true), { once: true }));
    const nudge = () => {
      if (touched) return;
      if (inView) gsap.to(opts, { x: 8, duration: 0.28, ease: "power2.out", stagger: 0.08, yoyo: true, repeat: 1 });
      gsap.delayedCall(4.4, nudge);
    };
    ScrollTrigger.create({ trigger: lab, start: "top 70%", once: true, onEnter: () => { inView = true; gsap.delayedCall(0.8, nudge); } });
    let live = false;
    ScrollTrigger.create({ trigger: lab, start: "top bottom", end: "bottom top", onToggle: (s) => (live = s.isActive) });
    gsap.ticker.add((t) => { if (live) page.style.rotate = `${Math.sin(t * 0.7) * 0.6}deg`; });
  } else {
    opts.forEach((b) => setOpt(b, true, false));
    syncFooter();
  }
}

/* THE TRICKS: a diagram each; press the button and the thing slides home */
$$("[data-trick]").forEach((card) => {
  const kind = card.dataset.trick;
  const btn = $("[data-try]", card), lbl = $("[data-try-l]", card);
  const names = kind === "spine" ? ["Slot in a Pockit Book", "Take the Pockit Book out"] : ["Latch the pencil", "Release the pencil"];
  /* spine: the back cover folds open (spine stretches, back panel stands off), then a Book slides into the pocket */
  let states, spine, pencil;
  if (kind === "spine") {
    const g = JSON.parse($("svg", card).dataset.geo);
    const panel = $("[data-t-panel]", card), pleat = $("[data-t-pleat]", card), book = $("[data-t-book]", card), sp = $("[data-t-spine]", card), pw = $("[data-t-panelw]", card);
    const fold = { k: 0 };
    const draw = () => {
      const k = fold.k, [b0, b1] = g.b, [w0, w1] = g.w;
      sp.setAttribute("transform", `matrix(${1 + k * b0 * w0} ${k * b1 * w0} ${k * b0 * w1} ${1 + k * b1 * w1} ${k * b0 * g.q} ${k * b1 * g.q})`);
      /* the back cover's fore-edge is drawn in as the fold uses up its extra width */
      const kx = g.kx * (k / (g.s - 1)), [a0, a1] = g.a, [x0, x1] = g.wx;
      pw.setAttribute("transform", `matrix(${1 + kx * a0 * x0} ${kx * a1 * x0} ${kx * a0 * x1} ${1 + kx * a1 * x1} ${kx * a0 * g.qx} ${kx * a1 * g.qx})`);
    };
    spine = { fold, draw, g, panel, pleat, book };
  } else {
    const g = JSON.parse($("svg", card).dataset.geo);
    pencil = { g, el: $$("[data-t-pencil]", card) };
  }
  const setSpine = (on, animate) => {
    const { fold, draw, g, panel, pleat, book } = spine;
    const final = on ? { k: g.s - 1, px: g.panel[0], py: g.panel[1], bx: 0, by: 0, o: 0.3 } : { k: 0, px: 0, py: 0, bx: g.book[0], by: g.book[1], o: 1 };
    const apply = () => {
      draw();
    };
    gsap.killTweensOf([fold, panel, pleat, book]);
    const foldTo = (d) => [
      gsap.to(fold, { k: on ? g.s - 1 : 0, duration: 0.8, delay: d, ease: "power3.inOut", onUpdate: apply }),
      gsap.to(panel, { x: final.px, y: final.py, duration: 0.8, delay: d, ease: "power3.inOut" }),
      gsap.to(pleat, { opacity: final.o, duration: 0.5, delay: d + (on ? 0.1 : 0.3) }),
    ];
    const bookTo = (d) => gsap.to(book, { x: final.bx, y: final.by, duration: 1, delay: d, ease: on ? "power3.out" : "power3.inOut" });
    if (animate && motion) {
      if (on) { foldTo(0); bookTo(0.7); } else { bookTo(0); foldTo(0.8); }
    } else {
      fold.k = final.k; draw();
      gsap.set(panel, { x: final.px, y: final.py });
      gsap.set(pleat, { opacity: final.o });
      gsap.set(book, { x: final.bx, y: final.by });
    }
  };
  /* pencil: slide across to line up with the corner, then press the clip's bump into the cut-out */
  const setPencil = (on, animate) => {
    const { g, el } = pencil;
    gsap.killTweensOf(el);
    const [sx, sy] = g.start;
    const to = on ? { x: 0, y: 0 } : { x: sx, y: sy };
    if (animate && motion) gsap.to(el, { ...to, duration: on ? 1 : 0.8, ease: on ? "power3.inOut" : "power3.inOut" });
    else gsap.set(el, to);
  };
  const set = (on, animate) => {
    btn.setAttribute("aria-pressed", String(on));
    lbl.textContent = names[on ? 1 : 0];
    if (pencil) return setPencil(on, animate);
    if (spine) return setSpine(on, animate);
    states[on ? 1 : 0].forEach(([t, v]) => {
      if (animate && motion) gsap.to(t, { ...v, duration: 0.9, ease: on ? "back.out(1.2)" : "expo.out" });
      else gsap.set(t, v);
    });
  };
  set(!motion, false);
  const toggle = () => { btn.classList.add("is-used"); set(btn.getAttribute("aria-pressed") !== "true", true); };
  btn.addEventListener("click", toggle);
  btn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
});

addEventListener("load", () => { fitHero(); ScrollTrigger.refresh(); });
