# GossipNet

> A small, self-contained simulation of the [gossip protocol](https://en.wikipedia.org/wiki/Gossip_protocol)
> for node discovery and failure detection — with a live terminal visualiser so
> you can watch a cluster converge in real time.

Each node periodically shares what it knows about the cluster with a couple of
random peers. Over a few rounds the whole cluster converges on the same view:
new nodes get discovered without any central registry, and failed nodes get
marked suspected then dead once their heartbeats go stale. Nodes are in-process
actors talking over real UDP on localhost.

Built in TypeScript on Node. No database, no external services — clone, install,
run.

## Features

- **Eventually-consistent membership** via a pure, exhaustively-tested merge
  function (higher heartbeat wins).
- **Automatic node discovery** — new nodes bootstrap off a seed and word spreads
  by gossip; no central registry.
- **SWIM-style failure detection** — `alive → suspected → dead`, decentralised,
  with recovery if a node comes back before the dead threshold.
- **Convergence tracking** — reports how many rounds it took for a join or a
  death to reach every node (stays ~log N for a good fanout).
- **Live terminal visualiser** — redraws the membership table and event log a
  few times a second using raw ANSI, no TUI dependency.
- **Fully configurable** — cluster size, fanout, gossip interval, and failure
  thresholds are all environment variables.

## Quick start

```bash
npm install
npm run cluster     # 10-node cluster with the live visualiser
```

After a few seconds an extra node joins, then one node is killed — watch it go
`alive → suspected → dead` while the convergence log reports how many rounds each
piece of news took to reach everyone:

```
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

Press `Ctrl+C` to stop. Everything is tunable through env vars:

```bash
GOSSIP_NODES=6 GOSSIP_FANOUT=3 GOSSIP_INTERVAL_MS=200 \
GOSSIP_SUSPECT_TIMEOUT_MS=1500 GOSSIP_DEAD_TIMEOUT_MS=3500 npm run cluster
```

Full install, config, and troubleshooting details are in **[SETUP.md](SETUP.md)**.

```bash
npm test        # run the test suite
npm run build   # compile to dist/
```

## How it works

### Membership state

Every node keeps a membership list — one entry per node it knows about:

```
id          who this is
status      alive | suspected | dead
heartbeat   monotonic counter, bumped by the node itself each round
lastSeen    local time we last got a fresher update for this node
addr        where to actually reach it (so peers can be discovered, not just named)
```

That whole list is what gets gossiped around.

### A gossip round

```
        ┌────────────────────────────────────────────┐
        │  every GOSSIP_INTERVAL ms, each node does:  │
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

New nodes bootstrap by sending their view to a known **seed** address on
startup. The seed merges it and replies once with its own (wider) view, so a
fresh node learns the whole cluster in a single round trip instead of waiting to
be picked at random.

### The merge rule

This is the one function everything depends on, and it's kept pure so it can be
tested exhaustively. For each node id, whichever entry carries the **higher
heartbeat counter wins** — a higher heartbeat is always fresher information.

```
   local view                incoming view              merged
 ┌─────────────┐           ┌─────────────┐          ┌─────────────┐
 │ node-1  hb 5│           │ node-1  hb 7│  ──────►  │ node-1  hb 7│  (theirs newer)
 │ node-2  hb 9│     +     │ node-2  hb 4│  ──────►  │ node-2  hb 9│  (ours newer)
 │ node-3  hb 2│           │ node-4  hb 1│  ──────►  │ node-3  hb 2│  (only we had it)
 └─────────────┘           └─────────────┘           │ node-4  hb 1│  (only they had it)
                                                      └─────────────┘
```

Because it's "higher heartbeat wins", the merge is:

- **lossless** — no id is ever dropped,
- **commutative** — order of exchange doesn't matter,
- **idempotent** — merging the same state twice changes nothing.

Those three properties are what make gossip eventually consistent.

### Failure detection

Failure detection is decentralised — it's re-derived on every round purely from
how long ago each entry was last refreshed. No single node is responsible for
declaring another dead; each one ages its peers out independently.

```
                 fresh heartbeat arrives
                 (lastSeen refreshed)
        ┌──────────────────────────────────────┐
        │                                       │
        ▼                                       │
   ┌─────────┐   no update for      ┌───────────┴──┐   no update for   ┌────────┐
   │  ALIVE  │ ── suspectTimeout ──►│  SUSPECTED   │ ── deadTimeout ──►│  DEAD  │
   └─────────┘                      └──────────────┘                   └────────┘
        ▲                                   │
        └───── fresh heartbeat before ──────┘
               the dead threshold
               (recovery)
```

A node that briefly looks slow can recover: if a fresher heartbeat lands before
the dead threshold, its `lastSeen` is refreshed and the next sweep sees it as
alive again.

### Convergence tracking

The visualiser tracks how many gossip rounds it takes for a new fact (a join or
a death) to reach **every** node, and prints it:

```
node-7 joined, known by all after 2 rounds
node-5 died, known by all after 1 rounds
```

For a well-tuned fanout this stays around log(N) rounds even as the cluster
grows — which is the whole point of gossip.

## Project layout

```
src/
├── node/
│   ├── membershipList.ts     # state + the pure merge function
│   ├── failureDetector.ts    # alive → suspected → dead, derived from heartbeat age
│   └── gossipNode.ts         # the gossip loop: merge + failure detection + transport
├── transport/
│   └── udpTransport.ts       # send/receive gossip over UDP (dgram)
├── visualiser/
│   ├── convergenceTracker.ts # "known by all after N rounds" bookkeeping
│   └── termVisualiser.ts     # live terminal redraws
└── cli.ts                    # spins up a cluster + runs the join/leave demo

tests/                        # merge, failure detector, transport, convergence, failure propagation
```

## Notes & trade-offs

- **Full state, not deltas.** Each round sends the whole membership list. For a
  10-node cluster that's simpler and obviously correct. Sending only changed
  entries (delta gossip) scales better but adds bookkeeping that isn't the point
  here — noted as a possible improvement.
- **UDP on purpose.** Gossip is designed for unreliable, fire-and-forget
  transport. Using TCP would add connection management for no benefit and defeat
  the point. A dropped packet just means the info arrives on the next round.
- **Raw ANSI for the visualiser** rather than a TUI library — it's not complex
  enough to justify the dependency.
```
