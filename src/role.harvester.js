// #############################################################################
// # My comments
// #############################################################################
//   - Move to Roles folder.
//   - Create parent role function.
//   - A non-dry source is not enough. It must have enough energy to fulling
//     harvest.
//   - string comparison is probably slower than number comparison.
//   - creep.say should be configurable to save CPU.
//   - the second if statement in the FSM should be else if
//   - having an if statement to determine action based on state is probably
//     unnecessary.
//     - Can a delegate be put into memory?
//     - state transition updates the delegate.
//   - Is it faster/possible (e.g. blocking creeps) to calculate destination
//     path? 
//   - if ! is usually more confusing. Is reversing logic the same speed?
//   - when already in stationary mode the containerId is in memory. try to get
//     the game object instead of doing a findContainerNearSource
//   - getClaimedSourceIds needs to be limited to the current room
//   - stationary should split into moving and harvesting to avoid position
//     check when harvesting
//   - The answer to the Phase 7 additional question (0050a.md) indicated adding
//     emergency override to the harvester. This as a code smell as it
//       1) requires all harvesters to do a string comparison on every tick
//       2) is a specialization that is not used by the typical harvester.
//     Therefore, the emergency bootstrap harvester should have its own module
//     and share/ignore whatever code it needs.
//   - The addition of an "emergency override" indicates behavior should be
//     injected into this module rather than includesd.
// #############################################################################

