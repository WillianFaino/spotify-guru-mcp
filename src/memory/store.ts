import fs from 'node:fs/promises';
import path from 'node:path';
import {
  type BlockItem,
  type GuruMemory,
  GuruMemorySchema,
  type MoodRecipe,
  type RecommendationEntry,
  type RecommendationStatus,
  type TasteSnapshot,
  createEmptyMemory,
} from './schema.js';

export type MemorySection =
  | 'all'
  | 'preferences'
  | 'blocklist'
  | 'moodRecipes'
  | 'recommendations'
  | 'snapshots';

/**
 * Persists the Guru Musical's local memory in memory.json with atomic writes.
 */
export class MemoryStore {
  private readonly filePath: string;

  constructor(private readonly dataDir: string) {
    this.filePath = path.join(dataDir, 'memory.json');
  }

  get path(): string {
    return this.filePath;
  }

  async load(): Promise<GuruMemory> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return GuruMemorySchema.parse(JSON.parse(raw));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return createEmptyMemory();
      }
      throw error;
    }
  }

  private async save(memory: GuruMemory): Promise<GuruMemory> {
    const validated = GuruMemorySchema.parse(memory);
    await fs.mkdir(this.dataDir, { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(validated, null, 2), 'utf8');
    await fs.rename(tempPath, this.filePath);
    return validated;
  }

  async addPreference(preference: string): Promise<GuruMemory> {
    const trimmed = preference.trim();
    const memory = await this.load();
    const exists = memory.preferences.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase(),
    );
    if (!exists && trimmed) {
      memory.preferences.push(trimmed);
    }
    return this.save(memory);
  }

  async removePreference(preference: string): Promise<GuruMemory> {
    const target = preference.trim().toLowerCase();
    const memory = await this.load();
    memory.preferences = memory.preferences.filter(
      (item) => item.toLowerCase() !== target,
    );
    return this.save(memory);
  }

  async addBlock(input: {
    type: BlockItem['type'];
    value: string;
    reason?: string;
  }): Promise<GuruMemory> {
    const memory = await this.load();
    const normalizedValue = input.value.trim().toLowerCase();
    const existing = memory.blocklist.find(
      (item) =>
        item.type === input.type && item.value.trim().toLowerCase() === normalizedValue,
    );

    if (existing) {
      existing.reason = input.reason ?? existing.reason;
    } else {
      memory.blocklist.push({
        type: input.type,
        value: input.value.trim(),
        ...(input.reason ? { reason: input.reason } : {}),
        addedAt: new Date().toISOString(),
      });
    }

    return this.save(memory);
  }

  async removeBlock(input: {
    type: BlockItem['type'];
    value: string;
  }): Promise<GuruMemory> {
    const memory = await this.load();
    const normalizedValue = input.value.trim().toLowerCase();
    memory.blocklist = memory.blocklist.filter(
      (item) =>
        !(item.type === input.type && item.value.trim().toLowerCase() === normalizedValue),
    );
    return this.save(memory);
  }

  async upsertMoodRecipe(input: {
    key: string;
    name?: string;
    description?: string;
    seedArtists?: string[];
    genres?: string[];
    avoid?: string[];
    notes?: string;
  }): Promise<GuruMemory> {
    const memory = await this.load();
    const slug = input.key.trim().toLowerCase().replace(/\s+/g, '-');
    const prev = memory.moodRecipes[slug];
    const next: MoodRecipe = {
      name: input.name ?? prev?.name ?? input.key,
      description: input.description ?? prev?.description ?? '',
      seedArtists: input.seedArtists ?? prev?.seedArtists ?? [],
      genres: input.genres ?? prev?.genres ?? [],
      avoid: input.avoid ?? prev?.avoid ?? [],
      notes: input.notes ?? prev?.notes ?? '',
      updatedAt: new Date().toISOString(),
    };
    memory.moodRecipes[slug] = next;
    return this.save(memory);
  }

  async logRecommendation(input: {
    uri: string;
    name: string;
    artist: string;
    reason?: string;
    mood?: string;
    status?: RecommendationStatus;
    feedbackNote?: string;
  }): Promise<GuruMemory> {
    const memory = await this.load();
    const nowIso = new Date().toISOString();
    const existing = memory.recommendations.find((r) => r.uri === input.uri);

    if (existing) {
      existing.name = input.name;
      existing.artist = input.artist;
      existing.reason = input.reason ?? existing.reason;
      existing.mood = input.mood ?? existing.mood;
      existing.status = input.status ?? existing.status;
      existing.feedbackNote = input.feedbackNote ?? existing.feedbackNote;
      existing.updatedAt = nowIso;
    } else {
      const entry: RecommendationEntry = {
        uri: input.uri,
        name: input.name,
        artist: input.artist,
        reason: input.reason ?? '',
        ...(input.mood ? { mood: input.mood } : {}),
        status: input.status ?? 'suggested',
        ...(input.feedbackNote ? { feedbackNote: input.feedbackNote } : {}),
        suggestedAt: nowIso,
        updatedAt: nowIso,
      };
      memory.recommendations.push(entry);
    }

    return this.save(memory);
  }

  async updateRecommendationFeedback(input: {
    uri: string;
    status: RecommendationStatus;
    feedbackNote?: string;
  }): Promise<GuruMemory> {
    const memory = await this.load();
    const existing = memory.recommendations.find((r) => r.uri === input.uri);
    if (!existing) {
      throw new Error(`Recommendation with URI "${input.uri}" was not found in Guru memory.`);
    }
    existing.status = input.status;
    if (input.feedbackNote !== undefined) {
      existing.feedbackNote = input.feedbackNote;
    }
    existing.updatedAt = new Date().toISOString();
    return this.save(memory);
  }

  async addSnapshot(snapshot: TasteSnapshot): Promise<GuruMemory> {
    const memory = await this.load();
    memory.snapshots.push(snapshot);
    return this.save(memory);
  }

  async query(options?: {
    section?: MemorySection;
    limit?: number;
    statusFilter?: RecommendationStatus;
  }): Promise<Partial<GuruMemory> & { stats: Record<string, number> }> {
    const memory = await this.load();
    const section = options?.section ?? 'all';
    const limit = options?.limit ?? 50;

    let recs = memory.recommendations;
    if (options?.statusFilter) {
      recs = recs.filter((r) => r.status === options.statusFilter);
    }
    const recentRecs = recs.slice(-limit);
    const recentSnapshots = memory.snapshots.slice(-limit);

    const stats = {
      preferencesCount: memory.preferences.length,
      blocklistCount: memory.blocklist.length,
      moodRecipesCount: Object.keys(memory.moodRecipes).length,
      recommendationsCount: memory.recommendations.length,
      snapshotsCount: memory.snapshots.length,
    };

    if (section === 'preferences') {
      return { preferences: memory.preferences, stats };
    }
    if (section === 'blocklist') {
      return { blocklist: memory.blocklist, stats };
    }
    if (section === 'moodRecipes') {
      return { moodRecipes: memory.moodRecipes, stats };
    }
    if (section === 'recommendations') {
      return { recommendations: recentRecs, stats };
    }
    if (section === 'snapshots') {
      return { snapshots: recentSnapshots, stats };
    }

    return {
      version: memory.version,
      preferences: memory.preferences,
      blocklist: memory.blocklist,
      moodRecipes: memory.moodRecipes,
      recommendations: recentRecs,
      snapshots: recentSnapshots,
      stats,
    };
  }
}
