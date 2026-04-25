import { basename } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { PermissionSetMeta, ParsedReference, Parser } from './types.js';

interface PermSetXml {
  PermissionSet?: PermissionContent;
  Profile?: PermissionContent;
}

interface PermissionContent {
  objectPermissions?: ObjPerm | ObjPerm[];
  fieldPermissions?: FieldPerm | FieldPerm[];
  classAccesses?: ClassAccess | ClassAccess[];
  pageAccesses?: PageAccess | PageAccess[];
  tabSettings?: TabSetting | TabSetting[];
  [key: string]: unknown;
}

interface ObjPerm {
  object?: string;
  allowCreate?: boolean | string;
  allowRead?: boolean | string;
  allowEdit?: boolean | string;
  allowDelete?: boolean | string;
}

interface FieldPerm {
  field?: string;
  readable?: boolean | string;
  editable?: boolean | string;
}

interface ClassAccess {
  apexClass?: string;
  enabled?: boolean | string;
}

interface PageAccess {
  apexPage?: string;
  enabled?: boolean | string;
}

interface TabSetting {
  tab?: string;
  visibility?: string;
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function toBool(value: boolean | string | undefined): boolean {
  return value === true || value === 'true';
}

export const permissionSetParser: Parser<PermissionSetMeta> = {
  canParse(filePath: string): boolean {
    return filePath.endsWith('.permissionset-meta.xml') ||
      filePath.endsWith('.profile-meta.xml');
  },

  parse(filePath: string, content: string): PermissionSetMeta {
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const parsed = parser.parse(content) as PermSetXml;

    const isProfile = filePath.endsWith('.profile-meta.xml');
    const data = isProfile ? parsed.Profile : parsed.PermissionSet;
    const name = basename(filePath).replace(/\.(permissionset|profile)-meta\.xml$/, '');
    const references: ParsedReference[] = [];

    const objectPermissions = toArray(data?.objectPermissions).map(o => {
      if (o.object) references.push({ name: o.object, type: 'CustomObject' });
      return {
        object: o.object ?? '',
        allowCreate: toBool(o.allowCreate),
        allowRead: toBool(o.allowRead),
        allowEdit: toBool(o.allowEdit),
        allowDelete: toBool(o.allowDelete),
      };
    });

    const fieldPermissions = toArray(data?.fieldPermissions).map(f => {
      if (f.field) references.push({ name: f.field.split('.')[0]!, type: 'CustomObject' });
      return {
        field: f.field ?? '',
        readable: toBool(f.readable),
        editable: toBool(f.editable),
      };
    });

    const classAccesses = toArray(data?.classAccesses).map(c => {
      if (c.apexClass) references.push({ name: c.apexClass, type: 'ApexClass' });
      return {
        apexClass: c.apexClass ?? '',
        enabled: toBool(c.enabled),
      };
    });

    const pageAccesses = toArray(data?.pageAccesses).map(p => ({
      apexPage: p.apexPage ?? '',
      enabled: toBool(p.enabled),
    }));

    const tabSettings = toArray(data?.tabSettings).map(t => ({
      tab: t.tab ?? '',
      visibility: t.visibility ?? 'DefaultOff',
    }));

    return {
      metadataType: isProfile ? 'Profile' : 'PermissionSet',
      name,
      filePath,
      objectPermissions,
      fieldPermissions,
      classAccesses,
      pageAccesses,
      tabSettings,
      references,
    };
  },
};
