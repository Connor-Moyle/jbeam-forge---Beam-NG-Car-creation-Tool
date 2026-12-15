/**
 * three.js's Collada loader notes the file version and warns that it turns Z-up models to Y-up for
 * every model a car is read from. Nothing is wrong, but the game puts each line in its console as a
 * warning, which reads like a fault in the mod. Only those lines are dropped.
 */
let quieted = false;
export function quietThree(target: Pick<Console, 'warn' | 'debug' | 'log'> = console): void {
  if (quieted && target === console) return;
  if (target === console) quieted = true;
  for (const level of ['warn', 'debug', 'log'] as const) {
    const original = target[level].bind(target);
    target[level] = (...args: unknown[]) => {
      if (typeof args[0] === 'string' && args[0].startsWith('THREE.ColladaLoader: ')) return;
      original(...args);
    };
  }
}
