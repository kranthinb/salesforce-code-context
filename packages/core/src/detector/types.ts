export type ProjectType = 'sfdx' | 'sfdx2' | 'copado' | 'mdapi' | 'unknown';

export interface SourceDirectory {
  path: string;
  default: boolean;
}

export interface ProjectDescriptor {
  type: ProjectType;
  rootPath: string;
  sourceDirectories: SourceDirectory[];
  namespace?: string;
  apiVersion?: string;
  packageDirectories?: string[];
  metadata: Record<string, unknown>;
}

export interface DetectorResult {
  detected: boolean;
  project: ProjectDescriptor | null;
  confidence: number;
  signals: string[];
}
