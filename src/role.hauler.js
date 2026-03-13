// #############################################################################
// # My comments
// #############################################################################
//   - Move to Roles folder.
//   - Create parent role function.
//   - Determine best position to wait at (e.g. A position equidistant to spawn, containers, and controller).
//   - Determine container to withdraw from once instead of every tick.
//   - Instead of sorting containers pick the closest if it has the max carry amount.
//   - if delivering to upgraders near a controller split the transfer between all upgraders
//   - if a hauler is moving past a container with resources and it has carry space it should fill up 
// #############################################################################

// =============================================================================
// role.hauler.js
// =============================================================================
// Controls the behavior of hauler creeps.
//
// A hauler's job is energy logistics - moving energy from where it's produced
// to where it's needed:
//   Collect energy from containers near soures > deliver to spawn/extensions/tower
//
// Haulers are the key to an efficient mid-game colony. By taking over the
// delivery job from harvesters, harvesters can stay planted at the source
// and harvest nearly every tick instead of wasting ticks walking back and
// forth. The specialization dramatically increases colony throughput without
// requiring more creeps.
//
// IMPORTANT: Haulers have no WORK parts. They cannot harvest, build, or
// repair. They are pure logistics creeps - CARRY and MOVE only.
//
// STATE MACHINE
// -------------
//   'harvesting' > Find a container with energy and withdraw from it
//   'delivering' > Find the most needy structure and transfer energy to it
//
// Back to two states like the harvester - haulers have a simpler job than
// builders so they don't need a third state.
//
// DELIVERY PRIORITY ORDER
// -----------------------
//   1. Spawn and extensions - keeping these full enables new creep spawning
//   2. Tower                - keeping this full maintains room defense
//   3. Upgrader creeps      - direct transfer if upgraders are waiting
//
// We deliberately do NOT fall back to upgrading the controller directly.
// Haulers have no WORK parts - they physically cannot upgrade. If all
// delivery targets are full, the hauler simply waits. A waiting hauler
// is fine - it means your colony is healthy and well supplied.
//
// PHASE 8 CHANGES:
//   - collect() now withdraws from storage when source containers are empty
//   - deliver() now routes surplus energy to storage as Priority 4
//   - geStorage() helper added to centralize storage lookup
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const roleHauler = {

    // -------------------------------------------------------------------------
    // run(creep)
    // -------------------------------------------------------------------------
    // Same state machine pattern as every other role - check transitions
    // first, then delegate to the appropriate action method.
    // -------------------------------------------------------------------------
    run(creep) {

        // --- State transition checks -----------------------------------------

        // Full - go deliver
        if (creep.memory.state === 'harvesting' && creep.store.getFreeCapacity() === 0) {
            creep.memory.state = 'delivering';
            creep.say('🚚 deliver');
        }

        // Empty - go collect
        if (creep.memory.state === 'delivering' && creep.store.getUsedCapacity() === 0) {
            creep.memory.state = 'harvesting';
            creep.say('🔍 collect');
        }

        // --- Action delegation -----------------------------------------------

        if (creep.memory.state === 'harvesting') {
            this.collect(creep);
        } else {
            this.deliver(creep);
        }
    },

    // -------------------------------------------------------------------------
    // collect(creep)
    // -------------------------------------------------------------------------
    // Finds the container with the most energy and withdraws from it.
    //
    // Why the container with the MOST energy rather than the closest?
    //   Closest-by-path optimizes for travel time per trip.
    //   Most-energy optimizes for energy collected per trip.
    //   At this stage of the game, maximizing energy per trip matters more
    //   than minimizing travel time - a hauler that makes fewer trips carrying
    //   full loads is more efficient than one making many trips with small loads.
    //   We'll revisit this tradeoff in Phase 3 when distances get larger.
    //
    // withdraw() is the correct API for taking energy OUT of a structure.
    // harvest() only works on Source objects - not containers or storage.
    // This is a common early mistake in Screeps - worth knowing cold.
    //
    // PHASE 5A CHANGE:
    //   - Added controller container exclusion.
    //
    // PHASE 8 CHANGES:
    // CHANGED: Added storage as a fallback collection source when source
    // containers don't have enough energy to be worth collectin.
    //
    // Collection priority:
    //   1. Source containers - primary energy source, always preferred
    //   2. Storage - fallback when containers are low or empty
    //
    // Why pull from storage during collect at all?
    //   Without this, haulers idle at spawn when source containers are
    //   temporarily empty (source regenerating). If storage has energy,
    //   haulers should keep delivering rather than standing still.
    //   Storage exists precisely to cover these gaps.
    //
    // We respect CONFIG.storage.minimumReserve when withdrawing from
    // storage - never drain it below the emergenvy floor.
    // -------------------------------------------------------------------------
    collect(creep) {
        // Get the controller container ID so we can explicitly exclude it.
        // Haulers fill the controller container - they should never drain it.
        const controllerContainer = common.findContainerNearController(creep.room);
        const controllerContainerId = controllerContainer ? controllerContainer.id : null;

        // --- Priority 1: Source containers -----------------------------------
        const containers = creep.room.find(FIND_STRUCTURES, {
            filter: s =>
                s.structureType === STRUCTURE_CONTAINER &&
                s.store.getUsedCapacity(RESOURCE_ENERGY) >= CONFIG.hauler.minPickupAmount &&
                s.id != controllerContainerId // Never collect from the controller container
        });

        // Sort containers y energy descending - most loaded first
        if (containers.length > 0) {
            const target = containers.sort(
                (a, b) => b.store.getUsedCapacity(RESOURCE_ENERGY) -
                          a.store.getUsedCapacity(RESOURCE_ENERGY)
            )[0];
    
            // withdraw() returns ERR_NOT_IN_RANGE if too far - move closer
            if (creep.withdraw(target, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, target, '#ffff00');
            }
        }

        // --- Priority 2: Storage ---------------------------------------------
        const storage = this.getStorage(creep.room);

        if (storage) {
            const storageEnergy = storage.store.getUsedCapacity(RESOURCE_ENERGY);
            const safeToWithdraw = storageEnergy - CONFIG.storage.minimumReserve;

            if (safeToWithdraw >= CONFIG.hauler.minPickupAmount) {
                if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    common.moveTo(creep, storage, '#ffff00');
                }
                return;
            }
        }

        // --- Nothing available -----------------------------------------------
        // Both source containers and storage are empty or at reserve floor.
        // Park near spawn and wait - the colony is in an energy drought.
        const spawn = Object.values(Game.spawns)[0];
        if (spawn && !creep.pos.inRangeTo(spawn, 3)) {
            common.moveTo(creep, spawn, '#ffff00');
        }
        // creep.say('💤 waiting');
        return;
    },

    // -------------------------------------------------------------------------
    // deliver(creep)
    // -------------------------------------------------------------------------
    // Finds the highest priority delivery target and transfers energy to it.
    //
    // Priority is enforced by checking each target type in order and returning
    // immediately when one is found. Spawn/extensions always win over towers,
    // towers always win over direct creep transfers.
    //
    // Why transfer directly to upgrader creeps as a last resort?
    //   If spawn and tower are full but upgraders are sitting empty waiting
    //   for energy, the hauler can skip the middleman and hand energy directly
    //   to an upgrader. Creep-to-creep transfers are valid Screeps API calls
    //   and can meaningfully reduce the ticks an upgrader spends idle.
    //   This is an optimization - not critical, but elegant when it fires.
    //
    // PHASE 5a CHANGE:
    //   - Added controller controller at priority 3
    //   - Removed filling upgraders
    //
    // PHASE 8 CHANGES:
    // CHANGED: Added storage as Priority 4 for surplus energy delivery.
    //   1. Spawn and extensions - spawning capability always first
    //   2. Controller container - keep upgraders working
    //   3. Tower                - maintain defense
    //   4. Storage              - absorb surplus energy
    //   NOTE: I switched controller container and tower because I wanted more
    //   focus on defense.
    //
    // Storage only receives energy when all higher priority targets are
    // satisfied. It is a buffer, not a destination.
    //
    // surplusThreshold check before delivering to storage - don't make
    // a trip to storage for a trivially small amount of energy. The hauler
    // should be carrying a meaningful load before routing to storage.
    // -------------------------------------------------------------------------
    deliver(creep) {

        // --- Priority 1: Spawn and extensions --------------------------------
        const spawnTarget = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
            filter: s => (
                s.structureType === STRUCTURE_SPAWN ||
                s.structureType === STRUCTURE_EXTENSION
            ) && s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
        });

        if (spawnTarget) {
            if (creep.transfer(spawnTarget, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, spawnTarget, '#ffff00');
            }
            return;
        }

        // --- Priority 2: Tower -----------------------------------------------
        const tower = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
            filter: s =>
                s.structureType === STRUCTURE_TOWER &&
                s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
        });

        if (tower) {
            if (creep.transfer(tower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, tower, '#ffff00');
            }
            return;
        }

        // --- Priority 3: Controller container --------------------------------
        // Fill the controller container so upgraders never run dry.
        // More efficient than transferring directly to upgrader creeps because
        // the container acts as a buffer — haulers fill it in bulk and upgraders
        // withdraw on their own schedule without any coordination needed.
        const controllerContainer = common.findContainerNearController(creep.room);

        if (controllerContainer && controllerContainer.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.transfer(controllerContainer, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, controllerContainer, '#ffff00');
            }
            return;
        }

        // --- Priority 4: Storage ---------------------------------------------
        const storage = this.getStorage(creep.room);
        const energyCarrying = creep.store.getUsedCapacity(RESOURCE_ENERGY);
        
        if (storage &&
            storage.store.getFreeCapacity(RESOURCE_ENERGY) > 0 &&
            energyCarrying >= CONFIG.storage.surplusThreshold) {
            if (creep.transfer(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, storage, '#ffff00');
            }
            return;
        }

        // --- All targets full ------------------------------------------------
        // Nothing needs energy right now. Park near spawn and wait.
        // Haulers don't have a fallback job - a full colony is a good problem.
        const spawn = Object.values(Game.spawns)[0];
        if (spawn && !creep.pos.inRangeTo(spawn, 3)) {
            common.moveTo(creep, spawn, '#ffff00');
        }
        creep.say('✅ full');
    },

    // -------------------------------------------------------------------------
    // getStorage(room)
    // -------------------------------------------------------------------------
    // Returns the room's torage structure or null if none exists.
    //
    // room.storage is a built-in Screeps Room property that returns the
    // storage sturcture directly without a find() call - O(1) lookup.
    // We wrap it in a helper for consistency with our other finder methods
    // and to handle the null case explicitly.
    // -------------------------------------------------------------------------
    getStorage(room) {
        return room.storage || null;
    },
};

module.exports = roleHauler;