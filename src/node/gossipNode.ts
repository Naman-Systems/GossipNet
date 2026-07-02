import { createUdpTransport } from '../transport/udpTransport.js';
import { applyFailureDetector, type FailureDetectorConfig } from './failureDetector.js';
import {
  createEmptyMembership,
  mergeMembership,
  toEntryList,
  withSelf,
  type MemberEntry,
  type MembershipState,
  type NodeAddress,
} from './membershipList.js';

export interface GossipNodeConfig {
  id: string;
  port: number;
  host?: string;
  /** how many random peers to gossip with per round */
  fanout: number;
  gossipIntervalMs: number;
  failureDetector: FailureDetectorConfig;
  /** addresses of existing cluster members to announce ourselves to on startup */
  seeds?: NodeAddress[];
}

export interface GossipNode {
  id: string;
  address: NodeAddress;
  getMembership(): MembershipState;
  stop(): Promise<void>;
}

function pickRandomPeers(state: MembershipState, selfId: string, count: number): MemberEntry[] {
  const candidates = toEntryList(state).filter((m) => m.id !== selfId && m.status !== 'dead');

  const chosen: MemberEntry[] = [];
  const pool = [...candidates];
  while (chosen.length < count && pool.length > 0) {
    const index = Math.floor(Math.random() * pool.length);
    chosen.push(pool.splice(index, 1)[0]);
  }
  return chosen;
}

export async function startGossipNode(config: GossipNodeConfig): Promise<GossipNode> {
  const host = config.host ?? '127.0.0.1';
  let heartbeat = 0;
  let membership: MembershipState = createEmptyMembership();

  const transport = await createUdpTransport(config.port, (message, from) => {
    membership = mergeMembership(membership, message.membership, Date.now());

    // reply once so a brand-new node learns the wider cluster in a single
    // round trip instead of waiting to be picked at random -- the isReply
    // flag stops this from turning into an endless back-and-forth
    if (!message.isReply) {
      transport.send(from, { fromId: config.id, membership, isReply: true });
    }
  });

  const selfAddr: NodeAddress = { address: host, port: transport.port };
  membership = withSelf(membership, config.id, heartbeat, Date.now(), selfAddr);

  for (const seed of config.seeds ?? []) {
    transport.send(seed, { fromId: config.id, membership });
  }

  const gossipTimer = setInterval(() => {
    heartbeat += 1;
    const now = Date.now();
    membership = withSelf(membership, config.id, heartbeat, now, selfAddr);
    membership = applyFailureDetector(membership, config.id, now, config.failureDetector);

    for (const peer of pickRandomPeers(membership, config.id, config.fanout)) {
      transport.send(peer.addr, { fromId: config.id, membership });
    }
  }, config.gossipIntervalMs);

  return {
    id: config.id,
    address: selfAddr,
    getMembership: () => membership,
    async stop() {
      clearInterval(gossipTimer);
      await transport.close();
    },
  };
}
