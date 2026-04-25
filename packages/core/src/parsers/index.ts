import type { Parser, ParsedMetadata } from './types.js';
import { apexClassParser, apexTriggerParser } from './apex-parser.js';
import { lwcParser } from './lwc-parser.js';
import { auraParser } from './aura-parser.js';
import { flowParser } from './flow-parser.js';
import { objectParser } from './object-parser.js';
import { permissionSetParser } from './permission-parser.js';

export const allParsers: Parser[] = [
  apexClassParser,
  apexTriggerParser,
  lwcParser,
  auraParser,
  flowParser,
  objectParser,
  permissionSetParser,
];

export function findParser(filePath: string): Parser | undefined {
  return allParsers.find(p => p.canParse(filePath));
}

export function parseFile(filePath: string, content: string): ParsedMetadata | null {
  const parser = findParser(filePath);
  if (!parser) return null;
  return parser.parse(filePath, content);
}

export { apexClassParser, apexTriggerParser } from './apex-parser.js';
export { lwcParser } from './lwc-parser.js';
export { auraParser } from './aura-parser.js';
export { flowParser } from './flow-parser.js';
export { objectParser } from './object-parser.js';
export { permissionSetParser } from './permission-parser.js';
export type * from './types.js';
