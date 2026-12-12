import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error -- the mod's own plain JavaScript
import { acknowledgeRoute } from '../../ingame/mod/ui/ui-vue/mods/jbeamForge/routeAck.js';

describe('telling the game’s router our screen is up', () => {
  it('leaves it to the game from 0.40, which rejects a call with no transition id', async () => {
    const routeMounted = vi.fn(() => Promise.resolve({ success: false, reason: 'missing_transition_id' }));
    const router = { _pendingCanonicalRoute: 'jbeamForge', _clearVueHandoff: () => undefined };
    expect(await acknowledgeRoute(router, routeMounted)).toEqual({ success: true, byGame: true });
    expect(routeMounted).not.toHaveBeenCalled();
    expect(router._pendingCanonicalRoute).toBe('jbeamForge');
  });

  it('says so itself on older games, and clears the pending route', async () => {
    const routeMounted = vi.fn(() => Promise.resolve({ success: true }));
    const router = { _pendingCanonicalRoute: 'jbeamForge' };
    expect(await acknowledgeRoute(router, routeMounted)).toEqual({ success: true });
    expect(routeMounted).toHaveBeenCalledWith('jbeamForge');
    expect(router._pendingCanonicalRoute).toBeNull();
  });

  it('keeps the pending route when an older game turns it down', async () => {
    const router = { _pendingCanonicalRoute: 'jbeamForge' };
    expect(await acknowledgeRoute(router, () => Promise.resolve({ success: false, reason: 'not_committed' }))).toEqual({ success: false, reason: 'not_committed' });
    expect(router._pendingCanonicalRoute).toBe('jbeamForge');
  });
});
