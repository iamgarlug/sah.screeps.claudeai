// #############################################################################
// My comments
// #############################################################################
// - Converting hash map to array seems expensive. Either do it once or not at all.
// - Garbage collection most likely does not need to be done every tick.
//   - Creeps could be spawned in "generations", and then the entire generation is cleaned together.
// - I think GC is important enough to have its own file.
// - had to change name from utils.js to common.js because 'npx grunt' was not pushing the file.
// #############################################################################

// =============================================================================
// common.js
// =============================================================================
// Shared helper functions used across the bot.
//
// The rule for what belongs here: if more than one module needs to do the
// same thing, it lives here instead of being duplicated. Duplication is how
// bugs get introduced — you fix something in one place and forget the other.
//
// PHASE 2 CHANGES:
//   - Added findRepairTargets() to centralize repair target logic
//
// PHASE 3 CHANGES:
//   - Added getScaledBody() to build dynamic creep bodies based on available
//     energy
//   - Added reusePath option to all moveTo calls via a new moveTo wrapper
//
// PHASE 4 CHANGES:
// Unchanged from Phase 3.
// PHASE 5 CHANGES:
//   - Added findContainerNearSource() helper
//   - Added findContainerNearController() helper
//   - All other methods unchanged
// =============================================================================

const CONFIG = require('config');

