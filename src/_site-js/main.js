import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Draggable } from "gsap/Draggable";

gsap.registerPlugin(ScrollTrigger, Draggable);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const html = document.documentElement;
const motion = html.classList.contains("motion"); // set inline in <head> unless prefers-reduced-motion
const finePointer = matchMedia("(hover:hover) and (pointer:fine)").matches;

import "./common.js";

/* fit true-size (mm) mockups into a box with zoom, so their proportions stay exactly the owner's */
const MM = 96 / 25.4;
function fit(el, boxW, boxH, maxK = 1) {
  const [w, h] = el.dataset.fit.split("x").map(Number);
  el.style.setProperty("--k", Math.max(0.2, Math.min(maxK, boxW / (w * MM), boxH / (h * MM))).toFixed(3));
}

const clamp = (v) => Math.min(1, Math.max(0, v));
const seg = (p, a, b) => clamp((p - a) / (b - a));
const inOut = gsap.parseEase("power2.inOut");
const backOut = gsap.parseEase("back.out(2)");

/* 1. THE SCREEN: starts bigger than the window, zooms back, then its feed scrolls through the three photos */
const stage = $("[data-stage]");
const dev = $("[data-dev]");
const feed = $("[data-feed]");
const cue = $("[data-cue]");
const bubbles = $$("[data-bubble]");
const SH = 712; // screen height in design px (matches --sh)
const cuts = [[0.34, 0.45], [0.55, 0.66], [0.75, 0.86]]; // when the feed advances; the gaps are reading time
let s0 = 2.2, sEnd = 1, sp = 0, live = true;

function sizeStage() {
  // size against the small viewport (toolbars showing): the pin itself is taller, see .stage__pin
  const probe = Object.assign(document.createElement("div"), { style: "position:fixed;height:100svh;visibility:hidden;pointer-events:none" });
  document.body.appendChild(probe);
  const visible = probe.offsetHeight - (parseFloat(getComputedStyle(html).getPropertyValue("--nav")) || 60);
  probe.remove();
  sEnd = Math.min((visible - 40) / 740, (innerWidth - 32) / 360);
  s0 = Math.max(sEnd * 1.25, Math.min(2.5, (innerWidth * 0.97) / 332));
}

function place(p) {
  const a = inOut(seg(p, 0.02, 0.22));
  dev.style.scale = s0 + (sEnd - s0) * a;
  dev.style.rotate = `${-4 + (1 - a) * -4}deg`;
  const sh = (n) => $(`[data-shape="${n}"]`);
  sh("disc").style.translate = `${-p * 9}vmin ${p * 16}vmin`;
  sh("bar").style.translate = `${p * 14}vw ${p * -6}vh`;
  sh("tri").style.rotate = `${p * 40}deg`;
  let f = 0;
  cuts.forEach(([x, y]) => { f += inOut(seg(p, x, y)); });
  feed.style.translate = `0 ${-f * SH}px`;
  cue.style.opacity = 1 - seg(p, 0, 0.04);
  bubbles.forEach((b, i) => {
    // each note draws in like a printed rule, staggered, and withdraws at the end
    const draw = inOut(seg(p, 0.15 + i * 0.03, 0.23 + i * 0.03)) * (1 - seg(p, 0.9, 0.98));
    const rest = (1 - draw) * 100;
    b.style.clipPath = i === 1 ? `inset(0 0 0 ${rest}%)` : `inset(0 ${rest}% 0 0)`;
    b.style.opacity = draw > 0.01 ? 1 : 0;
  });
}

if (motion) {
  sizeStage();
  ScrollTrigger.create({
    trigger: stage, start: "top top+=" + (parseFloat(getComputedStyle(html).getPropertyValue("--nav")) || 60), end: "bottom bottom",
    invalidateOnRefresh: true,
    onRefreshInit: sizeStage,
    onUpdate: (s) => { sp = s.progress; place(sp); },
    onToggle: (s) => { live = s.isActive; },
  });
  place(0);
}

/* 2. SO WHAT THEN: the label drops in, the arrow bobs */
const sw = $("[data-sw]");
const arrow = $("[data-arrow]");
if (motion) {
  gsap.set(sw, { y: 40, opacity: 0, rotation: 4 });
  gsap.set(arrow, { opacity: 0 });
  ScrollTrigger.create({
    trigger: sw, start: "top 85%", once: true,
    onEnter: () => {
      gsap.to(sw, { y: 0, opacity: 1, rotation: -2, duration: 0.9, ease: "back.out(1.6)" });
      gsap.to(arrow, { opacity: 1, duration: 0.5, delay: 0.5 });
    },
  });
}

