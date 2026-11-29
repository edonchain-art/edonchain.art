// Page background: square fire pixels drifting up, like the Hell Portal video. One canvas behind the page,
// pointer-events off. Fewer embers on small screens, none moving for people who ask for reduced motion.
(() => {
  const c = document.createElement("canvas");
  c.className = "embers";
  c.setAttribute("aria-hidden", "true");
  document.body.prepend(c);
  const ctx = c.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const DARK = ["#FFD23F", "#FF6A2B", "#E0303A", "#FF8A50"];
  const LIGHT = ["#F59F00", "#D9480F", "#C92A2A", "#E8590C"];
  let W = 0, H = 0, dpr = 1, embers = [];

  const spawn = (anywhere) => {
    const size = [4, 6, 6, 8, 10][Math.floor(Math.random() * 5)];
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : H + size + Math.random() * 60,
      size,
      vy: 18 + Math.random() * 46, // px per second, up
      sway: 10 + Math.random() * 26,
      phase: Math.random() * 1000,
      color: Math.floor(Math.random() * 4),
      life: 0.45 + Math.random() * 0.55, // fades out after this share of the screen height
    };
  };
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(70, Math.max(24, (W * H) / 26000)));
    embers = Array.from({ length: n }, () => spawn(true));
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, W, H);
    const pal = document.documentElement.dataset.theme === "light" ? LIGHT : DARK;
    for (let i = 0; i < embers.length; i++) {
      const e = embers[i];
      if (!still.matches) e.y -= e.vy * dt;
      const risen = (H - e.y) / H; // 0 at the bottom, 1 at the top
      if (e.y < -e.size || risen > e.life + 0.25) { embers[i] = spawn(false); continue; }
      const fadeIn = Math.min(1, (H + e.size - e.y) / 80);
      const fadeOut = Math.max(0, Math.min(1, (e.life + 0.25 - risen) / 0.25));
      const flicker = 0.75 + 0.25 * Math.sin((now + e.phase) / 90);
      ctx.globalAlpha = 0.8 * fadeIn * fadeOut * flicker;
      ctx.fillStyle = pal[e.color];
      // snap to whole pixels so they stay crisp squares
      const x = Math.round(e.x + Math.sin((now + e.phase * 7) / 700) * e.sway);
      ctx.fillRect(x, Math.round(e.y), e.size, e.size);
    }
    ctx.globalAlpha = 1;
    if (!still.matches) requestAnimationFrame(frame);
  }
  resize();
  addEventListener("resize", resize);
  still.addEventListener?.("change", () => { last = performance.now(); requestAnimationFrame(frame); });
  requestAnimationFrame(frame);
})();
