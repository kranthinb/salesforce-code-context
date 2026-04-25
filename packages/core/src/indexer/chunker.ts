import type { ParsedMetadata } from '../parsers/types.js';
import type { Chunk } from './types.js';

const MAX_CHUNK_SIZE = 2500;

function makeId(metadataType: string, name: string, suffix?: string): string {
  const base = `${metadataType}:${name}`;
  return suffix ? `${base}:${suffix}` : base;
}

function metaToRecord(obj: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && value !== null && typeof value !== 'object') {
      result[key] = String(value);
    }
  }
  return result;
}

function detectLanguage(filePath: string): string {
  if (filePath.endsWith('.cls') || filePath.endsWith('.trigger')) return 'apex';
  if (filePath.endsWith('.js')) return 'javascript';
  if (filePath.endsWith('.html')) return 'html';
  if (filePath.endsWith('.css')) return 'css';
  if (filePath.endsWith('.cmp') || filePath.endsWith('.xml')) return 'xml';
  return 'text';
}

function extractLines(source: string, startLine?: number, endLine?: number): string {
  if (!startLine) return source;
  const lines = source.split('\n');
  const start = Math.max(0, startLine - 1);
  const end = endLine ? Math.min(lines.length, endLine) : lines.length;
  return lines.slice(start, end).join('\n');
}

function extractMethodBody(source: string, methodName: string, startLine: number): string {
  const lines = source.split('\n');
  const startIdx = Math.max(0, startLine - 1);
  let braceCount = 0;
  let started = false;
  let endIdx = startIdx;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i]!;
    for (const char of line) {
      if (char === '{') { braceCount++; started = true; }
      if (char === '}') braceCount--;
    }
    endIdx = i;
    if (started && braceCount <= 0) break;
  }

  const code = lines.slice(startIdx, endIdx + 1).join('\n');
  return code.length > MAX_CHUNK_SIZE ? code.slice(0, MAX_CHUNK_SIZE) + '\n// ... truncated' : code;
}

export function chunkParsedMetadata(parsed: ParsedMetadata, sourceCode: string): Chunk[] {
  switch (parsed.metadataType) {
    case 'ApexClass': return chunkApexClass(parsed, sourceCode);
    case 'ApexTrigger': return chunkApexTrigger(parsed, sourceCode);
    case 'LightningComponentBundle': return chunkLwc(parsed, sourceCode);
    case 'AuraDefinitionBundle': return chunkAura(parsed, sourceCode);
    case 'Flow': return chunkFlow(parsed, sourceCode);
    case 'CustomObject':
    case 'CustomField': return chunkObject(parsed, sourceCode);
    case 'PermissionSet':
    case 'Profile': return chunkPermissions(parsed, sourceCode);
    default: return [];
  }
}

