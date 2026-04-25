import type { ParsedMetadata } from '../parsers/types.js';
import type { GraphNode, GraphEdge, NodeType, EdgeType } from './types.js';
import type { GraphStore } from './graph-store.js';

function nodeId(type: string, name: string): string {
  return `${type}:${name}`;
}

function edgeId(sourceId: string, targetId: string, type: string): string {
  return `${sourceId}->${targetId}[${type}]`;
}

function refTypeToNodeType(refType: string): NodeType {
  const map: Record<string, NodeType> = {
    ApexClass: 'ApexClass',
    ApexTrigger: 'ApexTrigger',
    LightningComponentBundle: 'LwcComponent',
    AuraDefinitionBundle: 'AuraComponent',
    Flow: 'Flow',
    CustomObject: 'CustomObject',
    CustomField: 'CustomField',
    PermissionSet: 'PermissionSet',
    Profile: 'Profile',
  };
  return map[refType] ?? 'ApexClass';
}

function metadataTypeToNodeType(metadataType: string): NodeType {
  return refTypeToNodeType(metadataType);
}

export class GraphBuilder {
  private store: GraphStore;

  constructor(store: GraphStore) {
    this.store = store;
  }

  addParsedMetadata(parsed: ParsedMetadata): void {
    const nType = metadataTypeToNodeType(parsed.metadataType);
    const nId = nodeId(nType, parsed.name);

    const node: GraphNode = {
      id: nId,
      name: parsed.name,
      type: nType,
      filePath: parsed.filePath,
    };
    this.store.addNode(node);

    const edges: GraphEdge[] = [];

    switch (parsed.metadataType) {
      case 'ApexClass':
        if (parsed.parentClass) {
          const targetId = nodeId('ApexClass', parsed.parentClass);
          this.ensureNode(targetId, parsed.parentClass, 'ApexClass');
          edges.push({ id: edgeId(nId, targetId, 'extends'), sourceId: nId, targetId, type: 'extends' });
        }
        for (const iface of parsed.interfaces) {
          const targetId = nodeId('ApexClass', iface);
          this.ensureNode(targetId, iface, 'ApexClass');
          edges.push({ id: edgeId(nId, targetId, 'implements'), sourceId: nId, targetId, type: 'implements' });
        }
        break;

      case 'ApexTrigger': {
        const objId = nodeId('CustomObject', parsed.sobject);
        this.ensureNode(objId, parsed.sobject, 'CustomObject');
        edges.push({ id: edgeId(nId, objId, 'triggers_on'), sourceId: nId, targetId: objId, type: 'triggers_on' });
        break;
      }

      case 'LightningComponentBundle':
        for (const child of parsed.childComponents) {
          const targetId = nodeId('LwcComponent', child);
          this.ensureNode(targetId, child, 'LwcComponent');
          edges.push({ id: edgeId(nId, targetId, 'child_component'), sourceId: nId, targetId, type: 'child_component' });
        }
        for (const apex of parsed.apexImports) {
          const className = apex.split('.')[0]!;
          const targetId = nodeId('ApexClass', className);
          this.ensureNode(targetId, className, 'ApexClass');
          edges.push({ id: edgeId(nId, targetId, 'apex_import'), sourceId: nId, targetId, type: 'apex_import' });
        }
        break;

      case 'AuraDefinitionBundle':
        for (const child of parsed.childComponents) {
          const targetId = nodeId('AuraComponent', child);
          this.ensureNode(targetId, child, 'AuraComponent');
          edges.push({ id: edgeId(nId, targetId, 'child_component'), sourceId: nId, targetId, type: 'child_component' });
        }
        if (parsed.controller) {
          const targetId = nodeId('ApexClass', parsed.controller);
          this.ensureNode(targetId, parsed.controller, 'ApexClass');
          edges.push({ id: edgeId(nId, targetId, 'calls'), sourceId: nId, targetId, type: 'calls' });
        }
        break;

      case 'Flow':
        for (const apex of parsed.apexActions) {
          const targetId = nodeId('ApexClass', apex);
          this.ensureNode(targetId, apex, 'ApexClass');
          edges.push({ id: edgeId(nId, targetId, 'calls'), sourceId: nId, targetId, type: 'calls' });
        }
        for (const sub of parsed.subflows) {
          const targetId = nodeId('Flow', sub);
          this.ensureNode(targetId, sub, 'Flow');
          edges.push({ id: edgeId(nId, targetId, 'subflow'), sourceId: nId, targetId, type: 'subflow' });
        }
        break;

      case 'PermissionSet':
      case 'Profile':
        for (const obj of parsed.objectPermissions) {
          const targetId = nodeId('CustomObject', obj.object);
          this.ensureNode(targetId, obj.object, 'CustomObject');
          edges.push({ id: edgeId(nId, targetId, 'grants_access'), sourceId: nId, targetId, type: 'grants_access' });
        }
        for (const cls of parsed.classAccesses.filter(c => c.enabled)) {
          const targetId = nodeId('ApexClass', cls.apexClass);
          this.ensureNode(targetId, cls.apexClass, 'ApexClass');
          edges.push({ id: edgeId(nId, targetId, 'grants_access'), sourceId: nId, targetId, type: 'grants_access' });
        }
        break;
    }

    for (const ref of ('references' in parsed ? parsed.references : [])) {
      const targetType = refTypeToNodeType(ref.type);
      const targetId = nodeId(targetType, ref.name);
      const eType: EdgeType = 'references';
      const eId = edgeId(nId, targetId, eType);
      if (!edges.some(e => e.id === eId)) {
        this.ensureNode(targetId, ref.name, targetType);
        edges.push({ id: eId, sourceId: nId, targetId, type: eType });
      }
    }

    if (edges.length > 0) {
      this.store.addEdges(edges);
    }
  }

  private ensureNode(id: string, name: string, type: NodeType): void {
    if (!this.store.getNode(id)) {
      this.store.addNode({ id, name, type, filePath: '' });
    }
  }
}
