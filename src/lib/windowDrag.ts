import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "./ipc";

const INTERACTIVE_SELECTOR =
  "button, a, input, textarea, select, form, label, [role='button'], [role='combobox'], [role='menuitem'], [role='option'], [role='listbox'], .MuiButtonBase-root, .MuiInputBase-root, .MuiSelect-root, .MuiMenu-root, .MuiPopover-root, .MuiChip-root, .account-pill, .search-container, .suggestions-dropdown";

/**
 * Starts native OS window dragging on left mouse-down over non-interactive header areas.
 * Reliable on macOS WKWebView where CSS `-webkit-app-region: drag` is unsupported.
 */
export function handleWindowDragMouseDown(event: React.MouseEvent<HTMLElement>): void {
  if (!isTauriRuntime()) return;
  if (event.button !== 0) return;

  const target = event.target as HTMLElement | null;
  if (target?.closest(INTERACTIVE_SELECTOR)) return;

  void getCurrentWindow().startDragging().catch(() => {});
}

/**
 * Standard macOS titlebar double-click toggles maximize/zoom.
 */
export function handleWindowDragDoubleClick(event: React.MouseEvent<HTMLElement>): void {
  if (!isTauriRuntime()) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest(INTERACTIVE_SELECTOR)) return;

  void getCurrentWindow().toggleMaximize().catch(() => {});
}