// =============================================================================
// role.harvester.js
// =============================================================================
// Controls the behavior of harvester creeps.
//
// A harvester's job is the lifeblood of the colony:
//   Collect energy from a source → deliver it to spawn/extensions
//
// STATE MACHINE
// -------------
// Rather than checking conditions every tick and potentially flip-flopping
// between behaviors, we use a simple two-state machine stored in creep memory:
//
//   'harvesting' → Move to an energy source and harvest until full
//   'delivering' → Move to spawn/extensions and transfer until empty
//
// The key rule: state only changes at the BOUNDARIES (full / empty).
// A creep that is harvesting will KEEP harvesting until it is completely full,
// even if it already has some energy. This prevents the "one step forward,
// one step back" thrashing you get without a state machine.
//
// You saw a version of this pattern in the Screeps tutorial — we're just
// making it explicit and naming it properly.
//
// PHASE 5 CHANGES:
//   - Harvesters now use a stationary pattern once a container is nearby
//   - New 'stationary' state added - harvester stays at source permanently
//   - Falls back to original roaming behavior if no container exists yet
//   - deliver() unchanged - still used when no container is present
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const roleHarvester = {

    // -------------------------------------------------------------------------
    // run(creep)
    // -------------------------------------------------------------------------
    // Called every tick for each harvester creep from main.js.
    // Reads the creep's current state and delegates to the appropriate method.
    //
    // PHASE 5 CHANGES:
    // CHANGED: Before running the normal state machine we check whether a
    // stationary workflow is available. If a container exists near a source,
    // the harvester switches into 'stationary' mode and never leaves.
    //
    // Once a creep enters stationary mode we store the source and container
    // IDs in its memory so it never has to search for them again. Lookups
    // from memory by ID are significantly cheaper than room.find() calls
    // because they skip the search entirely.
    //
    // Why check every tick instead of just once?
    //   Containers can be destroyed. If the container disappears the creep
    //   needs to detect that and fall back to roaming mode. Checking each
    //   tick catches that case cleanly.
    //
    // PHASE 7 CHANGES:
    // Added emergency override.
    // Moved default behavior into runRoaming(creep)
    // -------------------------------------------------------------------------
    run(creep) {

        // --- Emergency override ----------------------------------------------
        // Emergency harvesters must rove and deliver directly to spawn -
        // they cannot rely on stationary mode because haulers are likely dead
        // during a bootstrap scenario. An emergency creep sitting on a container
        // with no hauler to collect from it does nothing to fix the deadlock.
        //
        // We detect emergency creeps by their name prefix. Once population
        // normalizes and this creep eventually dies, a regular harvester
        // replaces it and stationary mode resumes normally.
        if (creep.name.startsWith(CONFIG.creepPrefix.emergency)) {
            this.runRoaming(creep);
            return;
        }

        // --- Stationary mode check -------------------------------------------
        // Try to lock this harvester onto a source+container pair
        if (this.tryEnterStationaryMode(creep)) {
            this.runStationary(creep);
            return;
        }
        
        // --- Roaming fallback ------------------------------------------------
        this.runRoaming(creep);
    },

    // -------------------------------------------------------------------------
    // runRoaming(creep)
    // -------------------------------------------------------------------------
    // Early game logic where the harvester needs to collect energy from a
    // source and deliver it to the spawn. This differs from mid to late game
    // harvester behavior where the harvester sits on top of a container and
    // drops excess collected energy into it. The energy in the container is
    // then moved by a hauler to spawn, extensions, storage, or other
    // containers.
    // -------------------------------------------------------------------------
    runRoaming(creep) {
        // // --- State transition checks -----------------------------------------
        // // Check boundary conditions and flip state when appropriate.
        // // These checks happen BEFORE the action so the creep immediately
        // // starts doing the right thing on the same tick as the transition.
        // --- Roaming state machine (fallback) --------------------------------
        // No container available - use the original Phase 1-4 behavior

        // If we're harvesting but now completely full — switch to delivering
        if (creep.memory.state === 'harvesting' && creep.store.getFreeCapacity() === 0) {
            creep.memory.state = 'delivering';
            creep.say('🚚 deliver');  // Visual indicator in the game world
        }

        // If we're delivering but now completely empty — switch to harvesting
        if (creep.memory.state === 'delivering' && creep.store.getUsedCapacity() === 0) {
            creep.memory.state = 'harvesting';
            creep.say('⛏ harvest');
        }

        // --- Action delegation -----------------------------------------------
        // Now that state is up to date, do the action for the current state.

        if (creep.memory.state === 'harvesting') {
            this.harvest(creep);
        } else {
            this.deliver(creep);
        }
    },

    // -------------------------------------------------------------------------
    // tryEnterStationaryMode(creep)
    // -------------------------------------------------------------------------
    // Attempts to assign this harvester to a source that has a container.
    // Returns true if stationary mode is active, false if roaming fallback
    // should be used instead.
    //
    // Assignment logic:
    //   1. If the creep already has a sourceId in memory, verify that source
    //      still has a container. If yes, stay tationary. If no (container
    //      was destroyed), clear memory and fall back to roaming.
    //   2. If the creep has no sourceId yet, scan all sources in the room
    //      and claim the first one that has a container AND isn't already
    //      claimed by another harvester.
    //
    // Why track claimed sources?
    //   Two harvesters assigned to the same source will collide constantly,
    //   bocking each other and halving throughput. Distributing harvesters
    //   across sources maximizes energy production.
    // -------------------------------------------------------------------------
    tryEnterStationaryMode(creep) {

        // Already assigned — verify the container still exists
        if (creep.memory.sourceId) {
            const source = Game.getObjectById(creep.memory.sourceId);
            const container = source ? common.findContainerNearSource(source) : null;

            if (container) {
                // Everything intact — stationary mode confirmed
                creep.memory.containerId = container.id;
                return true;
            } else {
                // Container gone — clear assignment and fall back to roaming
                delete creep.memory.sourceId;
                delete creep.memory.containerId;
                return false;
            }
        }

        // Not yet assigned — find an unclaimed source with a container
        const claimedSourceIds = this.getClaimedSourceIds();
        const sources = creep.room.find(FIND_SOURCES);

        for (const source of sources) {
            // Skip sources already claimed by another harvester
            if (claimedSourceIds.includes(source.id)) continue;

            const container = common.findContainerNearSource(source);
            if (!container) continue;

            // Found an unclaimed source with a container — claim it
            creep.memory.sourceId    = source.id;
            creep.memory.containerId = container.id;
            creep.memory.state       = 'stationary';
            creep.say('📍 assigned');
            return true;
        }

        // No unclaimed source with a container found — roam
        return false;
    },

    // -------------------------------------------------------------------------
    // getClaimedSourceIds()
    // -------------------------------------------------------------------------
    // Returns an array of source IDs currently claimed by other harvesters.
    //
    // We scan Memory.creeps rather than Game.creeps so we catch sources
    // claimed by harvesters that are currently spawning and not yet alive.
    // Without this a second harvester could claim the same source during
    // the ticks the first one is still being built.
    // -------------------------------------------------------------------------
    getClaimedSourceIds() {
        return Object.values(Memory.creeps)
            .filter(mem => mem.role === 'harvester' && mem.sourceId)
            .map(mem => mem.sourceId);
    },

    // -------------------------------------------------------------------------
    // runStationary(creep)
    // -------------------------------------------------------------------------
    // Stationary harvest behavior - move to source once, stay there forever,
    // harvest every tick. Never delivers - haulers handle that.
    //
    // The creep positions itself ON the container tile if possible. Standing
    // on a container and harvesting causes energy to drop directly into it
    // without any transfer call needed. Screeps handles this automatically.
    //
    // We use Game.getObjectByid() to retrieve the source and container from
    // their cached IDs in memory. This is O(1) - no room scan needed.
    // -------------------------------------------------------------------------
    runStationary(creep) {
        const source    = Game.getObjectById(creep.memory.sourceId);
        const container = Game.getObjectById(creep.memory.containerId);

        if (!source || !container) {
            // Something disappeared mid-tick — memory will be cleared next tick
            return;
        }

        // Move onto the container tile if not already there
        if (!creep.pos.isEqualTo(container.pos)) {
            common.moveTo(creep, container, '#ffaa00');
            return;
        }

        // On the container — harvest every tick
        // Energy drops from the harvest go directly into the container below
        const result = creep.harvest(source);

        if (result === ERR_NOT_IN_RANGE) {
            // Container is adjacent to source but creep isn't quite in range
            // This shouldn't happen if container was placed correctly but
            // we handle it gracefully just in case
            common.moveTo(creep, source, '#ffaa00');
        } else if (result === ERR_NOT_ENOUGH_RESOURCES) {
            // Source is empty — wait in place, it will regenerate
            creep.say('💤 empty');
        }
    },

    // -------------------------------------------------------------------------
    // harvest(creep)
    // -------------------------------------------------------------------------
    // Finds the nearest energy source and moves toward it to harvest.
    //
    // creep.harvest() returns ERR_NOT_IN_RANGE when the creep is too far away.
    // That's not an error we need to handle — it just means we need to move.
    // moveTo() handles pathfinding automatically.
    //
    // FIND_SOURCES finds all energy sources in the room, including ones that
    // belong to other players. FIND_SOURCES_ACTIVE only returns sources that
    // currently have energy — we use that to avoid sending creeps to a dry
    // source and standing there doing nothing.
    //
    // PHASE 5 CHANGES:
    // Roaming fallback - Unchanged from Phase 4.
    // -------------------------------------------------------------------------
    harvest(creep) {
        const source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);

        if (!source) {
            // All sources are currently empty — nothing to do but wait
            creep.say('💤 waiting');
            return;
        }

        // harvest() returns ERR_NOT_IN_RANGE if we're too far — move closer
        if (creep.harvest(source) === ERR_NOT_IN_RANGE) {
            // creep.moveTo(source, {
            //     // visualizePathStyle draws the path on screen while moving.
            //     // The stroke color is just cosmetic — makes harvesters easy
            //     // to distinguish from other creep types visually.
            //     visualizePathStyle: { stroke: '#ffaa00' }
            // });
            // Phase 3 changed to common function
            common.moveTo(creep, source, '#ffaa00');
        }
    },
 
    // -------------------------------------------------------------------------
    // deliver(creep)
    // -------------------------------------------------------------------------
    // Finds the most needy structure (spawn or extension that isn't full)
    // and transfers energy to it.
    //
    // We prioritize spawn and extensions because without energy in them,
    // nothing new can be spawned. Towers and storage come later (Phase 3).
    //
    // FIND_MY_STRUCTURES only returns structures you own — not neutral or
    // enemy structures. The filter narrows it to spawn/extensions that
    // aren't already at full energy capacity.
    //
    // PHASE 5 CHANGES:
    // Roaming fallback - unchanged from Phase 4.
    // -------------------------------------------------------------------------
    deliver(creep) {
        const target = creep.pos.findClosestByPath(FIND_STRUCTURES, {
            filter: structure => (
                structure.structureType === STRUCTURE_SPAWN ||
                structure.structureType === STRUCTURE_EXTENSION ||
                structure.structureType === STRUCTURE_CONTAINER
            ) && structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0
        });

        if (!target) {
            // Spawn and all extensions are full — upgrade the controller
            // instead of standing around doing nothing with a full load.
            // This is a fallback, not the harvester's primary job.
            if (creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
                // creep.moveTo(creep.room.controller, {
                //     visualizePathStyle: { stroke: '#ffaa00' }
                // });
            // Phase 3 changed to common function
            common.moveTo(creep, creep.room.controller, '#ffaa00');
            }
            return;
        }

        if (creep.transfer(target, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
            // creep.moveTo(target, {
            //     visualizePathStyle: { stroke: '#ffaa00' }
            // });
            // Phase 3 changed to common function
            common.moveTo(creep, target, '#ffaa00');
        }
    },

};

module.exports = roleHarvester;
