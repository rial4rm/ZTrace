// ZeroTraceApi.cs
// Replaces KeyAuth — handles HWID generation, license authentication,
// command polling, and result reporting against the ZeroTrace panel API.
//
// .NET Framework 4.8 — uses DataContractJsonSerializer (no extra NuGet).

using System;
using System.IO;
using System.Management;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;

namespace Cleaner_Project
{
    // ─── JSON DTOs ─────────────────────────────────────────────────────────────

    [DataContract]
    internal class AuthApiResponse
    {
        [DataMember(Name = "token")]      public string Token      { get; set; }
        [DataMember(Name = "expires_at")] public string ExpiresAt  { get; set; }
        [DataMember(Name = "plan")]       public string Plan        { get; set; }
        [DataMember(Name = "profile")]    public AuthApiProfile Profile { get; set; }
    }

    [DataContract]
    internal class AuthApiProfile
    {
        [DataMember(Name = "allowed_commands")] public string[] AllowedCommands { get; set; }
    }

    [DataContract]
    internal class ApiError
    {
        [DataMember(Name = "error")] public string Error { get; set; }
    }

    [DataContract]
    internal class PendingCommandsApiResponse
    {
        [DataMember(Name = "commands")] public RemoteCommand[] Commands { get; set; }
    }

    /// <summary>
    /// Payload for WIPE_MEMORY_RAW commands.
    /// Supports:
    /// 1) raw address wipe (process + address + length [+pid])
    /// 2) string wipe (search [+process] [+pid])
    /// All fields are validated and normalised server-side before storage.
    /// </summary>
    [DataContract]
    internal class WipePayload
    {
        /// <summary>Optional target process image name without .exe (e.g. svchost, chrome).</summary>
        [DataMember(Name = "process", EmitDefaultValue = false)] public string Process { get; set; }
        /// <summary>Optional PID for multi-instance names (svchost, chrome, msedge). Omitted = first match by name.</summary>
        [DataMember(Name = "pid", EmitDefaultValue = false)] public int? Pid { get; set; }
        /// <summary>Hex address string, always 0x-prefixed (e.g. "0x7ff400000000"). Raw mode only.</summary>
        [DataMember(Name = "address", EmitDefaultValue = false)] public string Address { get; set; }
        /// <summary>Number of bytes to zero-out (1–4096). Raw mode only.</summary>
        [DataMember(Name = "length", EmitDefaultValue = false)]  public int    Length  { get; set; }
        /// <summary>String indicator to locate + null out in process memory. String mode only.</summary>
        [DataMember(Name = "search", EmitDefaultValue = false)] public string Search { get; set; }
    }

    [DataContract]
    internal class RemoteCommand
    {
        [DataMember(Name = "id")]      public string      Id      { get; set; }
        [DataMember(Name = "type")]    public string      Type    { get; set; }
        /// <summary>
        /// Populated only for commands that carry parameters (e.g. WIPE_MEMORY_RAW).
        /// Null for all simple clean commands.
        /// </summary>
        [DataMember(Name = "payload")] public WipePayload Payload { get; set; }
    }

    // ─── Auth result (returned to caller) ─────────────────────────────────────

    internal class AuthResult
    {
        public bool     Success        { get; set; }
        public string   Message        { get; set; }
        public string   Plan           { get; set; }
        public string[] AllowedCommands { get; set; }
    }

    // ─── HWID Helper ──────────────────────────────────────────────────────────
    //
    // HWID = SHA-256(diskSerial + motherboardUUID + primaryMac)
    // Only the hash is ever sent — raw hardware values never leave the machine.

    internal static class HwidHelper
    {
        public static string GetHwidHash()
        {
            string combined = GetDiskSerial() + GetMotherboardUuid() + GetMacAddress();
            using (SHA256 sha = SHA256.Create())
            {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(combined));
                return BitConverter.ToString(hash).Replace("-", "").ToLowerInvariant();
            }
        }

