import JSZip from 'jszip';
import type { ConfigurationState } from '../types';
import {
  getOfficialProjectFiles as getOfficialProjectFilesFromAssets,
  type OfficialProjectAssets,
} from './officialProjectCore';
import packageJson from '../../package.json';
import runtime from '../../scripts/McBuilder.psm1?raw';
import compiler from '../../scripts/compile.ps1?raw';
import packager from '../../scripts/package.ps1?raw';
import tester from '../../scripts/test.ps1?raw';
import deployer from '../../scripts/deploy.ps1?raw';
import lock from '../../scripts/toolchain.lock.json';

export { validateOfficialConfig } from './officialProjectCore';

export const viteOfficialProjectAssets = Object.freeze({
  generatorVersion: packageJson.version,
  scripts: Object.freeze({ runtime, compiler, packager, tester, deployer }),
  toolchainLock: lock,
}) satisfies OfficialProjectAssets;

export function getOfficialProjectFiles(input: ConfigurationState): Record<string, string> {
  return getOfficialProjectFilesFromAssets(input, viteOfficialProjectAssets);
}

export async function generateOfficialProject(config: ConfigurationState): Promise<Blob> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(getOfficialProjectFiles(config))) zip.file(name, content);
  return zip.generateAsync({ type: 'blob' });
}
