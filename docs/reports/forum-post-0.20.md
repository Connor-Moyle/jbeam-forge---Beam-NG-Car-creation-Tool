[B]JBeam Forge: change list, 0.19.1 to 0.20.1[/B]

[B]Downloads:[/B] https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/releases (grab the latest, 0.20.1)
[B]Bugs:[/B] Help > Copy Diagnostic Info, then post it here or on https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues

Project formats: 0.20 saves v29. Older projects open and upgrade like always, but once you save in 0.20 an older version can't open it.

Heads up, the GitHub repo got renamed. The old link still redirects and the app's update check knows the new name, so you don't need to do anything.

[B]0.20.1[/B]
[LIST]
[*][B]The Downloads window actually works now.[/B] It said "nothing to download" for everyone because the library it read from was never public. Sorry about that. It now pulls from the app's own GitHub: 284 materials, 89 ready-made meshes (gauges, seats, lights, suspension bits and so on) and 27 vehicle scripts. Ctrl+Shift+D, take what you want, it checks every file before installing.
[/LIST]

[B]0.20.0[/B]

[B]Just the jbeam[/B] (this one's for ElGozo and anyone else who does the model in Blender)
[LIST]
[*]New mod > [B]Just the jbeam[/B]. The app hides everything but Parts, JBeam, Moving parts and Testing.
[*]Export > [B]JBeam only[/B] writes the jbeam, configs and info.json and nothing else: no model, no materials, no textures. Every object keeps the name it has in your model file, so your Blender export lines straight up with the jbeam. Before it renamed everything (body became practice_car_body_shell), which was rubbish if you made your own model.
[*]Help > Just the jbeam walks you through it.
[/LIST]

[B]BeamNG-style rows: a new way to generate the jbeam[/B]
[LIST]
[*]Generate > [B]BeamNG-style rows[/B] lays the nodes out the way the game's own cars are built: rows and columns that follow the panel instead of a scatter over the surface.
[*]Flat panels (hood, roof, doors, glass) get a grid, mirrored left to right. Bumpers, fenders and skirts get rows swept along their curve. The body gets rings around the car.
[*]Rigidifier nodes inside each panel like the game's doors and hoods have, so a single sheet of nodes doesn't droop. Worst sag on the practice car sitting on stands is about 10 mm, and it holds together at the game's 2000 Hz.
[/LIST]

[B]Hinge editor[/B]
[LIST]
[*]Inspector > Hinge on doors, hoods, boots and tailgates: the hinge line as numbers, buttons to lean, tilt and twist it, how far it opens, latch and handles, pop-open force, and strength presets so a door stops at its end instead of bouncing.
[/LIST]

[B]Hydraulics[/B]
[LIST]
[*]Moving parts > Hydraulics > Add ram: pick two nodes and they become a hydro.
[*]Presets from the game's rams (steering, tipper bed, crane arm, light strut). Drive it with steering, throttle, brake, clutch or handbrake, or let the app set up keys for it.
[/LIST]

[B]Aerodynamics[/B]
[LIST]
[*]Inspector > Aerodynamics on every part. Automatic by default (wings, spoilers, splitters, lips and diffusers get downforce), Custom with presets like race wing and ducktail, or None.
[*]Aero view (the wind button over the 3D view) colours what catches air: blue for downforce, orange for drag only.
[/LIST]

[B]Everything else[/B]
[LIST]
[*]Settings > Features: a switch for every tool. Turn off what you don't use and its tabs, buttons and shortcuts go away. Your work stays in the project.
[*]Part-only mods work properly now (a spoiler, a set of seats, a bumper for a game car).
[*]Home > Start from a game car: open a BeamNG car or mod zip with its jbeam and slots and change what you like. (Vajny, this is the closest thing to what you asked about reusing another car's slots.)
[*]The app tells you when a new version is on GitHub.
[*]Settings sorted into six groups that make more sense.
[*]In game (F10): Save .zip and JBeam only work now, they write to jbeam_forge_exports in your user folder.
[*]Linux: the dock no longer shows a second icon.
[*]Smoother UI, plus a pile of bug fixes (including a crash in the hydraulics panel).
[/LIST]

[B]Known problems (as of 0.20.1)[/B]
[LIST]
[*]Generated cars and the F10 mod haven't been fully driven in the game yet on this build. If something comes apart or won't spawn, Copy Diagnostic Info and post it here please.
[*]Linux still isn't tested on a real Linux PC, only in a test box.
[*]Some tool switches take a few seconds on slow PCs.
[/LIST]

Please don't forget this is WIP.
- Fatkiwi
