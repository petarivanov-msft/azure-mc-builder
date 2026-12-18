import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { schemasByName } from '../../schemas';
import { templates } from '../../templates';
import lock from '../../../scripts/toolchain.lock.json';

const read = (path: string) => readFileSync(path, 'utf8');

describe('documentation consistency', () => {
  it('keeps catalog and template counts aligned with source', () => {
    const readme = read('README.md');
    const count = templates.length;
    expect(readme).toContain(`${count} ready-to-use templates`);
    expect(readme).toContain(`all ${count} pre-built templates`);
    expect(read('CONTRIBUTING.md')).toContain(`${count} pre-built configuration templates`);
    expect(read('docs/ARCHITECTURE.md')).toContain(`${count} editable starting configurations`);
    const rights = schemasByName.UserRightsAssignment.properties.find(p => p.name === 'Policy')!.enumValues!.length;
    const audit = schemasByName.AuditPolicySubcategory.properties.find(p => p.name === 'Name')!.enumValues!.length;
    expect(readme).toContain(`User rights (${rights} policy types)`);
    expect(readme).toContain(`Windows audit policy subcategories (${audit} types)`);
  });

  it('keeps documented toolchain versions aligned with the lock', () => {
    for (const path of ['README.md', 'docs/ARCHITECTURE.md', 'docs/OFFICIAL-AUTHORING.md']) {
      expect(read(path), path).toContain(lock.guestConfiguration);
    }
    expect(read('README.md')).toContain(lock.compiler.Linux);
  });

  it('keeps template instance tables aligned with the actual resources', () => {
    const gallery = read('docs/TEMPLATES.md');
    for (const template of templates) {
      const heading = template.name === 'Windows Audit Policy'
        ? 'Windows Audit Policy Baseline'
        : template.name.startsWith('Azure Update Manager Settings')
          ? 'Azure Update Manager Settings - Windows (Audit) and (Audit and Correct)'
          : template.name;
      const section = gallery.split(`### ${heading}\n`)[1]?.split('\n### ')[0];
      expect(section, `Missing template section: ${heading}`).toBeDefined();
      const rows = [...section!.matchAll(/^\| (\w+) \| (\w+) \|/gm)]
        .filter(([, resource]) => resource !== 'Resource')
        .map(([, resource, instance]) => `${resource}/${instance}`).sort();
      expect(rows, heading).toEqual(template.config.resources.map(r => `${r.schemaName}/${r.instanceName}`).sort());
    }
  });
});
