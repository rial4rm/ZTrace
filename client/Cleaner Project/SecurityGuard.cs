using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;

namespace Cleaner_Project
{
    internal static class SecurityGuard
    {
        // Process-name fragments commonly used by reverse/debug tools.
        // We normalize candidate strings (remove spaces/dashes/underscores, lowercase)
        // to catch variants like "Cheat Engine", "cheat-engine", "cheat_engine", etc.
        private static readonly string[] ForbiddenNameFragments =
        {
            "cheatengine",
            "ida",
            "ida64",
            "idaq",
            "idaq64",
            "idag",
            "idag64",
            "x64dbg",
            "x32dbg",
            "ollydbg",
            "dnspy",
            "ghidra",
            "scylla",
            "processhacker",
            "wireshark",
            "fiddler",
            "fiddlerclassic",
            "burp",
            "burpsuite",
            "charles",
            "httpdebugger",
            "mitmproxy",
            "procmon",
            "procexp",
        };

        public static string[] FindForbiddenProcesses()
        {
            var hits = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            Process[] all;
            try { all = Process.GetProcesses(); }
            catch { return new string[0]; }

            foreach (var p in all)
            {
                string name = null;
                try { name = p.ProcessName; }
                catch { }
                finally
                {
                    try { p.Dispose(); } catch { }
                }

                if (string.IsNullOrWhiteSpace(name)) continue;
                string normalizedName = Normalize(name);
                string normalizedTitle = "";
                string normalizedExe = "";
                try { normalizedTitle = Normalize(p.MainWindowTitle ?? ""); } catch { }
                try
                {
                    // May throw for protected processes; best-effort only.
                    string file = p.MainModule?.FileName;
                    if (!string.IsNullOrWhiteSpace(file))
                        normalizedExe = Normalize(Path.GetFileNameWithoutExtension(file));
                }
                catch { }

                for (int i = 0; i < ForbiddenNameFragments.Length; i++)
                {
                    string needle = ForbiddenNameFragments[i];
                    if (normalizedName.Contains(needle) ||
                        normalizedTitle.Contains(needle) ||
                        normalizedExe.Contains(needle))
                    {
                        hits.Add(name);
                        break;
                    }
                }
            }

            return hits.OrderBy(x => x).ToArray();
        }

        private static string Normalize(string value)
        {
            if (string.IsNullOrEmpty(value)) return "";
            var sb = new StringBuilder(value.Length);
            for (int i = 0; i < value.Length; i++)
            {
                char c = char.ToLowerInvariant(value[i]);
                if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'))
                    sb.Append(c);
            }
            return sb.ToString();
        }
    }
}

