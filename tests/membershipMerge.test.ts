// Unit tests for the membership merge: higher heartbeats win and merges stay lossless.
import { describe, expect, it } from 'vitest';
import {
  createEmptyMembership,
  mergeMembership,
  type MembershipState,
} from '../src/node/membershipList.js';

const ADDR = { address: '127.0.0.1', port: 9000 };

function entry(id: string, heartbeat: number, status: 'alive' | 'suspected' | 'dead' = 'alive') {
  return { id, status, heartbeat, lastSeen: 0, addr: ADDR };
}

describe('mergeMembership', () => {
  it('keeps entries that only exist on one side', () => {
    const local: MembershipState = { a: entry('a', 1) };
    const incoming: MembershipState = { b: entry('b', 1) };

    const merged = mergeMembership(local, incoming, 100);

    expect(merged.a).toEqual(entry('a', 1));
    expect(merged.b).toEqual({ id: 'b', status: 'alive', heartbeat: 1, lastSeen: 100, addr: ADDR });
  });

  it('picks the entry with the higher heartbeat counter, address included', () => {
    const local: MembershipState = { a: entry('a', 3) };
    const otherAddr = { address: '10.0.0.5', port: 7000 };
    const incoming: MembershipState = {
      a: { id: 'a', status: 'suspected', heartbeat: 5, lastSeen: 0, addr: otherAddr },
    };

    const merged = mergeMembership(local, incoming, 100);

    expect(merged.a).toEqual({ id: 'a', status: 'suspected', heartbeat: 5, lastSeen: 100, addr: otherAddr });
  });

  it('keeps the local entry when the incoming heartbeat is lower', () => {
    const local: MembershipState = { a: entry('a', 5, 'alive') };
    const incoming: MembershipState = { a: entry('a', 2, 'dead') };

    const merged = mergeMembership(local, incoming, 100);

    expect(merged.a).toEqual(entry('a', 5, 'alive'));
  });

  it('keeps the local entry untouched on a heartbeat tie', () => {
    const local: MembershipState = {
      a: { id: 'a', status: 'alive', heartbeat: 5, lastSeen: 42, addr: ADDR },
    };
    const incoming: MembershipState = { a: entry('a', 5, 'alive') };

    const merged = mergeMembership(local, incoming, 999);

    expect(merged.a).toEqual({ id: 'a', status: 'alive', heartbeat: 5, lastSeen: 42, addr: ADDR });
  });

  it('loses no information across a merge', () => {
    const local: MembershipState = { a: entry('a', 1), b: entry('b', 4) };
    const incoming: MembershipState = { b: entry('b', 2), c: entry('c', 1) };

    const merged = mergeMembership(local, incoming, 100);

    expect(Object.keys(merged).sort()).toEqual(['a', 'b', 'c']);
    expect(merged.b.heartbeat).toBe(4); // local was fresher, kept
  });

  it('is idempotent: merging the same state twice changes nothing', () => {
    const local: MembershipState = { a: entry('a', 1), b: entry('b', 4, 'suspected') };

    const once = mergeMembership(local, local, 100);
    const twice = mergeMembership(once, local, 200);

    expect(twice).toEqual(once);
  });

  it('merging an empty incoming state returns the local state unchanged', () => {
    const local: MembershipState = { a: entry('a', 1) };

    const merged = mergeMembership(local, createEmptyMembership(), 100);

    expect(merged).toEqual(local);
  });
});
