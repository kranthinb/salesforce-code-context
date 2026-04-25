import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

export interface CodebaseSnapshot {
  rootPath: string;
  fileHashes: Record<string, string>;
  indexedAt: string;
  totalChunks: number;
  indexedFiles: number;
}

function pathToKey(rootPath: string): string {
  return createHash('sha256').update(rootPath).digest('hex').slice(0, 16);
}

export class SnapshotStore {
  private dir: string;

  constructor(dir?: string) {
    this.dir = dir ?? join(homedir(), '.sfcontext', 'snapshots');
  }

  private async ensureDir(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  private filePath(rootPath: string): string {
    return join(this.dir, `${pathToKey(rootPath)}.json`);
  }

  async save(rootPath: string, snapshot: CodebaseSnapshot): Promise<void> {
    await this.ensureDir();
    await writeFile(this.filePath(rootPath), JSON.stringify(snapshot, null, 2), 'utf-8');
  }

  async load(rootPath: string): Promise<CodebaseSnapshot | null> {
    try {
      const content = await readFile(this.filePath(rootPath), 'utf-8');
      return JSON.parse(content) as CodebaseSnapshot;
    } catch {
      return null;
    }
  }

  async delete(rootPath: string): Promise<void> {
    try {
      await unlink(this.filePath(rootPath));
    } catch {
      // doesn't exist, fine
    }
  }

  async listAll(): Promise<Map<string, CodebaseSnapshot>> {
    await this.ensureDir();
    const results = new Map<string, CodebaseSnapshot>();

    try {
      const files = await readdir(this.dir);
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        try {
          const content = await readFile(join(this.dir, file), 'utf-8');
          const snapshot = JSON.parse(content) as CodebaseSnapshot;
          results.set(snapshot.rootPath, snapshot);
        } catch {
          // skip corrupt snapshots
        }
      }
    } catch {
      // dir doesn't exist yet
    }

    return results;
  }
}
