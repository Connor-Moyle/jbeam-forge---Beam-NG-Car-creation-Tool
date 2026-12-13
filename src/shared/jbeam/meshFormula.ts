/**
 * The models a name can mean. Some parts work theirs out ("$=$components.bodyType.hatch == true and
 * 'vivace_driveshaft' or 'ardente_driveshaft'"): every one named in the formula.
 */
export const namedMeshes = (mesh: string): string[] => (mesh.startsWith('$') ? [...mesh.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2]!) : [mesh]);
