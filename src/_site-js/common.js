const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const html = document.documentElement;
/* nav + contact dialog */
const toggle = $(".nav__toggle");
const setMenu = (open) => {
  html.classList.toggle("nav-open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.querySelector(".nav__tl").textContent = open ? "Close" : "Menu";
};
toggle.addEventListener("click", () => setMenu(!html.classList.contains("nav-open")));
$$(".nav__menu a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
addEventListener("keydown", (e) => e.key === "Escape" && html.classList.contains("nav-open") && setMenu(false));
const dlg = $("#modal-contact");
$$("[data-modal-open]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); setMenu(false); dlg.showModal(); }));
$$("[data-modal-close]").forEach((b) => b.addEventListener("click", () => dlg.close()));
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });


/* contact form: submit via fetch, then go to /thanks/ (same behaviour as the previous site;
   Formspree's free plan has no custom redirect, so we do it here) */
$$("#modal-contact form").forEach((form) => {
  const btn = form.querySelector('button[type="submit"]');
  const label = btn.querySelector(".roll");
  const status = document.createElement("p");
  status.className = "modal__status";
  status.setAttribute("role", "status");
  form.appendChild(status);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    status.textContent = "";
    btn.disabled = true;
    const was = label.dataset.t;
    label.dataset.t = "Sending…"; label.firstElementChild.textContent = "Sending…";
    try {
      const res = await fetch(form.action, { method: "POST", body: new FormData(form), headers: { Accept: "application/json" } });
      if (res.ok) { location.href = "/thanks/"; return; }
      const data = await res.json().catch(() => null);
      status.textContent = data?.errors?.map((x) => x.message).join(", ") || "Something went wrong. Please try again in a moment.";
    } catch {
      status.textContent = "Something went wrong. Please try again in a moment.";
    }
    btn.disabled = false;
    label.dataset.t = was; label.firstElementChild.textContent = was;
  });
});