/* 3. PRODUCTS: the owner's mockups on cards you can shove around */
const pieces = $$(".piece__vis");
function fitDesk() {
  /* one shared scale for all three, so they stay the same height at every width (the widest one sets it) */
  const ks = pieces.map((vis) => {
    const el = $(".pv", vis);
    const [w, h] = el.dataset.fit.split("x").map(Number);
    return Math.min(1, (vis.clientWidth - 28) / (w * MM), Math.min(innerHeight * 0.7, 560) / (h * MM));
  });
  const k = Math.max(0.2, Math.min(...ks)).toFixed(3);
  pieces.forEach((vis) => $(".pv", vis).style.setProperty("--k", k));
}
pieces.forEach((vis) => { vis.style.rotate = `${vis.dataset.tilt}deg`; });
fitDesk();
if (motion && finePointer) {
  pieces.forEach((vis) => {
    Draggable.create(vis, {
      type: "x,y", zIndexBoost: true,
      onPress() { gsap.to(vis, { scale: 1.03, duration: 0.25, ease: "expo.out" }); },
      onRelease() { gsap.to(vis, { x: 0, y: 0, scale: 1, duration: 1.3, ease: "elastic.out(1,0.6)" }); },
    });
  });
}
if (motion) {
  pieces.forEach((vis, i) => {
    gsap.from(vis, { y: 60, opacity: 0, duration: 0.9, ease: "back.out(1.4)", delay: i * 0.08, scrollTrigger: { trigger: vis, start: "top 92%", once: true } });
  });
}

/* 4. THE COURSE: blocks build the cards, then snip */
const sheet = $("[data-sheet]");
const sheetWrap = sheet.parentElement;
const cards = $$(".hero-card", sheet);
const rects = $$("rect", $(".cutlines", sheet));
const cutlines = $(".cutlines", sheet);
const tilt = [-0.5, 0.35, -0.2];
sheet.dataset.fit = "297x210";
const fitSheet = () => {
  const cs = getComputedStyle(sheetWrap);
  fit(sheet, sheetWrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), 9999, 2);
};
fitSheet();
cards.forEach((c, i) => { c.style.rotate = `${tilt[i]}deg`; });

const snip = gsap.timeline({ paused: true })
  .to(rects, { strokeDasharray: "100 0", strokeOpacity: 1, duration: 0.5, ease: "power1.in" })
  .to(cutlines, { opacity: 0, duration: 0.25 }, 0.5)
  .to(cards, {
    yPercent: -9, rotation: (i) => (i - 1) * 5, duration: 0.9, ease: "back.out(1.7)", stagger: 0.12,
    boxShadow: "0 5mm 9mm rgba(17,17,17,.3)",
  }, 0.45);
const snipBtns = $$("[data-snip]");
const snipTag = $("[data-snip-tag]");
const snipLabel = $("[data-snip-label]");
let snipped = false;
function setSnip(on) {
  snipped = on;
  snipLabel.textContent = on ? "slot them back" : "cut along the line";
  snipTag.setAttribute("aria-pressed", String(on));
  on ? snip.play() : snip.reverse();
}
snipBtns.forEach((b) => b.addEventListener("click", () => setSnip(!snipped)));

if (motion) {
  const blocks = cards.map((c) => $$(".hero-card-body > *", c));
  gsap.set(blocks.flat(), { yPercent: -60, opacity: 0 });
  ScrollTrigger.create({
    trigger: sheet, start: "top 80%", once: true,
    onEnter: () => cards.forEach((c, i) => gsap.to(blocks[i], { yPercent: 0, opacity: 1, duration: 0.9, ease: "expo.out", stagger: 0.09, delay: i * 0.25 })),
  });
} else {
  snip.progress(1);
}

/* idle: the device sways, notifications bob, the sticker turns, the arrow nods. One clock. */
const burst = $("[data-burst]");
if (motion) {
  gsap.ticker.add((t) => {
    if (live) {
      const calm = 1 - seg(sp, 0, 0.3) * 0.7;
      dev.style.translate = `0 ${Math.sin(t * 0.9) * 5 * calm}px`;
      bubbles.forEach((b, i) => { b.style.translate = `0 ${Math.sin(t * 1.3 + i * 2) * 4}px`; });
    }
    burst.style.rotate = `${-4 + Math.sin(t * 0.7) * 2}deg`;
    arrow.style.translate = `0 ${Math.abs(Math.sin(t * 1.6)) * 10}px`;
  });
}

addEventListener("resize", () => { fitDesk(); fitSheet(); if (motion) { sizeStage(); place(sp); } });
addEventListener("load", () => { fitDesk(); fitSheet(); ScrollTrigger.refresh(); });
