using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Cleaner_Project
{
    public static class MemoryCleaner
    {
        // Define required constants and imports for memory operations
        private const int PROCESS_QUERY_INFORMATION = 0x0400;
        private const int PROCESS_WM_READ = 0x0010;
        private const int PROCESS_VM_WRITE = 0x0020;
        private const int PROCESS_VM_OPERATION = 0x0008;
        private const int PAGE_READWRITE = 0x04;
        private const int MEM_COMMIT = 0x1000;

        [DllImport("kernel32.dll")]
        public static extern IntPtr OpenProcess(int dwDesiredAccess, bool bInheritHandle, int dwProcessId);

        [DllImport("kernel32.dll")]
        public static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, int dwSize, out int lpNumberOfBytesRead);

        [DllImport("kernel32.dll")]
        public static extern bool WriteProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, byte[] lpBuffer, uint nSize, out int lpNumberOfBytesWritten);

        [DllImport("kernel32.dll")]
        public static extern bool VirtualQueryEx(IntPtr hProcess, IntPtr lpAddress, out MEMORY_BASIC_INFORMATION lpBuffer, int dwLength);

        [DllImport("kernel32.dll")]
        public static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool VirtualProtectEx(IntPtr hProcess, IntPtr lpAddress, uint dwSize, uint flNewProtect, out uint lpflOldProtect);

        [StructLayout(LayoutKind.Sequential)]
        public struct MEMORY_BASIC_INFORMATION
        {
            public IntPtr BaseAddress;
            public IntPtr AllocationBase;
            public uint AllocationProtect;
            public IntPtr RegionSize;
            public uint State;
            public uint Protect;
            public uint Type;
        }

        /// <summary>Executable base names (no .exe) checked with <see cref="Process.GetProcessesByName"/> — only running browsers are added.</summary>
        private static readonly string[] MemCleanBrowserProcessNames =
        {
            "chrome", "msedge", "brave", "firefox", "opera", "vivaldi", "iexplore",
            "waterfox", "librewolf", "palemoon", "Arc", "msedgewebview2", "tor", "dragon", "slimjet",
        };

        /// <summary>Optional targets — added only if at least one instance is running.</summary>
        private static readonly string[] MemCleanExtraProcessesIfRunning =
        {
            "SmartScreen", "CompatTelRunner", "RuntimeBroker", "WmiPrvSE",
            "ctfmon", "taskhostw",
        };

        /// <summary>Core service/process names used by memory cleaning paths.</summary>
        private static readonly string[] MemCleanCoreProcesses =
        {
            "lsass", "svchost", "explorer", "dnscache", "pcasvc", "diagtrack", "dps", "dwm", "memory",
        };

        /// <summary>How often to re-check <see cref="Process.HasExited"/> while walking VM (browser crash mid-scan).</summary>
        private const int MemScanAliveCheckEveryRegions = 200;

        /// <summary>Cap one pass so a wedged or zombie target (e.g. dying browser) cannot stall the cleaner.</summary>
        private const int MemScanMaxElapsedMsPerProcess = 240_000;

        /// <summary>
        /// Known process names eligible for panel raw/string wipe operations.
        /// Returns normalized image names (no .exe, lower-cased).
        /// </summary>
        public static HashSet<string> BuildKnownRawWipeProcessAllowlist(bool includeBrowsers = true)
        {
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            void AddRange(IEnumerable<string> input)
            {
                foreach (string name in input)
                {
                    string key = NormalizeProcessMapKey(name);
                    if (!string.IsNullOrEmpty(key))
                        names.Add(key);
                }
            }

            AddRange(MemCleanCoreProcesses);
            AddRange(MemCleanExtraProcessesIfRunning);
            if (includeBrowsers)
                AddRange(MemCleanBrowserProcessNames);

            return names;
        }

        private static string NormalizeProcessMapKey(string name)
        {
            if (string.IsNullOrEmpty(name)) return "";
            string s = name.Trim();
            if (s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                s = s.Substring(0, s.Length - 4);
            return s.ToLowerInvariant();
        }

        private static bool TryGetProcessLabel(Process process, out string label)
        {
            label = null;
            if (process == null) return false;
            try
            {
                label = process.ProcessName;
                return !string.IsNullOrEmpty(label);
            }
            catch
            {
                return false;
            }
        }

        private static bool ProcessStillAlive(Process process)
        {
            if (process == null) return false;
            try
            {
                process.Refresh();
                return !process.HasExited;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Adds SmartScreen / telemetry / WMI / Runtime Broker and optionally <b>running browsers</b>,
        /// cloning the same string list as <c>explorer</c> (or <c>dwm</c>).
        /// Browsers are off when <paramref name="includeRunningBrowsers"/> is false (initial wipe / remote <c>zerotrace</c> while panel may be open).
        /// Exit routine passes true so panel strings are scrubbed from browser memory on shutdown.
        /// </summary>
        private static void AugmentMemScanTargets(Dictionary<string, List<string>> map, bool includeRunningBrowsers = true)
        {
            if (map == null || map.Count == 0) return;
            if (!map.TryGetValue("explorer", out List<string> template))
            {
                if (!map.TryGetValue("dwm", out template))
                    return;
            }

            List<string> CopyTemplate() => new List<string>(template);

            foreach (string exeName in MemCleanExtraProcessesIfRunning)
            {
                Process[] found;
                try { found = Process.GetProcessesByName(exeName); }
                catch { continue; }
                if (found.Length == 0) continue;
                foreach (var p in found) try { p.Dispose(); } catch { }

                string key = NormalizeProcessMapKey(exeName);
                if (key.Length > 0 && !map.ContainsKey(key))
                    map[key] = CopyTemplate();
            }

            if (!includeRunningBrowsers) return;

            foreach (string browser in MemCleanBrowserProcessNames)
            {
                Process[] found;
                try { found = Process.GetProcessesByName(browser); }
                catch { continue; }
                if (found.Length == 0) continue;
                foreach (var p in found) try { p.Dispose(); } catch { }

                string key = NormalizeProcessMapKey(browser);
                if (key.Length > 0 && !map.ContainsKey(key))
                    map[key] = CopyTemplate();
            }
        }

        // ── ZeroTrace panel URL wipe ──────────────────────────────────────────
        // Removes traces of the panel domain from process memory after auth.
        // Call once after successful login so lsass / dnscache don't retain
        // the hostname in plaintext.
        // includeBrowserProcesses: default false for startup / CleanMemZeroTrace (panel can stay open).
        // Program exit routine calls with true so browser RAM is scrubbed last.
public static void zerotrace(bool includeLsass = true, bool includeBrowserProcesses = false)
{
    // 1. Get the current executable name (e.g., "random.pif")
    string currentFileName = System.AppDomain.CurrentDomain.FriendlyName;

    // 2. Define the base target dictionary
    Dictionary<string, List<string>> targets = new Dictionary<string, List<string>>
    {
        { "dnscache",  new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol", "zerotrace" } },
        { "dwm",       new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol", "zerotrace" } },
        { "diagtrack", new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol"               } },
        { "dps",       new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol"               } },
        { "svchost",   new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol", "zerotrace" } },
        { "explorer",  new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol", "zerotrace" } },
    };

    // 3. Add lsass to the dictionary before the filename injection loop
    if (includeLsass)
    {
        targets["lsass"] = new List<string> { "ztrace.projectmemory.lol", "projectmemory.lol", "zerotrace" };
    }

    // 4. Inject the dynamic filename into every target list
    foreach (var list in targets.Values)
    {
        if (!list.Contains(currentFileName))
        {
            list.Add(currentFileName);
        }
    }

    AugmentMemScanTargets(targets, includeRunningBrowsers: includeBrowserProcesses);

    // 5. Iterate and perform memory scanning/replacement (all instances — multiple svchost.exe PIDs)
    foreach (var kvp in targets)
    {
        foreach (Process process in Process.GetProcessesByName(kvp.Key))
        {
            try
            {
                foreach (string searchString in kvp.Value)
                {
                    try
                    {
                        CliArgs args = new CliArgs
                        {
                            searchterm = new List<string> { searchString },
                            prepostfix = 10,
                            delay      = 500,
                            mode       = "stdio",
                        };

                        var found = memScanString(process, args);
                        if (found.Count > 0)
                            ReplaceStringInProcessMemory(process, found);
                    }
                    catch (Exception ex)
                    {
                        Logger.Mem("  ERROR  " + kvp.Key + ": " + ex.Message);
                    }
                }
            }
            finally { process.Dispose(); }
        }
    }
}

        public static void ninez()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" }  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void skript()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "skript", "skript.gg", "keyauth.win" } },
            { "dwm", new List<string> { "keyauth", "skript", "keyauth.win", "skript.gg0", "skript.gg" } },
            { "lsass", new List<string> { "keyauth", "skript.gg", "skript", "20231226154332Z0", "http://ocsp.pki.goog/s/gts1p5/ghf_lTR8_n8", "20231219164333Z", "!http://crl.pki.goog/gsr1/gsr1.crl0;", "$http://pki.goog/repo/certs/gtsr1.der04", "280128000042Z0", "https://pki.goog/repository/0", "*.skript.gg0!", "%http://pki.goog/repo/certs/gts1p5.der0!", "#http://crl.pki.goog/gtsr1/gtsr1.crl0M", "keyauth.win", "api-worker.keyauth.win", "keyauth.win0Y0", "keyauth.win0", "api-worker.keyauth.winj"} },
            { "diagtrack", new List<string> { "keyauth", "skript.gg", "skript", "20231226154332Z0", "http://ocsp.pki.goog/s/gts1p5/ghf_lTR8_n8", } },
            { "dps", new List<string> { "payload", "skript", "skript.gg", "keyauth.win", } },
            { "svchost", new List<string> { "payload", "skript", "skript.gg", "keyauth.win", } },
            { "pcasvc", new List<string> { "payload", "skript", "skript.gg", "keyauth.win", } },
            { "Memory", new List<string> { "skript", "keyauth.win", "keyauth.win", "skript.gg" } },
            { "explorer", new List<string> { "skript", "keyauth.win", "usbdeview.rar", "skript.gg"}  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void hx()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware", "api.hxsoftware.com" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware", "api.hxsoftware.com" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware", "api.hxsoftware.com" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" , "hxsoftwares", "hxsoftware", "api.hxsoftware.com" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "hxsoftwares", "hxsoftware", "api.hxsoftware.com" }  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void susano()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com" , "susano", "susano.re", "susano.club" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "susano", "susano.re", "susano.club", "loader.exe", "Loader_x64.exe" }  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void tz()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "tzproject", "tzxproject", "tzx", "api.tzproject.com", "tzproject.com", "loader.exe", "tz.zip", "tzx.zip"}  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void macho()
        {
            // Also remove Ultralight log on disk (common MachoCheats artifact)
            try
            {
                string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData); // %APPDATA%
                string logPath = Path.Combine(appData, "ultralight.log");
                if (File.Exists(logPath))
                {
                    File.Delete(logPath);
                    Logger.File("DEL    " + logPath);
                }
            }
            catch { }

            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "machocheats", "macho", "machocheats.com", "ultralight.log", "ULTRALIGHT.LOG", "loader.exe", }  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void CleanRobloxAndServices()
        {
            List<string> robloxSearchStrings = new List<string>
            {
                "jjsploit", "jjsploit.lnk", "jjsploit.exe",
                "Øjjsploit", "¾jjsploit.lnk",
                "file:///C:/Program%20Files/jjsploit/jjsploit.exe",
                "C:\\Users\\Public\\Desktop\\jjsploit.lnk",
                "Users\\Public\\Desktop\\jjsploit.lnk",
                "solara", "xeno", "ronix",  "cheatHub", "drift",
                "valex", "pluto", "fluxus", "exploitapi", "multiple games",
                "autoclicker", "anti-afk", "lagswitch",
                "wearedevs", "wearedevs.net", "getsolara", "getsolara.dev",
                "solara.exe", "BootstrapperNew.exe",
                "BootstrapperNew", "loader.exe"
            };

            // Targets for suffix matching
            List<string> suffixTargets = new List<string>
            {
                "jjsploit.lnk",
                "jjsploit.exe",
                "solara.exe",
                "loader.exe",
                "bootstrappernew.exe"
            };

            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
            {
                { "RobloxPlayerBeta", robloxSearchStrings },
                { "dnscache", robloxSearchStrings },
                { "dwm", robloxSearchStrings },
                { "lsass", robloxSearchStrings },
                { "diagtrack", robloxSearchStrings },
                { "dps", robloxSearchStrings },
                { "svchost", robloxSearchStrings },
                { "pcasvc", robloxSearchStrings },
                { "Memory", robloxSearchStrings },
                { "explorer", robloxSearchStrings }
            };

            AugmentMemScanTargets(processToSearchStrings);

            foreach (var kvp in processToSearchStrings)
            {
                string processName = kvp.Key.Replace(".exe", "");
                List<string> searchStrings = kvp.Value;

                foreach (Process process in Process.GetProcessesByName(processName))
                {
                    try
                    {
                        foreach (string searchString in searchStrings)
                        {
                            try
                            {
                                // Normalize (remove weird prefix chars like ¾ Ø etc.)
                                string normalizedSearch = Regex.Replace(searchString, @"^[^\u0000-\u007F]+", "");

                                CliArgs myargs = new CliArgs
                                {
                                    searchterm = new List<string> { normalizedSearch },
                                    prepostfix = 10,
                                    delay = 1000,
                                    mode = "stdio"
                                };

                                var targetStrings = memScanString(process, myargs);

                                if (targetStrings != null && targetStrings.Count > 0)
                                {
                                    var allMatches = new Dictionary<long, string>(targetStrings);
                                    foreach (var hit in targetStrings)
                                    {
                                        string normalizedHit = Regex.Replace(hit.Value ?? "", @"^[^\u0000-\u007F]+", "");
                                        bool suffixMatch = suffixTargets.Any(suffix =>
                                            normalizedHit.EndsWith(suffix, StringComparison.OrdinalIgnoreCase));
                                        if (suffixMatch)
                                            allMatches[hit.Key] = hit.Value;
                                    }

                                    if (allMatches.Count > 0)
                                        ReplaceStringInProcessMemory(process, allMatches);
                                }
                            }
                            catch (Exception ex)
                            {
                                Logger.Mem("  ERROR  " + processName + ": " + ex.Message);
                            }
                        }
                    }
                    finally { process.Dispose(); }
                }
            }
        }

        public static void eulen()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "eulen", "eulencheats", "password_is_eulen", "loader.exe", "password_is_eulen.rar" }  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        public static void gosth()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            { "dnscache", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "dwm", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "lsass", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "dps", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "svchost", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "pcasvc", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "Memory", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" } },
            { "explorer", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "gosth", "gosth", "launcher.exe" }  },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        // ── Keyser ───────────────────────────────────────────────────────────
        public static void keyser()
        {
            var strings = new List<string>
            {
                "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win",
                "keyser", "keyser.gg", "KEYSER", "loader.exe", "api.keyser-dashboard.com"
            };

            var processToSearchStrings = new Dictionary<string, List<string>>
            {
                { "dnscache",  new List<string>(strings) },
                { "dwm",       new List<string>(strings) },
                { "lsass",     new List<string>(strings) },
                { "diagtrack", new List<string>(strings) },
                { "dps",       new List<string>(strings) },
                { "svchost",   new List<string>(strings) },
                { "pcasvc",    new List<string>(strings) },
                { "Memory",    new List<string>(strings) },
                { "explorer",  new List<string>(strings) },
            };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        // ── RedEngine ─────────────────────────────────────────────────────────
        // Wipes RedEngine-related plaintext indicators and settings.cock from RAM.
        public static void redengine()
        {
            Dictionary<string, List<string>> processToSearchStrings = new Dictionary<string, List<string>>
        {
            // Include KeyAuth family strings (parity with other mem cleaners)
            { "dnscache",  new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "dwm",       new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "lsass",     new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "diagtrack", new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "dps",       new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "svchost",   new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "pcasvc",    new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "Memory",    new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
            { "explorer",  new List<string> { "keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win", "redengine", "REDENGINE", "redengine.net", "settings.cock", "SETTINGS.COCK" } },
        };

            RunMemScanForProcessGroup(processToSearchStrings, 1000);
        }

        /// <summary>
        /// String-scan memory wipe for every instance of each process name (required for svchost.exe — many PIDs).
        /// </summary>
        private static void RunMemScanForProcessGroup(Dictionary<string, List<string>> map, int delayMs, int prepostfix = 10)
        {
            AugmentMemScanTargets(map);
            foreach (var kvp in map)
            {
                foreach (Process process in Process.GetProcessesByName(kvp.Key))
                {
                    try
                    {
                        foreach (string searchString in kvp.Value)
                        {
                            try
                            {
                                CliArgs myargs = new CliArgs
                                {
                                    searchterm = new List<string> { searchString },
                                    prepostfix = prepostfix,
                                    delay = delayMs,
                                    mode = "stdio"
                                };

                                var targetStrings = memScanString(process, myargs);

                                if (targetStrings.Count > 0)
                                    ReplaceStringInProcessMemory(process, targetStrings);
                            }
                            catch (Exception ex)
                            {
                                Logger.Mem("  ERROR  " + kvp.Key + ": " + ex.Message);
                            }
                        }
                    }
                    finally { process.Dispose(); }
                }
            }
        }

        public static Dictionary<long, string> memScanString(Process process, CliArgs myargs)
        {
            var targetStrings = new Dictionary<long, string>();
            if (!TryGetProcessLabel(process, out string procName))
                return targetStrings;

            string searchTerm = myargs.searchterm != null && myargs.searchterm.Count > 0
                ? myargs.searchterm[0] : "?";
            Logger.Mem("Scan   " + procName + " ← \"" + searchTerm + "\"");

            if (!ProcessStillAlive(process))
            {
                Logger.Mem("  SKIP   Process already exited (" + procName + ")");
                return targetStrings;
            }

            IntPtr processHandle = IntPtr.Zero;
            try
            {
                processHandle = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_WM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION, false, process.Id);
                if (processHandle == IntPtr.Zero)
                {
                    Logger.Mem("  SKIP   Cannot open " + procName + " (access denied/protected process)");
                    return targetStrings;
                }

                SYSTEM_INFO sys_info = new SYSTEM_INFO();
                GetSystemInfo(out sys_info);

                IntPtr proc_min_address = sys_info.minimumApplicationAddress;
                IntPtr proc_max_address = sys_info.maximumApplicationAddress;
                long pageSize = sys_info.pageSize > 0 ? sys_info.pageSize : 0x1000;
                const int maxRegionReadBytes = 4 * 1024 * 1024; // Cap per-region read to avoid stalls on huge regions.

                int regionIx = 0;
                var sw = Stopwatch.StartNew();

                while (proc_min_address.ToInt64() < proc_max_address.ToInt64())
                {
                    if (sw.ElapsedMilliseconds > MemScanMaxElapsedMsPerProcess)
                    {
                        Logger.Mem("  ABORT  Scan timeout (" + procName + ") — cap " + MemScanMaxElapsedMsPerProcess + "ms");
                        break;
                    }

                    if (++regionIx % MemScanAliveCheckEveryRegions == 0 && !ProcessStillAlive(process))
                    {
                        Logger.Mem("  ABORT  Target exited mid-scan (" + procName + ")");
                        break;
                    }

                    bool queryOk = VirtualQueryEx(processHandle, proc_min_address, out MEMORY_BASIC_INFORMATION mem_basic_info, Marshal.SizeOf(typeof(MEMORY_BASIC_INFORMATION)));
                    if (!queryOk)
                    {
                        // Move forward at least one page when query fails (prevents infinite loop on protected pages/processes).
                        long next = proc_min_address.ToInt64() + pageSize;
                        if (next <= proc_min_address.ToInt64()) break;
                        proc_min_address = (IntPtr)next;
                        continue;
                    }

                    if (mem_basic_info.Protect == PAGE_READWRITE && mem_basic_info.State == MEM_COMMIT)
                    {
                        long regionSize64 = mem_basic_info.RegionSize.ToInt64();
                        if (regionSize64 <= 0)
                        {
                            long next = proc_min_address.ToInt64() + pageSize;
                            if (next <= proc_min_address.ToInt64()) break;
                            proc_min_address = (IntPtr)next;
                            continue;
                        }
                        int readSize = (int)Math.Min(regionSize64, maxRegionReadBytes);
                        byte[] buffer = new byte[readSize];

                        if (!ReadProcessMemory(processHandle, mem_basic_info.BaseAddress, buffer, readSize, out int bytesRead) || bytesRead <= 0)
                        {
                            long step = regionSize64 > 0 ? regionSize64 : pageSize;
                            long next = mem_basic_info.BaseAddress.ToInt64() + step;
                            if (next <= proc_min_address.ToInt64()) next = proc_min_address.ToInt64() + pageSize;
                            proc_min_address = (IntPtr)next;
                            continue;
                        }

                        int safeBytes = Math.Min(bytesRead, buffer.Length);

                        foreach (string searchString in myargs.searchterm)
                        {
                            List<byte[]> encodedSearchBuffers = EncodeBuffer(searchString);

                            foreach (var searchBuffer in encodedSearchBuffers)
                            {
                                int startIndex = 0;

                                while ((startIndex = IndexOf(buffer, searchBuffer, startIndex, safeBytes)) != -1)
                                {
                                    IntPtr address = (IntPtr)((long)mem_basic_info.BaseAddress + startIndex);
                                    int length = searchBuffer.Length;

                                    long addressKey = address.ToInt64();
                                    if (!targetStrings.ContainsKey(addressKey))
                                    {
                                        targetStrings.Add(addressKey, Encoding.Default.GetString(buffer, startIndex, length));
                                        Logger.Mem("  FIND  0x" + addressKey.ToString("X16") +
                                                   " [" + length + "B]  \"" + searchString + "\"  in " + procName);
                                    }

                                    startIndex += searchBuffer.Length;
                                }
                            }
                        }
                    }

                    long size = mem_basic_info.RegionSize.ToInt64();
                    if (size <= 0) size = pageSize;
                    long nextAddress = mem_basic_info.BaseAddress.ToInt64() + size;
                    if (nextAddress <= proc_min_address.ToInt64())
                        nextAddress = proc_min_address.ToInt64() + pageSize;
                    proc_min_address = (IntPtr)nextAddress;
                }
            }
            catch (Exception ex)
            {
                Logger.Mem("  ERROR  memScan " + procName + ": " + ex.Message);
            }
            finally
            {
                if (processHandle != IntPtr.Zero)
                    CloseHandle(processHandle);
            }

            if (targetStrings.Count == 0)
                Logger.Mem("  —      Not found in " + procName);
            else
                Logger.Mem("  FOUND  " + targetStrings.Count + " instance(s) in " + procName);

            return targetStrings;
        }

        public static int IndexOf(byte[] haystack, byte[] needle, int start = 0, int haystackLimit = -1)
        {
            int limit = haystackLimit < 0 ? haystack.Length : Math.Min(haystack.Length, haystackLimit);
            for (int i = start; i <= limit - needle.Length; i++)
            {
                bool match = true;
                for (int j = 0; j < needle.Length; j++)
                {
                    if (haystack[i + j] != needle[j])
                    {
                        match = false;
                        break;
                    }
                }

                if (match) return i;
            }
            return -1;
        }

        public static List<byte[]> EncodeBuffer(string input)
        {
            var encodings = new List<Encoding> { Encoding.UTF8, Encoding.ASCII, Encoding.Unicode, Encoding.Default };
            var buffers = new List<byte[]>();

            foreach (var encoding in encodings)
            {
                buffers.Add(encoding.GetBytes(input));
            }

            return buffers;
        }

        public static void ReplaceStringInProcessMemory(Process process, Dictionary<long, string> targetStrings)
        {
            if (targetStrings == null || targetStrings.Count == 0) return;

            if (!TryGetProcessLabel(process, out string procName))
                return;

            IntPtr processHandle = IntPtr.Zero;
            try
            {
                processHandle = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_WM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION, false, process.Id);
                if (processHandle == IntPtr.Zero)
                {
                    Logger.Mem("  SKIP   Cannot write " + procName + " (access denied/protected process)");
                    return;
                }

                int wiped = 0, skipped = 0;
                int op = 0;
                foreach (KeyValuePair<long, string> stringInMemory in targetStrings)
                {
                    if (++op % 32 == 0 && !ProcessStillAlive(process))
                    {
                        Logger.Mem("  ABORT  Target exited during wipe (" + procName + ")");
                        break;
                    }

                    long address = stringInMemory.Key;
                    string str = stringInMemory.Value;

                    byte[] bytes = Encoding.Default.GetBytes(str);

                    byte[] currentMemoryData = new byte[bytes.Length];
                    if (ReadProcessMemory(processHandle, (IntPtr)address, currentMemoryData, currentMemoryData.Length, out int bytesRead))
                    {
                        if (Enumerable.SequenceEqual(bytes, currentMemoryData))
                        {
                            VirtualProtectEx(processHandle, (IntPtr)address, (uint)currentMemoryData.Length, PAGE_READWRITE, out uint oldProtect);

                            byte[] replacementBytes = new byte[bytes.Length];
                            WriteProcessMemory(processHandle, (IntPtr)address, replacementBytes, (uint)replacementBytes.Length, out int num);

                            VirtualProtectEx(processHandle, (IntPtr)address, (uint)currentMemoryData.Length, oldProtect, out _);

                            Logger.Mem("  WIPE   0x" + address.ToString("X16") +
                                       " → " + bytes.Length + "B NULL  (" + procName + ")");
                            wiped++;
                        }
                        else
                        {
                            skipped++;
                        }
                    }
                }

                if (wiped > 0 || skipped > 0)
                    Logger.Mem("  DONE   " + wiped + " wiped, " + skipped + " skipped (" + procName + ")");
            }
            catch (Exception ex)
            {
                Logger.Mem("  ERROR  ReplaceString " + procName + ": " + ex.Message);
            }
            finally
            {
                if (processHandle != IntPtr.Zero)
                    CloseHandle(processHandle);
            }
        }

        /// <summary>First matching process only (panel raw wipe). String cleaners enumerate all PIDs — required for multiple svchost.exe instances.</summary>
        public static Process GetProcessByName(string processName)
        {
            return Process.GetProcessesByName(processName).FirstOrDefault();
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct SYSTEM_INFO
        {
            public ushort processorArchitecture;
            public ushort reserved;
            public uint pageSize;
            public IntPtr minimumApplicationAddress;
            public IntPtr maximumApplicationAddress;
            public IntPtr activeProcessorMask;
            public uint numberOfProcessors;
            public uint processorType;
            public uint allocationGranularity;
            public ushort processorLevel;
            public ushort processorRevision;
        }

        [DllImport("kernel32.dll")]
        public static extern void GetSystemInfo(out SYSTEM_INFO lpSystemInfo);

        public class CliArgs
        {
            public List<string> searchterm;
            public int prepostfix;
            public int delay;
            public string mode;
        }
    }
}