const common = {

    // -------------------------------------------------------------------------
    // getCreepsByRole(role)
    // -------------------------------------------------------------------------
    // Returns an array of all living creeps that have the given role stored
    // in their memory.
    //
    // Game.creeps is an object (hash map), not an array — so we can't call
    // .filter() on it directly. Object.values() converts it to an array first.
    //
    // Usage:  const harvesters = common.getCreepsByRole('harvester');
    //         console.log(harvesters.length);
    //
    // PHASE 2 CHANGES:
    // Unchanged from Phase 1.
    //
    // PHASE 3 CHANGES:
    // Unchanged from Phase 2.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    // -------------------------------------------------------------------------
    getCreepsByRole(role) {
        return Object.values(Game.creeps).filter(
            creep => creep.memory.role === role
        );
    },

    // -------------------------------------------------------------------------
    // cleanDeadCreepMemory()
    // -------------------------------------------------------------------------
    // Screeps does NOT automatically clean up Memory when a creep dies.
    // Every creep's data stays in Memory.creeps forever unless we delete it.
    //
    // Left unchecked, this becomes a slow memory leak that wastes your CPU
    // budget on data about creeps that no longer exist.
    //
    // This function should be called once per tick at the top of the game loop.
    //
    // How it works:
    //   Memory.creeps holds entries keyed by creep name.
    //   Game.creeps only contains LIVING creeps.
    //   If a name exists in Memory but not in Game.creeps, the creep is dead.
    //
    // PHASE 2 CHANGES:
    // Unchanged from Phase 1.
    //
    // PHASE 3 CHANGES:
    // Unchanged from Phase 2.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    // -------------------------------------------------------------------------
    cleanDeadCreepMemory() {
        for (const name in Memory.creeps) {
            if (!Game.creeps[name]) {
                delete Memory.creeps[name];
            }
        }
    },

    // -------------------------------------------------------------------------
    // findRepairTargets(room)
    // -------------------------------------------------------------------------
    // Returns an array of structures in the given room that need repair,
    // filtered by the thresholds defined in config.js.
    //
    // Why does this live in common.js instead of role.builder.js?
    //   Both spawnManager.js (to decide WHETHER to spawn a builder) and
    //   role.builder.js (to decide WHAT to repair) need this same list.
    //   Centralizing it means both are always working from identical criteria
    //   and we only maintain the logic in one place.
    //
    // How the threshold check works:
    //   structure.hits      - current hit points
    //   structure.hitsMax   - maximum possible hit points
    //   hits / hitsMax      - health as a ratio between 0.0 and 1.0
    //   If that ratio is below the configured threshold, it needs repair.
    //
    // PHASE 3 CHANGES:
    // Unchanged from Phase 2.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    // -------------------------------------------------------------------------
    findRepairTargets(room) {
        return room.find(FIND_STRUCTURES, {
            filter: structure => {
                // Only repair structures that can actually take damage
                // Some structures (like controllers) have no hitsMax
                if (!structure.hitsMax) return false;

                const healthRatio = structure.hits / structure.hitsMax;

                // Look up the threshold for this specific structure type,
                // falling back to the default if no specific rule exists
                switch (structure.structureType) {
                    case STRUCTURE_ROAD:
                        return healthRatio < CONFIG.repair.road;
                    case STRUCTURE_WALL:
                    case STRUCTURE_RAMPART:
                        return healthRatio < CONFIG.repair.wall;
                    default:
                        return healthRatio < CONFIG.repair.default;
                }
            }
        });
    },

    flattenDeep(arr) {
        return arr.reduce((accumulator, currentValue) => {
            return accumulator.concat(Array.isArray(currentValue) ? 
                common.flattenDeep(currentValue) : // Recursively call if it's an array
                currentValue
            );
        }, []);
    },

    // -------------------------------------------------------------------------
    // getScaledBody(role, availableEnergy)
    // -------------------------------------------------------------------------
    // Builds the largest affordable body for a given role without exceeding
    // availableEnergy, using the repeating unit pattern defined in config.js.
    //
    // How it works:
    //   1. Look up the unit, unitCost, and maxUnits for the role
    //   2. Divide availableEnergy by unitCost and floor it - that's how many
    //      units we can afford.
    //   3. Cap that number at maxUnits so we don't build absurdly large creeps
    //   4. If we can't even afford one unit, fall back to the basic body
    //      defined in CONFIG.bodies - a cheap creep is better than no creep
    //   5. Use Array.from() with a fill to repeat the unit the right number
    //      of times and flatten it into a single parts array
    //
    // Example at 550 energy with harvester unit cost 200:
    //   Math.floor(550 / 200) = 2 units affordable
    //   2 < maxUnits(5) so we use 2
    //   Result: [WORK, CARRY, MOVE, WORK, CARRY, MOVE]
    //
    // Example at 150 energy (spawn just started, nearly empty):
    //   Math.floor(150 / 200) = 0 units affordable
    //   Falls back to CONFIG.bodies.harvester = [WORK, CARRY, MOVE]
    //   Spawn will wait for enough energy before this fallback is attempted
    //   but the safety net is there regardless.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    // -------------------------------------------------------------------------
    getScaledBody(role, availableEnergy) {
        const scaling = CONFIG.bodyScaling[role];

        // If no scaling config exists for this role, use the basic body
        if (!scaling) {
            return CONFIG.bodies[role];
        }

        const { unit, unitCost, maxUnits } = scaling;

        // How many units can we afford, capped at the configured maximum?
        const affordableUnits = Math.floor(availableEnergy / unitCost);
        const units = Math.min(affordableUnits, maxUnits);

        // Can't afford even one unit — fall back to the basic body
        if (units === 0) {
            const body = CONFIG.bodies[role];
            console.log(`fall back to: ${JSON.stringify(body)}`)
            return body;
        }

        let scaledBody = Array();
        for (let i = 0; i < units; i++)
        {
            scaledBody = scaledBody.concat(unit);
        }
        return scaledBody;
    },

    // -------------------------------------------------------------------------
    // moveTo(creep, target, color)
    // -------------------------------------------------------------------------
    // A thin wrapper around the native creep.moveTo() that applies two
    // performance improvements consistently across all role modules:
    //
    // reusePath: 5
    //   Screeps recalculates the full path every single tick by default.
    //   reusePath tells it to reuse the cached path for up to N ticks before
    //   recalculating. A value of 5 means pathfinding runs every 5 ticks
    //   instead of every tick - roughly an 80% reduction in pathfinding CPU.
    //   The tradeoff is very slight positional lag when obstacles appear, but
    //   at our scale that's never a real problem.
    //
    // visualizePathStyle
    //   Centralizing path visualization here means we just pass a color string
    //   instead of repeating the options object in every role module.
    //   Role files become cleaner: common.moveTo(creep, target, '#ffaa00')
    //
    // Why wrap this in common.js instead of changing role files directly?
    //   Every role calls moveTo. If we ever want to change the reusePath value
    //   or add another moveTo option globally, we change it in one place here.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    // -------------------------------------------------------------------------
    moveTo(creep, target, color) {
        creep.moveTo(target, {
            reusePath: 5,
            visualizePathStyle: { stroke: color || '#ffffff' },
        });
    },

    // -------------------------------------------------------------------------
    // findContainerNearSource(source)
    // -------------------------------------------------------------------------
    // Returns the first container found within the configured range of a
    // source, or null if none exists.
    //
    // Used by two different modules:
    //   role.harvester.js - to find where to drop energy
    //   autoPlanner.js    - to check whether a container needs to be placed
    //
    // Centralizing this lookup means both modules use identical search
    // criteria. If you change the range in config.js, both automatically
    // reflect that change without hunting through multiple files.
    //
    // findInRange() searches outward from a position up to the given range.
    // It returns an array - we take index [0] since we only need one.
    // -------------------------------------------------------------------------
    findContainerNearSource(source) {
        const containers = source.pos.findInRange(FIND_STRUCTURES, CONFIG.autoPlanner.containerNearSourceRange, {
            filter: s => s.structureType === STRUCTURE_CONTAINER
        });

        return containers.length > 0 ? containers[0] : null;
    },

    // -------------------------------------------------------------------------
    // findContainerNearController(room)
    // -------------------------------------------------------------------------
    // Returns the first container found within the configured range of the
    // room controller, or null if none exists.
    //
    // Used by:
    //   role.upgrader.js  - to find where to withdraw energy from
    //   autoPlanner.js    - to check whether a container needs to be placed
    //
    // Same centralization rationale as findContainerNearSource() above.
    // We pass the whole room rather than just the controller because some
    // callers have the room object handy but not the controller directly.
    // -------------------------------------------------------------------------
    findContainerNearController(room) {
        if (!room.controller) return null;

        const containers = room.controller.pos.findInRange(FIND_STRUCTURES, CONFIG.autoPlanner.containerNearControllerRange, {
            filter: s => s.structureType === STRUCTURE_CONTAINER
        });

        return containers.length > 0 ? containers[0] : null;
    },
};

module.exports = common;