import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./common.js";

gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const motion = document.documentElement.classList.contains("motion");
const MM = 96 / 25.4;

/* the owner's true-size (mm) card stack is scaled with zoom so its proportions never change */
const pv = $(".cr-hero__plate .pv");
function fitStack() {
  const plate = pv.parentElement;
  const [w, h] = pv.dataset.fit.split("x").map(Number);
  const k = Math.min(plate.clientWidth * 0.62 / (w * MM), plate.clientHeight * 0.8 / (h * MM), 1.6);
  pv.style.setProperty("--k", Math.max(0.3, k).toFixed(3));
}
fitStack();
addEventListener("resize", fitStack);

if (motion) {
  gsap.from($$(".cr-h1 span"), { yPercent: 40, opacity: 0, duration: 1, ease: "expo.out", stagger: 0.12 });
  gsap.from([".cr-hero__sub", ".cr-hero__cta"], { y: 20, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.1, delay: 0.3 });
  gsap.from(".cr-hero__plate .pv", { y: 50, opacity: 0, duration: 1.2, ease: "expo.out", delay: 0.15 });
  $$("[data-reveal]").forEach((el, i) => {
    gsap.from(el, { y: 36, opacity: 0, duration: 0.8, ease: "expo.out", delay: (i % 3) * 0.08, scrollTrigger: { trigger: el, start: "top 92%", once: true } });
  });

  /* idle: the card stack breathes a degree, on the one clock, only while visible */
  const stack = $(".cr-hero__plate .hero-card-stack");
  let live = true;
  ScrollTrigger.create({ trigger: ".cr-hero", start: "top bottom", end: "bottom top", onToggle: (s) => (live = s.isActive) });
  gsap.ticker.add((t) => { if (live) stack.style.rotate = `${Math.sin(t * 0.6) * 0.9}deg`; });
}

