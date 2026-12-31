/*
 * Local failure detector.
 *
 * This module derives alive/suspected/dead status from wall-clock age. It does
 * not contact peers directly or declare failure in a centralized location.
 */
import type { MembershipState, NodeStatus } from './membershipList.js';

export interface FailureDetectorConfig {
  /** no update for at least this long (ms) -> suspected */
  suspectTimeoutMs: number;
  /** no update for at least this long (ms) -> dead */
  deadTimeoutMs: number;
}

/**
 * Re-derive alive/suspected/dead purely from how long ago each entry was
 * last updated. Recovery falls out for free: a fresh heartbeat resets
 * lastSeen (via mergeMembership), so the next sweep sees a small age and
 * reports 'alive' again, even for an entry that was 'suspected'.
 */
export function applyFailureDetector(
  state: MembershipState,
  selfId: string,
  now: number,
  config: FailureDetectorConfig,
): MembershipState {
  // Copy-on-write: keep the original reference when no status has changed.
  let next: MembershipState = state;

  for (const member of Object.values(state)) {
    if (member.id === selfId) continue;

    const age = now - member.lastSeen;
    const status: NodeStatus =
      age >= config.deadTimeoutMs
        ? 'dead'
        : age >= config.suspectTimeoutMs
          ? 'suspected'
          : 'alive';

    if (status !== member.status) {
      if (next === state) next = { ...state };
      next[member.id] = { ...member, status };
    }
  }

  return next;
}