        private static string GetDiskSerial()
        {
            try
            {
                // Prefer fixed/external HDD serial — stable across reboots
                string query = "SELECT SerialNumber FROM Win32_DiskDrive " +
                               "WHERE MediaType LIKE '%hard disk%' OR MediaType LIKE '%Fixed%'";
                using (var searcher = new ManagementObjectSearcher(query))
                foreach (ManagementObject obj in searcher.Get())
                {
                    string s = obj["SerialNumber"]?.ToString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(s) && s != "0" && s.Length > 2)
                        return s;
                }
            }
            catch { }
            return "UNKNOWN_DISK";
        }

        private static string GetMotherboardUuid()
        {
            try
            {
                using (var searcher = new ManagementObjectSearcher(
                    "SELECT UUID FROM Win32_ComputerSystemProduct"))
                foreach (ManagementObject obj in searcher.Get())
                {
                    string s = obj["UUID"]?.ToString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(s)
                        && s != "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF"
                        && s != "00000000-0000-0000-0000-000000000000")
                        return s;
                }
            }
            catch { }
            return "UNKNOWN_MOBO";
        }

        private static string GetMacAddress()
        {
            try
            {
                foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel)   continue;

                    string mac = nic.GetPhysicalAddress().ToString();
                    if (!string.IsNullOrWhiteSpace(mac) && mac != "000000000000")
                        return mac;
                }
            }
            catch { }
            return "UNKNOWN_MAC";
        }
    }

    // ─── API Client ───────────────────────────────────────────────────────────

    internal class ZeroTraceApi
    {
        // Panel base URL — change before production build
        private const string PanelUrl = "https://ztrace.projectmemory.lol";
        //private const string PanelUrl = "http://localhost:3000";

        // Singleton HttpClient — reuse to avoid socket exhaustion
        private static readonly HttpClient Http;

        private string   _token;
        private DateTime _expiresAt  = DateTime.MinValue;
        private string   _licenseKey;           // stored for silent reauth on 401
        private string   _downloadToken;        // stored for silent reauth in token mode

        public string   Plan            { get; private set; }
        public string[] AllowedCommands { get; private set; } = new string[0];

        /// <summary>True while a valid, non-expired token is held in memory.</summary>
        public bool IsAuthenticated =>
            !string.IsNullOrEmpty(_token) && DateTime.UtcNow < _expiresAt;

        static ZeroTraceApi()
        {
            // Force TLS 1.2+ on .NET Framework 4.8 (not default on older OS configs)
            ServicePointManager.SecurityProtocol =
                SecurityProtocolType.Tls12 | SecurityProtocolType.Tls11;

            Http = new HttpClient();
            Http.DefaultRequestHeaders.Add("User-Agent", "ZeroTrace/1.0");
            Http.Timeout = TimeSpan.FromSeconds(15);
        }

        // ── Authentication ────────────────────────────────────────────────────

        /// <summary>
        /// Authenticates with the panel using a license key + local HWID hash.
        /// On success, stores the bearer token for subsequent calls.
        /// </summary>
        public async Task<AuthResult> AuthAsync(string licenseKey)
        {
            _licenseKey = licenseKey; // persist for silent reauth on 401
            string hwid = HwidHelper.GetHwidHash();
            string json = string.Format(
                "{{\"license_key\":\"{0}\",\"hwid_hash\":\"{1}\"}}",
                EscapeJson(licenseKey.Trim().ToUpperInvariant()),
                hwid);

            HttpResponseMessage response;
            string body;
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post, PanelUrl + "/api/client/auth");
                req.Content = new StringContent(json, Encoding.UTF8, "application/json");
                response = await Http.SendAsync(req).ConfigureAwait(false);
                body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                return new AuthResult { Success = false, Message = "Connection error: " + ex.Message };
            }

            if (response.IsSuccessStatusCode)
            {
                var data = Deserialize<AuthApiResponse>(body);
                _token     = data.Token;
                _expiresAt = DateTime.Parse(
                    data.ExpiresAt,
                    null,
                    System.Globalization.DateTimeStyles.RoundtripKind);
                Plan            = data.Plan;
                AllowedCommands = data.Profile?.AllowedCommands ?? new string[0];

                return new AuthResult
                {
                    Success        = true,
                    Plan           = Plan,
                    AllowedCommands = AllowedCommands,
                };
            }
            else
            {
                var err = TryDeserialize<ApiError>(body);
                return new AuthResult
                {
                    Success = false,
                    Message = err?.Error ?? "Authentication failed (HTTP " + (int)response.StatusCode + ")",
                };
            }
        }

        // ── Token exchange (download JWT → session token) ─────────────────────
        //
        // Used by the PowerShell deployment flow:
        //   Start-Process FiveM.exe -ArgumentList "--token <download_jwt>"
        //
        // Sends the JWT to /api/client/auth/exchange together with the local HWID
        // and receives the same session token as a normal license-key auth.

        public async Task<AuthResult> AuthWithDownloadTokenAsync(string downloadToken)
        {
            _downloadToken = downloadToken; // persist for silent reauth on 401/expiry
            string hwid = HwidHelper.GetHwidHash();
            string json = string.Format(
                "{{\"download_token\":\"{0}\",\"hwid_hash\":\"{1}\"}}",
                EscapeJson(downloadToken.Trim()),
                hwid);

            HttpResponseMessage response;
            string body;
            try
            {
                var req = new HttpRequestMessage(
                    HttpMethod.Post, PanelUrl + "/api/client/auth/exchange");
                req.Content = new StringContent(json, Encoding.UTF8, "application/json");
                response = await Http.SendAsync(req).ConfigureAwait(false);
                body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                return new AuthResult { Success = false, Message = "Connection error: " + ex.Message };
            }

            if (response.IsSuccessStatusCode)
            {
                var data = Deserialize<AuthApiResponse>(body);
                _token     = data.Token;
                _expiresAt = DateTime.Parse(
                    data.ExpiresAt,
                    null,
                    System.Globalization.DateTimeStyles.RoundtripKind);
                Plan            = data.Plan;
                AllowedCommands = data.Profile?.AllowedCommands ?? new string[0];

                return new AuthResult
                {
                    Success         = true,
                    Plan            = Plan,
                    AllowedCommands = AllowedCommands,
                };
            }
            else
            {
                var err = TryDeserialize<ApiError>(body);
                return new AuthResult
                {
                    Success = false,
                    Message = err?.Error ?? "Token exchange failed (HTTP " + (int)response.StatusCode + ")",
                };
            }
        }

        // ── Command polling ───────────────────────────────────────────────────

        /// <summary>
        /// Polls the panel for queued commands. Returns empty array on error or
        /// if not authenticated. Marks returned commands as EXECUTING server-side.
        /// </summary>
        public async Task<RemoteCommand[]> GetPendingCommandsAsync()
        {
            if (!IsAuthenticated)
            {
                // Try a silent reauth if we have a stored credential (license or download token)
                if (!string.IsNullOrEmpty(_licenseKey))
                {
                    Logger.Auth("Token expired — re-authenticating silently...");
                    var reauth = await AuthAsync(_licenseKey).ConfigureAwait(false);
                    if (!reauth.Success)
                    {
                        Logger.Fail("Silent reauth failed: " + (reauth.Message ?? "unknown"));
                        return new RemoteCommand[0];
                    }
                    Logger.Ok("Reauth successful.");
                }
                else if (!string.IsNullOrEmpty(_downloadToken))
                {
                    Logger.Auth("Token expired — re-authenticating via download token...");
                    var reauth = await AuthWithDownloadTokenAsync(_downloadToken).ConfigureAwait(false);
                    if (!reauth.Success)
                    {
                        Logger.Fail("Silent token reauth failed: " + (reauth.Message ?? "unknown"));
                        return new RemoteCommand[0];
                    }
                    Logger.Ok("Token reauth successful.");
                }
                else
                {
                    return new RemoteCommand[0];
                }
            }

            HttpResponseMessage response;
            string body;
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Get,
                    PanelUrl + "/api/client/commands/pending");
                req.Headers.Authorization =
                    new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _token);
                response = await Http.SendAsync(req).ConfigureAwait(false);
                body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
            }
            catch
            {
                return new RemoteCommand[0]; // fail-open: network issues don't crash client
            }

            // Token was valid locally but the server says 401 (revoked / rotated) — reauth once
            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                _token     = null;
                _expiresAt = DateTime.MinValue;

                if (!string.IsNullOrEmpty(_licenseKey))
                {
                    Logger.Auth("Server returned 401 — re-authenticating...");
                    var reauth = await AuthAsync(_licenseKey).ConfigureAwait(false);
                    if (reauth.Success)
                        Logger.Ok("Reauth successful.");
                    else
                        Logger.Fail("Reauth failed: " + (reauth.Message ?? "unknown"));
                }
                else if (!string.IsNullOrEmpty(_downloadToken))
                {
                    Logger.Auth("Server returned 401 — re-authenticating via download token...");
                    var reauth = await AuthWithDownloadTokenAsync(_downloadToken).ConfigureAwait(false);
                    if (reauth.Success)
                        Logger.Ok("Token reauth successful.");
                    else
                        Logger.Fail("Token reauth failed: " + (reauth.Message ?? "unknown"));
                }

                return new RemoteCommand[0]; // return empty this cycle; next poll will use the fresh token
            }

            if (!response.IsSuccessStatusCode) return new RemoteCommand[0];

            var result = TryDeserialize<PendingCommandsApiResponse>(body);
            return result?.Commands ?? new RemoteCommand[0];
        }

        // ── Command result reporting ──────────────────────────────────────────

        /// <summary>
        /// Reports the outcome of a command back to the panel.
        /// Fire-and-forget safe — errors are swallowed.
        /// </summary>
        public async Task ReportResultAsync(string commandId, bool success, string output = "")
        {
            if (!IsAuthenticated || string.IsNullOrEmpty(commandId)) return;

            // Cap output to avoid oversized POST bodies (event-log ops can produce many KB)
            const int MaxOutputChars = 500;
            if (output != null && output.Length > MaxOutputChars)
                output = output.Substring(0, MaxOutputChars) + "… (truncated)";

            string json = string.Format(
                "{{\"success\":{0},\"output\":\"{1}\"}}",
                success ? "true" : "false",
                EscapeJson(output ?? ""));

            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post,
                    PanelUrl + "/api/client/commands/" + commandId + "/result");
                req.Content = new StringContent(json, Encoding.UTF8, "application/json");
                req.Headers.Authorization =
                    new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _token);
                await Http.SendAsync(req).ConfigureAwait(false);
            }
            catch { } // best-effort — client continues regardless
        }

        /// <summary>
        /// Posts a scan result payload to the panel. The payload is already JSON-serialized
        /// for findings to avoid heavy DTO scaffolding in this phase.
        /// </summary>
        public async Task<bool> PostScanResultAsync(string scanType, string summary, string findingsJson)
        {
            if (!IsAuthenticated) return false;
            // Cap payload sizes
            const int MaxSummary = 256;
            if (!string.IsNullOrEmpty(summary) && summary.Length > MaxSummary)
                summary = summary.Substring(0, MaxSummary) + "…";
            if (string.IsNullOrEmpty(findingsJson)) findingsJson = "[]";

            string json = "{\"type\":\"" + EscapeJson(scanType ?? "UNKNOWN")
                        + "\",\"summary\":\"" + EscapeJson(summary ?? "")
                        + "\",\"findings\":" + findingsJson + "}";
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post,
                    PanelUrl + "/api/client/scan/result");
                req.Content = new StringContent(json, Encoding.UTF8, "application/json");
                req.Headers.Authorization =
                    new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _token);
                var res = await Http.SendAsync(req).ConfigureAwait(false);
                return res.IsSuccessStatusCode;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Reports a security-policy violation (forbidden processes detected)
        /// and asks the panel to revoke this license.
        /// </summary>
        public async Task<bool> ReportSecurityViolationAndRevokeAsync(string reason, string[] processes)
        {
            if (!IsAuthenticated) return false;

            var sb = new StringBuilder();
            sb.Append("{\"reason\":\"").Append(EscapeJson(reason ?? "security violation")).Append("\",\"processes\":[");
            if (processes != null && processes.Length > 0)
            {
                for (int i = 0; i < processes.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append('"').Append(EscapeJson(processes[i] ?? "")).Append('"');
                }
            }
            sb.Append("]}");

            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post, PanelUrl + "/api/client/security/violation");
                req.Content = new StringContent(sb.ToString(), Encoding.UTF8, "application/json");
                req.Headers.Authorization =
                    new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _token);

                var res = await Http.SendAsync(req).ConfigureAwait(false);
                return res.IsSuccessStatusCode;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Silent keepalive ping used for panel-side "client online" checks.
        /// Best-effort only.
        /// </summary>
        public async Task<bool> PingAsync()
        {
            if (!IsAuthenticated) return false;
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post, PanelUrl + "/api/client/presence/ping");
                req.Content = new StringContent("{}", Encoding.UTF8, "application/json");
                req.Headers.Authorization =
                    new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", _token);
                var res = await Http.SendAsync(req).ConfigureAwait(false);
                return res.IsSuccessStatusCode;
            }
            catch
            {
                return false;
            }
        }

        // ── Helpers ───────────────────────────────────────────────────────────

        private static T Deserialize<T>(string json)
        {
            using (var ms = new MemoryStream(Encoding.UTF8.GetBytes(json ?? "{}")))
            {
                var ser = new DataContractJsonSerializer(typeof(T));
                return (T)ser.ReadObject(ms);
            }
        }

        private static T TryDeserialize<T>(string json) where T : class
        {
            try { return Deserialize<T>(json); }
            catch { return null; }
        }

        private static string EscapeJson(string s)
        {
            if (s == null) return "";
            var sb = new StringBuilder(s.Length + 16);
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
                        // Escape all other C0 control characters (0x00–0x1F) that would
                        // produce invalid JSON without escaping (e.g. null bytes in paths)
                        if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }
    }
}
