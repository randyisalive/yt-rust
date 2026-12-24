// Global single-slot coordinator so at most ONE video card plays a hover preview at a time,
// and scrolling immediately cancels previews so WebKit stays locked at 120fps.

type Listener = (activeId: string | null) => void;

let currentPreviewId: string | null = null;
const listeners = new Set<Listener>();
let scrollBound = false;

function emit() {
  for (const listener of listeners) {
    listener(currentPreviewId);
  }
}

function bindGlobalCancelListeners() {
  if (scrollBound || typeof window === "undefined") return;
  scrollBound = true;
  const cancel = () => {
    if (currentPreviewId !== null) {
      currentPreviewId = null;
      emit();
    }
  };
  window.addEventListener("scroll", cancel, { capture: true, passive: true });
  window.addEventListener("blur", cancel);
}

export function canHoverPreview(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export function setActiveHoverPreview(id: string | null) {
  bindGlobalCancelListeners();
  if (currentPreviewId === id) return;
  currentPreviewId = id;
  emit();
}

export function subscribeHoverPreview(listener: Listener): () => void {
  bindGlobalCancelListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
