import { basename } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { FlowMeta, ParsedReference, Parser } from './types.js';

interface FlowXml {
  Flow?: {
    processType?: string;
    start?: {
      triggerType?: string;
      object?: string;
      recordTriggerType?: string;
    };
    actionCalls?: FlowElement | FlowElement[];
    assignments?: FlowElement | FlowElement[];
    decisions?: FlowElement | FlowElement[];
    loops?: FlowElement | FlowElement[];
    recordCreates?: FlowElement | FlowElement[];
    recordUpdates?: FlowElement | FlowElement[];
    recordDeletes?: FlowElement | FlowElement[];
    recordLookups?: FlowElement | FlowElement[];
    screens?: FlowElement | FlowElement[];
    subflows?: FlowElement | FlowElement[];
    variables?: FlowVariable | FlowVariable[];
    formulas?: FlowElement | FlowElement[];
    [key: string]: unknown;
  };
}

interface FlowElement {
  name?: string;
  label?: string;
  actionName?: string;
  actionType?: string;
  flowName?: string;
  object?: string;
  [key: string]: unknown;
}

interface FlowVariable {
  name?: string;
  dataType?: string;
  isInput?: boolean | string;
  isOutput?: boolean | string;
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

export const flowParser: Parser<FlowMeta> = {
  canParse(filePath: string): boolean {
    return filePath.endsWith('.flow-meta.xml') || filePath.endsWith('.flow');
  },

  parse(filePath: string, content: string): FlowMeta {
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const parsed = parser.parse(content) as FlowXml;
    const flow = parsed.Flow;

    const name = basename(filePath).replace(/\.(flow-meta\.xml|flow)$/, '');
    const references: ParsedReference[] = [];
    const elements: Array<{ name: string; type: string }> = [];

    const elementTypes = [
      'actionCalls', 'assignments', 'decisions', 'loops',
      'recordCreates', 'recordUpdates', 'recordDeletes', 'recordLookups',
      'screens', 'subflows', 'formulas',
    ] as const;

    for (const elementType of elementTypes) {
      for (const el of toArray(flow?.[elementType] as FlowElement | FlowElement[] | undefined)) {
        if (el.name) {
          elements.push({ name: el.name, type: elementType });
        }
        if (el.object) {
          references.push({ name: el.object, type: 'CustomObject' });
        }
      }
    }

    const apexActions: string[] = [];
    for (const action of toArray(flow?.actionCalls)) {
      if (action.actionType === 'apex' && action.actionName) {
        apexActions.push(action.actionName);
        references.push({ name: action.actionName, type: 'ApexClass' });
      }
    }

    const subflows: string[] = [];
    for (const sub of toArray(flow?.subflows)) {
      if (sub.flowName) {
        subflows.push(sub.flowName);
        references.push({ name: sub.flowName, type: 'Flow' });
      }
    }

    const variables = toArray(flow?.variables).map(v => ({
      name: v.name ?? '',
      dataType: v.dataType ?? 'String',
      isInput: v.isInput === true || v.isInput === 'true',
      isOutput: v.isOutput === true || v.isOutput === 'true',
    }));

    if (flow?.start?.object) {
      references.push({ name: flow.start.object, type: 'CustomObject' });
    }

    return {
      metadataType: 'Flow',
      name,
      filePath,
      processType: flow?.processType ?? 'AutoLaunchedFlow',
      triggerType: flow?.start?.triggerType,
      triggerObject: flow?.start?.object,
      elements,
      variables,
      apexActions,
      subflows,
      references,
    };
  },
};
