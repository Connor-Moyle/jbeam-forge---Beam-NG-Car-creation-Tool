# Change log

Every version of JBeam Forge, newest first. Made from `docs/releases/` by `scripts/docs/forum-post.py`.

## 0.21.0: your car, live in the real game

Projects are now format v30. Projects from 0.20 open here; ones saved here don't open in 0.20.

### Test it live, from the desktop

- **Live** in the toolbar starts BeamNG.drive on a flat map with the car you're working on, and keeps the two together.
- **Apply** puts your changes on the car in the game. **Update as I change** does it by itself, about a second after each change.
- The checks (doors and lids, rams, a 1 m drop, the skidpad, a 50 km/h pole), live tuning (springs, dampers, spring length, engine torque, gravity) and the car's live figures are in the Testing panel, on the desktop too.
- Pick the map: flat grid, Gridmap, the test track or the off-road desert.

### Inside the game (F10)

- **The viewport is the game itself.** Your real car, in the game's own graphics, with its nodes and beams drawn on top. Switch between **Game** and **Drawn** at any time.
- **Apply** and **Update as I change** here too. The panel stays where it was when the car is swapped.
- **Open this car** opens the car you're in, from anywhere in JBeam Forge. It comes with its own suspension, engine and gearbox, so the copy drives as it is.
- Opening a car takes about 20 to 30 seconds. Big cars could take minutes before.
- The copy is the car you had: its tuning, sounds, exhaust, lights, gauges, seats, number plate and cargo couplers come too, and all of them can be changed.
- If a car can't be read all the way, it says why, and keeps what it could read.
- Save .zip and JBeam only write a real zip to `jbeam_forge_exports`.
- Downloads: packs installed on the desktop can be used in the game.

### Engine sounds made from your design

- Design an engine, then press **Make its own sound**. JBeam Forge works out what it would sound like from how it's built: firing order, bore, cams, boost, intake and exhaust.
- It records the engine from idle to the limiter, on and off the throttle, in about half a minute. The game plays the recordings like its own, at the same loudness.
- A cross-plane V8 burbles, a flat-plane one screams, and a boxer four has its uneven rumble. Rotaries and diesels work too.
- Change the design and it offers to make the sound again.
- The engine model comes from AngeTheGreat's [Engine Simulator](https://github.com/ange-yaghi/engine-sim) (MIT). It's built in: nothing to download. It needs the desktop app, as the game doesn't let a mod do this much work.

### Couplers and everything else the game has

- **Systems** is a new workspace. Add couplers, powertrain devices, controllers, air tanks, torsion bars, lights that glow, gauges, or any other section the game knows. Change every value, switch one off, or remove it.
- Change or leave out what comes with a fitted engine, gearbox or suspension.
- Couplers show in the 3D view, with a line to what they hold.
- There's a tutorial, and a guide in `docs/systems.md`.

### One configuration at a time

- **Start from a game car** asks which configuration to open. The parts the others use are hidden, and kept.
- Go to another configuration of the same car whenever you like. Your changes to what they share stay.
- A car opened on the desktop now brings its lights, gauges, steering, mirrors, cameras and sounds. Fit its engine, gearbox and suspensions from the pickers, or open the car inside the game, where those come with it.

### Engines, gearboxes and suspensions to choose between

- Add several gearboxes to one car, as you already could with engines and suspensions. The game's parts menu and your configurations pick between them.
- **More from the game** puts another car's engine, gearbox or suspension in as a choice. Drift and long-travel suspensions are in the list.
- Borrowed parts bring their own reinforcement, only when they're fitted. A car with ten options weighs what its chosen ones do.
- An engine from a taller car is lowered to sit under the hood. If it can't go low enough, you're told by how much.
- Configurations work in the main window. They show the game's own power, torque, weight, gears and drive.
- The game's engine sounds and horns can be picked, previewed and pitched inside the game too.

### Tutorial

- The tour has new stops for suspension, engines, Systems, configurations and Live.
- The written tutorials cover everything above.

### Fixed

- A long-travel suspension fitted to a narrower car (the D-Series desert suspension) no longer sits on its bump stops: its knuckle stays welded to its arms when the track changes.
- Borrowed suspensions and engines added hundreds of kilos of false weight to a copied car. The bolts are now as stiff as the game's own.
- Spring tops that both cars call by the same name were left loose, so the wheels toed out. Parts already in your library are corrected when you open them.
- The Bolide's rear anti-roll bar link shook itself apart on other cars.
- A configuration with the 200BX's drift suspension was refused on export.
- Glass, lamps and paints of a copied car break and shine as they did on the original.
- Aero on a copied car pushes as hard as it does on the original.
- Fuel comes from the car's own tank.

- Clicks on lights, horn, starter and parking brake in the cabin did nothing.
- A project saved inside the game opened without its models.

- Suspensions from the game lost their dampers when fitted to another car (about 70 of them).
- V8 engines were bolted solid to the body through their exhaust.
- Doors, hoods and tailgates latch where the game's do, two-stage hood catches included, and doors made for a hardtop open with the door keys.
- Hydraulic rams move as far as they say.
- The reference nodes, the suspension's width and the pickup, Roamer and van's shared suspensions.

### Updating

The first start after updating reads the game's parts again. It takes a few minutes, once.

## 0.20.1: the Downloads window works


Projects stay at format v29: 0.20.0 and 0.20.1 open each other's files.

### The material and parts packs, for everyone

The Downloads window (Ctrl+Shift+D) said "nothing to download" for everyone: the library it read from was never made public. It now comes from JBeam Forge's own GitHub repository:

- **Materials**: 284 materials (paints, carbon, fabrics, interior, glass, rubber and more).
- **Meshes**: 89 ready-made objects (gauges, seats, wheels, lights, suspension bits).
- **Scripts**: 27 vehicle scripts.

Each is a separate download, so take only what you want. Every file is checked against its size and hash before it's installed. Settings that pointed at the old place move to the new one by themselves.

App versions (v0.20.0 and so on) share the repository but are never offered as library versions in the version list.

## 0.20.0: just the jbeam, BeamNG-style rows, hinges, hydraulics and aero


Projects move to format v29 (it adds hydraulic rams and per-part aero). Older projects open and upgrade as before; save in 0.20.0 and older versions can no longer open the file.

### Just the jbeam

Some of you only want the jbeam: your own model, made and finished in Blender, with JBeam Forge building and editing its nodes and beams. That is now a way to use the app.

- **New mod → Just the jbeam.** The app shows only what the jbeam needs: Parts, JBeam, Moving parts (hinges) and Testing. Choose **The whole car** next time and everything comes back.
- **Export → JBeam only…** saves the jbeam files, the configurations and info.json as a zip, with `README_jbeam_only.txt`. No model, materials or textures are written, and **every object keeps the name it has in your model file**. Before, the export renamed meshes after their part and put the mod's name in front (`body` became `practice_car_body_shell`), so a model exported from Blender didn't line up with the jbeam. Unzip it into your mod, export your model from Blender as a .dae into the same folder, and add your materials.
- The button is in every export window. In Just the jbeam it is the main one.
- Help → **Just the jbeam (finish the car in Blender)** walks through it.

### BeamNG-style rows: a new way to generate the jbeam

**Generate → BeamNG-style rows (new)**, or Inspector → Structure → Proxy mode for one part, lays nodes out the way the game's own cars are built: in rows and columns that follow the panel, not a scatter over the surface.

- **Flat panels** (hood, roof, doors, glass) become a grid on their face, mirrored left to right for parts on the centre line, with a node at each edge of the panel.
- **Curved panels** (bumpers, fenders, skirts) become rows swept along their curve.
- **The body** becomes rings around the car, closer together where its shape changes, with the top and bottom centre nodes on the centre line.
- **Rigidifiers**, as the game's doors and hoods have: a few nodes set back inside each panel, tied to every node of it, so a single sheet of nodes holds its shape instead of drooping. On the practice car the worst sag on stands is 10 mm (Automatic: 12 mm), it holds together at the game's 2000 Hz, and it lints clean.
- The node count follows the Detail slider like the other modes.

### Hinge editor

Inspector → **Hinge** (on doors, hoods, trunks and tailgates) now opens a full editor:

- **Hinge line**: the two ends as X/Y/Z numbers, and Lean, Tilt and Twist buttons (1° and 5°) to turn it.
- **Opening**: how far it opens, which way, the latch and handles, pop-open force (for hoods and trunks that spring up).
- **Strength**: presets (door, heavy door, light door, hood, trunk, flap) and the stop's stiffness and damping, so a door stops firmly at its end instead of bouncing.

### Hydraulics

Moving parts → **Hydraulics → Add ram**: pick two nodes in Edit nodes (Tab) and they become a hydraulic ram, as the game's hydros are.

- **Presets** from the game's own rams: steering ram, tipper bed ram, loader / crane arm, light strut (hatch, wing).
- **Driven by** steering, throttle, brake, clutch or handbrake, with **Reversed** to swap its direction.
- **Drive it with keys** sets up keys for you instead: Ctrl+Page Up and Page Down move it a step, Ctrl+Home and End all the way (change them in the Scripts workspace).
- Shortest and longest (as a share of its built length), in and out speed, spring, damping and strength.

### Aerodynamics

Inspector → **Aerodynamics** on every part:

- **Automatic** (the default): wings, spoilers, splitters, lips and diffusers get the game's usual downforce and drag; other parts the game's default drag.
- **Custom**: downforce, drag and stall angle by hand, or from presets (race wing, road wing, ducktail, front splitter, smooth panel). Make a boot lid a ducktail, or a hood a wing.
- **None**: no aero values for the part.
- **Aero view** (the wind button over the 3D view, or the button in the section) colours what catches air: blue where it makes downforce, orange where it only pushes air. With nodes & beams hidden it shows over the model.

### New versions, and starting from a game car

- When a new version is on GitHub, a notice says so (once, 8 seconds after start, and every 6 hours). **Update** opens Downloads, **Later** hides it until the next version.
- Home → **Start from a game car**: a car from BeamNG.drive (or a mod zip) with its jbeam, parts and slots, to change what you like. It was there before as an example extension in Settings, which few found.

### Settings

The 20 sections now sit under six headings (Start, Look & feel, Working, JBeam & names, Files & output, Advanced), and the page goes in the same order as the list (Features came before General, and Units sat between Files and Export). Jumping to a section keeps it marked while it scrolls, and the search box stays at the top.

### Inside the game

- **Save .zip** and **JBeam only** work in the game: the game can't write a zip, so they write the same files to `jbeam_forge_exports/<mod>/` in the game's user folder. Before, they said "not in the in-game version yet".
- After an export in the game, the steps say the mod is loaded already (no quitting and relaunching), and there's no Show in folder button with nothing to open.
- Home in the game: **The car I'm driving** takes the place of Start from a game car.

### Linux

The packages set the desktop name, so the dock matches the running window to its launcher instead of showing a second icon. The AppImage keeps its downloads beside itself, and the .deb in your app-data folder (its install folder is read-only).

### A switch for every tool

**Settings → Features** lists every part of the app with a switch: Modelling, Materials, Paints and skins, Suspension, Engine and gearbox, Sound, Moving parts, Triggers, Scripts, Testing, Configurations, Extras, Objects, Reference car and AI mode. Switch off what you don't use and its workspace tab, its tab in the Properties column, its toolbar buttons, its shortcut and its command palette entries go. Your work in it stays in the project, and switching it back on brings it all back. Parts, the JBeam workspace, the Inspector, the 3D view and Export are always there. **Everything** and **JBeam only** set them in one click.

### Smoother

- **Flash effects** (Settings → Interface, on by default): the status bar glows when something finishes (saved, generated, exported), a workspace or tool eases in when you switch to it, and buttons give a little when pressed. Switch them off on their own, or with Animations.
- Workspace tabs glide from one to the next instead of jumping.
- The 3D view no longer rebuilds its drawing buffer for a resize of a fraction of a pixel (opening a wider tool in the Properties column).

### Fixed

- After **JBeam only**, the export window says what to do next in Blender instead of the test-in-game steps (there's no model in it yet to see).
- The car extras' export test (plates, hitch, nitrous) is back in the test suite.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.11: see a suspension's jbeam as you move it, mirror a move, move the axle


Projects stay on format v28.

### The jbeam follows the arm you drag

0.19.10 made a fitted suspension's nodes follow its meshes when you move one. Now you can watch it: select any mesh of a fitted suspension, engine or gearbox and the jbeam preview shows the set's root part as it will be exported, nodes renamed and moved. Drag the arm and the numbers change with it. The preview used to show nothing for a set's parts, and only for parts picked in the Scene tree.

### Mirror to the other side

Moved the left lower arm to suit your car? The axle card now says how many of the set's meshes you have moved and offers **Mirror to the other side**: the moves of the selected meshes (or of every moved mesh whose opposite number hasn't been touched) are copied onto their opposite numbers, mirrored across the car. Sideways goes the other way, so do turns about the other two axes. Opposite numbers are found by name: `…_FL` and `…_FR`, `…_L` and `…_R`, `left` and `right`, which is how the game names them. **Reset moves** beside it puts every mesh of the set back where the game and the axle's track put it.

### The axle's position moves the suspension

Change an axle's Position and the suspension fitted to it (and any alternates on the same axle) rides along the car with it, and the car's wheels and brakes move onto its hubs as they do after a drag. Before, the number was stored for the export while the set stayed where it was.

### Under the hood

Jbeam files of a fitted set carry `source: { id, root }` so a panel can find the set's root part. The harness's suspension scenario now widens the track by 100 mm after fitting and checks the exported hub nodes moved 50 mm out while the subframe's stayed.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.10: a stock suspension moves its arms, not its shape


Projects stay on format v28.

### Why a game suspension was scaled

A reader asked: "is there a reason why by using stock suspension it scales it instead of moving the arms?" There wasn't a good one. Since 0.17 a fitted suspension was stretched sideways as one piece to reach the axle's track: every mesh and every node, subframe and steering rack included, scaled about the centre line. That is not how a modder widens a front end, and it made the set look squashed or pulled.

