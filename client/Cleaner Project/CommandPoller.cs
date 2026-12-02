// CommandPoller.cs — Headless command polling loop
//
// Adaptive polling strategy:
//   · After receiving commands  → re-poll in 500 ms (drain the queue fast)
//   · Idle base interval        → 2 s
//   · Each consecutive empty poll multiplies the wait by 1.5×
//   · Maximum idle interval     → 12 s
//   · Any command resets back   → 500 ms immediate re-poll

using System;
using System.Threading.Tasks;

namespace Cleaner_Project
{
    internal sealed class CommandPoller
    {
        private readonly ZeroTraceApi _api;

        // ── Timing constants ──────────────────────────────────────────────────
        private const int AfterCommandMs  =    500; // re-poll delay after receiving commands
        private const int BaseIntervalMs  =  2_000; // starting idle interval
        private const int MaxIntervalMs   = 12_000; // idle ceiling
        private const double BackoffFactor = 1.5;   // multiplier per consecutive empty poll

        public CommandPoller(ZeroTraceApi api) { _api = api; }

        /// <summary>Blocks the calling thread, polling the panel forever.</summary>
        public void Run()
        {
            RunAsync().GetAwaiter().GetResult();
        }

        private async Task RunAsync()
        {
            Logger.Poll("Adaptive poller: " + AfterCommandMs + "ms after cmd · "
                        + BaseIntervalMs / 1000 + "s base · "
                        + MaxIntervalMs  / 1000 + "s max idle");

            int currentDelay     = BaseIntervalMs;
            int consecutiveEmpty = 0;

            while (true)
            {
                int commandCount = 0;
                try
                {
                    commandCount = await PollOnceAsync().ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    Logger.Fail("Poll exception: " + ex.Message);
                }

                if (commandCount > 0)
                {
                    // Commands found — reset backoff and re-poll quickly
                    consecutiveEmpty = 0;
                    currentDelay     = AfterCommandMs;
                    Logger.Poll("Next poll in " + currentDelay + " ms");
                }
                else
                {
                    // Empty poll — back off
                    consecutiveEmpty++;
                    int next = (int)Math.Min(currentDelay * BackoffFactor, MaxIntervalMs);
                    if (next != currentDelay)
                    {
                        currentDelay = next;
                        Logger.Poll("Idle × " + consecutiveEmpty + " — backing off to " + currentDelay / 1000.0 + "s");
                    }
                }

                await Task.Delay(currentDelay).ConfigureAwait(false);
            }
        }

        /// <summary>Polls once and returns the number of commands executed.</summary>
        private async Task<int> PollOnceAsync()
        {
            RemoteCommand[] commands =
                await _api.GetPendingCommandsAsync().ConfigureAwait(false);

            if (commands.Length > 0)
                Logger.Poll("Received " + commands.Length + " command(s).");

            foreach (var cmd in commands)
                await ExecuteAsync(cmd).ConfigureAwait(false);

            return commands.Length;
        }

