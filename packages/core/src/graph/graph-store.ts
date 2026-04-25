import Database from 'better-sqlite3';
import type { GraphNode, GraphEdge, NodeType, EdgeType, ImpactResult, DependencyResult } from './types.js';

export class GraphStore {
  private db: Database.Database;

  constructor(dbPath = ':memory:') {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.initialize();
  }

  private initialize(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        file_path TEXT NOT NULL,
        metadata TEXT
      );

      CREATE TABLE IF NOT EXISTS edges (
        id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        type TEXT NOT NULL,
        metadata TEXT,
        FOREIGN KEY (source_id) REFERENCES nodes(id) ON DELETE CASCADE,
        FOREIGN KEY (target_id) REFERENCES nodes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_nodes_type ON nodes(type);
      CREATE INDEX IF NOT EXISTS idx_nodes_name ON nodes(name);
      CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_id);
      CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_id);
      CREATE INDEX IF NOT EXISTS idx_edges_type ON edges(type);
    `);
  }

  addNode(node: GraphNode): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO nodes (id, name, type, file_path, metadata)
      VALUES (?, ?, ?, ?, ?)
    `).run(node.id, node.name, node.type, node.filePath, JSON.stringify(node.metadata ?? {}));
  }

  addEdge(edge: GraphEdge): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO edges (id, source_id, target_id, type, metadata)
      VALUES (?, ?, ?, ?, ?)
    `).run(edge.id, edge.sourceId, edge.targetId, edge.type, JSON.stringify(edge.metadata ?? {}));
  }

  addNodes(nodes: GraphNode[]): void {
    const insert = this.db.prepare(`
      INSERT OR REPLACE INTO nodes (id, name, type, file_path, metadata)
      VALUES (?, ?, ?, ?, ?)
    `);
    const tx = this.db.transaction((items: GraphNode[]) => {
      for (const node of items) {
        insert.run(node.id, node.name, node.type, node.filePath, JSON.stringify(node.metadata ?? {}));
      }
    });
    tx(nodes);
  }

  addEdges(edges: GraphEdge[]): void {
    const insert = this.db.prepare(`
      INSERT OR REPLACE INTO edges (id, source_id, target_id, type, metadata)
      VALUES (?, ?, ?, ?, ?)
    `);
    const tx = this.db.transaction((items: GraphEdge[]) => {
      for (const edge of items) {
        insert.run(edge.id, edge.sourceId, edge.targetId, edge.type, JSON.stringify(edge.metadata ?? {}));
      }
    });
    tx(edges);
  }

  getNode(id: string): GraphNode | undefined {
    const row = this.db.prepare('SELECT * FROM nodes WHERE id = ?').get(id) as DbNodeRow | undefined;
    return row ? rowToNode(row) : undefined;
  }

  findNodesByName(name: string): GraphNode[] {
    const rows = this.db.prepare('SELECT * FROM nodes WHERE name = ?').all(name) as DbNodeRow[];
    return rows.map(rowToNode);
  }

  findNodesByType(type: NodeType): GraphNode[] {
    const rows = this.db.prepare('SELECT * FROM nodes WHERE type = ?').all(type) as DbNodeRow[];
    return rows.map(rowToNode);
  }

  getOutgoingEdges(nodeId: string): Array<GraphEdge & { target: GraphNode }> {
    const rows = this.db.prepare(`
      SELECT e.*, n.id as t_id, n.name as t_name, n.type as t_type, n.file_path as t_file_path, n.metadata as t_metadata
      FROM edges e
      JOIN nodes n ON e.target_id = n.id
      WHERE e.source_id = ?
    `).all(nodeId) as DbJoinRow[];

    return rows.map(r => ({
      id: r.id,
      sourceId: r.source_id,
      targetId: r.target_id,
      type: r.type as EdgeType,
      metadata: JSON.parse(r.metadata || '{}'),
      target: {
        id: r.t_id,
        name: r.t_name,
        type: r.t_type as NodeType,
        filePath: r.t_file_path,
        metadata: JSON.parse(r.t_metadata || '{}'),
      },
    }));
  }

  getIncomingEdges(nodeId: string): Array<GraphEdge & { source: GraphNode }> {
    const rows = this.db.prepare(`
      SELECT e.*, n.id as s_id, n.name as s_name, n.type as s_type, n.file_path as s_file_path, n.metadata as s_metadata
      FROM edges e
      JOIN nodes n ON e.source_id = n.id
      WHERE e.target_id = ?
    `).all(nodeId) as DbSourceJoinRow[];

    return rows.map(r => ({
      id: r.id,
      sourceId: r.source_id,
      targetId: r.target_id,
      type: r.type as EdgeType,
      metadata: JSON.parse(r.metadata || '{}'),
      source: {
        id: r.s_id,
        name: r.s_name,
        type: r.s_type as NodeType,
        filePath: r.s_file_path,
        metadata: JSON.parse(r.s_metadata || '{}'),
      },
    }));
  }

  impactAnalysis(nodeId: string, maxDepth = 5): ImpactResult[] {
    const results: ImpactResult[] = [];
    const visited = new Set<string>();

    const traverse = (currentId: string, depth: number, path: string[]) => {
      if (depth > maxDepth || visited.has(currentId)) return;
      visited.add(currentId);

      const incoming = this.getIncomingEdges(currentId);
      for (const edge of incoming) {
        const node = edge.source;
        if (!visited.has(node.id)) {
          const newPath = [...path, node.id];
          results.push({ node, depth, path: newPath });
          traverse(node.id, depth + 1, newPath);
        }
      }
    };

    traverse(nodeId, 1, [nodeId]);
    return results;
  }

  dependencyChain(nodeId: string, maxDepth = 5): DependencyResult[] {
    const results: DependencyResult[] = [];
    const visited = new Set<string>();

    const traverse = (currentId: string, depth: number) => {
      if (depth > maxDepth || visited.has(currentId)) return;
      visited.add(currentId);

      const outgoing = this.getOutgoingEdges(currentId);
      for (const edge of outgoing) {
        const node = edge.target;
        if (!visited.has(node.id)) {
          results.push({ node, depth, edgeType: edge.type });
          traverse(node.id, depth + 1);
        }
      }
    };

    traverse(nodeId, 1);
    return results;
  }

  crossCuttingQuery(type: EdgeType): Array<{ source: GraphNode; target: GraphNode; edge: GraphEdge }> {
    const rows = this.db.prepare(`
      SELECT
        e.id as e_id, e.source_id, e.target_id, e.type as e_type, e.metadata as e_metadata,
        s.id as s_id, s.name as s_name, s.type as s_type, s.file_path as s_file_path, s.metadata as s_metadata,
        t.id as t_id, t.name as t_name, t.type as t_type, t.file_path as t_file_path, t.metadata as t_metadata
      FROM edges e
      JOIN nodes s ON e.source_id = s.id
      JOIN nodes t ON e.target_id = t.id
      WHERE e.type = ?
    `).all(type) as DbFullJoinRow[];

    return rows.map(r => ({
      source: { id: r.s_id, name: r.s_name, type: r.s_type as NodeType, filePath: r.s_file_path, metadata: JSON.parse(r.s_metadata || '{}') },
      target: { id: r.t_id, name: r.t_name, type: r.t_type as NodeType, filePath: r.t_file_path, metadata: JSON.parse(r.t_metadata || '{}') },
      edge: { id: r.e_id, sourceId: r.source_id, targetId: r.target_id, type: r.e_type as EdgeType, metadata: JSON.parse(r.e_metadata || '{}') },
    }));
  }

  getStats(): { nodeCount: number; edgeCount: number; nodesByType: Record<string, number>; edgesByType: Record<string, number> } {
    const nodeCount = (this.db.prepare('SELECT COUNT(*) as count FROM nodes').get() as { count: number }).count;
    const edgeCount = (this.db.prepare('SELECT COUNT(*) as count FROM edges').get() as { count: number }).count;

    const nodesByType: Record<string, number> = {};
    const nodeRows = this.db.prepare('SELECT type, COUNT(*) as count FROM nodes GROUP BY type').all() as Array<{ type: string; count: number }>;
    for (const row of nodeRows) nodesByType[row.type] = row.count;

    const edgesByType: Record<string, number> = {};
    const edgeRows = this.db.prepare('SELECT type, COUNT(*) as count FROM edges GROUP BY type').all() as Array<{ type: string; count: number }>;
    for (const row of edgeRows) edgesByType[row.type] = row.count;

    return { nodeCount, edgeCount, nodesByType, edgesByType };
  }

  clear(): void {
    this.db.exec('DELETE FROM edges; DELETE FROM nodes;');
  }

  close(): void {
    this.db.close();
  }
}

interface DbNodeRow {
  id: string;
  name: string;
  type: string;
  file_path: string;
  metadata: string;
}

interface DbJoinRow {
  id: string;
  source_id: string;
  target_id: string;
  type: string;
  metadata: string;
  t_id: string;
  t_name: string;
  t_type: string;
  t_file_path: string;
  t_metadata: string;
}

interface DbSourceJoinRow {
  id: string;
  source_id: string;
  target_id: string;
  type: string;
  metadata: string;
  s_id: string;
  s_name: string;
  s_type: string;
  s_file_path: string;
  s_metadata: string;
}

interface DbFullJoinRow {
  e_id: string;
  source_id: string;
  target_id: string;
  e_type: string;
  e_metadata: string;
  s_id: string;
  s_name: string;
  s_type: string;
  s_file_path: string;
  s_metadata: string;
  t_id: string;
  t_name: string;
  t_type: string;
  t_file_path: string;
  t_metadata: string;
}

function rowToNode(row: DbNodeRow): GraphNode {
  return {
    id: row.id,
    name: row.name,
    type: row.type as NodeType,
    filePath: row.file_path,
    metadata: JSON.parse(row.metadata || '{}'),
  };
}
