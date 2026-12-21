import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./common.js";

gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const motion = document.documentElement.classList.contains("motion");
const MM = 96 / 25.4;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* THE ROW. The books slide out in turn, spine first, each one for a few seconds. Pointing at the book that is out holds the
   cycle (it stays out) and a click on any book goes to its section. There is no hover selection: the pointer never chooses a
   book, so a book moving out from under it cannot cause flicker. Keyboard focus pulls a book out and holds it too. */
const hero = $("[data-hero]"), wrap = $("[data-stack]", hero), svg = $(".bk-iso", wrap), cur = $(".bk-cur", wrap);
const geo = JSON.parse(svg.dataset.geo), items = $$(".bk-book", svg), N = items.length;
const pull = items.map(() => 0);
const curX = cur ? gsap.quickTo(cur, "x", { duration: 0.25, ease: "expo.out" }) : null, curY = cur ? gsap.quickTo(cur, "y", { duration: 0.25, ease: "expo.out" }) : null;
const curT = cur && $(".bk-cur__t b", cur), curS = cur && $(".bk-cur__t i", cur); let named = -2;
const name = () => { if (!cur || sel === named || sel < 0) return; named = sel; curT.textContent = items[sel].dataset.title; curS.textContent = items[sel].dataset.sub; };
const HOLD = 2.8;                       // seconds each book stays out
let sel = -1, held = false, live = true, timer = 0, auto = 0, resumeAt = 0;
const paint = () => items.forEach((g, i) => { const p = pull[i]; g.setAttribute("transform", p ? `translate(${(geo.pull[0] * p).toFixed(2)} ${(geo.pull[1] * p).toFixed(2)})` : ""); });
const bookAt = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".bk-book"); return el ? items.indexOf(el) : -1; };
const go = (i) => { const s = $("#" + items[i].dataset.slug); s ? s.scrollIntoView({ behavior: motion ? "smooth" : "auto" }) : (location.hash = "six"); };
svg.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  const at = bookAt(e), on = at === sel && sel >= 0;      // only the book that is out holds the cycle
  if (cur) { name(); cur.classList.toggle("is-on", at >= 0); curX(e.clientX + 22); curY(e.clientY + 24); }
  held = on; if (!on) resumeAt = performance.now() + 400;
});
svg.addEventListener("pointerleave", () => { cur && cur.classList.remove("is-on"); held = false; resumeAt = performance.now() + 400; });
svg.addEventListener("click", (e) => { const i = bookAt(e); if (i >= 0) go(i); });
items.forEach((g, i) => {
  g.addEventListener("focus", () => { sel = i; });
  g.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(i); }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); items[(i + (e.key === "ArrowUp" ? -1 : 1) + N) % N].focus(); }
  });
});
const focused = () => document.activeElement?.closest?.(".bk-book") != null;
if (!motion) { items.forEach((g, i) => g.addEventListener("focus", () => { pull.fill(0); pull[i] = 1; paint(); })); }
if (motion) {
  ScrollTrigger.create({ trigger: hero, start: "top bottom", end: "bottom top", onToggle: (s) => (live = s.isActive) });
  sel = 0;
  gsap.ticker.add((t, dt) => {
    if (!live) return;
    if (!held && !focused() && performance.now() > resumeAt) {
      timer += dt / 1000;
      if (timer > HOLD) { timer = 0; auto = (auto + 1) % N; sel = auto; }
    } else if (focused()) sel = items.indexOf(document.activeElement.closest(".bk-book"));
    name();
    const f = 1 - Math.pow(0.0004, dt / 1000);
    items.forEach((_, i) => { pull[i] += ((i === sel ? 1 : 0) - pull[i]) * f; });
    paint();
  });
  gsap.from(".bk-h1 span", { yPercent: 40, opacity: 0, duration: 1, ease: "expo.out", stagger: 0.12 });
  gsap.from([".bk-hero__sub", ".bk-hero__cta"], { y: 20, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.1, delay: 0.3 });
  gsap.from(svg, { y: 60, opacity: 0, duration: 1.2, ease: "expo.out", delay: 0.1 });
}

/* THE STAGES: the poster and the pocket-size cover drift at opposite speeds as you pass, and the words arrive */
/* COVER LIGHTBOX. The small covers in each section open large in one dialog; the same dialog flips to the other side. */
const lb = $(".bk-lb");
if (lb) {
  const cv = $("[data-lb-cv]", lb), cap = $("[data-lb-cap]", lb), flip = $("[data-lb-flip]", lb);
  let side = "front", from = null, ctx = null;
  const draw = () => {
    cv.style.setProperty("--wrap", ctx.wrap); cv.style.setProperty("--wmm", ctx.wmm);
    cv.style.backgroundPosition = side === "front" ? "100% 0" : "0 0";
    cap.textContent = `${side === "front" ? "Front" : "Back"} cover, ${ctx.title}`;
    flip.textContent = side === "front" ? "See the back" : "See the front";
  };
  const open = (btn) => {
    const box = btn.parentElement;
    ctx = { wrap: box.style.getPropertyValue("--wrap"), wmm: box.style.getPropertyValue("--wmm"), title: btn.dataset.title };
    side = btn.dataset.lb; from = btn; draw();
    if (!lb.open) lb.showModal();
  };
  $$("[data-lb]").forEach((b) => b.addEventListener("click", () => open(b)));
  flip.addEventListener("click", () => { side = side === "front" ? "back" : "front"; draw(); });
  $("[data-lb-close]", lb).addEventListener("click", () => lb.close());
  lb.addEventListener("click", (e) => { if (!e.target.closest(".bk-lb__cv, .bk-lb__bar")) lb.close(); });
  lb.addEventListener("close", () => from && from.focus());
}

