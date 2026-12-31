/*
 * Terminal presentation layer.
 *
 * This file reads node membership snapshots and redraws the terminal with ANSI
 * escape sequences. It does not participate in gossip or membership decisions.
 */
import type { GossipNode } from '../node/gossipNode.js';
import { createConvergenceTracker } from './convergenceTracker.js';

const DEFAULT_REDRAW_INTERVAL_MS = 250;
const MAX_EVENT_LOG_LINES = 6;

export interface VisualiserOptions {
  nodes: GossipNode[];
  gossipIntervalMs: number;
  redrawIntervalMs?: number;
}

export interface Visualiser {
  stop(): void;
}

const CLEAR_SCREEN = '\x1b[2J\x1b[H';

export function startVisualiser(options: VisualiserOptions): Visualiser {
  const { nodes, gossipIntervalMs } = options;
  const redrawIntervalMs = options.redrawIntervalMs ?? DEFAULT_REDRAW_INTERVAL_MS;
  const tracker = createConvergenceTracker();
  const eventLog: string[] = [];
  const startedAt = Date.now();

  function currentRound(): number {
    return Math.floor((Date.now() - startedAt) / gossipIntervalMs);
  }

  // Compare the first node view against every observer to measure convergence.
  function trackConvergence(round: number): void {
    const allKnownIds = new Set<string>();
    for (const node of nodes) {
      for (const id of Object.keys(node.getMembership())) allKnownIds.add(id);
    }

    for (const id of allKnownIds) {
      // a node can't observe news about itself -- a dead node never reports its
      // own death -- so its convergence audience is everyone else
      const observers = nodes.filter((n) => n.id !== id);

      const knownAlive = observers.filter((n) => n.getMembership()[id]?.status === 'alive').length;
      const joined = tracker.observe(round, id, 'joined', knownAlive, observers.length);
      if (joined) {
        eventLog.push(`${joined.nodeId} joined, known by all after ${joined.convergedAtRound - joined.firstSeenRound} rounds`);
      }

      const knownDead = observers.filter((n) => n.getMembership()[id]?.status === 'dead').length;
      const died = tracker.observe(round, id, 'died', knownDead, observers.length);
      if (died) {
        eventLog.push(`${died.nodeId} died, known by all after ${died.convergedAtRound - died.firstSeenRound} rounds`);
      }
    }
  }

  // Builds one sortable, human-readable membership table for the viewer node.
  function renderMembershipTable(viewer: GossipNode): string[] {
    const members = Object.values(viewer.getMembership()).sort((a, b) => a.id.localeCompare(b.id));

    const lines = [`node id       status      heartbeat  last seen`];
    for (const m of members) {
      const lastSeen = new Date(m.lastSeen).toLocaleTimeString();
      lines.push(`${m.id.padEnd(13)} ${m.status.padEnd(11)} ${String(m.heartbeat).padEnd(10)} ${lastSeen}`);
    }
    return lines;
  }

  // Redraws the complete screen; the visualiser owns only display state.
  function render(): void {
    const round = currentRound();
    trackConvergence(round);

    const viewer = nodes[0];
    const lines: string[] = [];
    lines.push(`GossipNet -- round ~${round} (view: ${viewer.id})`);
    lines.push('');
    lines.push(...renderMembershipTable(viewer));
    lines.push('');
    lines.push('convergence events:');
    const recent = eventLog.slice(-MAX_EVENT_LOG_LINES);
    if (recent.length === 0) {
      lines.push('  (none yet)');
    } else {
      for (const line of recent) lines.push(`  ${line}`);
    }

    process.stdout.write(CLEAR_SCREEN + lines.join('\n') + '\n');
  }

  const timer = setInterval(render, redrawIntervalMs);

  return {
    stop() {
      clearInterval(timer);
    },
  };
}