### What happens now

Set the axle's Track and the set is widened the way you would do it by hand:

- **Hubs, brakes and uprights slide out** by half the difference per side.
- **Arms, links and driveshafts lengthen** from their inner end, so their pivots on the subframe stay where the game put them.
- **A sway bar or beam axle** stretches about the centre line.
- **The subframe, steering rack and inboard brackets stay** as they are.

The viewport shows this as you change the number. The exported jbeam follows the meshes: every node of the set sits where the mesh it rides on now sits, so the beams keep their lengths where nothing moved and the hub nodes land under the wheels. The wheel slots' `nodeOffset` moves out by the same amount, and node positions written as formulas (`$=$trackoffset_F + …`) carry the move too.

### Move any part yourself

Select a single arm, hub, shock or spring of a fitted set and move it like any other mesh. The export now reads where each mesh ended up and moves the nodes that belong to it (a node shared by two moved meshes takes the average). Until now the fitted set's own meshes could be moved in the viewport but the jbeam was exported from the set's original positions, so the car in the game did not match what you saw.

### Under the hood

`suspension/track.ts` holds the per-mesh rule (judged from each mesh's extent across the car); `transplantSuspension` takes the track change and a map of mesh transforms and positions nodes from the flexbody groups they belong to. `ShownPlacement` and the `lateral` stretch are gone from the viewport and the export.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.9: BeamNG.drive 0.40, with people in the seats


Projects stay on format v28.

### Checked against BeamNG.drive 0.40

The game's 0.40 (19 October 2026) is read and exported for: the parts library cuts its 57 vehicles (the Cherrier Percheron and the European trailers are new), the game Lua the app's scripts call is unchanged, and the Skyline showcase, rebuilt through the app on 0.40, spawns all 25 of its configurations with no instability, no missing links and no Lua errors; 17 pull away under the hands-off launch probe (the others sit with the engine running, as some did on 0.39: still being looked into).

### The wheel picker and the horn list fill again

0.40's common.zip has grown past 4 GB, and listing it inside the app took 13 seconds (the zip library asks for every entry's header with its own small read, and each read answers a few milliseconds late in an Electron main process). The wheel picker and the horn list, which read the game's wheels and horns from that zip, came up empty. The zip's tail is read in one go now and the listing takes a tenth of a second; the 3,574 cut sets of the first scan load in parallel (three minutes less), and the log says how many objects and sets the scan found.

### People in the seats

0.40 gives every seat a physical occupant: a body hung from the seat that leans with the car, weighs 89 kg, carries the camera, and is how you get in and out of the car on foot. Every seat part you sort (front seats, rear seats, benches) now carries the game's `seat_occupant` slot: the occupant sits 30 cm behind the cushion's front edge, reclined 15°, held by six of the seat's nodes (the cushion's four corners and the backrest's top). The front seat on the driver camera's side is the driver's (right-hand drive when the camera sits right of centre). The driver and passenger cameras come from the occupants now, as in the stock cars; the hood camera stays. A seat with an occupant carries no collision triangles (its hull wrapped the sitting space and would have pushed the body out).

### Springs scaled by the game's own tags

0.40 tags every spring and damper beam in its suspensions (`vkTag`: spring_FL, damper_RR…). The spring scale (when a suspension comes from a car much lighter or heavier than yours) now scales exactly those beams, wherever they are in the set, rather than every beam in a part whose name says strut or coil. Suspensions from older game content scale as before.

### Under the hood

Interior cameras the export still writes carry the game's `isInside` flag (0.40 tells inside from outside by it, not by the camera's name).

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.8: a body in kit versions keeps its running gear, and weighs what it should


Projects stay on format v28.

### A body in kit versions keeps its running gear

Only the stock body shell carried the suspensions' and engine's slots, the plates, hitch and nitrous, the reference nodes and the cameras. A configuration on a kit shell (a body variant) spawned as a shell lying on the ground: no wheels, no engine, "Reference nodes missing" in the log. Every version of the shell now carries all of it; a version without the stock shell's reference node names places its own.

### The car weighs what it should

