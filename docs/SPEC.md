# Project: Interactive D&D Tabletop Projection System

## 1. Project overview

I am building a dedicated Dungeons & Dragons room in my house and want to develop a custom interactive virtual tabletop application that combines physical miniatures and 3D terrain with digitally projected battle maps.

Unlike traditional virtual tabletops, the players will physically interact with the table using real miniatures, buildings, trees, props and other terrain. The digital system should complement the physical environment rather than replace it.

The initial hardware setup will consist of:

- An inexpensive HDMI projector displaying directly onto a tabletop.
- An overhead camera monitoring the tabletop.
- A computer running the application.
- A separate monitor for the Dungeon Master.
- Physical D&D miniatures and terrain.

The application should also support televisions embedded into gaming tables and rear-projection setups, without requiring the computer vision functionality to be enabled.

The objective is to create an immersive, reliable, visually impressive system that I can use throughout an entire D&D campaign.

## 2. Dual-display architecture

The application must have two separate interfaces.

### Dungeon Master interface

The DM interface should provide complete control over the session, including:

- Battle map selection and management.
- Fog of war controls.
- Player and enemy management.
- Lighting and environmental effects.
- Spell effects.
- Camera and miniature tracking.
- Projection calibration.
- Audio and ambience.
- Scene transitions.
- Initiative tracking.
- Hidden information that players cannot see.

### Player display

The player display will be projected onto the table or displayed on an embedded television.

It should:

- Run in fullscreen on a selected secondary display.
- Display only information intended for players.
- Never display menus, desktop elements, DM notes or debugging information.
- Update in real time as the DM makes changes.
- Support animated maps and visual effects.
- Maintain an accurately calibrated physical grid.

The DM must be able to edit and prepare scenes without immediately revealing those changes to players.

## 3. Battle map system

Support the following formats:

- PNG
- JPEG
- WebP
- MP4
- WebM
- GIF

The system should support high-resolution static maps and seamlessly looping animated maps.

Map controls should include:

- Pan, zoom and rotation.
- Physical grid calibration.
- Square and hexagonal grids.
- Adjustable grid colour, opacity and size.
- Gridless mode.
- Measurement tools.
- Multiple map layers.
- Background and foreground assets.
- Scene saving and loading.
- Preloading upcoming scenes to prevent interruptions during gameplay.

The DM should be able to prepare multiple maps before a session and switch between them instantly.

## 4. Intelligent fog of war

Fog of war is a core feature of the application and must be implemented properly.

### Manual fog of war

The DM should be able to:

- Paint and erase fog using an adjustable brush.
- Reveal rectangular, circular and polygonal areas.
- Reveal individual rooms.
- Restore fog to previously revealed areas.
- Hide or reveal the entire map.
- Undo and redo fog changes.
- Preview the player-visible map.

### Dynamic fog of war

Implement a dynamic visibility system based on character positions and environmental geometry.

The DM should be able to define:

- Walls.
- Doors.
- Secret doors.
- Windows.
- Impassable terrain.
- Vision-blocking objects.
- Different elevations where practical.

Character vision should support:

- Normal vision.
- Darkvision.
- Adjustable vision distances.
- Directional vision.
- Individual character visibility.
- Shared party visibility.
- Temporary blindness and magical darkness.

Previously explored areas should optionally remain visible in a darkened state, while unexplored areas remain completely concealed.

Doors should be interactive from the DM interface. Opening a door should automatically update line of sight and reveal the appropriate areas.

The system should eventually use physical miniature tracking to determine character positions automatically. However, manual positioning through the DM interface must always be available as a fallback.

Fog of war must remain functional even if the camera is disconnected or miniature tracking is disabled.

## 5. Computer vision and physical miniature tracking

Use an overhead camera to identify and track physical objects placed on the table.

The long-term goal is to automatically detect:

- Player miniatures.
- Enemy miniatures.
- Buildings.
- Trees.
- Rocks.
- Physical walls.
- Other raised terrain and objects.

The system must account for the fact that the camera will see the projected battle map, including animated elements, changing lighting and visual effects.

