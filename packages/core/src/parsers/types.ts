export type SalesforceMetadataType =
  | 'ApexClass'
  | 'ApexTrigger'
  | 'LightningComponentBundle'
  | 'AuraDefinitionBundle'
  | 'Flow'
  | 'CustomObject'
  | 'CustomField'
  | 'PermissionSet'
  | 'Profile';

export interface FileLocation {
  filePath: string;
  startLine?: number;
  endLine?: number;
}

export interface ParsedReference {
  name: string;
  type: SalesforceMetadataType | string;
  location?: FileLocation;
}

export interface ParsedMethod {
  name: string;
  returnType: string;
  parameters: Array<{ name: string; type: string }>;
  modifiers: string[];
  location: FileLocation;
  annotations: string[];
}

export interface ParsedProperty {
  name: string;
  type: string;
  modifiers: string[];
  location: FileLocation;
}

export interface ApexClassMeta {
  metadataType: 'ApexClass';
  name: string;
  filePath: string;
  isTest: boolean;
  isAbstract: boolean;
  isInterface: boolean;
  sharing: 'with' | 'without' | 'inherited' | 'none';
  parentClass?: string;
  interfaces: string[];
  methods: ParsedMethod[];
  properties: ParsedProperty[];
  innerClasses: string[];
  references: ParsedReference[];
  annotations: string[];
}

export interface ApexTriggerMeta {
  metadataType: 'ApexTrigger';
  name: string;
  filePath: string;
  sobject: string;
  events: string[];
  references: ParsedReference[];
}

export interface LwcComponentMeta {
  metadataType: 'LightningComponentBundle';
  name: string;
  filePath: string;
  jsFile?: string;
  htmlFile?: string;
  cssFile?: string;
  apiProperties: string[];
  wireAdapters: Array<{ adapter: string; config: Record<string, unknown> }>;
  imports: string[];
  childComponents: string[];
  apexImports: string[];
  references: ParsedReference[];
}

export interface AuraComponentMeta {
  metadataType: 'AuraDefinitionBundle';
  name: string;
  filePath: string;
  type: 'component' | 'application' | 'event' | 'interface';
  controller?: string;
  helper?: string;
  attributes: Array<{ name: string; type: string; required: boolean }>;
  events: Array<{ name: string; type: 'component' | 'application' }>;
  childComponents: string[];
  references: ParsedReference[];
}

export interface FlowMeta {
  metadataType: 'Flow';
  name: string;
  filePath: string;
  processType: string;
  triggerType?: string;
  triggerObject?: string;
  elements: Array<{ name: string; type: string }>;
  variables: Array<{ name: string; dataType: string; isInput: boolean; isOutput: boolean }>;
  apexActions: string[];
  subflows: string[];
  references: ParsedReference[];
}

export interface ObjectFieldMeta {
  metadataType: 'CustomObject' | 'CustomField';
  name: string;
  filePath: string;
  objectName: string;
  fields: Array<{
    name: string;
    type: string;
    referenceTo?: string;
    required: boolean;
    externalId: boolean;
  }>;
  validationRules: string[];
  recordTypes: string[];
  references: ParsedReference[];
}

export interface PermissionSetMeta {
  metadataType: 'PermissionSet' | 'Profile';
  name: string;
  filePath: string;
  objectPermissions: Array<{
    object: string;
    allowCreate: boolean;
    allowRead: boolean;
    allowEdit: boolean;
    allowDelete: boolean;
  }>;
  fieldPermissions: Array<{
    field: string;
    readable: boolean;
    editable: boolean;
  }>;
  classAccesses: Array<{ apexClass: string; enabled: boolean }>;
  pageAccesses: Array<{ apexPage: string; enabled: boolean }>;
  tabSettings: Array<{ tab: string; visibility: string }>;
  references: ParsedReference[];
}

export type ParsedMetadata =
  | ApexClassMeta
  | ApexTriggerMeta
  | LwcComponentMeta
  | AuraComponentMeta
  | FlowMeta
  | ObjectFieldMeta
  | PermissionSetMeta;

export interface Parser<T extends ParsedMetadata = ParsedMetadata> {
  canParse(filePath: string): boolean;
  parse(filePath: string, content: string): T;
}
