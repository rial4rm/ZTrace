using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;
using System.Linq;
using System.Text;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Diagnostics.Eventing.Reader;
using System.Text.RegularExpressions;

namespace Cleaner_Project
{
	internal static class Scanner
	{
		// ── SeDebugPrivilege (read-only parity) ──────────────────────────────────────────
		private static bool _debugPrivilegeEnabled = false;
		private const int SE_PRIVILEGE_ENABLED = 0x00000002;
		private const string SE_DEBUG_NAME = "SeDebugPrivilege";
		private const uint TOKEN_ADJUST_PRIVILEGES = 0x0020;
		private const uint TOKEN_QUERY = 0x0008;

		[StructLayout(LayoutKind.Sequential, Pack = 1)]
		private struct LUID { public uint LowPart; public int HighPart; }
		[StructLayout(LayoutKind.Sequential, Pack = 1)]
		private struct LUID_AND_ATTRIBUTES { public LUID Luid; public int Attributes; }
		[StructLayout(LayoutKind.Sequential, Pack = 1)]
		private struct TOKEN_PRIVILEGES { public int PrivilegeCount; public LUID_AND_ATTRIBUTES Privileges; }
		[DllImport("advapi32.dll", SetLastError = true)]
		private static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);
		[DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
		private static extern bool LookupPrivilegeValue(string lpSystemName, string lpName, out LUID lpLuid);
		[DllImport("advapi32.dll", SetLastError = true)]
		private static extern bool AdjustTokenPrivileges(IntPtr TokenHandle, bool DisableAllPrivileges, ref TOKEN_PRIVILEGES NewState, int BufferLength, IntPtr PreviousState, IntPtr ReturnLength);

		private static string[] GetUnifiedMemIndicators()
		{
			return new[]
			{
				// keyauth family
				"keyauth", "keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win",
				// skript family and known residual strings
				"skript", "skript.gg", "usbdeview.rar",
				// hx family
				"hxsoftwares", "hxsoftware", "api.hxsoftware.com",
				// susano family
				"susano", "susano.re", "susano.club", "Loader_x64.exe",
				// tz family
				"tzproject", "tzxproject", "api.tzproject.com", "tzproject.com", "tz.zip", "tzx.zip",
				// macho family
				"machocheats", "machocheats.com", "macho", "ultralight.log", "ULTRALIGHT.LOG",
				// eulen family
				"eulen", "eulencheats", "password_is_eulen", "password_is_eulen.rar",
				// gosth family
				"gosth",
				// keyser family
				"keyser", "keyser.gg", "KEYSER", "api.keyser-dashboard.com",
				// redengine family
				"redengine", "REDENGINE", "redengine.net",
				// common loader/file markers
				"loader.exe", "launcher.exe", "bootstrappernew.exe",
				// roblox ecosystem overlaps
				"jjsploit", "jjsploit.lnk", "jjsploit.exe",
				"Øjjsploit", "¾jjsploit.lnk",
				"file:///C:/Program%20Files/jjsploit/jjsploit.exe",
				"C:\\Users\\Public\\Desktop\\jjsploit.lnk",
				"Users\\Public\\Desktop\\jjsploit.lnk",
				"solara", "xeno", "ronix", "cheatHub",
				"valex", "pluto", "fluxus", "exploitapi", "multiple games",
				"autoclicker", "anti-afk", "lagswitch",
				"wearedevs", "wearedevs.net", "getsolara", "getsolara.dev", "getsolara.com",
				"solara.exe", "BootstrapperNew.exe", "BootstrapperNew", "XENO_CACHE.bin",
				// specific config filenames seen in memory
				"settings.cock", "SETTINGS.COCK",
				"readMe_EN.txt", "readMe_FR.txt", "README_EN.TXT", "README_FR.TXT",
			};
		}

		private static string[] GetUnifiedMemTargets()
		{
			var targets = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
			{
				// Core game + service targets used by unified scan.
				"FiveM", "GTA5", "CitizenFX", "RobloxPlayerBeta",
				"explorer", "dnscache", "dwm", "lsass", "diagtrack", "dps", "pcasvc", "svchost",
			};

			// Keep parity with MemoryCleaner optional process expansion, but only add if running.
			string[] optionalIfRunning =
			{
				"SmartScreen", "CompatTelRunner", "RuntimeBroker", "WmiPrvSE",
				"ctfmon", "taskhostw",
				"chrome", "msedge", "brave", "firefox", "opera", "vivaldi", "iexplore",
				"waterfox", "librewolf", "palemoon", "Arc", "msedgewebview2", "tor", "dragon", "slimjet",
			};
			foreach (var name in optionalIfRunning)
			{
				try
				{
					var running = Process.GetProcessesByName(name);
					bool hasAny = running != null && running.Length > 0;
					if (running != null) for (int i = 0; i < running.Length; i++) { try { running[i].Dispose(); } catch { } }
					if (hasAny) targets.Add(name);
				}
				catch { }
			}

			return targets.ToArray();
		}

		private static bool IsLikelyDnsDomain(string value)
		{
			if (string.IsNullOrWhiteSpace(value)) return false;
			string s = value.Trim();
			if (s.IndexOf(' ') >= 0 || s.IndexOf('\\') >= 0 || s.IndexOf('/') >= 0) return false;
			if (s.IndexOf('.') <= 0) return false;
			if (!Regex.IsMatch(s, @"^[A-Za-z0-9.-]+$")) return false;

			string lower = s.ToLowerInvariant();
			string[] nonDomainSuffixes =
			{
				".exe", ".dll", ".lnk", ".log", ".txt", ".rar", ".zip", ".bin", ".cock", ".crl", ".der"
			};
			for (int i = 0; i < nonDomainSuffixes.Length; i++)
			{
				if (lower.EndsWith(nonDomainSuffixes[i], StringComparison.Ordinal)) return false;
			}

			int lastDot = lower.LastIndexOf('.');
			if (lastDot <= 0 || lastDot >= lower.Length - 2) return false;
			return true;
		}

		private static string[] GetUnifiedDnsDomains()
		{
			var domains = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
			{
				// Keep explicit core domains for stability.
				"keyauth.win", "api.keyauth.com", "keyauth.com", "api-worker.keyauth.win",
			};

			foreach (var raw in GetUnifiedMemIndicators())
			{
				if (string.IsNullOrWhiteSpace(raw)) continue;
				string token = raw.Trim();

				if (token.IndexOf("://", StringComparison.OrdinalIgnoreCase) >= 0)
				{
					try
					{
						if (Uri.TryCreate(token, UriKind.Absolute, out Uri uri) && !string.IsNullOrWhiteSpace(uri.Host))
							domains.Add(uri.Host);
					}
					catch { }
					continue;
				}

				if (IsLikelyDnsDomain(token)) domains.Add(token);
			}

			return domains.ToArray();
		}

		private static bool IsBrowserLikeProcess(string processName)
		{
			if (string.IsNullOrWhiteSpace(processName)) return false;
			string p = processName.Trim().ToLowerInvariant();
			string[] browserLike =
			{
				"chrome", "msedge", "brave", "firefox", "opera", "vivaldi", "iexplore",
				"waterfox", "librewolf", "palemoon", "arc", "msedgewebview2", "tor", "dragon", "slimjet",
				"explorer"
			};
			for (int i = 0; i < browserLike.Length; i++)
			{
				if (p.Equals(browserLike[i], StringComparison.Ordinal)) return true;
			}
			return false;
		}

		private static bool IsGenericNoisyIndicator(string indicator)
		{
			if (string.IsNullOrWhiteSpace(indicator)) return true;
			string s = indicator.Trim().ToLowerInvariant();
			string[] noisy =
			{
				"payload", "tzx", "drift",
				"multiple games", "autoclicker", "anti-afk", "lagswitch",
			};
			for (int i = 0; i < noisy.Length; i++)
			{
				if (s.Equals(noisy[i], StringComparison.Ordinal)) return true;
			}
			return false;
		}

		private static bool ShouldAcceptMemoryHit(string processName, string indicator)
		{
			if (string.IsNullOrWhiteSpace(indicator)) return false;
			string s = indicator.Trim();
			string lower = s.ToLowerInvariant();

			if (IsGenericNoisyIndicator(lower)) return false;
			if (!IsBrowserLikeProcess(processName)) return true;

			// Browser/WebView/explorer memory is noisy; require stronger signal forms.
			if (lower.Contains(".") || lower.EndsWith(".exe", StringComparison.Ordinal) || lower.EndsWith(".dll", StringComparison.Ordinal))
				return true;

			string[] weakInBrowser =
			{
				"keyser", "macho", "susano", "eulen", "gosth", "ronix", "cheathub"
			};
			for (int i = 0; i < weakInBrowser.Length; i++)
			{
				if (lower.Equals(weakInBrowser[i], StringComparison.Ordinal)) return false;
			}

			return s.Length >= 8;
		}

		private static string WithReason(string artifact, string reason)
		{
			string baseText = artifact ?? "";
			string tag = string.IsNullOrWhiteSpace(reason) ? "detected" : reason.Trim();
			return baseText + " [reason=" + tag + "]";
		}

		private static void TryEnableSeDebugPrivilege()
		{
			if (_debugPrivilegeEnabled) return;
			IntPtr hToken;
			try
			{
				if (!OpenProcessToken(Process.GetCurrentProcess().Handle, TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, out hToken)) return;
				LUID luid;
				if (!LookupPrivilegeValue(null, SE_DEBUG_NAME, out luid)) return;
				var tp = new TOKEN_PRIVILEGES { PrivilegeCount = 1, Privileges = new LUID_AND_ATTRIBUTES { Luid = luid, Attributes = SE_PRIVILEGE_ENABLED } };
				if (!AdjustTokenPrivileges(hToken, false, ref tp, 0, IntPtr.Zero, IntPtr.Zero)) return;
				_debugPrivilegeEnabled = true;
			}
			catch { }
		}

		private sealed class ScanFinding
		{
			public string ArtifactType;
			public string Artifact;
			public string Group;
			public string Severity;
			public int Score;
		}

		private static ScanFinding NewFinding(string artifactType, string artifact, string group, string severity = "info", int score = 1)
		{
			return new ScanFinding
			{
				ArtifactType = artifactType,
				Artifact = artifact,
				Group = group,
				Severity = severity,
				Score = score
			};
		}

		private static string JsonFinding(ScanFinding finding)
		{
			if (finding == null) return JsonFinding("", "", "", "info", 0);
			return JsonFinding(finding.ArtifactType, finding.Artifact, finding.Group, finding.Severity, finding.Score);
		}

		private static List<string> DedupeFindings(IEnumerable<string> findings)
		{
			var unique = new List<string>();
			if (findings == null) return unique;
			var seen = new HashSet<string>(StringComparer.Ordinal);
			foreach (var f in findings)
			{
				if (!string.IsNullOrWhiteSpace(f) && seen.Add(f)) unique.Add(f);
			}
			return unique;
		}

		private static void PostFindings(ZeroTraceApi api, string resultType, string summary, List<string> uniqueFindings, string logScope = null)
		{
			if (api == null) return;
			var safeFindings = uniqueFindings ?? new List<string>();
			if (!string.IsNullOrWhiteSpace(logScope))
				LogFindingsList(safeFindings, logScope);
			api.PostScanResultAsync(resultType, summary, "[" + string.Join(",", safeFindings.ToArray()) + "]")
				.GetAwaiter().GetResult();
		}

		private static void DetectMachoLikeLoaders(List<string> findings, int maxFindings, long minBytes, long maxBytes, int maxHits)
		{
			if (findings == null) return;
			int hits = 0;
			string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
			string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
			string downloads = Path.Combine(user, "Downloads");
			string desktop = Path.Combine(user, "Desktop");
			string tempDir = Path.GetTempPath();
			string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
			string programFiles    = Environment.GetFolderPath	(Environment.SpecialFolder.ProgramFiles);
			string programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
			string programData     = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
			string prefetchDir     = @"C:\Windows\Prefetch";

			var roots = new[]
			{
				downloads, desktop, documents, tempDir,
				Path.Combine(localAppData, "FiveM", "FiveM.app"),
				Path.Combine(localAppData, "FiveM", "FiveM.app", "cache"),
				// Steam common (FiveM/GTA installs often here)
				Path.Combine(programFilesX86 ?? programFiles, "Steam", "steamapps", "common"),
				// NVIDIA folders (common drop locations)
				Path.Combine(programFiles, "NVIDIA Corporation"),
				Path.Combine(programFilesX86 ?? programFiles, "NVIDIA Corporation"),
				Path.Combine(programData, "NVIDIA Corporation"),
			};

			Regex fiveCharExe = new Regex(@"^[A-Z0-9]{5}\.exe$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
			Regex fiveCharDll = new Regex(@"^[A-Z0-9]{5}\.dll$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
			Regex fiveCharPf  = new Regex(@"^[A-Z0-9]{5}-.*\.pf$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

			foreach (var root in roots)
			{
				try
				{
					if (!Directory.Exists(root)) continue;
					// EXE heuristic (size-bounded)
					foreach (var file in SafeEnumFiles(root, "*.exe", max: 300))
					{
						string name = Path.GetFileName(file) ?? "";
						if (!fiveCharExe.IsMatch(name)) continue;
						long size = 0;
						try { size = new FileInfo(file).Length; } catch { size = 0; }
						if (size >= minBytes && size <= maxBytes)
						{
							string label = TruncatePath(file, 160) + " (" + (size / (1024 * 1024)) + " MB)";
							findings.Add(JsonFinding("file", WithReason(label, "random_5char_exe_size_window"), "unified:fivem", "high", 5));
							hits++;
							if (findings.Count >= maxFindings || hits >= maxHits) return;
						}
					}
					// DLL heuristic (no strict size, but often sizeable; still apply loose floor of 5MB)
					foreach (var file in SafeEnumFiles(root, "*.dll", max: 200))
					{
						string name = Path.GetFileName(file) ?? "";
						if (!fiveCharDll.IsMatch(name)) continue;
						long size = 0;
						try { size = new FileInfo(file).Length; } catch { size = 0; }
						if (size >= 5_000_000L) // ~5 MB or more
						{
							string label = TruncatePath(file, 160) + " (" + (size / (1024 * 1024)) + " MB)";
							findings.Add(JsonFinding("file", WithReason(label, "random_5char_dll_large"), "unified:fivem", "medium", 3));
							hits++;
							if (findings.Count >= maxFindings || hits >= maxHits) return;
						}
					}
					if (findings.Count >= maxFindings || hits >= maxHits) return;
				}
				catch { }
			}

			// Prefetch sweep for 5-char names (high-signal loader pattern)
			try
			{
				if (Directory.Exists(prefetchDir))
				{
					int pfHits = 0;
					foreach (var file in Directory.GetFiles(prefetchDir, "*.pf"))
					{
						string baseName = Path.GetFileName(file) ?? "";
						if (fiveCharPf.IsMatch(baseName))
						{
							findings.Add(JsonFinding("prefetch", WithReason(baseName, "random_5char_prefetch"), "unified:fivem", "medium", 2));
							pfHits++;
							if (findings.Count >= maxFindings || pfHits >= Math.Max(8, maxHits / 2)) break;
						}
					}
				}
			}
			catch { }
		}

		private static void DetectSusanoLoaderX64(List<string> findings, int maxFindings, long minBytes, long maxBytes, int maxHits)
		{
			if (findings == null) return;
			int hits = 0;
			string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
			string downloads = Path.Combine(user, "Downloads");
			string desktop = Path.Combine(user, "Desktop");
			string tempDir = Path.GetTempPath();
			string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
			string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
			string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
			string publicDesktop = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);

			var roots = new[]
			{
				downloads, desktop, tempDir, documents, appData, localAppData, publicDesktop
			};

			foreach (var root in roots)
			{
				try
				{
					if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root)) continue;
					foreach (var file in SafeEnumFiles(root, "Loader_x64.exe", max: 120))
					{
						long size = 0;
						try { size = new FileInfo(file).Length; } catch { size = 0; }
						if (size < minBytes || size > maxBytes) continue;

						string label = TruncatePath(file, 160) + " (" + (size / (1024 * 1024)) + " MB)";
						findings.Add(JsonFinding("file", WithReason(label, "loader_x64_exact_name_size_window"), "unified:susano", "high", 5));
						hits++;
						if (findings.Count >= maxFindings || hits >= maxHits) return;
					}
				}
				catch { }
				if (findings.Count >= maxFindings || hits >= maxHits) return;
			}

			try
			{
				string prefetchDir = @"C:\Windows\Prefetch";
				if (Directory.Exists(prefetchDir))
				{
					foreach (var file in Directory.GetFiles(prefetchDir, "LOADER_X64*.pf"))
					{
						string baseName = Path.GetFileName(file) ?? "";
						findings.Add(JsonFinding("prefetch", WithReason(baseName, "loader_x64_prefetch"), "unified:susano", "medium", 3));
						hits++;
						if (findings.Count >= maxFindings || hits >= maxHits) break;
					}
				}
			}
			catch { }
		}
		// ---- Internals to share quick/deep logic without code bloat -----------------------

		private static void RunFiveMQuickCore(List<string> findings, int maxFindings, bool deepMode)
		{
			// Extend existing quick implementation by calling the same blocks but with higher caps/paths
			// 1) Processes: add more potential CitizenFX child names if deepMode
			try
			{
				string[] procTargets = deepMode
					? new[] { "FiveM", "GTA5", "CitizenFX", "FiveM_b2189_GTAProcess", "conhost", "cmd" }
					: new[] { "FiveM", "GTA5", "CitizenFX", "FiveM_b2189_GTAProcess" };
				int seen = 0;
				foreach (var p in Process.GetProcesses())
				{
					string name = null;
					try { name = p.ProcessName; } catch { }
					finally { try { p.Dispose(); } catch { } }
					if (string.IsNullOrWhiteSpace(name)) continue;
					for (int i = 0; i < procTargets.Length; i++)
					{
						if (name.IndexOf(procTargets[i], StringComparison.OrdinalIgnoreCase) >= 0)
						{
							findings.Add(JsonFinding("process", name, "fivem:proc", "info", 1));
							seen++;
							break;
						}
					}
					if (findings.Count >= maxFindings || seen >= 16) break;
				}
			}
			catch { }

			// 2) Prefetch: same as quick (already in main quick path)
			// 3) Hotpaths: deeper traversal if deepMode (two levels) and extra dirs
			try
			{
				string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
				string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
				string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
				string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
				string tempDir = Path.GetTempPath();

				var extra = deepMode ? new[] {
					Path.Combine(localAppData, "DigitalEntitlements"),
					Path.Combine(localAppData, "FiveM", "FiveM.app", "data"),
				} : Array.Empty<string>();

				var hotpaths = new List<string>(new[] {
					Path.Combine(localAppData, "FiveM", "FiveM.app"),
					Path.Combine(localAppData, "FiveM", "FiveM.app", "cache"),
					Path.Combine(localAppData, "FiveM", "FiveM.app", "logs"),
					Path.Combine(localAppData, "FiveM", "FiveM.app", "crashes"),
					Path.Combine(appData, "CitizenFX"),
					tempDir,
					Path.Combine(user, "Desktop"),
					Path.Combine(user, "Downloads"),
					Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory),
					Path.Combine(documents, "Macho")
				});
				hotpaths.AddRange(extra);

				string[] fileIndicators = { "macho", "tz", "9z", "hx", "susano", "eulen", "gosth", "keyser", "redengine", "ultralight.log", "loader.exe", "Loader_x64.exe", "launcher.exe", "bootstrappernew.exe" };

				int hotAdded = 0;
				foreach (var root in hotpaths.Where(d => !string.IsNullOrWhiteSpace(d)))
				{
					try
					{
						if (!Directory.Exists(root)) continue;
						// Presence hit for signature directories
						string baseDir = Path.GetFileName(root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)) ?? "";
						string[] sigDirs = { "Macho" };
						for (int i = 0; i < sigDirs.Length; i++)
						{
							if (baseDir.Equals(sigDirs[i], StringComparison.OrdinalIgnoreCase))
							{
								findings.Add(JsonFinding("dir", TruncatePath(root, 160), "fivem:hotpath", "medium", 2));
								break;
							}
						}
						// Note: autoexec is treated as Roblox-only; no autoexec flagging for FiveM

						// Shallow + second-level files if deep
						foreach (var file in SafeEnumFiles(root, "*", max: deepMode ? 120 : 50))
						{
							string name = Path.GetFileName(file) ?? "";
							for (int i = 0; i < fileIndicators.Length; i++)
							{
								if (name.IndexOf(fileIndicators[i], StringComparison.OrdinalIgnoreCase) >= 0)
								{
									findings.Add(JsonFinding("file", TruncatePath(file, 160), "fivem:hotpath", "high", 4));
									hotAdded++;
									break;
								}
							}
							if (findings.Count >= maxFindings || hotAdded >= (deepMode ? 96 : 48)) break;
						}
					}
					catch { }
					if (findings.Count >= maxFindings || hotAdded >= (deepMode ? 96 : 48)) break;
				}

				// Special exact-name sweep (dynamic paths): settings.cock, readMe_EN.txt, readMe_FR.txt, cfg
				if (findings.Count < maxFindings)
				{
					string[] names = { "settings.cock", "readme_en.txt", "readme_fr.txt", "cfg" };
					var nameRoots = new[]
					{
						Path.Combine(user, "Desktop"),
						Path.Combine(user, "Documents"),
						Path.Combine(user, "Downloads"),
						user,
					};
					SweepExactNames(findings, maxFindings, nameRoots, names, "fivem:hotpath", deepMode ? 3 : 2, deepMode ? 250 : 120);
				}
			}
			catch { }

