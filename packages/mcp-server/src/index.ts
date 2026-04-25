#!/usr/bin/env node

console.log = (...args: unknown[]) => {
  process.stderr.write('[sfcontext] ' + args.join(' ') + '\n');
};
console.warn = (...args: unknown[]) => {
  process.stderr.write('[sfcontext:warn] ' + args.join(' ') + '\n');
};

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  OpenAIEmbedder,
  NoOpEmbedder,
  ChromaVectorStore,
  SqliteStore,
} from '@sfcontext/core';
import { createConfig } from './config.js';
import { ToolHandlers } from './handlers.js';

class SfContextMcpServer {
  private server: Server;
  private handlers: ToolHandlers;

  constructor() {
    const config = createConfig();

    this.server = new Server(
      { name: config.name, version: config.version },
      { capabilities: { tools: {} } },
    );

    const embedder = config.embeddingProvider === 'openai'
      ? new OpenAIEmbedder(config.openaiApiKey, config.embeddingModel)
      : new NoOpEmbedder();

    const store = config.storageMode === 'chroma'
      ? new ChromaVectorStore(config.collectionName, config.chromaUrl)
      : new SqliteStore(config.dbPath);

    console.log(`Storage: ${config.storageMode === 'chroma' ? 'ChromaDB' : 'SQLite (local)'}`);
    console.log(`Embeddings: ${config.embeddingProvider === 'openai' ? 'OpenAI' : 'disabled (using FTS5 text search)'}`);

    this.handlers = new ToolHandlers(embedder, store);
    this.setupTools();
  }

  private setupTools(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'index_codebase',
          description: `Index a Salesforce codebase for semantic search. Auto-detects SFDX, Copado, and MDAPI projects. Parses Apex classes, triggers, LWC, Aura, Flows, Custom Objects, and Permission Sets. Uses incremental indexing — only changed files are re-processed. Provide an absolute path to the project root.`,
          inputSchema: {
            type: 'object' as const,
            properties: {
              path: { type: 'string', description: 'Absolute path to the Salesforce project root directory.' },
              force: { type: 'boolean', description: 'Force full re-index even if already up-to-date.', default: false },
            },
            required: ['path'],
          },
        },
        {
          name: 'search_code',
          description: `Search an indexed Salesforce codebase using natural language. Returns matching Apex code, LWC components, Flows, objects, and more — with actual source code snippets, file paths, and line numbers. Index the codebase first with index_codebase.`,
          inputSchema: {
            type: 'object' as const,
            properties: {
              path: { type: 'string', description: 'Absolute path to the indexed Salesforce project.' },
              query: { type: 'string', description: 'Search query (e.g. "account trigger", "LWC wire adapter", "permission set for cases").' },
              limit: { type: 'number', description: 'Max results (default 10, max 50).', default: 10 },
            },
            required: ['path', 'query'],
          },
        },
        {
          name: 'clear_index',
          description: `Remove the search index for a Salesforce codebase. Deletes all indexed data and snapshots.`,
          inputSchema: {
            type: 'object' as const,
            properties: {
              path: { type: 'string', description: 'Absolute path to the codebase to clear.' },
            },
            required: ['path'],
          },
        },
        {
          name: 'get_indexing_status',
          description: `Check if a Salesforce codebase is indexed and whether the index is up-to-date or stale.`,
          inputSchema: {
            type: 'object' as const,
            properties: {
              path: { type: 'string', description: 'Absolute path to the codebase.' },
            },
            required: ['path'],
          },
        },
      ],
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      switch (name) {
        case 'index_codebase': return await this.handlers.handleIndexCodebase(args as Record<string, unknown>);
        case 'search_code': return await this.handlers.handleSearchCode(args as Record<string, unknown>);
        case 'clear_index': return await this.handlers.handleClearIndex(args as Record<string, unknown>);
        case 'get_indexing_status': return await this.handlers.handleGetIndexingStatus(args as Record<string, unknown>);
        default: throw new Error(`Unknown tool: ${name}`);
      }
    });
  }

  async start(): Promise<void> {
    console.log('Starting sfcontext MCP server...');
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.log('Ready — listening on stdio.');
  }
}

async function main() {
  const server = new SfContextMcpServer();
  await server.start();
}

process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
