using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
using System.Diagnostics;
using System.Text.Json;
using System.Security.Cryptography;
using System.Text;

class Studio : Form {
    const string Home = "http://127.0.0.1:3212";
    readonly WebView2 web = new() { Dock = DockStyle.Fill };
    readonly Label status = new() { Text = "CLIPVERSE   /   Studio openen…", Dock = DockStyle.Fill,
        TextAlign = ContentAlignment.MiddleCenter, ForeColor = Color.Lavender, Font = new Font("Segoe UI", 18) };
    [STAThread]
    static void Main(string[] args) {
        bool background = args.Contains("--tray");
        using var wake = new EventWaitHandle(false, EventResetMode.AutoReset,
            @"Local\Clipverse.Studio.Show." + Environment.UserName, out bool first);
        if (!first) {
            if (!background) wake.Set();
            return;
        }
        ApplicationConfiguration.Initialize();
        using var studio = new Studio();
        using var poll = new System.Windows.Forms.Timer { Interval = 250 };
        poll.Tick += (_,_) => { if (wake.WaitOne(0)) studio.RestoreStudio(); };
        poll.Start();
        studio.FormClosed += (_,_) => Application.ExitThread();
        if (!background) studio.Show();
        else {
            // Create the message loop target without showing or focusing the window.
            _ = studio.Handle;
            studio.BeginInvoke(new Action(studio.StartStudio));
        }
        Application.Run();
    }

    readonly NotifyIcon tray = new();
    readonly ContextMenuStrip menu = new();
    readonly System.Windows.Forms.Timer refresh = new() { Interval = 15000 };
    readonly HttpClient stats = new(new HttpClientHandler {AllowAutoRedirect=false, UseProxy=false}) { Timeout = TimeSpan.FromSeconds(4) };
    bool exiting, started, ready, checking;
    FormWindowState previous = FormWindowState.Maximized;

    void RestoreStudio() {
        if (!Visible || WindowState == FormWindowState.Minimized) WindowState = previous;
        Show();
        Activate();
    }

    async Task RefreshLive() {
        if (!ready || checking || IsDisposed) return;
        checking = true;
        try {
            using var json = JsonDocument.Parse(await stats.GetStringAsync(Home+"/api/live-five"));
            var root = json.RootElement;
            var channels = root.GetProperty("channels").EnumerateArray().ToArray();
            int Count(string value) => channels.Count(c => c.TryGetProperty("state", out var state) && state.GetString()==value);
            var active = root.GetProperty("until").GetInt64() > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var text = active ? $"{Count("live")+Count("waiting")} live · {channels.Length} kanalen · {Count("waiting")} wachten" : "Livegroep uit";
            if (active && Count("error")>0) text += $" · {Count("error")} fouten";
            if (!IsDisposed) tray.Text = "Clipverse Studio · " + text;
        } catch (Exception) {
            if (!IsDisposed) tray.Text = "Clipverse Studio · Status tijdelijk niet beschikbaar";
        } finally { checking = false; }
    }

    async void StartStudio() {
        if (started) return;
        started = true;
        try {
            await OpenStudio();
            if (IsDisposed) return;
            ready = true;
            refresh.Start();
            await RefreshLive();
        } catch(Exception e) {
            if (!IsDisposed) {
                status.Text = "Clipverse kon niet starten.\n" + e.Message;
                tray.Text = "Clipverse Studio · Opstarten mislukt";
            }
        }
    }

    Studio() {
        Text = "Clipverse Studio";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(20,17,34);
        web.DefaultBackgroundColor = BackColor;
        Controls.Add(status);
        Controls.Add(web);
        status.BringToFront();
        tray.Icon = Icon;
        tray.Text = "Clipverse Studio · Starten…";
        menu.Items.Add("Clipverse openen", null, (_,_) => RestoreStudio());
        menu.Items.Add("Live volgen", null, (_,_) => {
            RestoreStudio();
            if (ready) web.CoreWebView2.Navigate(Home+"/#live");
        });
        menu.Items.Add("App afsluiten (taken blijven draaien)", null, (_,_) => { exiting = true; Close(); });
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_,_) => RestoreStudio();
        tray.Visible = true;
        refresh.Tick += async (_,_) => await RefreshLive();
        Shown += (_,_) => StartStudio();
        Resize += (_,_) => {
            if (WindowState != FormWindowState.Minimized) previous = WindowState;
        };
        FormClosing += (_,e) => {
            if (!exiting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); }
        };
        FormClosed += (_,_) => {
            refresh.Dispose();
            stats.Dispose();
            tray.Dispose();
            menu.Dispose();
        };
    }

    async Task OpenStudio() {
        string root = File.ReadAllText(Path.Combine(AppContext.BaseDirectory,"project.txt")).Trim();
        if (!File.Exists(Path.Combine(root,"scripts","launcher.js"))) throw new Exception("Projectmap ontbreekt.");
        var start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe"),"scripts/launcher.js") {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true
        };
        start.Environment.Remove("CLIPVERSE_TEST_RUN");
        start.Environment.Remove("CLIPVERSE_TEST_PORT");
        start.Environment.Remove("CLIPVERSE_TEST_DATA");
        using var launcher = Process.Start(start);
        var config = JsonSerializer.Serialize(new[]{root.ToLowerInvariant(),"",""},new JsonSerializerOptions {
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        });
        var id = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(config)))[..32];
        using var client = new HttpClient(new HttpClientHandler {AllowAutoRedirect=false, UseProxy=false}) { Timeout = TimeSpan.FromSeconds(2) };
        var limit = DateTime.UtcNow.AddSeconds(65);
        while(true) {
            if(IsDisposed) return;
            if(DateTime.UtcNow > limit) throw new Exception("Geen verbinding met je lokale Clipverse-project.");
            try {
                using var state = JsonDocument.Parse(await client.GetStringAsync(Home+"/api/update-restart"));
                if(state.RootElement.GetProperty("installation").GetString()!=id)
                    throw new Exception("Poort 3212 is in gebruik door een andere installatie.");
                if(state.RootElement.GetProperty("available").GetBoolean()) break;
            } catch(HttpRequestException) {} catch(TaskCanceledException) {}
            await Task.Delay(400);
        }
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Clipverse","WebView");
        await web.EnsureCoreWebView2Async(await CoreWebView2Environment.CreateAsync(null,dir));
        void External(string url) {
            if(Uri.TryCreate(url,UriKind.Absolute,out var uri) && uri.Scheme=="https")
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});
        }
        web.CoreWebView2.NavigationStarting += (_,e) => {
            if(!e.Uri.StartsWith(Home+"/",StringComparison.Ordinal)) {
                e.Cancel = true;
                if(e.IsUserInitiated) External(e.Uri);
            }
        };
        web.CoreWebView2.NewWindowRequested += (_,e) => {
            e.Handled = true;
            if(!e.IsUserInitiated) return;
            if(e.Uri.StartsWith(Home+"/",StringComparison.Ordinal)) web.CoreWebView2.Navigate(e.Uri);
            else External(e.Uri);
        };
        web.NavigationCompleted += (_,e) => {
            status.Visible = !e.IsSuccess;
            if(!e.IsSuccess) status.Text = "Laden mislukt. " + e.WebErrorStatus;
        };
        web.CoreWebView2.Navigate(Home+"/");
    }
}
