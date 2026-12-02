// Program.cs — Headless CLI entry point with dedicated console window.
//
// On exit (Ctrl+C, window close, or process kill):
//   1. Wipe ZeroTrace strings from memory a final time
//   2. Clear temp files
//   3. Schedule self-deletion via a delayed cmd one-liner

using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Threading.Tasks;

namespace Cleaner_Project
{
    internal static class Program
    {
        [DllImport("kernel32.dll")] private static extern bool AllocConsole();
        [DllImport("kernel32.dll")] private static extern bool SetConsoleTitle(string title);
        [DllImport("kernel32.dll")] private static extern IntPtr GetStdHandle(int nStdHandle);
        [DllImport("kernel32.dll")] private static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);
        [DllImport("kernel32.dll")] private static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);

        // SetConsoleCtrlHandler lets us catch Ctrl+C and window-close events
        private delegate bool ConsoleCtrlDelegate(int ctrlType);
        [DllImport("kernel32.dll")] private static extern bool SetConsoleCtrlHandler(ConsoleCtrlDelegate h, bool add);

        private const int CTRL_C_EVENT     = 0;
        private const int CTRL_CLOSE_EVENT = 2;
        private const int CTRL_LOGOFF      = 5;
        private const int CTRL_SHUTDOWN    = 6;

        // Keep a hard reference so the GC doesn't collect the delegate
        private static readonly ConsoleCtrlDelegate _ctrlHandler = OnConsoleEvent;
        private const int STD_INPUT_HANDLE = -10;
        private const uint ENABLE_QUICK_EDIT_MODE = 0x0040;
        private const uint ENABLE_EXTENDED_FLAGS  = 0x0080;
        private static int _securityTriggered = 0;

        [STAThread]
        static void Main(string[] args)
        {
            // Parse startup args first. If none are present, exit silently:
            // no console allocation, no banner, no logs.

            string licenseKey    = GetArg(args, "--license");
            string downloadToken = GetArg(args, "--token");
            bool disableLsassInInitialWipe = HasFlag(args, "--no-lsass-initial-wipe");
            bool hasAuthArg = !string.IsNullOrWhiteSpace(licenseKey) ||
                              !string.IsNullOrWhiteSpace(downloadToken);
            if (!hasAuthArg) return;

            // Ensure the cleaner runs with OS-level Administrator privileges.
            // If not elevated, relaunch self with elevation and exit this instance.
            try
            {
                bool isAdminEarly = new WindowsPrincipal(WindowsIdentity.GetCurrent())
                                        .IsInRole(WindowsBuiltInRole.Administrator);
                if (!isAdminEarly)
                {
                    string exePath = System.Reflection.Assembly.GetExecutingAssembly().Location;
                    string forwardedArgs = args == null || args.Length == 0 ? "" : string.Join(" ", args);
                    var psi = new ProcessStartInfo(exePath)
                    {
                        UseShellExecute = true,
                        Verb            = "runas",
                        Arguments       = forwardedArgs,
                        CreateNoWindow  = true,
                    };
                    Process.Start(psi);
                    return;
                }
            }
            catch
            {
                // If elevation fails (user cancels UAC), exit silently to avoid partial runs.
                return;
            }

            // Open a dedicated console window
            AllocConsole();
            SetConsoleTitle("ZeroTrace");
            DisableQuickEditMode();
            try
            {
                Console.OutputEncoding = System.Text.Encoding.UTF8;
                int w = Math.Min(130, Console.LargestWindowWidth);
                int h = Math.Min(50,  Console.LargestWindowHeight);
                Console.SetWindowSize(w, h);
                Console.SetBufferSize(w, 3000);
            }
            catch { }

            // Register exit handler (Ctrl+C, window X button, shutdown, logoff)
            SetConsoleCtrlHandler(_ctrlHandler, true);
            AppDomain.CurrentDomain.ProcessExit += (_, __) => RunExitRoutine();

            // ── Elevation check ────────────────────────────────────────────────
            bool isAdmin = new WindowsPrincipal(WindowsIdentity.GetCurrent())
                               .IsInRole(WindowsBuiltInRole.Administrator);
            if (isAdmin)
                Logger.Ok("Running as Administrator");
            else
                Logger.Warn("NOT running as Administrator — some operations will be skipped. Re-run as admin.");

            // ── Authenticate ───────────────────────────────────────────────────
            Logger.Info(!string.IsNullOrWhiteSpace(downloadToken)
                ? "Authenticating via download token..."
                : "Authenticating via license key...");

            var api = new ZeroTraceApi();
            AuthResult auth = !string.IsNullOrWhiteSpace(downloadToken)
                ? api.AuthWithDownloadTokenAsync(downloadToken).GetAwaiter().GetResult()
                : api.AuthAsync(licenseKey).GetAwaiter().GetResult();

            if (!auth.Success)
            {
                Logger.Fail("Auth failed: " + (auth.Message ?? "unknown error"));
                Logger.Warn("Exiting after auth failure.");
                return;
            }

            Logger.Banner(auth.Plan);
            Logger.Ok("Authenticated — plan: " + (auth.Plan ?? "standard") +
                      "  |  commands: " + (auth.AllowedCommands?.Length ?? 0));

            // Immediate anti-analysis gate before doing anything else.
            var forbiddenAtStart = SecurityGuard.FindForbiddenProcesses();
            if (forbiddenAtStart.Length > 0)
            {
                HandleSecurityViolationAndExit(api, "Forbidden process detected at startup", forbiddenAtStart);
                return;
            }

            // Continuous anti-analysis watchdog (independent from command polling cadence).
            _ = Task.Run(() => SecurityWatchdogLoop(api));
            // Silent keepalive ping loop for panel-side online detection (no DB writes).
            _ = Task.Run(() => PresencePingLoop(api));

            // ── Initial memory wipe ────────────────────────────────────────────
            Logger.Mem("Running initial memory wipe (zerotrace strings)...");
            bool includeLsassInInitialWipe = !disableLsassInInitialWipe;
            if (!includeLsassInInitialWipe)
                Logger.Warn("Initial wipe flag active: skipping lsass target.");
            try { MemoryCleaner.zerotrace(includeLsassInInitialWipe); }
            catch (Exception ex) { Logger.Fail("Memory wipe error: " + ex.Message); }

            // ── Start command polling (blocks until process is killed) ─────────
            Logger.Info("Starting command poller — adaptive polling active. Keep this window open.");
            Console.WriteLine();

            var poller = new CommandPoller(api);
            poller.Run(); // blocks here — exits only on process termination

        }

        // ── Exit routine ───────────────────────────────────────────────────────

        private static volatile bool _exitDone = false; // guard against double-run

        private static bool OnConsoleEvent(int ctrlType)
        {
            if (ctrlType == CTRL_C_EVENT     ||
                ctrlType == CTRL_CLOSE_EVENT ||
                ctrlType == CTRL_LOGOFF      ||
                ctrlType == CTRL_SHUTDOWN)
            {
                RunExitRoutine();
            }
            return false; // let Windows handle the actual termination
        }

        private static void RunExitRoutine()
        {
            if (_exitDone) return;
            _exitDone = true;

            try
            {
                Console.WriteLine();
                Logger.Info("── Exit routine ─────────────────────────────");

                // 1. Final memory wipe — scrub ZeroTrace strings before the process dies (includes browsers; tab may break if panel was still open)
                Logger.Mem("Final memory wipe (zerotrace strings, including browsers)...");
                try { MemoryCleaner.zerotrace(includeLsass: true, includeBrowserProcesses: true); }
                catch { }

                // 2. Clear temp files one last time
                Logger.File("Clearing temp files...");
                try { Cleaner.CleanTempFiles(); }
                catch { }

                // 5. Self-delete — via a temporary batch; also removes any leftover downloaded mimikatz.exe
                string exePath = System.Reflection.Assembly.GetExecutingAssembly().Location;
                Logger.Info("Scheduling self-deletion: " + exePath);
                try
                {
                    string baseDir = System.IO.Path.GetDirectoryName(exePath) ?? ".";
                    string batPath = System.IO.Path.Combine(System.IO.Path.GetTempPath(), System.IO.Path.GetRandomFileName() + ".bat");
                    string[] bat = new[]
                    {
                        "@echo off",
                        "setlocal enabledelayedexpansion",
                        "rem Delay to ensure this process fully exits",
                        "ping -n 3 127.0.0.1 >nul",
                        "rem Remove any leftover mimikatz.exe under the app directory (best-effort)",
                        "set \"BASEDIR=" + baseDir.Replace("\"", "\"\"") + "\"",
                        "for /r \"%BASEDIR%\" %%F in (mimikatz.exe) do del /f /q \"%%F\" >nul 2>&1",
                        "rem Rebuild SRU network stats (as before)",
                        "net stop DPS >nul 2>&1",
                        "del /f /q \"C:\\Windows\\System32\\sru\\*.*\" >nul 2>&1",
                        "net start DPS >nul 2>&1",
                        "rem Delete original executable",
                        "del /f /q \"" + exePath.Replace("\"", "\"\"") + "\"",
                        "rem Self-delete",
                        "del /f /q \"%~f0\""
                    };
                    System.IO.File.WriteAllLines(batPath, bat);
                    Process.Start(new ProcessStartInfo("cmd.exe", "/c \"" + batPath + "\"")
                    {
                        CreateNoWindow  = true,
                        UseShellExecute = false,
                    });
                }
                catch { }

                Logger.Ok("Exit routine complete.");
            }
            catch { }
        }

        // ── Helpers ────────────────────────────────────────────────────────────

        private static string GetArg(string[] args, string flag)
        {
            for (int i = 0; i < args.Length - 1; i++)
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase))
                    return args[i + 1].Trim('"', ' ');
            return null;
        }

        private static bool HasFlag(string[] args, string flag)
        {
            for (int i = 0; i < args.Length; i++)
                if (string.Equals(args[i], flag, StringComparison.OrdinalIgnoreCase))
                    return true;
            return false;
        }

        private static void DisableQuickEditMode()
        {
            try
            {
                IntPtr hStdin = GetStdHandle(STD_INPUT_HANDLE);
                if (hStdin == IntPtr.Zero || hStdin == (IntPtr)(-1)) return;
                if (!GetConsoleMode(hStdin, out uint mode)) return;

                // Keep extended flags enabled, but disable Quick Edit to prevent accidental console freeze.
                mode |= ENABLE_EXTENDED_FLAGS;
                mode &= ~ENABLE_QUICK_EDIT_MODE;
                SetConsoleMode(hStdin, mode);
            }
            catch { }
        }

        private static async Task SecurityWatchdogLoop(ZeroTraceApi api)
        {
            while (true)
            {
                try
                {
                    var hits = SecurityGuard.FindForbiddenProcesses();
                    if (hits.Length > 0)
                    {
                        HandleSecurityViolationAndExit(api, "Forbidden process detected during runtime", hits);
                        return;
                    }
                }
                catch { }

                await Task.Delay(1500).ConfigureAwait(false);
            }
        }

        private static async Task PresencePingLoop(ZeroTraceApi api)
        {
            while (true)
            {
                try { await api.PingAsync().ConfigureAwait(false); }
                catch { }
                await Task.Delay(5000).ConfigureAwait(false);
            }
        }

        private static void HandleSecurityViolationAndExit(ZeroTraceApi api, string reason, string[] hits)
        {
            // Ensure we only execute revoke+exit once even if multiple checks trigger concurrently.
            if (Interlocked.Exchange(ref _securityTriggered, 1) == 1) return;

            string list = (hits == null || hits.Length == 0) ? "unknown" : string.Join(", ", hits);
            Logger.Fail("Forbidden process(es) detected: " + list);
            Logger.Fail("Auto-revoking license via security policy.");
            try
            {
                api.ReportSecurityViolationAndRevokeAsync(reason, hits ?? new string[0]).GetAwaiter().GetResult();
            }
            catch { }

            Environment.Exit(0);
        }
    }
}
