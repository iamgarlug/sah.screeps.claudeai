// #############################################################################
// # My comments
// #############################################################################
// - Move to Roles folder.
// - Create parent role function.
// - Determine best position to wait at.
// - Determine build target once instead of every tick. Check every tick if it still needs to be built.
// - make doing the creep.say configureable. Avoid the string concatenation when saying is turned off.
// - setting state to harvesting in default action may cause thrashing if the creep returns to the unknown state.
// - the default state of upgrading is called building which is confusing. This is an opportunity for composition?
// #############################################################################

// =============================================================================
// role.builder.js
// =============================================================================
// Controls the behavior of builder creeps.
//
// A builder's job is maintaining and expanding the colony's infrastructure:
//   Collect energy > build construction sites > repair damaged structures
//
// STATE MACHINE
// -------------
// Builders have three states instead of two:
//
//   'harvesting'   - Collect energy from a source until full
//   'building'     - Work through construction sites until energy is gone
//   'repairing'    - Repair damaged structures until energy is gone
//
// PRIORITY ORDER
// --------------
// When a builder has energy, it always checks for construction sites first.
// Repair is the fallback - if nothing needs building, find something to fix.
// If neither exists, the builder falls back to upgrading the controller so
// it is never standing idle with a full load of energy.
//
// This priority order reflects the game reality: new structures (especially
// extensions) compound your capabilities faster than keeping existing ones
// at 100% health.
//
// PHASE 8 CHANGES
//   - harvest() now checks storage as a fallback energy source
//   - Withdrawal priority: nearby container > storage > raw source
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const roleBuilder = {

    // -------------------------------------------------------------------------
    // run(creep)
    // -------------------------------------------------------------------------
    // Called every tick for each builder creep from main.js.
    //
    // Note the state transition logic here is slightly more involved than
    // harvester/upgrader because we have three states and need to decide
    // WHICH work state to enter when coming out of harvesting.
    // -------------------------------------------------------------------------
    run(creep) {

        // --- State transition checks -----------------------------------------

        // Empty while working - go refill regardless of which work state we're in
        if (creep.memory.state !== 'harvesting' && creep.store.getUsedCapacity() === 0) {
            creep.memory.state = 'harvesting';
            creep.say('⛏ harvest');
        }

        // Full while harvesting - decide what work to do next
        if (creep.memory.state === 'harvesting' && creep.store.getFreeCapacity() === 0) {
            const nextState = this.decideWorkState(creep);
            creep.memory.state = nextState;

            // Show the player what the builder decided to do
            const emoji = nextState === 'building' ? '🔨 build' : '🔧 repair';
            creep.say(emoji);
        }

        // --- Action delegation -----------------------------------------------

        switch (creep.memory.state) {
            case 'harvesting':
                this.harvest(creep);
                break;
            case 'building':
                this.build(creep);
                break;
            case 'repairing':
                this.repair(creep);
                break;
            default:
                // Catch-all safety net - should never happen but easy to debug if it does
                console.log(`WARNING: Builder ${creep.name} has unknown state "${creep.memory.state}"`);
                creep.memory.state = 'harvesting';
        }
    },

    // -------------------------------------------------------------------------
    // decideWorkState(creep)
    // -------------------------------------------------------------------------
    // Called when a builder finishes harvesting and needs to decide what to
    // do with its energy. Returns the name of the state to transition into.
    //
    // This logic is extracted into its own method for two reasons:
    //   1. It keeps run() readable - the transition block stays concise
    //   2. The decision logic is easy to find, read, and modify on its own
    //
    // Priority: building > repairing > upgrading (fallback handled in upgrade())
    // -------------------------------------------------------------------------
    decideWorkState(creep) {
        const hasConstructionSites = creep.room.find(FIND_CONSTRUCTION_SITES).length > 0;

        if (hasConstructionSites) return 'building';

        const hasRepairTargets = common.findRepairTargets(creep.room).length > 0;

        if (hasRepairTargets) return 'repairing';

        // Nothing to build or repair - we'll handle the fallback in build()
        // by defaulting to controller upgrade. We return 'building' here so
        // the creep enters a valid state; build() handles the empty site case.
        return 'building';
    },

    // -------------------------------------------------------------------------
    // harvest(creep)
    // -------------------------------------------------------------------------
    // Same pattern as harvester and upgrader - find nearest active source
    // and move to it.
    //
    // PHASE 8 CHANGES:
    // CHANGED: Storage added as Priority 2 between nearby container and
    // raw source harvesting.
    //
    // Withdrawal priority:
    //   1. Nearby container - fastest, already close to work site
    //   2. Storage          - reliable buffer, avoids source congestion
    //   3. Raw source       - fallback when nothing else available
    //
    // Unlock upgraders, builders check for ANY nearby container rather than
    // speciically the controller container - builders move around the room
    // constantly so the closest container changes depending on where they
    // are working. We use a generous range of 5 so builders grab from a
    // container near ther current construction site hwn possible rather
    // that trekking across the room to storage unnecessarily.
    //
    // builderWithdrawAmount respected - builders take a full load from
    // storage since they move constantly and need enough energy to work
    // for several ticks before returning.
    // -------------------------------------------------------------------------
    harvest(creep) {
        // --- Priority 1: Nearby container ------------------------------------
        const nearbyContainer = creep.pos.findInRange(FIND_STRUCTURES, 5, {
            filter: s =>
                s.structureType === STRUCTURE_CONTAINER &&
                s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
        })[0];

        if (nearbyContainer) {
            if (creep.withdraw(nearbyContainer, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                common.moveTo(creep, nearbyContainer, '$00ff00');
            }
            return;
        }

        // --- Priority 2: Storage ---------------------------------------------
        const storage = creep.room.storage;

        if (storage) {
            const storageEnergy = storage.store.getUsedCapacity(RESOURCE_ENERGY);
            const safeToWithdraw = storageEnergy - CONFIG.storage.minimumReserve;

            if (safeToWithdraw >= CONFIG.storage.builderWithdrawAmount) {
                if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    common.moveTo(creep, storage, '#00ff00');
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
            common.moveTo(creep, source, '#00ff00');
        }
    },

    // -------------------------------------------------------------------------
    // build(creep)
    // -------------------------------------------------------------------------
    // Finds the nearest construction site and works on it.
    //
    // If no construction sites exist (they finished while this creep was
    // already in 'building' state), we fall back to upgrading the controller
    // rather than standing idle. The creep will naturally re-evaluate on its
    // next harvest cycle via decideWorkState().
    //
    // Why findClosestByPath instead of findClosestByRange?
    //   Range is straight-line distance. Path is actual walkable distance.
    //   A site that's close in range might be behind a wall or across a room.
    //   Path gives us the genuinely closest site the creep can actually reach.
    // -------------------------------------------------------------------------
    build(creep) {
        const site = creep.pos.findClosestByPath(FIND_CONSTRUCTION_SITES);

        if (!site) {
            // Nothing left to build - pitch in on controller upgrade
            this.upgradeAsDefault(creep);
            return;
        }

        if (creep.build(site) === ERR_NOT_IN_RANGE) {
            // creep.moveTo(site, {
            //     visualizePathStyle: { stroke: '#00ff00' }
            // });
            // Phase 3 changed to common function
            common.moveTo(creep, site, '#00ff00');
        }
    },

    // -------------------------------------------------------------------------
    // repair(creep)
    // -------------------------------------------------------------------------
    // Finds the most damaged qualifying structure and repairs it.
    //
    // We sort repair targets by health ratio ascending) so the most damaged
    // structure gets priority. A road at 10% health gets fixed before one
    // at 75% health.
    //
    // common.findRepairTargets() applies our config thresholds so we only
    // get structures that actually need attention - not fully healthy ones.
    // -------------------------------------------------------------------------
    repair(creep) {
        const targets = common.findRepairTargets(creep.room);

        if (targets.length === 0) {
            // Repair targets all healed up - pitch in on controller upgrade
            this.upgradeAsDefault(creep);
            return;
        }

        // Sort by health ratio ascending - most damaged first
        const target = targets.sort(
            (a, b) => (a.hits / a.hitsMax) - (b.hits / b.hitsMax)
        )[0];

        if (creep.repair(target) === ERR_NOT_IN_RANGE) {
            // creep.moveTo(target, {
            //     visualizePathStyle: { stroke: '#00ff00' }
            // });
            // Phase 3 changed to common function
            common.moveTo(creep, target, '#00ff00');
        }
    },

    // -------------------------------------------------------------------------
    // upgradeAsDefault(creep)
    // -------------------------------------------------------------------------
    // Fallback behavior when a builder has energy but nothing to build or
    // repair. Contributes to controller upgrades rather than standing idle.
    //
    // Extracted into its own method because both build() and repair() use it
    // as a fallback - single definition, two call sites.
    // -------------------------------------------------------------------------
    upgradeAsDefault(creep) {
        if (!creep.room.controller) return;

        //creep.say('⚡ upgrade');

        if (creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
            // creep.moveTo(creep.room.controller, {
            //     visualizePathStyle: { stroke: '#00ff00' }
            // });
            // Phase 3 changed to common function
            common.moveTo(creep, creep.room.controller, '#00ff00');
        }
    },
};

module.exports = roleBuilder;
