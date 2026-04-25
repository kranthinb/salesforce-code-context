import { readFile, readdir, stat, access } from 'node:fs/promises';
import { join, relative, extname } from 'node:path';
import { hashContent, diffHashes, type FileChange } from './merkle.js';
import { SnapshotStore, type CodebaseSnapshot } from './snapshot.js';

const SF_EXTENSIONS = new Set([
  '.cls', '.trigger', '.js', '.html', '.css', '.cmp',
  '.xml', '.object-meta.xml', '.field-meta.xml',
  '.flow-meta.xml', '.flow',
  '.permissionset-meta.xml', '.profile-meta.xml',
]);

const IGNORE_DIRS = new Set([
  'node_modules', '.sfdx', '.sf', 'dist', '.git', '.svn',
  '__tests__', '.cache', '.vscode', '.idea',
]);

function shouldIncludeFile(filePath: string): boolean {
  const ext = extname(filePath);
  if (SF_EXTENSIONS.has(ext)) return true;
  if (filePath.endsWith('-meta.xml')) return true;
  return false;
}

function shouldIgnoreDir(dirName: string): boolean {
  return IGNORE_DIRS.has(dirName) || dirName.startsWith('.');
}

export interface SyncResult {
  hasChanges: boolean;
  added: string[];
  modified: string[];
  removed: string[];
  unchanged: number;
  totalFiles: number;
}

export class FileSynchronizer {
  private snapshotStore: SnapshotStore;

  constructor(snapshotDir?: string) {
    this.snapshotStore = new SnapshotStore(snapshotDir);
  }

  async generateFileHashes(rootPath: string): Promise<Map<string, string>> {
    const hashes = new Map<string, string>();
    await this.walkDirectory(rootPath, rootPath, hashes);
    return hashes;
  }

  private async walkDirectory(
    currentPath: string,
    rootPath: string,
    hashes: Map<string, string>,
  ): Promise<void> {
    let entries;
    try {
      entries = await readdir(currentPath, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = join(currentPath, entry.name);

      if (entry.isDirectory()) {
        if (!shouldIgnoreDir(entry.name)) {
          await this.walkDirectory(fullPath, rootPath, hashes);
        }
        continue;
      }

      if (!entry.isFile()) continue;
      if (!shouldIncludeFile(entry.name)) continue;

      try {
        const content = await readFile(fullPath, 'utf-8');
        const relPath = relative(rootPath, fullPath);
        hashes.set(relPath, hashContent(content));
      } catch {
        // skip unreadable files
      }
    }
  }

  async checkForChanges(rootPath: string): Promise<SyncResult> {
    const currentHashes = await this.generateFileHashes(rootPath);
    const snapshot = await this.snapshotStore.load(rootPath);

    if (!snapshot) {
      return {
        hasChanges: true,
        added: [...currentHashes.keys()],
        modified: [],
        removed: [],
        unchanged: 0,
        totalFiles: currentHashes.size,
      };
    }

    const oldHashes = new Map(Object.entries(snapshot.fileHashes));
    const changes = diffHashes(oldHashes, currentHashes);

    const added = changes.filter(c => c.type === 'added').map(c => c.path);
    const modified = changes.filter(c => c.type === 'modified').map(c => c.path);
    const removed = changes.filter(c => c.type === 'removed').map(c => c.path);
    const unchanged = currentHashes.size - added.length - modified.length;

    return {
      hasChanges: changes.length > 0,
      added,
      modified,
      removed,
      unchanged,
      totalFiles: currentHashes.size,
    };
  }

  async saveSnapshot(rootPath: string, fileHashes: Map<string, string>, stats: { totalChunks: number; indexedFiles: number }): Promise<void> {
    const snapshot: CodebaseSnapshot = {
      rootPath,
      fileHashes: Object.fromEntries(fileHashes),
      indexedAt: new Date().toISOString(),
      totalChunks: stats.totalChunks,
      indexedFiles: stats.indexedFiles,
    };
    await this.snapshotStore.save(rootPath, snapshot);
  }

  async getSnapshot(rootPath: string): Promise<CodebaseSnapshot | null> {
    return this.snapshotStore.load(rootPath);
  }

  async deleteSnapshot(rootPath: string): Promise<void> {
    await this.snapshotStore.delete(rootPath);
  }

  async listSnapshots(): Promise<Map<string, CodebaseSnapshot>> {
    return this.snapshotStore.listAll();
  }
}
