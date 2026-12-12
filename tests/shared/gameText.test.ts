import { describe, expect, it } from 'vitest';
import { gameText } from '../../src/shared/beamng/gameText';

describe('names as the game’s files give them', () => {
  const name = 'ui.vehicleconfig.information.name.';
  const brand = (b: string) => `ui.vehicleconfig.brand.${b}`;
  it.each([
    ['Front Suspension', 'Front Suspension'],
    [`${name}4.4L V8 BRAND Engine`, '4.4L V8 Engine'],
    [{ txt: `${name}4.4L V8 BRAND Engine`, ctx: { brand1: brand('ttSport') } }, '4.4L V8 ttSport Engine'],
    [{ txt: `${name}BRAND BRAND Wing`, ctx: { brand1: brand('Nomi'), brand2: brand('GTT') } }, 'Nomi GTT Wing'],
    [{ txt: `${name}BRAND Mod.301 Racing Wheel`, ctx: { brand1: brand('Nomi') } }, 'Nomi Mod.301 Racing Wheel'],
    [{ txt: 'ui.vehicleconfig.generic.tireName', ctx: { size: '35/65R33', type: 'ui.vehicleconfig.information.type.All-Terrain Rear Tires' } }, '35/65R33 All-Terrain Rear Tires'],
    [{ txt: 'ui.vehicleconfig.generic.wheelName', ctx: { size: '18x9', type: { txt: 'ui.vehicleconfig.information.type.BRAND Luxe Front Wheels', ctx: { brand1: brand('ETK') } }, color: 'ui.vehicleconfig.information.color.Two-Tone' } }, '18x9 ETK Luxe Front Wheels (Two-Tone)'],
    [{ txt: 'ui.vehicleconfig.generic.numberedSlotName', ctx: { name: 'ui.vehicleconfig.slot.description.Trunk Box', number: 2 } }, 'Trunk Box 2'],
    [{ en: 'Old way' }, 'Old way'],
    [undefined, ''],
    [12, ''],
  ])('%j → %s', (given, read) => expect(gameText(given)).toBe(read));
});
