# GossipNet

![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Transport](https://img.shields.io/badge/Transport-UDP%20(dgram)-005571)
![TUI](https://img.shields.io/badge/Visualiser-Raw%20ANSI-black)

> A small, self-contained simulation of the [gossip protocol](https://en.wikipedia.org/wiki/Gossip_protocol) for node discovery and failure detection — with a live terminal visualiser so you can watch a cluster converge in real time.

Each node periodically shares what it knows about the cluster with a few random peers over **real UDP on localhost**. Over a handful of rounds, the entire cluster converges on the same view: new nodes are discovered without a central registry, and failed nodes transition from `alive → suspected → dead` once their heartbeats go stale.

No databases, no Docker, no external services — just clone, install, and run.

---

## Table of Contents

- [Features](#features)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [How It Works](#how-it-works)
  - [Membership State](#membership-state)
  - [A Gossip Round](#a-gossip-round)
  - [The Merge Rule](#the-merge-rule)
  - [Failure Detection](#failure-detection)
  - [Convergence Tracking](#convergence-tracking)
- [Project Layout](#project-layout)
- [Design Notes & Trade-offs](#design-notes--trade-offs)

---

## Features

- **Eventually-consistent membership** — Powered by a pure, exhaustively tested merge function (*higher heartbeat wins*).
- **Automatic node discovery** — New nodes bootstrap off a seed node and spread across the cluster via gossip; no central registry required.
- **SWIM-style failure detection** — Decentralised `alive → suspected → dead` lifecycle with automatic recovery if a node reports back before the dead threshold.
- **Convergence tracking** — Measures and logs how many rounds it takes for a join or death to reach every node (stays ~$\log N$ with a good fanout).
- **Live terminal visualiser** — Redraws the membership table and event log several times a second using raw ANSI escape codes (zero TUI dependencies).
- **Fully configurable** — Cluster size, fanout, gossip interval, and failure thresholds are all tunable via environment variables.

---
## Start here

New to the project? Read and use the code in this order:

1. Run `npm install` to install the development tools.
2. Run `npm run cluster` to start the demo and see the full runtime behavior.
3. Read [src/cli.ts](src/cli.ts) to see how the cluster and demo are assembled.
4. Read [src/node/gossipNode.ts](src/node/gossipNode.ts) to follow one gossip round.
5. Read [src/node/membershipList.ts](src/node/membershipList.ts) to understand information merging.
6. Read [src/node/failureDetector.ts](src/node/failureDetector.ts) for status transitions.
7. Read [src/transport/udpTransport.ts](src/transport/udpTransport.ts) for network encoding and delivery.
8. Read [src/visualiser/termVisualiser.ts](src/visualiser/termVisualiser.ts) and [src/visualiser/convergenceTracker.ts](src/visualiser/convergenceTracker.ts) for display and measurements.
9. Run `npm test` to verify behavior and `npm run build` to compile `src` into `dist`.
## Quick Start

```bash
npm install
npm run cluster     # Starts a 10-node cluster with the live visualiser
```

After a few seconds, an extra node joins and another is killed — watch the status transition (`alive → suspected → dead`) while the convergence log tracks propagation time:

```text
GossipNet -- round ~34 (view: node-0)

node id       status      heartbeat  last seen
node-0        alive       34         11:03:46 PM
node-5        dead        19         11:03:41 PM
node-9        alive       33         11:03:46 PM
...

convergence events:
  node-8 joined, known by all after 2 rounds
  node-10 joined, known by all after 1 rounds
  node-5 died, known by all after 1 rounds
```

Press `Ctrl+C` to stop.

### Useful Scripts

```bash
npm test        # Run the test suite
npm run build   # Compile TypeScript to dist/
```

> Full install, configuration, and troubleshooting details are available in **[SETUP.md](SETUP.md)**.

---

## Configuration

Tune the simulation on the fly using environment variables:

```bash
GOSSIP_NODES=6 \
GOSSIP_FANOUT=3 \
GOSSIP_INTERVAL_MS=200 \
GOSSIP_SUSPECT_TIMEOUT_MS=1500 \
GOSSIP_DEAD_TIMEOUT_MS=3500 \
npm run cluster
```

| Environment Variable | Purpose |
| :--- | :--- |
| `GOSSIP_NODES` | Total number of nodes in the cluster |
| `GOSSIP_FANOUT` | Number of random peers (`K`) contacted per round |
| `GOSSIP_INTERVAL_MS` | Time between gossip rounds (ms) |
| `GOSSIP_SUSPECT_TIMEOUT_MS` | Idle time before marking an `alive` node `suspected` (ms) |
| `GOSSIP_DEAD_TIMEOUT_MS` | Idle time before marking a `suspected` node `dead` (ms) |

---

## How It Works

### Membership State

Every node maintains a local membership list with one entry per known peer. This entire list is what gets exchanged during gossip:

| Field | Description |
| :--- | :--- |
| `id` | Unique node identifier |
| `status` | `alive` \| `suspected` \| `dead` |
| `heartbeat` | Monotonic counter incremented by the node itself each round |
| `lastSeen` | Local timestamp of the last fresher update received for this node |
| `addr` | Reachable UDP address (so peers can be discovered, not just named) |

### A Gossip Round

```text
        ┌────────────────────────────────────────────┐
        │  every GOSSIP_INTERVAL ms, each node does: │
        └────────────────────────────────────────────┘
                             │
             1. bump my own heartbeat counter
                             │
             2. run the failure detector over my view
                (age out anyone whose heartbeat went stale)
                             │
             3. pick K random peers (K = fanout)
                             │
                 ┌───────────┴───────────┐
                 ▼           ▼           ▼
              peer A      peer B      (send full
             ◄─merge─►   ◄─merge─►     membership)
```

New nodes bootstrap by sending their view to a known **seed** address on startup. The seed merges it and replies once with its own wider view, allowing the fresh node to learn about the cluster in a single round trip instead of waiting to be picked randomly.

### The Merge Rule

The merge function is kept pure so it can be tested exhaustively. For each node ID, whichever entry carries the **higher heartbeat counter wins** — a higher heartbeat always represents fresher information.

```text
   local view                incoming view              merged
 ┌─────────────┐           ┌─────────────┐          ┌─────────────┐
 │ node-1  hb 5│           │ node-1  hb 7│  ──────► │ node-1  hb 7│  (theirs newer)
 │ node-2  hb 9│     +     │ node-2  hb 4│  ──────► │ node-2  hb 9│  (ours newer)
 │ node-3  hb 2│           │ node-4  hb 1│  ──────► │ node-3  hb 2│  (only we had it)
 └─────────────┘           └─────────────┘          │ node-4  hb 1│  (only they had it)
                                                    └─────────────┘
```

Because it relies solely on `higher heartbeat wins`, the merge is:
- **Lossless** — No node ID is ever dropped.
- **Commutative** — Exchange order does not matter.
- **Idempotent** — Merging the same state twice produces no change.

These three properties guarantee **eventual consistency** across the cluster.

### Failure Detection

Failure detection is fully decentralised and re-derived every round strictly from how long ago each entry was refreshed. Every node ages out its peers independently:

```text
                 fresh heartbeat arrives
                 (lastSeen refreshed)
        ┌──────────────────────────────────────┐
        │                                      │
        ▼                                      │
   ┌─────────┐   no update for      ┌──────────┴───┐   no update for   ┌────────┐
   │  ALIVE  │ ── suspectTimeout ──►│  SUSPECTED   │ ── deadTimeout ──►│  DEAD  │
   └─────────┘                      └──────────────┘                   └────────┘
        ▲                                   │
        └───── fresh heartbeat before ──────┘
               the dead threshold
               (recovery)
```

If a temporarily slow node sends a fresh heartbeat before hitting the dead threshold, its `lastSeen` timestamp refreshes and the next sweep marks it `alive` again.

### Convergence Tracking

The visualiser tracks how many gossip rounds it takes for any new fact (a join or a death) to reach **every** node in the cluster:

```text
node-7 joined, known by all after 2 rounds
node-5 died, known by all after 1 rounds
```

With a well-tuned fanout, convergence scales around $O(\log N)$ rounds even as the cluster grows.

---

## Project Layout

```text
├── src/
│   ├── node/
│   │   ├── membershipList.ts     # Membership state + pure merge function
│   │   ├── failureDetector.ts    # alive → suspected → dead based on heartbeat age
│   │   └── gossipNode.ts         # Main gossip loop: merge + failure detection + transport
│   ├── transport/
│   │   └── udpTransport.ts       # Send/receive gossip messages over UDP (dgram)
│   ├── visualiser/
│   │   ├── convergenceTracker.ts # "known by all after N rounds" bookkeeping
│   │   └── termVisualiser.ts     # Raw ANSI live terminal redraws
│   └── cli.ts                    # Cluster bootstrap + automated join/leave demo
└── tests/                        # Merge, failure detector, transport, convergence, propagation
```

---

## Design Notes & Trade-offs

- **Full state, not deltas:** Each round transmits the complete membership list. For a 10-node cluster this keeps the implementation simple and verifiably correct. Delta gossip (sending only changed entries) scales better for massive clusters and is a natural next improvement.
- **UDP on purpose:** Gossip protocols are built for unreliable, fire-and-forget transport. Using TCP would add connection overhead without meaningful benefit — a dropped UDP packet simply gets picked up on the next round.
- **Raw ANSI visualiser:** Rendering directly with ANSI escape sequences avoids pulling in a heavy TUI dependency for a focused table and log view.