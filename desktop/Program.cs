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
    static void Main() {
        ApplicationConfiguration.Initialize();
        Application.Run(new Studio());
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
        Shown += async (_,_) => {
            try { await OpenStudio(); }
            catch(Exception e) { if(!IsDisposed) status.Text = "Clipverse kon niet starten.\n" + e.Message; }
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
            if(Uri.TryCreate(url,UriKind.Absolute,out var uri) && (uri.Scheme=="https" || uri.AbsoluteUri=="http://localhost:4007/"))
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
