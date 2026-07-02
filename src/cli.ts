import { startGossipNode, type GossipNode } from './node/gossipNode.js';

const NODE_COUNT = Number(process.env.GOSSIP_NODES ?? 10);
const FANOUT = Number(process.env.GOSSIP_FANOUT ?? 2);
const GOSSIP_INTERVAL_MS = Number(process.env.GOSSIP_INTERVAL_MS ?? 300);
const SUSPECT_TIMEOUT_MS = Number(process.env.GOSSIP_SUSPECT_TIMEOUT_MS ?? 2000);
const DEAD_TIMEOUT_MS = Number(process.env.GOSSIP_DEAD_TIMEOUT_MS ?? 5000);

const JOIN_DEMO_AT_MS = 3000;
const LEAVE_DEMO_AT_MS = 6000;
const RUN_FOR_MS = 9000;
const SUMMARY_INTERVAL_MS = 1000;

const FAILURE_DETECTOR = { suspectTimeoutMs: SUSPECT_TIMEOUT_MS, deadTimeoutMs: DEAD_TIMEOUT_MS };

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

async function startCluster(count: number): Promise<GossipNode[]> {
  const first = await spawnNode('node-0');
  const nodes = [first];

  for (let i = 1; i < count; i++) {
    nodes.push(await spawnNode(`node-${i}`, [first.address]));
  }

  return nodes;
}

function printSummary(nodes: GossipNode[]): void {
  for (const node of nodes) {
    const members = Object.values(node.getMembership());
    const alive = members.filter((m) => m.status === 'alive').length;
    const suspected = members.filter((m) => m.status === 'suspected').length;
    const dead = members.filter((m) => m.status === 'dead').length;
    console.log(`${node.id}: knows ${members.length} (alive ${alive}, suspected ${suspected}, dead ${dead})`);
  }
  console.log('---');
}

async function main(): Promise<void> {
  console.log(`starting a ${NODE_COUNT}-node cluster (fanout ${FANOUT}, gossip every ${GOSSIP_INTERVAL_MS}ms)`);
  const nodes = await startCluster(NODE_COUNT);

  const summaryTimer = setInterval(() => printSummary(nodes), SUMMARY_INTERVAL_MS);

  const joinTimer = setTimeout(() => {
    console.log(`>> node-${nodes.length} is joining`);
    spawnNode(`node-${nodes.length}`, [nodes[0].address])
      .then((node) => nodes.push(node))
      .catch((err) => console.error('join demo failed', err));
  }, JOIN_DEMO_AT_MS);

  const leaveTimer = setTimeout(() => {
    const leaving = nodes[Math.floor(nodes.length / 2)];
    console.log(`>> ${leaving.id} is leaving`);
    leaving.stop().catch((err) => console.error('leave demo failed', err));
  }, LEAVE_DEMO_AT_MS);

  setTimeout(() => {
    clearInterval(summaryTimer);
    clearTimeout(joinTimer);
    clearTimeout(leaveTimer);
    printSummary(nodes);
    Promise.all(nodes.map((n) => n.stop().catch(() => {}))).then(() => process.exit(0));
  }, RUN_FOR_MS);
}

process.on('SIGINT', () => {
  console.log('\nshutting down');
  process.exit(0);
});

main();
