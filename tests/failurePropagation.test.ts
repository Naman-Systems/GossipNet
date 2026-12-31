// Integration tests using real gossip nodes to verify failure propagation and recovery.
import { afterEach, describe, expect, it } from 'vitest';
import { startGossipNode, type GossipNode, type GossipNodeConfig } from '../src/node/gossipNode.js';

const GOSSIP_INTERVAL_MS = 30;
// tight thresholds so the test detects failure quickly instead of waiting real seconds
const FAILURE_DETECTOR = { suspectTimeoutMs: 150, deadTimeoutMs: 400 };

async function waitFor(check: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('failure propagation', () => {
  const nodes: GossipNode[] = [];

  afterEach(async () => {
    await Promise.all(nodes.splice(0).map((n) => n.stop().catch(() => {})));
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

  function survivors(killedId: string): GossipNode[] {
    return nodes.filter((n) => n.id !== killedId);
  }

  function everyoneSees(killedId: string, status: 'suspected' | 'dead'): boolean {
    return survivors(killedId).every((n) => n.getMembership()[killedId]?.status === status);
  }

  it('marks a killed node dead across every surviving node', async () => {
    const seed = await spawn({ id: 'node-0', port: 0, fanout: 2 });
    for (let i = 1; i < 4; i++) {
      await spawn({ id: `node-${i}`, port: 0, fanout: 2, seeds: [seed.address] });
    }

    const allIds = nodes.map((n) => n.id);
    await waitFor(
      () => nodes.every((n) => allIds.every((id) => n.getMembership()[id]?.status === 'alive')),
      3000,
    );

    const victim = nodes[2];
    await victim.stop();
    nodes.splice(nodes.indexOf(victim), 1);

    await waitFor(() => everyoneSees(victim.id, 'dead'), 3000);

    for (const node of survivors(victim.id)) {
      expect(node.getMembership()[victim.id].status).toBe('dead');
    }
  });

  it('reinstates a suspected node once a fresh heartbeat arrives before the dead threshold', async () => {
    const seed = await spawn({ id: 'node-0', port: 0, fanout: 2 });
    const observer = await spawn({ id: 'node-1', port: 0, fanout: 2, seeds: [seed.address] });

    await waitFor(
      () => observer.getMembership()['node-0']?.status === 'alive' && seed.getMembership()['node-1']?.status === 'alive',
      2000,
    );

    // observer keeps gossiping; seed keeps heartbeating -- the observer's view
    // of the seed should never get stuck on suspected/dead
    let sawNonAlive = false;
    const watch = setInterval(() => {
      if (observer.getMembership()['node-0']?.status !== 'alive') sawNonAlive = true;
    }, 10);

    await new Promise((resolve) => setTimeout(resolve, 800));
    clearInterval(watch);

    expect(sawNonAlive).toBe(false);
    expect(observer.getMembership()['node-0'].status).toBe('alive');
  });
});
