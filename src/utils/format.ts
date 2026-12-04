/**
 * Formats `previous_logged_sec` per Spec Patch v1.1:
 * - <= 0 => null
 * - < 3600s => "Đã làm Xm trước đó" (minimum 1m when > 0)
 * - >= 3600s => "Đã làm Xh Ym trước đó"
 */
export function formatPreviousLogged(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }

  if (seconds < 3600) {
    const minutes = Math.max(1, Math.floor(seconds / 60));
    return `Đã làm ${minutes}m trước đó`;
  }

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `Đã làm ${hours}h ${minutes}m trước đó`;
}

/**
 * Computes a fractional index between `prev` and `next` for Drag & Drop ordering.
 */
export function getMidSortOrder(
  prev?: number | null,
  next?: number | null,
): number {
  if (prev == null && next == null) {
    return 1000;
  }
  if (prev == null && next != null) {
    return next - 1000;
  }
  if (prev != null && next == null) {
    return prev + 1000;
  }
  return ((prev as number) + (next as number)) / 2;
}
