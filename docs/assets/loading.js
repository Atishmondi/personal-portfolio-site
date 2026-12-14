// The loading screen: a short clip with a counter, shown once per tab on whichever page opens first.
// A line in each page's <head> sets data-loading, so the dark cover is there before anything is drawn.
// The page gets ready behind it; backdrop-video.js starts the page's own video when data-loading is removed.
(() => {
  const root = document.documentElement;
  if (!root.hasAttribute('data-loading')) return;
  const screen = document.createElement('div');
  screen.className = 'loading-screen';
  screen.setAttribute('aria-hidden', 'true');
  screen.innerHTML = `<div class="loading-cover"><video src="/personal-portfolio-site/assets/media/loading.mp4" muted playsinline preload="auto" disablepictureinpicture></video><img src="/personal-portfolio-site/assets/monogram-am.svg" alt=""><b>0</b><i></i></div><div class="loading-slash"></div><div class="loading-slash"></div>`;
  root.append(screen); // beside <body>, whose contents are swapped between pages
  const cover = screen.firstElementChild;
  const [video, , count, line] = cover.children;
  video.muted = true;

  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    clearTimeout(late);
    count.textContent = '100';
    line.style.transform = 'none';
    const sweep = [-130, -15, 110].map((x) => ({ transform: `translateX(${x}%) skewX(-18deg)` }));
    const [edge, dark] = screen.querySelectorAll('.loading-slash');
    edge.animate(sweep, { duration: 420, easing: 'ease-in-out' });
    dark.animate(sweep, { duration: 420, delay: 35, easing: 'ease-in-out' }).finished.then(() => screen.remove());
    setTimeout(() => { // the slash covers the whole screen now
      cover.remove();
      root.removeAttribute('data-loading');
    }, 238);
  };
  const tick = () => {
    if (left) return;
    // the slash starts before the clip ends, so it cuts across a moving picture and the last frame never freezes
    const done = video.duration ? Math.min(1, video.currentTime / (video.duration - 0.3)) : 0;
    if (done === 1) return leave();
    count.textContent = Math.round(done * 100);
    line.style.transform = `scaleX(${done})`;
    setTimeout(tick, 16); // not requestAnimationFrame: Safari can hold that back while the page loads
  };
  // slow internet: do not make anyone wait for the waiting screen
  let late = setTimeout(leave, 1500);
  video.addEventListener('playing', () => { clearTimeout(late); late = setTimeout(leave, 1800); tick(); }, { once: true });
  video.addEventListener('ended', leave);
  video.addEventListener('error', leave);
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, leave, { once: true }); // skip it
  video.play().catch(leave);
})();
