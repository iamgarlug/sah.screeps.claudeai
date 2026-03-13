// #############################################################################
// My comments
// #############################################################################
//   - isDeadlocked is a bad name imo. It indicates a negative state. In my
//     experience indicating positive states makes logical comparisons less
//     complex i.e. what does this mean: if (state != !isDeadlocked) {...}
//   - I am not convinced this "bootstrap" is a completely valid strategy. It is
//     very similar to RCL 1. However, I do find value (why I kept it) in having
//     it as a fallback in case the population control code is changed causing a
//     deadlock. Therefore having a simple "bootstrap" is valuable even if it is
//     duplicate code.
// #############################################################################

// =============================================================================
// bootstrapManager.js
// =============================================================================
// Monitors the colony for deadlock conditions and spawns an emergency creep
// to break the deadlock when detected.
//
// WHAT IS A DEADLOCK?
// -------------------
// A deadlock occurs when:
//   1. There are no living harvesters to collect energy
//   2. The spawn doesn't have enough energy to spawn a new harvester
//
// Both conditions must be true simultaneously. Either one alone is not a
// deadlock - spawnManager handles normal low-population scenarios fine.
// Only when BOTH are true is the colony genuinely stuck with no way out
// under normal operation.
//
// HOW BOOTSTRAP BREAKS THE DEADLOCK
// ---------------------------------
// The Screeps spawn passively regenerates energy up to 300 units even when
// completely drained. Bootstrap watches for the spawn to reach the emergency
// threshold (200 energy - cost of the minimum viable creep) and fires the
// moment it's crossable.
//
// Once one emergency harvester is alive and collecting, the normal
// spawnManager takes over and rebuilds the full population naturally.
// Bootstrap's only job is getting that first creep into the world.
//
// HANDOFF to SPAWNMANAGER
// -----------------------
// Emergency creeps are spawned with role 'harvester' in their memory -
// not a special 'emergency' role. This means main.js route them through
// roleHarvester.run() automatically with zero additional wiring. They
// behave identically to normal harvesters and spawnManager counts them
// toward the harvester population target. Once population normalizes,
// bootstrap goes quiet and stays quiet.
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const bootstrapManager = {

    // -------------------------------------------------------------------------
    // run()
    // -------------------------------------------------------------------------
    // Called once per tick from main.js BEFORE spawnManager.run()/
    //
    // Why before spawnManager?
    //   If we're in a deadlock, spawnManager will find no harvesters and try
    //   to spawn one - but it uses getScaledBody() which may request a body
    //   more expensive than the available energy. It will quietly fail with
    //   ERR_NOT_ENOUGH_ENERGY every tick, making no progress.
    //   Bootstrap runs first, detects the deadlock specifically, and uses the
    //   guaranteed-affordable emergency body instead. Once bootstrap spawns
    //   a creep, spawnManager sees a harvester exists and stands down.
    // -------------------------------------------------------------------------
    run() {
        const spawn = Object.values(Game.spawns)[0];
        if (!spawn) return;

        // Don't interfere while spawn is already building something
        if (spawn.spawning) return;

        // Check for deadlock condition
        if (!this.isDeadlocked(spawn)) return;

        // Deadlock confirmed - attempt emergency spawn with cooldown
        this.attemptEmergencySpawn(spawn);
    },

    // -------------------------------------------------------------------------
    // isDeadlocked(spawn)
    // -------------------------------------------------------------------------
    // Returns true only when BOTH deadlock conditions are simultaneously met:
    //   1. No living harvesters
    //   2. Spawn emergy below the emergency threshold
    //
    // We check harvesters specifically rather than total creep count because
    // a colony with builders and upgraders but not harvesters is still
    // deadlocked - non-harvesting creeps can't fix the energy problem.
    //
    // We use Memory.creeps rather than Game.creeps for the harvester check
    // for the same reason as role.harvester.js - catches creeps that are
    // spawning but not yet alive.
    // -------------------------------------------------------------------------
    isDeadlocked(spawn) {
        const hasHarvesters = Object.values(Memory.creeps).some(
            mem => mem.role === 'harvester'
        );

        if (hasHarvesters) return false;

        const hasEnoughEnergy = spawn.store.getUsedCapacity(RESOURCE_ENERGY)
            >= CONFIG.bootstrap.energyThreshold;

        if (hasEnoughEnergy) return false;

        return true;
    },

    // -------------------------------------------------------------------------
    // attemptEmergencySpawn(spawn)
    // -------------------------------------------------------------------------
    // Attempts to spawn an emergency harvester using the minimum viable body.
    //
    // COOLDOWN LOGIC
    // --------------
    // We store the last attempt tick in Memory.bootstrapLastAttempt.
    // If fewer than cooldownTicks have passed since the last attempt we
    // skip this tick silently. This prevents console spam while waiting
    // for the spawn to accumulate enough energy to afford the emergency body.
    //
    // WHY ROLE 'harvester' NOT 'emergency'?
    // -------------------------------------
    // Routing emergency creeps through the existing harvester role means:
    //   - No new case needed in main.js switch statement
    //   - spawnManager counts them toward harvester population target
    //   - They transition to stationary mode if a source container exists
    // The 'Emergency' prefix in their name is enough to identify them -
    // their role in memory doesn't need to be different from a normal
    // harvester because functionally they ARE a normal harvester.
    // -------------------------------------------------------------------------
    attemptEmergencySpawn(spawn) {
        const lastAttempt = Memory.bootstrapLastAttempt || 0;
        const ticksSinceLastAttempt = Game.time - lastAttempt;

        if (ticksSinceLastAttempt < CONFIG.bootstrap.cooldownTicks) return;

        // Log prominently - a bootstrap event is always worth knowing about
        console.log(
            '⚠️ [bootstrapManager] DEADLOCK DETECTED at tick ${Game.time}\n' +
            '    No harvesters alive. Spawn energy: ' +
            `${spawn.store.getUsedCapacity(RESOURCE_ENERGY)}/${CONFIG.bootstrap.energyThreshold} required.\n` +
            '    Attempting emergency spawn...'
        );

        Memory.bootstrapLastAttempt = Game.time;

        const name   = `${CONFIG.creepPrefix.emergency}_${Game.time}`;
        const body   = CONFIG.bootstrap.emergencyBody;
        const result = spawn.spawnCreep(body, name, {
            memory: {
                role:  'harvester',  // Route through normal harvester logic
                state: 'harvesting', // Start harvesting immediately on birth
            }
        });

        if (result === OK) {
            console.log(
                `✅ [bootstrapManager] Emergency harvester spawned: ${name}\n` +
                `(${spawn.store.getUsedCapacity(RESOURCE_ENERGY)} available, ` +
                `${CONFIG.bootstrap.energyThreshold} needed). ` +
                `Waiting ${CONFIG.bootstrap.cooldownTicks} ticks before retry.`
            );
        } else {
            console.log(
                `❌ [bootstrapManager] Unexpected spawn error ${result}. ` +
                `Will retry in ${CONFIG.bootstrap.cooldownTicks} ticks.`
            );
        }
    },
};

module.exports = bootstrapManager;