// #############################################################################
// # My comments
// #############################################################################
// - Instead of attacking closest or repairing most damaged try sampling 37% and then targeting the first beyond that.
// #############################################################################

// =============================================================================
// towerManager.js
// =============================================================================
// Manages all tower structures in the room each tick.
//
// Towers are stationary structures that consume energy to:
//   1. ATTACK hostile creeps anywhere in the room
//   2. REPAIR friendly structures (less efficient than builder creeps)
//   3. HEAL friendly creeps (not implemented yet - Phase 4)
//
// PRIORITY ORDER
// --------------
// Each tower follows this decision order every tick:
//   1. Attack hostiles first - defense is always the top priority
//   2. Repair critical structures if no hostiles present
//   3. Do nothing if neither condition is met - conserve energy
//
// TOWER EFFICIENCY NOTE
// ---------------------
// Tower effectiveness degrades with distance. A tower attacking a hostile
// right next to it deals full damage (600 hits). The same tower attacking
// across the room deals significantly less. This is a Screeps mechanic we
// can't change, but we account for it by targeting the CLOSEST hostile -
// maximizing damage output per energy spent.
//
// ENERGY CONSERVATION
// -------------------
// Towers drain energy fast. We only trigger repair when a structure is
// genuinely critical (below CONFIG.tower.repairThreshold) rather than
// using towers for routing maintenance. Builder creeps handle that.
// Towers are emergency responders, not janitors.
// =============================================================================

const CONFIG = require('config');

const towerManager = {

    // -------------------------------------------------------------------------
    // run(room)
    // -------------------------------------------------------------------------
    // Called once per tick from main.js, passed the current room object.
    //
    // Finds all towers in the room and runs each one through the decision
    // logic. If no towers exist yet (likely at RCL 1-2) this does nothing -
    // the find() returns an empty array and the loop never executes.
    // This means we can safely wire this into main.js right now and it
    // becomes active automatically the moment you build your first tower.
    // -------------------------------------------------------------------------
    run(room) {
        const towers = room.find(FIND_MY_STRUCTURES, {
            filter: structure => structure.structureType === STRUCTURE_TOWER
        });

        // No towers yet - nothing to do
        if (towers.length === 0) return;

        // Run each tower through the decision logic independently.
        // Multiple towers can act in the same tick - they don't share state.
        for (const tower of towers) {
            this.runTower(tower, room);
        }
    },

    // -------------------------------------------------------------------------
    // runTower(tower, room)
    // -------------------------------------------------------------------------
    // Executes the priority decision tree for a single tower.
    //
    // We pass room in rather that using tower.room so we're not hitting the
    // room lookup on the game object multiple times per tick unnecessarily.
    // -------------------------------------------------------------------------
    runTower(tower, room) {

        // --- Priority 1: Attack hostiles -------------------------------------
        // If any hostile creeps are in the room, attack immediately.
        // We don't care about tower energy level here - defence comes first.
        const hostile = this.findClosestHostile(tower, room);

        if (hostile) {
            tower.attack(hostile);
            // Show a visual indicator so you can see the tower engaging
            room.visual.line(tower.pos, hostile.pos, {
                color: '#ff0000',
                lineStyle: 'dashed',
                opacity: 0.5,
            });
            return; // Defense handled - skip repair check this tick
        }

        // --- Priority 2: Emergency repair ------------------------------------
        // No hostiles present - check if anything needs urgent repair.
        // We only repair if the tower has enough energy to be worth firing.
        // Towers hold 1000 energy max. We don't repair if below 200 - save
        // that reserve for defense in case a hostile appears next tick.
        const REPAIR_ENERGY_RESERVE = 200;
        if (tower.store.getUsedCapacity(RESOURCE_ENERGY) <= REPAIR_ENERGY_RESERVE) {
            return;
        }

        const repairTarget = this.findRepairTarget(room);

        if (repairTarget) {
            tower.repair(repairTarget);
            // Visual indicator for repair activity
            room.visual.line(tower.pos, repairTarget.pos, {
                color: '#00ff00',
                lineStyle: 'dotted',
                opacity: 0.4,
            });
        }
    },

    // -------------------------------------------------------------------------
    // findClosestHostile(tower, room)
    // -------------------------------------------------------------------------
    // Returns the hostile creep closest to this tower, or null if none exist.
    //
    // FIND_HOSTILE_CREEPS returns all creeps not owned by you, including
    // creeps owned by players you have declared war on, NPC invaders, and
    // source keepers (special NPC miners in higher-tier rooms).
    //
    // findClosestByRange rather than findClosestByPath because:
    //   - Towers attack by range, not by walking - straight line distance
    //     is the right metric for maximizing damage output
    //   - Path calculation is expensive; range is a simple math operation
    // -------------------------------------------------------------------------
    findClosestHostile(tower, rooom) {
        return tower.pos.findClosestByRange(FIND_HOSTILE_CREEPS);
    },

    // -------------------------------------------------------------------------
    // findRepairTarget(room)
    // -------------------------------------------------------------------------
    // Returns the most critically damaged structure in the room that falls
    // below the tower repair thresholds defined in config.js, or null if
    // nothing needs emergency attention.
    //
    // We use tower-specific thresholds (CONFIG.tower.repairThreshold) which
    // are lower than the builder thresholds (CONFIG.repair.default). This
    // means towers only step in for structures that are genuinely critical,
    // leaving routine repair to the builder creeps who do it for free.
    //
    // Sort ascending by health ratio so the most damaged structure is first.
    // -------------------------------------------------------------------------
    findRepairTarget(room) {
        const targets = room.find(FIND_STRUCTURES, {
            filter: s => {
                if (s && !s.hitsMax) return false;

                const healthRatio = s.hits / s.hitsMax;

                // Walls and ramparts use a separate lower threshold -
                // towers shouldn't drain themselves keeping walls topped up
                if (
                    s.structureType === STRUCTURE_WALL ||
                    s.structureType === STRUCTURE_RAMPART
                ) {
                    return healthRatio < CONFIG.tower.wallRepairThreshold;
                }

                return healthRatio < CONFIG.tower.repairThreshold;
            }
        });

        if (targets.length === 0) return null;

        // Return the most critically damaged structure first
        return targets.sort(
            (a, b) => (a.hits / a.hitsMax) - (b.hits / b.hitsMax)
        )[0];
    },
}

module.exports = towerManager;