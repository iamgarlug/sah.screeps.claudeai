// #############################################################################
// # My comments
// #############################################################################
// - Move to Roles folder.
// - Create parent role function.
// - Determine best position to wait at.
// - string comparisons are typically slower than number comparisons.
// - is it faster to keep all variables local and update memory once? (vs updating memory and then reading from memory)
// - if ! is usually more confusing.
// #############################################################################

// =============================================================================
// role.upgrader.js
// =============================================================================
// Controls the behavior of upgrader creeps.
//
// An upgrader's job is the long game:
//   Collect energy from a source → upgrade the room controller
//
// Upgrading the controller is how you progress through Room Controller Levels
// (RCL). Higher RCL unlocks more structures (extensions, towers, storage etc.)
// which means better creeps and better defenses. Without upgraders consistently
// working, your colony stagnates — and at RCL 0 you eventually LOSE the room.
//
// STATE MACHINE
// -------------
// Identical pattern to role.harvester.js — two states, boundary transitions:
//
//   'harvesting' → Move to an energy source and harvest until full
//   'upgrading'  → Move to the room controller and upgrade until empty
//
// If the harvester pattern made sense to you, this one will be immediately
// familiar. That's intentional — consistent patterns make a codebase easier
// to navigate and extend.
//
// PHASE 4 CHANGES:
//   - harvest() now checks for a container near the controller first
//   - Falls back to raw source harvesting if no container is available
//   - This supports the common "upgrader container" pattern at RCL 3+
//
// PHASE 8 CHANGES:
//   - harvest() now checks storage as a fallback energy source
//   - Withdrawal priority: controller container > storage > raw source
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const roleUpgrader = {

    // -------------------------------------------------------------------------
    // run(creep)
    // -------------------------------------------------------------------------
    // Called every tick for each upgrader creep from main.js.
    // Same structure as roleHarvester.run() — check transitions, then act.
    // -------------------------------------------------------------------------
    run(creep) {

        // --- State transition checks -----------------------------------------

        // Full load — time to go upgrade
        if (creep.memory.state === 'harvesting' && creep.store.getFreeCapacity() === 0) {
            creep.memory.state = 'upgrading';
            creep.say('⚡ upgrade');
        }

        // Empty — time to go refill
        if (creep.memory.state === 'upgrading' && creep.store.getUsedCapacity() === 0) {
            creep.memory.state = 'harvesting';
            creep.say('⛏ harvest');
        }

        // --- Action delegation -----------------------------------------------

        if (creep.memory.state === 'harvesting') {
            this.harvest(creep);
        } else {
            this.upgrade(creep);
        }
    },

    // -------------------------------------------------------------------------
    // harvest(creep)
    // -------------------------------------------------------------------------
    // Identical logic to roleHarvester.harvest() — find the nearest active
    // source and move to it.
    //
    // You might be wondering: should we pull this into common.js to avoid
    // duplication? It's a fair instinct. For Phase 1 we're keeping it here
    // because the two roles may need to harvest differently in Phase 2
    // (upgraders may pull from containers instead of raw sources, for example).
    // Premature abstraction is its own kind of technical debt.
    //
    // PHASE 4 CHANGES:
    // CHANGED: Checks for a container within range 3 of the controller first.
    //
    // Why range 3 of the controller specifically?
    //   upgradeController() requires the creep to be within range 3 of the
    //   controller to work. If we place a container within that same range,
    //   the upgrader can withdraw from it WITHOUT moving - it's already in
    //   position to upgrade. This eliminates the harvesting trip entirely
    //   for upgraders once the container workflow is establised.
    //
    // If no controller container exists, fall back to finding a source
    // exactly as before - the upgrader works fine either way.
    //
    // PHASE 8 CHANGES:
    // CHANGED: Storage added as Priority 2 fallback between controller
    // container and raw source harvesting.
    //
    // Withdrawal priority:
    //   1. Controller container - already in position, fastest option.
    //   2. Storage              - large buffer, avoids competing with
    //                             haulers at source containers
    //   3. Raw source           - last resort, rquires travel to source
    //                             and back - most expensive option
    //
    // Why skip source containers for upgraders?
    //   Source containers are the hauler's collection point. An upgrader
    //   withdrawing from a source container competes directly with haulers
    //   and disrupts the energy pipeline. Storage exists specifically so
    //   upgraders don't need to visit the source side of the room.
    //
    // minimumReserve respecte - upgraers won't drain storage below the
    // emergency floor even if they're energy starved.
    // -------------------------------------------------------------------------
    harvest(creep) {

        // --- Priority 1: Controller container --------------------------------
        const controllerContainer = creep.room.controller
            ? creep.room.controller.pos.findInRange(FIND_STRUCTURES, 3, {
                filter: s =>
                    s.structureType === STRUCTURE_CONTAINER &&
                    s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
            })[0]
            : null;

        if (controllerContainer) {
            // Container found near controller - withdraw from it
            if (creep.withdraw(controllerContainer, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, controllerContainer, '#ffffff');
            }
            return;
        }

        // --- Priority 2: Storage ---------------------------------------------
        const storage = creep.room.storage;

        if (storage) {
            const storageEnergy = storage.store.getUsedCapacity(RESOURCE_ENERGY);
            const safeToWithdraw = storageEnergy - CONFIG.storage.minimumReserve;

            if (safeToWithdraw >= CONFIG.storage.upgraderWithdrawAmoun) {
                if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    common.moveTo(creep, storage, '#ffffff');
                }
                return;
            }
        }

        // --- Priority 3: Raw source ------------------------------------------
        const source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);

        if (!source) {
            creep.say('💤 waiting');
            return;
        }

        if (creep.harvest(source) === ERR_NOT_IN_RANGE) {
            common.moveTo(creep, source, '#ffffff');
        }
    },

    // -------------------------------------------------------------------------
    // upgrade(creep)
    // -------------------------------------------------------------------------
    // Moves to the room controller and upgrades it.
    //
    // creep.room.controller is always available in a room you own — no need
    // to search for it with find(). The controller is a first-class property
    // of the Room object.
    //
    // upgradeController() requires the creep to be within range 3 of the
    // controller (not adjacent like harvesting requires). The creep will
    // stop moving once it's close enough and just keep upgrading in place
    // until its energy runs out.
    //
    // WHY CHECK FOR controller EXISTENCE?
    // In the simulation room used during the tutorial, a controller always
    // exists. In the real game, neutral rooms have no controller. Checking
    // prevents a crash if this code ever runs in an unexpected room.
    // -------------------------------------------------------------------------
    upgrade(creep) {
        if (!creep.room.controller) {
            console.log(`WARNING: ${creep.name} is in a room with no controller`);
            return;
        }

        if (creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
            common.moveTo(creep, creep.room.controller, '#ffffff');
        }
    },

};

module.exports = roleUpgrader;
