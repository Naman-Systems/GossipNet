/*
 * Convergence measurement.
 *
 * The visualiser counts gossip rounds until a join or death is visible to every
 * other node. This module records and de-duplicates each of those facts.
 */
export type ConvergenceEventKind = 'joined' | 'died';

export interface ConvergenceEvent {
  nodeId: string;
  kind: ConvergenceEventKind;
  firstSeenRound: number;
  convergedAtRound: number;
}

export interface ConvergenceTracker {
  /**
   * Record how many observers currently know about `nodeId` in the given
   * state during `round`. Returns a ConvergenceEvent the first (and only
   * the first) time every observer has caught up -- callers can log that
   * straight to the visualiser without tracking dedupe themselves.
   */
  observe(
    round: number,
    nodeId: string,
    kind: ConvergenceEventKind,
    observersThatKnow: number,
    totalObservers: number,
  ): ConvergenceEvent | undefined;
}

interface PendingEvent {
  firstSeenRound: number;
  convergedAtRound?: number;
}

// Returns one tracker owned by the terminal visualiser.
export function createConvergenceTracker(): ConvergenceTracker {
  const pending = new Map<string, PendingEvent>();

  return {
    observe(round, nodeId, kind, observersThatKnow, totalObservers) {
      if (totalObservers <= 0 || observersThatKnow <= 0) return undefined;

      const key = `${nodeId}:${kind}`;
      let event = pending.get(key);
      if (!event) {
        event = { firstSeenRound: round };
        pending.set(key, event);
      }

      if (event.convergedAtRound === undefined && observersThatKnow >= totalObservers) {
        event.convergedAtRound = round;
        return { nodeId, kind, firstSeenRound: event.firstSeenRound, convergedAtRound: round };
      }

      return undefined;
    },
  };
}
