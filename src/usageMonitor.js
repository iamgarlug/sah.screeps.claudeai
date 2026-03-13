// #############################################################################
// usageMonitor.js
// #############################################################################
// Displays game usage telemetry in the console and as a room visual overlay.
//
// PHASE 6 CHANGES:
//
//   - Added drawOverlay() to render telemetry directly on the game world
//   - Added getCreepCensus() to show live creep counts by role in the overlay
//   - Console logging unchanged
// #############################################################################

const CONFIG = require('config');

// Extend Number prototype for clean formatting throughout this module.
// See Phase 5 notes on why prototype extension is acceptable in Screeps.
Number.prototype.precision = function(precision = 0) {
    return this.toLocaleString('en-US', {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision
    });
};

const usageMonitor = {
    // -------------------------------------------------------------------------
    // run()
    // -------------------------------------------------------------------------
    // Runs once per game tick but only processes information for the first tick
    // the given interval.
    //
    // PHASE 6 CHANGES:
    // CHANGED: Now calls drawOverlay() in addition to console logging.
    //
    // Note that drawOverlay() runs every tick regardless of recheckInterval -
    // visuals must be redrawn each tick or they disappear. The underlying
    // date (cpu, mem) is only recalculated on the interval though, keeping
    // CPU cost low. Cached values are stored in Memory.usageCache so they
    // persist between the ticks where we don't recalculate.
    // -------------------------------------------------------------------------
    run() {
        if (!CONFIG.usageMonitor.enabled) return;

        // Recalculate and log to console on interval
        if (Game.time % CONFIG.usageMonitor.recheckInterval == 0) {
            const cpu = this.getCpuUsage();
            const mem = this.getMemoryUsage();
    
            // Cache the values so drawOverlay() can use them between intervals
            Memory.usageCache = { cpu, mem, tick: Game.time };

            console.log(
                `Usage\n` +
                `CPU (ticks): ${cpu.current.precision()}/${cpu.limit.precision()} ` +
                    `(${(100*cpu.current/cpu.limit).precision(2)}%) ` +
                    `bucket: ${cpu.bucket.precision()}\n` +
                `MEM (MB):    ${(mem.current/1024).precision()}/${(mem.limit/1024).precision()} ` +
                    `(${(100*mem.current/mem.limit).precision(2)}%)`
            );
        }

        // Draw overlay every tick using cached values
        if (CONFIG.usageMonitor.showOverlay) {
            this.drawOverlay();
        }
    },

    // -------------------------------------------------------------------------
    // getCpuUsage()
    // -------------------------------------------------------------------------
    // Gets a string displaying the CPU usage and limit.
    // -------------------------------------------------------------------------
    getCpuUsage() {
        return {
            limit: Game.cpu.limit,
            current: Game.cpu.getUsed(),
            bucket: Game.cpu.bucket,
        };
    },

    // -------------------------------------------------------------------------
    // getMemoryUsage()
    // -------------------------------------------------------------------------
    // Gets a string displaying the Memory usage and limit.
    // -------------------------------------------------------------------------
    getMemoryUsage() {
        return {
            limit: 2097152, // 2MB
            current: RawMemory.get().length,
        };
    },

    // -------------------------------------------------------------------------
    // getCreepCensus()
    // -------------------------------------------------------------------------
    // Returns a summary of living creeps grouped by role with curret count
    // and configured target count for the room's current RCL.
    //
    // Called every tick for the overlay so we always show live counts rather
    // than cached ones - creep counts change tick to tick and stale counts
    // would be misleading on the overlay.
    //
    // Returns an array of { role, actual, target } objects sorted by role
    // name alphabetically for consistent display order.
    // -------------------------------------------------------------------------
    getCreepCensus() {
        const room = Game.rooms[Object.keys(Game.rooms)[0]];
        const rcl = room && room.controller ? room.controller.level : 1;

        // Get the population targets for this RCL, walking down if needed
        let targets = {};
        for (let level = rcl; level >= 1; level--) {
            if (CONFIG.population[level]) {
                targets = CONFIG.population[level];
                break;
            }
        }

        // Count living creeps by role
        const counts = {};
        for (const creep of Object.values(Game.creeps)) {
            const role = creep.memory.role || 'unknown';
            counts[role] = (counts[role] || 0) + 1;
        }

        // Merge targets and actuals into a single array
        const allRoles = new Set([
            ...Object.keys(targets),
            ...Object.keys(counts),
        ]);

        return Array.from(allRoles)
            .sort()
            .map(role => ({
                role,
                actual: counts[role]  || 0,
                target: targets[role] || 0,
            }));
    },

    // -------------------------------------------------------------------------
    // drawOverlay(room)
    // -------------------------------------------------------------------------
    // Renders a heads-up display directly on the game world using RoomVisual.
    //
    // RoomVisual drawings are redrawn every tick - they don't persist like
    // structures or creeps. If we stop calling this the overlay disappears
    // immediately, which is why it runs every tick instead of on interval.
    //
    // Layout:
    //   Line 1 - Title bar
    //   Line 2 - Tick number
    //   Line 3 - CPU current/limit/bucket
    //   Line 4 - Memory current/limit
    //   Line 5 - Blank separator
    //   Line 6+ - One line per creep role showing actual vs target count
    //
    // We use a background rectangle behind the text so it's readable over
    // any terrain or structure color. The rect is sized dynamically based
    // on content height.
    // -------------------------------------------------------------------------
    drawOverlay() {
        const room = Game.rooms[Object.keys(Game.rooms)[0]];
        if (!room) return;

        // Use cached telemetry values - recalculated on interval in run()
        const cache = Memory.usageCache;
        if (!cache) return;

        const { cpu, mem } = cache;
        const census = this.getCreepCensus();

        const x      = CONFIG.usageMonitor.overlayX;
        const y      = CONFIG.usageMonitor.overlayY;
        const visual = room.visual;
        const lineH  = 0.85; // Line height in room visual units
        const width  = 6;    // Overlay width in room visual units

        // Total lines: 4 telemetry + 1 separator + 1 header + census rows
        const totalLines = 4 + 1 + 1 + census.length;

        // --- Background rectangle --------------------------------------------
        visual.rect(x - 0.2, y - 0.6, width, totalLines * lineH * 0.4, {
            fill:    '#000000',
            opacity: 0.55,
            stroke:  '#444444'
        });

        // --- Helper to draw a line of text -----------------------------------
        // Captures x, y, visual, lineH in closure so call sites stay clean
        let line = 0;
        const text = (str, color = '#cccccc', bold = false) => {
            visual.text(str, x + 0.1, y + (line * lineH), {
                align:   'left',
                color:   color,
                font:    bold ? 'bold 0.55 monospace' : '0.55 monospace',
                opacity: 0.9
            });
            line++;
        };

        // --- Title -----------------------------------------------------------
        text('📊 Colony Monitor', '#ffffff', true);

        // --- Tick ------------------------------------------------------------
        text(`Tick: ${Game.time.precision()}`, '#aaaaaa');

        // --- CPU -------------------------------------------------------------
        const cpuPercent = (100 * cpu.current / cpu.limit);
        const cpuColor   = cpuPercent > 80
            ? '#ff4444'
            : cpuPercent > 50
                ? '#ffaa00'
                : '#44ff44';
        text(
            `CPU: ${cpu.current.precision()}/${cpu.limit.precision()} ` +
            `(${cpuPercent.precision(1)}%)`,
            cpuColor
        );
        text(`Bucket: ${cpu.bucket.precision()}`, '#aaaaaa');

        // --- Memory ----------------------------------------------------------
        const memKB      = mem.current / 1024;
        const memLimitKB = mem.limit / 1024;
        const memPercent = 100 * mem.current / mem.limit;
        const memColor   = memPercent > 80
            ? '#ff4444'
            : memPercent > 50
                ? '#ffaa00'
                : '#44ff44';
        text(
            `MEM: ${memKB.precision()}/${memLimitKB.precision()}KB ` +
            `(${memPercent.precision(1)}%)`,
            memColor
        );

        // --- Separator -------------------------------------------------------
        text('─────────────────', '#555555');

        // --- Creep census ----------------------------------------------------
        text('Creeps (actual/target)', '#888888');
        for (const entry of census) {
            // Color the count red if under target, green if at or above
            const countColor = entry.actual < entry.target ? '#ff4444' : '#44ff44';
            const roleLabel  = entry.role.padEnd(10);
            text(`${roleLabel} ${entry.actual}/${entry.target}`, countColor);
        }
    },
};

module.exports = usageMonitor;