			// 4) Registry: sample more keys if deepMode
			try
			{
				string[] baseKeys = {
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\OpenSavePidlMRU",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\LastVisitedPidlMRU",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU"
				};
				string[] extraKeys = deepMode ? new[] {
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\FeatureUsage\AppSwitched",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\FeatureUsage\ShowJumpView"
				} : Array.Empty<string>();

				foreach (var k in baseKeys.Concat(extraKeys))
					MarkRegPresence(findings, Registry.CurrentUser, k, "fivem:reg");
			}
			catch { }
		}

		private static void RunRobloxQuickCore(List<string> findings, int maxFindings, bool deepMode)
		{
			// Build on existing Roblox quick paths: add deeper hotpaths if deepMode
			try
			{
				string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
				string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
				string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
				string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
				string tempDir = Path.GetTempPath();
				var hotpaths = new List<string>(new[] {
					Path.Combine(localAppData, "Xeno"),
					Path.Combine(localAppData, "Solara"),
					Path.Combine(localAppData, "SolaraTab"),
					Path.Combine(localAppData, "SolaraWebView2"),
					Path.Combine(documents, "Macho"),
					Path.Combine(documents, "jjsploit"),
					tempDir,
					Path.Combine(user, "Desktop"),
					Path.Combine(user, "Downloads"),
					Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory)
				});

				string[] fileIndicators = { "jjsploit", "bootstrappernew", "solara", "xeno", "fluxus", "valex", "pluto", "loader" };
				int hotAdded = 0;
				foreach (var root in hotpaths)
				{
					try
					{
						if (!Directory.Exists(root)) continue;
						// Presence hit for signature directories
						string baseDir = Path.GetFileName(root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)) ?? "";
						string[] sigDirs = { "Macho", "jjsploit", "Xeno", "Solara", "SolaraTab", "SolaraWebView2" };
						for (int i = 0; i < sigDirs.Length; i++)
						{
							if (baseDir.Equals(sigDirs[i], StringComparison.OrdinalIgnoreCase))
							{
								findings.Add(JsonFinding("dir", TruncatePath(root, 160), "roblox:hotpath", "medium", 2));
								break;
							}
						}
						foreach (var dir in SafeEnumDirectories(root, max: deepMode ? 80 : 40))
						{
							string name = Path.GetFileName(dir) ?? "";
							if (name.IndexOf("autoexec", StringComparison.OrdinalIgnoreCase) >= 0)
								findings.Add(JsonFinding("dir", TruncatePath(dir, 160), "roblox:autoexec", "medium", 2));
							if (findings.Count >= maxFindings) break;
							if (deepMode)
							{
								foreach (var sub in SafeEnumDirectories(dir, max: 40))
								{
									string n2 = Path.GetFileName(sub) ?? "";
									if (n2.IndexOf("autoexec", StringComparison.OrdinalIgnoreCase) >= 0)
										findings.Add(JsonFinding("dir", TruncatePath(sub, 160), "roblox:autoexec", "medium", 2));
									if (findings.Count >= maxFindings) break;
								}
							}
						}
						foreach (var file in SafeEnumFiles(root, "*", max: deepMode ? 120 : 60))
						{
							string name = Path.GetFileName(file) ?? "";
							for (int i = 0; i < fileIndicators.Length; i++)
							{
								if (name.IndexOf(fileIndicators[i], StringComparison.OrdinalIgnoreCase) >= 0)
								{
									findings.Add(JsonFinding("file", TruncatePath(file, 160), "roblox:hotpath", "high", 4));
									hotAdded++;
									break;
								}
							}
							if (findings.Count >= maxFindings || hotAdded >= (deepMode ? 96 : 48)) break;
						}
					}
					catch { }
					if (findings.Count >= maxFindings || hotAdded >= (deepMode ? 96 : 48)) break;
				}

				// Special exact-name sweep (dynamic paths)
				if (findings.Count < maxFindings)
				{
					string userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
					string[] names = { "settings.cock", "readme_en.txt", "readme_fr.txt", "cfg" };
					var nameRoots = new[]
					{
						Path.Combine(userProfile, "Desktop"),
						Path.Combine(userProfile, "Documents"),
						Path.Combine(userProfile, "Downloads"),
						userProfile,
					};
					SweepExactNames(findings, maxFindings, nameRoots, names, "roblox:hotpath", deepMode ? 3 : 2, deepMode ? 250 : 120);
				}
			}
			catch { }
		}

		private static void SweepExactNames(List<string> findings, int maxFindings, IEnumerable<string> roots, string[] targetNames, string group, int maxDepth, int maxHits)
		{
			if (findings == null || targetNames == null || roots == null) return;
			int hits = 0;
			HashSet<string> nameSet = new HashSet<string>(targetNames.Select(n => n.ToLowerInvariant()));

			foreach (var root in roots)
			{
				if (string.IsNullOrWhiteSpace(root)) continue;
				if (!Directory.Exists(root)) continue;
				try
				{
					// Depth 0
					if (ScanLevel(findings, root, nameSet, group, ref hits, maxHits, maxFindings)) return;
					if (maxDepth <= 0) continue;

					// Depth 1
					foreach (var d1 in SafeEnumDirectories(root, 100))
					{
						if (ScanLevel(findings, d1, nameSet, group, ref hits, maxHits, maxFindings)) return;
					}
					if (maxDepth <= 1) continue;

					// Depth 2 (and optionally 3)
					foreach (var d1 in SafeEnumDirectories(root, 60))
					{
						foreach (var d2 in SafeEnumDirectories(d1, 60))
						{
							if (ScanLevel(findings, d2, nameSet, group, ref hits, maxHits, maxFindings)) return;
							if (maxDepth > 2)
							{
								foreach (var d3 in SafeEnumDirectories(d2, 40))
								{
									if (ScanLevel(findings, d3, nameSet, group, ref hits, maxHits, maxFindings)) return;
								}
							}
						}
					}
				}
				catch { }
				if (findings.Count >= maxFindings || hits >= maxHits) return;
			}
		}

		private static bool ScanLevel(List<string> findings, string dir, HashSet<string> nameSet, string group, ref int hits, int maxHits, int maxFindings)
		{
			foreach (var f in SafeEnumFiles(dir, "*", 200))
			{
				string name = Path.GetFileName(f) ?? "";
				if (nameSet.Contains(name.ToLowerInvariant()))
				{
					findings.Add(JsonFinding("file", TruncatePath(f, 160), group, "high", 4));
					hits++;
					if (hits >= maxHits || findings.Count >= maxFindings) return true;
				}
			}
			return findings.Count >= maxFindings || hits >= maxHits;
		}
		/// <summary>
		/// Targeted process scan: bounded memory-indicator pass and safe module-name sweep.
		/// Results are deduplicated and posted as PROC_QUICK:&lt;process&gt;.
		/// </summary>
		public static bool RunProcQuick(ZeroTraceApi api, string processName)
		{
			Logger.Mem("[SCAN] PROC_QUICK legacy route → UNIFIED (" + processName + ")");
			return RunUnifiedScan(api);
		}

		/// <summary>Verbose variant: same scan; memScanString outputs per-string logs.</summary>
		public static bool RunProcQuickVerbose(ZeroTraceApi api, string processName)
		{
			Logger.Mem("[SCAN] PROC_QUICK_VERBOSE legacy route → UNIFIED (" + processName + ")");
			return RunUnifiedScan(api);
		}

		/// <summary>
		/// Read-only scan across all running processes using the consolidated indicator set.
		/// Mirrors MemoryCleaner breadth but does not write; deduped results.
		/// Trigger with SCAN_PROC:* (or ALL).
		/// </summary>
		public static bool RunAllProcesses(ZeroTraceApi api)
		{
			Logger.Mem("[SCAN] PROC_ALL legacy route → UNIFIED");
			return RunUnifiedScan(api);
		}
		/// <summary>Legacy alias retained for backward compatibility; routes to unified scan.</summary>
		public static bool RunRobloxQuick(ZeroTraceApi api)
		{
			Logger.Mem("[SCAN] ROBLOX_QUICK legacy route → UNIFIED");
			return RunUnifiedScan(api);
		}
		/// <summary>Legacy alias retained for backward compatibility; routes to unified scan.</summary>
		public static bool RunFiveMQuick(ZeroTraceApi api)
		{
			Logger.Mem("[SCAN] FIVEM_QUICK legacy route → UNIFIED");
			return RunUnifiedScan(api);
		}

		private static IEnumerable<string> SafeEnumFiles(string root, string searchPattern, int max)
		{
			var results = new List<string>(max);
			int count = 0;
			List<string> topFiles = null;
			try { topFiles = Directory.EnumerateFiles(root, searchPattern, SearchOption.TopDirectoryOnly).ToList(); }
			catch { topFiles = new List<string>(); }
			foreach (var f in topFiles)
			{
				results.Add(f);
				if (++count >= max) return results;
			}

			// one level deep
			List<string> dirs = null;
			try { dirs = Directory.EnumerateDirectories(root, "*", SearchOption.TopDirectoryOnly).ToList(); }
			catch { dirs = new List<string>(); }

			foreach (var dir in dirs)
			{
				List<string> files = null;
				try { files = Directory.EnumerateFiles(dir, searchPattern, SearchOption.TopDirectoryOnly).ToList(); }
				catch { files = new List<string>(); }
				foreach (var f in files)
				{
					results.Add(f);
					if (++count >= max) return results;
				}
				if (count >= max) break;
			}

			return results;
		}

		private static DateTime SafeGetLastWrite(string path)
		{
			try { return File.GetLastWriteTime(path); }
			catch { return DateTime.MinValue; }
		}

		private static IEnumerable<string> SafeEnumDirectories(string root, int max)
		{
			var results = new List<string>(max);
			int count = 0;
			List<string> dirs = null;
			try { dirs = Directory.EnumerateDirectories(root, "*", SearchOption.TopDirectoryOnly).ToList(); }
			catch { dirs = new List<string>(); }
			foreach (var d in dirs)
			{
				results.Add(d);
				if (++count >= max) return results;
			}
			return results;
		}

		private static string TruncatePath(string path, int max)
		{
			if (string.IsNullOrEmpty(path) || path.Length <= max) return path ?? "";
			return "…" + path.Substring(path.Length - Math.Max(0, max - 1));
		}

		private static string RunProcessCapture(string fileName, string arguments)
		{
			try
			{
				var psi = new ProcessStartInfo(fileName, arguments)
				{
					UseShellExecute = false,
					RedirectStandardOutput = true,
					CreateNoWindow = true
				};
				using (var p = Process.Start(psi))
				{
					if (p == null) return null;
					string stdout = p.StandardOutput.ReadToEnd();
					if (!p.WaitForExit(2000)) { try { p.Kill(); } catch { } }
					return stdout;
				}
			}
			catch { return null; }
		}

		private static bool IsExecutableLikePath(string path)
		{
			if (string.IsNullOrWhiteSpace(path)) return false;
			string p = path.Trim().ToLowerInvariant();
			return p.EndsWith(".exe", StringComparison.Ordinal)
				|| p.EndsWith(".dll", StringComparison.Ordinal)
				|| p.EndsWith(".com", StringComparison.Ordinal)
				|| p.EndsWith(".bat", StringComparison.Ordinal)
				|| p.EndsWith(".cmd", StringComparison.Ordinal)
				|| p.EndsWith(".msi", StringComparison.Ordinal);
		}

		private static bool TryClassifyAmcacheSuspiciousExecutable(string exePath, out string reason)
		{
			reason = null;
			if (string.IsNullOrWhiteSpace(exePath)) return false;

			string file = null;
			try { file = Path.GetFileName(exePath)?.ToLowerInvariant(); } catch { file = null; }
			if (string.IsNullOrWhiteSpace(file)) return false;
			string baseName = null;
			try { baseName = Path.GetFileNameWithoutExtension(file)?.ToLowerInvariant(); } catch { baseName = file; }
			if (string.IsNullOrWhiteSpace(baseName)) baseName = file;

			// Explicit loader names requested.
			if (file.Equals("bootstrappernew.exe", StringComparison.Ordinal) || file.Equals("bootstrappermew.exe", StringComparison.Ordinal))
			{
				reason = "amcache_bootstrapper_loader_name";
				return true;
			}
			if (file.Equals("loader.exe", StringComparison.Ordinal))
			{
				reason = "amcache_loader_name";
				return true;
			}
			if (file.Equals("loader_x64.exe", StringComparison.Ordinal))
			{
				reason = "amcache_loader_x64_name";
				return true;
			}

			// Macho-style random 5-char executable names (e.g. ABC12.exe).
			if (Regex.IsMatch(file, @"^[a-z0-9]{5}\.exe$", RegexOptions.CultureInvariant))
			{
				reason = "amcache_random_5char_exe_name";
				return true;
			}

			// Broader suspicious executable names by IOC keyword match.
			string[] suspiciousExeTokens =
			{
				"macho", "susano", "eulen", "gosth", "keyser", "redengine",
				"tzproject", "tzxproject", "hxsoftware",
				"jjsploit", "solara", "xeno", "fluxus", "valex", "pluto",
				"bootstrapper", "loader"
			};
			for (int i = 0; i < suspiciousExeTokens.Length; i++)
			{
				if (baseName.IndexOf(suspiciousExeTokens[i], StringComparison.Ordinal) >= 0)
				{
					reason = "amcache_indicator_exe_name";
					return true;
				}
			}

			return false;
		}

		private static string ReadRegStringValue(RegistryKey key, params string[] valueNames)
		{
			if (key == null || valueNames == null) return null;
			for (int i = 0; i < valueNames.Length; i++)
			{
				string n = valueNames[i];
				if (string.IsNullOrWhiteSpace(n)) continue;
				try
				{
					object v = key.GetValue(n);
					if (v is string s && !string.IsNullOrWhiteSpace(s)) return s;
					if (v != null)
					{
						string text = v.ToString();
						if (!string.IsNullOrWhiteSpace(text)) return text;
					}
				}
				catch { }
			}
			return null;
		}

		private static RegistryKey OpenFirstExistingSubKey(RegistryKey root, params string[] subPaths)
		{
			if (root == null || subPaths == null) return null;
			for (int i = 0; i < subPaths.Length; i++)
			{
				try
				{
					var k = root.OpenSubKey(subPaths[i], false);
					if (k != null) return k;
				}
				catch { }
			}
			return null;
		}

		private static void AppendAmcacheSignals(List<string> findings, int maxFindings)
		{
			if (findings == null || findings.Count >= maxFindings) return;

			const string amcachePath = @"C:\Windows\AppCompat\Programs\Amcache.hve";
			const string mountName = "ZT_AMCACHE_TMP";
			bool mountedByScanner = false;
			RegistryKey inventoryRoot = null;

			try
			{
				inventoryRoot = OpenFirstExistingSubKey(
					Registry.LocalMachine,
					@"AMCACHE\Root\InventoryApplicationFile",
					@"AMCACHE\Root\File",
					mountName + @"\Root\InventoryApplicationFile",
					mountName + @"\Root\File"
				);

				if (inventoryRoot == null && File.Exists(amcachePath))
				{
					try { RunProcessCapture("reg.exe", "unload HKLM\\" + mountName); } catch { }
					RunProcessCapture("reg.exe", "load HKLM\\" + mountName + " \"" + amcachePath + "\"");
					mountedByScanner = true;

					inventoryRoot = OpenFirstExistingSubKey(
						Registry.LocalMachine,
						mountName + @"\Root\InventoryApplicationFile",
						mountName + @"\Root\File"
					);
				}

				if (inventoryRoot == null) return;

				int added = 0;
				string[] subkeys = null;
				try { subkeys = inventoryRoot.GetSubKeyNames(); } catch { subkeys = Array.Empty<string>(); }

				foreach (var subName in subkeys)
				{
					if (findings.Count >= maxFindings || added >= 24) break;
					RegistryKey item = null;
					try { item = inventoryRoot.OpenSubKey(subName, false); } catch { item = null; }
					if (item == null) continue;

					try
					{
						string exePath = ReadRegStringValue(item, "LowerCaseLongPath", "LongPath", "Path", "Name");
						if (string.IsNullOrWhiteSpace(exePath)) continue;
						if (!IsExecutableLikePath(exePath)) continue;
						if (!TryClassifyAmcacheSuspiciousExecutable(exePath, out string amcacheReason)) continue;

						string programName = ReadRegStringValue(item, "ProductName", "ProgramName");
						string company = ReadRegStringValue(item, "Publisher", "CompanyName");
						string when = ReadRegStringValue(item, "FileKeyLastWriteTimestamp", "InstallDate", "LinkDate");

						string label = CompactOneLine(TruncatePath(exePath, 170), 220);
						if (!string.IsNullOrWhiteSpace(programName)) label += " | app=" + CompactOneLine(programName, 60);
						if (!string.IsNullOrWhiteSpace(company)) label += " | publisher=" + CompactOneLine(company, 40);
						if (!string.IsNullOrWhiteSpace(when)) label += " | ts=" + CompactOneLine(when, 36);

						findings.Add(JsonFinding("amcache", WithReason(label, amcacheReason), "system:amcache", "medium", 2));
						added++;
					}
					catch { }
					finally
					{
						try { item.Dispose(); } catch { }
					}
				}
			}
			catch { }
			finally
			{
				try { inventoryRoot?.Dispose(); } catch { }
				if (mountedByScanner)
				{
					try { RunProcessCapture("reg.exe", "unload HKLM\\" + mountName); } catch { }
				}
			}
		}

		// ── USN Journal (quick) ─────────────────────────────────────────────────

		// FSCTL_QUERY_USN_JOURNAL = CTL_CODE(FILE_DEVICE_FILE_SYSTEM, 61, METHOD_BUFFERED, FILE_ANY_ACCESS)
		private const uint FSCTL_QUERY_USN_JOURNAL = 0x000900f4;

		private const int GENERIC_READ  = unchecked((int)0x80000000);
		private const int FILE_SHARE_READ   = 0x00000001;
		private const int FILE_SHARE_WRITE  = 0x00000002;
		private const int FILE_SHARE_DELETE = 0x00000004;
		private const int OPEN_EXISTING     = 3;
		private const int FILE_ATTRIBUTE_NORMAL      = 0x00000080;
		private const int FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;

		[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
		private static extern IntPtr CreateFile(
			string lpFileName,
			int dwDesiredAccess,
			int dwShareMode,
			IntPtr lpSecurityAttributes,
			int dwCreationDisposition,
			int dwFlagsAndAttributes,
			IntPtr hTemplateFile);

		[DllImport("kernel32.dll", SetLastError = true)]
		private static extern bool CloseHandle(IntPtr hObject);

		[DllImport("kernel32.dll", SetLastError = true)]
		private static extern bool DeviceIoControl(
			IntPtr hDevice,
			uint dwIoControlCode,
			IntPtr lpInBuffer,
			int nInBufferSize,
			IntPtr lpOutBuffer,
			int nOutBufferSize,
			out int lpBytesReturned,
			IntPtr lpOverlapped);

		[StructLayout(LayoutKind.Sequential)]
		private struct USN_JOURNAL_DATA_V0
		{
			public ulong UsnJournalID;
			public long FirstUsn;
			public long NextUsn;
			public ulong LowestValidUsn;
			public ulong MaxUsn;
			public ulong MaximumSize;
			public ulong AllocationDelta;
		}

		private static bool TryQueryUsnJournal(string volumePath, out ulong maximumSize, out ulong allocationDelta, out long firstUsn, out long nextUsn)
		{
			maximumSize = 0;
			allocationDelta = 0;
			firstUsn = 0;
			nextUsn = 0;
			IntPtr h = IntPtr.Zero;
			IntPtr buf = IntPtr.Zero;
			try
			{
				h = CreateFile(volumePath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
					IntPtr.Zero, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL | FILE_FLAG_BACKUP_SEMANTICS, IntPtr.Zero);
				if (h == IntPtr.Zero || h.ToInt64() == -1) return false;

				int size = Marshal.SizeOf(typeof(USN_JOURNAL_DATA_V0));
				buf = Marshal.AllocHGlobal(size);
				if (!DeviceIoControl(h, FSCTL_QUERY_USN_JOURNAL, IntPtr.Zero, 0, buf, size, out int bytes, IntPtr.Zero))
					return false;
				if (bytes < size) return false;

				var data = (USN_JOURNAL_DATA_V0)Marshal.PtrToStructure(buf, typeof(USN_JOURNAL_DATA_V0));
				maximumSize = data.MaximumSize;
				allocationDelta = data.AllocationDelta;
				firstUsn = data.FirstUsn;
				nextUsn = data.NextUsn;
				return true;
			}
			catch
			{
				return false;
			}
			finally
			{
				if (buf != IntPtr.Zero) { try { Marshal.FreeHGlobal(buf); } catch { } }
				if (h != IntPtr.Zero && h.ToInt64() != -1) { try { CloseHandle(h); } catch { } }
			}
		}

		private static IEnumerable<string> GetNtfsVolumes(int max)
		{
			var results = new List<string>(Math.Max(1, max));
			int yielded = 0;
			List<DriveInfo> drives = null;
			try { drives = DriveInfo.GetDrives().ToList(); }
			catch { drives = new List<DriveInfo>(); }

			foreach (var d in drives)
			{
				if (yielded >= max) break;
				try
				{
					if (d.DriveType != DriveType.Fixed) continue;
					string fmt = null;
					try { fmt = d.DriveFormat; } catch { }
					if (!string.Equals(fmt, "NTFS", StringComparison.OrdinalIgnoreCase)) continue;
					string root = d.Name; // e.g., "C:\\"
					if (!string.IsNullOrWhiteSpace(root))
					{
						results.Add(root);
						yielded++;
					}
				}
				catch { }
			}
			return results;
		}

		private static void MarkRegPresence(List<string> findings, RegistryKey hive, string path, string group)
		{
			try
			{
				using (var key = hive.OpenSubKey(path, false))
				{
					if (key != null)
					{
						string label = (hive.Name ?? "HK") + "\\" + path;
						try
						{
							int valueCount = key.ValueCount;
							if (valueCount > 0) label += " values=" + valueCount;
						}
						catch { }
						findings.Add(JsonFinding("registry", label, group));
					}
				}
			}
			catch { }
		}

		private static string[] GetRegistrySearchIndicators()
		{
			var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
			{
				// Explicit high-signal IOC patterns.
				"discordapp.com/api/webhooks",
				"discord.com/api/webhooks",
				"webhook",
			};

			foreach (var raw in GetUnifiedMemIndicators())
			{
				if (string.IsNullOrWhiteSpace(raw)) continue;
				string s = raw.Trim();
				if (s.Length < 4) continue; // skip very short noisy tokens
				set.Add(s);
			}

			return set.ToArray();
		}

		private static void ScanRegistryPathForIndicators(
			List<string> findings,
			RegistryKey hive,
			string hiveLabel,
			string rootPath,
			string[] indicators,
			int maxDepth,
			int maxKeys,
			int maxHits,
			string group,
			ref int hits,
			int maxFindings)
		{
			if (findings == null || hive == null || indicators == null || indicators.Length == 0) return;
			RegistryKey root = null;
			try { root = hive.OpenSubKey(rootPath, false); } catch { root = null; }
			if (root == null) return;

			int scannedKeys = 0;
			var stack = new Stack<Tuple<RegistryKey, string, int>>();
			stack.Push(Tuple.Create(root, rootPath, 0));

			while (stack.Count > 0 && scannedKeys < maxKeys && hits < maxHits && findings.Count < maxFindings)
			{
				var node = stack.Pop();
				var key = node.Item1;
				string path = node.Item2;
				int depth = node.Item3;

				if (key == null) continue;
				scannedKeys++;

				try
				{
					foreach (var valueName in key.GetValueNames())
					{
						string data = null;
						try
						{
							object v = key.GetValue(valueName);
							if (v is string) data = (string)v;
							else if (v is string[] arr) data = string.Join(";", arr);
							else if (v is byte[] bytes) data = Encoding.Default.GetString(bytes);
							else if (v != null) data = v.ToString();
						}
						catch { }

						if (string.IsNullOrEmpty(data)) continue;
						foreach (var needle in indicators)
						{
							if (string.IsNullOrWhiteSpace(needle)) continue;
							int idx = data.IndexOf(needle, StringComparison.OrdinalIgnoreCase);
							if (idx < 0) continue;

							string preview = null;
							try
							{
								int start = Math.Max(0, idx - 20);
								int len = Math.Min(80, data.Length - start);
								preview = data.Substring(start, len);
								var sb = new StringBuilder(preview.Length);
								for (int i = 0; i < preview.Length; i++)
								{
									char ch = preview[i];
									sb.Append(ch < ' ' ? ' ' : ch);
								}
								preview = sb.ToString();
							}
							catch { preview = null; }

							string label = hiveLabel + "\\" + path + " → " + valueName + " contains \"" + needle + "\"";
							if (!string.IsNullOrWhiteSpace(preview)) label += " …" + preview + "…";
							findings.Add(JsonFinding("registry", label, group, "medium", 3));
							hits++;
							break;
						}

						if (hits >= maxHits || findings.Count >= maxFindings) break;
					}

					if (depth < maxDepth && hits < maxHits && findings.Count < maxFindings)
					{
						foreach (var subName in key.GetSubKeyNames())
						{
							if (scannedKeys >= maxKeys) break;
							try
							{
								var sub = key.OpenSubKey(subName, false);
								if (sub != null)
								{
									string subPath = path + "\\" + subName;
									stack.Push(Tuple.Create(sub, subPath, depth + 1));
								}
							}
							catch { }
						}
					}
				}
				catch { }
				finally
				{
					try { key.Dispose(); } catch { }
				}
			}
		}

		private static string JsonFinding(string artifactType, string artifact, string group)
		{
			// Default severity/score can be tuned per artifact type by callers if needed
			return JsonFinding(artifactType, artifact, group, "info", 1);
		}

		private static string JsonFinding(string artifactType, string artifact, string group, string severity, int score)
		{
			return "{\"artifactType\":\"" + Escape(artifactType)
				+ "\",\"artifact\":\"" + Escape(artifact)
    				+ "\",\"group\":\"" + Escape(group)
				+ "\",\"severity\":\"" + Escape(severity ?? "info")
				+ "\",\"score\":" + Math.Max(0, score) + "}";
		}

		private static string ExtractField(string json, string field)
		{
			// minimal, robust-enough extractor for our compact JSON
			if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(field)) return "";
			string needle = "\"" + field + "\":\"";
			int i = json.IndexOf(needle, StringComparison.Ordinal);
			if (i < 0) return "";
			i += needle.Length;
			int j = json.IndexOf('"', i);
			if (j < 0 || j <= i) return "";
			// Unescape minimal backslashes and quotes
			string val = json.Substring(i, j - i);
			return val.Replace("\\\"", "\"").Replace("\\\\", "\\");
		}

		private static void LogFindingsList(IEnumerable<string> findings, string scope)
		{
			if (findings == null) return;
			foreach (var f in findings)
			{
				try
				{
					string kind = ExtractField(f, "artifactType");
					string art  = ExtractField(f, "artifact");
					if (string.IsNullOrWhiteSpace(kind) || string.IsNullOrWhiteSpace(art)) continue;
					// Normalize short label (C# 7.3 compatible if-else chain)
					string tag;
					if (kind == "file") tag = "FILE";
					else if (kind == "dir") tag = "DIR";
					else if (kind == "prefetch") tag = "PF";
					else if (kind == "registry") tag = "REG";
					else if (kind == "dns") tag = "DNS";
					else if (kind == "sru") tag = "SRU";
					else if (kind == "usn") tag = "USN";
					else if (kind == "eventlog") tag = "EVT";
					else if (kind == "module") tag = "MOD";
					else if (kind == "process") tag = "PROC";
					else if (kind == "memory") tag = "MEM";
					else tag = kind.ToUpperInvariant();
					Logger.Mem("[" + scope + "] " + tag + " → " + art);
				}
				catch { }
			}
		}

		private static string CategorizeIndicator(string s)
		{
			if (string.IsNullOrEmpty(s)) return "general";
			string t = s.ToLowerInvariant();
			// Roblox indicators
			string[] roblox = { "jjsploit", "bootstrappernew", "xeno", "solara", "wearedevs", "fluxus", "valex", "pluto", "xeno_cache.bin" };
			for (int i = 0; i < roblox.Length; i++) if (t.IndexOf(roblox[i], StringComparison.Ordinal) >= 0) return "roblox";
			// FiveM indicators
			string[] fivem = { "macho", "tz", "9z", "hx", "susano", "eulen", "gosth", "citizenfx", "fivem", "gta5", "settings.cock", "readme_en.txt", "readme_fr.txt" };
			for (int i = 0; i < fivem.Length; i++) if (t.IndexOf(fivem[i], StringComparison.Ordinal) >= 0) return "fivem";
			return "general";
		}

		/// <summary>Unified scan: merges quick+deep and FiveM+Roblox; excludes current exe name from indicators.</summary>
		public static bool RunUnifiedScan(ZeroTraceApi api)
		{
			try
			{
				Logger.Mem("[SCAN] UNIFIED start");
				TryEnableSeDebugPrivilege();

				var findings = new List<string>();
				int maxFindings = 1024;

				// Reuse hotpath and registry cores (deep traversal)
				RunFiveMQuickCore(findings, maxFindings, deepMode: true);
				RunRobloxQuickCore(findings, maxFindings, deepMode: true);
				AppendExtendedSystemSignals(findings, maxFindings);

				// Memory across union of targets with consolidated indicators (no current exe name)
				string[] memIndicators = GetUnifiedMemIndicators();
				string[] memTargets = GetUnifiedMemTargets();
				int memFindings = 0;
				foreach (var name in memTargets)
				{
					var p = MemoryCleaner.GetProcessByName(name);
					if (p == null) continue;
					for (int i = 0; i < memIndicators.Length && i < 128 && memFindings < 256; i++)
					{
						try
						{
							var args = new MemoryCleaner.CliArgs { searchterm = new List<string> { memIndicators[i] }, prepostfix = 8, delay = 200, mode = "stdio" };
							var hits = MemoryCleaner.memScanString(p, args);
							if (hits != null && hits.Count > 0 && ShouldAcceptMemoryHit(name, memIndicators[i]))
							{
								string cat = CategorizeIndicator(memIndicators[i]);
								findings.Add(JsonFinding("memory", WithReason(name + " ← \"" + memIndicators[i] + "\"", "mem_string_match"), "unified:" + cat, "high", 5));
								memFindings++;
							}
						}
						catch { }
						if (findings.Count >= maxFindings) break;
					}
					try { p.Dispose(); } catch { }
					if (findings.Count >= maxFindings || memFindings >= 256) break;
				}

				// Macho cheat loader heuristic: random 5-char exe ~65–70 MB (bounded scan in common roots)
				try
				{
					DetectMachoLikeLoaders(findings, maxFindings, minBytes: 62_000_000L, maxBytes: 75_000_000L, maxHits: 16);
				}
				catch { }

				// Susano loader heuristic: exact Loader_x64.exe around 30–40 MB.
				try
				{
					DetectSusanoLoaderX64(findings, maxFindings, minBytes: 30_000_000L, maxBytes: 40_000_000L, maxHits: 12);
				}
				catch { }

				// Defender threats (recent)
				try
				{
					foreach (var t in GetRecentDefenderThreats(hoursWindow: 240, maxResults: 20))
					{
						findings.Add(JsonFinding("eventlog", t, "system:defender", "medium", 3));
						if (findings.Count >= maxFindings) break;
					}
				}
				catch { }

				// Recently executed processes list (Security 4688) — bounded
				try
				{
					foreach (var e in GetRecentProcessCreations(hoursWindow: 24, maxResults: 40))
					{
						findings.Add(JsonFinding("eventlog", e, "system:exec", "low", 1));
						if (findings.Count >= maxFindings) break;
					}
				}
				catch { }

				var unique = DedupeFindings(findings);
				string machine = Environment.MachineName ?? "COMPUTER";
				string summary = machine + ": " + unique.Count + " finding(s)";
				PostFindings(api, machine, summary, unique, logScope: "SCAN:UNIFIED");
				Logger.Mem("[SCAN] UNIFIED end (" + machine + ") → " + unique.Count + " finding(s)");
				return true;
			}
			catch { return false; }
		}

		private static void AppendExtendedSystemSignals(List<string> findings, int maxFindings)
		{
			if (findings == null || findings.Count >= maxFindings) return;

			// Registry indicators + bounded regsearch-like pass
			try
			{
				MarkRegPresence(findings, Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs", "system:reg");
				MarkRegPresence(findings, Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\OpenSavePidlMRU", "system:reg");
				MarkRegPresence(findings, Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\LastVisitedPidlMRU", "system:reg");
				MarkRegPresence(findings, Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU", "system:reg");
				MarkRegPresence(findings, Registry.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist", "system:reg");
				MarkRegPresence(findings, Registry.LocalMachine, @"SYSTEM\CurrentControlSet\Control\Session Manager\AppCompatCache", "system:reg");

				string[] mruKeys = {
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\OpenSavePidlMRU",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\ComDlg32\LastVisitedPidlMRU",
					@"Software\Microsoft\Windows\CurrentVersion\Explorer\RunMRU"
				};
				string[] valueIndicators = GetRegistrySearchIndicators();
				int matched = 0;
				foreach (var keyPath in mruKeys)
				{
					try
					{
						using (var key = Registry.CurrentUser.OpenSubKey(keyPath, false))
						{
							if (key == null) continue;
							foreach (var valueName in key.GetValueNames())
							{
								string data = null;
								try
								{
									object v = key.GetValue(valueName);
									if (v is string) data = (string)v;
									else if (v is byte[] bytes) data = Encoding.Default.GetString(bytes);
								}
								catch { }
								if (string.IsNullOrEmpty(data)) continue;
								foreach (var needle in valueIndicators)
								{
									if (data.IndexOf(needle, StringComparison.OrdinalIgnoreCase) < 0) continue;
									int idx = data.IndexOf(needle, StringComparison.OrdinalIgnoreCase);
									string preview = null;
									try
									{
										int start = Math.Max(0, idx - 16);
										int len = Math.Min(64, data.Length - start);
										preview = data.Substring(start, len);
										var sb = new StringBuilder(preview.Length);
										for (int i = 0; i < preview.Length; i++) sb.Append(preview[i] < ' ' ? ' ' : preview[i]);
										preview = sb.ToString();
									}
									catch { preview = null; }
									string label = "HKCU\\" + keyPath + " → " + valueName + " contains \"" + needle + "\"";
									if (!string.IsNullOrWhiteSpace(preview)) label += " …" + preview + "…";
									findings.Add(JsonFinding("registry", label, "system:regval", "medium", 3));
									matched++;
									break;
								}
								if (findings.Count >= maxFindings || matched >= 24) break;
							}
						}
					}
					catch { }
					if (findings.Count >= maxFindings || matched >= 24) break;
				}

				if (findings.Count < maxFindings && matched < 36)
				{
					ScanRegistryPathForIndicators(findings, Registry.CurrentUser, "HKCU", @"Software", valueIndicators, 2, 350, 24, "system:regsearch", ref matched, maxFindings);
				}
				if (findings.Count < maxFindings && matched < 48)
				{
					ScanRegistryPathForIndicators(findings, Registry.LocalMachine, "HKLM", @"SOFTWARE", valueIndicators, 1, 250, 16, "system:regsearch", ref matched, maxFindings);
				}
			}
			catch { }

			// SRU
			try
			{
				string sru = @"C:\Windows\System32\sru\SRUDB.dat";
				if (File.Exists(sru))
					findings.Add(JsonFinding("sru", WithReason("SRU database present at " + sru + " (system usage timeline source)", "sru_database_present"), "system:sru", "info", 1));
			}
			catch { }

			// Amcache (execution evidence)
			try
			{
				AppendAmcacheSignals(findings, maxFindings);
			}
			catch { }

			// USN
			try
			{
				foreach (var vol in GetNtfsVolumes(max: 4))
				{
					string volName = vol.TrimEnd('\\');
					string devicePath = @"\\.\" + volName;
					if (!TryQueryUsnJournal(devicePath, out ulong maximumSize, out ulong allocationDelta, out long firstUsn, out long nextUsn)) continue;
					findings.Add(JsonFinding("usn", WithReason(volName + ": journal active (max=" + (maximumSize / (1024 * 1024)) + "MB, delta=" + (allocationDelta / (1024 * 1024)) + "MB)", "usn_journal_query_ok"), "system:usn", "info", 1));
					ulong span = (nextUsn > firstUsn) ? (ulong)(nextUsn - firstUsn) : 0UL;
					ulong dynamicFloor = Math.Max(131_072UL, allocationDelta);
					if (span > 0 && span < dynamicFloor)
						findings.Add(JsonFinding("usn", WithReason(volName + ": possible journal reset (span=" + span + " below floor=" + dynamicFloor + ")", "usn_span_below_dynamic_floor"), "system:usn", "medium", 2));
					if (findings.Count >= maxFindings) break;
				}
			}
			catch { }

			// Event log clear + crash + DNS correlation
			try
			{
				string[] channels = { "Application", "System", "Security" };
				foreach (var ch in channels)
				{
					try
					{
						using (var session = new EventLogSession())
						{
							var info = session.GetLogInformation(ch, PathType.LogName);
							long count = info?.RecordCount ?? -1;
							findings.Add(JsonFinding("eventlog", ch + " count=" + count, "system:eventlog", "low", 1));
							if (count >= 0 && count <= 5)
								findings.Add(JsonFinding("eventlog", ch + " possibly_cleared (very low count)", "system:eventlog", "medium", 2));
						}
					}
					catch { }
				}

				string suspiciousContext = BuildSuspiciousContextFromFindings(findings, maxTerms: 6);
				if (HasRecentEvent("Security", 1102, hoursWindow: 168))
					findings.Add(JsonFinding("eventlog", "Security:1102 audit_log_cleared recent" + suspiciousContext, "system:eventlog", "high", 5));
				if (HasRecentEvent("System", 104, hoursWindow: 168))
					findings.Add(JsonFinding("eventlog", "System:104 event_log_cleared recent" + suspiciousContext, "system:eventlog", "high", 5));
				if (HasRecentEvent("Application", 104, hoursWindow: 168))
					findings.Add(JsonFinding("eventlog", "Application:104 event_log_cleared recent" + suspiciousContext, "system:eventlog", "high", 5));

				int crashHits = 0;
				foreach (var ev in GetRecentCrashEvents("Application", new[] { 1000, 1001 }, 168, GetCrashEventTargets(findings), 8))
				{
					findings.Add(JsonFinding("eventlog", ev, "system:crash", "medium", 3));
					crashHits++;
					if (findings.Count >= maxFindings || crashHits >= 8) break;
				}
			}
			catch { }

			// DNS
			try
			{
				string[] domains = GetUnifiedDnsDomains();
				var output = RunProcessCapture("ipconfig", "/displaydns");
				if (!string.IsNullOrEmpty(output))
				{
					int dnsHits = 0;
					foreach (var d in domains)
					{
						if (output.IndexOf(d, StringComparison.OrdinalIgnoreCase) >= 0)
						{
							findings.Add(JsonFinding("dns", WithReason(d, "displaydns_domain_match"), "system:dns", "low", 1));
							dnsHits++;
						}
						if (findings.Count >= maxFindings || dnsHits >= 12) break;
					}
				}
			}
			catch { }
		}

		private static IEnumerable<string> GetRecentDefenderThreats(int hoursWindow, int maxResults)
		{
			var results = new List<string>(maxResults);
			try
			{
				// Windows Defender Operational log
				string logName = "Microsoft-Windows-Windows Defender/Operational";
				int[] ids = { 1116, 1117, 1118, 1121, 1123 }; // detection, remediation, quarantine etc.
				DateTime cutoff = DateTime.UtcNow.AddHours(-Math.Abs(hoursWindow));
				string timeIso = cutoff.ToString("o");
				string idExpr = string.Join(" or ", ids.Select(id => "EventID=" + id));
				string query = "*[System[(" + idExpr + ") and TimeCreated[@SystemTime>='" + timeIso + "']]]";
				var q = new EventLogQuery(logName, PathType.LogName, query) { ReverseDirection = true };
				using (var reader = new EventLogReader(q))
				{
					for (EventRecord ev = reader.ReadEvent(); ev != null && results.Count < maxResults; ev = reader.ReadEvent())
					{
						string msg = null;
						try { msg = ev.FormatDescription(); } catch { }
						string when = ev.TimeCreated?.ToUniversalTime().ToString("s") + "Z";
						string src = ev.ProviderName ?? "Defender";
						int id = ev.Id;
						string threatName =
							ExtractEventMessageValue(msg, "Threat Name")
							?? ExtractEventMessageValue(msg, "Name")
							?? "(unknown)";
						string action =
							ExtractEventMessageValue(msg, "Action Name")
							?? ExtractEventMessageValue(msg, "Action")
							?? ExtractEventMessageValue(msg, "Result Description")
							?? "(unknown)";
						string target =
							ExtractEventMessageValue(msg, "Path")
							?? ExtractEventMessageValue(msg, "File Name")
							?? ExtractEventMessageValue(msg, "Process Name")
							?? "(n/a)";
						string line = src + ":" + id + " @ " + (when ?? "?")
							+ " threat=\"" + threatName + "\" action=\"" + action + "\" target=\"" + target + "\"";
						results.Add(CompactOneLine(line, 260));
					}
				}
			}
			catch { }
			return results;
		}

		private static IEnumerable<string> GetRecentProcessCreations(int hoursWindow, int maxResults)
		{
			var results = new List<string>(maxResults);
			try
			{
				// Security 4688: A new process has been created
				string logName = "Security";
				int id = 4688;
				DateTime cutoff = DateTime.UtcNow.AddHours(-Math.Abs(hoursWindow));
				string timeIso = cutoff.ToString("o");
				string query = "*[System[(EventID=" + id + ") and TimeCreated[@SystemTime>='" + timeIso + "']]]";
				var q = new EventLogQuery(logName, PathType.LogName, query) { ReverseDirection = true };
				using (var reader = new EventLogReader(q))
				{
					for (EventRecord ev = reader.ReadEvent(); ev != null && results.Count < maxResults; ev = reader.ReadEvent())
					{
						string msg = null;
						try { msg = ev.FormatDescription(); } catch { }
						string when = ev.TimeCreated?.ToUniversalTime().ToString("s") + "Z";
						// Best-effort extraction of NewProcessName from formatted message
						string proc = "";
						if (!string.IsNullOrEmpty(msg))
						{
							int i = msg.IndexOf("New Process Name:", StringComparison.OrdinalIgnoreCase);
							if (i >= 0)
							{
								int j = msg.IndexOf('\n', i + 17);
								if (j > i) proc = msg.Substring(i + 17, j - (i + 17)).Trim().Trim('\r');
							}
						}
						if (string.IsNullOrWhiteSpace(proc)) proc = "(unknown)";
						results.Add("4688 " + (when ?? "?") + " → " + proc);
					}
				}
			}
			catch { }
			return results;
		}
		private static bool HasRecentEvent(string logName, int eventId, int hoursWindow)
		{
			try
			{
				DateTime cutoff = DateTime.UtcNow.AddHours(-Math.Abs(hoursWindow));
				// XPath with time filter via TimeCreated/@SystemTime >= cutoff (UTC ISO 8601)
				string timeIso = cutoff.ToString("o");
				string query = "*[System[(EventID=" + eventId + ") and TimeCreated[@SystemTime>='" + timeIso + "']]]";
				var q = new EventLogQuery(logName, PathType.LogName, query) { ReverseDirection = true };
				using (var reader = new EventLogReader(q))
				{
					// We only need to know if there is at least one
					var ev = reader.ReadEvent();
					return ev != null;
				}
			}
			catch
			{
				return false;
			}
		}

		private static IEnumerable<string> GetRecentCrashEvents(string logName, int[] eventIds, int hoursWindow, string[] crashTargets, int maxResults)
		{
			var results = new List<string>(maxResults);
			if (eventIds == null || eventIds.Length == 0) return results;

			DateTime cutoff = DateTime.UtcNow.AddHours(-Math.Abs(hoursWindow));
			string timeIso = cutoff.ToString("o");
			string idExpr = string.Join(" or ", eventIds.Select(id => "EventID=" + id));
			string query = "*[System[(" + idExpr + ") and TimeCreated[@SystemTime>='" + timeIso + "']]]";
			try
			{
				var q = new EventLogQuery(logName, PathType.LogName, query) { ReverseDirection = true };
				using (var reader = new EventLogReader(q))
				{
					for (EventRecord ev = reader.ReadEvent(); ev != null && results.Count < maxResults; ev = reader.ReadEvent())
					{
						string msg = null;
						try { msg = ev.FormatDescription(); } catch { }
						if (string.IsNullOrEmpty(msg)) msg = "";
						bool match = false;
						string matchedTarget = null;
						foreach (var t in crashTargets ?? Array.Empty<string>())
						{
							if (!string.IsNullOrWhiteSpace(t) && msg.IndexOf(t, StringComparison.OrdinalIgnoreCase) >= 0)
							{
								match = true;
								matchedTarget = t;
								break;
							}
						}
						if (!match) continue;

						string when = ev.TimeCreated?.ToUniversalTime().ToString("s") + "Z";
						string src  = ev.ProviderName;
						int    id   = ev.Id;
						string appName =
							ExtractEventMessageValue(msg, "Faulting application name")
							?? ExtractEventMessageValue(msg, "Application Name")
							?? ExtractEventMessageValue(msg, "Process Name")
							?? "(unknown)";
						string moduleName =
							ExtractEventMessageValue(msg, "Faulting module name")
							?? ExtractEventMessageValue(msg, "Module Name")
							?? "(unknown)";
						string exceptionCode =
							ExtractEventMessageValue(msg, "Exception code")
							?? ExtractEventMessageValue(msg, "Fault bucket")
							?? "(n/a)";
						string line = (src ?? "Application") + ":" + id + " @ " + (when ?? "?")
							+ " app=\"" + appName + "\" module=\"" + moduleName + "\" code=\"" + exceptionCode + "\""
							+ (!string.IsNullOrWhiteSpace(matchedTarget) ? " marker=\"" + matchedTarget + "\"" : "");
						results.Add(CompactOneLine(line, 280));
					}
				}
			}
			catch { }

			return results;
		}

		private static string[] GetCrashEventTargets(List<string> findings)
		{
			var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

			foreach (var token in GetEventSignalTokens(includeExecutableVariants: true))
				set.Add(token);

			// Also learn from already-collected finding artifacts in this run.
			foreach (var token in ExtractTokensFromFindings(findings))
			{
				if (token.Length < 4) continue;
				set.Add(token);
				if (!token.Contains(".") && token.All(ch => char.IsLetterOrDigit(ch) || ch == '-' || ch == '_'))
					set.Add(token + ".exe");
			}

			return set.OrderByDescending(s => s.Length).ToArray();
		}

		private static string[] GetCrashEventTargets()
		{
			return GetCrashEventTargets(new List<string>());
		}

		private static string BuildSuspiciousContextFromFindings(List<string> findings, int maxTerms)
		{
			if (findings == null || findings.Count == 0) return "";
			string[] needles = GetEventSignalTokens(includeExecutableVariants: false);
			var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
			foreach (var json in findings)
			{
				string artifact = ExtractField(json, "artifact");
				if (string.IsNullOrEmpty(artifact)) continue;
				string lower = artifact.ToLowerInvariant();
				for (int i = 0; i < needles.Length; i++)
				{
					if (lower.Contains(needles[i]) && seen.Count < Math.Max(1, maxTerms))
						seen.Add(needles[i]);
				}
				if (seen.Count >= Math.Max(1, maxTerms)) break;
			}
			if (seen.Count == 0) return "";
			return " suspicious=[" + string.Join(",", seen.ToArray()) + "]";
		}

		private static string[] GetEventSignalTokens(bool includeExecutableVariants)
		{
			var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
			foreach (var raw in GetUnifiedMemIndicators())
			{
				string token = NormalizeIndicatorToken(raw);
				if (string.IsNullOrWhiteSpace(token)) continue;
				set.Add(token);
				if (includeExecutableVariants && !token.Contains(".") && token.All(ch => char.IsLetterOrDigit(ch) || ch == '-' || ch == '_'))
				{
					set.Add(token + ".exe");
					set.Add(token + ".dll");
				}
			}
			return set.OrderByDescending(s => s.Length).ToArray();
		}

		private static string NormalizeIndicatorToken(string raw)
		{
			if (string.IsNullOrWhiteSpace(raw)) return null;
			string s = raw.Trim().ToLowerInvariant();
			// Avoid super-short/noisy tokens and path/url/regex-like values in event matching.
			if (s.Length < 4) return null;
			if (s.Contains("://") || s.Contains("\\") || s.Contains("/") || s.Contains("%") || s.Contains("*")) return null;
			if (s.Contains("  ")) s = s.Replace("  ", " ");
			if (s.Contains(" ")) return null;
			return s;
		}

		private static IEnumerable<string> ExtractTokensFromFindings(List<string> findings)
		{
			if (findings == null) yield break;
			var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
			foreach (var f in findings)
			{
				string artifact = ExtractField(f, "artifact");
				if (string.IsNullOrWhiteSpace(artifact)) continue;
				foreach (Match m in Regex.Matches(artifact, @"[A-Za-z0-9._-]{4,}"))
				{
					string token = m.Value.Trim().ToLowerInvariant();
					if (token.Length < 4) continue;
					if (!seen.Add(token)) continue;
					yield return token;
				}
			}
		}

		private static string ExtractEventMessageValue(string message, string label)
		{
			if (string.IsNullOrWhiteSpace(message) || string.IsNullOrWhiteSpace(label)) return null;
			var lines = message.Replace("\r", "").Split('\n');
			for (int i = 0; i < lines.Length; i++)
			{
				string line = lines[i]?.Trim();
				if (string.IsNullOrWhiteSpace(line)) continue;
				if (line.StartsWith(label + ":", StringComparison.OrdinalIgnoreCase))
				{
					string value = line.Substring(label.Length + 1).Trim();
					return string.IsNullOrWhiteSpace(value) ? null : value;
				}
			}
			return null;
		}

		private static string CompactOneLine(string text, int maxLen)
		{
			if (string.IsNullOrWhiteSpace(text)) return "";
			string v = text.Replace("\r", " ").Replace("\n", " ").Trim();
			while (v.Contains("  ")) v = v.Replace("  ", " ");
			if (v.Length > maxLen) v = v.Substring(0, Math.Max(1, maxLen - 1)) + "…";
			return v;
		}

		private static string Escape(string s)
		{
			if (s == null) return "";
			var sb = new System.Text.StringBuilder(s.Length + 8);
			foreach (char c in s)
			{
				switch (c)
				{
					case '\\': sb.Append("\\\\"); break;
					case '"':  sb.Append("\\\""); break;
					case '\n': sb.Append("\\n");  break;
					case '\r': sb.Append("\\r");  break;
					case '\t': sb.Append("\\t");  break;
					default:
						if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
						else sb.Append(c);
						break;
				}
			}
			return sb.ToString();
		}
	}
}

