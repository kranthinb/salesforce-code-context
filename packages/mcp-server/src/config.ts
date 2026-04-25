export interface McpConfig {
  name: string;
  version: string;
  storageMode: 'local' | 'chroma';
  chromaUrl: string;
  collectionName: string;
  embeddingProvider: 'openai' | 'none';
  embeddingModel: string;
  openaiApiKey?: string;
  dbPath?: string;
}

export function createConfig(): McpConfig {
  const hasOpenAI = !!process.env['OPENAI_API_KEY'];
  const hasChroma = !!process.env['CHROMA_URL'];

  return {
    name: 'sfcontext-mcp',
    version: '1.0.0',
    storageMode: hasChroma ? 'chroma' : 'local',
    chromaUrl: process.env['CHROMA_URL'] ?? 'http://localhost:8000',
    collectionName: process.env['COLLECTION_NAME'] ?? 'sf-context',
    embeddingProvider: hasOpenAI ? 'openai' : 'none',
    embeddingModel: process.env['EMBEDDING_MODEL'] ?? 'text-embedding-3-small',
    openaiApiKey: process.env['OPENAI_API_KEY'],
    dbPath: process.env['SFCONTEXT_DB_PATH'],
  };
}
