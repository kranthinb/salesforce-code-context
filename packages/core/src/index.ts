export { detectProject } from './detector/index.js';
export type { DetectorResult, ProjectDescriptor, ProjectType, SourceDirectory } from './detector/index.js';

export { allParsers, findParser, parseFile } from './parsers/index.js';
export { apexClassParser, apexTriggerParser } from './parsers/apex-parser.js';
export { lwcParser } from './parsers/lwc-parser.js';
export { auraParser } from './parsers/aura-parser.js';
export { flowParser } from './parsers/flow-parser.js';
export { objectParser } from './parsers/object-parser.js';
export { permissionSetParser } from './parsers/permission-parser.js';
export type {
  ParsedMetadata, Parser, SalesforceMetadataType,
  ApexClassMeta, ApexTriggerMeta, LwcComponentMeta, AuraComponentMeta,
  FlowMeta, ObjectFieldMeta, PermissionSetMeta,
} from './parsers/types.js';

export { IndexingPipeline, chunkParsedMetadata } from './indexer/index.js';
export type { Chunk, IndexStats, IndexOptions } from './indexer/index.js';

export { OpenAIEmbedder, NoOpEmbedder } from './embeddings/index.js';
export type { Embedder, EmbeddingResult } from './embeddings/index.js';

export { ChromaVectorStore } from './storage/index.js';
export { SqliteStore } from './storage/index.js';
export type { VectorStore, SearchResult } from './storage/index.js';

export { GraphStore, GraphBuilder } from './graph/index.js';
export type { GraphNode, GraphEdge, NodeType, EdgeType, ImpactResult, DependencyResult } from './graph/index.js';

export { FileSynchronizer } from './sync/index.js';
export { SnapshotStore } from './sync/index.js';
export type { SyncResult, CodebaseSnapshot, FileChange, MerkleNode } from './sync/index.js';
export { hashContent, buildMerkleTree, diffHashes } from './sync/index.js';