The export gives the body's nodes the weight the game's stiff beams need under them (an engine's mounts, a suspension's). It added that weight for every engine and every suspension that could be chosen at once: a car with fifteen engines and six suspensions had its body weigh 2.7 t, sat on its bump stops and would not pull away. Alternatives of one slot are never fitted together, so per node only the heaviest of them counts now (the Skyline showcase's default configuration went from 3.9 t to 1.85 t).

### Traction control lets the car pull away

The Traction control script counted any wheel movement while the car stood still as wheelspin and cut the throttle to 15%: with a modest engine the car sat at 2,500 rpm on a slipping clutch and never moved. Wheels turning slower than 3 m/s are a launch now, and the cut never goes below 30%. Re-add the script (or regenerate the mod) to get the new one.

### Under the hood

The showcase build's plan can set a part's target mass (the Skyline's shell), and the Skyline's seat textures are written as real PNGs.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.7: engines you design keep their feet, and go by their own name


Projects stay on format v28.

### Designed engines keep their feet

An engine from the Engine workspace takes the weight its design works out, as a scale on the game engine it is built on. A design much lighter than its base (a 2.0 L six on a 3.0 L block came out at 104 kg against the game's 240) made the base engine's nodes so light that its own beams shook them apart at spawn. The scale now stops at what the base engine's beams need to run at the game's 2000 Hz, so the car stands; the designer still shows the design's weight.

### Designed engines go by their own name

In the Configurations panel's engine slot and in the game's parts menu, a designed engine was listed as the game engine it was built on ("Ibishu Hopper 4.1L I6 Engine" for a 2.6 twin-turbo six). Both now use the design's name ("2.6 L inline-6 twin-turbo").

### A body in several versions keeps its engine, suspension and nitrous

A car whose body shell comes in versions (the stock shell and its kit shells as variants of one slot) had its engine, suspensions, plates, hitch and nitrous bottle bolted to whichever body nodes lay nearest, including nodes only one of the shells has. In the game those beams were discarded at spawn ("link target not found") and the engine hung loose; a shell swapped in the parts menu dropped them too. Anything borrowed now bolts only to node names every version of the shell has, and only to the shell (a truck's frame and cab), never to a cage a configuration can leave out. A part's far end no longer holds on to a roll cage either (a seat held by the cage hung on nothing in a version without one). The 2000 Hz check names the node a beam can't find, and the showcase build fails on one. Regenerate to get the new attachments.

### Under the hood

The showcase build (the harness scenario that builds a whole car through the app) now also makes a custom part from the Assign dialog and hinges it along a chosen edge (a glove box lid), designs engines in the Engine workspace on a base engine and builds their 3D models, and writes every configuration slot with its options for planning picks. A sixth showcase car, a Skyline R31 assembled from downloaded files (the body with five kits, seats and wheels from BlenderKit), is built this way: six suspensions, fifteen engines (three designed), twenty-five configurations, every one lint-clean and stable at 2000 Hz. The harness keeps only the newest failed run's data: the kept copies, 3 GB each, had filled the disk.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.6: the export says what would fall off


Projects stay on format v28.

### What would fall off

The export now checks that every node of the car, as its default configuration builds it, has a path of beams to the body. Anything without one (a frame half from before 0.19.5 with the quarter panels, bumper and lights hanging on it; a piece left loose by hand in the JBeam workspace) is named in a warning with its node count: in the game it would fall off at spawn. The fix is the usual one, regenerate the part, or join the pieces in the JBeam workspace.

### Under the hood

Every button, dropdown option, checkbox and radio in every workspace, and in every window they open, is now pressed by a test on the practice car before a release (951 controls this time): nothing errors, nothing hangs, every window closes.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.5: parts held at both ends, latches in the sandbox, lights get their own material in one click


Projects stay on format v28.

### Parts held at both ends

A part attaches to its parent's nodes. When the parent reaches only one edge of it (a windscreen on a tub whose nodes end at the cowl, an exocage standing on a body shell, a roof-edge wing), the part was held along that one line and pivoted about it: in the app's sandbox the crawler's windscreen and cage leaned over by nearly a metre, and the game would have shown the same. Now the far end holds on to a rigid relative beside it under the same parent, a roof, a cage, a fixed panel, when the parent can't reach it. Never a door, glass, a light or an add-on, nor anything that moves, so nothing ties a door to the body. Regenerate a part (or the car) to get the new attachments.

### One piece, whatever the model is made of

A part modelled as separate shells (a ladder frame of rails and cross-members, a cage of tubes, a dashboard in pieces) got its beams from each shell's own edges and none between them, so the structure was several islands: the hauler's frame was two halves, front and rear, with nothing joining them, and in the game the truck would have broken in two at spawn. Generation now bridges every island to its nearest neighbour by its closest node pairs, whatever the bracing setting. Regenerate a part to get the bridges; the JBeam workspace's Checks tab already reported "disconnected structures" and is where to look.

### Sunroofs hinge properly

A sunroof's hinge was guessed by the door rule, which hinges up a part's front edge: a flat panel lying down has no height there, so both hinge points landed on one node, a beam of no length went into the jbeam, and the game reported a zero-size beam while the sunroof hung by nothing. A sunroof now hinges along its front edge and latches at the rear, like a bonnet in reverse, and no flat panel of any kind gets both hinge points on one node.

### The sandbox holds doors shut

The settle and stand tests in the Testing workspace had no latch: every hinged door, bonnet and tailgate fell open under gravity and showed as a metre of sag. The sandbox now holds each auto-latching part shut with a beam between its latch pair, as the game's coupler does from spawn, letting go at the latch's strength; the swing and yank tests release it first. The jack stands no longer pick a diffuser's or skirt's featherweight node as a stand, and their damping now scales with the node it holds (a fixed 4000 on a 0.3 kg node was itself unstable and threw three of the showcase cars across the map).

### Lights that share a material

A light whose material is also on other parts can't glow in the game (the export would light the whole body up), so the export warned and left you to make a material by hand in the Materials workspace. The warning now has a button, **Give the lights their own material**: each shared material gets a copy, named after it with "_light", on the light meshes only, and the export's glow map picks it up. One undo step. The practice car, whose whole model shares one material, now exports with no warnings at all.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.4: more names sorted on import


Projects stay on format v28.

### Sorting into parts

Auto-classify reads more of the names modders give their meshes:

- UK English: a **wing** with a side (Wing_L, Front_Wing_Right) is a fender, at the rear (Rear_Wing_L) a quarter panel; a wing with no side (Rear_Wing, GT_Wing) is still the aero wing. **Boot lid**, **tail lamp**, **rear screen** and **front screen**, **petrol flap**, **tailpipe** and **silencer**.
- Everyday names: **driver seat** and **passenger seat**, **driver door** and **passenger door**, **accelerator**, and Pedal_Brake and Pedal_Gas sort as pedals with full confidence.
- The head unit no longer claims every mesh with "screen" in its name (a rear screen was being read as a radio), and a high-mount stop light is no longer taken for an engine mount.
- Lights and interior: DRL, headlight glass, centre brake light, side repeater, glovebox, air vents, gear knob, rear view mirror, speakers, instrument cluster and odometer, inner and outer door handles.
- Under the bonnet and underneath: alternator, sump and oil pan, cam, valve, rocker and timing covers, starter, water pump (all engine), catalyst (exhaust), undertray and belly pan (skid plate).

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.3: springs matched to the car's weight


Projects stay on format v28.

### Springs for this car's weight

A suspension borrowed from the game is sprung for the car it came from. Under a car much heavier it sits on its bump stops and rubs the arches (the Covet's under a 1,400 kg body sat on the ground and broke a wing at spawn); under one much lighter it sits high and rides hard. The Suspension workspace now says so on the axle, with the number, and one click, **Springs ×1.4 for this car**, scales every spring rate and damper of the set's strut, spring and shock parts by the weight ratio. Springs ×k keep the ride height the game's car had (deflection is weight over rate); dampers ×k keep the damping ratio. The structural beams of those parts (a strut's tube) are left alone. **As the game made them** puts the numbers back. The scale is an edit on the axle, like the driveline builder's, so it lands in the exported jbeam and in every configuration.

The export's "made for a car about N kg" warning stays for the axles you leave as they are.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.2: hinges on any edge, nodes moved out of the tyres, variants hinged too, quieter export


Projects stay on format v28.

### Hinges on any edge

A hinged part's settings have **Hinges on**: front, rear, left, right, top or bottom edge of the part. Pick one and the hinge line runs the length of that edge, the latch moves to the opposite edge, and the swing goes away from the body: a bonnet that opens from the front, a gull-wing door, a tailgate that drops instead of lifting. **Flip swing** still turns the swing the other way, and a line set from two nodes shows as "Two nodes".

### Nodes out of the tyres, in one click

When a body's nodes start inside the game's tyres (a 20-inch wheel in an arch drawn for 15), the game pushes them out at spawn, bending the wing and sometimes breaking the suspension. The export warned and left the fix to you. The warning now comes with a button, **Move the nodes out of the tyres**: each node inside a tyre moves straight out from the axle to just past the tread (2 cm clear), keeping its place along the axle. One undo step; the moved nodes count as placed by hand, so Generate keeps them.

### Fixed

- **Hinge all** skipped variant panels: a Sport hood or a Race door stayed bolted shut while the stock one opened (the export warned about it on every run). Variants now get their own hinge, from their own nodes.
- The export warned "has no meshes; it exports as an empty slot option" for every part the export in fact leaves out (a model's own wheels and tyres once the game's suspension is fitted: eight warnings on a car with four wheels). It now says nothing about a part with nothing left in it, and warns only when a part with structure but no mesh exports as an invisible slot option.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.1: animated parts can be taken off again


Projects stay on format v28.

### Fixed

- An animated part (a steering wheel, needle or pedal under Animated parts in the Moving parts workspace) looked like it could not be removed: the only way was a Stop animating button at the very bottom of its settings, below the fold on a short window. Every row in the Moving parts list now has an × (animated parts and scripted movement both), and the Animation section's bin sits in its header.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.19.0: trucks with any number of axles, steering range, fuel capacity, three more cars built start to finish


Projects move to format v28 (an axle's steering range, the car's fuel capacity); older projects open and upgrade as always.

### As many axles as the truck has

**Add axle** in the Suspension workspace puts another axle behind the last; each has its position, a name (it names the slot in the parts menu: Front steer, Second steer, Rear drive…), its track, and **Steers**, which now decides which of the game's suspensions it's offered. Before, a third axle could not be exported: the game's wheel parts state the same wheel nodes on every axle of one end, and the same suspension on two axles named its wheels and differentials twice. Now:

- An axle beyond the first of its end (a twin-steer truck's second front axle, a tandem's second drive axle) **carries its own copies of the wheels and tyres** picked for it in the Wheels picker, renamed with everything else, so the game can build every wheel. The export says so in a warning: that axle's slot offers those copies, not every wheel of the lug count.
- The same game suspension on two axles gets **its own wheel and drivetrain device names** on the second (RL → RL_R2, differential_R → differential_R_R2), wherever its parts name them. The Drive shafts card shows the same names.
- The **Wheels** picker puts matching wheels on every other axle with the same lugs, not just one.

**Steering range** on a steered axle scales its suspension's steering travel (every kind of steering hydro the game's cars use): a twin-steer truck's second axle at 60% turns less than the first. 0% leaves a steered suspension straight.

### Fuel capacity

The **Fuel** card in the Engine workspace sets what the car's tank holds (60 L unless you say); several engines fitted share it between the tanks they ask for. Before, every car carried 60 L.

### Three more cars built through the app, start to finish

`scripts/dev/buildShowcaseCars.mts` now makes five cars, and the desktop harness (`--showcase`, with `--beamng-install`) builds each one the way a user would, now with everything the app can do: the parts' weights, the structure, every axle with the game's suspensions and their options, the wheel picker, engines and fuel, the horn, every opening panel hinged, every needle and pedal animated, scripted wipers, windows, mirrors, seats, sunroof and head unit plus every other script template, a handle on every door and a horn button, interior cameras, plates, hitch, nitrous, a paint design, factory paints, a tuning variable, the configurations, then save, export, lint and the 2000 Hz check of every configuration.

- **Forge Hauler 8x8**: a twin-steer heavy haulage truck with a sleeper cab, two 400 L saddle tanks and a belly tank (1200 L), on four of the MD-Series' axles (the second steer at 60%), with the D-Series desert axles as options; the T-Series 900CUI I6 and 1100CUI V8, the MD-Series diesel and the D-Series diesel V8. Long Haul, Heavy Tow (fifth wheel, ballast, winch bumper) and Expedition (bull bar, roof box, light bar, snorkel, spare) versions.
- **Forge Estate**: a 1990s family wagon with four doors, a tailgate, sunroof, power windows and seats, on the ETK 800's suspension (the wide one and, at the front, the Vivace's rally as options), with four ETK engines. Base, Sport, Rally, Police and Taxi versions.
- **Forge Camper**: a 1980s van conversion with a sliding door, a pop-top, a bed and a kitchen, on the H-Series' axles (4-link and heavy dually as options), with four H-Series engines. Camper, Cargo, Shuttle, Heavy Duty and Race versions.

The harness writes each one out as a project (`.jbforge`) and as a mod; they are not part of this release, and they have not been driven in the game yet.

### refNodes

"The body has no refNodes: regenerate the body" blocked the export of a car whose body nodes came any way but Generate (the JBeam workspace, a car brought in from the game, an older project). The export now places them from the body's nodes itself, and the body's Structure section has a **Place refNodes** button to put them in the project whenever you want (a truck with no body shell uses its frame).

### Fixed

- A suspension whose own wheel part sits in a slot with a node offset (the MD-Series) was read with its wheels 1.3 m in front of the axle and 0.5 m apart, so it was placed a metre off and its track read as 0.97 m. Slot offsets are now baked into node positions when a set is read.
- A truck with a cab and a frame but no body shell left its doors with no parent part, so nothing could be hinged. Doors and the like now hang on the cab.
- The Moving parts panel's animation suggestions read only the renamed mesh names, so a "speedo_needle" shown as "gauge_cluster_2" was never offered. They now read the name the mesh had in the file as well, and the game's suspension and engine meshes are left out (a steering knuckle is not a steering wheel).
- Script templates whose default keys another script already uses get free keys when added (same modifier, next letter or digit); a car with every template had five pairs on one key.
- A node of a borrowed suspension that sits past the plain 2000 Hz solver's limit under its own beams and its bolts (the ETK 800's rear subframe centre, 4 kg under 70 MN/m) is given the weight that puts it inside; the car is a few kilograms heavier.
- A generated node is never lighter than 0.15 kg: a 0.3 kg reverse light's 0.04 kg nodes could not be stepped at 2000 Hz whatever its beams were softened to.
- Parts whose every mesh is set to Ignore no longer warn that they export as an empty slot option; they are left out of the mod.
- The 2000 Hz check reads node weights given as formulas (a part with a weight tuning variable).
- The mod linter accepts "@name" texture maps (the game makes them at run time: a head unit's screen).
- The structure section's weight field and the axle's name can be set by their labels (accessibility).

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.18.0: the game's wheels, other suspensions per axle, two cars built start to finish


Projects move to format v27 (an axle's other suspensions); older projects open and upgrade as always.

### Wheel picker

On a fitted axle, **Wheels** lists every wheel in the game that fits its hubs: 435 for 5-lug hubs, by size (14″ to 26″), brand and name, with the game's price. Search by anything in the name. The pick becomes the wheel the car comes with, its tyres follow, and the matching front or rear wheel goes on the other axle when it takes the same lugs. The wheel slot stays the game's, so the whole range of that lug count is still in the parts menu in game; before, a wheel chosen as a part option was copied into the mod and the slot took only the copies.

### Other suspensions for an axle

**Add another suspension** on a fitted axle puts a second (or third) game suspension in the same slot. Each configuration picks one, the player can swap them in the parts menu, and the fitted one stays the default. Their parts export under their own names (F2, R2…), their wheels follow the axle's wheel pick, and the track you set on the axle widens or narrows each of them.

### Two cars built through the app, start to finish

`scripts/dev/buildShowcaseCars.mts` makes two cars in code, 76 and 64 named parts each, with variant parts for the versions a configuration can pick: the **Forge Crawler**, a rock-crawling buggy with a removable top, and the **Forge GP60**, an early-1960s style Grand Prix car. The desktop harness (`--showcase`, with `--beamng-install`) then builds each one the way a user would: import and sort, Generate, axles with the Hopper's crawler live axles and the Bolide's race suspension plus the other suspensions each version picks, wheels from the picker, four engines each with the gearbox, a horn, hinged doors and lids, a tow hitch and nitrous, and four or five configurations (rock crawler, drift, trophy truck, race; grand prix, race, rally, drift, trophy), each with its own suspension, engine, sound, bumpers and parts. The exported mods lint clean and hold together at 2000 Hz in every configuration. They have not been driven in the game yet.

### Fixed

- A part whose meshes were all set to Ignore still went into the mod as an empty part, and showed up as a slot in every configuration.
- The wheel picker's filters squeezed its list under the status bar on hubs with many brands.
- A warning before export when an axle's track squeezes or stretches a fitted suspension (or one of its alternates) more than about 10% from its own width: the Sunburst's rally struts squeezed to 84% came apart at spawn.
- A game suspension whose node weights switch on one of its own car's component flags (the Sunburst's rally arms) is written out with the value the game takes in a mod that declares no components, so the 2000 Hz check and other readers of the mod see a number, not a formula.

- The 2000 Hz check (`scripts/dev/jbeamStability.mts`) reads formula node positions (the Autobello's hubs) with the parts' variable defaults, as the game does, instead of calling them not-a-number.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.17.2: generated parts laid out like the game's


Projects stay at format v26.

### Generated parts laid out like the game's

0.17.0 took the game's beam numbers from all 38 of its cars. This release takes its layouts too. Every part of every car was measured for how many nodes it has for its size and how it hangs on its parent, and the generator now follows that (`docs/structure-study.md` has the table, ours beside the game's):

- **Node count from size.** A door, hood, bumper, wing, spoiler, grille, light, seat or tank gets as many nodes as the game gives a part that size: a bumper went from 47 nodes per square metre to 29 (the game's is 25), a spoiler from 24 to 33 (35). The Detail slider still moves it, 0.6× to 1.4× around that.
- **Attachments like the game's.** A panel hangs on 3 beams per attached node, on about three quarters of its nodes. Before, bumpers, grilles and spoilers hung on 2 beams on a third of their nodes, which is where a lot of "wonky" came from: a part held along one edge pivots about it.

Regenerate the structure of an older project to pick this up (Generate, then Export).

### Known problems

- Side skirts still come out denser than the game's: a long thin part is given extra nodes so the game can hang its mesh on it.
- The latch sounds and the horn choice have not been driven in the game yet.
- Bonnets and boot lids unlatch but don't lift on their own yet.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.17.1: Sound as a workspace, bumpers of their own, the stretched suspension on screen


Projects stay at format v26.

### What changed since 0.17.0

- **Sound is a workspace tab** on the toolbar, after Engine (engine mods get it too). It was only a tab in the Properties column, which was easy to miss.
- **Bumpers have a beam preset of their own** (`Bumper`): stiffer and heavier than skirts and spoilers, as the game's are. Regenerate a bumper to pick it up.
- **The 3D view shows a fitted suspension stretched to the axle's track**, the way the export writes it; before, only the export moved.
- The structure presets measured over all 38 cars in 0.17.0 are kept, with one correction: plastic panels and light mechanical parts keep their old stiffness (the game's would blow a thin skirt or a steering wheel up at spawn, since generated nodes are lighter than the game's) and take only the game's deform and strength.

### Known problems

- The latch sounds and the horn choice have not been driven in the game this round.
- Bonnets and boot lids unlatch but don't lift on their own yet.
- Parts from very different vehicles on one car can still come apart at spawn.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool/issues).

## 0.17.0: the Sound tab, track width, and structure numbers from every car in the game


Projects are now format v26. 0.17 opens every older project; 0.16 can't open a project saved by 0.17.

### The Sound tab

A new tab in the Properties column, between Engine & gearbox and Configurations. Everything it sets is written into the mod's own files: the game's sounds are read, never changed.

- **Engine voice.** Which recordings the intake and the exhaust play: any of the game's engine sounds, or one of your own. Play it and sweep the revs to hear it.
- **My engine sounds.** A **pitched copy** of a game sound (above 1 it sounds bigger and lazier, below 1 smaller and revvier), or a sound **from your recordings** (ogg, wav or flac, each a steady note at the revs in its file name, on or off throttle). The newer game sounds are synthesized in its audio bank and can't be copied, only mixed.
- **Engine mix.** Intake and exhaust volume, on- and off-load volume, muffling, bass, treble, EQ, backfires, and the turbo's whine, hiss and blow-off. Each can be left adjustable in the game's tuning menu.
- **Gear whine**, down to silent.
- **Car.** The horn (any of the game's), the latch recordings for doors, hood and boot, and how much the cabin muffles the outside.

Every exported car now has a horn. It had no horn slot before.

### Track width

The axle's Track field did nothing. Now fitting a game suspension sets Track to the set's own width, and changing it stretches the suspension sideways on export: hubs, arms and wheels move out or in together. The 3D view still shows the set as the game made it.

### Structure numbers from every car in the game

The generator's beam presets came from one car, the Sunburst. They are now the medians over all 38 drivable cars (`docs/structure-study.md`):

- the body shell is three times stronger than it was,
- trim (lights, mirrors, dashboards, exhausts) is as stiff and as strong as the game's, instead of tearing off at a touch; bumpers, skirts and spoilers keep their stiffness but take the game's strength,
- glass is damped like the game's (25, not 250),
- engine blocks are 6M spring, not 15M.

Regenerate the structure of an older project to pick these up.

### Known problems

- The latch sounds and the horn choice have not been driven in the game this round.
- Bonnets and boot lids unlatch but don't lift on their own yet.
- Parts from very different vehicles on one car can still come apart at spawn.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge/issues).

## 0.16.0: inside BeamNG on F10, every game setting in reach, AI mode, and a download library


Projects are now format v25. 0.16 opens every older project; 0.15 can't open a project saved by 0.16.

The first time it starts, and once after this update, JBeam Forge reads the parts of your BeamNG.drive install. That takes a few minutes; the suspension, engine and gearbox pickers say so and fill in when it is done.

### Known problems

- Bonnets and boot lids unlatch but don't lift on their own yet. Doors are fine.
- Parts from very different vehicles on one car (a dump truck's axle under a hatchback) can still come apart at spawn.
- An engine much bigger than the engine bay breaks its own mounts. Export warns; it doesn't fix it.
- The suspension travel check works on about four in ten of the game's suspensions so far, mostly rear ones.
- Trailers are not supported beyond a tow hitch.
- The Linux version has not been tried on a real Linux PC with BeamNG yet.

Please report what breaks: [GitHub Issues](https://github.com/Connor-Moyle/jbeam-forge/issues).

### What the game said, and what it measured

- **What the game said** (Export, Test results, or the command palette) reads BeamNG's log after you've spawned the car and lists what went wrong with it, first causes first: missing parts, nodes, meshes, materials and variables, each with a button that jumps to the part in the editor.
- **Measure** (JBeam Forge in the game) puts the car through the game's own performance tests on its test map: 0-100 km/h, top speed, braking and off-road. The figures show in the game's vehicle selector straight away, and the next export writes them into the mod so they go wherever it goes.
- Each project remembers the BeamNG version it was made for, and says so when you open it after a game update, since that's when mods most often break.
- Export warns when another mod in your mods folder has a car folder with the same name. The game merges the two, and a car can come apart at spawn without anything looking wrong.

### Blender add-on

A small add-on for Blender (in the sidebar, N): pick a part type, position and variant and it names the selected meshes the way JBeam Forge reads them (`mycar_door_FL`, `mycar_bumper_race_F`), with extra pieces of a part numbered so they stay one part. **Export for JBeam Forge** writes the model; import that file once and, from then on, every save in Blender updates the car in JBeam Forge with your parts kept.

### Engine figures

The engine builder has **Set the figures (advanced)**: type the power, torque and rev limit you want, and the curve is reshaped to match.

### Structure, checked against the game's own cars

Each part's Structure section has a report card that compares its node weights, bracing, beam lengths and collision against the game's own cars, and says in plain words what to change when one is out of range.

### JBeam Forge inside BeamNG.drive

Press **F10** while driving and Forge opens over the game, the way the World Editor does on F11. Press F10 again to drive on.

- **The car I'm driving** opens that car as a project with its current configuration: every part, node and beam as the game built it, its models and its materials.
- **On the car** draws your project's structure on the car you're in.
- **Drive it** installs your mod as it is now and spawns it, in the game's own physics.

Install it from Settings → BeamNG.drive → JBeam Forge in the game. It comes with the app and keeps itself at the same version.

### Every setting, and your own versions of parts

- Every setting of a fitted engine or gearbox has a game-pad button: press it to make that value adjustable in the game's tuning menu, between a lowest and highest you choose.
- **Make a version** of any part of a fitted engine or gearbox: a race radiator with a bigger core and more coolant, a sport oil pan, a short-ratio gearbox. Each has its own name, price and values and shows up in the parts menu next to the original.
- Cooling, oil, fuel and brake settings now have proper names and ranges. **Advanced mode** (Settings → General) lists every number the game's parts have.
- Axles have a **Brakes & diff** page: brake torque, handbrake, brake response and cooling, tyre pressure and ABS, as well as the differentials.

### AI mode

Optional, and works with any AI you already use. Pick jobs (names and descriptions, prices, weights, structure, material looks, hinges and handles, scripts, configurations, vehicle details, engine and gearbox tune, tuning options), copy the request into ChatGPT, Copilot, Gemini, Claude or anything else, and paste the answer back. Every change is checked and listed before you apply it, and a round is one undo step. **Iterate** asks again with your feedback.

No account and nothing to sign in to. Settings → AI mode can send requests for you with your own key, or to a free model on your own PC (Ollama, LM Studio).

### Downloads in one library

Materials, meshes and scripts now come from one public library that rebuilds itself whenever something is added. The app finds it without any setup. If you look after content, Settings → Downloads → Publishing adds materials, scripts and finished folders and publishes them from inside the app.

### Linux

JBeam Forge now runs on Linux too, from the same code as the Windows version. It finds BeamNG.drive whether you play the native Linux build or the Windows one through Steam's Proton (Steam from the package, Flatpak or Snap), and installs JBeam Forge in the game into whichever you play. Updates work the same way: the app offers the new AppImage or .deb.

Also on Windows: a moved BeamNG user folder (the game's "user folder" option) is now found by itself.

### Help

A **Reference** section in the Help centre covers every part of the app, each page from the basics to the advanced settings.

**Tutorials**: every tutorial in the app, step by step, in the order a mod comes together (getting started, building the car, moving parts and controls, engine and wheels, vehicle scripts, finishing and sharing, part mods, going further). The interactive ones start from Help and open the right workspace, and every vehicle script has its own.

### More to start from

- 76 material presets, with a new Wraps & special group.
- 16 more engine designs, from a kei three to a W16, diesel and electric.
- Classic, service and fleet paints, and more paint schemes.
- Seven more vehicle scripts: gauge needle, trip computer, central locking, daytime running lights, low-fuel warning, seatbelt reminder and gear display.
- Three more example extensions: Mod checklist, Quick adjust and the Warning lights pack.

### Fixed

Tested by exporting the demo car with dozens of the game's suspensions, engines and gearboxes, every vehicle script and every extra, and spawning each one in BeamNG.drive:

- Borrowed suspension parts whose own nodes all sit at one height (the Autobello's tie rods, several lower arms and limit straps) stretched or failed to load ("VY node not found"). They now also take the new car's body, the way they took a body node on their own car.
- A borrowed suspension, engine or gearbox could bolt onto whatever part of your car was nearest, including the doors, the hood or an engine block, and pull the car apart as it settled. They now bolt only to the body and its structure (frame, floor, subframes and the like).
- Where your body had no node close to a borrowed suspension's mounting point, several mounting points were pulled onto the same body node, the arms lost their shape and the car came apart. Each mounting point now stays where the suspension needs it and is bolted to the body around it (never to another borrowed part: a gearbox bolted to the engine's exhaust pulled it off).
- Parts of a borrowed suspension that its own car's body also held (the Autobello's front crossmember node) swung free on the new car; they're now bolted to the new body as well. Bolts are sized to the node's weight, the steering's hydraulics count towards it, and a point that lies flat with its three nearest body nodes gets a fourth out of that plane.
- Some game parts check whether a setting exists at all (the Barstow's rear track width). Export no longer gives those a value, which moved the Barstow's rear wheels a metre out.
- The second of two doors that share a node prefix (the front right, usually) was exported without its latch, so it hung open. Both doors now latch.
- Parts tucked against each other (a grille behind the bumper, headlights in their housings) pushed themselves apart when the car spawned, breaking their mounts and stretching their meshes. Nodes that start against another part's surface now stay out of self-collision; everything else still collides.
- A gearbox from one car fitted to another car's engine could tie its stiffest beams to a tiny exhaust node, and the car shook itself apart at spawn. Parts now attach to the nearest node heavy enough to hold them.
- A suspension that brings its own wheel (the Covet three-wheeler's tractor wheel) now brings that wheel along, instead of pointing at a part the mod didn't have.
- A tandem rear axle (the dump truck's) with a front suspension was refused as if it covered both ends. It's now allowed.
- An electric motor with a gearbox made for a combustion engine (one with a clutch, or a dual-clutch) is now stopped at export with an explanation; the car couldn't start.
- Two axles whose suspensions make the same wheels (a rear suspension fitted to the front, or a trailer's axle, which names its wheels as front ones) are now stopped at export with which axle to change; the game merged the wheels and the car came apart at the hubs.
- An engine whose power never reaches a wheel (a front-engined car's driveshaft behind a rear-engined buggy's axle, which has no differential) is now stopped at export, with where the drive stops and what to fit.
- A gearbox's launch and shift revs are now brought into the fitted engine's range. A race gearbox behind a low-revving diesel waited for revs the engine never reached, and the car sat still at full throttle. Revs you set yourself are kept.
- Generated structure is now built the way the game's own cars are, from measurements of eight of them. A part gets about the number of nodes the game gives that kind of part (a body about 130 where it had 250, a door 19 where it had 43, a wing 12 where it had 25), each node about twice as heavy, with stiffer beams to match. The practice car went from 1,300 nodes to about 730, and beams no longer have to be softened as far to keep the car stable. Regenerate a project's structure to get it.
- Panels wrapped in a hull (doors aside, most of them) are built as two mirrored halves, so the left and right nodes of a bonnet, bumper or grille match exactly. They used to come out different on each side.
- A long thin part (a grille, a side skirt) gets enough nodes for the game to hang its mesh on; with too few in a row the game reported "VY node not found" and left the mesh behind.
- Thin panels (bonnet, boot lid, doors, roof) now get stiffener nodes on their inner side, tied to the skin all round, the way the game's own panels are built. A panel made from its skin alone had no depth to resist bending with, and a bonnet sagged into the engine bay.
- Nodes of one part are kept at least 4 cm apart (9 cm on a thin panel, where each edge had a node on both faces). A mesh hung on nodes a few millimetres apart tore into spikes at the first movement.
- A hinged part's hinge and latch nodes are no longer in the group its meshes are hung on. They sit on top of skin nodes, and the game built the mesh's frame on two nodes no distance apart: the skin tore there.
- Beams are softened less to keep a car stable. The limit is now set from the game's own cars (measured over 50,000 of their nodes); it was below the game's own median, which made a body about a sixth as stiff as a real one.
- The hub nodes of a fitted suspension keep the game's names, so the game's wheel parts land on them. Renamed, an older car's suspension (the Covet's, the 200BX's) had two hubs a side and the wheels broke off at spawn; a hub is also never bolted to the body or taken for one of its mounting points.
- With one of the game's engines fitted, your car's own engine model becomes a light shell that collides with nothing, in place of a second engine block fighting the first for the bay. The engine is also kept below the top of your own engine model, with a warning when it is taller.
- JBeam Forge in the game has a Check button: it unlatches and shuts every door and lid, drives the car round a skidpad, and runs it into a bollard at 50 km/h, then says pass or fail for each on screen. The Test panel in the desktop app shows the last results for the car, and sets the game's pole crash beside the sandbox's.
- The sandbox can crash the car from behind, sideways into a pole, drop it on its roof, and run a wall crash at five speeds in a row.
- The command palette can start the whole car's structure as a hatchback, coupé, saloon, pickup, truck or trailer: it sets the parts' weights and detail for that kind of vehicle and generates.
- A bonnet or boot lid is pushed open with a little more than its own weight when unlatched (a door's 50 N didn't lift it). In testing the lids still stay down when unlatched; that is a known fault.
- New scripts: Stability control (eases the throttle while the car slides sideways further than you allow) and Drive modes (a key steps through Eco, Comfort and Sport; the mode is an output a gauge or screen can show). They share the throttle with traction control, so a car can have all three.
- The Suspension tab can work a fitted suspension through its travel on a rig: how far each wheel moves for a load, and what its camber and toe do on the way, so bump steer shows before you spawn the car. It uses the set's own springs, dampers, bump stops and rails. It works on about four in ten of the game's suspensions so far, mostly rear ones, and says so for the rest.
- Export warns when a fitted engine's block is bigger than your car's own engine model, with how far it reaches and which way.
- Export warns when the car has more nodes, beams, collision triangles or meshes than the heaviest of the game's own cars.
- The bolts that hold a borrowed set are spread over the body nodes around it. One light node carrying seven of them broke at spawn.
- A bonnet's or door's pop-open spring no longer breaks on its own as the car settles.
- New script: Traction control. It eases the throttle while the driven wheels spin faster than the car is moving and gives it back as they grip, with a key to turn it off. Works on any engine with nothing to set up.
- Beams of a borrowed engine or suspension that ran between two points of its own car's frame (mount brackets, subframe braces) are left out. Each of those points is bolted to your body on its own, and the old frame beams fought it: a mid-engined car's engine broke its mounts at spawn.
- A driven axle whose suspension has no differential (the rear of a front-drive car behind a rear-drive gearbox) is now given one, with a half-shaft to each wheel, so the car drives. The export used to stop there. The Engine tab's Drive shafts card shows the whole line from the engine to the wheels, marks what was added, and sets the added differential's final drive and kind. Project format v25.
- File → Export Model now writes FBX, OBJ (with its .mtl), STL, PLY and glTF as text as well as .glb and .dae, with the suspensions, engine and gearbox fitted from the game where they stand on the car. A dialog chooses the format and whether to include the game's parts, hidden meshes, or only the selection.
- Suspension nodes that another part of their own car touched with a bump stop, a sway bar or a half-shaft are no longer bolted to your body. That locked some suspensions solid (the Covet's rear hubs) until something broke.
- Brake calipers ride on the knuckle on suspensions where the first group the game names for it is too small to hang a mesh on.
- A slot of the game's that names a part no file defines (the Rock Bouncer's rear air bump stop) is left empty, as the game leaves it, in place of a missing part in your mod.
- A fitted suspension is placed by where its jbeam puts the wheels, on the axle line and centred between your wheels. It was placed by the size of its meshes, so a set with long springs, a driveshaft or a steering box to one side landed off the axle.
- A fitted engine is placed by its block, where your car's own engine model is (or over the front axle), and a gearbox straight behind it. Both were placed by the middle of their meshes, and an engine that brings its exhaust along ended up a metre ahead of the front bumper.
- Your own wheels, tyres and brakes now turn with the game's wheel on most suspensions. On sets whose hub comes with the game's wheel part (nearly all of them) they were left fixed to the body.
- A gearbox from the game brought its own car's transfer case, driveshaft, differential and half-shafts along. Where the fitted axle had parts of the same name the game ran two of each, and a four-wheel-drive gearbox behind one driven axle sent its power to a shaft that turned nothing. The gearbox now keeps only what leads to your axles, and a centre differential left with one output is locked.
- A bonnet, boot lid or door catch is now tied to the body so it is held every way, however far off the body's nearest nodes are. A bonnet catch whose nearest body nodes all stood in one upright plane with it sat up to 65 mm out of place, the latch never closed and the bonnet rested on its seals. Hinge and catch nodes also no longer collide with the panel they sit under.
- The mounting points of a fitted suspension, engine or gearbox are bolted to your body the same way: more bolts are added until the point is held in every direction. Strut-tower points bolted to three body nodes nearly in line sat 30 to 46 mm out and the struts leaned with them.
- A drive shaft or differential that pushed against its own car's engine block now pushes against the engine you fitted. It used to push against stand-in points bolted to the body, one of which hung 146 mm out of place.
- An engine mount that slid along a rail of its own car's subframe (the Covet's middle mount) is now a plain mount when that rail didn't come along. The game wrenched it away at spawn and the mount broke.
- With nitrous fitted, an engine whose fuel tanks have their own names (the Bolide's two side tanks) had no fuel and never started. The bottle is now added to the engine's own tanks.
- The light shell your own engine model becomes when a game engine is fitted now has beams as light as its nodes. With the block's full stiffness it shook itself 31 mm out of shape on every car.
- Regenerating one side of a pair (only the left door) now mirrors the side left standing, so the pair still matches.
- Left and right parts that are mirror images (doors, side skirts, wings) get mirrored structure. Built each on its own they came out with different nodes, and one side skirt bent three times as far as the other.
- A node of a generated part that its beams didn't hold in some direction (the last node of a long thin part, a corner on a flat panel) gets braces that do.
- A gearbox is placed on the fitted engine's block, by the points the two share, and its beams to the block go to those points by name. A gearbox's mount that is part of the engine and gearbox block is no longer bolted to the body as well; the whole drive line hung from that bolt and it broke at spawn.
- An engine whose radiator or front end would stand ahead of your car's nose is moved back until it fits (up to a third of a metre).
- A borrowed suspension's mounting points are read from its car as the game ships it. A car with a stretched or long frame among its parts (the Grand Marshal's limousine) names the same points further back, and the suspension's mounts could land 2.5 m behind your car and tear its tail off at spawn. The game's parts are read again for this, once.
- Parts of the game's that fit several slots (one intake for three Sunburst engines, 117 parts in all) now fit their slots in your mod. They were left out in the game.
- A slot of the game's whose default part is made for another slot (the ETK's rear differential names the front final drive) gets the part of the right slot with the nearest name.
- A gearbox that brings its own transfer case (the pickup's and the van's four-wheel drive) keeps it: the axle that isn't connected yet goes on the transfer case's free output. Both axles used to hang behind the front output, which the game leaves disconnected until four-wheel drive is chosen, and the car revved without moving.
- Materials a borrowed part's glow map or material swap names (a gear indicator's lit face, each of the Scintilla's brake discs) are brought into the mod with the rest.
- A prop of a borrowed set that hangs wholly on its own car's cabin (a transaxle's clutch pedal) is left out. Its three floor points stood in front of your car's bumper and broke loose. Only mounting points a set really uses are made.
- A borrowed mesh bound to nodes strung along one line (the Lansdale's rear panhard rod) also takes your car's body, so the game can place it.
- Export warns when a suspension is under a car much heavier or lighter than the one it was made for (the game's own weight for that car against yours), with what to change. A light car's suspension under a heavy body sits on its bump stops and rubs the arches.
- A node of a borrowed set that its own car held only with a damper is no longer bolted to your body.
- Choosing a suspension, an engine or a gearbox while the game's parts were still being read showed an empty page with no word of why, and Choose suspension could do nothing at all. The pickers now say the parts are being read, fill in by themselves, and offer to read them again if nothing was found.
- The bolts that hold a borrowed subframe to your body are sized to what each node can still carry on top of its own suspension arms. Given full-strength bolts as well, the node shook and a lower arm broke at spawn on five of the game's front suspensions (Bastion, ETK I, Vivace, Covet, Miramar).
- Generated structure keeps out of the wheels. A wing or a body wrapped in a hull was closed across its wheel arch, which put nodes and collision faces in the middle of the wheel: the tyre pushed every wing out of shape at spawn (5 to 60 mm) and a large one broke it. Nodes in a wheel's room are now moved out to the arch, faces through the wheel are left out, and the parts round the arch keep their beams but have no collision faces there. Regenerate the structure to get this.
- Your car's own nodes beside a fitted suspension's wheels no longer collide with the tyre, so a body riding low on a borrowed suspension doesn't hold its wheels back.
- Export warns when several nodes of your structure, or one deep one, sit inside a fitted suspension's tyres (the stock tyre size is read from the game), naming the parts.
- The export's suspension warnings (a trailer's axle under a car among them) only appeared once the Suspension tab had been opened. They now always do.
- Settings a borrowed part uses in its tables (the Hopper crawler's bypass shocks) now get the game's own defaults when nothing else in your car sets them.
- Exported cars now have a drive controller and fuel tank or battery of their own, so they drive with any borrowed engine.
- Closing a side panel no longer makes the other panels grow.
- F10 in the game now opens JBeam Forge reliably, and says so on screen if something in the game is blocking it.

- Changing the game folder while the game's parts were being read lost the change; the new folder is now read afterwards.
- Parts made with the game's own materials wrote material names the game couldn't find; they're now written and defined as the game expects.
- Copy buttons failed when the window wasn't focused.
- Meshes of a car from the game bind to the nodes the game binds them to (a door's skin on the door panel's nodes), so they no longer come loose.

## 0.15.1: game suspensions front and rear


Projects stay format v21, so every 0.14 and 0.15 version opens them.

### Fixed

Found by fitting an ETK 800 front and rear suspension, inline-6 and 6-speed to the practice car and reading the export back the way the game does.

**Node names the game's wheels already use.** The firewall and rear window got nodes named like fw1l and rw1r, which is what the game's wheels call their hub nodes. With a game suspension fitted, the game saw those nodes twice. New structure uses fwal… and rwin… instead. A project generated before stops at export with the part to regenerate (Generate), so nothing broken reaches the game.

**The right wheels driven.** An axle is only driven when it brings its own differential. A suspension whose wheel shafts hang on a differential that stayed behind (the ETK 800's front on a rear-drive car, where the differential is an empty slot) used to get a centre differential sending 40 % of the torque to nothing. Now that axle rolls freely and the gearbox drives the rear through the car's own driveshaft, as on the stock car.

## 0.15.0: a tidier window laid out like Blender, and exports that hold up with the game's own parts


Projects stay format v21, so 0.14 and 0.15 open each other's projects. Your panel layout starts fresh once, because the panels have moved.

### The new layout

The window keeps one shape in every workspace: the 3D view in the middle, what you pick from on the left, what you change on the right.

**Properties column.** The ten unlabelled panel buttons that had piled up on the toolbar are gone. Their tools are now tabs of one column on the right, with a strip of icons down its side, the way Blender does it:
- Inspector
- Materials, Paints, Skin studio
- Suspension, Engine & gearbox
- Configurations, Extras
- Objects library, Reference car

Opening one never squeezes another off the screen any more (the Inspector used to end up a few pixels wide). The column widens when a tool needs the room, and each tab stays as you left it while you look at another. Click the tab that's showing to go back to the Inspector.

**The 3D view has its own header.** Edit nodes on the left; mesh, nodes and beams, X-ray and the material channel on the right.

**Toolbar.** File and undo on the left, then **Generate** and **Test**. On the right, **Configurations** and **Export**, then downloads, help and settings. The steps of a mod have their names on them.

**Workspaces**, in the order a car comes together: Parts (was Editing), Modelling, Materials, JBeam, **Suspension** (new), Engine, Moving parts, Triggers, Scripts, Testing. Ctrl+0 opens Suspension.

**Under the view.** The JBeam file and the test results open below the 3D view instead of beside it.

**Your way round** (Settings → Interface):
- Properties column on the right (like Blender) or on the left; the Scene tree takes the other side.
- Words on every toolbar button, for when the icons are new to you.
- Open a project on the Parts workspace, or on whichever workspace was open last.

### Fixed

**Exports with the game's own parts.** Checked against a real BeamNG.drive install (the practice car with an ETK 800 front suspension, inline-6 and 6-speed; and part mods for the ETK 800):
- With a game engine or gearbox fitted, the export refused to go ("has no structure yet"), and Generate built nodes for them that were never used. They're now treated like a fitted suspension: their own nodes and beams go into the mod.
- An engine's mounts on the gearbox's nodes went missing in the game. They now point at the gearbox's nodes.
- Meshes of a fitted engine or suspension that hung on the original car's body or radiator now ride on your car's body.
- Engine mods couldn't be installed: they were written to a folder named after the car's display name ("ETK 800-Series") instead of its folder (etk800).
- Export was greyed out for tyre, wheel, body panel and engine mods until they had parts, which they never need.
- The fitted engine and suspension cards wrap in a narrow column instead of squeezing the name.
- The materials list showed five rows in a tall panel; it fills the panel until a material is picked, and keeps its rows when one is.
- Node editing switched on by the JBeam workspace stayed on in every other workspace.
- Settings → Rescan now refreshes the suspension, engine and panel pickers straight away (missed 0.14.1).
- A download repository that can't be found says it may not be published yet, instead of only "Not found".

### Also
- The Inspector no longer mentions development phase numbers.
- `npm run lint-mod` reads both slot tables, counts the node groups wheels make, and with `BEAMNG_INSTALL` set resolves the game's common parts the way the game does. `scripts/dev/checkPartMod.mts` checks a part mod against the install.
- The tutorial and help centre follow the new layout, with a step for the Properties column.
- README screenshots of the current version.

## 0.14.1: cars that spawn in the game, parts held all round, suspension wheels on their hubs, and Generate options


Projects stay format v21: 0.14.0 and 0.14.1 open each other's projects. Regenerate the structure (the wand) and export again to get the fixes into a car you've already made.

### Fixed

**Exported cars explode on spawn ("Instability detected", "Error loading vehicle")**
- The game steps its physics at 2000 Hz. Light panel nodes (0.3 kg) carried more spring than a step that size can hold, so they vibrated to infinity in the first frames. Test Mode hid it by quietly taking smaller steps.
- Every export is now checked node by node: a light node first takes up to 1.6× its weight, then any beam still too stiff for it is softened just enough. Values you set by hand, and the beams of fitted game parts, are never changed (the nodes they hang on get weight instead). Test Mode uses the same values, so what you test is what the game gets.
- The practice car: blew up 17 ms after spawning (run at 2000 Hz with no smaller steps); now steady. It weighs 1045 kg (an E30 is about 1100).

**Windows pivoting on one point and dropping; parts sagging**
- Parts were attached only where they came within 15 cm of their parent, so most hung from one edge. Now each part is held all round: every node within 35 cm of an attachment (20 cm for glass), the attachments spanning most of the part both ways, flat parts (glass, a radiator core) held at every node, and at least four well-spread points on the parent (a mirror no longer pivots on one door node).
- A part may also hold on to its grandparent (a grille to the body as well as the bumper), never through a door, hood or trunk.
- Settled on stands, every part of the practice car stays within about 50 mm. Before, the engine bay sagged 512 mm, the grille 406 mm and the rear window 296 mm.

**Fitting a game suspension**
- Your car's own wheels, tyres, discs, drums, hubs and calipers move onto the suspension's hubs (each wheel centred on the axle the game builds it on), and follow it when you drag the suspension to fine-tune.
- In the game they ride on the game's wheel instead of being bolted to the body: the rim and disc spin with the hub, the tyre with the tyre, and the caliper steers with the knuckle.

**Also fixed**
- The suspension, engine and panel pickers listed nothing if the game's folder was scanned while they were closed.
- Viewport keys (N, G, Tab…) work while the mouse is over the 3D view, even right after clicking a toolbar button (as in Blender).

### New

**Generate options**: the arrow beside the Generate button.
- Proxy mode: Best for each part (recommended), Convex hull (body included), Follow the surface, Simplified mesh, or Boxes.
- Detail: Very low to Very high.
- Both are remembered. The choice is written onto each part, so the Inspector shows it and you can still change a single part.

**Convex hull by default**: every part is wrapped in its convex hull (closed, well braced, closest to correct). The body shell still follows its surface, because a hull would bridge its wheel arches and put collision faces through the tyres.

### Under the hood
- Door hinge guess: the two hinge points are always well apart up the door (a hull door has nodes only at its corners). Hull doors swing to their stop and close onto their seals.
- Attach beams are at least 2 cm long.
- `scripts/dev/jbeamStability.mts` checks an exported vehicle folder and runs it at 2000 Hz. `scripts/dev/simParts.mts` settles a project on stands and lists how far each part sags.
- New harness scenarios: the practice car exported and checked at 2000 Hz and on stands; a game suspension fitted to the practice car; each Generate mode; a click-through of every workspace, toolbar button and key.

## 0.14.0: an Engine workspace with an engine designer, Automation engines, and tutorials for scripts, triggers, moving parts and JBeam


Projects are now format v21. 0.14.0 opens projects from every earlier version and brings them up to date; the first save keeps the original beside it (`name.jbforge.v20.bak`) so an older app can still open that copy. Earlier versions can't open projects saved by 0.14.0 and say so (update the app).

### New

**Engine workspace** (its own tab, Ctrl+9, apart from the suspension)
- The camera glides to the engine (the fitted one, the car's own engine meshes, or where an engine will go), the rest of the car turns see-through, and the camera turns slowly round it until you move it. Both are options, on the page and in Settings.

**Engine designer**: build an engine the way you'd design one.
- Layout and cylinders (inline, V, flat, W, rotary, electric), bore and stroke, block and head material, valvetrain and valves per cylinder, variable valve timing, cam profile, intake and exhaust, turbo / twin turbo / supercharger with boost and turbo size, fuel and fuel system, compression, tune, rev limit, idle and flywheel. Electric motors by power and top speed.
- Ten starting points, the E30's M10 and S14 among them.
- Power, torque, weight, rev limit, reliability, fuel use and a dyno update as you go, with warnings for knock, piston speed and valve float. The numbers land near real engines.
- Your design goes on a game engine, which gives it mounts, shape and sound: the closest one is suggested and fitted in one step, or it goes on the engine you already have. Fine-tune every number afterwards in the builder.

**Import an engine from Automation**: Engine workspace → Import from Automation…, then pick the car you exported from Automation to BeamNG (the zip in BeamNG's mods folder). Its engine is fitted straight away (several: pick one), and its gearbox joins the gearbox list. It works like any other engine from then on: tune it, design on it, and its own jbeam goes into your mod.

**Tutorials, with Watch or Skip**
- **Every script template** (wipers, windows, mirrors, head unit and the rest): offered the first time you add one. It walks the real panel: what it does and needs, every setting, picking its meshes, its keys, the values it writes, a test run, then its code block by block with what every line does, tied to your settings and keys.
- **Triggers, Moving parts and the JBeam workspace**: offered the first time each opens; what each control is and how to set it up.
- Replay any of them with the cap buttons; switch the offers off (or bring them all back) in Settings → General.

**Practice car**
- A real engine under the bonnet: a four-cylinder laid over like the M10, with its pulleys, belt, fan, alternator and plug leads. The intake and exhaust manifold are parts of their own; the radiator has its hoses and expansion tank, and the brake servo sits on the firewall.
- Clean panel lines: the bonnet, wings, doors and boot lid come off along straight seams.
- Each front seat is exactly the seat (no bits of floor or the rear-view mirror).
- A carpeted boot floor with the boot lid off.

### Faster

- **Test Mode**: the car's mesh follows the physics without stalling (the practice car's test went from timing out to under 30 seconds).

## 0.13.2: an E30 practice car in parts, credits, and save files that always carry over


Projects are now format v20. 0.13.2 opens projects from every earlier version and brings them up to date; the first save keeps the original beside it (`name.jbforge.v19.bak`) so an older app can still open that copy. Earlier versions can't open projects saved by 0.13.2 and say so (update the app).

### New

**The practice car is a BMW E30**, made from "1982 BMW 3 Series E30" by zairiq-zairiq-123-pixar-cars-bfdi on Sketchfab (https://sketchfab.com/3d-models/1982-bmw-3-series-e30-8d8b44242a52400aae216f7e05b92b36), licensed under CC BY 4.0:
- Smoothed so it's no longer blocky, keeping its sharp edges and panel lines.
- Split into the parts a car comes apart into, so auto-classify sorts it straight away: body, bonnet, boot lid, spoiler, wings, doors, side skirts, bumpers, grille, windscreen, rear and side windows, headlights, tail lights, indicators, mirrors, wheels, tyres, brake calipers, front seats, rear seat, dashboard and steering wheel.
- An engine bay of its own (inner wings with strut towers, firewall, undertray, radiator support) with an engine, radiator and battery, so taking the bonnet off shows something to work on.
- Its textures (lights, tail lights, interior, wheels) come with it.

**Credits** (Help → Credits): every model, texture and piece of software from other people, with their licences and links, plus the authors of credited objects in your library. A mod made from the practice car carries the model's credit in a `credits.txt`.

**Save files always carry over**: projects from every earlier version open in this one with their parts, structure, hinges, animated parts and triggers intact. Real projects saved by earlier versions are kept as test files, and the tests fail if a change to the project format ever comes without an upgrade step. See docs/releasing.md.

**Every release is the next version number**: the release build now refuses a version that isn't newer than the latest release, and never replaces one.

## 0.13.1: a Modelling workspace, a new practice car, and fixes from your testing


Projects stay format v19: 0.13.0 opens projects saved by 0.13.1, but it leaves out meshes reshaped in the new Modelling workspace (it shows them as the file has them).

### New

**Modelling workspace** (the tab after Editing, Ctrl+8): reshape a mesh the way you would in Blender.
- Pick one mesh and choose **Reshape**. Pick points, edges or faces (1, 2, 3); click to pick, Shift+click to add or remove, A for everything, L for everything joined on.
- Move, turn or resize what is picked with the arrows (G, R, S). **Extrude** (E) pulls faces out, or grows a new face from edges; **Fill** (F) makes a face through 3 or 4 points; **Flip normals** (Alt+N) turns faces that show inside out; **Delete** (X).
- Every change is one undo step, and it is kept in the mod: your model file is never changed. Painted faces, materials and splits stay where they were. **Back to the file's shape** undoes all of it for that mesh.
- **Saved again in Blender?** When a model you reshaped here changes on disk, the app asks which version to keep: the new file (your changes in the app are dropped; Undo brings them back), or yours (the file isn't reloaded for now).

**The old Modelling tab is now called Editing**: the same tools as before (the scene, parts, the move arrows on whole meshes, nodes and beams).

**A new practice car**: the tour's car is now an E30-style saloon (still called the demo car) that comes apart like a real model: doors, bonnet, boot lid, wings, bumpers, glass, lights, indicators, mirrors, seats, dashboard, steering wheel, engine bay parts, wheels, tyres and brakes are each their own piece, with panels that have an inside so they look solid with the next one off.

**Suspension check** (the Suspension panel, and the Testing tab): drop the car onto its wheels, or push the body down by hand, and see each tyre's gap to the body at full bump and at rest, and the ground clearance. A quick visual check before the game.

**Place game parts right after fitting them**: a fitted engine, gearbox or suspension is picked up with the move arrows as soon as it's in, and has a Move button on its card; its physics moves with it.

**Build your own engine or gearbox** is now said plainly on the engine and gearbox cards.

**Moving parts: move the part itself**: previews swing the real door, bonnet or boot (put back afterwards) instead of a see-through copy. The choice is remembered.

**Skin studio in three steps**: choose the panels, lay them out, then save the template or make a skin from a painted one, one clear button per step. Parts from the game (fitted engines and suspensions, a panel mod's guide, parts using BeamNG's own materials) are never listed or laid out.

**Structure closer to the car's shape**: cross-car bracing only at the floor, roof and ends (no longer through the cabin), and a denser body, so fewer beams float outside the panels.

### Fixed

- **Export crash** "Cannot read properties of undefined (reading 'toFixed')": models with missing normals, colours or out-of-range triangles now export (the odd triangle is skipped and logged).
- **Dropdowns inside windows** (Settings resolution, frame rate and every other list) opened behind the window.
- **Materials panel**: the editor has the whole right column, and the preview folds away on short screens.
- **Copy error report** gives a short report (what happened, where, the last few problems) instead of a huge dump.
- **Test Mode**: the car shows from the start, and the mesh toggle (Alt+1) works there too.
- **Scripts**: survive a vehicle reset in the game (they failed after pressing R), keys are set by pressing them, and sliders work when the panel is narrow.
- **Slowing down after a while**: repeated errors can no longer flood the log, and a performance line goes into the log every 2 minutes so a report shows what was happening.
- **Tour**: step instructions look like instructions, not links, and say where to click. Closing the practice car with the tour open no longer hides the save prompt, and Test Mode stops when a mod closes.

## 0.13.0: workspaces, JBeam editing, part mods, Skin studio, importers, undo and a first-run tour


### New

**A tour on first start**
- The first time the app opens, a short tour runs on a practice car: it highlights one button at a time with a tip beside it and walks through the scene, sorting meshes into parts, materials, nodes and beams, the JBeam workspace, testing, moving parts, triggers and export. Skip it at any step; replay it from the home screen (Learn).
- **Help centre** (the ? button, Shift+F1): guides with worked examples, from your first mod to extensions.

**Workspaces**: tabs for Modelling, Materials, JBeam, Moving parts, Triggers, Scripts and Testing, each laid out for its job.

**JBeam workspace**
- Tables of nodes, beams and triangles: exact positions, weights and any jbeam property, typed in; hand-set values win over the part's preset on export.
- Name nodes logically by part and side in one go; move, scale, weigh and set properties on many at once; mirror to the other side; make triangles from picked nodes.
- Checks for short and long beams, nodes with too few beams, overlaps and flipped triangles, each shown in the viewport.
- Advanced mode (Settings → JBeam) shows every property, with the checks' limits and naming style adjustable.

**Moving parts and Triggers**
- Moving parts: doors, bonnets, boots, steering wheels and needles in one list with presets and previews.
- Triggers: place clickable boxes on the car, size and mirror them, and wire them to actions (open a door, a light, a script's key).

**Your model stays live**: when you save the model again in Blender, the app reloads it and keeps your parts, materials and structure (per mod, and Settings → Files).

**Skin studio** (Materials workspace): skins made easy.
- **Unwrap for skins**: the body panels are laid out like a skin template, seen from the left, the top, the right, the front and the rear. Every panel sits where it is on the car at one scale, so a stripe on the side view runs straight across the doors. Seams follow the views, and lone triangles are tidied so curved panels stay whole. The inside of a door shares its outside's place; flipped faces still land on the right side.
- Picks the body panels for you (not glass, lights, wheels or the interior), with a live preview by part or by stretch, and options: how far curved panels lean to the sides, one design for both sides, a full underside band.
- **Templates**: a PNG (2048 to 8192) and a layered SVG for Inkscape, Photoshop or GIMP: panels in colour and outlined, part names, each view titled with the way the car faces, the centre line and a one-metre bar.
- **See it on the car**: the template, or any skin, shown in the viewport.
- **New skin from a painted template**: your image becomes a paint design players pick in the game. Materials the panels share with other parts are copied when laying out, so a skin never lands where it shouldn't.

**DDS textures**: textures go into the mod as DDS with mipmaps (BC1, BC3 or BC5 for normal maps), with a size limit (per mod, and Settings → Export).

**More kinds of mod** (New mod)
- **Engine**: a changed engine from a car in the game, added to that car's parts menu.
- **Tyres**: universal tyres with your sizes, tread, pressures and grip, for every car whose rims take them.
- **Wheels**: universal rims (diameter, width, lugs, offset) for every car with that hub.
- **Body panel**: a new hood, bumper, door, fender, spoiler… for a car in the game. Pick the car and the panel from your install, bring in the stock panel as a guide to line up against, import your model: the mod adds it to that car's parts menu on the stock part's physics, so it attaches, bends and breaks like the original.

**Preferences like Blender's**: themes and accents, density and font size, navigation and editing options, and a keymap editor.

**Extensions**
- Extensions can read folders you pick for them (zips too), import models, start mods and sort meshes into parts.
- Examples come with the app (Settings → Extensions): **Forge toolbox**, a **BeamNG vehicle importer** (a car from the game or a mod: models, nodes, beams and triangles with their values, and every jbeam and configuration file for reference) and a **Car Mechanic Simulator 2021 importer** (proof of concept, from models exported with AssetStudio or AssetRipper).
- Their commands are also on the home screen. docs/extensions.md walks through writing your first one.

**Ported mods**: a mod brought over from another game says so. Tick that you own the game and that the mod is free (the Inspector with nothing picked, or the importer asks). The export waits for it, and the mod credits the game in its description and a `ported_from.txt`.

**Undo, one action at a time**: Ctrl+Z takes back every action on its own, and an action that does several things at once (fitting a suspension or engine, a paint scheme, bringing over a car) is one step. Quick ticks of a box are separate steps. Choose how many steps are kept in Settings → Editing (1 to 10000) and how many paint strokes (1 to 100). Ctrl+Z works wherever focus is; in a text field it undoes the typing first.

**Assetto Corsa import**: pick which model (detailed, LODs, collider, driver), sort into parts or not, and choose how effect meshes, hidden objects and paint are handled (also in Settings → Files).

### Not yet

- Importers for Street Legal Racing: Redline and Project CARS 1 and 2.

### Needs checking in the game

- A tyre mod and a wheel mod on a few cars (slot names and hub values follow the game's common wheels).
- An engine mod in its car's parts menu.
- A body panel mod on its car (the panel scan reads the game's slot names; unusual cars may name theirs differently).
- Triggers and their actions.
- A skin from the Skin studio in the game's paint design menu (the template's orientation in game).
- A car brought in with the BeamNG importer and exported again.

### Also in this release: everything from 0.12.0

#### New

**Vehicle scripts** (a new Scripts tab)
- 16 ready-made functions: wipers, power windows (frameless glass drop), folding mirrors, sunroof, convertible roof, power seats, pop-up headlights, welcome and ambient lights, active rear wing, launch control, pops and bangs, shift light, wind and road noise, emergency brake flash, and an Android Auto / CarPlay style head unit on your screen mesh.
- Set them up from a form, pick the meshes they move, choose their keys.
- A Lua editor that checks as you type and explains mistakes, with completions and help for BeamNG's vehicle API.
- A test runner: drive a scenario, press keys, see every value the script writes, and play its animations on the car.
- Save scripts to your library, share them, and download more (Downloads → Scripts).

**Extensions**: add your own commands, script templates and project edits (Settings → Extensions, docs/extensions.md).

**Configurations manager**: every configuration as a card with its picture and figures. Pick the default, reorder, import and save .pc files, compare two side by side, and fill in the vehicle selector details.

**Vehicle selector pictures**: studio pictures like the game's own, for the model and each configuration (size, angle and backdrop in Settings → Export).

**Drive shafts**: the gearbox now reaches axles from other cars. Rear, front or all-wheel drive, with a front/rear split and centre differential for all-wheel drive.

**Downloads and Settings**
- **Downloads** (toolbar, home screen, Ctrl+Shift+D): update the app to the latest GitHub release, or roll back to any older one. Textures and meshes each download from their own repository: everything, only what changed, or single items; any earlier version too.
- **Settings**, reorganised into sections: window size presets (720p to 4K, or remembered), start maximised or full screen, interface scale, render scale, anti-aliasing, frame rate cap, FPS counter, grid, reflections, viewport background, camera field of view, orbit and zoom speed, units (km/h or mph, hp/kW/PS, Nm or lb-ft), autosave, undo steps, recent projects, reopen the last project, export options, content folder, update checks and the download repositories.

**Engine, gearbox and driveline builders**
- **Engine:** drag the dyno curve, stretch the rev range, scale the weight, and change any number the engine has (limiter, inertia, turbo, backfire…).
- **Gearbox:** edit, add or space the ratios, with road speed per gear.
- **Driveline:** each axle's differential: open, LSD, viscous or locked, final drive, preload and locking.
- **More engines:** fit several; each configuration picks one, and players can swap in the parts menu.
- **The game's other parts:** for a suspension's or engine's slots (brakes, steering racks, turbos, ECUs…). Pick which is fitted, and which ship as in-game choices.

**Engine sound**
- Any of the game's engine sounds for intake and exhaust.
- A rev preview with the game's own recordings: play it, drag the revs and throttle, or "Rev it".

**Paints and painting**
- Factory paints and the car's three paint slots, per configuration too. Paint materials preview the way the game mixes them.
- **Paint studio:** brush, fill, patterns (stripes, fades, checks, camo, flake), text and image stamps, eyedropper, mirror both sides, and image round trips.
- **Vinyl editor:** layers of shapes, text and images, livery-editor style: gradients, cut-outs and clipping, groups, mirrored copies, 43 shapes and 10 ready-made designs, and `.jbvinyl` files to reuse on other cars.
- **Material brush:** drag carbon fibre, Kevlar, chrome, Alcantara and more onto the car. The painted triangles export as that real material.
- **Two-sided materials:** a different material on the inside.

**Materials and textures**
- **Channel views:** roughness, metallic, AO, normals and a UV checker.
- **UV tools:** a UV layout preview, and box or planar projection for meshes without good UVs.
- **Ambient occlusion baking** from the car's own shape, into a real texture.
- **Suggestions from the game's own materials** for "Use a BeamNG material".

**Hinges and the sandbox**
- Hinge every door, hood and trunk in one click.
- Sandbox scenarios: **Swing** (open to the stop and shut), **Wrench off** (should tear at the hinges), and **Drop on its suspension** (bottoming out, sag, pitch, bounce).

**Animated parts and cameras**
- The steering wheel, needles (revs, speed, fuel, temperature), pedals and handbrake move in game. Try each in the viewport first.
- Interior cameras: driver, passenger and hood. Look through them in the app.

#### Fixed

- Hinged doors swung past their stop: the opening limiter was anchored too close to the hinge line to go taut. It now anchors where it works.
- Install detection with a trailing backslash in BeamNG's ini.

#### Please try in-game

All of this changes the export. Please try:
- a door swinging to its stop;
- an alternative brake or turbo;
- an LSD;
- a second engine in a configuration;
- a changed engine sound;
- the steering wheel and needles;
- the driver camera;
- a painted livery, vinyls and a carbon-fibre panel;
- a car with axles and a gearbox from different cars (does it drive?), and all-wheel drive;
- a few scripts: their keys, the head unit screen, the wind noise (docs/scripts.md lists what needs checking).

If anything errors, send me beamng.log.

## 0.12.0: builders, paint studio, vinyls, material brush, sound, props and cameras


Projects are now format v19; 0.11 can't open them. Rescan your library (Settings → Library) once, so the suspensions and engines cut from your game list their part options.

### New

**Vehicle scripts** (a new Scripts tab)
- 16 ready-made functions: wipers, power windows (frameless glass drop), folding mirrors, sunroof, convertible roof, power seats, pop-up headlights, welcome and ambient lights, active rear wing, launch control, pops and bangs, shift light, wind and road noise, emergency brake flash, and an Android Auto / CarPlay style head unit on your screen mesh.
- Set them up from a form, pick the meshes they move, choose their keys.
- A Lua editor that checks as you type and explains mistakes, with completions and help for BeamNG's vehicle API.
- A test runner: drive a scenario, press keys, see every value the script writes, and play its animations on the car.
- Save scripts to your library, share them, and download more (Downloads → Scripts).

**Extensions**: add your own commands, script templates and project edits (Settings → Extensions, docs/extensions.md).

**Configurations manager**: every configuration as a card with its picture and figures. Pick the default, reorder, import and save .pc files, compare two side by side, and fill in the vehicle selector details.

**Vehicle selector pictures**: studio pictures like the game's own, for the model and each configuration (size, angle and backdrop in Settings → Export).

**Drive shafts**: the gearbox now reaches axles from other cars. Rear, front or all-wheel drive, with a front/rear split and centre differential for all-wheel drive.

**Downloads and Settings**
- **Downloads** (toolbar, home screen, Ctrl+Shift+D): update the app to the latest GitHub release, or roll back to any older one. Textures and meshes each download from their own repository: everything, only what changed, or single items; any earlier version too.
- **Settings**, reorganised into sections: window size presets (720p to 4K, or remembered), start maximised or full screen, interface scale, render scale, anti-aliasing, frame rate cap, FPS counter, grid, reflections, viewport background, camera field of view, orbit and zoom speed, units (km/h or mph, hp/kW/PS, Nm or lb-ft), autosave, undo steps, recent projects, reopen the last project, export options, content folder, update checks and the download repositories.

**Engine, gearbox and driveline builders**
- **Engine:** drag the dyno curve, stretch the rev range, scale the weight, and change any number the engine has (limiter, inertia, turbo, backfire…).
- **Gearbox:** edit, add or space the ratios, with road speed per gear.
- **Driveline:** each axle's differential: open, LSD, viscous or locked, final drive, preload and locking.
- **More engines:** fit several; each configuration picks one, and players can swap in the parts menu.
- **The game's other parts:** for a suspension's or engine's slots (brakes, steering racks, turbos, ECUs…). Pick which is fitted, and which ship as in-game choices.

**Engine sound**
- Any of the game's engine sounds for intake and exhaust.
- A rev preview with the game's own recordings: play it, drag the revs and throttle, or "Rev it".

**Paints and painting**
- Factory paints and the car's three paint slots, per configuration too. Paint materials preview the way the game mixes them.
- **Paint studio:** brush, fill, patterns (stripes, fades, checks, camo, flake), text and image stamps, eyedropper, mirror both sides, and image round trips.
- **Vinyl editor:** layers of shapes, text and images, livery-editor style: gradients, cut-outs and clipping, groups, mirrored copies, 43 shapes and 10 ready-made designs, and `.jbvinyl` files to reuse on other cars.
- **Material brush:** drag carbon fibre, Kevlar, chrome, Alcantara and more onto the car. The painted triangles export as that real material.
- **Two-sided materials:** a different material on the inside.

**Materials and textures**
- **Channel views:** roughness, metallic, AO, normals and a UV checker.
- **UV tools:** a UV layout preview, and box or planar projection for meshes without good UVs.
- **Ambient occlusion baking** from the car's own shape, into a real texture.
- **Suggestions from the game's own materials** for "Use a BeamNG material".

**Hinges and the sandbox**
- Hinge every door, hood and trunk in one click.
- Sandbox scenarios: **Swing** (open to the stop and shut), **Wrench off** (should tear at the hinges), and **Drop on its suspension** (bottoming out, sag, pitch, bounce).

**Animated parts and cameras**
- The steering wheel, needles (revs, speed, fuel, temperature), pedals and handbrake move in game. Try each in the viewport first.
- Interior cameras: driver, passenger and hood. Look through them in the app.

### Fixed

- Hinged doors swung past their stop: the opening limiter was anchored too close to the hinge line to go taut. It now anchors where it works.
- Install detection with a trailing backslash in BeamNG's ini.

### Please try in-game

All of this changes the export. Please try:
- a door swinging to its stop;
- an alternative brake or turbo;
- an LSD;
- a second engine in a configuration;
- a changed engine sound;
- the steering wheel and needles;
- the driver camera;
- a painted livery, vinyls and a carbon-fibre panel;
- a car with axles and a gearbox from different cars (does it drive?), and all-wheel drive;
- a few scripts: their keys, the head unit screen, the wind noise (docs/scripts.md lists what needs checking).

If anything errors, send me beamng.log.

## 0.11.0: settings in game, lights, glass, configurations and publishing


### New

**Hinge preview**
- The Hinges section draws the hinge line, the latch and the handles in the viewport.
- A swing slider opens the part so you can check it clears the body.

**Settings adjustable in game**
- Choose which part settings (mass, stiffness, strength) show up in the game's Tuning menu, with their range and default.
- They export as jbeam variables, so players can change them without editing files.

**Lights glow in game**
- Headlight, brake light, reverse, fog, indicator and light bar materials light up with the game's electrics.
- Each gets an "on" twin material, generated for you.

**Glass shatters**
- Glass parts break when hit: their flexbodies swap to a frosted, cracked material.

**Configurations** (the tree icon)
- Named versions of the car, such as Base, Sport or Race, each choosing a part for every slot. The parts are laid out like the game's parts menu.
- Set tuning values per configuration.
- **Preview** shows only the parts that configuration fits.
- Each exports as its own .pc file with an info file and a preview picture.

**Prepare for the repository** (Export → For the repository…)
- Fill in the listing: title, tagline, version, description and tags.
- A checklist shows what reviewers look for: validation, a preview for every configuration, author, description and version.
- Writes a folder with the mod zip, the pictures and the listing text (README.md and description.txt), ready to upload.

### Please try in-game

The tuning settings, lights, glass and extra configurations are all new to the export. Load each configuration once, flick the lights on, and hit something with glass. If anything errors, send me beamng.log.

## 0.10.0: engines, gearboxes, and a proper gizmo


### New

**Move, rotate and scale in the viewport, like Blender**
- **The gizmo:** select any meshes and press **G** (move), **R** (rotate) or **S** (scale), or use the buttons at the top left of the viewport. Drag the handles, and press the same key or **Esc** to put them away.
- **Whole models move as one:** a fitted suspension, engine or added object stays in one piece. Separate meshes move, turn and resize about the selection's centre.
- **Undo:** each drag is one undo step.

**Engine & gearbox workshop** (the gauge icon)
- **Choosing:** pick an engine by type (Inline-4, Inline-6, V8, Flat-4, Electric…), then brand and car. Each engine shows its power, torque and rev limit with a small dyno chart.
- **Gearboxes** are picked the same way: manual, automatic, dual-clutch, sequential or CVT, with their ratios.
- **Fit:**
  - puts the engine behind the front axle and the gearbox behind the engine;
  - the gizmo fine-tunes where they sit;
  - **Tune** edits their settings (ECU, boost, ratios…).
- **Export:** the engine and gearbox jbeam come over into your mod. The gearbox plugs into the engine's transmission slot.
- **Range:** 157 engines and 194 gearboxes from the current game, read from your own install.

**Your own suspension meshes**
- On a fitted suspension, **Use my selected meshes** shows your own suspension meshes instead of the game's.
- The game's jbeam still does the physics, and your meshes follow its nodes. The game's meshes are hidden and left out of the export.

**Textures on the game's parts**
- Suspensions, engines, gearboxes and the other BeamNG parts now come in with their colour textures instead of plain grey.

**Test Mode**
- **Car mesh** shows your car's meshes bending and moving with the physics, so you can see how the visual mesh deforms.
- **Only selected part** shows just the selected part, to watch how one piece behaves.

### Please try in-game

Engines and gearboxes brought over, like suspensions, need a check in BeamNG. Fit one to a car with generated structure, export it, and send me the log if it doesn't start.

## 0.9.0: the suspension workshop

Put a real BeamNG suspension on your car, axle by axle, with its jbeam brought over and a tuning page.


### New

**Suspension workshop** (the wrench in the toolbar)
- **Axles:**
  - **Set up axles** puts a front and a rear axle where your car's wheels are, or where they would be for a body that size.
  - **Add axle** gives trucks and six-wheelers more.
  - Each axle has its position, track width, and whether it steers.
- **Choose suspension** goes step by step:
  - **Type:** MacPherson strut, double wishbone, multi-link, solid axle, leaf spring, trailing arm, torsion beam, swing axle.
  - **Brand**, with the game's logos.
  - **Car.**
  - **That car's suspensions** for the axle, each with a preview.
- **Fit** brings the complete set, as the game fits it:
  - arms, hubs, struts or coilovers, sway bar, steering and brakes;
  - centred on your car, with the hubs on the axle line;
  - ready to fine-tune with the move arrows (M).
- **The jbeam comes too.** On export the suspension's own jbeam is brought into your mod:
  - renamed so nothing clashes;
  - moved to where you put it;
  - attached to your body's nearest structure;
  - with the game's wheels and tyres still fitting.
- **Tune** shows that suspension's tuning settings (camber, caster, toe, wheel offset, and springs and dampers where it has them). Your values become the defaults, still adjustable in the game.
- There are 145 complete suspensions from the current game. They're read from your own BeamNG.drive install and stay on your computer.
- The game's parts are no longer mixed into the Objects panel.

**Also**
- **Remove model** in the Scene tree's right-click menu on a model.

### Please try in-game

The suspension jbeam transplant is new. Fit a suspension to a car with generated body structure, export, and spawn it. If anything is off, send me BeamNG's log and I'll adjust how it attaches.

## 0.8.5: move anything, mirror it, place objects at the wheels


### New

**Move, turn and resize any mesh**
- Select one or more meshes (assigned to a part or not). The Inspector's new **Mesh** section has position, rotation and scale.
- Press **M**, or use the **Move** button in the viewport, to drag them with arrows.
- **Mirror to other side** makes a mirrored copy on the other side of the car. It joins the matching part there (a front-left caliper's copy goes to the front-right caliper).
- **Duplicate** makes a copy in place, **Reset** puts a mesh back, and copies can be deleted.
- Everything is undoable and saved with the project, and the export writes the meshes as you placed them.

**Texture scale per part**
- **Texture mapping** in the Mesh section: tiling (U/V scale), offset and rotation for just the selected meshes. Other parts using the same material keep theirs.

**Material settings where you work**
- The Mesh section shows the mesh's material with colour, metallic, roughness and clear coat.
- **All material settings…** opens the full editor on that material, from any layout.

**Objects go where they belong**
- Adding a caliper, disc, drum or hub asks where it goes: **Front left**, **Front right**, **Rear left**, **Rear right**, **All four corners**, or **Not sure**.
- It's placed at your car's own hub, disc or wheel for that corner. If the car has none, it goes where that corner usually is for a car that size.
- It becomes the part for that corner.
- **All four** adds the mirrored and moved copies for you.
- **Not sure** leaves it selected with the move arrows on.

**Hinges (Phase 9b)**
- Parts that open (doors, hood, trunk, tailgate) get a **Hinge** section in the Inspector. **Add hinge** works out the hinge line, the swing direction, the latch and the handles from the part.
- You can then change:
  - how far it opens;
  - which game key opens it;
  - its strength;
  - whether it latches when shut and pops open when released.
- The hinge line, latch and handles can be set from nodes you select.

### Fixes

- **Assetto Corsa cars**: blurred rims, damage glass, the cockpit windscreen reflection, the unbuckled seatbelt and the low-detail cockpit no longer cover the real meshes. They come in hidden and ignored.
- **Assetto Corsa gloss maps** are now used, so paint, chrome and plastic shine as they should.
- **Packed car data (data.acd)** opens even when the car's folder was renamed after it was packed.

## 0.8.4: your own library folders, and BeamNG's suspension parts


### New

**Your own library folders**
- **Settings → Library folders:** add any folders of materials (texture sets, MaterialX files) or objects (meshes such as calipers, discs and gauges).
- **Scanning:** JBeam Forge scans them every time it starts, whenever you change the list, or when you press **Scan now**. It uses the same rules as the bundled packs:
  - consistent names;
  - texture roles worked out from file names;
  - EXR converted;
  - packed textures split.
- **Where they show up:** in the Material library and the Objects panel, next to the packs.
- **Speed:** scanning runs in the background and only rescans a folder when something in it changed. The 284-material library takes about 3 seconds.

**Suspension, brake and steering parts from BeamNG**
- **Setup:** once your BeamNG.drive install folder is set, JBeam Forge goes through every stock vehicle and adds its suspension-area parts to the Objects panel (under **BeamNG**).
- **What's included:** 1,030 of them:
  - front and rear suspensions;
  - springs and dampers;
  - brakes and hubs;
  - steering;
  - sway bars;
  - axles and differentials;
  - strut braces;
  - hubcaps.
- **Names:** each part is named after its car, e.g. "ETK 800-Series · Independent Front Suspension".
- **Adding a part:** it comes in as its own model, in the position it has on its car. Move it with **Placement…**. It uses the game's own materials, so your exported mod shows the real ones.
- **Where they stay:** the parts are read from your install and kept on your computer. It takes about 20 seconds the first time, and runs again only after a game update.

### Fixes

- Objects with long names no longer get mixed up with each other in the Objects panel.
- Searching the Objects panel shows the closest matches first.

## 0.8.3: bring your Assetto Corsa cars over

Import kn5 models, or a whole Assetto Corsa car folder with its skins and data.


### New

**kn5 import**
- **Import model** now takes Assetto Corsa `.kn5` files.
  - Meshes, materials and the textures packed inside the file all come in. There's nothing to unpack first.
  - AC material settings become PBR settings, including glow, glass and cut-outs.
- **Car paint and liveries look right.**
  - Kunos-style paint (the colour in `metal_detail`, the livery in the skin texture's alpha) is combined into one texture when you import.
  - That combined texture is what shows in the viewport and what goes into your BeamNG mod.

**Import Assetto Corsa Car** (File menu or command palette)
- **Pick a car folder** (`content/cars/<car>`). JBeam Forge finds:
  - the main model;
  - the skins;
  - the car's data, from the `data` folder or the packed `data.acd`;
  - `ui_car.json`;
  - the Custom Shaders Patch `extension` folder.
- **Before importing**, you see the car's spec sheet. Then:
  - choose a skin;
  - optionally use the car's name, brand and description for your mod.
- **Reference car panel** (the car icon in the toolbar):
  - **Specs:** mass, weight split, wheelbase, track, tyres, engine power and torque peaks, gearing, final drive, diff, brakes and steering.
  - **Files:** every data file, readable.
  - **Skin:** switch skins at any time.
- The data files are saved in the project, so the upcoming suspension, engine and gearbox tools can build from them.

**Objects library**
- Three digital dashes are added: the Haltech iC-7, the Haltech uC-10 and the Link MXG Strada 7. They come with their own materials and textures, and their licences and author credits are kept.

### Under the hood

- Project files move to format v9 to store the reference car. Older projects open as before.
- Tested on a 1.24-million-triangle modded E30 (it imports in under 4 seconds) and on stock Kunos cars.

## 0.8.2: the objects library

Ready-made brake parts you can drop into any car, and a way to move models into place.


### New

**Objects library**
- A new **Objects** panel (the package icon in the toolbar) lists ready-made parts, each with a rendered preview:
  - 24 brake calipers: Alcon, AP Lockheed, ATE, Brembo, Fiat, TM Performance and more;
  - 33 brake discs and a drum.
  - Three digital dashes (Haltech and Link) are waiting on the KN5 importer, which comes next.
- Search by name, or filter by category.
- **Add** brings the object in as its own model with its material already set up: textures, metallic, roughness and normal map. Untextured calipers come in gloss red and discs in cast iron, and you can edit either in the Materials panel.
- Everything has a consistent name: `Brembo 03`, `AP Lockheed 01`, and so on.

**Move models into place**
- Right-click a model at the top of the Scene tree and choose **Placement…**.
- Set position (metres), rotation (degrees) and scale. The viewport updates as you type, every change can be undone, and **Reset** puts it back where it came in.
- This works for any imported model, not just objects.

### Under the hood

- Project files move to format v8 to store each model's placement. Older projects open with everything where it was.
- The materials and objects packs are rebuilt with consistent names and folders throughout.

## 0.8.1 — the materials pack

284 ready-made materials now come built into the app, with their textures.


### New

**Materials pack, built in**
- Open the Material library (the book icon in the Materials panel). **Materials pack** is the first tab, with a thumbnail for every material, search and a category filter.
- **What's in it:**
  - 89 textured materials: carbon fiber, forged carbon, fiberglass, alcantara, leathers, fabrics, carpets, aluminium, brass, copper, gold, chrome, stainless, metal plates, grilles, brake discs, radiators, plastics, rubber and wood.
  - Plus 195 flags.
- **Apply** puts one on the selected meshes, and **+** adds it to the project. From there every setting is editable in the Materials panel: colour, metallic, roughness, opacity, normal strength, clear coat, glow, every texture slot, transparency, alpha cut-out, and more.
- Grilles are set up as see-through cut-outs out of the box.
- Every material exports to BeamNG with its textures copied into your mod.

**Better looking metals**
- The viewport now has studio reflections, so chrome, gold, brushed aluminium and clear-coated paint look like themselves instead of flat grey.

**Import material packs**
- The library's import button takes a whole pack `.zip` as well as single `.jbmat` files. Re-importing only adds materials you don't have yet.

### Under the hood

- Hinge groundwork for the next phase: doors can be given a real hinge, a limiter, a latch and handles, exported the way the stock cars do it. The tools to set these up in the app come next.

## 0.8.0 — materials

Materials are now part of your project, and you can edit them in depth.


### New

**Everything comes in automatically**
- Import a model and every material and texture it uses becomes a project material. Older projects pick theirs up the first time the model loads.
- The mod export writes `main.materials.json` in the same format the stock BeamNG cars use, and copies the textures into the mod.

**The Materials panel** (switch to the Materials layout)
- Every material, with a colour swatch and how many meshes use it. Click a mesh to jump to its material.
- Edit everything BeamNG's material format supports:
  - Up to four layers, each with colour, metallic, roughness, opacity, normal strength, clear coat, glow colour and brightness.
  - Every texture slot: base colour, normal, metallic, roughness, AO, emissive, opacity, clear coat, paint mask and detail normal. Each slot has its own file picker and a second-UV switch.
  - Transparency and blend mode, alpha cut-out, double-sided, shadows, reflections, vertex colours, glow and anisotropic filtering.
  - **Raw fields** for anything else, merged into the output as-is.
- **Car paint:** switch a material to paint and it uses the player's paint colours in game.
- **BeamNG materials:** type the name of one of the game's own materials and your mod uses it directly.
- Changes show in the viewport straight away. Dragging a slider is one undo step.

**Library**
- **34 presets:** paints (gloss, metallic, pearl, matte, satin), chrome and other metals, plastics, rubber, carbon, clear and tinted glass, head/tail/indicator lenses, leather, fabric, alcantara, carpet and lamp glows.
- **Your own library:** save any material, and it's there in every project. Its textures are copied along, so it keeps working if the project moves.
- **Share materials** as `.jbmat` files, textures included.

**Tidying up**
- **Merge duplicates:** finds materials that are exact copies (`Aluminum-1` / `Aluminum-1.001` / `Chrome_02`…) and merges them in one go. Identical materials with different names are only suggested, never merged without you ticking them.
- **Drag and drop** a material onto a mesh in the viewport, or onto a mesh or part in the Scene tree.

### Known gaps

- Coming later: UV tools (island view, unwrap, projections), AO baking, and single-channel viewport views.
- The viewport preview is close to BeamNG's look, but not identical.

## 0.7.1 — mesh names and model export


### New

**Meshes named after their parts**
- Assign a mesh to "Rear Left halfshaft" and it becomes `rear_left_halfshaft`. More meshes in the same part get `_2`, `_3` and so on, and split pieces get proper names too.
- In-game part names lose leftover numbers, so "Hood (2)" becomes "Hood".
- Rename any mesh yourself: right-click it in the Scene tree and choose **Rename…**. Names you type are never changed automatically, and everything can be undone.
- Already-assigned project? Right-click in the Scene tree (or press **Ctrl+K**) and run **Rename meshes from their parts**.
- Both automatic renames can be switched off in **Settings → Naming**.
- The original name is never lost. Hover a mesh in the tree to see it, and your source file is never touched.

**Export the model**
- **File → Export Model** writes your whole model back out with the new names, grouped by part:
  - **.glb** opens straight in Blender, with materials.
  - **.dae** is ready for BeamNG.
- The mod export uses the new names too.

**Split at the centre line**
- Right-click meshes that cover both sides of the car (a whole front suspension or both halfshafts in one object) and choose **Split at the centre line**. You get a left and a right piece in one step.

**Smarter part detection**
- When a mesh's name and where it actually sits disagree (a "Front-Left-rotor" placed at the rear right), its position wins, and it's flagged for you to check.
- Assetto Corsa "GEO_Cockpit"/"GEO_Details" meshes are no longer guessed, because they mean different things on different cars.

**Also**
- **Settings** is now in the File menu (**Ctrl+,**) as well as the gear icon.

### Fixed

- **Projects with FBX models saved in 0.6.0/0.7.0 opened with every mesh unassigned.** This was caused by 0.7.0 keeping Blender's `.001` names. Those projects now reopen with everything where it was. Save once to store the update.

## 0.7.0 — editing and focus mode

This is the editing release. You can now shape the generated structure by hand, focus on one part at a time, and get around the app faster.


### New

**Editing nodes and beams**
- Press **Tab** (or use the pointer button in the toolbar) to edit the structure.
- **Selecting:** click a node or beam, or drag a box. Shift adds, Ctrl removes. **L** selects connected nodes, **I** inverts, **Ctrl+A** selects all, and double-clicking a node selects its whole part.
- **Moving:** use the gizmo (BeamNG axes: X left, Y rear, Z up) or the arrow keys, which nudge 5 mm (Shift 25 mm, Alt 1 mm). You can also type exact coordinates in the inspector.
- **Symmetry** is on by default, so moving a left node moves its right partner. **Soft-move** drags nearby nodes along with a smooth falloff.
- **Topology:** **B** connects the picked nodes with beams, **M** merges them, **D** splits beams in half, and **Delete** removes things.
- **Node details:** rename a node and every beam, triangle and reference node follows. Set weights on one node or many. Pick two nodes to see the distance between them.
- Regenerating a part now keeps the nodes you moved by hand.

**Focus mode**
- Double-click a part, press **F**, or click the focus icon in the tree. The part and everything attached to it stays solid, the rest of the car ghosts out, and the camera glides over.
- **Esc** leaves. You can set how see-through the ghost is in Settings → Viewport.
- **X-ray** (toolbar) makes the whole car see-through the same way.

**Getting around**
- **Ctrl+K command palette:** type a part name to jump to it, or run any action.
- **F1** shows every keyboard shortcut.
- The **jbeam panel** shows the exact file Export will write for the selected part, live as you edit.
- The status bar shows the **front/rear and left/right weight split**, and a marker in the viewport shows the centre of gravity.
- **Undo survives saving and reopening.** The history is stored next to the project file.

**Parts**
- The scene tree now groups parts by type: Doors → Front doors → Front left door, then Glass, Lights, Interior and so on.
- **Prices and weights are automatic.** They're based on every stock car and truck in the game, adjusted for the construction material. Type your own value to override, or click "reset to automatic".

**Import**
- Much better at models converted from other games or exported from Blender. Tested on a converted Sunburst FBX:
  - `light_FL` becomes a headlight and `window_R` the rear window.
  - Gas caps, dials, cockpit meshes and Italian seatbelt names are recognised.
  - Blender's `.001` copies stay part of the same piece.
- Uncompressed DDS textures now load.

### Known gaps

- Coming in a later update: camera bookmarks, snapping, scaling/rotating a selection, triangle editing, and per-node friction/material settings.
- Meshes with default names like `Circle.004` still need assigning by hand.
- Hinges, materials, suspension and engines are still on the roadmap.

## 0.6.0 — physics sandbox

First packaged build. Everything up to and including the physics sandbox (phases 1–6), plus the start of phase 7.


### What's in it

**Projects and import**
- Home screen with New mod / Open and a recent projects list with thumbnails.
- `.jbforge` project files, with unlimited undo/redo and an unsaved-changes prompt.
- Import from DAE, FBX, OBJ+MTL, glTF/GLB and STL, including BeamNG `.dds` textures. There's a scale and axis picker, and a "locate folder" step for missing textures.

**Parts**
- Automatic part detection from mesh names: 132 part kinds, with left/right/front/rear positions and variants. On the Hirochi Sunburst it gets about 99% of names right.
- A part hierarchy tree. Doors own their glass, card and handles; drag to re-parent; search.
- New in this build: children are grouped into categories (Doors → Front doors → Front left door, Glass, Lights, Interior, Engine and so on) so big cars stay navigable.
- A search-first assign dialog and bulk assign that spreads positions by bounding box. Custom parts, variants, and part details (name, price, description, construction material).
- Non-destructive mesh splitting: by connected pieces, by face selection (box/lasso/brush/flood fill), or with a cutting plane.

**Node and beam generation**
- A structure is generated for every part. Shells and panels are remeshed to follow the surface, with mirrored left/right and bracing for the main body.
- Node counts and beam values are tuned from official vehicles, and a stability check flags parts likely to explode in game.

**Export**
- Writes a complete unpacked mod straight into your BeamNG mods folder, or a zip. It includes a jbeam per part, slots, flexbodies, DAE meshes, materials, info.json, a default config and a thumbnail.
- The export is checked against a validator before writing.

**Physics sandbox (Test Mode)**
- Runs the generated structure live with stress colours. Drag nodes around with the mouse.
- Test scenarios: settle on jack stands, a 1 m drop, a corner drop, an attachment yank, and pole/wall/offset crashes at a speed you choose.
- Instant pre-checks for loose nodes, disconnected islands and unstable beams.

### Known gaps

- Generated structure still doesn't hug the mesh as tightly as official cars do. More work to come.
- There are no hinges yet, so doors, hood and trunk are bolted shut.
- Materials editor, engine/gearbox/suspension builders and the in-game style part selector are still on the roadmap.
