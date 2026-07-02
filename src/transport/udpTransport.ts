import dgram from 'node:dgram';
import type { MembershipState } from '../node/membershipList.js';

export interface GossipMessage {
  fromId: string;
  membership: MembershipState;
  /** true if this message is a direct reply to someone's gossip push, not a scheduled round */
  isReply?: boolean;
}

export interface RemoteAddress {
  address: string;
  port: number;
}

export function serializeGossipMessage(message: GossipMessage): Buffer {
  return Buffer.from(JSON.stringify(message), 'utf8');
}

export function deserializeGossipMessage(data: Buffer): GossipMessage {
  const parsed: unknown = JSON.parse(data.toString('utf8'));

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof (parsed as GossipMessage).fromId !== 'string' ||
    typeof (parsed as GossipMessage).membership !== 'object'
  ) {
    throw new Error('malformed gossip message');
  }

  return parsed as GossipMessage;
}

export type GossipMessageHandler = (message: GossipMessage, from: RemoteAddress) => void;

export interface UdpTransport {
  port: number;
  send(target: RemoteAddress, message: GossipMessage): void;
  close(): Promise<void>;
}

export function createUdpTransport(port: number, onMessage: GossipMessageHandler): Promise<UdpTransport> {
  const socket = dgram.createSocket('udp4');

  socket.on('message', (data, rinfo) => {
    try {
      const message = deserializeGossipMessage(data);
      onMessage(message, { address: rinfo.address, port: rinfo.port });
    } catch {
      // gossip rides on unreliable transport -- drop a bad packet, don't crash the node
    }
  });

  return new Promise((resolve, reject) => {
    socket.once('error', reject);

    socket.bind(port, () => {
      socket.removeListener('error', reject);
      const boundPort = socket.address().port;

      resolve({
        port: boundPort,
        send(target, message) {
          const data = serializeGossipMessage(message);
          socket.send(data, target.port, target.address);
        },
        close() {
          return new Promise((res) => socket.close(() => res()));
        },
      });
    });
  });
}
