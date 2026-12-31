// Unit and socket tests for gossip-message encoding and real localhost UDP delivery.
import { afterEach, describe, expect, it } from 'vitest';
import {
  createUdpTransport,
  deserializeGossipMessage,
  serializeGossipMessage,
  type GossipMessage,
  type UdpTransport,
} from '../src/transport/udpTransport.js';

describe('serialize/deserialize', () => {
  it('round-trips a gossip message', () => {
    const message: GossipMessage = {
      fromId: 'node-1',
      membership: {
        'node-1': {
          id: 'node-1',
          status: 'alive',
          heartbeat: 3,
          lastSeen: 123,
          addr: { address: '127.0.0.1', port: 9000 },
        },
      },
    };

    const result = deserializeGossipMessage(serializeGossipMessage(message));

    expect(result).toEqual(message);
  });

  it('rejects malformed payloads instead of crashing the caller', () => {
    expect(() => deserializeGossipMessage(Buffer.from('not json'))).toThrow();
    expect(() => deserializeGossipMessage(Buffer.from(JSON.stringify({ nope: true })))).toThrow();
  });
});

describe('udp transport (real sockets on localhost)', () => {
  const transports: UdpTransport[] = [];

  afterEach(async () => {
    await Promise.all(transports.splice(0).map((t) => t.close()));
  });

  it('delivers a message sent from one node to another', async () => {
    const received: GossipMessage[] = [];
    const nodeB = await createUdpTransport(0, (message) => received.push(message));
    transports.push(nodeB);

    const nodeA = await createUdpTransport(0, () => {});
    transports.push(nodeA);

    const message: GossipMessage = {
      fromId: 'node-a',
      membership: {
        'node-a': {
          id: 'node-a',
          status: 'alive',
          heartbeat: 1,
          lastSeen: 0,
          addr: { address: '127.0.0.1', port: 9000 },
        },
      },
    };

    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        if (received.length > 0) {
          clearInterval(check);
          resolve();
        }
      }, 10);
      nodeA.send({ address: '127.0.0.1', port: nodeB.port }, message);
    });

    expect(received[0]).toEqual(message);
  });
});
