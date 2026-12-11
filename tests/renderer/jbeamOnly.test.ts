import { describe, expect, it } from 'vitest';
import { jbeamOnlyReadme, originalMeshNames } from '@renderer/export/exportFlow';

describe('jbeam-only export', () => {
  it('keeps every object’s name from the model file, only making it unique', () => {
    const names = originalMeshNames(
      [
        { key: 's:Hood', name: 'Hood' },
        { key: 's:hood.001', name: 'hood' },
        { key: 's:Door_FL', name: 'Door_FL' },
        { key: 's:spare', name: 'Spare' },
      ],
      (k) => k !== 's:spare',
    );
    expect([...names.values()]).toEqual(['Hood', 'hood_2', 'Door_FL']);
    expect(names.has('s:spare')).toBe(false);
  });

  it('the readme lists the objects the jbeam names', () => {
    const text = jbeamOnlyReadme('My Car', 'mycar', ['Hood', 'Door_FL']);
    expect(text).toContain('vehicles/mycar/');
    expect(text).toContain('  Hood');
    expect(text).toContain('  Door_FL');
  });
});
