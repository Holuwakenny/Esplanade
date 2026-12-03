/**
 * Lightweight synchronous multi-click & rapid re-trigger guard.
 * Prevents double-clicks, Enter+Click collisions, and fast tap duplicates.
 */
export class ActionCooldown {
  private lastByKey = new Map<string, number>();

  /**
   * Returns true if the action can proceed (not triggered within `cooldownMs`),
   * and immediately records the trigger timestamp.
   */
  acquire(key: string = "default", cooldownMs: number = 450): boolean {
    const now = Date.now();
    const prev = this.lastByKey.get(key) || 0;
    if (now - prev < cooldownMs) {
      return false;
    }
    this.lastByKey.set(key, now);
    return true;
  }

  release(key: string = "default"): void {
    this.lastByKey.delete(key);
  }
}
