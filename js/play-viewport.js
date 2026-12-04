(() => {
  const padding = 12;

  function fit(frame, controls, {smooth = false} = {}) {
    const image = frame.getBoundingClientRect();
    const input = controls.getBoundingClientRect();
    if (!image.height || !input.height) return;

    const viewport = window.visualViewport;
    const height = viewport?.height ?? window.innerHeight;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + height;
    if (image.top >= top + padding && input.bottom <= bottom - padding) return;

    const spare = height - (input.bottom - image.top);
    // On a very short viewport, keep the controls accessible even if
    // there is not enough room for the entire image above them.
    const offset = spare >= padding * 2
      ? image.top - top - spare / 2
      : input.bottom - bottom + padding;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({top: Math.max(0, window.scrollY + offset), behavior: smooth && !reducedMotion ? "smooth" : "instant"});
  }

  window.COMMUNITY_PLAY_VIEWPORT = {fit};
})();
