import { resolve } from 'node:path';
import {
  IndexingPipeline,
  FileSynchronizer,
  SqliteStore,
  type Embedder,
  type VectorStore,
} from '@sfcontext/core';

interface ToolResponse {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

function textResponse(text: string, isError = false): ToolResponse {
  return { content: [{ type: 'text' as const, text }], isError: isError || undefined };
}

export class ToolHandlers {
  private embedder: Embedder;
  private store: VectorStore;
  private sqliteStore: SqliteStore | null;
  private synchronizer: FileSynchronizer;
  private pipeline: IndexingPipeline;
  private activeIndexing = new Map<string, { progress: number; status: string; startedAt: string }>();

  constructor(embedder: Embedder, store: VectorStore) {
    this.embedder = embedder;
    this.store = store;
    this.sqliteStore = store instanceof SqliteStore ? store : null;
    this.synchronizer = new FileSynchronizer();
    this.pipeline = new IndexingPipeline(embedder, store, this.synchronizer);
  }

  async handleIndexCodebase(args: Record<string, unknown>): Promise<ToolResponse> {
    const path = args['path'] as string | undefined;
    if (!path) return textResponse('Error: "path" is required.', true);

    const rootPath = resolve(path);
    const force = (args['force'] as boolean) ?? false;

    if (this.activeIndexing.has(rootPath)) {
      const active = this.activeIndexing.get(rootPath)!;
      return textResponse(
        `Indexing already in progress for ${rootPath}.\nStatus: ${active.status}\nStarted: ${active.startedAt}`
      );
    }

    if (!force) {
      const syncResult = await this.synchronizer.checkForChanges(rootPath);
      if (!syncResult.hasChanges) {
        const snapshot = await this.synchronizer.getSnapshot(rootPath);
        return textResponse(
          `Codebase at ${rootPath} is already indexed and up-to-date.\n` +
          `Indexed files: ${snapshot?.indexedFiles ?? 'unknown'}\n` +
          `Total chunks: ${snapshot?.totalChunks ?? 'unknown'}\n` +
          `Last indexed: ${snapshot?.indexedAt ?? 'unknown'}\n\n` +
          `Use force=true to re-index.`
        );
      }
    }

    this.activeIndexing.set(rootPath, {
      progress: 0,
      status: 'indexing',
      startedAt: new Date().toISOString(),
    });

    try {
      const stats = await this.pipeline.index({
        rootPath,
        force,
        skipEmbeddings: true,
      });

      this.activeIndexing.delete(rootPath);

      return textResponse(
        `✅ Successfully indexed Salesforce codebase\n\n` +
        `Path: ${rootPath}\n` +
        `Files found: ${stats.totalFiles}\n` +
        `Files parsed: ${stats.parsedFiles}\n` +
        `Files skipped: ${stats.skippedFiles}\n` +
        `Chunks created: ${stats.totalChunks}\n` +
        `Duration: ${(stats.durationMs / 1000).toFixed(1)}s\n` +
        (stats.errors.length > 0
          ? `\nErrors (${stats.errors.length}):\n${stats.errors.slice(0, 5).map(e => `  - ${e.file}: ${e.error}`).join('\n')}`
          : '')
      );
    } catch (err) {
      this.activeIndexing.delete(rootPath);
      const msg = err instanceof Error ? err.message : String(err);
      return textResponse(`Error indexing ${rootPath}: ${msg}`, true);
    }
  }

  async handleSearchCode(args: Record<string, unknown>): Promise<ToolResponse> {
    const path = args['path'] as string | undefined;
    const query = args['query'] as string | undefined;
    const limit = Math.min((args['limit'] as number) ?? 10, 50);

    if (!path) return textResponse('Error: "path" is required.', true);
    if (!query) return textResponse('Error: "query" is required.', true);

    const rootPath = resolve(path);

    const snapshot = await this.synchronizer.getSnapshot(rootPath);
    if (!snapshot) {
      return textResponse(
        `Codebase at ${rootPath} is not indexed.\nUse the index_codebase tool first.`,
        true
      );
    }

    try {
      await this.store.initialize();

      const results = this.sqliteStore
        ? await this.sqliteStore.searchText(query, limit)
        : await this.store.search(await this.embedder.embed([query]).then(e => e[0] ?? []), limit);

      if (results.length === 0) {
        return textResponse(`No results found for "${query}" in ${rootPath}.`);
      }

      const formatted = results.map((r, i) => {
        const c = r.chunk;
        const lineInfo = c.startLine ? `:${c.startLine}${c.endLine ? `-${c.endLine}` : ''}` : '';
        return [
          `--- Result ${i + 1} (score: ${r.score.toFixed(3)}) ---`,
          `File: ${c.filePath}${lineInfo}`,
          `Type: ${c.metadataType} | ${c.chunkType} | ${c.language}`,
          `Name: ${c.sourceName}`,
          '',
          c.sourceCode,
        ].join('\n');
      });

      return textResponse(
        `Found ${results.length} results for "${query}":\n\n${formatted.join('\n\n')}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return textResponse(`Search error: ${msg}`, true);
    }
  }

  async handleClearIndex(args: Record<string, unknown>): Promise<ToolResponse> {
    const path = args['path'] as string | undefined;
    if (!path) return textResponse('Error: "path" is required.', true);

    const rootPath = resolve(path);

    try {
      await this.store.initialize();

      if (this.sqliteStore) {
        await this.sqliteStore.deleteByFilePathPrefix(rootPath);
      } else {
        await this.store.reset();
      }

      await this.synchronizer.deleteSnapshot(rootPath);
      return textResponse(`✅ Cleared index for ${rootPath}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return textResponse(`Error clearing index: ${msg}`, true);
    }
  }

  async handleGetIndexingStatus(args: Record<string, unknown>): Promise<ToolResponse> {
    const path = args['path'] as string | undefined;
    if (!path) return textResponse('Error: "path" is required.', true);

    const rootPath = resolve(path);

    const active = this.activeIndexing.get(rootPath);
    if (active) {
      return textResponse(
        `⏳ Indexing in progress\n\nPath: ${rootPath}\nStatus: ${active.status}\nStarted: ${active.startedAt}`
      );
    }

    const snapshot = await this.synchronizer.getSnapshot(rootPath);
    if (!snapshot) {
      return textResponse(`No index found for ${rootPath}.\nUse index_codebase to create one.`);
    }

    const syncResult = await this.synchronizer.checkForChanges(rootPath);

    let status: string;
    if (syncResult.hasChanges) {
      status = `⚠️  Stale — ${syncResult.added.length} added, ${syncResult.modified.length} modified, ${syncResult.removed.length} removed since last index`;
    } else {
      status = '✅ Up-to-date';
    }

    return textResponse(
      `Index status for ${rootPath}\n\n` +
      `Status: ${status}\n` +
      `Indexed files: ${snapshot.indexedFiles}\n` +
      `Total chunks: ${snapshot.totalChunks}\n` +
      `Last indexed: ${snapshot.indexedAt}`
    );
  }
}
