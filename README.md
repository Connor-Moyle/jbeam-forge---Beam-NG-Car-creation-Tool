# JBeam Forge

**Turn a 3D car model into a working BeamNG.drive mod without hand-writing a single line of jbeam.**

![JBeam Forge editor](docs/images/hero.png)

JBeam Forge is a Windows desktop app I built because I was sick of the gap between "I've got a nice model of a car" and "I've got a car that actually spawns in BeamNG." You bring the mesh. Forge sorts out the parts, builds the node and beam structure, lets you edit every bit of it, tests it in a little physics sandbox, and spits out a mod zip you can drop straight into your mods folder. Configs, preview images, tuning sliders, lights, skins, the lot.

Please Be Aware AI was used to assist with porting and other small parts and the integration of ai into the program to auto gen jbeams prices etc only if you want it is not necessary 


---

## Contents

- [Why this exists](#why-this-exists)
- [What it does](#what-it-does)
- [Installing](#installing)
- [First launch](#first-launch)
- [Finding your way around](#finding-your-way-around)
- [Your first mod, start to finish](#your-first-mod-start-to-finish)
- [The features in detail](#the-features-in-detail)
  - [Live: your car in the real game](#live-your-car-in-the-real-game)
  - [Systems: couplers, devices and controllers](#systems-couplers-devices-and-controllers)
  - [Forge inside BeamNG (F10)](#forge-inside-beamng-f10)
  - [AI mode (optional)](#ai-mode-optional)
  - [Downloads](#downloads)
  - [Updating](#updating)
- [Testing in-game](#testing-in-game)
- [File formats](#file-formats)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)
- [Change log](CHANGELOG.md)
- [Building from source](#building-from-source)
- [Credits](#credits)

---

## Why this exists

If you've ever tried to make a BeamNG car from scratch, you know how it goes. You spend a weekend placing nodes by hand in a text file, the car spawns as a cloud of floating triangles, the log says something useless, and you find out three days later that a field name was wrong the whole time.

Forge takes the tedious and error-prone parts off your plate:

- It works out what each mesh is from its name and puts it in the right slot.
- It builds the physics skeleton from a simplified version of each part's shape, which is how the official cars are built anyway.
- It writes jbeam the way BeamNG's own vehicles are written. Every format it outputs was checked against a real official vehicle, not guessed from memory or forum posts.
- It refuses to export stuff that's going to be broken in-game, and it tells you why.

It's not magic. You'll still be tuning things and testing in the game. But you'll be tuning a car that works, instead of trying to get a car to exist at all.

---

## What it does

The short version:

| Area | What you get |
|---|---|
| **Import** | DAE, FBX, OBJ, glTF/GLB and STL. Split merged models into parts without wrecking UVs. |
| **Part sorting** | Auto-detects parts from mesh names, puts them in a proper parent/child tree, and lets you fix anything it gets wrong with dropdowns. |
| **Per-part details** | Display name, price, description, mass, slot, parent part, construction material, variants. |
| **Structure generation** | Builds low-poly proxies per part and turns them into nodes, beams and collision triangles, with bracing and symmetry. |
| **Editor** | Full node/beam/triangle editing with soft-move, symmetry, undo that survives saving, and a focus mode for working on one part at a time. |
| **Physics sandbox** | Drop tests, crash obstacles, stress heatmaps and an instant "is this going to explode" predictor. |
| **Materials** | Proper PBR preview, a material editor, a library of presets, paint slots, and access to the game's own shared materials and wheels. |
| **Hinges** | Guided wizard for doors, bonnets and boots, with a live swing preview, latches and handles. |
| **Live testing** | Starts the real game on a flat map with your car in it. Change something, press Apply, and the car in the game changes. Or let it update as you go. |
| **Suspension** | Any suspension from the game's cars, fitted to yours with its jbeam, drift and long-travel ones included. Several per axle to choose between. Your own meshes on it if you like. |
| **Powertrain** | Any of the game's engines and gearboxes, or your own from the engine designer, with a draggable dyno chart, turbos, diffs, transfer cases, EVs, cooling and nitrous. |
| **Engine sounds** | A designed engine gets a sound of its own, worked out from its firing order, bore, cams, boost and exhaust. Or use the game's, or your recordings. |
| **Systems** | Couplers, powertrain devices, controllers, air tanks, torsion bars, glowing lights, gauges, and any other section the game knows. |
| **Start from a game car** | Open any of the game's cars, one configuration at a time, and change whatever you like. |
| **Extras** | Cameras, animated props (steering wheel, pedals, gauge needles), lights with damage, breakable glass, aero, skins, a tow hitch and global tuning controls. |
| **In-game tuning** | Mark any number as tunable and it turns up in BeamNG's Tuning menu. |
| **Configs** | Build multiple configurations with inheritance, live price/weight/power totals and auto-captured preview images. |
| **Export & publish** | One click to a validated mod zip (textures as DDS if you like), plus a publish checklist for the repository. |
| **JBeam workspace** | Tables of nodes, beams and triangles with exact values and every jbeam property, logical renaming, bulk edits and checks. |
| **More mod kinds** | Engines for the game's cars, universal tyres and wheels, and new body panels (hoods, bumpers, doors, spoilers…) for the game's cars on their stock physics, each with its own builder. |
| **Skins** | A Skin studio that unwraps the body like a skin template (every panel in place, one scale), saves PNG/SVG templates to paint, and turns the painted one into an in-game paint design. |
| **Live model** | Save the model again in Blender and Forge reloads it, keeping your parts, materials and structure. |
| **Help** | A first-run tour on a practice car, and a help centre with worked examples. |
| **Extensions** | Add your own commands and importers (docs/extensions.md); a BeamNG vehicle importer and a CMS 2021 importer come as examples. Ported mods must credit the game and be free. |
| **Inside the game** | Press **F10** in BeamNG and Forge opens on the car you're driving. The viewport is the game itself, with your nodes and beams drawn on the car, and your changes go straight onto it. |
| **Advanced mode** | Every number the game's engine, gearbox and suspension parts have (cooling, oil, damage limits, brakes, tyre pressures…), any of them adjustable in game, and your own versions of a part, like a race radiator next to the standard one. |
| **AI mode** | Optional. Hand the finishing work (names, prices, weights, hinges, configs, engine tune) to whatever AI you already use, by copy and paste with no account. Every change is checked and shown before it's applied. |
| **Downloads** | Hundreds of materials, ready-made meshes and vehicle scripts, downloaded from inside the app and kept up to date. |

---

## Installing

Grab the latest version from the [Releases](../../releases) page.

**Windows:** the installer (or the portable exe if you don't want to install anything). Windows SmartScreen may complain because the exe isn't signed: click **More info → Run anyway**.

**Linux:** the `.deb` for Ubuntu, Mint, Pop!_OS and friends (`sudo apt install ./jbeam-forge_*_amd64.deb`), or the AppImage for anything else (make it executable and run it). Forge finds BeamNG whether you run the native Linux build or the Windows one through Steam's Proton.

That's it. No Python, no Blender, no extra runtimes.

**Requirements**
- Windows 10 or 11, or a 64-bit Linux desktop
- A GPU that can handle WebGL 2 (anything from the last ten years is fine)
- BeamNG.drive installed. Forge reads the game's own content for reference formats, shared materials, wheels and engine sounds. It never modifies your game files.

---

## First launch

Forge asks you two things the first time you open it, and then never again:

1. **Your BeamNG install folder.** This is the game folder, the one with `content/vehicles` in it. If you own it on Steam, it's usually under `steamapps/common/BeamNG.drive`. Forge looks for it (and for the game's user folder, where mods go) by itself, so usually you just confirm it.
2. **Your author name.** This goes into every mod's info file. Put your modding username here, not your real name, unless you want your real name on the repo.

You can change both later in **Settings**.

![Home screen](docs/images/home.png)

After that you land on the home screen: **New Mod**, **Open Existing**, **Learn**, and your recent projects with thumbnails. The very first time, a short tour on a practice car shows you around; skip it whenever you like and replay it from **Learn**.

---

## Finding your way around

If you've used Blender you'll feel at home. The window keeps the same shape whatever you're doing: the 3D view in the middle, the thing you pick from on the left, the thing you change on the right.

- **Toolbar.** File buttons on the left, then **Generate** and **Test**. On the right, **Configurations**, **Live** and **Export**, then downloads, help and settings. The steps of a mod have their names written on them; the rest are icons with a tooltip.
- **Workspace tabs.** Under the toolbar, in the order a car comes together: Parts, Modelling, Materials, JBeam, Suspension, Engine, Sound, Moving parts, Systems, Triggers, Scripts, Testing. Each one lays the panels out for that job. Ctrl+1 to Ctrl+0 jump between them.
- **The 3D view.** The strip along its top is everything about what it draws: **Edit nodes** on the left, then show/hide for the mesh and the nodes and beams, X-ray, and which material channel you're looking at.
- **Scene.** The tree on the left: every mesh and the part it belongs to.
- **Properties.** The column on the right, with a strip of icons down its side. Top to bottom: the Inspector (whatever you've picked), materials, paints and the Skin studio, suspension and the engine, configurations and extras, then the objects library and the reference car. Click an icon to switch; click it again to go back to the Inspector.
- **Under the view.** The JBeam file for the picked part and the test results open here, from the two buttons at the right of the toolbar.

Drag any panel tab to rearrange things. **View → Reset Layout** puts a workspace back the way it came.

Prefer it another way round? **Settings → Interface** puts the Properties column on the left, writes a word on every toolbar button, and can open every project on the Parts workspace.

---

## Your first mod, start to finish

This is the full loop. Each step is covered in more detail further down.

### 1. Create the project
Click **New Mod** and fill in:
- **Vehicle name.** The display name, e.g. `Moyle Rigger GT`.
- **Slug.** This gets filled in from the name (`moyle_rigger_gt`). It's the folder name BeamNG uses, so it has to be lowercase with underscores only. Forge won't let you save a bad one.
- **Description, brand and type.**
- **Initial mesh** (optional). You can also import later.

This saves a `.jbforge` project file. Everything you do lives in that one file.

### 2. Import your model
**File → Import** and pick your mesh. A few notes:
- **DAE** is the native format and the safest bet.
- **glTF/GLB** gives the cleanest material mapping of the lot. If you're exporting out of Blender, it's worth using.
- **FBX** units are all over the place, so you get a scale dialog with a live bounding box readout and cm/inch presets. If your car is 450 metres long, this is where you fix it.
- **STL** has no UVs or materials, so it comes in as one mesh with a default material. The UV tools can rescue it.

If textures are missing, Forge asks you to point it at the folder instead of silently leaving them blank.

### 3. Sort out the parts
Forge reads your mesh names and classifies everything it can. You get a summary showing what it detected and what's left unassigned.

![Auto-classify summary](docs/images/classify.png)

The detection handles real-world naming, including typos. `Driveline_Axel_Boot_Inner_Rear` still ends up as a rear inner axle boot. For best results, name your meshes like this:

```
Category_Part_Position_Variant
Body_Door_FL
Glass_Door_FL
Bumper_Front_Sport
```

There's a full naming guide in [`docs/part-naming-conventions.md`](docs/part-naming-conventions.md).

For anything unassigned or wrong, click the part and either:
- type into the **search box** (it fuzzy-matches across everything), or
- use the **cascading dropdown**: Category → Sub-category → Part → Position.

You can bulk-assign as well. Select four door glasses, assign them as "door glass" in one go, and Forge sorts out FL/FR/RL/RR from where they sit on the car.

If your model is one big merged lump, split it first (see [Mesh splitting](#mesh-splitting)).

### 4. Fill in the part details
Every part has a details panel:

- **In-game name**, **price** and **description**. These show up in BeamNG's parts menu.
- **Mass (kg).** This comes pre-filled from the part type and material. Override it if you know the real figure, and hit reset to go back to the default.
- **Slot**, picked from a dropdown of valid slots, and **parent part**, e.g. the door glass belongs to the front-left door. Forge won't let you create a loop where a part ends up being its own grandparent.
- **Construction material**: Steel, Aluminium, Carbon, Fibreglass or Plastic. This changes the default mass and how stiff and breakable the part is.

Want a second bumper option? Right-click → **Duplicate as variant**. Variants share a slot, so they're swappable in the parts menu in-game.

### 5. Generate the structure
Hit **Generate**. For every part, Forge builds a simplified low-poly shell hugging its shape, then turns:
- shell corners into **nodes**
- shell edges into **beams**
- shell faces into **collision triangles**

It also adds internal bracing, because a bare shell is about as rigid as a chip packet. It attaches each part to its parent using the attachment style you pick (bolted, clipped, welded or riveted). The reference nodes BeamNG needs are placed automatically.

A whole car usually lands somewhere around 600 to 1,200 nodes. The status bar always shows your live node, beam and triangle counts and total mass.

### 6. Check it in the sandbox
Switch to **Test** and hit **Settle**. If the car sits there looking like a car, you're in good shape. If something's going to explode, the stability checker usually tells you before you even run anything, and it tells you which node and what to change.

### 7. Doors, suspension, engine
Run the **Hinges** wizard for anything that opens, the **Suspension** wizard per axle, and set up an engine and gearbox in **Powertrain**. They're all covered below.

### 8. Materials and configs
Tidy up materials, set paint slots, and build your configurations (base, sport, drift, whatever you like). Capture preview images for each.

### 9. Export
Click **Export**. Forge runs the validator, builds the whole mod folder, and zips it. Drop the zip in your BeamNG `mods` folder, spawn it, and read [Testing in-game](#testing-in-game).

---

## The features in detail

### Mesh splitting
For models that come in as one mesh. Splitting is non-destructive: it records which faces belong to which part, so your UVs and materials stay intact and you can undo it.

- **Split by connected pieces.** One click, and anything not physically joined becomes its own part. This sorts out most models.
- **Face selection.** Paint, lasso or box select faces, or flood-fill with an angle limit so it stops at hard edges.
- **Plane cut.** Drag a plane through the model and cut along it.

Split and non-DAE models are converted back to DAE on export with UVs, normals and materials intact.

### The scene tree
![Scene tree](docs/images/tree.png)

The tree is an actual hierarchy starting from the body. Doors sit under the body, and door glass, door cards, handles, mirrors and window switches sit under their door. You can:
- drag parts to reparent them
- search, and the tree expands to show the matches
- click in the viewport to find a part in the tree, or the other way round
- see per-branch part counts and category colours at a glance

Ignored meshes are greyed out at the bottom of their branch.

### Structure generation settings
Each part type gets a sensible proxy mode by default. You can override it:

- **Decimate.** Simplifies the actual shape. Used for panels, body, glass and trim.
- **Convex hull.** A shrink-wrapped outer shell. Used for engines, gearboxes, diffs and hubs.
- **Primitive fit.** A best-fit box or cylinder. Used for driveshafts and suspension arms.

Other controls:
- **Detail slider** with live vertex, triangle and estimated beam counts
- **Minimum feature size**, so tiny bits don't get their own nodes
- **Shell offset**, which pulls the shell slightly inside the visual mesh
- **Symmetry.** Builds one half and mirrors it, so left and right node pairs match exactly.
- **Bracing density**: none, light, standard or heavy

The cleanup pass welds duplicate points, removes slivers, splits beams that are too long (floppy) and collapses ones that are too short (unstable). You don't have to think about any of that unless you want to.

**refNodes.** The game needs four reference nodes on the main part (ref, back, left, up). Generate places them when it builds the body shell; if your body's nodes came another way (typed in the JBeam workspace, a car brought in from the game, an older project), press **Place refNodes** in the body's Structure section, or just export: the export places them itself when the project has none. A truck with no body shell uses its frame.

### Editing
![The JBeam workspace: every node and beam in tables](docs/images/edit.png)

This is where most of your time goes, so I put the most work into it.

**Selecting.** Click, box, lasso, select connected, select a whole part, invert. Hold Shift to add and Ctrl to remove. Save selections as named sets for later.

**Moving.** Use the gizmo, type exact numbers, or nudge with the arrow keys. Snap to grid or to the mesh surface. Symmetry is on by default, so moving a left node moves its right partner, and you can break a pair apart when you need to.

**Soft-move** is the one you'll use constantly. Move a node and everything within a falloff radius comes along, easing off with distance. It's the fastest way to shape a panel.

**Topology.** Add nodes on a surface, on a plane or at a beam midpoint. Delete nodes (orphaned beams get cleaned up). Merge nodes, draw chains of beams, delete beams, and add, delete or flip triangles.

**Properties.** Weight, node ID, friction, node material and collision per node. Beam preset plus per-beam overrides. Select a bunch of things and edit them all at once. Renaming a node updates every reference to it everywhere.

**Bulk tools.** Scale or rotate around the centre of the selection, align to an axis or plane, and evenly redistribute nodes.

**Regenerating** a part keeps any nodes you've moved by hand.

**Undo/redo** takes back every action one at a time (an action that does several things, like fitting a suspension, is one step). It keeps 1000 steps by default (Settings → Editing → Undo steps kept, 1 to 10000), and it survives saving and reopening the project.

**Also:** camera bookmarks, X-ray mode, mesh opacity, a measuring tool, and a shortcut cheat sheet.

#### Focus mode
Double-click a part, press **F**, or click the focus icon in the tree. The camera glides to the part, everything else fades to a ghost, and the inspector turns into that part's page: variants, details, generation, attachment, hinges, aero, materials and validation all in one place. Press **Esc** or double-click empty space to leave, or double-click another part to jump straight to it.

### Physics sandbox
![The Testing workspace](docs/images/sandbox.png)

The sandbox runs its own soft-body solver at 2000 Hz. It uses the same spring and damping values the export writes, so what you see here is a reasonable preview of the structure.

**Before you even run it**, the static checks flag:
- orphan nodes and nodes barely connected to anything
- parts of the car that aren't connected to the rest
- zero-length and duplicate beams
- nodes that are going to explode, predicted from mass vs beam stiffness. You get a message like "node `dl4r` is 0.2 kg with ~4M beams, add mass or soften" instead of finding out the hard way.

**Live mode.** Grab and drag nodes with the mouse, toggle gravity, open doors by hand, pause and slow-mo.

**One-click scenarios:**
- **Settle.** Shows a sag heatmap.
- **1 m drop** and **20° corner drop**
- **Suspension drop.** Shows ride height and sag per corner.
- **Hinge swing.** Does the door open within its limits and stay attached?
- **Attachment yank.** Does the part come off where it should, instead of tearing randomly?
- **Crash obstacles.** Side pole, frontal wall and 40% offset barrier, with a live beam stress heatmap that holds the peak values.

Broken beams and unstable nodes are listed in the results panel. Click one to jump to it. Resetting puts everything back exactly as it was, because the sim never touches your actual project data.

> **Heads up:** this is not BeamNG's solver. It's very good at telling you whether the structure is stable, stiff enough and breaks in the right places. How it drives and how it crumples in a real crash still gets finalised in-game. The app says this on screen too, because it matters.

### Materials
![Material editor](docs/images/materials.png)

**Preview.** Studio lighting with proper metallic, roughness, clearcoat, normal, AO and emissive rendering. You can switch the viewport to show just base colour, roughness, metallic, normals, AO or a UV checker.

**Editor.** One scrolling list of properties per material, grouped sensibly. Sliders with number boxes, and a picker for every texture slot (PNG, JPG and DDS) with thumbnails. Changes show up in the viewport straight away.

**Paint.** Set up the paintable areas and the three paint slots, each with colour, metallic, roughness and clearcoat, so your car works with BeamNG's paint picker.

**Drag and drop** a material onto a mesh in the viewport or onto a row in the tree.

**Merge.** Imported models love having `Chrome`, `Chrome.001` and `Chrome_02` that are all the same material. The merge tool finds these, shows them side by side, and merges them in one go.

**Library.** Save materials to your personal library for reuse across projects. It ships with 30-odd presets: paints, plastics, metals, glass, rubber, fabric and leather, and carbon fibre. Share materials with other people as `.jbmat` files.

**Game materials.** Use BeamNG's own shared glass, chrome, rubber, number plates and so on by name, without copying their textures into your mod. There's also a **wheel picker** for the game's own wheels, per axle or per corner.

**UVs.** View UV islands over the texture, auto-unwrap models with bad or missing UVs, use box, planar or cylinder projection, and bake ambient occlusion.

### Hinges and latches
![The Moving parts workspace](docs/images/hinge.png)

1. Enter hinge mode and click the door, bonnet or boot.
2. Let Forge find the hinge axis from the closest edge, pick another edge under **Hinges on** (a bonnet that opens from the front, a gull-wing door; the latch moves to the opposite edge), or set the line from two selected nodes. **Flip swing** turns it the other way.
3. The part **swings open and closed in the viewport on a loop** so you can see straight away whether the axis is right. Use the slider to set how far it opens.
4. Click where the latch goes.
5. Click the handle positions (outside and inside) so you can open it on foot in-game.
6. Confirm.

Forge generates the hinge beams, the opening limit and a latch that pops open under a big enough hit. Per door, you can tweak hinge stiffness and damping, opening angle, latch strength and auto-latching.

### Suspension
![The Suspension workspace](docs/images/suspension.png)

**From your own meshes.** If your model has control arms, hubs, coilovers, driveshafts and a diff, and they're named sensibly, Forge uses them. Pivot points come from the ends of the arms and hub centres from the hubs, and each mesh is bound to its own nodes, so they move properly in-game.

**From kits.** For anything missing, pick a kit per axle: MacPherson strut, double wishbone, solid axle with coils, or solid axle with leaf springs. Click the mount points (the other side mirrors automatically) and you're done. Kits come with placeholder geometry, and there's a placeholder wheel, so a body-only model can still drive.

You can mix both approaches. A per-corner checklist shows what's from your mesh ✓, what's from a kit ⚙, and what's missing ✗.

**Tuning per setup:** spring and damping (bump and rebound), ride height, travel, caster, camber, toe, track width, steering lock and ratio, anti-roll bars, tyre size and pressure. Presets for Comfort, Sport, Drift, Rally and Race get you in the ballpark.

**Multiple setups per axle.** Make a "Double Wishbone" and a "DW Drift" and both show up as options in the parts menu.

**As many axles as the truck has.** *Add axle* puts another one behind the last; give each its position, name, track and whether it steers (*Steers* decides which of the game's suspensions it's offered: steered ones or not). The same game axle can go on two axles (a tandem): on export the second one's wheels and drivetrain devices get their own names, and an axle beyond the first of its end carries its own copies of the wheels you picked for it, so the game can build every wheel. **Steering range** on a steered axle scales its suspension's steering travel: a twin-steer truck's second axle at 60% turns less than the first.

**Springs for this car's weight.** A game suspension is sprung for the car it came from; under a car much heavier it sits on its bump stops, under one much lighter it rides high and hard. The axle says so with the number, and *Springs ×1.4 for this car* scales every spring rate and damper of its strut, spring and shock parts by the weight ratio (ride height and damping ratio as the game's car had them). *As the game made them* puts the numbers back.

**Other suspensions for an axle.** With a game suspension fitted, *Add another suspension* puts a second (or third) one from the game in the same slot: each configuration picks one (a crawler's live axles for the rock version, the desert truck's for the trophy version), and the player can swap them in the parts menu. The fitted one stays the default and the one shown in the 3D view.

**Wheels.** *Wheels* on a fitted axle lists every wheel in the game that fits its hubs (same lug count), by size, brand and name, with the price. The pick becomes the wheel the car comes with (the tyres follow its size) and, when the other axle takes the same lugs, the matching rear or front wheel goes on it too. All the other wheels of that lug count stay in the game's parts menu.

**Also:** brakes per axle (disc or drum, size, torque, bias, handbrake, heat) as swappable parts, steering racks as parts, and front and rear subframes that the suspension and engine bolt to. Subframes can break away from the body in a big enough crash.

### Powertrain
![The engine designer](docs/images/dyno.png)

**Engine designer.** Start from a preset (inline 3 through V12, boxer, rotary or diesel), then adjust displacement, idle, redline, inertia, friction and fuel. The **dyno chart** is the fun bit. Drag the torque curve points around and watch the power curve (kW and hp) update live, with peak numbers called out. Add a **turbo** and the boost curve overlays against the naturally aspirated one, so you can actually see spool, wastegate and max pressure. There's a supercharger option too.

**Drivetrain parts:**
- Gearboxes: manual, auto, sequential, DCT and CVT, with a **speed-per-gear chart** calculated from your tyre size
- Clutch and torque converter
- Transfer cases: part-time or full-time, low range, centre diff and locking
- FWD, RWD, AWD and 4WD layouts
- Diffs with every setting (preload, power/coast lock, viscous, final drive) plus presets for Open, Welded, 1.5-way, 2-way, Viscous and Torsen-style
- Electric motors with their own dyno chart and regen, for EVs and hybrids
- Exhaust chains (manifold → downpipe → mid → muffler) with variants and sound muffling
- Cooling: radiator, fan, thermostat, oil pan and oil cooler
- **Nitrous** as a bolt-on

**Meshes and variants.** Every component can have its own mesh. Make "Turbo Stage 1/2/3" as variants, each with its own specs *and* its own turbo mesh, and they're all selectable in-game.

**Several to choose between.** Fit more than one engine or gearbox (**More from the game** takes another car's). Players pick in the parts menu, and each of your configurations can have its own. An engine that sits too high for your car is lowered, and you're told if it still pokes out.

**Engine sound.** A designed engine can have its own sound: press **Make its own sound** under the design (see [Sound](#sound)). Or pick one of the game's.

**Exhaust.** Where the smoke and the sound come out: pick the nodes on your exhaust.

**Fuel.** The Fuel card under the gearbox sets what the car's tank holds (60 L unless you say; a long-haul truck can carry 1200 L). Several engines fitted share it between the tanks they ask for.

The sandbox doesn't simulate the powertrain, so the dyno chart is your preview there.

### Sound
![The Sound workspace](docs/images/sound.png)

The **Sound** workspace (the tab after Engine) is the car's mixing desk. Everything it sets is written into the mod's own files: the game's sounds are read, never changed.

- **Engine voice.** Which recordings the intake and the exhaust play: any of the game's engine sounds, or one of your own (below). Play it and sweep the revs to hear it in the app.
- **Sound from the design.** Forge works out what the engine you designed would sound like: when each cylinder fires and into which side of the exhaust, how the gas moves through its ports and pipes, its cams, boost and silencer. A cross-plane V8 burbles, a flat-plane one screams, a boxer four rumbles. It records the engine from idle to the limiter, on and off the throttle, in about half a minute, and the game blends the recordings like its own. Change the design and it offers to make the sound again. The engine model is a port of AngeTheGreat's [Engine Simulator](https://github.com/ange-yaghi/engine-sim); there's nothing to install.
- **My engine sounds.** A sound of the mod's own: a **pitched copy** of a game sound (above 1 it sounds bigger and lazier, below 1 smaller and revvier), or a sound made **from your recordings** (ogg, wav or flac, each a steady note at the revs in its file name, on or off throttle). Pitched copies need a game sound with recordings; the newer synthesized ones can only be mixed.
- **Engine mix.** The engine's own sound numbers: intake and exhaust volume, on- and off-load volume, muffling, bass and treble, EQ, backfires, and the turbo's whine, hiss and blow-off. Each can be left adjustable in the game's tuning menu.
- **Gear whine.** Louder or quieter than the game's gearbox, down to silent.
- **Car.** The horn (any of the game's, and the player can swap it in the parts menu), the latch recordings for doors, hood and boot, and how much the cabin muffles the outside.

### Cameras and animated props
**Cameras.** Driver, passenger, bonnet, roof, front and rear bumper, or custom. Click to place, set the field of view, and preview the view from that camera without leaving the app.

**Animated props.** Pick any mesh, click its pivot and axis, and hook it up to something:
- steering wheel (±450°)
- throttle, brake and clutch pedals
- gear shifter
- wipers
- **gauge needles** (speedo, tacho, fuel and temp, with range mapping). This is what makes a scratch-built interior feel alive.
- engine-speed items like fans and pulleys
- wheel-speed items

To stop animating one, click the × on its row in the Moving parts list, or the bin at the top of its Animation section.

Drag the preview slider to check it moves right before you commit.

### Lights, glass, aero, skins and the rest
- **Lights.** Tell Forge which light is which (low and high beam, DRL, fog, brake, tail, reverse, indicators, plate, interior) and it sets up the glowing materials and wiring. Smash a corner and that light dies. There's a quick popover to test each light in the app.
- **Number plate.** Uses the game's standard plate slot.
- **Breakable glass.** Set a break force per window and it shatters the way the stock cars do.
- **Aero.** Downforce for wings, splitters and diffusers, with a side-view display of where the downforce acts.
- **Skins.** Set up named skins, pick a skin per config, and export a **livery template**: a labelled PNG of your UV layout at 2K or 4K. Paint it in whatever you like and bring it back in as a skin.
- **Tow hitch.** Places the standard game coupler so you can tow the official trailers. Recovery points too.
- **ABS** settings on the brakes.
- **Global controls.** Set a target total weight and everything scales proportionally, apart from parts you've locked. There are also global multipliers for stiffness, springs, damping, deformation and strength. None of this touches your actual values; it's applied at export, and you can see the effective numbers and reset any time.

### In-game tuning sliders
Every setting in the engine and gearbox builders has a little game-pad button. Press it and that value becomes a slider in BeamNG's Tuning menu: you pick the lowest and highest a player can set, and it starts where you left it. Parts get the same for their weight, stiffness and strength (and downforce on wings) in the Inspector, and fitted suspensions bring the game's own spring, damper and ride-height sliders with them.

**Versions of a part.** Next to every part of a fitted engine or gearbox there's **Make a version**: a copy with its own values, name and price that shows up in the parts menu next to the original. A race radiator with a bigger core and more coolant, a sport oil pan, a short-ratio gearbox, all without touching the standard one.

**Advanced mode** (Settings → General) lists every number the game's parts have instead of the usual ones: thermal and damage limits, sound mixing, controller tuning, the lot. Axles have their own **Brakes & diff** page for brake torque, handbrake, brake cooling, tyre pressure, ABS and the differentials.

### Configs
![Config manager](docs/images/configs.png)

- Build each config by picking parts slot by slot. Each option shows its name, price and weight difference.
- **Live totals** for price, weight, power and power-to-weight.
- **Inheritance.** Make a base config and have "Sport" and "Drift" only override what's different. Change the base and the others follow. Overridden slots are marked and can be reverted one at a time.
- Set paint, skin and tuning values per config.
- **Compare** two configs side by side.
- Pick a config from the toolbar and the viewport shows exactly that build.
- **Preview images.** Captures white-studio previews framed and named the way the game expects, one at a time or all at once, plus a contact sheet.

### Power tools
- **Live jbeam preview.** Shows the actual jbeam text for the selected part, updating as you edit. Handy for learning, and for trusting that the app is doing what you think it's doing.
- **Mass and balance overlay.** Centre of gravity marker, front/rear and left/right weight split, and a per-part mass heatmap. Updates live.
- **Blueprint underlay.** Load side, top and front reference images and calibrate the scale with two clicks.
- **Command palette** (**Ctrl+K**). Type a part name to focus it, or find any panel or action.
- **Part packages** (`.jbpart`). Export a part with its meshes, materials and settings and drop it into another project, or share it.

### Export and publishing
**Export** builds the complete `vehicles/<your_slug>/` folder:
- jbeam files per part (nodes, beams, triangles, flexbodies, slots, tuning variables, props, cameras and so on)
- the DAE with final mesh names
- materials file and textures
- info file
- a `.pc` file and preview image per config
- a thumbnail

...and zips it. There's also a loose-files export under Advanced if you want to poke at things by hand.

**The validator** won't let you export things that are guaranteed to break in-game, like a part without a flexbody (invisible part), a flexbody pointing at a mesh that isn't in the DAE, nodes without a group, slots pointing at nothing, missing reference nodes or missing textures. Everything else comes up as a warning you can choose to ignore. Some warnings come with their fix: **Generate missing** for parts without structure, and **Move the nodes out of the tyres** when the body's nodes start inside the game's tyres (the game would push them out at spawn and bend the wings). It'll also offer to run a quick settle test before exporting.

**Publish panel.** Set tags, version and changelog, manage the icon, and bump the version into the info file. Then run the pre-publish checklist (validation passed, every config has a preview, no placeholder parts left, zip size OK, the final zip actually parses) and get a repository-ready zip plus a description you can paste straight into the upload page.

### Live: your car in the real game
**Live** in the toolbar starts BeamNG.drive on a flat map with the car you're working on, and keeps the two together.

- **Apply** puts your changes on the car in the game. **Update as I change** does it about a second after each change.
- Pick the map: flat grid, Gridmap, the test track or the off-road desert.
- The **Testing** workspace runs checks on it (doors and lids, rams, a 1 m drop, the skidpad, a 50 km/h pole) and tunes springs, dampers, spring length, engine torque and gravity while you drive, with the car's live figures.

### Systems: couplers, devices and controllers
![The Systems workspace](docs/images/systems.png)

Everything a game car can have that no other workspace edits. Couplers (hitches, parts that detach), powertrain devices, controllers, air tanks, torsion bars, glowing lights, gauges, or any other section the game knows.

Search for what you want and it starts with working values from the game's cars. Change any value, switch one off, or remove it. What came with a fitted engine, gearbox or suspension is listed too. There's a guide in [`docs/systems.md`](docs/systems.md).

### Forge inside BeamNG (F10)
Forge also runs inside the game, the way the World Editor does on F11. Install it once from **Settings → BeamNG.drive → JBeam Forge in the game** (it updates itself whenever the app does), start the game, get in a car and press **F10**.

![Forge open over the game](docs/images/ingame.png)

Or by hand: download `jbeam_forge_ingame.zip` from [Releases](../../releases/latest) and put it in your BeamNG `mods` folder, still zipped.

- **Open this car** opens the car you're in, with its configuration, suspension, engine, gearbox, lights, gauges and sounds. It takes about half a minute. It works on every car in the game.
- **The viewport is the game.** Your real car in the game's own graphics, with its nodes and beams on top. Switch between **Game** and **Drawn** whenever you like.
- **Apply** puts your changes on the car. **Update as I change** does it by itself.
- **Save .zip** and **JBeam only** write to `jbeam_forge_exports` in the game's user folder.
- Press **F10** again to get back to driving.

Mods made from the game's own cars have to credit BeamNG and stay free; Forge says so in the mod for you.

### AI mode (optional)
If you already use an AI for anything, you can hand it the boring finishing work: parts-menu names and descriptions, prices, weights, structure settings, material looks, hinges and handles, scripts like electric windows or moving seats, configurations, vehicle details, engine and gearbox tune, tuning options.

Tick the jobs, copy the request, paste it into ChatGPT, Copilot, Gemini, Claude or whatever you use (free accounts are fine), and paste the answer back. Forge checks every change (the part exists, the numbers are sane, it's one of the jobs you picked), shows you the list, and applies what you keep as a single undo step. Not happy? **Iterate**, say what's wrong, and go again.

There's no account and nothing to sign in to. If you'd rather not copy and paste, **Settings → AI mode → Connected** sends it for you with your own key (OpenAI, Anthropic, Google, OpenRouter or any OpenAI-compatible service), or to a free model running on your own PC with Ollama or LM Studio. How it works under the hood is in [docs/ai-mode.md](docs/ai-mode.md).

### Downloads
Materials (paints, metals, carbon, leather, glass…), ready-made meshes (calipers, discs, gauges, seats, suspension bits) and vehicle scripts live in the [download library](https://github.com/Connor-Moyle/jbeam-forge-content) and come down from inside the app (**Ctrl+Shift+D**). Grab single items or everything; afterwards Forge only fetches what changed, and you can go back to any earlier version of the library. How the library is put together and how content gets added is in [docs/content-repos.md](docs/content-repos.md).

### Updating
Forge tells you at startup when there's a new version. **Downloads → Application** installs it (or any older one if a new version breaks something for you). Your settings, projects and downloads stay put, and the in-game version is brought up to date the next time Forge starts.

### Bringing in existing mods
**Open → Import from mod folder** reads an existing BeamNG mod back into a Forge project. It's best-effort. The format is loose and people do creative things with it, so you'll get warnings for anything it couldn't understand. Anything exported from Forge comes back in fully editable.

---

## Testing in-game

Nothing beats spawning the car. The quick way is **[Live](#live-your-car-in-the-real-game)**: it starts the game with your car and puts your changes on it as you work.

To test the finished mod the way players will get it:

1. **Export** the mod zip.
2. Open your BeamNG user folder (the launcher can open it for you) and drop the zip into the `mods` folder. Replace the old one if you've exported before.
3. Launch the game and spawn the car.
4. If something's off, open `beamng.log` in the user folder, find the errors that mention your mod, and fix them in Forge.
5. Repeat.

**Things to check on a first spawn:**
- Does it spawn and is it visible?
- Does it sit on its wheels without exploding or sagging?
- Does the parts menu show your parts and variants?
- Do doors open and latch?
- Do the Tuning menu sliders show up?

There's a longer checklist in [`docs/testing-in-beamng.md`](docs/testing-in-beamng.md).

---

## File formats

| File | What it is |
|---|---|
| `.jbforge` | Your project. Everything lives in here. Old project files are upgraded automatically when you open them in a newer version. |
| `.jbmat` | A shareable material with its textures bundled in. |
| `.jbkit` | A suspension kit template. Drop your own in to add new suspension types without touching any code. |
| `.jbpart` | A shareable part: meshes, materials, settings and variants. |

Settings are layered. The app's built-in defaults are overridden by your personal settings, and those are overridden by the project's settings. So you can, say, add your own custom part types once and have them show up in every project.

---

## Keyboard shortcuts

| Key | Does |
|---|---|
| **Ctrl+K** | Command palette |
| **F** | Focus the selected part |
| **Esc** | Leave focus mode / cancel |
| **Ctrl+Z / Ctrl+Y** (or Ctrl+Shift+Z) | Undo / redo |
| **Arrow keys** | Nudge selection |
| **Shift + click** | Add to selection |
| **Ctrl + click** | Remove from selection |
| **Ctrl+S** | Save |

The full list is under **Help → Keyboard Shortcuts**.

---

## Troubleshooting

**The car is invisible in-game.**
Almost always a flexbody problem, meaning the jbeam and the DAE disagree on a mesh name. The validator should have caught this. If it didn't, please open an issue with your `beamng.log`, because that's a bug.

**The car explodes on spawn.**
Run the static checks in Test mode. It's usually a very light node attached to very stiff beams. The stability checker will name the node and tell you whether to add mass or soften the beams.

**The model imported at the wrong size.**
It's an FBX, isn't it? Re-import and use the scale dialog. The bounding box readout will tell you if your car is 4.5 m or 450 m long.

**A panel went blank or shows an error card.**
That panel crashed, but the rest of the app is fine. Click **Copy diagnostics** and include it in a bug report, then **Reload** or **Reset layout**.

**Something else broke.**
Go to **Help → Open Log Folder** and grab the latest log, or use **Help → Copy Diagnostic Info**, and open an issue with it. The more detail, the faster I can fix it.

---

## FAQ

**Why isn't this a Blender addon?**
I thought about it a lot. A Blender version would lose the physics sandbox, the dyno charts, the wizards, the dockable layout and the game content integration. It would also be competing with BeamNG's own official Blender jbeam addon, which is good at what it does. Forge is a different kind of tool. Model your car in Blender, then bring it here to make it a car.

**Is the sandbox as good as testing in BeamNG?**
No, and it doesn't pretend to be. It's great for catching structural problems in seconds instead of relaunching the game. Final handling and crash behaviour still need testing in-game.

**Do I need to know how jbeam works?**
Not to get a car working. It helps when you want to get fancy, and the live jbeam preview is a good way to learn by watching what changes as you edit.

**Can I sell or upload mods made with this?**
They're your mods. Just make sure you've got the rights to the model you started with.

**Does it change my BeamNG install?**
No. It only reads from the game folder. Everything it makes goes into your project and your export.

**Mac or Linux?**
Windows and Linux (a .deb, or the AppImage for any distribution; native BeamNG or the Windows game through Proton). No Mac version: BeamNG.drive itself has none.

---

## Building from source

You'll need Node.js (LTS) and git.

```bash
git clone https://github.com/Connor-Moyle/jbeam-forge.git
cd jbeam-forge
npm install
npm run dev
```

Other useful commands:

```bash
npm test               # run the test suite
npm run typecheck      # TypeScript checks
npm run lint           # lint
npm run bench:solver   # physics solver benchmark
npm run study-vehicle  # extract an official vehicle for format reference
npm run dist           # build the Windows installer and portable exe
```

Built with Electron, React, TypeScript and Vite, with three.js for the viewport and the physics solver running in its own worker thread. If you're contributing, have a read of `docs/` first. The BeamNG format notes in there were all checked against official vehicles, and they're the source of truth over anything you remember from a forum post.

Bug reports, feature requests and pull requests are all welcome. For bigger changes, open an issue first so we can have a yarn about it before you sink a weekend into it.

---

## Credits

Built on the shoulders of some great open-source projects:
[three.js](https://threejs.org), [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh), [meshoptimizer](https://github.com/zeux/meshoptimizer), [xatlas](https://github.com/jpcy/xatlas), [dockview](https://dockview.dev), [Zustand](https://github.com/pmndrs/zustand), [electron-log](https://github.com/megahertz/electron-log), [Lucide](https://lucide.dev), [Engine Simulator](https://github.com/ange-yaghi/engine-sim) by AngeTheGreat (the engine sounds) and the [Inter](https://rsms.me/inter/) typeface.

The tutorial's practice car is based on "[1982 BMW 3 Series E30](https://sketchfab.com/3d-models/1982-bmw-3-series-e30-8d8b44242a52400aae216f7e05b92b36)" by [zairiq-zairiq-123-pixar-cars-bfdi](https://sketchfab.com/zairiq-zairiq-123-pixar-cars-bfdi), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes: smoothed, split into parts, the driver removed, an engine bay and engine added (`scripts/dev/buildDemoCar.mts`). Mods made from it carry this credit in a `credits.txt`.

Every credit is also in the app: Help → Credits.

Massive thanks to BeamNG for making a game where cars crumple properly, and to the modding community for years of forum threads I've read at 2am.

BeamNG.drive is a trademark of BeamNG GmbH. This project isn't affiliated with or endorsed by BeamNG.

---

Made by **Fatkiwi**. If you make something cool with it, I'd love to see it.
