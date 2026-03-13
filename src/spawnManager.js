// #############################################################################
// # My comments
// #############################################################################
// - The no spawns found check is a code smell. If there are no spawns something very bad is happening.
// - Displaying information (this.showSpawnProgress) should be configurable to not display in order to save CPU.
//   - Displaying information tag position on room entities should be configurable. Does a right side tag disappear if creep is on right side of room? 
// - "const role in CONFIG.population" is a weird naming.
// - Disabling console.log should be configurable.
// - in shouldSpawnBuilder the first "find" should be the one most likely to be true. if it is true doing the second find is not necessary.
// #############################################################################

// =============================================================================
// spawnManager.js
// =============================================================================
// Responsible for one thing: deciding when to spawn a creep and what kind.
//
// The logic is intentionally simple for Phase 1:
//   - Check each role against its target population in config.js
//   - If any role is under its target, spawn one of that role
//   - First role that needs a creep wins — priority is determined by the
//     order we check them in the population loop below
//
// We'll make this smarter in Phase 2 (checking energy availability, scaling
// body parts based on extensions, etc). For now, simple and working beats
// clever and broken.
//
// PHASE 2 CHANGES:
//   - run() now uses a role-specific spawning strategy
//   - Harvesters and upgraders spawn unconditionally up to their target count
//   - Builders only spawn when construction sites or repair targets exist
//
// PHASE 3 CHANGES:
//   - spawnCreep() now calls common.getScaledBody() instead of using the
//     flat body definition from config.js directly
//   - availableEnergy is read from the spawn's room and passed to getScaledBody
//   - Everything else unchanged from Phase 2
// PHASE 4 CHANGES:
//   - run() now reads current room RCL to select the population targets
//   - getPopulationTargets() added to centralize RCL lookup logic
//   - Everything else unchanged from Phase 3
// =============================================================================

const CONFIG = require('config');
const common = require('common');

