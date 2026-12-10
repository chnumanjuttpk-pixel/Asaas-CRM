export function installBubbleDrag({dockSelector, triggerSelector, storageKey}) {
  const inset = 8;
  const threshold = 7;
  let position;
  let active;
  let skipClick;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
  } catch { /* The bubble still moves when storage is unavailable. */ }

  const viewport = () => {
    const view = window.visualViewport;
    return {left:view?.offsetLeft ?? 0,top:view?.offsetTop ?? 0,
      width:view?.width ?? window.innerWidth,height:view?.height ?? window.innerHeight};
  };
  function bounds(dock) {
    const view = viewport();
    const size = dock.getBoundingClientRect();
    return {left:view.left+inset,top:view.top+inset,
      dx:Math.max(0,view.width-size.width-2*inset),dy:Math.max(0,view.height-size.height-2*inset)};
  }
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));

  function place(dock,left,top) {
    const area = bounds(dock);
    const x = clamp(left,area.left,area.left+area.dx);
    const y = clamp(top,area.top,area.top+area.dy);
    Object.assign(dock.style,{left:x+'px',top:y+'px',right:'auto',bottom:'auto'});
    return {x:area.dx ? (x-area.left)/area.dx : position?.x ?? 0,
      y:area.dy ? (y-area.top)/area.dy : position?.y ?? 0};
  }

  function restore() {
    if (!position || active) return;
    for (const dock of document.querySelectorAll(dockSelector)) {
      if (!dock.querySelector(triggerSelector) || !dock.getClientRects().length) continue;
      const area = bounds(dock);
      place(dock,area.left + area.dx * position.x,area.top + area.dy * position.y);
    }
  }

  document.addEventListener('pointerdown',event => {
    if (!event.isPrimary || event.button !== 0 || active) return;
    const button = event.target.closest?.(triggerSelector);
    const dock = button?.closest(dockSelector);
    if (!dock) return;
    skipClick = undefined;
    const rect = dock.getBoundingClientRect();
    active = {dock,button,id:event.pointerId,startX:event.clientX,startY:event.clientY,
      left:rect.left,top:rect.top,moved:false};
    try {button.setPointerCapture(event.pointerId);} catch {}
  });
  document.addEventListener('pointermove',event => {
    if (!active || active.id !== event.pointerId) return;
    const dx = event.clientX-active.startX;
    const dy = event.clientY-active.startY;
    if (!active.moved && Math.hypot(dx,dy) < threshold) return;
    active.moved = true;
    active.dock.classList.add('bubble-dragging');
    position = place(active.dock,active.left+dx,active.top+dy);
    if (event.cancelable) event.preventDefault();
  },{passive:false});

  function finish(event) {
    if (!active || active.id !== event.pointerId) return;
    const {dock,button,moved} = active;
    active = undefined;
    dock.classList.remove('bubble-dragging');
    if (!moved) return;
    skipClick = button;
    try {localStorage.setItem(storageKey,JSON.stringify(position));} catch {}
    restore();
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    document.addEventListener(type,finish);
  }
  document.addEventListener('click',event => {
    if (event.detail === 0 || !skipClick || !skipClick.contains(event.target)) return;
    skipClick = undefined;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
  window.addEventListener('resize',restore);
  window.visualViewport?.addEventListener('resize',restore);
  window.visualViewport?.addEventListener('scroll',restore);
  return {restore};
}