function chunkApexClass(parsed: ParsedMetadata & { metadataType: 'ApexClass' }, sourceCode: string): Chunk[] {
  const chunks: Chunk[] = [];
  const lang = 'apex';
  const baseMetadata = metaToRecord({
    isTest: parsed.isTest,
    isAbstract: parsed.isAbstract,
    isInterface: parsed.isInterface,
    sharing: parsed.sharing,
    parentClass: parsed.parentClass,
  });

  const header = [
    `Apex ${parsed.isInterface ? 'Interface' : 'Class'}: ${parsed.name}`,
    parsed.parentClass ? `extends ${parsed.parentClass}` : '',
    parsed.interfaces.length ? `implements ${parsed.interfaces.join(', ')}` : '',
    `Sharing: ${parsed.sharing}`,
    parsed.annotations.length ? `Annotations: ${parsed.annotations.join(', ')}` : '',
    `Methods: ${parsed.methods.map(m => m.name).join(', ')}`,
    parsed.references.length ? `References: ${parsed.references.map(r => r.name).join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const classCode = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n// ... truncated'
    : sourceCode;

  chunks.push({
    id: makeId('ApexClass', parsed.name),
    content: `${header}\n\n${classCode}`,
    sourceCode: classCode,
    language: lang,
    metadataType: 'ApexClass',
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'class',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: baseMetadata,
  });

  for (const method of parsed.methods) {
    const methodCode = method.location.startLine
      ? extractMethodBody(sourceCode, method.name, method.location.startLine)
      : '';

    const methodHeader = [
      `Method: ${parsed.name}.${method.name}`,
      `Returns: ${method.returnType}`,
      `Parameters: ${method.parameters.map(p => `${p.type} ${p.name}`).join(', ') || 'none'}`,
      `Modifiers: ${method.modifiers.join(' ')}`,
      method.annotations.length ? `Annotations: ${method.annotations.join(', ')}` : '',
    ].filter(Boolean).join('\n');

    chunks.push({
      id: makeId('ApexClass', parsed.name, method.name),
      content: `${methodHeader}\n\n${methodCode}`,
      sourceCode: methodCode,
      language: lang,
      metadataType: 'ApexClass',
      sourceName: parsed.name,
      filePath: parsed.filePath,
      chunkType: 'method',
      startLine: method.location.startLine,
      metadata: { ...baseMetadata, methodName: method.name },
    });
  }

  return chunks;
}

function chunkApexTrigger(parsed: ParsedMetadata & { metadataType: 'ApexTrigger' }, sourceCode: string): Chunk[] {
  const header = [
    `Apex Trigger: ${parsed.name} on ${parsed.sobject}`,
    `Events: ${parsed.events.join(', ')}`,
    parsed.references.length ? `References: ${parsed.references.map(r => r.name).join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const code = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n// ... truncated'
    : sourceCode;

  return [{
    id: makeId('ApexTrigger', parsed.name),
    content: `${header}\n\n${code}`,
    sourceCode: code,
    language: 'apex',
    metadataType: 'ApexTrigger',
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'trigger',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: { sobject: parsed.sobject, events: parsed.events.join(',') },
  }];
}

function chunkLwc(parsed: ParsedMetadata & { metadataType: 'LightningComponentBundle' }, sourceCode: string): Chunk[] {
  const lang = detectLanguage(parsed.jsFile ?? parsed.htmlFile ?? parsed.filePath);
  const header = [
    `LWC Component: ${parsed.name}`,
    parsed.apiProperties.length ? `@api properties: ${parsed.apiProperties.join(', ')}` : '',
    parsed.wireAdapters.length ? `@wire adapters: ${parsed.wireAdapters.map(w => w.adapter).join(', ')}` : '',
    parsed.apexImports.length ? `Apex imports: ${parsed.apexImports.join(', ')}` : '',
    parsed.childComponents.length ? `Child components: ${parsed.childComponents.join(', ')}` : '',
    parsed.references.length ? `References: ${parsed.references.map(r => r.name).join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const code = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n// ... truncated'
    : sourceCode;

  return [{
    id: makeId('LWC', parsed.name, lang),
    content: `${header}\n\n${code}`,
    sourceCode: code,
    language: lang,
    metadataType: 'LightningComponentBundle',
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'component',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: metaToRecord({
      apiProperties: parsed.apiProperties.join(','),
      apexImports: parsed.apexImports.join(','),
    }),
  }];
}

function chunkAura(parsed: ParsedMetadata & { metadataType: 'AuraDefinitionBundle' }, sourceCode: string): Chunk[] {
  const header = [
    `Aura ${parsed.type}: ${parsed.name}`,
    parsed.controller ? `Controller: ${parsed.controller}` : '',
    parsed.attributes.length ? `Attributes: ${parsed.attributes.map(a => `${a.name}:${a.type}`).join(', ')}` : '',
    parsed.events.length ? `Events: ${parsed.events.map(e => e.name).join(', ')}` : '',
    parsed.childComponents.length ? `Child components: ${parsed.childComponents.join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const code = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n// ... truncated'
    : sourceCode;

  return [{
    id: makeId('Aura', parsed.name),
    content: `${header}\n\n${code}`,
    sourceCode: code,
    language: 'xml',
    metadataType: 'AuraDefinitionBundle',
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'component',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: metaToRecord({ type: parsed.type, controller: parsed.controller ?? '' }),
  }];
}

function chunkFlow(parsed: ParsedMetadata & { metadataType: 'Flow' }, sourceCode: string): Chunk[] {
  const header = [
    `Flow: ${parsed.name}`,
    `Process Type: ${parsed.processType}`,
    parsed.triggerType ? `Trigger: ${parsed.triggerType} on ${parsed.triggerObject ?? 'N/A'}` : '',
    `Elements (${parsed.elements.length}): ${parsed.elements.map(e => `${e.name}[${e.type}]`).join(', ')}`,
    parsed.apexActions.length ? `Apex Actions: ${parsed.apexActions.join(', ')}` : '',
    parsed.subflows.length ? `Subflows: ${parsed.subflows.join(', ')}` : '',
    parsed.variables.length ? `Variables: ${parsed.variables.map(v => `${v.name}:${v.dataType}`).join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const code = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n<!-- ... truncated -->'
    : sourceCode;

  return [{
    id: makeId('Flow', parsed.name),
    content: `${header}\n\n${code}`,
    sourceCode: code,
    language: 'xml',
    metadataType: 'Flow',
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'flow',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: metaToRecord({
      processType: parsed.processType,
      triggerType: parsed.triggerType ?? '',
      triggerObject: parsed.triggerObject ?? '',
    }),
  }];
}

function chunkObject(parsed: ParsedMetadata & { metadataType: 'CustomObject' | 'CustomField' }, sourceCode: string): Chunk[] {
  const chunks: Chunk[] = [];

  const header = [
    `${parsed.metadataType}: ${parsed.name}`,
    parsed.fields.length ? `Fields: ${parsed.fields.map(f => `${f.name}(${f.type})`).join(', ')}` : '',
    parsed.validationRules.length ? `Validation Rules: ${parsed.validationRules.join(', ')}` : '',
    parsed.recordTypes.length ? `Record Types: ${parsed.recordTypes.join(', ')}` : '',
    parsed.references.length ? `References: ${parsed.references.map(r => r.name).join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const code = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n<!-- ... truncated -->'
    : sourceCode;

  chunks.push({
    id: makeId(parsed.metadataType, parsed.name),
    content: `${header}\n\n${code}`,
    sourceCode: code,
    language: 'xml',
    metadataType: parsed.metadataType,
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'object',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: metaToRecord({ objectName: parsed.objectName }),
  });

  return chunks;
}

function chunkPermissions(parsed: ParsedMetadata & { metadataType: 'PermissionSet' | 'Profile' }, sourceCode: string): Chunk[] {
  const header = [
    `${parsed.metadataType}: ${parsed.name}`,
    parsed.objectPermissions.length ? `Object Permissions: ${parsed.objectPermissions.map(o => o.object).join(', ')}` : '',
    parsed.fieldPermissions.length ? `Field Permissions: ${parsed.fieldPermissions.length} fields` : '',
    parsed.classAccesses.length ? `Apex Classes: ${parsed.classAccesses.filter(c => c.enabled).map(c => c.apexClass).join(', ')}` : '',
  ].filter(Boolean).join('\n');

  const code = sourceCode.length > MAX_CHUNK_SIZE
    ? sourceCode.slice(0, MAX_CHUNK_SIZE) + '\n<!-- ... truncated -->'
    : sourceCode;

  return [{
    id: makeId(parsed.metadataType, parsed.name),
    content: `${header}\n\n${code}`,
    sourceCode: code,
    language: 'xml',
    metadataType: parsed.metadataType,
    sourceName: parsed.name,
    filePath: parsed.filePath,
    chunkType: 'permission',
    startLine: 1,
    endLine: sourceCode.split('\n').length,
    metadata: metaToRecord({ type: parsed.metadataType }),
  }];
}
