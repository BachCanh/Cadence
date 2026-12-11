import { useEffect } from 'react';

export interface UseKeyboardShortcutsOptions {
  onFocusQuickAdd: () => void;
  onFocusSearch: () => void;
  onMoveSelection: (direction: 'up' | 'down') => void;
  onToggleSelectedTimer: () => void;
  onOpenSelectedFocus: () => void;
  onToggleShortcutsHelp?: () => void;
  onEscape: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') {
    return true;
  }
  if (target.closest('[role="button"], [role="switch"], [contenteditable="true"]')) {
    return true;
  }
  return target.isContentEditable;
}

export function useKeyboardShortcuts(options: UseKeyboardShortcutsOptions): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        options.onEscape();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        options.onFocusQuickAdd();
      } else if (e.key === '/') {
        e.preventDefault();
        options.onFocusSearch();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        options.onMoveSelection('up');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        options.onMoveSelection('down');
      } else if (e.key === ' ') {
        e.preventDefault();
        options.onToggleSelectedTimer();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        options.onOpenSelectedFocus();
      } else if (e.key === '?') {
        e.preventDefault();
        options.onToggleShortcutsHelp?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [options]);
}
