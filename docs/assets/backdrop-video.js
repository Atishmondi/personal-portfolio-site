// Plays the backdrop video over the still picture: an optional one-off entrance (.backdrop-intro), then the loop.
// The still stays for phones, reduced motion and data saver. The page menu plays the About video the same way.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce), (max-width: 650px)');
  const root = document.documentElement;
  const requested = new Set();
  const started = new WeakSet(); // not loop.src: the site caches a copy of the first page with src already set

  const start = (loop, intro) => {
    const stage = loop.parentElement;
    const show = (video) => { video.dataset.playing = ''; };
    const load = (video) => { // muted attribute is ignored on swapped-in nodes
      if (requested.has(video)) return;
      requested.add(video);
      video.muted = true;
      video.src = video.dataset.src;
    };
    if (intro) {
      stage.dataset.hold = ''; // the black panel waits, so the still is never seen before the entrance
      const release = () => { delete stage.dataset.hold; };
      const skip = () => { release(); intro.remove(); load(loop); sync(); };
      const late = setTimeout(skip, 1500);
      intro.addEventListener('playing', () => { clearTimeout(late); show(intro); release(); }, { once: true });
      intro.addEventListener('error', () => { clearTimeout(late); skip(); }, { once: true });
      intro.addEventListener('canplaythrough', () => load(loop), { once: true }); // entrance first, so it starts sooner
      intro.addEventListener('ended', () => { load(loop); sync(); });
      load(intro);
    }
    loop.addEventListener('playing', () => {
      show(loop);
      // keep the entrance's last frame on top until the loop has really drawn
      const frame = loop.requestVideoFrameCallback ? (f) => loop.requestVideoFrameCallback(f) : requestAnimationFrame;
      frame(() => frame(() => stage.querySelector('.backdrop-intro')?.remove()));
    });
    if (!intro) load(loop);
  };

  // a video that left the page would keep downloading and slow the next page down
  const drop = (unwanted = (video) => !video.isConnected) => {
    for (const video of [...requested]) {
      if (!unwanted(video)) continue;
      requested.delete(video);
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  };

  const sync = () => {
    drop();
    for (const stage of document.querySelectorAll('.page-backdrop, .menu-art')) run(stage);
  };
  const run = (stage) => {
    const loop = stage.querySelector('.backdrop-video:not(.backdrop-intro)');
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
    const covered = stage.matches('.page-backdrop') && document.querySelector('.page-menu[open]');
    if (document.hidden || covered || root.dataset.motionPaused === 'true') active.pause();
    else active.play().catch((error) => {
      // autoplay refused (Safari in Low Power Mode): keep the still and try again on the first click or key press
      if (error.name !== 'NotAllowedError') return;
      for (const type of ['click', 'keydown']) document.addEventListener(type, sync, { once: true });
    });
  };
  // the site swaps <body> contents between pages, and its Pause motion button sets data-motion-paused
  new MutationObserver(sync).observe(document.body, { childList: true });
  new MutationObserver(sync).observe(root, { attributeFilter: ['data-motion-paused'] });
  // the menu's videos exist only while it is open, so they cost nothing until then and the entrance replays each time
  document.addEventListener('portfolio:menu', ({ detail }) => {
    const art = document.querySelector('.menu-art');
    const paused = root.dataset.motionPaused === 'true';
    if (detail.open && !still.matches && !paused && !navigator.connection?.saveData) {
      const video = (name, attributes) => `<video ${attributes} data-src="/personal-portfolio-site/assets/media/backdrop/${name}.mp4" muted playsinline disablepictureinpicture tabindex="-1"></video>`;
      art.innerHTML = video('about', 'class="backdrop-video" loop') + video('about-intro', 'class="backdrop-video backdrop-intro"');
    } else art?.replaceChildren();
    sync();
  });
  // a link was clicked: stop fetching a video that has not been shown yet, so the next page gets the connection
  new MutationObserver(() => {
    if (root.hasAttribute('data-navigation-pending')) drop((video) => !('playing' in video.dataset));
  }).observe(root, { attributeFilter: ['data-navigation-pending'] });
  document.addEventListener('visibilitychange', sync);
  still.addEventListener('change', sync);
  sync();
})();
