// #############################################################################
// My comments
// #############################################################################
//   - findBestContainerPos needs to be custom for the type of container. The controller container is too close to the controller and the upgraders are in the way of the builder. Better positioning would be upgraders closer to controller than container but the container should be accessible.
//   - when planning extensions length of path to spawn should be considered to avoid putting extensions on the opposite side of a wall.
//   - when planning extensions should the spawn existence check be moved higher?
//   - when planning it seems more efficient to create a single plan and store it in memory, and then implement the place as capable during future scans.
//   - use Midpoint Circle Algorithm (Bresenham's Circle Algorithm)
//   - for some strange reason Claude did not put the storage pos radius into config
//   - I think the storage position calculation is weird. Regardless, I think the spawn cluster needs redesign anyway.
// #############################################################################

// =============================================================================
// autoPlanner.js
// =============================================================================
// Automatically places construction sites for key structures so the colony
// can grow without manual intervention from the player.
//
// Phase 5 scope:
//   - Containers near each energy source
//   - Container near the room controller
//
// This module is intentionally conservative - it only places sites for
// structures we know are always beneficial and never places more than one
// site per target location per scan. It does not make decisions about roads,
// extensions, or defensive structures. Those require more strategic thinking
// and will be addressed in a future phase.
//
// PERFORMANCE
// -----------
// Planning is expensive relative to normal creep logic. room.find() calls,
// position lookups, and construction site placement all cost meaningful CPU.
// We rate-limit execution using Game.time % recheckInterval so the planner
// only runs once every N ticks rather than every tick.
//
// HOW CONSTRUCTION SITES WORK IN SCREEPS
// --------------------------------------
// room.createConstructionSite(x, y, structureType) places a construction
// site at the given position. It returns OK on success or an error code.
// Once placed, builder creeps will automatically find and build it via
// FIND_CONSTRUCTION_SITES - no additional wiring needed.
// The site persists until built or manually removed.
//
// PHASE 6 CHANGES:
//   - Added planExtensions() - places extension construction sites in a
//     checkerboard pattern around the spawn up to the current RCL cap
//   - Added planExtensionRoads() - places roads on the alternating tiles
//     of the checkerboardto keep creep traffic flowing between extesions
//   - All Phase 5 methods unchanged
//
// PHASE 8 CHANGES:
//   - Added planStorage() - places storage construction site near spawn
//   - planStorage() added to run() scan sequence
//   - All Phase 5 and 6 methods unchanged
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const autoPlanner = {
    // -------------------------------------------------------------------------
    // run(room)
    // -------------------------------------------------------------------------
    // Called once per tick from main.js. Rate-limited by recheckInterval so
    // the actual planning logic only fires occasionally.
    //
    // We still call this every tick so the rate-limit check itself runs -
    // that check is a single modulo operation and costs almost no CPU.
    //
    // PHASE 6 CHANGES:
    // CHANGED: Two new planning methods added to the scan sequence.
    // Order matters - we plan containers before extensions because containers
    // are higher priority infrastructure. If we hit the construction site cap
    // mid-scan, containers get placed first.
    //
    // PHASE 7 CHANGES:
    // Added forceReplan. Clause originally said this was temporary but the
    // addition of the bootstrapManager assumed the codes existence.
    //
    // PHASE 8 CHANGES:
    // CHANGED: planStorage() added before extension planning.
    // Storage is higher priority than extensions - a colony with storage
    // and fewer extensions is healthier than one with max extensions but
    // no energy buffer.
    // -------------------------------------------------------------------------
    run(room) {
        // Only run planning logic every N ticks unless forced
        if (Memory.forceReplan) {
            delete Memory.forceReplan;
            // continue execution regardless of tick interval
        } else if (Game.time % CONFIG.autoPlanner.recheckInterval !== 0) {
            return;
        }

        console.log(`[autoPlanner] Scanning room ${room.name} at tick ${Game.time}`);

        this.planSourceContainers(room);
        this.planControllerContainer(room);
        this.planStorage(room);
        this.planExtensions(room);
        this.planExtensionRoads(room);
    },

    // -------------------------------------------------------------------------
    // planStorage(room)
    // -------------------------------------------------------------------------
    // Places a storage construction site near the spawn if storage is
    // available at the current RCL but not yet built or planned.
    //
    // Storage unlocks at RCL4. Only one storage is allowed per room -
    // Screeps enforces this at the API level, but we check for existing
    // storage ourselves so we don't waste a console log on a redundant
    // placement attempt every scan.
    //
    // PLACEMENT STRATEGY
    // ------------------
    // Storage should be centrally accessible - close to spawn so haulers
    // have a short round trip, but not so close it blocks the spawn tile
    // or the extension cluster.
    //
    // We use findBestStoragePos() rather than findBestContainerPos() because
    // storage placement priorities are different - we want it adjacent to
    // the spawn road network rather than just any open tile.
    //
    // If no ideal position is found we fall back to findBestContainerPos()
    // logic as a safety net - any open adjacent tile is better than no
    // storage at all.
    // -------------------------------------------------------------------------
    planStorage(room) {
        if (!room.controller || !room.controller.my) return;

        // Storage requires RCL 4
        if (room.controller.level < 4) return;

        // Already has a built storage - nothing to do
        const existingStorage = room.find(FIND_MY_STRUCTURES, {
            filter: s => s.structureType === STRUCTURE_STORAGE
        });
        if (existingStorage.length > 0) return;

        // Already has a storage construction site - already planned
        const existingSite = room.find(FIND_CONSTRUCTION_SITES, {
            filter: s => s.structureType === STRUCTURE_STORAGE
        });
        if (existingSite.length > 0) return;

        // Find the best position for storage near the spawn
        const spawn = Object.values(Game.spawns)[0];
        if (!spawn) return;

        const pos = this.findBestStoragePos(spawn.pos, room);

        if (!pos) {
            console.log(`[autoPlanner] WARNING: Could not find valid storage position near spawn`);
            return;
        }

        const result = room.createConstructionSite(pos.x, pos.y, STRUCTURE_STORAGE);

        if (result === OK) {
            console.log(`[autoPlanner] Placed storage site at (${pos.x}, ${pos.y})`);
        } else {
            console.log(`[autoPlanner] Failed to place storage site - error: ${result}`);
        }
    },

    // -------------------------------------------------------------------------
    // findBestStoragePos(spawnPos, room)
    // -------------------------------------------------------------------------
    // Finds the best tile to place storage near the spawn.
    //
    // Storage placement priorities in order:
    //   1. Adjacent to a road tile - storage should be on the hauler network
    //   2. Not on an extension or extension site - don't disrupt the cluster
    //   3. Walkable terrain
    //   4. Not already occupied
    //
    // We scan a radius of 3 around spawn - close enough for short hauler
    // trips but outside the immediate spawn tile neighbors which are
    // typically occupied by extensions and roads already.
    //
    // Two-pass approach:
    //   Pass 1 - find a tile adjacent to an existing road (ideal)
    //   Pass 2 - find any valid open tile within radius (fallback)
    //
    // This ensures storage gets placed somewhere sensible even if the road
    // network isn't fully built yet when the planner first fires.
    // -------------------------------------------------------------------------
    findBestStoragePos(spawnPos, room) {
        const terrain = room.getTerrain();
        const radius = 3;

        // Collect candidate tiles within radius
        const candidates = [];

        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                const x = spawnPos.x + dx;
                const y = spawnPos.y + dy;

                if (x < 1 || x > 48 || y < 1 || y > 48) continue;
                if (terrain.get(x, y) === TERRAIN_MASK_WALL) continue;

                // Skip spawn tile itself
                if (dx === 0 && dy === 0) continue;

                const structures = room.lookForAt(LOOK_STRUCTURES, x, y);
                if (structures.length > 0) continue;

                const sites = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);
                if (sites.length > 0) continue;

                // Check if any neighbor of this tile has a road
                const adjacentToRoad = this.hasAdjacentRoad(x, y, room);

                candidates.push({ x, y, adjacentToRoad });
            }
        }

        if (candidates.length === 0) return null;

        // Pass 1 - prefer tiles adjacent to existing roads
        const roadAdjacent = candidates.filter(c => c.adjacentToRoad);
        if (roadAdjacent.length > 0) return roadAdjacent[0];

        // Pass 2 - any valid open tile.
        return candidates[0];
    },

    // -------------------------------------------------------------------------
    // hasAdjacentRoad(x, y, room)
    // -------------------------------------------------------------------------
    // Returns true if any of the 8 tiles surrounding (x, y) has a road.
    // Used by findBestStoragePos() to prefer road-adjacent placement.
    // -------------------------------------------------------------------------
    hasAdjacentRoad(x, y, room) {
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                if (dx === 0 && dy === 0) continue;

                const structures = room.lookForAt(LOOK_STRUCTURES, x + dx, y + dy);
                const hasRoad = structures.some(s => s.structureType === STRUCTURE_ROAD);
                if (hasRoad) return true;
            }
        }
        return false;
    },

    // -------------------------------------------------------------------------
    // planSourceContainers(room)
    // -------------------------------------------------------------------------
    // Ensures every energy source in the room has a container adjacent to it.
    // Places a construction site if one is missing.
    //
    // For each source we check two things before placing:
    //   1. Is there already a container within range? (built structure)
    //   2. Is there already a construction site within range? (being built)
    //
    // Checking for existing construction sites prevent us from spamming
    // duplicate site if the builder hasn't gotten to it yet. Screeps caps
    // the total construction site per room - wasting slots on duplicates
    // would block other important construction.
    //
    // POSITION SELECTION
    // ------------------
    // We call findBestContainerPos() to pick the optimal tile adjacent to
    // the source. "Best" means walkable, not occupied by another structure,
    // and as close to the source as possible. See that method for details.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    // -------------------------------------------------------------------------
    planSourceContainers(room) {
        const sources = room.find(FIND_SOURCES);

        for (const source of sources) {
            // Already has a built container — nothing to do
            const existingContainer = common.findContainerNearSource(source);
            if (existingContainer) continue;

            // Already has a construction site nearby — already planned
            const existingSite = source.pos.findInRange(FIND_CONSTRUCTION_SITES, CONFIG.autoPlanner.containerNearSourceRange, {
                filter: s => s.structureType === STRUCTURE_CONTAINER
            });
            if (existingSite.length > 0) continue;

            // No container and no site — find a good position and place one
            const pos = this.findBestContainerPos(source.pos, room);

            if (!pos) {
                console.log(`[autoPlanner] WARNING: Could not find valid container position near source at ${source.pos}`);
                continue;
            }

            const result = room.createConstructionSite(pos.x, pos.y, STRUCTURE_CONTAINER);

            if (result === OK) {
                console.log(`[autoPlanner] Placed container site near source at (${pos.x}, ${pos.y})`);
            } else {
                console.log(`[autoPlanner] Failed to place container near source — error: ${result}`);
            }
        }
    },

    // -------------------------------------------------------------------------
    // planControllerContainer(room)
    // -------------------------------------------------------------------------
    // Ensures the room controller has a container within upgrade range.
    //
    // Same two-check pattern as planSourceContainers - built structure first,
    // then construction site, then place if neither exists.
    //
    // Controller containers are placed at range 2 from the controller per
    // CONFIG.autoPlanner.containerNearControllerRange. This puts the container
    // inside upgradeController()'s rnge 3 requirement while leaving the
    // controller tile itself clear.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    // -------------------------------------------------------------------------
    planControllerContainer(room) {
        if (!room.controller || !room.controller.my) return;

        // Already has a built container — nothing to do
        const existingContainer = common.findContainerNearController(room);
        if (existingContainer) return;

        // Already has a construction site nearby — already planned
        const existingSite = room.controller.pos.findInRange(FIND_CONSTRUCTION_SITES, CONFIG.autoPlanner.containerNearControllerRange, {
            filter: s => s.structureType === STRUCTURE_CONTAINER
        });
        if (existingSite.length > 0) return;

        // No container and no site — find a good position and place one
        const pos = this.findBestContainerPos(room.controller.pos, room);

        if (!pos) {
            console.log(`[autoPlanner] WARNING: Could not find valid container position near controller`);
            return;
        }

        const result = room.createConstructionSite(pos.x, pos.y, STRUCTURE_CONTAINER);

        if (result === OK) {
            console.log(`[autoPlanner] Placed container site near controller at (${pos.x}, ${pos.y})`);
        } else {
            console.log(`[autoPlanner] Failed to place container near controller — error: ${result}`);
        }
    },

    // -------------------------------------------------------------------------
    // planExtensions(room)
    // -------------------------------------------------------------------------
    // Places extension construction sites in a checkerboard pattern around
    // the spawn up to the cap allowed at the room's current RCL.
    //
    // CHECKERBOARD ALGORITHM
    // ----------------------
    // We scan a grid of tiles within extensionPlacementRadius of the spawn.
    // A tile is an extension candidate if (x + y) % 2 === 0. This produces
    // the checkerboard pattern - every other tile in both directions.
    //
    // Why checkerboard?
    //   Extensions need to be reachable by haulers. If extensions were placed
    //   on every tile, creeps would have no path through them. The alternating
    //   pattern leaves road tiles between every extension so traffic keeps
    //   flowing. It also looks tidy which matters more than you'd think when
    //   you're staring at your base for hours.
    //
    // PLACEMENT GUARDS
    // ----------------
    // Before placing we check:
    //   1. Already have enough extensions for this RCL? stop entirely.
    //   2. Tile is walkable terrain (not a wall)?
    //   3. No existing structure on this tile?
    //   4. No existing construction site on this tile?
    //   5. Not the spawn tile itself?
    //
    // We count both built extensions AND extension construction sites toward
    // the cap - same reasoning as container planning. Sites in progress count
    // as "claimed" slots so we don't overshoot the cap while building.
    // -------------------------------------------------------------------------
    planExtensions(room) {
        if (!room.controller) {
            console.log('[autoPlanner] Extension planning skipped - No controller in room.');
            return;
        }

        const rcl = room.controller.level;
        const cap = CONFIG.autoPlanner.extensionCaps[rcl] || 0;

        if (cap === 0) {
            console.log(`[autoPlanner] Extension planning skipped - Cap is missing or 0 for RCL ${rcl}.`);
            return;
        }

        // Count built extensions
        const builtCount = room.find(FIND_MY_STRUCTURES, {
            filter: s => s.structureType === STRUCTURE_EXTENSION
        }).length;

        // Count extension construction sites already placed
        const siteCount = room.find(FIND_CONSTRUCTION_SITES, {
            filter: s => s.structureType === STRUCTURE_EXTENSION
        }).length;

        const totalPlanned = builtCount + siteCount;

        if (totalPlanned >= cap) {
            console.log('[autoPlanner] Extension planning skipped - Already at cap.');
            return;
        }

        // How many more do we need to plac?
        let remaining = cap - totalPlanned;

        const spawn = Object.values(Game.spawns)[0];
        if (!spawn) {
            console.log('[autoPlanner] Extension planning skipped - There is no spawn in this room.');
            return;
        }

        const terrain = room.getTerrain();
        const radius = CONFIG.autoPlanner.extensionPlacementRadius;

        // Scan the grid around spawn
        for (let dx = -radius; dx <= radius && remaining > 0; dx++) {
            for (let dy = -radius; dy <= radius && remaining > 0; dy++) {
                const x = spawn.pos.x + dx;
                const y = spawn.pos.y + dy;

                // Stay within room bounds
                if (x < 1 || x > 48 || y < 1 || y > 48) continue;

                // Checkerboard pattern — extensions on even sum tiles only
                if ((x + y) % 2 !== 0) continue;

                // Skip the spawn tile itself
                if (dx === 0 && dy === 0) continue;

                // Skip wall terrain
                if (terrain.get(x, y) === TERRAIN_MASK_WALL) continue;

                // Skip occupied tiles
                const structures = room.lookForAt(LOOK_STRUCTURES, x, y);
                if (structures.length > 0) continue;

                const sites = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);
                if (sites.length > 0) continue;

                // Valid tile — place an extension site
                const result = room.createConstructionSite(x, y, STRUCTURE_EXTENSION);

                if (result === OK) {
                    console.log(`[autoPlanner] Placed extension site at (${x}, ${y})`);
                    remaining--;
                } else if (result === ERR_FULL) {
                    // Hit the room construction site cap (100 max) — stop for this scan
                    console.log(`[autoPlanner] Construction site cap reached — will continue next scan`);
                    return;
                } else {
                    console.log(`[autoPlanner] Failed to place extension at (${x}, ${y}) — error: ${result}`);
                }
            }
        }

        console.log(`[autoPlanner] Extension planning complete for radius ${radius}`);
    },

    // -------------------------------------------------------------------------
    // planExtensionRoads(room)
    // -------------------------------------------------------------------------
    // Places roads on the altrenating tiles of the checkerboard - the tiles
    // where (x + y) % 2 !== 0 within extensionRoadRadius of the spawn.
    //
    // These roads serve two purposes:
    //   1. Haulers traveling to fill extensions don't generate fatigue on roads
    //      so they move at full speed despite carrying energy
    //   2. The visual grid makes it easy to see your base layout at a glance
    //
    // We use a slightly smaller radius than extensions (extensionRoadRadius)
    // so roads don't sprawl beyond the extension cluster. A road with no
    // extension nearby is just wasted construction time and repair attention.
    //
    // Roads on swamp tiles are especially valuable - swamp normally costs
    // 5x fatigue but a road on swamp costs only 1x. If any of your
    // extension area is swamp, roads there pay for themselves quickly.
    // -------------------------------------------------------------------------
    planExtensionRoads(room) {
        const spawn = Object.values(Game.spawns)[0];
        if (!spawn) return;

        const terrain = room.getTerrain();
        const radius = CONFIG.autoPlanner.extensionRoadRadius;

        for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
                const x = spawn.pos.x + dx;
                const y = spawn.pos.y + dy;

                if (x < 1 || x > 48 || y < 1 || y > 48) continue;

                // Road tiles are the alternating tiles - odd sum coordinates
                if ((dx + dy) % 2 === 0) continue;

                // Skip wall terrain - can't build roads on walls
                if (terrain.get(x, y) === TERRAIN_MASK_WALL) continue;

                // Skip tiles that already have a road or construction site
                const structures = room.lookForAt(LOOK_STRUCTURES, x, y);
                const hasRoad = structures.some(s => s.structureType === STRUCTURE_ROAD);
                if (hasRoad) continue;

                const sites = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);
                if (sites.length > 0) continue;

                const result = room.createConstructionSite(x, y, STRUCTURE_ROAD);

                if (result === ERR_FULL) {
                    console.log('[autoPlanner] Construction site cap reached - will continue next scan');
                    return;
                }

                // We don't log individual road placements - there can be many
                // and it would flood the console. We log a summary instead.
            }
        }

        console.log(`[autoPlanner] Road planning complete for radius ${radius}`);
    },

    // -------------------------------------------------------------------------
    // findBestContainerpos(centerPos, room)
    // -------------------------------------------------------------------------
    // Finds the best available tile adjacent to a given position to place
    // a container construction site.
    //
    // "Best" is defined as:
    //   - Within range 1 of centerPos (directly adjacent)
    //   - Terrain is not a wall (walkable)
    //   - No existing structure on the tile
    //   - No existing construction site on the tile
    //
    // We check all 8 surrounding tiles and return the first valid one.
    // A more sophisticted planner would score positions by path distance
    // to spawn - we keep it simple for now and revisit in Phase 6.
    //
    // room.getTerrain() returns a RoomTerrain object. Calling .get(x, y)
    // returns a bitmask - TERRAIN_MASK_WALL means unwalkable.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    // -------------------------------------------------------------------------
    findBestContainerPos(centerPos, room) {
        const terrain = room.getTerrain();

        // Check all 8 tiles surrounding the center position
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                // Skip the center tile itself
                if (dx === 0 && dy === 0) continue;

                const x = centerPos.x + dx;
                const y = centerPos.y + dy;

                // Skip tiles outside room bounds (rooms are 50x50, edges are walls)
                if (x < 1 || x > 48 || y < 1 || y > 48) continue;

                // Skip wall terrain — containers can't be placed on walls
                if (terrain.get(x, y) === TERRAIN_MASK_WALL) continue;

                // Skip tiles that already have a structure on them
                const structures = room.lookForAt(LOOK_STRUCTURES, x, y);
                if (structures.length > 0) continue;

                // Skip tiles that already have a construction site on them
                const sites = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);
                if (sites.length > 0) continue;

                // Valid position found
                return { x, y };
            }
        }

        // No valid adjacent tile found
        return null;
    },
};

module.exports = autoPlanner;