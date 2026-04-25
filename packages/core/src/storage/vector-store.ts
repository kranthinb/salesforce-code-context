import { ChromaClient, type Collection } from 'chromadb';
import type { Chunk } from '../indexer/types.js';
import type { EmbeddingResult } from '../embeddings/embedder.js';

export interface SearchResult {
  chunk: Chunk;
  score: number;
}

export interface VectorStore {
  initialize(): Promise<void>;
  upsert(chunks: Chunk[], embeddings: EmbeddingResult[]): Promise<void>;
  search(query: number[], limit?: number, filter?: Record<string, string>): Promise<SearchResult[]>;
  delete(ids: string[]): Promise<void>;
  count(): Promise<number>;
  reset(): Promise<void>;
}

export class ChromaVectorStore implements VectorStore {
  private client: ChromaClient;
  private collection: Collection | null = null;
  private collectionName: string;

  constructor(collectionName = 'sf-context', chromaUrl?: string) {
    this.collectionName = collectionName;
    this.client = new ChromaClient({ path: chromaUrl ?? 'http://localhost:8000' });
  }

  async initialize(): Promise<void> {
    this.collection = await this.client.getOrCreateCollection({
      name: this.collectionName,
      metadata: { 'hnsw:space': 'cosine' },
    });
  }

  private getCollection(): Collection {
    if (!this.collection) throw new Error('VectorStore not initialized. Call initialize() first.');
    return this.collection;
  }

  async upsert(chunks: Chunk[], embeddings: EmbeddingResult[]): Promise<void> {
    const col = this.getCollection();
    if (chunks.length === 0) return;

    const embeddingMap = new Map(embeddings.map(e => [e.chunkId, e.embedding]));

    const ids = chunks.map(c => c.id);
    const documents = chunks.map(c => c.content);
    const metadatas = chunks.map(c => ({
      metadataType: c.metadataType,
      sourceName: c.sourceName,
      filePath: c.filePath,
      chunkType: c.chunkType,
      language: c.language,
      startLine: String(c.startLine ?? ''),
      endLine: String(c.endLine ?? ''),
      ...c.metadata,
    }));

    const hasEmbeddings = embeddings.length > 0 && embeddings[0]!.embedding.length > 0;

    if (hasEmbeddings) {
      const embeddingsArr = chunks.map(c => embeddingMap.get(c.id) ?? []);
      await col.upsert({ ids, embeddings: embeddingsArr, documents, metadatas });
    } else {
      await col.upsert({ ids, documents, metadatas });
    }
  }

  async search(query: number[], limit = 10, filter?: Record<string, string>): Promise<SearchResult[]> {
    const col = this.getCollection();
    const where = filter ? { $and: Object.entries(filter).map(([k, v]) => ({ [k]: v })) } as unknown as Record<string, string> : undefined;

    const results = await col.query({
      queryEmbeddings: [query],
      nResults: limit,
      where,
    });

    if (!results.ids[0]) return [];

    return results.ids[0].map((id, i) => {
      const meta = results.metadatas?.[0]?.[i] ?? {};
      const doc = results.documents?.[0]?.[i] ?? '';
      const distance = results.distances?.[0]?.[i] ?? 1;

      return {
        chunk: {
          id,
          content: doc,
          sourceCode: doc,
          language: (meta['language'] as string) ?? '',
          metadataType: (meta['metadataType'] as string) ?? '',
          sourceName: (meta['sourceName'] as string) ?? '',
          filePath: (meta['filePath'] as string) ?? '',
          chunkType: (meta['chunkType'] as string) as Chunk['chunkType'],
          startLine: meta['startLine'] ? Number(meta['startLine']) : undefined,
          endLine: meta['endLine'] ? Number(meta['endLine']) : undefined,
          metadata: meta as Record<string, string>,
        },
        score: 1 - distance,
      };
    });
  }

  async delete(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.getCollection().delete({ ids });
  }

  async count(): Promise<number> {
    return this.getCollection().count();
  }

  async reset(): Promise<void> {
    await this.client.deleteCollection({ name: this.collectionName });
    this.collection = null;
    await this.initialize();
  }
}