const spawnManager = {

    // -------------------------------------------------------------------------
    // run()
    // -------------------------------------------------------------------------
    // Called once per tick from main.js. Finds your first available spawn,
    // checks population needs, and issues a spawn command if needed.
    //
    // Why Object.values(Game.spawns)[0]?
    //   In Phase 1 we only have one spawn. Rather than hardcode the name
    //   (which varies per player), we just grab whichever spawn exists.
    //   Phase 3 will introduce proper multi-spawn management.
    //
    // Phase 3 changes:
    // Unchanged from Phase 2
    //
    // Phase 4 changes:
    // CHANGED: Population targets are now fetched via getPopulationTargets()
    // which reads the room's current RCL and returns the matching config row.
    //
    // Everything else - spawn selection, busy check, role loop - is identical
    // to Phase 3. The RCL awareness is entirely encapsulated in one method.
    // -------------------------------------------------------------------------
    run() {
        const spawn = Object.values(Game.spawns)[0];

        // If there's no spawn somehow, bail out early — nothing to do
        if (!spawn) {
            console.log('WARNING: No spawn found in Game.spawns');
            return;
        }

        // Don't try to spawn if the spawn is already busy creating a creep.
        // spawning.name will be set to the creep name currently being built.
        if (spawn.spawning) {
            this.showSpawnProgress(spawn);
            return;
        }

        // Get population targets appropriate for the room's current RCL
        const targets = this.getPopulationTargets(spawn.room);

        if (!targets) {
            console.log(`WARNING: No population config found for RCL ${spawn.room.controller.level}`);
            return;
        }

        // Check each role in our population config. The first one that's
        // under its target count gets a creep spawned for it this tick.
        // Only one creep can be spawned per tick per spawn, so we return
        // immediately after issuing the spawn command.
        //
        // Phase 2 changes:
        // Builder gets special treatment - see shouldSpawnBuilder().
        //
        // Phase 4 changes:
        // Implement RCL specific population targets.
        // Implement hauler special rules.
        for (const role in targets) {
            const targetCount = targets[role];
            const actualCount = common.getCreepsByRole(role).length;

            if (actualCount >= targetCount) continue;

            // Builders are conditional - only spawn one if there's work to do
            if (role === 'builder' && !this.shouldSpawnBuilder(spawn.room)) continue;

            // Haulers are conditional just like builders - only useful when
            // containers exist in the room to haul from
            if (role === 'hauler' && !this.shouldSpawnHauler(spawn.room)) continue;

            this.spawnCreep(spawn, role);
            return;
        }
    },

    // -------------------------------------------------------------------------
    // getPopulationTargets(room)
    // -------------------------------------------------------------------------
    // Reads the room's current controller level and returns the matching
    // population target object from CONFIG.population.
    //
    // Falls back gracefully if the exact RCL isn't defined in config -
    // walks DOWN from the current RCL until it finds a defined entry.
    // This means if you're at RCL 5 but only defined up to RCL 4, you'll
    // use the RCL 4 targets rather than getting null and spawning nothing.
    //
    // Why walk down instead of just returning null?
    //   A colony that stops spawning because config isn't defined for its
    //   exact RCL will die. Degrading gracefully to the nearest lower config
    //   keeps things running while you update config.js to catch up.
    // -------------------------------------------------------------------------
    getPopulationTargets(room) {
        if (!room.controller) return null;

        const rcl = room.controller.level;

        // Try the exact RCL first, then walk down until we find a match
        for (let level = rcl; level >= 1; level--) {
            if (CONFIG.population[level]) {
                return CONFIG.population[level];
            }
        }

        return null;
    },

    // -------------------------------------------------------------------------
    // shouldSpawnBuilder(room)
    // -------------------------------------------------------------------------
    // Returns true if there is currently anything worth spawning a builder for.
    //
    // We check two things:
    //   1. Are there any construction sites in the room?
    //   2. Are there any structures that need repair?
    //
    // If neither is true, a builder would just stand around doing nothing -
    // wasting the energy it cost to spawn it and the CPU to run it each tick.
    //
    // Phase 3 changes:
    // Unchanged from Phase 2.
    //
    // Phase 4 changes:
    // Unchanged from Phase 3.
    // -------------------------------------------------------------------------
    shouldSpawnBuilder(room) {
        const hasConstructionSites = room.find(FIND_CONSTRUCTION_SITES).length > 0;
        const hasRepairTargets = common.findRepairTargets(room).length > 0;

        return hasConstructionSites || hasRepairTargets;
    },

    // -------------------------------------------------------------------------
    // shouldSpawnHauler(room)
    // -------------------------------------------------------------------------
    // Returns true only if containers exist in the room with enough energy
    // to be worth hauling from.
    //
    // A hauler with no containers to service is just a creep burning CPU
    // doing nothing useful. We gate spawning on container existence so the
    // hauler rol activates naturally the moment you place your first
    // container - no manual config change required.
    //
    // We check minPickupAmount here too - if containers exist but are all
    // nearly empty, don't rush to spawn a hauler yet. Wait until there's
    // actually a meaningful load available.
    // -------------------------------------------------------------------------
    shouldSpawnHauler(room) {
        const containers = room.find(FIND_STRUCTURES, {
            filter: s => s.structureType === STRUCTURE_CONTAINER
        });

        if (containers.length === 0) return false;

        // Check if at least one container has enough energy to be worth hauling
        const hasLoad = containers.some(
            c => c.store.getUsedCapacity(RESOURCE_ENERGY) >= CONFIG.hauler.minPickupAmount
        );

        return hasLoad;
    },

    // -------------------------------------------------------------------------
    // spawnCreep(spawn, role)
    // -------------------------------------------------------------------------
    // Issues the spawn command for a given role using the body and prefix
    // defined in config.js.
    //
    // The creep name must be unique across your entire account — appending
    // Game.time (current tick number) guarantees that.
    //
    // The third argument to spawnCreep() is the creep's initial Memory.
    // Setting role here means the creep knows its job the moment it's born —
    // main.js can route it correctly on the very first tick it's alive.
    //
    // Phase 3 changes:
    // CHANGED: Body is now determined by common.getScaledBody() rather than
    // reading directly from CONFIG.bodies.
    //
    // spawn.room.energyAvailable - the total energy currently sitting in the
    //   spawn AND all extensions in the room combined. This is the number that
    //   matters for spawning - it's what Screeps actually draws from when
    //   creating a creep.
    //
    // spawn.room.energyCapacityAvailable - the MAXIMUM the room could hold
    //   across spawn + all extensions. We intentionally do NOT use this.
    //
    // Why energyAvailable and not energyCapacityAvailable?
    //   Capacity is the ceiling - what you COULD have if everything were full.
    //   Available is the floor - what you actually HAVE right now.
    //   Spawning against capacity would mean waiting until every extension is
    //   topped up before spawning anything. In practice that means long gaps
    //   with no creeps while energy slowly accumulates. Spawning against
    //   available energy means we spawn the best creep we can afford RIGHT NOW,
    //   even if that's a smaller one. Active small creep beats a dead big one.
    //
    // Phase 4 changes:
    // Unchanged from Phase 3.
    // -------------------------------------------------------------------------
    spawnCreep(spawn, role) {
        // const name = `${CONFIG.creepPrefix[role]}_${Game.time}`;
        // const body = CONFIG.bodies[role];

        // const result = spawn.spawnCreep(body, name, {
        //     memory: { role: role, state: 'harvesting' }
        // });

        // // spawnCreep() returns OK (0) on success, or a negative error code.
        // // Logging failures here makes it easy to spot energy shortfalls or
        // // other issues without staring at the game screen.
        // if (result === OK) {
        //     console.log(`Spawning new ${role}: ${name}`);
        // } else if (result !== ERR_NOT_ENOUGH_ENERGY) {
        //     // We silently ignore ERR_NOT_ENOUGH_ENERGY — it's expected and
        //     // not worth spamming the console with every tick while waiting.
        //     console.log(`Failed to spawn ${role} — error code: ${result}`);
        // }
        // Phase 3 changes
        const name = `${CONFIG.creepPrefix[role]}_${Game.time}`;

        // Ask common.js to build the best body this role can afford right now
        const availableEnergy = spawn.room.energyAvailable;
        const body = common.getScaledBody(role, availableEnergy);

        const result = spawn.spawnCreep(body, name, {
            memory: { role: role, state: 'harvesting' }
        });

        if (result === OK) {
            // Log the body so we can see in the console what was actually built
            console.log(`Spawning ${role}: ${name} | body: [${body.join(', ')}] | cost: ${availableEnergy}`);
        } else if (result !== ERR_NOT_ENOUGH_ENERGY) {
            console.log(`Failed to spawn ${role} - error code: ${result}`);
        }
    },

    // -------------------------------------------------------------------------
    // showSpawnProgress(spawn)
    // -------------------------------------------------------------------------
    // While a creep is being spawned, display a visual progress indicator
    // above the spawn in the game world. Just a quality-of-life addition —
    // makes it easy to see what's being built without opening the console.
    //
    // Phase 3 changes:
    // Unchanged from Phase 2.
    //
    // Phase 4 changes:
    // Unchanged from Phase 3.
    // -------------------------------------------------------------------------
    showSpawnProgress(spawn) {
        const creepName = spawn.spawning.name;
        const remainingTicks = spawn.spawning.remainingTime;
        spawn.room.visual.text(
            `🛠 ${creepName} (${remainingTicks})`,
            spawn.pos.x + 1,
            spawn.pos.y,
            { align: 'left', opacity: 0.8 }
        );
    },

};

module.exports = spawnManager;
