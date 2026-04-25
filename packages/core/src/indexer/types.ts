import type { ParsedMetadata, SalesforceMetadataType } from '../parsers/types.js';

export interface Chunk {
  id: string;
  content: string;
  sourceCode: string;
  language: string;
  metadataType: SalesforceMetadataType | string;
  sourceName: string;
  filePath: string;
  chunkType: 'class' | 'method' | 'trigger' | 'component' | 'flow' | 'object' | 'field' | 'permission' | 'full';
  startLine?: number;
  endLine?: number;
  metadata: Record<string, string>;
}

export interface IndexStats {
  totalFiles: number;
  parsedFiles: number;
  totalChunks: number;
  embeddedChunks: number;
  skippedFiles: number;
  errors: Array<{ file: string; error: string }>;
  durationMs: number;
}

export interface IndexOptions {
  rootPath: string;
  sourceDirectories?: string[];
  batchSize?: number;
  skipEmbeddings?: boolean;
  force?: boolean;
}

export type ChunkGenerator = (parsed: ParsedMetadata, filePath: string) => Chunk[];
