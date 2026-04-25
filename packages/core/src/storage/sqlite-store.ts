import Database from 'better-sqlite3';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import type { Chunk } from '../indexer/types.js';
import type { EmbeddingResult } from '../embeddings/embedder.js';
import type { VectorStore, SearchResult } from './vector-store.js';

export class SqliteStore implements VectorStore {
  private db: Database.Database;
  private initialized = false;

  constructor(dbPath?: string) {
    const dir = dbPath ? join(dbPath, '..') : join(homedir(), '.sfcontext');
    mkdirSync(dir, { recursive: true });
    const fullPath = dbPath ?? join(homedir(), '.sfcontext', 'search.db');
    this.db = new Database(fullPath);
    this.db.pragma('journal_mode = WAL');
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chunks (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL,
        source_code TEXT NOT NULL,
        language TEXT NOT NULL,
        metadata_type TEXT NOT NULL,
        source_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        chunk_type TEXT NOT NULL,
        start_line INTEGER,
        end_line INTEGER,
        metadata TEXT NOT NULL DEFAULT '{}'
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
        content,
        source_name,
        metadata_type,
        file_path,
        content='chunks',
        content_rowid='rowid'
      );

      CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
        INSERT INTO chunks_fts(rowid, content, source_name, metadata_type, file_path)
        VALUES (new.rowid, new.content, new.source_name, new.metadata_type, new.file_path);
      END;

      CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
        INSERT INTO chunks_fts(chunks_fts, rowid, content, source_name, metadata_type, file_path)
        VALUES ('delete', old.rowid, old.content, old.source_name, old.metadata_type, old.file_path);
      END;

      CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON chunks BEGIN
        INSERT INTO chunks_fts(chunks_fts, rowid, content, source_name, metadata_type, file_path)
        VALUES ('delete', old.rowid, old.content, old.source_name, old.metadata_type, old.file_path);
        INSERT INTO chunks_fts(rowid, content, source_name, metadata_type, file_path)
        VALUES (new.rowid, new.content, new.source_name, new.metadata_type, new.file_path);
      END;

      CREATE INDEX IF NOT EXISTS idx_chunks_metadata_type ON chunks(metadata_type);
      CREATE INDEX IF NOT EXISTS idx_chunks_file_path ON chunks(file_path);
      CREATE INDEX IF NOT EXISTS idx_chunks_source_name ON chunks(source_name);
    `);

    this.initialized = true;
  }

  async upsert(chunks: Chunk[], _embeddings: EmbeddingResult[]): Promise<void> {
    const upsertStmt = this.db.prepare(`
      INSERT OR REPLACE INTO chunks
        (id, content, source_code, language, metadata_type, source_name, file_path, chunk_type, start_line, end_line, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const tx = this.db.transaction((items: Chunk[]) => {
      for (const chunk of items) {
        upsertStmt.run(
          chunk.id,
          chunk.content,
          chunk.sourceCode,
          chunk.language,
          chunk.metadataType,
          chunk.sourceName,
          chunk.filePath,
          chunk.chunkType,
          chunk.startLine ?? null,
          chunk.endLine ?? null,
          JSON.stringify(chunk.metadata),
        );
      }
    });

    tx(chunks);
  }

  async search(query: number[], limit = 10, filter?: Record<string, string>): Promise<SearchResult[]> {
    // vector search not supported in local mode — use searchText instead
    return [];
  }

  async searchText(query: string, limit = 10, filter?: Record<string, string>): Promise<SearchResult[]> {
    const ftsQuery = query
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 1)
      .map(w => `"${w}"`)
      .join(' OR ');

    if (!ftsQuery) return [];

    let sql: string;
    let params: unknown[];

    if (filter && Object.keys(filter).length > 0) {
      const filterClauses = Object.entries(filter)
        .map(([key]) => {
          const col = this.filterKeyToColumn(key);
          return col ? `c.${col} = ?` : null;
        })
        .filter(Boolean);

      const filterValues = Object.entries(filter)
        .filter(([key]) => this.filterKeyToColumn(key) !== null)
        .map(([, v]) => v);

      sql = `
        SELECT c.*, rank
        FROM chunks_fts fts
        JOIN chunks c ON c.rowid = fts.rowid
        WHERE chunks_fts MATCH ?
        ${filterClauses.length > 0 ? 'AND ' + filterClauses.join(' AND ') : ''}
        ORDER BY rank
        LIMIT ?
      `;
      params = [ftsQuery, ...filterValues, limit];
    } else {
      sql = `
        SELECT c.*, rank
        FROM chunks_fts fts
        JOIN chunks c ON c.rowid = fts.rowid
        WHERE chunks_fts MATCH ?
        ORDER BY rank
        LIMIT ?
      `;
      params = [ftsQuery, limit];
    }

    try {
      const rows = this.db.prepare(sql).all(...params) as DbChunkRow[];
      return rows.map(row => ({
        chunk: rowToChunk(row),
        score: Math.abs(row.rank ? 1 / (1 + Math.abs(row.rank)) : 0),
      }));
    } catch {
      return this.fallbackSearch(query, limit, filter);
    }
  }

