import { describe, expect, it } from 'vitest';
import { lookOfLens, throughWindow, windowFit } from '@renderer/panels/viewport/engineView';
import { lensOf, project, type SoftCamera } from '@renderer/panels/viewport/softScene';

describe('the game’s own picture as the viewport', () => {
  const camera: SoftCamera = { target: [0.1, -0.3, 0.6], yaw: 35, pitch: 20, distance: 7, fov: 45 };
  // A 715 × 615 viewport at (310, 117) of a 1400 × 755 window, drawn at twice the pixels.
  const fit = windowFit({ width: 1430, height: 1230 }, { left: 310, top: 117, width: 715 }, 1400, 755);
  const own = lensOf(camera, 1430, 1230);
  const l = throughWindow(own, camera, fit);

  it('keeps what the viewport looks at in its middle, at the same size', () => {
    const at = project(l, camera.target)!;
    expect(at[0]).toBeCloseTo(715, 6);
    expect(at[1]).toBeCloseTo(615, 6);
    expect(at[2]).toBeCloseTo(7, 6);
  });

  it('is the picture a camera filling the window gives: straight ahead is the window’s middle', () => {
    const ahead = project(l, [0, 1, 2].map((i) => l.eye[i]! + l.forward[i]! * 5) as [number, number, number])!;
    expect(ahead[0] / 2 + 310).toBeCloseTo(700, 6);
    expect(ahead[1] / 2 + 117).toBeCloseTo(377.5, 6);
    // The top of the window is half its angle of view up.
    const look = lookOfLens(l, fit);
    const t = Math.tan((look.fov * Math.PI) / 360);
    const top = project(l, [0, 1, 2].map((i) => l.eye[i]! + l.forward[i]! + l.up[i]! * t) as [number, number, number])!;
    expect(top[1] / 2 + 117).toBeCloseTo(0, 6);
  });
});
