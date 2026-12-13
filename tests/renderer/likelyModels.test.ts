import { expect, it } from 'vitest';
import { likelyModels } from '@ingame/ownSets';

it('looks for a shared model in the files named most like it', () => {
  const paths = ['/vehicles/common/lights/generic_led_offroad_lights.dae', '/vehicles/common/tires/tires_13.dae', '/vehicles/common/engine/v8/gavril_v8.dae', '/vehicles/common/spotlights/spotlight.dae'];
  expect(likelyModels(paths, ['generic_taillight', 'led_emboss_lowhighbeam'])[0]).toBe(paths[0]);
  expect(likelyModels(paths, ['tire_03a_13x6_24'])).toEqual([paths[1]]);
  expect(likelyModels(paths, ['qqq'])).toEqual([]);
});
