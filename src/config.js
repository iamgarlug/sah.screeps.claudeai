// #############################################################################
// # My comments
// #############################################################################
// - Config is better organized by role. Not by parameter type.
// - Change creep prefix to single char to save memory space.
// - Anything going into memory needs to be minimized. Hex, bytes, etc.
// - De/compression CPU needs to be taken into consideration.
// - Having role to creep relationship may result in idle creeps. Change to task based (i.e. Spawns issue tasks to a message queue)
// - Population indicates minimums and maximums. This is a potential for a defact. The range should be defined instead e.g. (2, ∞) or (0, 1)
// - It will be valuable to define repairAt and repairTo depending on overall system state (e.g. War-Defense indicates walls are a higher priority) 
// - bodyScaling patterns need to change based on RCL
// #############################################################################

// =============================================================================
// config.js
// =============================================================================
// This is the single source of truth for all tunable values in the bot.
// If you want to change how many harvesters to maintain, or what body parts
// a creep should have, you change it HERE — not by hunting through role files.
//
// Think of this as your settings panel.
//
// PHASE 2 CHANGES:
//   - Added 'builder' to population, bodies, and creepPrefix
//   - Added a repair section to define how aggressively we repair structures
//
// PHASE 3 CHANGES:
//   - Added bodyScaling section defining scalable body templates
//   - Added tower section defining repair and attack thresholds
//
// PHASE 4 CHANGES:
//   - population is now keyed by RCL level instead of a flat object
//   - Added hauler to bodyScaling
//   - Added container energy threshold for hauler pickup logic
//
// PHASE 5 CHANGES:
//   - Added RCL 5 population row
//   - Upgrader body scaling specialized for stationary controller work
//   - Added autoPlanner section
//   - Harvester initial state changed to 'stationary' in creepPrefix comments
// PHASE 6 CHANGES:
//   - Added RCL 4, 5, 6 population rows
//   - Added extension cap lookup table to autoPlanner section
//   - Added visual overlay settings to usageMonitor section
//
// PHASE 7 CHANGES:
//   - Added bootstrap section for emergency recovery configuration
//   - Added milestone section defining what unlocks at each RCL
//
// PHASE 8 CHANGES:
//   - Added storage section defining energy thresholds and withdrawal rules
// =============================================================================