Do not assume that simple background subtraction will be sufficient.

Develop a modular tracking system that can support multiple detection methods:

### Marker-based tracking

Initially implement ArUco or AprilTag tracking.

Allow individual markers to be assigned to characters, creatures or objects.

Track their positions and orientations in real time.

### Markerless tracking

Eventually support object segmentation and tracking using computer vision or machine learning.

The objective is to recognize physical miniatures without requiring visible markers attached to every model.

Allow the DM to manually identify an object and have the application continue tracking it.

### Depth-based tracking

Design the architecture to support optional depth cameras in the future.

A depth camera should allow the application to distinguish physical objects from projected imagery by detecting objects raised above the tabletop plane.

Depth cameras must remain optional. The initial system should work with an inexpensive ordinary webcam.

## 6. Intelligent projection masking

One of the most important objectives is to prevent projected imagery from washing out the natural colours and appearance of painted miniatures and physical terrain.

When a physical object is detected, the application should generate a corresponding black mask in the projector output, minimizing the amount of projected light hitting that object.

I understand that displaying black pixels does not completely eliminate light output on conventional projectors.

The masking system should support:

- Real-time dynamic masks.
- Object silhouette masks rather than exclusively rectangular masks.
- Adjustable mask margins.
- Adjustable mask opacity.
- Edge feathering.
- Individual object masking controls.
- Manual masks for stationary terrain.
- Automatic updates when objects move.
- Tracking smoothing to prevent flickering.
- Temporary tracking-loss handling.

Camera coordinates must be accurately transformed into projector coordinates.

Account for perspective differences, lens distortion, object height and parallax between the camera and projector. A planar homography alone will not necessarily align masks correctly with tall physical objects.

Investigate appropriate calibration and geometric correction techniques.

The masking system should avoid creating unnecessarily large black regions around miniatures.

Player hands moving across the table should not permanently alter masks or cause characters to disappear from tracking.

Masking should be an optional final rendering layer that does not interfere with fog of war, lighting calculations or character positions.

## 7. Dynamic lighting

Implement a real-time lighting system that interacts with fog of war and environmental geometry.

The DM should be able to create:

- Torches.
- Lanterns.
- Campfires.
- Candles.
- Magical light sources.
- Moonlight.
- Sunlight.
- Glowing crystals.
- Lava.
- Magical darkness.

Each light source should have configurable:

- Colour.
- Intensity.
- Radius.
- Falloff.
- Flicker.
- Animation speed.
- Shadow behaviour.

Light sources should be attachable to tracked physical miniatures.

For example, if a character is carrying a torch, moving their physical miniature should automatically move the torchlight and update the surrounding visibility.

Lighting and vision must remain separate systems. A character's ability to see should depend on their vision settings, environmental lighting and relevant obstacles.

Support day-night transitions and adjustable global ambient lighting.

## 8. Environmental effects

Create a GPU-accelerated environmental effects system.

Include:

- Rain.
- Snow.
- Falling ash.
- Fog and mist.
- Dust.
- Smoke.
- Wind-blown leaves.
- Embers.
- Lightning.
- Water ripples.
- Magical particles.
- Fire.
- Moving cloud shadows.

Effects should be customizable in intensity, colour, direction, speed and coverage.

The DM should be able to apply effects globally or restrict them to specific regions of a map.

Multiple effects should be capable of running simultaneously without significantly reducing performance.

Effects should respect fog of war and projection masking where appropriate.

## 9. Spell and combat effects

Create a system that allows the DM to trigger animated spell effects directly on the battlefield.

Examples include:

- Fireball.
- Lightning bolt.
- Magic missile.
- Eldritch blast.
- Healing magic.
- Explosions.
- Shockwaves.
- Poison clouds.
- Magical barriers.
- Teleportation.
- Summoning circles.
- Divine smite.
- Meteor impacts.
- Persistent magical areas.

Support common D&D area-of-effect shapes:

- Circles.
- Cones.
- Lines.
- Cubes.
- Rings.

The DM should be able to select an origin and target, preview the affected area privately, and trigger the animation when appropriate.

