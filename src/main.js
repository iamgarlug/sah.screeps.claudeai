// #############################################################################
// # My comments
// #############################################################################
// - String comparison is typically slower. Can an number be used to identify the role?
// - The game loop should be in it's own file to maintain a similar structure to GC and spawn manager.
// - Order of screep command should be prioritizale instead of ordered by creation time.
//   - This could be effected by having an overall system state (e.g. colonize, war, consolidate, repair, etc.).
// #############################################################################

// =============================================================================
// main.js
// =============================================================================
// The entry point for the entire bot. Screeps calls module.exports.loop once
// per game tick — everything starts here.
//
// This file's only job is ORCHESTRATION — calling other modules in the correct
// order. It should never contain game logic directly. If you find yourself
// writing creep behavior or spawn decisions in here, that's a signal to move
// it into its own module.
//
// Tick execution order matters:
//   1. Clean up memory first — before anything reads from it
//   2. Run spawn manager — so new creeps exist before roles try to count them
//   3. Run creep roles — give every living creep its instructions for this tick
//
// PHASE 7 CHANGES:
//   - bootstrapManager added before spawnManager
//   - chekRclMilestone() added after memory cleanup
// =============================================================================

// Pull in our modules. Screeps uses Node-style CommonJS require().
const CONFIG           = require('config');
const common           = require('common');
const spawnManager     = require('spawnManager');
const bootstrapManager = require('bootstrapManager');
const towerManager     = require('towerManager');
const roleHarvester    = require('role.harvester');
const roleUpgrader     = require('role.upgrader');
const roleBuilder      = require('role.builder');
const roleHauler       = require('role.hauler');
const autoPlanner      = require('autoPlanner');
const usageMonitor     = require('usageMonitor');

module.exports.loop = function() {

    // -------------------------------------------------------------------------
    // STEP 1 — Memory cleanup
    // -------------------------------------------------------------------------
    // Dead creeps leave stale entries in Memory. Clean those out first so
    // nothing downstream accidentally reads data about a creep that's gone.
    // -------------------------------------------------------------------------
    common.cleanDeadCreepMemory();

    // -------------------------------------------------------------------------
    // STEP 2 - RCL milestone detection
    // -------------------------------------------------------------------------
    // Runs every tick but only logs when RCL actually changes - which is
    // rare. Cheap to check, valuable when it fires.
    // -------------------------------------------------------------------------
    checkRclMilestone();

    // -------------------------------------------------------------------------
    // STEP 3 - Bootstrap manager
    // -------------------------------------------------------------------------
    // Must run BEFORE spawnManager so it can intercept deadlock conditions
    // with a guaranteed-affordable body before spawnManager attempts and
    // silently fails with an unaffordable scaled body.
    // -------------------------------------------------------------------------
    bootstrapManager.run();

    // -------------------------------------------------------------------------
    // STEP 4 — Spawn manager
    // -------------------------------------------------------------------------
    // Check population counts and queue a spawn if anything is under the
    // minimum defined in config.js. We do this before running roles so that
    // any newly spawned creep is ready to receive instructions this same tick.
    // -------------------------------------------------------------------------
    spawnManager.run();

    // -------------------------------------------------------------------------
    // STEP 5 - Tower manager
    // -------------------------------------------------------------------------
    // Run tower logic once per tick for the current room
    // -------------------------------------------------------------------------
    towerManager.run(Game.rooms[Object.keys(Game.rooms)[0]]);

    // -------------------------------------------------------------------------
    // STEP 6 - Auto Planner
    // -------------------------------------------------------------------------
    autoPlanner.run(Game.rooms[Object.keys(Game.rooms)[0]]);

    // -------------------------------------------------------------------------
    // STEP 7 - Usage Monitor
    // -------------------------------------------------------------------------
    usageMonitor.run();

    // -------------------------------------------------------------------------
    // STEP 8 — Run creep roles
    // -------------------------------------------------------------------------
    // Loop over every living creep and hand it off to the correct role module
    // based on the role stored in its memory.
    //
    // Object.values() because Game.creeps is a hash map, not an array.
    //
    // Note: if a creep has an unrecognized role (or no role at all), we log a
    // warning rather than silently doing nothing. Easier to debug that way.
    // -------------------------------------------------------------------------
    for (const creep of Object.values(Game.creeps)) {
        switch (creep.memory.role) {
            case 'harvester':
                roleHarvester.run(creep);
                break;
            case 'upgrader':
                roleUpgrader.run(creep);
                break;
            case 'builder':
                roleBuilder.run(creep);
                break;
            case 'hauler':
                roleHauler.run(creep);
                break;
            default:
                console.log(`WARNING: Creep ${creep.name} has unknown role "${creep.memory.role}"`);
        }
    }
};

// =============================================================================
// checkRclMilestone()
// =============================================================================
// Detects when the room controller levels up and logs a prominent notificatoin
// listing what new structures and features are now available.
//
// WHY A MODULE-LEVEL FUNCTION INSTEAD OF A SEPARATE FILE?
// -------------------------------------------------------
// Milestone detection is tightly coupled to main.js - it reads room state
// and triggers autoPlanner which is already wired here. It's a dozen lines
// of logic with no reusable surface. Extracting it to its own module would
// create a file that exists purely to be called from one place. That's
// over-engineering. When something grows complex enough to need its own
// module we'll extract it - for now it lives here.
//
// HOW IT WORKS
// ------------
// Memory.lastRCL stores the RCL value from the previous tick.
// If current RCL > stored RCL, the room leveled up this tick.
// We log the milestone, trigger an immediate autoPlanner rescan by
// temporarily overriding the tick check, update Memory.lastRCL, and done.
// =============================================================================
function checkRclMilestone() {
    const room = Game.rooms[Object.keys(Game.rooms)[0]];
    if (!room || !room.controller) return;

    const currentRcl = room.controller.level;
    const lastRCL    = Memory.lastRCL || 0;

    // No change - nothing to do
    if (currentRcl <= lastRCL) {
        Memory.lastRCL = currentRcl;
        return;
    }

    // RCL increased - log the milestone
    const unlocks = CONFIG.milestones[currentRcl] || ['No milestone data available'];

    console.log(
        `\n🎉 ========================================\n` +
        `   ROOM LEVELED UP TO RCL ${currentRcl}!\n` +
        `   Tick: ${Game.time}\n` +
        '   New unlocks:\n' +
        unlocks.map(u => `     • ${u}`).join('\n') +
        `\n🎉 ========================================\n`
    );

    // Trigger an immediate autoPlanner rescan so new structures get
    // planned this tick rather than waiting up to recheckInterval ticks.
    // We do this by temporarily forcing Game.time to satisfy the modulus
    // check - achieved by deleting and re-checking in autoPlanner directly.
    // The cleaner approach is a forced rescan flag in Memory.
    Memory.forceReplan = true;

    // Update stored RCL
    Memory.lastRCL = currentRcl;
}