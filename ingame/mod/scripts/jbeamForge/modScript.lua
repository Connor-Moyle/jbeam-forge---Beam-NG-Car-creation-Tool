-- Loads JBeam Forge's game side when the mod is mounted, and keeps it loaded across maps,
-- so F10 works from the first frame. Marked manual before it's loaded: the other way round the
-- game's mod manager logs a warning (core/modmanager.lua, initDB).
setExtensionUnloadMode('jbeamForge', 'manual')
extensions.load('jbeamForge')
