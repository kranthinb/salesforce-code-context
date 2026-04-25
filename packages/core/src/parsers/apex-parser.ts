import { basename } from 'node:path';
import type { ApexClassMeta, ApexTriggerMeta, FileLocation, ParsedMethod, ParsedProperty, ParsedReference, Parser } from './types.js';

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

function extractAnnotations(source: string, position: number): string[] {
  const before = source.slice(0, position);
  const lines = before.split('\n');
  const annotations: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i]!.trim();
    if (trimmed.startsWith('@')) {
      annotations.push(trimmed.split('(')[0]!.trim());
    } else if (trimmed.length > 0) {
      break;
    }
  }
  return annotations.reverse();
}

function lineNumber(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

export const apexClassParser: Parser<ApexClassMeta> = {
  canParse(filePath: string): boolean {
    return filePath.endsWith('.cls');
  },

  parse(filePath: string, content: string): ApexClassMeta {
    const stripped = stripComments(content);
    const name = basename(filePath, '.cls');

    const classMatch = stripped.match(
      /\b((?:public|private|global)\s+)?(?:(virtual|abstract)\s+)?(?:(with|without|inherited)\s+sharing\s+)?(class|interface)\s+(\w+)(?:\s+extends\s+(\w+))?(?:\s+implements\s+([\w\s,]+))?/i
    );

    const isInterface = classMatch?.[4]?.toLowerCase() === 'interface';
    const isAbstract = classMatch?.[2]?.toLowerCase() === 'abstract';
    const parentClass = classMatch?.[6];
    const interfaces = classMatch?.[7]?.split(',').map(s => s.trim()).filter(Boolean) ?? [];

    let sharing: ApexClassMeta['sharing'] = 'none';
    if (classMatch?.[3]) {
      const s = classMatch[3].toLowerCase();
      if (s === 'with') sharing = 'with';
      else if (s === 'without') sharing = 'without';
      else if (s === 'inherited') sharing = 'inherited';
    }

    const classAnnotations = classMatch ? extractAnnotations(content, classMatch.index!) : [];
    const isTest = classAnnotations.some(a => a.toLowerCase() === '@istest') ||
      name.toLowerCase().includes('test');

    const methods: ParsedMethod[] = [];
    const methodRegex = /(?:(@\w+(?:\([^)]*\))?)\s+)*((?:public|private|protected|global)\s+)?(?:(static|override|virtual|abstract|testMethod)\s+)*(\w+(?:<[\w,<>\s]+>)?)\s+(\w+)\s*\(([^)]*)\)\s*\{/gi;
    let methodMatch;
    while ((methodMatch = methodRegex.exec(stripped)) !== null) {
      const methodName = methodMatch[5]!;
      if (methodName === name) continue; // constructor captured separately if needed
      const returnType = methodMatch[4]!;
      const paramsStr = methodMatch[6] ?? '';
      const parameters = paramsStr
        .split(',')
        .map(p => p.trim())
        .filter(Boolean)
        .map(p => {
          const parts = p.split(/\s+/);
          return { name: parts[parts.length - 1]!, type: parts.slice(0, -1).join(' ') };
        });

      const modifiers: string[] = [];
      if (methodMatch[2]) modifiers.push(methodMatch[2].trim());
      if (methodMatch[3]) modifiers.push(methodMatch[3].trim());

      const loc: FileLocation = {
        filePath,
        startLine: lineNumber(stripped, methodMatch.index),
      };

      methods.push({
        name: methodName,
        returnType,
        parameters,
        modifiers,
        location: loc,
        annotations: extractAnnotations(stripped, methodMatch.index),
      });
    }

    const properties: ParsedProperty[] = [];
    const propRegex = /(?:public|private|protected|global)\s+(?:static\s+)?(\w+(?:<[\w,<>\s]+>)?)\s+(\w+)\s*[{;=]/gi;
    let propMatch;
    while ((propMatch = propRegex.exec(stripped)) !== null) {
      const propType = propMatch[1]!;
      const propName = propMatch[2]!;
      if (methods.some(m => m.name === propName)) continue;
      if (['class', 'interface', 'void', 'return', 'if', 'for', 'while'].includes(propType.toLowerCase())) continue;

      properties.push({
        name: propName,
        type: propType,
        modifiers: [],
        location: { filePath, startLine: lineNumber(stripped, propMatch.index) },
      });
    }

    const innerClasses: string[] = [];
    const innerClassRegex = /\b(?:public|private|global)\s+(?:virtual\s+|abstract\s+)?class\s+(\w+)/gi;
    let innerMatch;
    let firstSkipped = false;
    while ((innerMatch = innerClassRegex.exec(stripped)) !== null) {
      if (!firstSkipped) { firstSkipped = true; continue; }
      innerClasses.push(innerMatch[1]!);
    }

    const references = extractReferences(stripped, filePath);

    return {
      metadataType: 'ApexClass',
      name,
      filePath,
      isTest,
      isAbstract,
      isInterface,
      sharing,
      parentClass,
      interfaces,
      methods,
      properties,
      innerClasses,
      references,
      annotations: classAnnotations,
    };
  },
};

export const apexTriggerParser: Parser<ApexTriggerMeta> = {
  canParse(filePath: string): boolean {
    return filePath.endsWith('.trigger');
  },

  parse(filePath: string, content: string): ApexTriggerMeta {
    const stripped = stripComments(content);
    const name = basename(filePath, '.trigger');

    const triggerMatch = stripped.match(
      /trigger\s+(\w+)\s+on\s+(\w+)\s*\(([^)]+)\)/i
    );

    const sobject = triggerMatch?.[2] ?? 'Unknown';
    const events = triggerMatch?.[3]
      ?.split(',')
      .map(e => e.trim().toLowerCase())
      .filter(Boolean) ?? [];

    const references = extractReferences(stripped, filePath);

    return {
      metadataType: 'ApexTrigger',
      name: triggerMatch?.[1] ?? name,
      filePath,
      sobject,
      events,
      references,
    };
  },
};

function extractReferences(source: string, filePath: string): ParsedReference[] {
  const refs: ParsedReference[] = [];
  const seen = new Set<string>();

  const soqlMatch = source.matchAll(/FROM\s+(\w+)/gi);
  for (const m of soqlMatch) {
    const objName = m[1]!;
    if (!seen.has(objName)) {
      seen.add(objName);
      refs.push({ name: objName, type: 'CustomObject', location: { filePath, startLine: lineNumber(source, m.index) } });
    }
  }

  const typeRefs = source.matchAll(/\b([A-Z]\w+)\.\(?/g);
  for (const m of typeRefs) {
    const refName = m[1]!;
    if (!seen.has(refName) && !['System', 'Math', 'String', 'Integer', 'Boolean', 'Date', 'Datetime', 'Decimal', 'Double', 'Long', 'List', 'Set', 'Map', 'Test', 'JSON', 'Database', 'Schema', 'Type', 'Trigger', 'UserInfo', 'Limits', 'Http', 'HttpRequest', 'HttpResponse', 'RestRequest', 'RestResponse', 'Blob', 'Crypto', 'EncodingUtil', 'Pattern', 'Matcher', 'Id', 'SObject', 'DmlException', 'QueryException', 'Exception', 'Assert'].includes(refName)) {
      seen.add(refName);
      refs.push({ name: refName, type: 'ApexClass' });
    }
  }

  return refs;
}
