// Integration test proving that a newly joined node spreads through the live cluster.
import { afterEach, describe, expect, it } from 'vitest';
import { startGossipNode, type GossipNode, type GossipNodeConfig } from '../src/node/gossipNode.js';

const FAILURE_DETECTOR = { suspectTimeoutMs: 5000, deadTimeoutMs: 15000 };
const GOSSIP_INTERVAL_MS = 30;

async function waitFor(check: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function knowsEveryone(node: GossipNode, ids: string[]): boolean {
  const membership = node.getMembership();
  return ids.every((id) => membership[id] !== undefined && membership[id].status === 'alive');
}

describe('gossip convergence', () => {
  const nodes: GossipNode[] = [];

  afterEach(async () => {
    await Promise.all(nodes.splice(0).map((n) => n.stop()));
  });

  async function spawn(config: Omit<GossipNodeConfig, 'gossipIntervalMs' | 'failureDetector'>) {
    const node = await startGossipNode({
      ...config,
      gossipIntervalMs: GOSSIP_INTERVAL_MS,
      failureDetector: FAILURE_DETECTOR,
    });
    nodes.push(node);
    return node;
  }

  it('spreads a new node join to every node within a bounded number of rounds', async () => {
    const nodeA = await spawn({ id: 'node-a', port: 0, fanout: 2 });
    const nodeB = await spawn({ id: 'node-b', port: 0, fanout: 2, seeds: [nodeA.address] });

    // let A and B settle on each other before C joins
    await waitFor(() => knowsEveryone(nodeA, ['node-a', 'node-b']) && knowsEveryone(nodeB, ['node-a', 'node-b']), 2000);

    const nodeC = await spawn({ id: 'node-c', port: 0, fanout: 2, seeds: [nodeA.address] });

    const allIds = ['node-a', 'node-b', 'node-c'];
    const maxRounds = 10;
    await waitFor(
      () => [nodeA, nodeB, nodeC].every((n) => knowsEveryone(n, allIds)),
      maxRounds * GOSSIP_INTERVAL_MS * 5,
    );

    for (const node of [nodeA, nodeB, nodeC]) {
      expect(knowsEveryone(node, allIds)).toBe(true);
    }
  });
});
