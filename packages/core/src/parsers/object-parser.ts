import { basename, dirname } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { ObjectFieldMeta, ParsedReference, Parser } from './types.js';

interface ObjectXml {
  CustomObject?: {
    fields?: FieldXml | FieldXml[];
    validationRules?: ValidationRuleXml | ValidationRuleXml[];
    recordTypes?: RecordTypeXml | RecordTypeXml[];
    [key: string]: unknown;
  };
}

interface FieldXml {
  fullName?: string;
  type?: string;
  referenceTo?: string;
  required?: boolean | string;
  externalId?: boolean | string;
  [key: string]: unknown;
}

interface SingleFieldXml {
  CustomField?: FieldXml;
}

interface ValidationRuleXml {
  fullName?: string;
}

interface RecordTypeXml {
  fullName?: string;
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function toBool(value: boolean | string | undefined): boolean {
  return value === true || value === 'true';
}

export const objectParser: Parser<ObjectFieldMeta> = {
  canParse(filePath: string): boolean {
    return filePath.endsWith('.object-meta.xml') ||
      filePath.endsWith('.field-meta.xml');
  },

  parse(filePath: string, content: string): ObjectFieldMeta {
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const references: ParsedReference[] = [];

    if (filePath.endsWith('.field-meta.xml')) {
      return parseFieldFile(filePath, content, parser, references);
    }

    return parseObjectFile(filePath, content, parser, references);
  },
};

function parseObjectFile(
  filePath: string,
  content: string,
  xmlParser: XMLParser,
  references: ParsedReference[],
): ObjectFieldMeta {
  const parsed = xmlParser.parse(content) as ObjectXml;
  const obj = parsed.CustomObject;
  const objectName = basename(filePath).replace('.object-meta.xml', '');

  const fields = toArray(obj?.fields).map(f => {
    if (f.referenceTo) {
      references.push({ name: f.referenceTo, type: 'CustomObject' });
    }
    return {
      name: f.fullName ?? '',
      type: f.type ?? 'Text',
      referenceTo: f.referenceTo,
      required: toBool(f.required),
      externalId: toBool(f.externalId),
    };
  });

  const validationRules = toArray(obj?.validationRules).map(v => v.fullName ?? '').filter(Boolean);
  const recordTypes = toArray(obj?.recordTypes).map(r => r.fullName ?? '').filter(Boolean);

  return {
    metadataType: 'CustomObject',
    name: objectName,
    filePath,
    objectName,
    fields,
    validationRules,
    recordTypes,
    references,
  };
}

function parseFieldFile(
  filePath: string,
  content: string,
  xmlParser: XMLParser,
  references: ParsedReference[],
): ObjectFieldMeta {
  const parsed = xmlParser.parse(content) as SingleFieldXml;
  const field = parsed.CustomField;
  const fieldApiName = basename(filePath).replace('.field-meta.xml', '');
  const objectName = basename(dirname(dirname(filePath)));

  if (field?.referenceTo) {
    references.push({ name: field.referenceTo, type: 'CustomObject' });
  }

  return {
    metadataType: 'CustomField',
    name: `${objectName}.${fieldApiName}`,
    filePath,
    objectName,
    fields: [{
      name: fieldApiName,
      type: field?.type ?? 'Text',
      referenceTo: field?.referenceTo,
      required: toBool(field?.required),
      externalId: toBool(field?.externalId),
    }],
    validationRules: [],
    recordTypes: [],
    references,
  };
}
