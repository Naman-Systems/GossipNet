// Unit tests for the alive/suspected/dead state derivation and recovery behavior.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyFailureDetector } from '../src/node/failureDetector.js';
import type { MembershipState } from '../src/node/membershipList.js';

const CONFIG = { suspectTimeoutMs: 1000, deadTimeoutMs: 3000 };
const ADDR = { address: '127.0.0.1', port: 9000 };

function stateAt(lastSeen: number, status: 'alive' | 'suspected' | 'dead' = 'alive'): MembershipState {
  return { peer: { id: 'peer', status, heartbeat: 1, lastSeen, addr: ADDR } };
}

describe('applyFailureDetector', () => {
  it('leaves a recently-updated entry alive', () => {
    const result = applyFailureDetector(stateAt(900), 'self', 1000, CONFIG);
    expect(result.peer.status).toBe('alive');
  });

  it('marks an entry suspected once it crosses the suspect timeout', () => {
    const result = applyFailureDetector(stateAt(0), 'self', 1000, CONFIG);
    expect(result.peer.status).toBe('suspected');
  });

  it('marks an entry dead once it crosses the dead timeout', () => {
    const result = applyFailureDetector(stateAt(0, 'suspected'), 'self', 3000, CONFIG);
    expect(result.peer.status).toBe('dead');
  });

  it('recovers a suspected entry back to alive once lastSeen is refreshed', () => {
    const suspected = applyFailureDetector(stateAt(0), 'self', 1500, CONFIG);
    expect(suspected.peer.status).toBe('suspected');

    const refreshed: MembershipState = { peer: { ...suspected.peer, heartbeat: 2, lastSeen: 1500 } };
    const recovered = applyFailureDetector(refreshed, 'self', 1600, CONFIG);
    expect(recovered.peer.status).toBe('alive');
  });

  it('never marks self as suspected or dead', () => {
    const state: MembershipState = {
      self: { id: 'self', status: 'alive', heartbeat: 1, lastSeen: 0, addr: ADDR },
    };
    const result = applyFailureDetector(state, 'self', 100_000, CONFIG);
    expect(result.self.status).toBe('alive');
  });

  it('does not mutate the input state', () => {
    const original = stateAt(0);
    const snapshot = JSON.parse(JSON.stringify(original));

    applyFailureDetector(original, 'self', 1000, CONFIG);

    expect(original).toEqual(snapshot);
  });

  it('returns the same reference when nothing changed', () => {
    const original = stateAt(900);
    const result = applyFailureDetector(original, 'self', 1000, CONFIG);
    expect(result).toBe(original);
  });

  describe('with fake timers', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('marks a peer dead after the clock advances past both thresholds', () => {
      vi.setSystemTime(0);
      const state = stateAt(Date.now());

      vi.advanceTimersByTime(CONFIG.deadTimeoutMs);

      const result = applyFailureDetector(state, 'self', Date.now(), CONFIG);
      expect(result.peer.status).toBe('dead');
    });
  });
});