const CONFIG = {

    // -------------------------------------------------------------------------
    // CREEP POPULATION TARGETS
    // -------------------------------------------------------------------------
    // These numbers tell the spawn manager how many of each role to maintain.
    // If the live count drops below these, a new creep will be queued.
    // Tweak these as you progress and get a feel for what your room needs.
    //
    // PHASE 2 CHANGES:
    // Builder is set to 1 here as a maximum cap, not a guaranteed minimum.
    // Unlike harvesters and upgraders, builders are only spawned when there
    // is actually something to build or repair - see spawnManager.js for
    // how that conditional logic works.
    //
    // PHASE 3 CHANGES:
    // Unchanged from Phase 2.
    //
    // PHASE 4 CHANGES:
    // Population targets are now defined per Room Controller Level.
    //
    // Each RCL entry defines the ideal creep counts for that level.
    // spawnManager reads the current room RCL and picks the matching row.
    //
    // Design decisions reflected here:
    //
    //   RCL 1 - Bare minimum. One of each just to get energy flowing.
    //            No builder because there's nothing to build yet.
    //
    //   RCL 2 - Spawn is full, so we push more upgraders to burn that energy.
    //            Builder added to construct extensions and roads.
    //            No hauler yet - no containers to haul from.
    //
    //   RCL 3 - Tower unlocked. Hauler introduced to feed it and extensions.
    //            Upgrader count stays at 2 - containers make them more
    //            efficient so raw numbers matter less than before.
    //
    //   RCL 4 - Storage unlocked. More haulers to keep it flowing.
    //            Upgrader bumped to 3 to consume the increased throughput.
    //
    // These numbers are starting points, not gospel. You will find yourself
    // tweaking them as you learn your room's specific energy production rate.
    // That's normal and expected - treat them as tunable config, not fixed law.
    //
    // PHASE 5 CHANGES:
    // RCL 5 added - storage is available at RCL 4 so by RCL 5 we can afford
    // to push harder on upgrading. Extra burn the surplus energy
    // that's been piling up in containers.
    //
    // Harvester count stays at 2 across all levels - with the stationary
    // pattern a single good harvester saturates a source. Two covers both
    // sources in a standard room comfortably without overcrowding.
    //
    // PHASE 6 CHANGES:
    // RCL 4, 5, 6 added. Key changes at each level:
    //
    // RCL 4 - Storage unlocked. More haulers to feed it. Upgrader count
    //   stays at 3 - we'll push harder on upgrading once storage buffers
    //   the energy surplus rather than letting containers overflow.
    //
    // RCL 5 - Links unlocked. Energy throughput increases significantly
    //   so we can support more upgraders. Hauler count stays at 2 because
    //   links will eventually replace some hauler trips (Phase 7).
    //
    // RCL 6 - Labs and terminal unlocked. Colony is mature. Four upgraders
    //   to burn the energy surplus that a well-developed RCL 6 produces.
    //   Builder count bumped to 2 - there's a lot of construction at this
    //   level (labs, terminal, additional extensions).
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    population: {
        1: { harvester: 2, upgrader: 1 },
        2: { harvester: 2, upgrader: 2, builder: 1, hauler: 2 },
        3: { harvester: 2, upgrader: 3, builder: 1, hauler: 2 },
        4: { harvester: 2, upgrader: 3, builder: 1, hauler: 3 },
        5: { harvester: 2, upgrader: 4, builder: 1, hauler: 2 },
        6: { harvester: 2, upgrader: 4, builder: 2, hauler: 2 },
    },

    // -------------------------------------------------------------------------
    // CREEP BODY DEFINITIONS
    // -------------------------------------------------------------------------
    // Body parts determine what a creep can do and how much it costs to spawn.
    // Cost reference:  WORK=100, CARRY=50, MOVE=50
    //
    // This basic body costs exactly 200 energy — the minimum a fresh spawn has.
    // We'll upgrade these bodies in Phase 2 when extensions are available.
    //
    // PHASE 2 CHANGES:
    // Builder body is the same as Phase 1 bodies for now - 200 energy cost.
    // WORK lets it build and repair, CARRY holds energy, MOVE gets it there.
    // We'll scale bodies up in Phase 3 when extensions are available.
    //
    // PHASE 3 CHANGES:
    // These are now used as FALLBACK bodies only - when available energy is
    // too low to afford a scaled body. In practice this means a fresh spawn
    // with no extensions will still produce a basic creep rather than nothing.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Pahse 3.
    //
    // PHASE 5 CHANGES:
    // Upgrader fallback body unchanged - this only fires when energy is very
    // low. The scaled body below is what actually gets used in practice.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    bodies: {
        harvester: [WORK, CARRY, MOVE],
        upgrader:  [WORK, CARRY, MOVE],
        builder:   [WORK, CARRY, MOVE],
        hauler:    [CARRY, MOVE],
    },

    // -------------------------------------------------------------------------
    // BODY SCALING TEMPLATES
    // -------------------------------------------------------------------------
    // Defines how to scale up a creep body as more energy becomes available.
    //
    // Each role has a 'unit' - the repeating block of parts that gets added
    // as energy allows. The spawn manager will repeat this unit as many times
    // as it can afford, up to the 'maxUnits' cap.
    //
    // Why a repeating unit instead of a flat list?
    //   Screeps body part ORDER matters for combat (first parts take damage
    //   first). Using a unit pattern keeps the ratio of parts balanced as
    //   the body grows, and makes the math simple - cost = unitCost * units.
    //
    // Unit cost reference: WORK=100, CARRY=50, MOVE=50
    //
    // Harvester unit [WORK, CARRY, MOVE] = 200 energy
    //   Good balance of harvesting power, carry capacity, and speed.
    //   At 550 energy (RCL2 max) we can afford 2 units = [WORK, CARRY, MOVE, WORK, CARRY, MOVE]
    //
    // Upgrader unit [WORK, CARRY, MOVE] = 200 energy
    //   Same unit as harvester for now. In Phase 4 we'll specialize this
    //   with more WORK parts since upgraders move less than harvesters.
    //
    // Builder unit [WORK, CARRY, MOVE] = 200 energy
    //   Builders move constantly so the balanced unit suits them well.
    //
    // maxUnits caps the body size. Screeps hard limit is 50 parts total.
    // We set conservative caps for now - revisit as RCL increases.
    //
    // PHASE 4 CHANGES:
    // Hauler scaling added. Pure CARRY + MOVE - cheap and fast.
    //
    // Hauler unit cost is 100 energy (CARRY=50, MOVE=50) which means haulers
    // scale more granularly than other roles. At 300 energy we can already
    // afford a 3-unit hauler: [CARRY,MOVE,CARRY,MOVE,CARRY,MOVE]
    //
    // Why no WORK on haulers?
    //   WORK parts let creeps harvest, build, and repair. A hauler does none
    //   of those things. Every WORK part on a hauler is 100 wasted energy
    //   that could have bought two more CARRY parts instead.
    //
    // PHASE 5 CHANGES:
    // CHANGED: Upgrader now uses a specialized scaling unit.
    //
    // Upgrader unit [WORK, WORK, WORK, CARRY, MOV] = 450 energy
    //   Three WORK parts mean this upgrader contributes 3 control points per
    //   tick instead of 1. CARRY is minimal because haulers keep the
    //   controller container topped up - the upgrader barely needs to move.
    //   Single MOVE is enough since the upgrader walks to the container once
    //   and then stays within range 3 of the controller permanently.
    //
    // Why not more CARRY?
    //   Each CARRY holds 50 energy. At 3 WORK parts the upgrader burns
    //   3 energy per tick, so 50 energy lasts ~16 ticks between withdrawals.
    //   The controller container refills faster than that. More CARRY would
    //   just be dead weight on a creep that barely moves.
    //
    // Harvest unit unchanged - stationary behavior is a code change,
    // not a body change. The body is already well suited for sitting still
    // and harvesting continuously.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    bodyScaling: {
        harvester: {
            unit:     [WORK, CARRY, MOVE],
            unitCost: 200,
            maxUnits: 5,
        },
        upgrader: {
            unit:     [WORK, WORK, WORK, CARRY, MOVE],
            unitCost: 400,
            maxUnits: 4,
        },
        builder: {
            unit:     [WORK, CARRY, MOVE],
            unitCost: 200,
            maxUnits: 5,
        },
        hauler: {
            unit:     [CARRY, MOVE],
            unitCost: 100,
            maxUnits: 8,
        },
    },

    // -------------------------------------------------------------------------
    // CREEP NAMING PREFIX
    // -------------------------------------------------------------------------
    // Creep names must be unique across your entire account.
    // We append Game.time (the current tick number) to guarantee uniqueness.
    // Example output: "Harvester_4821903"
    //
    // PHASE 4 CHANGES:
    // Added hauler.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    //
    // PHASE 7 CHANGES:
    //   - Added emergency
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    creepPrefix: {
        harvester: 'Harvester',
        upgrader:  'Upgrader',
        builder:   'Builder',
        hauler:    'Hauler',
        emergency: 'Emergency',
    },

    // -------------------------------------------------------------------------
    // REPAIR THRESHOLDS
    // -------------------------------------------------------------------------
    // Defines how damaged a structure needs to be before a builder will repair
    // it. Expressed as a ratio of current hits to max hits (0.0 to 1.0).
    //
    // Examples:
    //   0.5 means repair when a structure drops below 50% health
    //   0.8 means repair when a structure drops below 80% health
    //
    // We use different thresholds for different structure types because:
    //   - Roads degrade quickly and are cheap to repair - heep them healthy
    //   - Walls and ramparts are extremely expensive to max out - don't bother
    //     trying to fully repair them early, just keep them functional
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    repair: {
        road:    0.8,  // Repair roads when below 80% health
        wall:    0.1,  // Only repair walls when critically low (10%)
        default: 0.5,  // All other structures repaired below 50% health
    },

    // -------------------------------------------------------------------------
    // TOWER SETTINGS
    // -------------------------------------------------------------------------
    // Controls how the towerManager makes decisions each tick.
    //
    // repairThreshold - towers will repair friendly structures that fall below
    //   this health ratio. We set it low (0.5) so towers prioritize attacking
    //   over routine repair - builder creeps handle normal maintenance.
    //   Towers should only step in for urgent repairs.
    //
    // wallRepairThreshold - walls and ramparts get a separate lower threshold.
    //   Tower repair is expensive energy-wise. We don't want towers draining
    //   themselves keeping walls at 100% when builders can do it for free.
    //
    // PHASE 4 CHANGES:
    // Unchanged from Phase 3.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    tower: {
        repairThreshold:     0.5,
        wallRepairThreshold: 0.25,
    },

    // -------------------------------------------------------------------------
    // HAULER SETTINGS
    // -------------------------------------------------------------------------
    // Controls how haulers decide when to pick up from a container.
    //
    // minPickupAmount - haulers won't bother traveling to a container unless
    //   it holds at least this much energy. Prevents haulers from making
    //   repeated trips for tiny amounts of energy, wasting movement ticks.
    //   200 is one full basic harvester drop - a reasonable minimum load.
    //
    // PHASE 5 CHANGES:
    // Unchanged from Phase 4.
    //
    // PHASE 6 CHANGES:
    // Unchanged from Phase 5.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    hauler: {
        minPickupAmount: 200,
    },

    // -------------------------------------------------------------------------
    // AUTO PLANNER SETTINGS
    // -------------------------------------------------------------------------
    // Controls when and how autoPlanner.js places construction sites.
    //
    // containerNearSourceRange - how close to a source a container must be
    //   placed to be considered "at" that source. Range 1 means directly
    //   adjacent. We use range 1 so harvesters can stand on the container
    //   tile itself and drop energy directly into it without moving.
    //
    // containerNearControllerRange - how close to the controller a container
    //   must be placed for upgraders to reach it without leaving upgrade range.
    //   upgradeController() requires range 3, so we place the container at
    //   range 2 - upgraders can withdraw and upgrade without moving.
    //
    // recheckInterval - how many ticks between autoPlanner scans.
    //   Planning is expecnsive relative to normal creep logic. We don't need
    //   to check every tick - once every 100 ticks is plenty. Construction
    //   sites persist until built so there's no urgency to re-scan often.
    //
    // PHASE 6 CHANGES:
    // CHANGED: Added extensionCaps lookup table and extension placement
    // radium around spawn.
    //
    // extensionCaps - the maximum number of extensions allowed at each RCL.
    //   The planner reads the current RCL, looks up the cap, counts existing
    //   extensions, and places sites for the difference. This table is the
    //   single source of truth for extension counts - if Screeps ever changes
    //   these values we update them here and nowhere else.
    //
    // extensionPlacementRadius - how many tiles out from spawn the planner
    //   will scan when looking for extension placement positions. 6 tiles
    //   gives a comfortable grid around a typical spawn without reaching
    //   into contested territory or sources.
    //
    // extensionRoadRadius - roads are placed within this radius of spawn
    //   on the non-extension tiles of the checkerboard. Slightly smaller
    //   than extensionPlacementRadius so roads don't sprawl too far out.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    autoPlanner: {
        containerNearSourceRange:     1,
        containerNearControllerRange: 2,
        recheckInterval:              100,
        extensionCaps: {
            1: 0,
            2: 5,
            3: 10,
            4: 20,
            5: 30,
            6: 40,
        },
        extensionPlacementRadius: 6,
        extensionRoadRadius:      6,
    },

    // -------------------------------------------------------------------------
    // USAGE MONITOR SETTINGS
    // -------------------------------------------------------------------------
    // Controls when the usage monitor runs.
    //
    // enabled - Toggles monitoring on or off.
    //
    // reheckInterval - How many ticks between usageMonitor calculations.
    //
    // PHASE 6 CHANGES:
    // CHANGED: Added visual overlay settings.
    //
    // showOverlay - toggles the in-room visual display on or off independently
    //   of the console logging. Useful if you want data in console but find
    //   the overlay distracting during normal play.
    //
    // overlayX / overlayY - top-left position of the overlay in room coords.
    //   Room coordinates run 0-49 on both axes. We default to top-right
    //   (44, 1) so the overlay stays out of the way of your base.
    //
    // PHASE 7 CHANGES:
    // Unchanged from Phase 6.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    usageMonitor: {
        enabled:         true,
        recheckInterval: 300,
        showOverlay:     true,
        overlayX:        44,
        overlayY:        1,
    },

    // -------------------------------------------------------------------------
    // BOOTSTRAP SETTINGS
    // -------------------------------------------------------------------------
    // Controls emergency recovery behavior when the colony enters a deadlock.
    //
    // energyThreshold - minimum energy in spawn required to attempt an
    //   emergency spawn. Set to 200 - the exact cost of [WORK, CARRY, MOVE].
    //   We don't attempt bootstrap until we can actually afford the creep.
    //   The spawn passively regenerates to 300 energy even when empty so
    //   this threshold will always eventually be crossable.
    //
    // emergencyBody - the absolute minimum functional body. One of each
    //   essential part type. Costs 200 energy - the lowest possible cost
    //   for a creep that can harvest, carry, and move. We don't try to
    //   scale this body - in a deadlock we take whatever we can get.
    //
    // cooldownTicks - how many ticks to wait between bootstrap attempts.
    //   Without a cooldown the bootstrap manager would attempt to spawn
    //   every tick while energy is below threshold, flooding the console
    //   with ERR_NOT_ENOUGH_ENERGY messages. 50 ticks is enough breathing
    //   room without leaving the colony undefended too long.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    bootstrap: {
        energyThreshold: 200,
        emergencyBody:   [WORK, CARRY, MOVE],
        cooldownTicks:   50,
    },

    // -------------------------------------------------------------------------
    // RCL MILESTONES
    // -------------------------------------------------------------------------
    // Defines what unlocks at each Room Controller Level.
    // Used by main.js milestone detection to log informative messages when
    // the room levels up.
    //
    // Each entry is an array of strings describing newly available structures
    // or features. Kept human-readable so the console output is useful
    // without needing to cross-reference the Screeps docs.
    //
    // This is reference data, not behavior config - nothing in the bot
    // changes based on these strings. They exist purely for your benefit
    // as the player watching the colony grow.
    //
    // PHASE 8 CHANGES:
    // Unchanged from Phase 7.
    // -------------------------------------------------------------------------
    milestones: {
        1: ['Spawn available', 'Basic creep spawning'],
        2: ['5 Extensions (550 energy cap)', 'Walls', 'Ramparts'],
        3: ['10 Extensions (800 energy cap)', 'Tower', 'Observer preview'],
        4: ['20 Extensions (1300 energy cap)', 'Storage', 'Rampart upgrades'],
        5: ['30 Extensions (1800 energy cap)', 'Links', 'Tower upgrades'],
        6: ['40 Extensions (2300 energy cap)', 'Labs (3)', 'Terminal', 'Extractor'],
        7: ['50 Extensions (5600 energy cap)', 'Labs (6)', 'Observer', 'Power Spawn'],
        8: ['60 Extensions (12900 energy cap)', 'Labs (10)', 'Nuker', 'Observer upgrades'],
    },

    // -------------------------------------------------------------------------
    // STORAGE SETTINGS
    // -------------------------------------------------------------------------
    // Controls how the colony interacts with the Storage structure.
    //
    // minimumReserve - the minimum energy storage should always hold in
    //   reserve. Haulers will not withdraw from storage for builder or
    //   upgrader delivery if doing so would drop below this amount.
    //   This ensures the colony always has emergency energy available
    //   and prevents a surge of builder/upgrader activity from completely
    //   draining storage and triggering a bootstrap scenario.
    //   5000 is a comfortable reserve - enough to spawn several creeps
    //   and weather a short energy drought.
    //
    // surplusThreshold - haulers only deliver TO storage when spawn,
    //   extesions, tower, and controlle container are already satisfied.
    //   This threshold is the minimum energy a hauler must be carrying
    //   before it bothers making a trip to storage. Delivering 50 energy
    //   to storage is wasteful travel - we wait until the hauler has a
    //   meaningful load before routing it there.
    //
    // builderWithdrawAmount - how much energy a builder withdraws from
    //   storage per trip. Builders move constantly so we give them a
    //   full carry capacity worth rather than a small amount that would
    //   require frequent return trips to storage mid-construction.
    // upgraderWithdrawAmount - how much energy an upgrader withdraws
    //   from storage per trip. Upgraders barely moveonce positioned so
    //   a smaller amount is fine - they'll be back for more quickly.
    // -------------------------------------------------------------------------
    storage: {
        minimumReserve:         5000,
        surplusThreshold:       100,
        builderWithdrawAmount:  200,
        upgraderWithdrawAmount: 100,
    },
};

module.exports = CONFIG;
