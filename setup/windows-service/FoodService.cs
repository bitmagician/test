using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Threading;

public sealed class FoodService : ServiceBase {
    private volatile bool stopping;
    private Thread worker;
    private readonly object gate = new object();
    private Process server, tunnel;
    private readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    public FoodService() { ServiceName = "FoodInventoryTest"; CanStop = true; CanShutdown = true; }
    public static void Main() { ServiceBase.Run(new FoodService()); }
    protected override void OnStart(string[] args) {
        stopping = false;
        worker = new Thread(Supervise) { IsBackground = true };
        worker.Start();
    }
    private Process Launch(string exe, string args) {
        return Process.Start(new ProcessStartInfo {
            FileName = Path.Combine(root, exe), Arguments = args, WorkingDirectory = root,
            UseShellExecute = false, CreateNoWindow = true
        });
    }
    private static bool Alive(Process p) { return p != null && !p.HasExited; }
    private static void Kill(ref Process p) {
        if (p == null) return;
        try { if (!p.HasExited) { p.Kill(); p.WaitForExit(3000); } } catch {}
        p.Dispose(); p = null;
    }
    private void Supervise() {
        while (!stopping) {
            lock (gate) {
                if (stopping) break;
                try {
                    if (!Alive(server)) {
                        Kill(ref tunnel); Kill(ref server);
                        server = Launch("node.exe", "server.cjs");
                    }
                    if (!Alive(tunnel)) {
                        Kill(ref tunnel);
                        tunnel = Launch("ngrok.exe", "http http://127.0.0.1:8000 --config \"" + Path.Combine(root, "ngrok.yml") + "\"");
                    }
                } catch (Exception e) { try { EventLog.WriteEntry("FoodInventoryTest: " + e.GetType().Name, EventLogEntryType.Error); } catch {} }
            }
            for (int i = 0; i < 50 && !stopping; i++) Thread.Sleep(200);
        }
    }
    protected override void OnStop() { stopping = true; lock (gate) { Kill(ref tunnel); Kill(ref server); } if (worker != null) worker.Join(3000); }
    protected override void OnShutdown() { OnStop(); base.OnShutdown(); }
}
