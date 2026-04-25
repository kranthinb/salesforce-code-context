import { createHash } from 'node:crypto';

export interface MerkleNode {
  hash: string;
  path: string;
  children?: Map<string, MerkleNode>;
}

export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export function buildMerkleTree(fileHashes: Map<string, string>): MerkleNode {
  const root: MerkleNode = { hash: '', path: '/', children: new Map() };

  for (const [filePath, hash] of fileHashes) {
    const parts = filePath.split('/').filter(Boolean);
    let current = root;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (!current.children) current.children = new Map();

      if (!current.children.has(part)) {
        current.children.set(part, {
          hash: i === parts.length - 1 ? hash : '',
          path: parts.slice(0, i + 1).join('/'),
          children: i < parts.length - 1 ? new Map() : undefined,
        });
      }

      current = current.children.get(part)!;
    }
  }

  computeHashes(root);
  return root;
}

function computeHashes(node: MerkleNode): string {
  if (!node.children || node.children.size === 0) {
    return node.hash;
  }

  const childHashes: string[] = [];
  for (const [name, child] of [...node.children.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    childHashes.push(`${name}:${computeHashes(child)}`);
  }

  node.hash = createHash('sha256').update(childHashes.join('|')).digest('hex');
  return node.hash;
}

export interface FileChange {
  path: string;
  type: 'added' | 'modified' | 'removed';
}

export function diffHashes(
  oldHashes: Map<string, string>,
  newHashes: Map<string, string>,
): FileChange[] {
  const changes: FileChange[] = [];

  for (const [path, newHash] of newHashes) {
    const oldHash = oldHashes.get(path);
    if (!oldHash) {
      changes.push({ path, type: 'added' });
    } else if (oldHash !== newHash) {
      changes.push({ path, type: 'modified' });
    }
  }

  for (const path of oldHashes.keys()) {
    if (!newHashes.has(path)) {
      changes.push({ path, type: 'removed' });
    }
  }

  return changes;
}
