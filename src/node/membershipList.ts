/*
 * Membership state and merge rules.
 *
 * Each node owns an independent view of the cluster. This module keeps that
 * view as a record keyed by node ID and defines the pure operation used to
 * combine two views. A member's heartbeat is the version/freshness key.
 */
export type NodeStatus = 'alive' | 'suspected' | 'dead';

export interface NodeAddress {
  address: string;
  port: number;
}

export interface MemberEntry {
  id: string;
  status: NodeStatus;
  heartbeat: number;
  /** local wall-clock time (ms) this entry was last updated, used by the failure detector */
  lastSeen: number;
  /** where to reach this node -- carried along by gossip so peers can be discovered, not just named */
  addr: NodeAddress;
}

export type MembershipState = Record<string, MemberEntry>;

// Starts a node with no learned cluster members.
export function createEmptyMembership(): MembershipState {
  return {};
}

// Replaces or refreshes the node's own entry, including its heartbeat.
export function withSelf(
  state: MembershipState,
  selfId: string,
  heartbeat: number,
  now: number,
  addr: NodeAddress,
): MembershipState {
  return {
    ...state,
    [selfId]: { id: selfId, status: 'alive', heartbeat, lastSeen: now, addr },
  };
}

/**
 * Merge two membership views into one. For every node id, whichever entry
 * carries the higher heartbeat counter wins outright (status included) --
 * a higher heartbeat is always fresher information. Ties keep the local
 * entry untouched, which is what makes merging idempotent.
 */
export function mergeMembership(
  local: MembershipState,
  incoming: MembershipState,
  now: number = Date.now(),
): MembershipState {
  const merged: MembershipState = { ...local };

  for (const id of Object.keys(incoming)) {
    const theirs = incoming[id];
    const ours = merged[id];

    if (!ours || theirs.heartbeat > ours.heartbeat) {
      merged[id] = {
        id: theirs.id,
        status: theirs.status,
        heartbeat: theirs.heartbeat,
        lastSeen: now,
        addr: theirs.addr,
      };
    }
  }

  return merged;
}

// Converts the record into an array for peer sampling and UI sorting.
export function toEntryList(state: MembershipState): MemberEntry[] {
  return Object.values(state);
}
