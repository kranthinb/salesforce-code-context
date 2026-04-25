import { readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { glob } from 'glob';
import { detectProject } from '../detector/index.js';
import { parseFile } from '../parsers/index.js';
import { chunkParsedMetadata } from './chunker.js';
import { FileSynchronizer } from '../sync/synchronizer.js';
import type { Embedder } from '../embeddings/embedder.js';
import type { VectorStore } from '../storage/vector-store.js';
import type { Chunk, IndexOptions, IndexStats } from './types.js';

const SF_FILE_PATTERNS = [
  '**/*.cls',
  '**/*.trigger',
  '**/lwc/**/*.js',
  '**/lwc/**/*.html',
  '**/aura/**/*.cmp',
  '**/*.flow-meta.xml',
  '**/*.flow',
  '**/*.object-meta.xml',
  '**/*.field-meta.xml',
  '**/*.permissionset-meta.xml',
  '**/*.profile-meta.xml',
];

const IGNORE_PATTERNS = [
  '**/node_modules/**',
  '**/.sfdx/**',
  '**/.sf/**',
  '**/dist/**',
  '**/*.test.js',
  '**/*.spec.js',
  '**/__tests__/**',
];

export class IndexingPipeline {
  private embedder: Embedder;
  private vectorStore: VectorStore;
  private synchronizer: FileSynchronizer;

  constructor(embedder: Embedder, vectorStore: VectorStore, synchronizer?: FileSynchronizer) {
    this.embedder = embedder;
    this.vectorStore = vectorStore;
    this.synchronizer = synchronizer ?? new FileSynchronizer();
  }

  async index(options: IndexOptions): Promise<IndexStats> {
    const start = Date.now();
    const stats: IndexStats = {
      totalFiles: 0,
      parsedFiles: 0,
      totalChunks: 0,
      embeddedChunks: 0,
      skippedFiles: 0,
      errors: [],
      durationMs: 0,
    };

    const rootPath = resolve(options.rootPath);
    let sourceDirs = options.sourceDirectories;

    if (!sourceDirs || sourceDirs.length === 0) {
      const detection = await detectProject(rootPath);
      sourceDirs = detection.project?.sourceDirectories.map(d => d.path) ?? [rootPath];
    }

    await this.vectorStore.initialize();

    const syncResult = options.force
      ? null
      : await this.synchronizer.checkForChanges(rootPath);

    const isIncremental = syncResult && !syncResult.hasChanges === false && syncResult.unchanged > 0;

    let filesToProcess: string[];

    if (isIncremental && syncResult) {
      const changedRelPaths = new Set([...syncResult.added, ...syncResult.modified]);
      const allFiles = await this.discoverFiles(sourceDirs);
      filesToProcess = allFiles.filter(f => changedRelPaths.has(relative(rootPath, f)));

      if (syncResult.removed.length > 0) {
        const removedIds = syncResult.removed.map(p => `%${p}%`);
        // Best-effort: delete chunks associated with removed files
        // ChromaDB doesn't support wildcard deletes, so we skip for now
      }
    } else {
      filesToProcess = await this.discoverFiles(sourceDirs);
    }

    stats.totalFiles = filesToProcess.length;
    const batchSize = options.batchSize ?? 50;
    const allChunks: Chunk[] = [];

    for (const filePath of filesToProcess) {
      try {
        const content = await readFile(filePath, 'utf-8');
        const parsed = parseFile(filePath, content);
        if (!parsed) {
          stats.skippedFiles++;
          continue;
        }

        stats.parsedFiles++;
        const chunks = chunkParsedMetadata(parsed, content);
        allChunks.push(...chunks);
      } catch (err) {
        stats.errors.push({
          file: filePath,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    stats.totalChunks = allChunks.length;

    for (let i = 0; i < allChunks.length; i += batchSize) {
      const batch = allChunks.slice(i, i + batchSize);
      const embeddings = options.skipEmbeddings
        ? batch.map(c => ({ chunkId: c.id, embedding: [] }))
        : await this.embedder.embedChunks(batch);

      await this.vectorStore.upsert(batch, embeddings);
      stats.embeddedChunks += batch.length;
    }

    const fileHashes = await this.synchronizer.generateFileHashes(rootPath);
    await this.synchronizer.saveSnapshot(rootPath, fileHashes, {
      totalChunks: stats.totalChunks,
      indexedFiles: stats.parsedFiles,
    });

    stats.durationMs = Date.now() - start;
    return stats;
  }

  private async discoverFiles(sourceDirs: string[]): Promise<string[]> {
    const allFiles: string[] = [];
    for (const dir of sourceDirs) {
      const files = await glob(SF_FILE_PATTERNS, {
        cwd: dir,
        absolute: true,
        ignore: IGNORE_PATTERNS,
        nodir: true,
      });
      allFiles.push(...files);
    }
    return [...new Set(allFiles)];
  }
}
