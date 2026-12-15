import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const mod = join(import.meta.dirname, '..', '..', 'ingame', 'mod');

describe('the mod’s game side', () => {
  it('marks its extension to stay loaded before loading it, so the game logs no warning about it', () => {
    const script = readFileSync(join(mod, 'scripts/jbeamForge/modScript.lua'), 'utf8');
    const set = script.indexOf("setExtensionUnloadMode('jbeamForge', 'manual')");
    expect(set).toBeGreaterThanOrEqual(0);
    expect(set).toBeLessThan(script.indexOf("extensions.load('jbeamForge')"));
  });

  it('puts F10 in the map the game never switches off, as F11 and Esc are', () => {
    const actions = JSON.parse(readFileSync(join(mod, 'lua/ge/extensions/core/input/actions/jbeamForge.json'), 'utf8'));
    // "MenuIndependent" actions each get a map that 0.40 turns off outside its menus: F10 did nothing.
    expect(actions.jbeamForgeToggle.actionMap).toBe('First');
  });

  it('doesn’t navigate when its screen comes down, which cancelled the move already under way', () => {
    const vue = readFileSync(join(mod, 'ui/ui-vue/mods/jbeamForge/JBeamForge.vue'), 'utf8');
    const unmount = vue.slice(vue.indexOf('onBeforeUnmount(() =>'), vue.indexOf('</script>'));
    expect(unmount).toContain('jbeamForge.screenGone()');
    expect(unmount).not.toContain('jbeamForge.close()');
    const lua = readFileSync(join(mod, 'lua/ge/extensions/jbeamForge.lua'), 'utf8');
    const gone = /function M\.screenGone\(\)([\s\S]*?)\nend/.exec(lua)?.[1];
    expect(gone).toBeDefined();
    expect(gone).not.toContain('navigate');
  });
});