Effects should be accurately scaled to the physical grid.

Allow custom spell animations and transparent video assets to be imported.

Include an effect editor so I can create original spells and abilities for my homebrew campaign rather than being limited to official D&D spells.

## 10. Physical character management

Allow physical miniatures to be associated with digital character profiles.

Each character should support:

- Name.
- Portrait.
- Player or NPC designation.
- Current position.
- Movement speed.
- Vision settings.
- Light sources.
- Status conditions.
- Initiative.
- Health, optionally visible only to the DM.
- Custom abilities.

When tracking is enabled, moving a miniature should update its digital position.

Optional visual indicators around miniature bases should include:

- Selected character rings.
- Status effects.
- Movement range.
- Spell range.
- Threatened areas.
- Concentration indicators.
- Turn indicators.
- Health indicators.

All of these should be individually toggleable to prevent the battlefield from becoming visually cluttered.

The system should assist the DM rather than automatically enforce every D&D rule.

## 11. Combat and initiative management

Implement an initiative tracker with:

- Manual and automatic initiative entry.
- Round tracking.
- Current turn highlighting.
- Hidden enemies.
- Delayed turns.
- Condition durations.
- Concentration tracking.
- Custom combat notes.

Optionally display a minimal initiative interface to players outside the main battlefield.

Include physical movement measurement based on the calibrated grid.

The DM should be able to override all automated calculations.

## 12. Audio and ambience

Include an integrated audio management system for immersive sessions.

Support:

- Background music.
- Environmental ambience.
- Combat music.
- Sound effects.
- Multiple simultaneous audio layers.
- Individual volume controls.
- Fade-in and fade-out.
- Crossfading between scenes.
- Looping audio.
- Custom imported audio files.

Allow sound effects to be linked to spell animations, environmental events and scene transitions.

Eventually support spatial audio or multiple speaker outputs, if practical.

Audio should remain independent of the projector output.

## 13. Scene and campaign management

The application should support persistent campaigns containing multiple locations, encounters and scenes.

Each scene should save:

- Battle maps.
- Grid settings.
- Fog of war.
- Wall geometry.
- Doors.
- Character positions.
- Lighting.
- Environmental effects.
- Audio.
- Manual projection masks.
- DM notes.
- Hidden enemies.
- Custom assets.

Allow scenes to be duplicated, exported, imported and organized into folders.

Support autosaving and session recovery.

The DM should be able to prepare an entire session in advance and transition between locations without manually reconfiguring the application.

## 14. Calibration and hardware compatibility

Create a dedicated calibration wizard.

It should support:

- Projector display selection.
- Camera selection.
- Camera lens calibration.
- Camera-to-projector coordinate mapping.
- Projection boundary adjustment.
- Perspective correction.
- Physical grid calibration.
- Manual alignment.
- Calibration profile saving.
- Tracking accuracy testing.

The application must support inexpensive projectors and webcams.

Do not rely on proprietary projector APIs or specialized commercial tabletop hardware.

Standard HDMI video output should be sufficient.

The system should work in multiple configurations:

- Overhead projection.
- Rear projection.
- Embedded television.
- Ordinary secondary monitor for development and testing.

Allow the application to operate without a camera when using manual controls.

## 15. User interface and visual design

I want the application to feel like professional software, not a basic Python utility or an unfinished engineering prototype.

Use a modern, dark interface with a fantasy-inspired visual identity, while prioritizing usability.

The interface should include:

- A central interactive map viewport.
- A collapsible scene library.
- A contextual properties inspector.
- A toolbar for fog, walls, lights and effects.
- A combat management panel.
- An asset browser.
- An audio mixer.
- A camera and tracking diagnostics panel.
- A separate player-output preview.

Avoid excessive visual clutter, unnecessary menus and complicated workflows.

Common actions should be accessible within one or two clicks.

Include keyboard shortcuts and customizable controls.

## 16. Technical architecture

Before implementing the application, evaluate appropriate technologies for:

