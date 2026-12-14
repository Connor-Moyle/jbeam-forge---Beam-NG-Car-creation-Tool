# Systems: couplers, devices, controllers and the rest

The Systems workspace edits everything the game's jbeam has that no other workspace does. What is offered, and the usual range of each setting, comes from the game's own files (`src/shared/systems/gameSystems.json`, written by `scripts/build-systems.ts`).

## Couplers

A coupler is a node with a `couplerTag` and the node (or another vehicle's) that has the same `tag`.

| To | Do |
|---|---|
| make one | pick two nodes in the 3D view, then **Couple nodes** |
| make a hitch | pick one node, then **Make a hitch** |
| change it | pick it in the list: how it holds, strength, reach, what lets it go |
| remove it | the cross on its row |

In the 3D view a star marks the node that grabs, with a line to the node it holds. A smaller star marks a node that is there for another vehicle.

Door, hood and trunk latches are the game's `advancedCouplerControl`: they are made with the hinge, in Moving parts.

## Devices, controllers, tanks and other sections

- **From the fitted engine, gearbox and suspensions** lists what the fitted parts have. Press one to change it: your copy takes its place. The cross leaves it out of the car.
- **Add** starts a new one from working values. Anything not in the list can be added by its section name.
- Every system can be edited as jbeam text too.
- A car's own Lua, key maps and `*.interaction.json` come with it and are under **The car's own files**.

## What a click or a key can run

The export writes the car's own actions to `jbeamforge.interaction.json`, the file the game's clicks and keys look in. Actions every car shares (lights, horn, starter, parking brake) are written with `common:` in front: without it, a click on them does nothing.

## Configurations

A car from the game lists its own configurations in the Configurations panel. Pick one to hide every other part. **Edit this one** makes the project that configuration. In the game, **Open this one** puts it on the map and opens it.