/* THE POCKET. When the figure is roughly centred the pocket tightens, the phone rises out of it on a diagonal (the figure's edge
   cuts it off), a red disc rolls through behind, and the book falls into the same opening and settles; the pocket and its red rim
   flex together as it lands. Clicking the figure plays it again, and a "Feel it again" tile follows a mouse pointer over it.
   Without motion the figure shows the end state: the book in the pocket, no phone. */
const pk = $(".bk-pk");
if (pk && motion) {
  const ph = $(".bk-pk__it--ph", pk), bk = $(".bk-pk__it--bk", pk), sweep = $(".bk-pk__sweep", pk);
  const pocket = [$(".bk-pk__pocket", pk), $(".bk-pk__rim", pk)], tOut = $(".bk-pk__t--out", pk), tIn = $(".bk-pk__t--in", pk);
  const reset = () => {
    gsap.set(ph, { autoAlpha: 1, xPercent: 0, yPercent: 0, rotate: 0 });
    gsap.set(bk, { xPercent: 0, yPercent: -170, rotate: -14, autoAlpha: 0 });
    gsap.set(sweep, { attr: { cx: -200 } });
    gsap.set(pocket, { svgOrigin: "300 850", scaleY: 1 });
    gsap.set([tOut, tIn], { opacity: 0 });
  };
  reset();
  const tl = gsap.timeline({ paused: true });
  tl.to(pocket, { scaleY: 0.95, duration: 0.5, ease: "power2.out" }, 0)
    .to(tOut, { opacity: 1, duration: 0.4, ease: "power1.out" }, 0.1)
    .to(pocket, { scaleY: 1, duration: 0.9, ease: "elastic.out(1.1,.4)" }, 0.5)
    .to(ph, { yPercent: -170, xPercent: 30, rotate: 9, duration: 1.15, ease: "power3.in" }, 0.55)
    .to(sweep, { attr: { cx: 800 }, duration: 2.3, ease: "power2.inOut" }, 0.5)
    .to(tOut, { opacity: 0, duration: 0.35 }, 1.55)
    .to(tIn, { opacity: 1, duration: 0.4, ease: "power1.out" }, 2.0)
    .set(bk, { autoAlpha: 1 }, 2.1)
    .to(bk, { yPercent: 5, rotate: -3, duration: 0.9, ease: "power3.in" }, 2.1)
    .to(bk, { yPercent: 0, duration: 0.45, ease: "power2.out" }, 3.0)
    .to(pocket, { scaleY: 0.972, duration: 0.14, ease: "power2.out" }, 2.98)
    .to(pocket, { scaleY: 1, duration: 0.8, ease: "elastic.out(1.1,.35)" }, 3.12);
  const play = () => { reset(); tl.restart(); };
  const rewind = () => { tl.pause(0); reset(); };
  ScrollTrigger.create({ trigger: pk, start: "top 30%", end: "bottom top", onEnter: play, onEnterBack: play, onLeave: rewind, onLeaveBack: rewind });
  pk.addEventListener("click", play);

  /* the pointer tile (mouse only) lives on <body>, so no transformed or contained ancestor changes what "fixed" means */
  const pc = $(".bk-pk__cur");
  if (pc) {
    document.body.appendChild(pc);
    const px = gsap.quickTo(pc, "x", { duration: 0.25, ease: "expo.out" }), py = gsap.quickTo(pc, "y", { duration: 0.25, ease: "expo.out" });
    pk.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; pc.classList.add("is-on"); px(e.clientX + 22); py(e.clientY + 24); });
    pk.addEventListener("pointerleave", () => pc.classList.remove("is-on"));
  }
}

if (motion) {
  $$("[data-stage]").forEach((stage) => {
    $$("[data-par]", stage).forEach((el) => {
      const s = +el.dataset.par;
      gsap.fromTo(el, { y: -46 * s }, { y: 46 * s, ease: "none", scrollTrigger: { trigger: stage, start: "top bottom", end: "bottom top", scrub: true } });
    });
    gsap.from($$(".bs__tx > *", stage), { y: 30, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.07, scrollTrigger: { trigger: $(".bs__tx", stage), start: "top 82%", once: true } });
  });
  $$("[data-reveal]").forEach((el, i) => {
    gsap.from(el, { y: 36, opacity: 0, duration: 0.8, ease: "expo.out", delay: (i % 3) * 0.08, scrollTrigger: { trigger: el, start: "top 92%", once: true } });
  });
}
