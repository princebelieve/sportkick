export const handheld = matchMedia('(pointer: coarse) and (max-width: 1100px)');
export const portrait = matchMedia('(orientation: portrait)');

export async function enterLandscape() {
  if (!handheld.matches) return;
  try {
    if (!document.fullscreenElement && screen.orientation?.lock) {
      await document.documentElement.requestFullscreen?.();
    }
    await screen.orientation?.lock?.('landscape');
  } catch {
    // The viewport guard covers browsers that restrict fullscreen or orientation locking.
  }
}

export function mountLandscapeGate(active, onChange = () => {}) {
  const gate = document.createElement('aside');
  gate.className = 'landscape-gate';
  gate.hidden = true;
  const message = document.createElement('p');
  message.textContent = 'Turn your phone sideways to play';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Switch to landscape';
  button.onclick = enterLandscape;
  gate.append(message, button);
  document.body.append(gate);
  let previous = false;
  function update() {
    const blocked = active() && handheld.matches && portrait.matches;
    gate.hidden = !blocked;
    button.hidden = !screen.orientation?.lock;
    if (blocked !== previous) onChange(blocked);
    previous = blocked;
  }
  handheld.addEventListener('change', update);
  portrait.addEventListener('change', update);
  update();
  return update;
}
