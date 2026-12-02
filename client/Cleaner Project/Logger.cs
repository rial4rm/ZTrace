// Logger.cs — Colored, timestamped console output. No file I/O.
//
// Program.cs calls AllocConsole() so a dedicated window is always available.
// Every public method is thread-safe (lock on _sync).

using System;

namespace Cleaner_Project
{
    internal static class Logger
    {
        private static readonly object _sync = new object();
        private const int RuleWidth = 96;
        private static readonly string[] AsciiBanner =
        {
            " ________  _______   ________  ________  _________  ________  ________  ________  _______      ",
            "|\\_____  \\|\\  ___ \\ |\\   __  \\|\\   __  \\|\\___   ___\\\\   __  \\|\\   __  \\|\\   ____\\|\\  ___ \\     ",
            " \\|___/  /\\ \\   __/|\\ \\  \\|\\  \\ \\  \\|\\  \\|___ \\  \\_\\ \\  \\|\\  \\ \\  \\|\\  \\ \\  \\___|\\ \\   __/|    ",
            "     /  / /\\ \\  \\_|/_\\ \\   _  _\\ \\  \\\\\\  \\   \\ \\  \\ \\ \\   _  _\\ \\   __  \\ \\  \\    \\ \\  \\_|/__  ",
            "    /  /_/__\\ \\  \\_|\\ \\ \\  \\\\  \\\\ \\  \\\\\\  \\   \\ \\  \\ \\ \\  \\\\  \\\\ \\  \\ \\  \\ \\  \\____\\ \\  \\_|\\ \\ ",
            "   |\\________\\ \\_______\\ \\__\\\\ _\\\\ \\_______\\   \\ \\__\\ \\ \\__\\\\ _\\\\ \\__\\ \\__\\ \\_______\\ \\_______\\",
            "    \\|_______|\\|_______|\\|__|\\|__|\\|_______|    \\|__|  \\|__|\\|__|\\|__|\\|__|\\|_______|\\|_______|"
        };

        // ── Category writers ───────────────────────────────────────────────────

        public static void Auth(string msg) => Write("AUTH", ConsoleColor.Cyan,       msg);
        public static void Ok  (string msg) => Write("OK",   ConsoleColor.Green,      msg);
        public static void Fail(string msg) => Write("FAIL", ConsoleColor.Red,        msg);
        public static void Cmd (string msg) => Write("CMD",  ConsoleColor.Yellow,     msg);
        public static void File(string msg) => Write("FILE", ConsoleColor.DarkGray,   msg);
        public static void Mem (string msg) => Write("MEM",  ConsoleColor.Magenta,    msg);
        public static void Reg (string msg) => Write("REG",  ConsoleColor.DarkYellow, msg);
        public static void Info(string msg) => Write("INFO", ConsoleColor.White,      msg);
        public static void Poll(string msg) => Write("POLL", ConsoleColor.DarkCyan,   msg);
        public static void Warn(string msg) => Write("WARN", ConsoleColor.DarkYellow, msg);

        // ── Startup banner ─────────────────────────────────────────────────────

        public static void Banner(string plan)
        {
            lock (_sync)
            {
                try
                {
                    Console.ForegroundColor = ConsoleColor.Cyan;
                    Console.WriteLine();

                    foreach (string line in AsciiBanner)
                        Console.WriteLine(line);

                    Console.WriteLine();
                    DrawRule();
                    Console.ForegroundColor = ConsoleColor.White;
                    Console.WriteLine("  SESSION START  |  plan: {0}  |  {1:yyyy-MM-dd HH:mm:ss}",
                        string.IsNullOrWhiteSpace(plan) ? "standard" : plan.Trim(),
                        DateTime.Now);
                    Console.ForegroundColor = ConsoleColor.DarkGray;
                    Console.WriteLine("  LOG FORMAT     |  [HH:mm:ss] [TAG ] message");
                    DrawRule();
                    Console.ResetColor();
                    Console.WriteLine();
                }
                catch { }
            }
        }

        // ── Core ──────────────────────────────────────────────────────────────

        private static void Write(string tag, ConsoleColor color, string message)
        {
            lock (_sync)
            {
                try
                {
                    Console.ForegroundColor = ConsoleColor.DarkGray;
                    Console.Write("[{0:HH:mm:ss}] ", DateTime.Now);
                    Console.ForegroundColor = color;
                    Console.Write("[{0,-4}] ", (tag ?? "LOG").Trim().ToUpperInvariant());
                    Console.ResetColor();
                    Console.WriteLine(message ?? string.Empty);
                }
                catch { }
            }
        }

        private static void DrawRule()
        {
            Console.ForegroundColor = ConsoleColor.DarkGray;
            Console.WriteLine(new string('-', RuleWidth));
        }
    }
}
