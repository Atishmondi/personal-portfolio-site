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
      // the loop waits until the whole entrance has arrived: sharing the connection makes the entrance stutter
      const arrived = () => {
        const { buffered, duration } = intro;
        if (buffered.length && buffered.end(buffered.length - 1) >= duration - 0.1) load(loop);
      };
      for (const type of ['progress', 'canplaythrough', 'timeupdate']) intro.addEventListener(type, arrived);
      // a video needs a moment to get going, so the loop starts just before the entrance ends
      const lead = () => {
        if (!intro.isConnected) return;
        if (intro.duration - intro.currentTime > 0.07) intro.requestVideoFrameCallback(lead);
        else if (!intro.paused && loop.readyState > 2) loop.play().catch(() => {});
      };
      intro.requestVideoFrameCallback?.(lead);
      intro.addEventListener('ended', () => { load(loop); sync(); });
      load(intro);
    }
    loop.addEventListener('playing', () => {
      // swap in one step once the loop has really drawn: the edges are see-through, so showing both brightens them
      const swap = () => {
        show(loop);
        void getComputedStyle(loop).opacity; // apply it now, while the entrance still switches the fade-in off
        stage.querySelector('.backdrop-intro')?.remove();
      };
      if (!stage.querySelector('.backdrop-intro')) return swap();
      const frame = loop.requestVideoFrameCallback ? (f) => loop.requestVideoFrameCallback(f) : requestAnimationFrame;
      frame(swap);
    });
    if (!intro) {
      // Home hides its still so it never flashes before the video; bring it back if the video is late or fails
      const useStill = () => { stage.dataset.still = ''; };
      const late = setTimeout(useStill, 1500);
      loop.addEventListener('playing', () => clearTimeout(late), { once: true });
      loop.addEventListener('error', useStill, { once: true });
      load(loop);
    }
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
      loop.parentElement.dataset.still = '';
      intro?.remove();
      return;
    }
    if (!started.has(loop)) {
      started.add(loop);
      start(loop, intro);
    }
    const active = intro && !intro.ended ? intro : loop;
    const covered = stage.matches('.page-backdrop') && document.querySelector('.page-menu[open]');
    if (document.hidden || covered || root.dataset.motionPaused === 'true') {
      intro?.pause();
      loop.pause();
    } else active.play().catch((error) => {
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
  // a click that slides a few pixels would otherwise start dragging the link, and the click is lost
  document.addEventListener('dragstart', (event) => { if (event.target.closest?.('a')) event.preventDefault(); });
  document.addEventListener('visibilitychange', sync);
  still.addEventListener('change', sync);
  sync();
})();
