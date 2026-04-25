import OpenAI from 'openai';
import type { Chunk } from '../indexer/types.js';

export interface EmbeddingResult {
  chunkId: string;
  embedding: number[];
}

export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
  embedChunks(chunks: Chunk[]): Promise<EmbeddingResult[]>;
}

export class OpenAIEmbedder implements Embedder {
  private client: OpenAI;
  private model: string;

  constructor(apiKey?: string, model = 'text-embedding-3-small') {
    this.client = new OpenAI({ apiKey: apiKey ?? process.env['OPENAI_API_KEY'] });
    this.model = model;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];

    const response = await this.client.embeddings.create({
      model: this.model,
      input: texts,
    });

    return response.data
      .sort((a, b) => a.index - b.index)
      .map(d => d.embedding);
  }

  async embedChunks(chunks: Chunk[]): Promise<EmbeddingResult[]> {
    if (chunks.length === 0) return [];

    const texts = chunks.map(c => c.content);
    const embeddings = await this.embed(texts);

    return chunks.map((chunk, i) => ({
      chunkId: chunk.id,
      embedding: embeddings[i]!,
    }));
  }
}

export class NoOpEmbedder implements Embedder {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(() => []);
  }

  async embedChunks(chunks: Chunk[]): Promise<EmbeddingResult[]> {
    return chunks.map(c => ({ chunkId: c.id, embedding: [] }));
  }
}
