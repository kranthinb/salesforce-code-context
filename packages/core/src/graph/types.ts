export type NodeType =
  | 'ApexClass'
  | 'ApexTrigger'
  | 'LwcComponent'
  | 'AuraComponent'
  | 'Flow'
  | 'CustomObject'
  | 'CustomField'
  | 'PermissionSet'
  | 'Profile';

export type EdgeType =
  | 'extends'
  | 'implements'
  | 'calls'
  | 'references'
  | 'triggers_on'
  | 'uses_field'
  | 'lookup_to'
  | 'child_component'
  | 'apex_import'
  | 'subflow'
  | 'grants_access';

export interface GraphNode {
  id: string;
  name: string;
  type: NodeType;
  filePath: string;
  metadata?: Record<string, string>;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  type: EdgeType;
  metadata?: Record<string, string>;
}

export interface ImpactResult {
  node: GraphNode;
  depth: number;
  path: string[];
}

export interface DependencyResult {
  node: GraphNode;
  depth: number;
  edgeType: EdgeType;
}