  private fallbackSearch(query: string, limit: number, filter?: Record<string, string>): SearchResult[] {
    const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1);
    if (words.length === 0) return [];

    let sql = 'SELECT * FROM chunks WHERE 1=1';
    const params: unknown[] = [];

    if (filter) {
      for (const [key, value] of Object.entries(filter)) {
        const col = this.filterKeyToColumn(key);
        if (col) {
          sql += ` AND ${col} = ?`;
          params.push(value);
        }
      }
    }

    sql += ' LIMIT 500';

    const rows = this.db.prepare(sql).all(...params) as DbChunkRow[];

    const scored = rows.map(row => {
      const text = (row.content + ' ' + row.source_name).toLowerCase();
      let hits = 0;
      for (const word of words) {
        if (text.includes(word)) hits++;
      }
      return { row, score: hits / words.length };
    });

    return scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(s => ({ chunk: rowToChunk(s.row), score: s.score }));
  }

  private filterKeyToColumn(key: string): string | null {
    const map: Record<string, string> = {
      metadataType: 'metadata_type',
      chunkType: 'chunk_type',
      sourceName: 'source_name',
      filePath: 'file_path',
      language: 'language',
    };
    return map[key] ?? null;
  }

  async delete(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(',');
    this.db.prepare(`DELETE FROM chunks WHERE id IN (${placeholders})`).run(...ids);
  }

  async deleteByFilePath(filePath: string): Promise<void> {
    this.db.prepare('DELETE FROM chunks WHERE file_path = ?').run(filePath);
  }

  async deleteByFilePathPrefix(prefix: string): Promise<void> {
    this.db.prepare('DELETE FROM chunks WHERE file_path LIKE ?').run(prefix + '%');
  }

  async count(): Promise<number> {
    const row = this.db.prepare('SELECT COUNT(*) as count FROM chunks').get() as { count: number };
    return row.count;
  }

  async reset(): Promise<void> {
    this.db.exec('DELETE FROM chunks');
  }

  close(): void {
    this.db.close();
  }
}

interface DbChunkRow {
  id: string;
  content: string;
  source_code: string;
  language: string;
  metadata_type: string;
  source_name: string;
  file_path: string;
  chunk_type: string;
  start_line: number | null;
  end_line: number | null;
  metadata: string;
  rank?: number;
}

function rowToChunk(row: DbChunkRow): Chunk {
  return {
    id: row.id,
    content: row.content,
    sourceCode: row.source_code,
    language: row.language,
    metadataType: row.metadata_type,
    sourceName: row.source_name,
    filePath: row.file_path,
    chunkType: row.chunk_type as Chunk['chunkType'],
    startLine: row.start_line ?? undefined,
    endLine: row.end_line ?? undefined,
    metadata: JSON.parse(row.metadata || '{}'),
  };
}
