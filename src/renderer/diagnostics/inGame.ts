/** Is this JBeam Forge running inside BeamNG.drive (no WebGL, no workers, no network there)? */
export function isInGame(): boolean {
  return !!(window.forge as { ingame?: boolean } | undefined)?.ingame;
}
