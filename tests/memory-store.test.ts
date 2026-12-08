import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryStore } from '../src/memory/store.js';

const tempDirs: string[] = [];

async function createTempStore(): Promise<MemoryStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'guru-memory-test-'));
  tempDirs.push(dir);
  return new MemoryStore(dir);
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe('MemoryStore', () => {
  it('returns an empty schema when memory.json does not exist', async () => {
    const store = await createTempStore();
    const memory = await store.load();
    expect(memory).toEqual({
      version: 1,
      preferences: [],
      blocklist: [],
      moodRecipes: {},
      recommendations: [],
      snapshots: [],
    });
  });

  it('adds and removes preferences and blocklist items without duplicating', async () => {
    const store = await createTempStore();
    await store.addPreference('Prefers analog synth grooves');
    await store.addPreference('prefers analog synth grooves');
    await store.addBlock({ type: 'artist', value: 'Drake', reason: 'Too mainstream for discovery' });
    await store.addBlock({ type: 'artist', value: 'drake', reason: 'Updated reason' });

    const loaded = await store.load();
    expect(loaded.preferences).toEqual(['Prefers analog synth grooves']);
    expect(loaded.blocklist).toHaveLength(1);
    expect(loaded.blocklist[0].reason).toBe('Updated reason');

    await store.removePreference('prefers analog synth grooves');
    await store.removeBlock({ type: 'artist', value: 'DRAKE' });
    const afterRemove = await store.load();
    expect(afterRemove.preferences).toEqual([]);
    expect(afterRemove.blocklist).toEqual([]);
  });

  it('deduplicates recommendations by URI and updates feedback', async () => {
    const store = await createTempStore();
    await store.logRecommendation({
      uri: 'spotify:track:111',
      name: 'Track One',
      artist: 'Artist A',
      reason: 'Warm bassline',
      mood: 'focus',
    });
    await store.logRecommendation({
      uri: 'spotify:track:111',
      name: 'Track One',
      artist: 'Artist A',
      reason: 'Updated reason',
    });
    await store.updateRecommendationFeedback({
      uri: 'spotify:track:111',
      status: 'liked',
      feedbackNote: 'Great for late night coding',
    });

    const result = await store.query({ section: 'recommendations', statusFilter: 'liked' });
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations?.[0].status).toBe('liked');
    expect(result.recommendations?.[0].feedbackNote).toBe('Great for late night coding');
  });

  it('stores mood recipes and taste snapshots', async () => {
    const store = await createTempStore();
    await store.upsertMoodRecipe({
      key: 'Deep Focus',
      genres: ['ambient', 'idm'],
      seedArtists: ['Jon Hopkins'],
      avoid: ['heavy vocals'],
    });
    await store.addSnapshot({
      capturedAt: '2026-12-08T12:00:00.000Z',
      timeRange: 'short_term',
      topGenres: [{ genre: 'ambient', count: 4 }],
      topArtists: ['Jon Hopkins'],
      topTracks: ['Emerald Rush — Jon Hopkins'],
    });

    const all = await store.query({ section: 'all' });
    expect(all.moodRecipes?.['deep-focus']?.genres).toEqual(['ambient', 'idm']);
    expect(all.snapshots).toHaveLength(1);
    expect(all.stats.moodRecipesCount).toBe(1);
    expect(all.stats.snapshotsCount).toBe(1);
  });
});
