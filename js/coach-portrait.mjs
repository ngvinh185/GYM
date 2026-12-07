// Both pages already show the coach's name alongside this decorative photograph.
export function createCoachPortrait(profile) {
  const frame = document.createElement('div');
  frame.className = 'coach-portrait';
  frame.setAttribute('aria-hidden', 'true');

  const initials = document.createElement('span');
  initials.className = 'coach-monogram';
  initials.textContent = profile.initials;
  frame.append(initials);

  if (profile.photo) {
    const portrait = new Image();
    portrait.alt = '';
    portrait.loading = 'lazy';
    portrait.decoding = 'async';
    portrait.style.opacity = '0';
    portrait.addEventListener('load', () => {
      if (portrait.naturalWidth < 480 || portrait.naturalHeight < 480) {
        portrait.classList.add('coach-avatar');
        portrait.style.setProperty('--avatar-size',
          Math.min(112, portrait.naturalWidth, portrait.naturalHeight) + 'px');
      }
      initials.remove();
      portrait.style.opacity = '1';
    });
    portrait.addEventListener('error', () => portrait.remove());
    portrait.src = profile.photo;
    frame.append(portrait);
  }

  return frame;
}
