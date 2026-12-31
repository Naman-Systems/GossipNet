// Unit tests for convergence-round measurement and event de-duplication.
import { describe, expect, it } from 'vitest';
import { createConvergenceTracker } from '../src/visualiser/convergenceTracker.js';

describe('createConvergenceTracker', () => {
  it('stays silent until every observer knows', () => {
    const tracker = createConvergenceTracker();

    expect(tracker.observe(1, 'node-7', 'joined', 1, 5)).toBeUndefined();
    expect(tracker.observe(2, 'node-7', 'joined', 3, 5)).toBeUndefined();
  });

  it('fires once when the last observer catches up, reporting rounds since first seen', () => {
    const tracker = createConvergenceTracker();

    tracker.observe(1, 'node-7', 'joined', 1, 5);
    const event = tracker.observe(4, 'node-7', 'joined', 5, 5);

    expect(event).toEqual({ nodeId: 'node-7', kind: 'joined', firstSeenRound: 1, convergedAtRound: 4 });
  });

  it('never fires twice for the same node and kind', () => {
    const tracker = createConvergenceTracker();

    tracker.observe(1, 'node-7', 'joined', 1, 5);
    tracker.observe(2, 'node-7', 'joined', 5, 5);
    const secondCall = tracker.observe(3, 'node-7', 'joined', 5, 5);

    expect(secondCall).toBeUndefined();
  });

  it('tracks joined and died independently for the same node', () => {
    const tracker = createConvergenceTracker();

    tracker.observe(1, 'node-7', 'joined', 3, 3);
    const diedEvent = tracker.observe(10, 'node-7', 'died', 3, 3);

    expect(diedEvent?.kind).toBe('died');
    expect(diedEvent?.firstSeenRound).toBe(10);
  });

  it('ignores rounds where nobody has seen the node yet', () => {
    const tracker = createConvergenceTracker();
    expect(tracker.observe(1, 'node-7', 'joined', 0, 5)).toBeUndefined();
  });
});
