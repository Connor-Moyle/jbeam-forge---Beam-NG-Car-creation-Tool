/**
 * How long each step of opening a car took, in the log: a car that opens slowly says where.
 */
let began = 0;
let last = 0;
let steps: string[] = [];

export function startSteps(): void {
  began = last = performance.now();
  steps = [];
}

export function step(name: string): void {
  const now = performance.now();
  steps.push(`${name} ${((now - last) / 1000).toFixed(1)} s`);
  last = now;
}

/** All of them in one line, the total first. */
export const stepsSoFar = (): string => `${((performance.now() - began) / 1000).toFixed(1)} s: ${steps.join(', ')}`;
