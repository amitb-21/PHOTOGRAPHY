/** Click-to-load video players: swap the facade link for an iframe. Ctrl/middle clicks keep the normal link. */
document.querySelectorAll<HTMLAnchorElement>('.film__play[data-embed]').forEach((link) => {
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const frame = document.createElement('iframe');
    frame.src = `${link.dataset.embed}?autoplay=1`;
    frame.title = link.dataset.title ?? 'Film';
    frame.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
    frame.allowFullscreen = true;
    frame.className = 'film__frame';
    link.replaceWith(frame);
    frame.focus();
  });
});
