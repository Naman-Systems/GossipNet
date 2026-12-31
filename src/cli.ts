/*
 * Application entry point.
 *
 * This file starts the demo cluster, schedules the join and leave demonstrations,
 * and handles Ctrl+C shutdown. It is the best place to start when learning how
 * the project executes from top to bottom.
 */
import { startGossipNode, type GossipNode } from './node/gossipNode.js';
import { startVisualiser } from './visualiser/termVisualiser.js';

const NODE_COUNT = Number(process.env.GOSSIP_NODES ?? 10);
const FANOUT = Number(process.env.GOSSIP_FANOUT ?? 2);
const GOSSIP_INTERVAL_MS = Number(process.env.GOSSIP_INTERVAL_MS ?? 300);
const SUSPECT_TIMEOUT_MS = Number(process.env.GOSSIP_SUSPECT_TIMEOUT_MS ?? 2000);
const DEAD_TIMEOUT_MS = Number(process.env.GOSSIP_DEAD_TIMEOUT_MS ?? 5000);

const JOIN_DEMO_AT_MS = 3000;
const LEAVE_DEMO_AT_MS = 6000;

const FAILURE_DETECTOR = { suspectTimeoutMs: SUSPECT_TIMEOUT_MS, deadTimeoutMs: DEAD_TIMEOUT_MS };

// Wraps the shared node configuration. Passing seeds makes this a joining node.
async function spawnNode(id: string, seeds?: GossipNode['address'][]): Promise<GossipNode> {
  return startGossipNode({
    id,
    port: 0,
    fanout: FANOUT,
    gossipIntervalMs: GOSSIP_INTERVAL_MS,
    failureDetector: FAILURE_DETECTOR,
    seeds,
  });
}

// Creates the initial cluster. The first node is the seed for all later nodes.
async function startCluster(count: number): Promise<GossipNode[]> {
  const first = await spawnNode('node-0');
  const nodes = [first];

  for (let i = 1; i < count; i++) {
    nodes.push(await spawnNode(`node-${i}`, [first.address]));
  }

  return nodes;
}

// Runs the complete demo: initial cluster, live UI, joining node, leaving node.
async function main(): Promise<void> {
  const nodes = await startCluster(NODE_COUNT);
  const visualiser = startVisualiser({ nodes, gossipIntervalMs: GOSSIP_INTERVAL_MS });

  setTimeout(() => {
    spawnNode(`node-${nodes.length}`, [nodes[0].address])
      .then((node) => nodes.push(node))
      .catch((err) => console.error('join demo failed', err));
  }, JOIN_DEMO_AT_MS);

  setTimeout(() => {
    const leaving = nodes[Math.floor(nodes.length / 2)];
    leaving.stop().catch((err) => console.error('leave demo failed', err));
  }, LEAVE_DEMO_AT_MS);

  process.on('SIGINT', () => {
    visualiser.stop();
    Promise.all(nodes.map((n) => n.stop().catch(() => {}))).then(() => {
      console.log('\nshut down cleanly');
      process.exit(0);
    });
  });
}

main();
