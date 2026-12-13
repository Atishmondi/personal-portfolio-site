// Plays the backdrop video over the still picture: an optional one-off entrance (.backdrop-intro), then the loop.
// The still stays for phones, reduced motion and data saver.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce), (max-width: 650px)');
  const root = document.documentElement;
  const started = new WeakSet(); // not loop.src: the site caches a copy of the first page with src already set

  const start = (loop, intro) => {
    const stage = loop.parentElement;
    const show = (video) => { video.dataset.playing = ''; };
    const load = (video) => { video.muted = true; video.src = video.dataset.src; }; // muted attribute is ignored on swapped-in nodes
    if (intro) {
      stage.dataset.hold = ''; // the black panel waits, so the still is never seen before the entrance
      const release = () => { delete stage.dataset.hold; };
      const skip = () => { release(); intro.remove(); sync(); };
      const late = setTimeout(skip, 1500);
      intro.addEventListener('playing', () => { clearTimeout(late); show(intro); release(); }, { once: true });
      intro.addEventListener('error', () => { clearTimeout(late); skip(); }, { once: true });
      intro.addEventListener('ended', sync);
      load(intro);
    }
    loop.addEventListener('playing', () => {
      show(loop);
      // keep the entrance's last frame on top until the loop has really drawn
      const frame = loop.requestVideoFrameCallback ? (f) => loop.requestVideoFrameCallback(f) : requestAnimationFrame;
      frame(() => frame(() => stage.querySelector('.backdrop-intro')?.remove()));
    });
    load(loop);
  };

  const sync = () => {
    const loop = document.querySelector('.backdrop-video:not(.backdrop-intro)');
    if (!loop) return;
    let intro = loop.parentElement.querySelector('.backdrop-intro');
    if (still.matches || navigator.connection?.saveData) {
      loop.pause();
      delete loop.dataset.playing;
      delete loop.parentElement.dataset.hold;
      intro?.remove();
      return;
    }
    if (!started.has(loop)) {
      started.add(loop);
      start(loop, intro);
    }
    const active = intro && !intro.ended ? intro : loop;
    if (document.hidden || root.dataset.motionPaused === 'true') active.pause();
    else active.play().catch(() => {}); // autoplay refused: the still picture remains
  };
  // the site swaps <body> contents between pages, and its Pause motion button sets data-motion-paused
  new MutationObserver(sync).observe(document.body, { childList: true });
  new MutationObserver(sync).observe(root, { attributeFilter: ['data-motion-paused'] });
  document.addEventListener('visibilitychange', sync);
  still.addEventListener('change', sync);
  sync();
})();
