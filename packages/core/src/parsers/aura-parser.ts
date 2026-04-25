import { basename, dirname, extname } from 'node:path';
import type { AuraComponentMeta, ParsedReference, Parser } from './types.js';

export const auraParser: Parser<AuraComponentMeta> = {
  canParse(filePath: string): boolean {
    const dir = dirname(filePath);
    const parentDir = dirname(dir);
    return basename(parentDir) === 'aura' && extname(filePath) === '.cmp';
  },

  parse(filePath: string, content: string): AuraComponentMeta {
    const componentName = basename(dirname(filePath));
    const bundleDir = dirname(filePath);

    const typeMatch = content.match(/<aura:(component|application|event|interface)/i);
    const type = (typeMatch?.[1]?.toLowerCase() ?? 'component') as AuraComponentMeta['type'];

    const attributes: AuraComponentMeta['attributes'] = [];
    const attrRegex = /<aura:attribute\s+[^>]*name\s*=\s*["'](\w+)["'][^>]*type\s*=\s*["']([^"']+)["'][^>]*/gi;
    let match;
    while ((match = attrRegex.exec(content)) !== null) {
      const required = /required\s*=\s*["']true["']/i.test(match[0]);
      attributes.push({ name: match[1]!, type: match[2]!, required });
    }

    const attrRegex2 = /<aura:attribute\s+[^>]*type\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["'](\w+)["'][^>]*/gi;
    while ((match = attrRegex2.exec(content)) !== null) {
      if (!attributes.some(a => a.name === match![2])) {
        const required = /required\s*=\s*["']true["']/i.test(match[0]);
        attributes.push({ name: match[2]!, type: match[1]!, required });
      }
    }

    const events: AuraComponentMeta['events'] = [];
    const registerRegex = /<aura:registerEvent\s+[^>]*name\s*=\s*["'](\w+)["'][^>]*type\s*=\s*["']([^"']+)["']/gi;
    while ((match = registerRegex.exec(content)) !== null) {
      const eventType = match[2]!.includes('APPLICATION') ? 'application' : 'component';
      events.push({ name: match[1]!, type: eventType as 'component' | 'application' });
    }

    const childComponents: string[] = [];
    const references: ParsedReference[] = [];

    const cTagRegex = /<c:(\w+)/g;
    while ((match = cTagRegex.exec(content)) !== null) {
      if (!childComponents.includes(match[1]!)) {
        childComponents.push(match[1]!);
        references.push({ name: match[1]!, type: 'AuraDefinitionBundle' });
      }
    }

    const lightningTagRegex = /<lightning:(\w+)/g;
    while ((match = lightningTagRegex.exec(content)) !== null) {
      const name = `lightning:${match[1]}`;
      if (!childComponents.includes(name)) {
        childComponents.push(name);
      }
    }

    const controllerMatch = content.match(/controller\s*=\s*["'](\w+)["']/i);

    return {
      metadataType: 'AuraDefinitionBundle',
      name: componentName,
      filePath: bundleDir,
      type,
      controller: controllerMatch?.[1],
      attributes,
      events,
      childComponents,
      references,
    };
  },
};
