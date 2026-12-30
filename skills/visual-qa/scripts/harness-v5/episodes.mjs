#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  admitHoldout,
  appendLifecycleEvent,
  getBoundedNote,
  getStorePaths,
  initEvolutionStore,
  recordEpisode,
  replayStore,
  runIsolatedProposerDraft,
} from './lib/episodes-store.mjs';
import { HarnessError, readJsonFile } from './lib/io.mjs';
import { ROOTS } from './lib/paths.mjs';

export {
  admitHoldout,
  appendLifecycleEvent,
  getBoundedNote,
  getStorePaths,
  initEvolutionStore,
  recordEpisode,
  replayStore,
  runIsolatedProposerDraft,
};

function parseFlag(args, flag, fallback = undefined) {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
}

function dispatchCli(argv) {
  const [cmd, ...rest] = argv.slice(2);
  const storeRoot = parseFlag(rest, '--store', ROOTS.E);
  switch (cmd) {
    case 'init': {
      const out = initEvolutionStore(storeRoot);
      return { ok: true, store: out.store_paths.root, active: readJsonFile(out.store_paths.activePointer).data };
    }
    case 'replay': {
      const out = replayStore(storeRoot);
      return { ok: true, events: out.state.events_count, eligible: out.state.eligible, active_pointer: out.state.active_pointer };
    }
    case 'bounded-note':
      return getBoundedNote(storeRoot);
    case 'admit-holdout': {
      const out = admitHoldout({
        storeRoot,
        mode: parseFlag(rest, '--mode', 'M1'),
        targetEventId: parseFlag(rest, '--event-id'),
        targetBucket: parseFlag(rest, '--bucket', 'negative_holdout'),
        eventId: parseFlag(rest, '--admit-id', `admit-${Date.now()}`),
      });
      return { ok: true, event: out.event };
    }
    case 'verify-isolation': {
      const draftName = parseFlag(rest, '--draft-name', 'isolation-check.tmp');
      const out = runIsolatedProposerDraft({
        storeRoot,
        canaryFile: parseFlag(rest, '--canary', `${ROOTS.H}/qa.mjs`),
        draftFilename: draftName,
      });
      fs.rmSync(path.join(getStorePaths(storeRoot).draftsDir, draftName), { force: true });
      return out;
    }
    default:
      throw new HarnessError('USAGE', 'Usage: node episodes.mjs <init|replay|bounded-note|admit-holdout|verify-isolation> [--store <dir>]');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(dispatchCli(process.argv), null, 2));
  } catch (err) { // no-excuse-ok: catch
    const code = err instanceof HarnessError ? err.code : 'EPISODES_CLI_ERROR';
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`${code}: ${msg}`);
    process.exit(1);
  }
}
