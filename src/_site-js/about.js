import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./common.js";

gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const motion = document.documentElement.classList.contains("motion");

if (motion) {
  /* 1. the headline lands, then slides away down its staircase as you scroll (scrolling away) */
  const lines = $$("[data-line]");
  const hero = $(".ab-hero");
  gsap.from(lines, { xPercent: -14, opacity: 0, duration: 1.1, ease: "expo.out", stagger: 0.14 });
  gsap.from("[data-hero-copy]", { y: 24, opacity: 0, duration: 1, ease: "expo.out", delay: 0.5 });
  gsap.from(".ab-hero__ph", { yPercent: 14, opacity: 0, duration: 1.2, ease: "expo.out", delay: 0.2 });
  gsap.timeline({ scrollTrigger: { trigger: hero, start: "top top", end: "bottom top", scrub: true } })
    .to(lines, { x: (i) => (i + 1) * 90, opacity: 0.15, ease: "none" }, 0)
    .to("[data-wedge]", { x: 160, ease: "none" }, 0);

  /* 2. the strike draws itself through "digital" */
  const strike = $("[data-strike]");
  gsap.set(strike, { "--s": 0 });
  ScrollTrigger.create({ trigger: strike, start: "top 78%", once: true, onEnter: () => gsap.to(strike, { "--s": 1, duration: 0.7, ease: "power3.inOut", delay: 0.25 }) });
  gsap.from(".ab-def__ans", { y: 50, opacity: 0, duration: 0.9, ease: "back.out(1.4)", scrollTrigger: { trigger: ".ab-def__ans", start: "top 88%", once: true } });

  /* 3. the staircase rises, left to right */
  gsap.from(".ab-tri__rule", { scaleX: 0, duration: 1.1, ease: "expo.out", scrollTrigger: { trigger: ".ab-tri", start: "top 72%", once: true } });
  gsap.from($$("[data-rise]"), { y: 70, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.16, scrollTrigger: { trigger: ".ab-tri__grid", start: "top 62%", once: true } });

  /* 4. the trail draws, a station at a time */
  const path = $("[data-path]");
  gsap.set(path, { "--d": 0 });
  const steps = $$(".ab-path__s");
  gsap.set(steps, { x: -30, opacity: 0 });
  ScrollTrigger.create({
    trigger: path, start: "top 75%", once: true,
    onEnter: () => {
      gsap.to(path, { "--d": 1, duration: 1.6, ease: "power2.inOut" });
      gsap.to(steps, { x: 0, opacity: 1, duration: 0.8, ease: "expo.out", stagger: 0.38 });
    },
  });
  gsap.from(".ab-origin__book", { y: 60, opacity: 0, duration: 1, ease: "back.out(1.4)", scrollTrigger: { trigger: ".ab-origin", start: "top 55%", once: true } });
  gsap.from(".ab-origin__cray", { y: 60, opacity: 0, duration: 1, ease: "back.out(1.4)", delay: 0.15, scrollTrigger: { trigger: ".ab-origin", start: "top 45%", once: true } });

  /* 5. the founder: the blue rectangle slides up behind the portrait */
  gsap.from(".ab-founder__ph span", { yPercent: 30, opacity: 0, duration: 1, ease: "expo.out", scrollTrigger: { trigger: ".ab-founder__ph", start: "top 80%", once: true } });

  /* idle: the two wedges rock very slightly, the book sways. One clock. */
  const wedge = $("[data-wedge]"), hw = $(".ab-hello__wedge"), book = $(".ab-origin__book");
  let heroLive = true, helloLive = false, originLive = false;
  ScrollTrigger.create({ trigger: hero, start: "top bottom", end: "bottom top", onToggle: (s) => (heroLive = s.isActive) });
  ScrollTrigger.create({ trigger: ".ab-hello", start: "top bottom", end: "bottom top", onToggle: (s) => (helloLive = s.isActive) });
  ScrollTrigger.create({ trigger: ".ab-origin", start: "top bottom", end: "bottom top", onToggle: (s) => (originLive = s.isActive) });
  gsap.ticker.add((t) => {
    if (heroLive) wedge.style.rotate = `${(innerWidth < 860 ? -14 : -10) + Math.sin(t * 0.5) * 1.6}deg`;
    if (helloLive) hw.style.rotate = `${8 + Math.sin(t * 0.45 + 1) * 1.4}deg`;
    if (originLive) book.style.rotate = `${6 + Math.sin(t * 0.7) * 1.2}deg`;
  });
}
addEventListener("load", () => ScrollTrigger.refresh());
