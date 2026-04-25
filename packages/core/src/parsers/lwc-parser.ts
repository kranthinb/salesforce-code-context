import { basename, dirname, join, extname } from 'node:path';
import type { LwcComponentMeta, ParsedReference, Parser } from './types.js';

export const lwcParser: Parser<LwcComponentMeta> = {
  canParse(filePath: string): boolean {
    const dir = dirname(filePath);
    const parentDir = dirname(dir);
    return (basename(parentDir) === 'lwc') &&
      ['.js', '.html', '.css'].includes(extname(filePath));
  },

  parse(filePath: string, content: string): LwcComponentMeta {
    const ext = extname(filePath);
    const componentName = basename(dirname(filePath));
    const bundleDir = dirname(filePath);

    const meta: LwcComponentMeta = {
      metadataType: 'LightningComponentBundle',
      name: componentName,
      filePath: bundleDir,
      apiProperties: [],
      wireAdapters: [],
      imports: [],
      childComponents: [],
      apexImports: [],
      references: [],
    };

    if (ext === '.js') {
      meta.jsFile = filePath;
      parseJsContent(content, meta);
    } else if (ext === '.html') {
      meta.htmlFile = filePath;
      parseHtmlContent(content, meta);
    } else if (ext === '.css') {
      meta.cssFile = filePath;
    }

    return meta;
  },
};

function parseJsContent(content: string, meta: LwcComponentMeta): void {
  const importRegex = /import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\}\s*)?from\s+['"]([^'"]+)['"]/g;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    const source = match[3]!;
    meta.imports.push(source);

    if (source.startsWith('@salesforce/apex/')) {
      const apexMethod = source.replace('@salesforce/apex/', '');
      meta.apexImports.push(apexMethod);
      const className = apexMethod.split('.')[0]!;
      meta.references.push({ name: className, type: 'ApexClass' });
    }

    if (source.startsWith('lightning/')) {
      meta.references.push({ name: source, type: 'LightningComponentBundle' });
    }

    if (source.startsWith('c/')) {
      const childName = source.replace('c/', '');
      meta.childComponents.push(childName);
      meta.references.push({ name: childName, type: 'LightningComponentBundle' });
    }
  }

  const apiRegex = /@api\s+(?:get\s+)?(\w+)/g;
  while ((match = apiRegex.exec(content)) !== null) {
    meta.apiProperties.push(match[1]!);
  }

  const wireRegex = /@wire\((\w+)(?:,\s*\{([^}]*)\})?\)/g;
  while ((match = wireRegex.exec(content)) !== null) {
    const adapter = match[1]!;
    meta.wireAdapters.push({ adapter, config: {} });
  }

  const objectRefRegex = /import\s+\w+\s+from\s+['"]@salesforce\/schema\/(\w+)['"]/g;
  while ((match = objectRefRegex.exec(content)) !== null) {
    meta.references.push({ name: match[1]!, type: 'CustomObject' });
  }

  const fieldRefRegex = /import\s+\w+\s+from\s+['"]@salesforce\/schema\/(\w+)\.(\w+)['"]/g;
  while ((match = fieldRefRegex.exec(content)) !== null) {
    meta.references.push({ name: `${match[1]}.${match[2]}`, type: 'CustomField' });
  }
}

function parseHtmlContent(content: string, meta: LwcComponentMeta): void {
  const tagRegex = /<(c-[\w-]+)/g;
  let match;
  while ((match = tagRegex.exec(content)) !== null) {
    const tagName = match[1]!;
    const componentName = tagName
      .replace('c-', '')
      .replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    if (!meta.childComponents.includes(componentName)) {
      meta.childComponents.push(componentName);
      meta.references.push({ name: componentName, type: 'LightningComponentBundle' });
    }
  }

  const lightningTagRegex = /<(lightning-[\w-]+)/g;
  while ((match = lightningTagRegex.exec(content)) !== null) {
    const tagName = match[1]!;
    if (!meta.childComponents.includes(tagName)) {
      meta.childComponents.push(tagName);
    }
  }
}