- GPU-accelerated 2D rendering.
- Desktop application development.
- Multiple independent display windows.
- Real-time video playback.
- Computer vision.
- Object tracking.
- Dynamic lighting and visibility.
- Particle systems.
- Audio playback.
- Persistent campaign storage.

Consider technologies such as OpenCV, WebGL, WebGPU, PixiJS, Qt, Electron, Tauri and native GPU rendering frameworks where appropriate.

Do not select a technology simply because it is easy to prototype. Consider long-term performance, maintainability, compatibility and extensibility.

The architecture should separate:

- Rendering.
- Computer vision.
- Calibration.
- Fog of war.
- Lighting.
- Environmental effects.
- Character management.
- Audio.
- Campaign storage.
- DM interface.
- Player display.

Computer vision processing must not block the rendering pipeline.

Target smooth 60 FPS rendering where hardware permits, with miniature tracking operating independently at an appropriate frame rate.

The application should run locally and should not require a paid cloud service or an internet connection during gameplay.

## 17. Development milestones

Do not attempt to implement every feature simultaneously.

### Milestone 1 — Functional tabletop foundation

- Professional desktop application interface.
- Independent DM and player display windows.
- Static and animated map loading.
- Grid calibration.
- Pan, zoom and rotation.
- Scene saving and loading.
- Manual fog of war.
- Fullscreen secondary display.

### Milestone 2 — Dynamic tabletop

- Wall and door editor.
- Manual digital character positions.
- Dynamic fog of war.
- Line-of-sight calculations.
- Dynamic lighting.
- Character-attached light sources.
- Basic environmental effects.

### Milestone 3 — Physical tabletop integration

- Camera integration.
- Camera and projector calibration.
- Marker-based miniature tracking.
- Character identification.
- Automatic position updates.
- Dynamic projection masking.
- Manual terrain masking.
- Tracking diagnostics.

### Milestone 4 — Immersion and combat

- Advanced environmental effects.
- Spell animations.
- Area-of-effect tools.
- Initiative management.
- Audio management.
- Scene transitions.
- Custom effect importing.

### Milestone 5 — Advanced computer vision

- Markerless miniature tracking.
- Object segmentation.
- Improved silhouette masking.
- Optional depth-camera support.
- Object-height and parallax correction.
- Improved occlusion handling.

### Milestone 6 — Production readiness

- Performance optimization.
- Reliability testing.
- User interface refinement.
- Installation packaging.
- Documentation.
- Hardware compatibility testing.
- Campaign backup and recovery.

## 18. Quality and testing requirements

Every milestone must deliver genuinely working functionality.

Do not use placeholder implementations and present them as completed features.

Do not mark a feature as complete simply because a button, interface element or configuration option exists.

For each milestone:

- Define measurable acceptance criteria.
- Implement automated tests where practical.
- Test actual rendering and application behaviour.
- Document known limitations.
- Identify untested hardware-dependent functionality.
- Provide instructions for me to test the application physically.
- Resolve critical bugs before progressing.

Include a simulation mode that allows development and testing without a connected projector or camera.

For computer vision, use recorded or simulated camera inputs for repeatable tests, but clearly distinguish these results from real-world hardware validation.

Do not claim that tracking, masking or calibration is accurate until it has been tested with physical hardware.

## 19. Initial instructions

Before writing substantial amounts of code, provide:

1. A technical feasibility assessment.
2. A recommended technology stack with justification.
3. A complete system architecture.
4. A proposed repository structure.
5. Hardware requirements and estimated costs.
6. A detailed milestone implementation plan.
7. The most significant technical risks and proposed solutions.
8. Acceptance criteria for every milestone.
9. A strategy for integrating existing open-source virtual tabletop technologies where beneficial, including an assessment of their licenses.

Identify which features are straightforward, which are experimental, and which require physical hardware testing.

Do not unnecessarily reinvent existing reliable technologies, but do not compromise the physical tabletop integration that makes this project unique.

Once the architecture and implementation plan are approved, begin Milestone 1.

The final objective is a genuinely usable, immersive physical-digital D&D tabletop platform that I can rely on throughout an entire campaign, not merely a technology demonstration.