/* THE LAB: step 1 builds a lesson card from blocks; step 2 cuts the A4 sheet and slots the cards into the folder */
const lab = $("[data-lab]");
if (lab) {
  const sceneA = $("[data-scene=a]"), sceneB = $("[data-scene=b]");
  const status = $("[data-lab-status]");
  const slot = $("[data-slot]"), cardbox = $(".lab-cardbox");
  const sheet = $("[data-lab-sheet]");
  const stepLis = $$(".lab-step");
  let cur = "a";

  const fitLab = () => {
    const ka = Math.min((slot.clientWidth * 0.84) / (80 * MM), (slot.clientHeight * 0.94) / (160 * MM));
    cardbox.style.setProperty("--k", Math.max(0.25, ka).toFixed(3));
    const ks = Math.min(((sceneB.clientWidth - 20) * 0.98) / (297 * MM), ((sceneB.clientHeight - 90) * 0.98) / (210 * MM));
    sheet.style.setProperty("--k", Math.max(0.2, ks).toFixed(3));
  };
  fitLab();
  addEventListener("resize", fitLab);
  addEventListener("load", fitLab);

  /* step 1: pick blocks, they drop into the card; add cards and the lesson grows */
  const cardA = $(".hero-card", cardbox);
  const blocks = $$(".hero-card-body > *", cardA);
  const chips = $$("[data-chip]");
  const ghosts = $$(".lab-ghost");
  const countEl = $(".hero-card-lesson-count", cardA);
  const addBtn = $("[data-add]");
  let extra = 0;
  function setChip(chip, on, delay = 0) {
    chip.setAttribute("aria-pressed", String(on));
    chip.dataset.chip.split(",").forEach((i, k) => {
      gsap.to(blocks[+i], { yPercent: on ? 0 : -60, opacity: on ? 1 : 0, duration: motion ? 0.7 : 0, delay: delay + k * 0.08, ease: on ? "expo.out" : "power2.in" });
    });
  }
  chips.forEach((c) => c.addEventListener("click", () => { setChip(c, c.getAttribute("aria-pressed") !== "true"); status.textContent = c.textContent.trim() + (c.getAttribute("aria-pressed") === "true" ? " block added to the card." : " block removed."); }));
  addBtn.addEventListener("click", () => {
    if (extra >= ghosts.length) return;
    const g = ghosts[extra++];
    gsap.to(g, { opacity: 1, xPercent: 7 * extra, yPercent: -1.2 * extra, rotation: 3.2 * extra, transformOrigin: "50% 100%", duration: motion ? 0.7 : 0, ease: "back.out(1.7)" });
    countEl.textContent = `1 of ${extra + 1}`;
    status.textContent = `Lesson now has ${extra + 1} cards.`;
    if (extra >= ghosts.length) addBtn.disabled = true;
  });

  /* step 2: the same A4 sheet as the homepage, then the folder */
  const rects = $$("rect", $(".cutlines", sheet)), cutlines = $(".cutlines", sheet);
  const cardsB = $$(".hero-card", sheet);
  const cover = $(".lab-cover");
  const dx = [115.9, 3.1, -109.7]; // % of card width: card i lands 6, 10, 14mm right of the cover's left edge
  const tl = gsap.timeline({ paused: true })
    .to(rects, { strokeDasharray: "100 0", strokeOpacity: 1, duration: 0.5, ease: "power1.in" })
    .to(cutlines, { opacity: 0, duration: 0.25 }, 0.5)
    .to(cardsB, { yPercent: -9, rotation: (i) => (i - 1) * 5, duration: 0.9, ease: "back.out(1.7)", stagger: 0.12, boxShadow: "0 5mm 9mm rgba(17,17,17,.3)" }, 0.45)
    .addLabel("cut", 1.5)
    .to(sheet, { "--paper": 0, scale: 1.5, transformOrigin: "50% 50%", duration: 1.1, ease: "power3.inOut" }, "cut+=0.3")
    .to(cardsB, { xPercent: (i) => dx[i], yPercent: -0.5, rotation: 0, duration: 1, ease: "power3.inOut", stagger: 0.1 }, "cut+=0.3")
    .fromTo(cover, { xPercent: 22, opacity: 0 }, { xPercent: 0, opacity: 1, duration: 0.8, ease: "expo.out", immediateRender: false }, "cut+=1.1")
    .addLabel("slotted");
  gsap.set(cover, { opacity: 0 });
  const goBtns = $$("[data-lab-go]");
  const label = $("[data-lab-label]");
  const names = ["Cut along the line", "Slot them in", "Start again"];
  const says = ["Sheet laid flat, ready to cut.", "Cards cut out.", "Cards slotted into the Pockit Course folder."];
  let st = 0;
  function go(n) {
    st = n;
    label.textContent = names[st];
    status.textContent = says[st];
    const to = st === 0 ? 0 : st === 1 ? tl.labels.cut : tl.labels.slotted;
    tl.tweenTo(to, { duration: Math.max(0.3, Math.abs(to - tl.time()) * (st === 0 ? 0.55 : 1)), ease: "none" });
  }
  goBtns.forEach((b) => b.addEventListener("click", () => go((st + 1) % 3)));

  /* switching steps */
  function show(w) {
    if (w === cur) return;
    cur = w;
    stepLis.forEach((li) => {
      const on = li.dataset.step === w;
      li.classList.toggle("is-active", on);
      $(".lab-step__btn", li).setAttribute("aria-pressed", String(on));
    });
    const [inn, out] = w === "a" ? [sceneA, sceneB] : [sceneB, sceneA];
    status.textContent = w === "a" ? "Step 1: create lesson cards." : "Step 2: print, cut, learn and treasure.";
    if (motion) {
      gsap.killTweensOf([inn, out]);
      gsap.to(out, { opacity: 0, x: -28, duration: 0.3, ease: "power2.in", onComplete: () => out.classList.add("is-off") });
      inn.classList.remove("is-off");
      gsap.fromTo(inn, { opacity: 0, x: 28 }, { opacity: 1, x: 0, duration: 0.6, ease: "expo.out", delay: 0.25 });
    } else {
      out.classList.add("is-off");
      inn.classList.remove("is-off");
    }
  }
  $$(".lab-step__btn").forEach((b) => b.addEventListener("click", () => show(b.closest(".lab-step").dataset.step)));

  if (motion) {
    gsap.set(blocks, { yPercent: -60, opacity: 0 });
    /* the blocks start off; until the first click, the buttons nudge in turn to say "press me" */
    let touched = false, inView = false;
    chips.forEach((c) => c.addEventListener("click", () => (touched = true), { once: true }));
    addBtn.addEventListener("click", () => (touched = true), { once: true });
    const nudge = () => {
      if (touched) return;
      if (inView) gsap.to(chips, { x: 8, duration: 0.28, ease: "power2.out", stagger: 0.09, yoyo: true, repeat: 1 });
      gsap.delayedCall(4.2, nudge);
    };
    ScrollTrigger.create({ trigger: lab, start: "top 70%", once: true, onEnter: () => { inView = true; gsap.delayedCall(0.8, nudge); } });
    let labLive = false;
    ScrollTrigger.create({ trigger: lab, start: "top bottom", end: "bottom top", onToggle: (s) => (labLive = s.isActive) });
    gsap.ticker.add((t) => { if (labLive && cur === "a") cardbox.style.rotate = `${Math.sin(t * 0.7) * 0.7}deg`; });
  } else {
    chips.forEach((c) => c.setAttribute("aria-pressed", "true"));
    tl.progress(1);
    st = 2;
    label.textContent = names[2];
  }
}

addEventListener("load", () => { fitStack(); ScrollTrigger.refresh(); });
