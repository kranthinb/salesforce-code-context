import { readFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { DetectorResult, ProjectDescriptor, ProjectType, SourceDirectory } from './types.js';

interface SfdxProjectJson {
  packageDirectories?: Array<{ path: string; default?: boolean }>;
  namespace?: string;
  sfdcLoginUrl?: string;
  sourceApiVersion?: string;
}

interface CopadoConfig {
  projectName?: string;
  source?: string;
  [key: string]: unknown;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

async function detectSfdx(rootPath: string): Promise<DetectorResult> {
  const projectJsonPath = join(rootPath, 'sfdx-project.json');
  const signals: string[] = [];

  if (!(await fileExists(projectJsonPath))) {
    return { detected: false, project: null, confidence: 0, signals };
  }

  signals.push('sfdx-project.json found');

  const projectJson = await readJson<SfdxProjectJson>(projectJsonPath);
  if (!projectJson) {
    return { detected: true, project: null, confidence: 0.3, signals: [...signals, 'sfdx-project.json unreadable'] };
  }

  const packageDirs = projectJson.packageDirectories ?? [{ path: 'force-app', default: true }];
  const sourceDirectories: SourceDirectory[] = packageDirs.map(d => ({
    path: resolve(rootPath, d.path),
    default: d.default ?? false,
  }));

  let type: ProjectType = 'sfdx';
  let confidence = 0.8;

  const hasSfFolder = await fileExists(join(rootPath, '.sf'));
  const hasSfdxFolder = await fileExists(join(rootPath, '.sfdx'));

  if (hasSfFolder) {
    type = 'sfdx2';
    signals.push('.sf directory found (sf CLI v2)');
    confidence = 0.95;
  }
  if (hasSfdxFolder) {
    signals.push('.sfdx directory found');
    confidence = Math.max(confidence, 0.9);
  }

  const project: ProjectDescriptor = {
    type,
    rootPath,
    sourceDirectories,
    namespace: projectJson.namespace,
    apiVersion: projectJson.sourceApiVersion,
    packageDirectories: packageDirs.map(d => d.path),
    metadata: { sfdxProject: projectJson },
  };

  return { detected: true, project, confidence, signals };
}

async function detectCopado(rootPath: string): Promise<DetectorResult> {
  const signals: string[] = [];
  const candidates = ['.copado', 'copado.yml', 'copado.yaml', '.copado.yml'];

  let found = false;
  for (const candidate of candidates) {
    if (await fileExists(join(rootPath, candidate))) {
      signals.push(`${candidate} found`);
      found = true;
    }
  }

  if (!found) {
    return { detected: false, project: null, confidence: 0, signals };
  }

  let config: CopadoConfig | null = null;
  for (const candidate of candidates.filter(c => c.endsWith('.yml') || c.endsWith('.yaml'))) {
    config = await readJson<CopadoConfig>(join(rootPath, candidate));
    if (config) break;
  }

  const sfdxResult = await detectSfdx(rootPath);
  const sourceDirectories = sfdxResult.project?.sourceDirectories ?? [
    { path: resolve(rootPath, 'force-app'), default: true },
  ];

  const project: ProjectDescriptor = {
    type: 'copado',
    rootPath,
    sourceDirectories,
    namespace: sfdxResult.project?.namespace,
    apiVersion: sfdxResult.project?.apiVersion,
    packageDirectories: sfdxResult.project?.packageDirectories,
    metadata: {
      copado: config ?? {},
      sfdxProject: sfdxResult.project?.metadata?.sfdxProject ?? null,
    },
  };

  return { detected: true, project, confidence: 0.9, signals };
}

async function detectMdapi(rootPath: string): Promise<DetectorResult> {
  const signals: string[] = [];
  const mdapiMarkers = ['package.xml', 'src/package.xml', 'metadata/package.xml'];

  let packageXmlPath: string | null = null;
  for (const marker of mdapiMarkers) {
    const fullPath = join(rootPath, marker);
    if (await fileExists(fullPath)) {
      signals.push(`${marker} found`);
      packageXmlPath = fullPath;
      break;
    }
  }

  if (!packageXmlPath) {
    return { detected: false, project: null, confidence: 0, signals };
  }

  const mdapiRoot = join(packageXmlPath, '..');
  const subdirs = ['classes', 'triggers', 'objects', 'pages', 'components', 'aura', 'lwc'];
  let matchedDirs = 0;
  for (const sub of subdirs) {
    if (await fileExists(join(mdapiRoot, sub))) {
      signals.push(`${sub}/ directory found`);
      matchedDirs++;
    }
  }

  const project: ProjectDescriptor = {
    type: 'mdapi',
    rootPath,
    sourceDirectories: [{ path: resolve(mdapiRoot), default: true }],
    metadata: { packageXmlPath },
  };

  return {
    detected: true,
    project,
    confidence: 0.5 + matchedDirs * 0.07,
    signals,
  };
}

export async function detectProject(rootPath: string): Promise<DetectorResult> {
  const absRoot = resolve(rootPath);

  const copadoResult = await detectCopado(absRoot);
  if (copadoResult.detected && copadoResult.confidence >= 0.8) {
    return copadoResult;
  }

  const sfdxResult = await detectSfdx(absRoot);
  if (sfdxResult.detected) {
    return sfdxResult;
  }

  if (copadoResult.detected) {
    return copadoResult;
  }

  const mdapiResult = await detectMdapi(absRoot);
  if (mdapiResult.detected) {
    return mdapiResult;
  }

  return {
    detected: false,
    project: null,
    confidence: 0,
    signals: ['No Salesforce project markers found'],
  };
}