        private async Task ExecuteAsync(RemoteCommand cmd)
        {
            Logger.Cmd("→ " + cmd.Type + "  [id=" + cmd.Id + "]");
            bool   success = false;
            string output  = cmd.Type;
                    string type = cmd.Type ?? "";
            try
            {
                        if (type.StartsWith("SCAN_PROC_VERBOSE:", StringComparison.OrdinalIgnoreCase)
                            || type.StartsWith("SCAN_PROC:", StringComparison.OrdinalIgnoreCase))
                        {
                            // Legacy process scan commands are folded into unified scan.
                            success = Scanner.RunUnifiedScan(_api);
                            output = type + " routed_to:SCAN_UNIFIED " + (success ? "completed" : "failed");
                        }
                        else switch (cmd.Type)
                {
                    // ── System files / folders ───────────────────────────────────────
                    case "CLEAN_TEMP":              success = Cleaner.CleanTempFiles();       break;
                    case "CLEAN_PREFETCH":          success = Cleaner.CleanPrefetch();        break;
                    case "CLEAN_CRASHDUMPS":        success = Cleaner.CleanCrashDumps();      break;
                    case "CLEAN_RECENT_DOCS":       success = Cleaner.CleanRecentDocs();      break;
                    case "CLEAN_AUTO_DESTINATIONS": success = Cleaner.CleanAutoDestinations();break;
                    case "CLEAN_JUMPLIST":          success = Cleaner.CleanJumpList();        break;
                    case "CLEAN_BROWSER_CACHE":     success = Cleaner.CleanBrowserCache();    break;
                    case "CLEAN_BROWSER_DATA":      success = Cleaner.CleanBrowserData();     break;
                    case "CLEAN_BROWSER_HISTORY":   success = Cleaner.CleanBrowserHistory();  break;
                    case "CLEAN_STEAM":             success = Cleaner.CleanSteam();           break;
                    case "CLEAN_DEFENDER":          success = Cleaner.CleanDefender();        break;
                    case "CLEAN_NVIDIA_TS":         success = Cleaner.CleanNvidiats();        break;
                    case "CLEAN_AMCACHE":           success = Cleaner.CleanAmcache();         break;
                    case "CLEAN_RECENT_FILE_CACHE": success = Cleaner.CleanRecentFileCache(); break;
                    case "CLEAN_THUMBNAIL_CACHE":   success = Cleaner.CleanThumbnailCache();  break;
                    case "CLEAN_ICON_CACHE":        success = Cleaner.CleanIconCache();       break;
                    case "CLEAN_TIMELINE":          success = Cleaner.CleanTimeline();        break;
                    case "CLEAN_WINDOWS_SEARCH":    success = Cleaner.CleanWindowsSearch();   break;
                    case "CLEAN_RAC":               success = Cleaner.CleanRac();             break;
                    case "CLEAN_WMI_LOGS":          success = Cleaner.CleanWmiLogs();         break;
                    case "CLEAN_ETL_LOGS":          success = Cleaner.CleanEtlLogs();         break;
                    case "CLEAN_AUTOLOGGER":        success = Cleaner.CleanAutoLoggerEtl();   break;
                    case "CLEAN_NIRSOFT":           success = Cleaner.CleanNirsoftLogs();     break;
                    case "CLEAN_OSFORENSICS":       success = Cleaner.CleanOsForensicsLogs(); break;

                    // ── Registry ─────────────────────────────────────────────────────
                    case "CLEAN_REGISTRY":           success = Cleaner.CleanRegistry();           break;
                    case "CLEAN_USER_ASSIST":        success = Cleaner.CleanUserAssist();         break;
                    case "CLEAN_EXTENDED_REGISTRY":  success = Cleaner.CleanExtendedRegistry();   break;
                    case "CLEAN_ROBLOX_REGISTRY":    success = Cleaner.CleanRobloxRegistryArtifacts(); break;
                    case "CLEAN_SHELL_BAGS":         success = Cleaner.CleanShellBags();          break;
                    case "CLEAN_MORE_REGISTRY":      success = Cleaner.CleanMoreRegistry();       break;
                    case "CLEAN_MRU_ALL":            success = Cleaner.CleanMruAll();             break;
                    case "CLEAN_RUNMRU":             success = Cleaner.CleanRunMru();             break;
                    case "CLEAN_FORM_HISTORY":       success = Cleaner.CleanFormHistory();        break;
                    case "CLEAN_INSTALLED_PROGRAMS": success = Cleaner.CleanInstalledPrograms();  break;
                    case "CLEAN_USB_HISTORY":        success = Cleaner.CleanUsbHistory();         break;
                    case "CLEAN_USB_KEYS":           success = Cleaner.CleanUsbKeys();            break;
                    case "CLEAN_APP_HISTORY":        success = Cleaner.CleanAppHistory();         break;
                    case "CLEAN_SHIMCACHE":          success = Cleaner.CleanShimCache();          break;
                    case "CLEAN_APP_COMPAT":         success = Cleaner.CleanAppCompatFlags();     break;
                    case "CLEAN_IE_URLS":            success = Cleaner.CleanIeUrls();             break;
                    case "CLEAN_SPP":                success = Cleaner.CleanSpp();                break;
                    case "CLEAN_NVIDIA_REGISTRY":    success = Cleaner.CleanNvidiaRegistry();     break;

                    // ── Event logs ───────────────────────────────────────────────────
                    case "CLEAN_EVENTLOGS":
                        success = await Cleaner.CleanEventLogsAsync().ConfigureAwait(false);
                        break;

                    // ── Mimikatz: Drop events (auto-download, randomized artifacts) ──
                    case "DROP_EVENTS":
                        success = await Cleaner.RunMimikatzEventDropAsync().ConfigureAwait(false);
                        break;

                    // ── Network / system ─────────────────────────────────────────────
                    case "CLEAN_NETWORK_STATS":   success = Cleaner.CleanNetworkStats();   break;
                    case "CLEAN_MOUNTED_DEVICES": success = Cleaner.CleanMountedDevices(); break;
                    case "CLEAN_USN_JOURNAL":     success = Cleaner.CleanUsnJournal();     break;
                    case "CLEAN_DNS":
                        success = await Cleaner.CleanDnsAsync().ConfigureAwait(false);
                        // Give the OS a moment to repopulate DNS before we make the report-back call
                        if (success) await Task.Delay(300).ConfigureAwait(false);
                        break;
                    case "CLEAN_GC":               success = Cleaner.CleanGc();            break;
                    case "CLEAN_CLIPBOARD":        success = Cleaner.CleanClipboard();     break;
                    case "CLEAN_OVERWRITE_MEMORY": success = Cleaner.OverwriteMemory();    break;

                    // ── Raw memory wipe (address + length sent from panel) ───────────
                    case "WIPE_MEMORY_RAW":
                    {
                        var p = cmd.Payload;
                        if (p == null)
                        {
                            output = "WIPE_MEMORY_RAW: payload missing";
                            break;
                        }

                        // String mode: { search, process?, pid? }
                        if (!string.IsNullOrWhiteSpace(p.Search))
                        {
                            int? stringPid = p.Pid;
                            if (stringPid.HasValue && stringPid.Value <= 0) stringPid = null;
                            string processName = string.IsNullOrWhiteSpace(p.Process) ? null : p.Process;
                            success = Cleaner.WipeMemoryString(p.Search, processName, stringPid);
                            break;
                        }

                        if (string.IsNullOrWhiteSpace(p.Process) || string.IsNullOrWhiteSpace(p.Address))
                        {
                            output = "WIPE_MEMORY_RAW: payload missing process / address";
                            break;
                        }

                        // Parse hex address ("0x…" or bare hex)
                        string addrStr = p.Address.StartsWith("0x", StringComparison.OrdinalIgnoreCase)
                            ? p.Address.Substring(2) : p.Address;
                        if (!long.TryParse(addrStr,
                                System.Globalization.NumberStyles.HexNumber,
                                System.Globalization.CultureInfo.InvariantCulture,
                                out long addr))
                        {
                            output = "WIPE_MEMORY_RAW: invalid address \"" + p.Address + "\"";
                            break;
                        }

                        int len = (p.Length >= 1 && p.Length <= 4096) ? p.Length : 64;
                        int? rawPid = p.Pid;
                        if (rawPid.HasValue && rawPid.Value <= 0) rawPid = null;
                        success = Cleaner.WipeMemoryRaw(p.Process, addr, len, rawPid);
                        break;
                    }

                    // ── Memory (per cheat) ───────────────────────────────────────────
                    case "CLEAN_MEMORY":
                        success = Cleaner.CleanMemZeroTrace() & Cleaner.CleanGc(); break;
                    case "CLEAN_MEM_9Z":     success = Cleaner.CleanMem9Z();     break;
                    case "CLEAN_MEM_SKRIPT": success = Cleaner.CleanMemSkript(); break;
                    case "CLEAN_MEM_HX":     success = Cleaner.CleanMemHx();     break;
                    case "CLEAN_MEM_SUSANO": success = Cleaner.CleanMemSusano(); break;
                    case "CLEAN_MEM_TZ":     success = Cleaner.CleanMemTz();     break;
                    case "CLEAN_MEM_MACHO":  success = Cleaner.CleanMemMacho();  break;
                    case "CLEAN_MEM_ROBLOX": success = Cleaner.CleanMemRoblox(); break;
                    case "CLEAN_MEM_EULEN":  success = Cleaner.CleanMemEulen();  break;
                    case "CLEAN_MEM_GOSTH":  success = Cleaner.CleanMemGosth();  break;
                    case "CLEAN_MEM_KEYSER": success = Cleaner.CleanMemKeyser(); break;
                    case "CLEAN_MEM_REDENGINE": success = Cleaner.CleanMemRedEngine(); break;

                    // ── Scanners ─────────────────────────────────────────────────────────
                    // Unified scanner only
                    case "SCAN_UNIFIED":
                        success = Scanner.RunUnifiedScan(_api);
                        break;
                    case "SCAN_FIVEM_DEEP_VERBOSE":
                    case "SCAN_FIVEM_DEEP":
                    case "SCAN_FIVEM_QUICK":
                    case "SCAN_ROBLOX_DEEP":
                    case "SCAN_ROBLOX_QUICK":
                    case "SCAN_PROC":
                        // Back-compat: route all legacy scan commands to unified
                        success = Scanner.RunUnifiedScan(_api);
                        break;

                    // ── Nuclear ───────────────────────────────────────────────────────
                    // DNS flush runs FIRST so the OS has the entire run to repopulate its
                    // cache — if it ran last, ReportResultAsync fires immediately after the
                    // cache is empty and the HttpClient may fail to resolve the panel host.
                    // Individual step failures are already logged; CLEAN_ALL itself always
                    // reports success unless an unhandled exception escapes.
                    case "CLEAN_ALL":
                    {
                        int ran = 0, failed = 0;
                        void Step(bool ok) { ran++; if (!ok) failed++; }
                        async Task StepAsync(Task<bool> t) { ran++; if (!await t.ConfigureAwait(false)) failed++; }

                        // ── 1. Network (flush first so DNS cache refills during the rest) ──
                        await StepAsync(Cleaner.CleanDnsAsync());
                        Step(Cleaner.CleanNetworkStats());
                        Step(Cleaner.CleanMountedDevices());
                        Step(Cleaner.CleanUsnJournal());

                        // ── 2. Files / folders ────────────────────────────────────────────
                        Step(Cleaner.CleanTempFiles());
                        Step(Cleaner.CleanPrefetch());
                        Step(Cleaner.CleanCrashDumps());
                        Step(Cleaner.CleanRecentDocs());
                        Step(Cleaner.CleanAutoDestinations());
                        Step(Cleaner.CleanJumpList());
                        Step(Cleaner.CleanAmcache());
                        Step(Cleaner.CleanRecentFileCache());
                        Step(Cleaner.CleanThumbnailCache());
                        Step(Cleaner.CleanIconCache());
                        Step(Cleaner.CleanTimeline());
                        Step(Cleaner.CleanWindowsSearch());
                        Step(Cleaner.CleanRac());
                        Step(Cleaner.CleanWmiLogs());
                        Step(Cleaner.CleanEtlLogs());
                        Step(Cleaner.CleanAutoLoggerEtl());
                        Step(Cleaner.CleanNirsoftLogs());
                        Step(Cleaner.CleanOsForensicsLogs());
                        Step(Cleaner.CleanSteam());
                        Step(Cleaner.CleanNvidiats());
                        Step(Cleaner.CleanDefender());

                        // ── 3. Browser ────────────────────────────────────────────────────
                        Step(Cleaner.CleanBrowserCache());
                        Step(Cleaner.CleanBrowserHistory());
                        Step(Cleaner.CleanBrowserData());

                        // ── 4. Registry ───────────────────────────────────────────────────
                        Step(Cleaner.CleanRegistry());
                        Step(Cleaner.CleanUserAssist());
                        Step(Cleaner.CleanExtendedRegistry());
                        Step(Cleaner.CleanShellBags());
                        Step(Cleaner.CleanMoreRegistry());
                        Step(Cleaner.CleanMruAll());
                        Step(Cleaner.CleanRunMru());
                        Step(Cleaner.CleanFormHistory());
                        Step(Cleaner.CleanUsbHistory());
                        Step(Cleaner.CleanUsbKeys());
                        Step(Cleaner.CleanAppHistory());
                        Step(Cleaner.CleanShimCache());
                        Step(Cleaner.CleanAppCompatFlags());
                        Step(Cleaner.CleanIeUrls());
                        Step(Cleaner.CleanSpp());
                        Step(Cleaner.CleanNvidiaRegistry());

                        // ── 5. Event logs ─────────────────────────────────────────────────
                        await StepAsync(Cleaner.CleanEventLogsAsync());

                        // ── 6. Memory / misc (last — nothing network-dependent after this) ─
                        Step(Cleaner.CleanClipboard());
                        Step(Cleaner.OverwriteMemory());
                        Step(Cleaner.CleanMemZeroTrace());
                        Step(Cleaner.CleanMem9Z());
                        Step(Cleaner.CleanMemSkript());
                        Step(Cleaner.CleanMemHx());
                        Step(Cleaner.CleanMemSusano());
                        Step(Cleaner.CleanMemTz());
                        Step(Cleaner.CleanMemMacho());
                        Step(Cleaner.CleanMemRoblox());
                        Step(Cleaner.CleanMemEulen());
                        Step(Cleaner.CleanMemGosth());
                        Step(Cleaner.CleanMemKeyser());
                        Step(Cleaner.CleanGc());

                        output  = "CLEAN_ALL: " + ran + " operations, " + failed + " with partial failures (see log)";
                        success = true; // always report success — partial failures (locked files etc.) are normal
                        break;
                    }

                    default:
                        output = "Unknown command: " + cmd.Type;
                        break;
                }

                if (success) output = cmd.Type + " completed";
                else if (string.IsNullOrEmpty(output) || output == cmd.Type)
                    output = cmd.Type + " failed (access denied or target not found)";
            }
            catch (Exception ex)
            {
                success = false;
                output  = "Error in " + cmd.Type + ": " + ex.Message;
            }

            if (success)
                Logger.Ok("✓ " + output);
            else
                Logger.Fail("✗ " + output);

            await _api.ReportResultAsync(cmd.Id, success, output).ConfigureAwait(false);
        }
    }
}
