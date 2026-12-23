/* fx.js — small, purposeful movement (Motion, https://motion.dev) and chart tooltips.
   Runs only when a screen is opened or the month changes, never while typing.
   With "reduce motion" switched on, or if Motion is missing, everything simply appears. */
(function () {
  const K = window.K, M = window.Motion;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const on = () => !!M && !calm.matches && !document.hidden;
  const F = (K.fx = {});
  const EASE = [0.2, 0.7, 0.2, 1];
  let stops = [];

  F.screen = (view, dir) => {
    stops.forEach((s) => s()); stops = [];
    if (!on()) return;
    const cards = Array.from(view.querySelectorAll('.card, .quick, .drop, .review, .steps')).filter((el) => !el.parentElement.closest('.card, .drop'));
    const seen = cards.filter((el) => el.getBoundingClientRect().top < innerHeight);
    if (seen.length) M.animate(seen, dir ? { opacity: [0, 1], x: [dir * 24, 0] } : { opacity: [0, 1], y: [12, 0] }, { duration: 0.35, delay: M.stagger(0.04), ease: EASE });
    seen.forEach(marks);
    // Below the fold: rise in once, when scrolled to.
    cards.filter((el) => !seen.includes(el)).forEach((el) => {
      el.style.opacity = '0';
      stops.push(M.inView(el, () => {
        M.animate(el, { opacity: [0, 1], y: [20, 0] }, { duration: 0.4, ease: EASE });
        marks(el);
      }, { amount: 0.1 }));
    });
  };

  // Bars grow from their baseline; the headline figure counts up.
  function marks(card) {
    const run = (sel, frames, o) => { const e = card.querySelectorAll(sel); if (e.length) M.animate(e, frames, Object.assign({ duration: 0.6, delay: M.stagger(0.03), ease: EASE }, o)); };
    run('[data-grow]', { scaleX: [0, 1] });
    run('.chart .inc, .chart .exp', { scaleY: [0, 1] });
    run('.flow .rib', { opacity: [0, 1] }, { duration: 0.5 });
    card.querySelectorAll('.spark .ln').forEach((p) => M.animate(p, { pathLength: [0, 1] }, { duration: 0.8, ease: EASE }));
    card.querySelectorAll('[data-count]').forEach((el) => {
      const to = Number(el.dataset.count), last = el.textContent;
      M.animate(0, to, { duration: 0.6, ease: EASE, onUpdate: (v) => { el.textContent = K.group(Math.round(v)); }, onComplete: () => { el.textContent = last; } });
    });
  }

  F.sheet = (scrim) => {
    if (!on()) return;
    const low = innerWidth < 761;
    M.animate(scrim, { opacity: [0, 1] }, { duration: 0.2 });
    M.animate(scrim.firstElementChild, low ? { y: ['100%', '0%'] } : { y: [16, 0], scale: [0.98, 1] }, { duration: 0.3, ease: EASE });
  };
  F.toast = (el) => { if (on()) M.animate(el, { opacity: [0, 1], y: [16, 0] }, { duration: 0.25, ease: EASE }); };
  F.arrive = (els) => { if (on() && els.length) M.animate(els, { opacity: [0, 1], y: [16, 0] }, { duration: 0.4, delay: M.stagger(0.07), ease: EASE }); };

  // ---------- chart tooltip (pointer and keyboard) ----------
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.hidden = true;
  document.body.appendChild(tip);
  const show = (el, x, y) => {
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + 'px';
    tip.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + 'px';
  };
  const host = (e) => (e.target.closest ? e.target.closest('[data-tip]') : null);
  document.addEventListener('pointermove', (e) => { const el = host(e); if (el) show(el, e.clientX, e.clientY); else tip.hidden = true; });
  document.addEventListener('focusin', (e) => { const el = host(e); if (!el) { tip.hidden = true; return; } const r = el.getBoundingClientRect(); show(el, r.left + r.width / 2, r.top + 10); });
  window.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });
})();
