# Setup

Everything you need to get GossipNet running from a fresh clone. Should take
well under five minutes.

## Prerequisites

| Tool    | Version   | Notes                                    |
|---------|-----------|------------------------------------------|
| Node.js | ≥ 20 (LTS)| Uses the built-in `node:dgram` UDP module |
| npm     | ≥ 10      | Ships with Node 20                        |

Check what you have:

```bash
node --version   # should print v20.x or newer
npm --version
```

Nothing else is required — no database, no external services, no network access.
Nodes talk to each other over UDP on `127.0.0.1`, so it all runs on one machine.

## Install

```bash
git clone git@github.com:NamanBharsakale/GossipNet.git
cd GossipNet
npm install
```

## Run the demo

From the repository root, run:

```bash
npm install
npm run cluster
```

Do not run `npm start` as the first command: it executes the compiled `dist/cli.js`,
which is created by `npm run build`. During development, `npm run cluster` runs the
TypeScript entry point directly and requires no separate build step.


```bash
npm run cluster
```

This starts a 10-node cluster and opens the live terminal visualiser. Watch for:

1. The membership table filling in as nodes discover each other.
2. An extra node joining after a few seconds.
3. One node getting killed, then going `alive → suspected → dead`.
4. The convergence log reporting how many rounds each event took to reach
   everyone.

Press `Ctrl+C` to stop — it shuts every node down cleanly.

## Configuration

All of it is environment variables, no code changes needed:

| Variable                     | Default | What it does                                   |
|------------------------------|---------|------------------------------------------------|
| `GOSSIP_NODES`               | `10`    | How many nodes to start                        |
| `GOSSIP_FANOUT`              | `2`     | Random peers each node gossips to per round    |
| `GOSSIP_INTERVAL_MS`         | `300`   | Milliseconds between gossip rounds             |
| `GOSSIP_SUSPECT_TIMEOUT_MS`  | `2000`  | No heartbeat for this long → `suspected`       |
| `GOSSIP_DEAD_TIMEOUT_MS`     | `5000`  | No heartbeat for this long → `dead`            |

Example — a faster, smaller cluster that detects failures quickly:

```bash
GOSSIP_NODES=6 GOSSIP_FANOUT=3 GOSSIP_INTERVAL_MS=150 \
GOSSIP_SUSPECT_TIMEOUT_MS=800 GOSSIP_DEAD_TIMEOUT_MS=2000 npm run cluster
```

## Build, test, and start workflow

Use this sequence for normal development:

```bash
npm run typecheck  # Check source and test types without writing files
npm test           # Run unit and integration tests
npm run build      # Compile src/ into dist/
npm start          # Start the compiled demo
```

## Tests

```bash
npm test           # run everything once
npm run test:watch # re-run on change while developing
```

Covers the merge logic, the failure-detector state machine, UDP round-trips, and
two live-cluster integration tests (convergence on join, propagation on failure).

## Type check & build

```bash
npm run typecheck  # tsc --noEmit, no output = clean
npm run build      # compile to dist/
npm start          # run the compiled cluster from dist/cli.js
```

## Troubleshooting

- **`EADDRINUSE` on start** — a previous run didn't exit cleanly and left a UDP
  port bound. Wait a moment and retry, or run with fewer nodes. Nodes bind to
  ephemeral ports (`port: 0`) so this is rare.
- **The visualiser looks garbled** — it uses ANSI escape codes and a full-screen
  redraw; use a normal terminal (not a log file or a non-TTY pipe). Piping the
  output to a file will capture the raw escape codes, which is expected.
- **Nothing converges / all nodes stay isolated** — every non-seed node needs
  the seed's address. The CLI wires this up automatically; if you're calling
  `startGossipNode` yourself, pass the seed via the `seeds` option.
