using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

partial class MainForm : Form
{
    const string AppName = "Stream Downloader";

    readonly TextBox urlBox = new TextBox();
    readonly Button folderButton = new Button();
    readonly Label speedLabel = new Label();
    readonly Label infoLabel = new Label();
    readonly Panel track = new Panel();
    readonly Panel fill = new Panel();
    readonly Label percentLabel = new Label();
    readonly Button downloadButton = new Button();
    readonly Button stopButton = new Button();
    readonly Button cancelButton = new Button();

    string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
    string referer; // optional source page, from the second command-line argument
    Process process;
    bool stopped;
    string lastError;
    bool tooMany; // the server answered "429 Too Many Requests" during this run
    bool slow;    // already fell back to one piece at a time
    static readonly Color Back = Color.Black;
    static readonly Color Box = Color.FromArgb(0x11, 0x11, 0x11);
    static readonly Color Ink = Color.White;
    static readonly Color Grey = Color.FromArgb(0x8A, 0x8A, 0x8A);
    static readonly CultureInfo Turkish = CultureInfo.GetCultureInfo("tr-TR");

    MainForm()
    {
        SuspendLayout();
        Text = AppName;
        Font = new Font("Segoe UI", 10f);
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(520, 200);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Back;
        ForeColor = Ink;

        urlBox.SetBounds(12, 10, 496, 26);
        urlBox.AccessibleName = "Bağlantı";
        urlBox.BackColor = Box;
        urlBox.ForeColor = Ink;
        urlBox.BorderStyle = BorderStyle.FixedSingle;
        folderButton.SetBounds(12, 42, 496, 30);
        folderButton.AutoEllipsis = true;
        Flat(folderButton);
        speedLabel.SetBounds(6, 72, 372, 46);
        speedLabel.Font = new Font("Segoe UI", 24f);
        percentLabel.SetBounds(378, 72, 136, 46);
        percentLabel.Font = speedLabel.Font;
        percentLabel.TextAlign = ContentAlignment.TopRight;
        infoLabel.SetBounds(12, 119, 496, 20);
        infoLabel.ForeColor = Grey;
        track.SetBounds(12, 142, 496, 10);
        track.BackColor = Color.FromArgb(0x26, 0x26, 0x26);
        fill.BackColor = Ink;
        fill.Width = 0;
        track.Controls.Add(fill);
        downloadButton.SetBounds(12, 160, 160, 32);
        downloadButton.Text = "İndir";
        Flat(downloadButton);
        stopButton.SetBounds(180, 160, 160, 32);
        stopButton.Text = "Durdur";
        Flat(stopButton);
        cancelButton.SetBounds(348, 160, 160, 32);
        cancelButton.Text = "İptal";
        Flat(cancelButton);

        Controls.AddRange(new Control[] { urlBox, folderButton, speedLabel, percentLabel, infoLabel, track, downloadButton, stopButton, cancelButton });
        ResumeLayout(false); // scales everything to the screen's DPI
        PerformLayout();
        AcceptButton = downloadButton;
        ShowFolder();
        SetBusy(false);
        ShowStatus("Hazır", "");

        // Cue text inside the empty link box.
        urlBox.HandleCreated += delegate { SendMessage(urlBox.Handle, 0x1501, (IntPtr)1, "Video veya .m3u8 bağlantısını yapıştırın"); };
        folderButton.Click += delegate { ChooseFolder(); };
        downloadButton.Click += delegate { StartDownload(); };
        stopButton.Click += delegate { Stop(); };
        cancelButton.Click += delegate { Cancel(); };
        FormClosing += delegate { Stop(); };
    }

    static void Flat(Button button)
    {
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderColor = Color.FromArgb(0x2E, 0x2E, 0x2E);
        button.BackColor = Box;
        button.ForeColor = Ink;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1;
        DwmSetWindowAttribute(Handle, 20, ref dark, 4); // dark title bar; ignored by older Windows
    }

    // The big line and the grey line under it.
    void ShowStatus(string big, string small)
    {
        speedLabel.Text = big;
        infoLabel.Text = small;
    }

    void ShowPercent(double percent)
    {
        fill.SetBounds(0, 0, (int)(track.Width * percent / 100), track.Height);
        percentLabel.Text = percent > 0 ? "%" + (int)percent : "";
    }

    void ShowFolder()
    {
        folderButton.Text = "Kayıt klasörü: " + folder;
    }

    void ChooseFolder()
    {
        if (process != null) return; // not while downloading
        using (var dialog = new FolderBrowserDialog())
        {
            dialog.Description = "Videonun kaydedileceği klasör";
            dialog.SelectedPath = folder;
            if (dialog.ShowDialog(this) == DialogResult.OK)
            {
                folder = dialog.SelectedPath;
                ShowFolder();
            }
        }
    }

    void StartDownload()
    {
        string url = urlBox.Text.Trim();
        Uri parsed;
        if (!Uri.TryCreate(url, UriKind.Absolute, out parsed) ||
            (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps) ||
            url.Contains("\""))
        {
            Warn("Lütfen http:// veya https:// ile başlayan bir bağlantı yapıştırın.");
            return;
        }

        string path = FreshPath();
        string ytDlp = Find("yt-dlp.exe", path);
        string ffmpeg = Find("ffmpeg.exe", path);
        if (ytDlp == null || ffmpeg == null)
        {
            Warn((ytDlp == null ? "yt-dlp" : "ffmpeg") + " bu bilgisayarda bulunamadı.");
            return;
        }

        // HDFilm sends a referer, and its stream links do not always contain ".m3u8".
        bool isStream = parsed.AbsolutePath.IndexOf(".m3u8", StringComparison.OrdinalIgnoreCase) >= 0 ||
            !string.IsNullOrEmpty(referer);
        // Streams are often all named "index" or "master", so add a code made from the link. The same link
        // gets the same name, so pressing "İndir" again continues where it stopped.
        string name = isStream
            ? "%(title).100B " + Code(url) + ".%(ext)s"
            : "%(title).150B [%(id).40B].%(ext)s";

        var args = new List<string>
        {
            "--ignore-config", "--no-playlist", "--newline", "--progress", "--no-color",
            "--encoding", "utf-8", "--windows-filenames",
            "--progress-template", "download:PROGRESS|%(progress._percent_str)s|%(progress.speed)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.eta)s",
            "--concurrent-fragments", "4", // pieces fetched at once
            "--retry-sleep", "http:exp=1:20", "--retry-sleep", "fragment:exp=1:20",
            "--abort-on-unavailable-fragments", // never save a film with missing parts
            "-S", "res,fps,vcodec:h264,acodec:aac",
            "--merge-output-format", "mp4", "--remux-video", "mp4",
            "--ffmpeg-location", ffmpeg,
            "--js-runtimes", "node", // YouTube needs a JavaScript runtime; used if Node.js is installed
            "-P", folder, "-o", name
        };
        if (!string.IsNullOrEmpty(referer)) args.AddRange(new[] { "--referer", referer });
        args.AddRange(new[] { "--", url });

        stopped = false;
        lastError = null;
        tooMany = false;
        slow = false;
        cancelling = false;
        targets.Clear();
        ShowPercent(0);
        if (isStream) CheckSoundThenDownload(ytDlp, ffmpeg, args, path);
        else Download(ytDlp, args, path);
    }

    // Some streams carry sound inside the video and also list a separate sound track. Fetching that too
    // is wasted traffic and can end in "429 Too Many Requests", so look at the first piece of the video.
    void CheckSoundThenDownload(string ytDlp, string ffmpeg, List<string> args, string path)
    {
        string temp = Path.Combine(Path.GetTempPath(), "StreamDownloader-" + Guid.NewGuid().ToString("N"));
        var check = new List<string>(args);
        // The last -P and -o win; --test stops after the first piece.
        check.InsertRange(check.Count - 2, new[] { "-f", "bv*", "--test", "--fixup", "never", "-P", temp, "-o", "check.%(ext)s" });

        var p = NewProcess(ytDlp, check, path);
        Run(p, false, delegate(int code)
        {
            bool sound = code == 0 && HasSound(Path.Combine(Path.GetDirectoryName(ffmpeg), "ffprobe.exe"), temp);
            OnUi(delegate
            {
                if (p != process) return;
                if (stopped) { Finish(p, code); return; }
                // Without a clear yes, download as before: video plus the separate sound.
                if (sound) args.InsertRange(0, new[] { "-f", "bv*" });
                Download(ytDlp, args, path);
            });
        });
    }

    static bool HasSound(string ffprobe, string temp)
    {
        try
        {
            foreach (string file in Directory.GetFiles(temp))
            {
                var info = new ProcessStartInfo(ffprobe, "-v error -select_streams a -show_entries stream=codec_type -of csv=p=0 " + Quote(file));
                info.UseShellExecute = false;
                info.CreateNoWindow = true;
                info.RedirectStandardOutput = true;
                using (var probe = Process.Start(info))
                {
                    if (probe.StandardOutput.ReadToEnd().Contains("audio")) return true;
                }
            }
            return false;
        }
        catch (Exception) { return false; } // no ffprobe or nothing saved: download as before
        finally
        {
            try { Directory.Delete(temp, true); }
            catch (Exception) { } // a leftover in the temp folder does no harm
        }
    }

    void Download(string ytDlp, List<string> args, string path)
    {
        var p = NewProcess(ytDlp, args, path);
        p.StartInfo.RedirectStandardOutput = true;
        p.StartInfo.RedirectStandardError = true;
        p.StartInfo.StandardOutputEncoding = Encoding.UTF8;
        p.StartInfo.StandardErrorEncoding = Encoding.UTF8;
        p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { OnUi(delegate { ReadLine(p, e.Data); }); };
        p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { OnUi(delegate { ReadLine(p, e.Data); }); };
        Run(p, true, delegate(int code)
        {
            OnUi(delegate
            {
                if (p == process && code != 0 && !stopped && tooMany && !slow)
                {
                    // Too many requests: carry on from the same spot, one piece at a time.
                    slow = true;
                    tooMany = false;
                    lastError = null;
                    args[args.IndexOf("--concurrent-fragments") + 1] = "1";
                    Download(ytDlp, args, path);
                }
                else Finish(p, code);
            });
        });
    }

    static string Code(string url)
    {
        using (var sha = SHA1.Create())
            return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(url)), 0, 4).Replace("-", "").ToLowerInvariant();
    }

    static Process NewProcess(string exe, List<string> args, string path)
    {
        var info = new ProcessStartInfo(exe, string.Join(" ", args.ConvertAll(Quote).ToArray()));
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.EnvironmentVariables["Path"] = path;
        return new Process { StartInfo = info };
    }

    // Starts p as the running job (so "Durdur" stops it); done runs on a background thread when it ends.
    void Run(Process p, bool readOutput, Action<int> done)
    {
        try
        {
            p.Start();
        }
        catch (Exception ex)
        {
            process = null;
            SetBusy(false);
            ShowStatus("Başarısız", "");
            Text = AppName;
            Warn("yt-dlp başlatılamadı: " + ex.Message);
            return;
        }
        process = p;
        if (readOutput)
        {
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
        }

        SetBusy(true);
        ShowStatus("Hazırlanıyor...", slow ? "Sunucu yoğun: yavaş modda devam ediliyor" : "");
        Text = AppName + " - Hazırlanıyor...";

        new Thread(delegate()
        {
            p.WaitForExit();
            done(p.ExitCode);
        }) { IsBackground = true }.Start();
    }

    void ReadLine(Process source, string line)
    {
        if (line == null || source != process || stopped) return;

        if (line.Contains("HTTP Error 429")) tooMany = true;
        if (line.StartsWith(Destination)) targets.Add(line.Substring(Destination.Length).Trim());
        if (line.StartsWith("ERROR:"))
        {
            lastError = line.Substring(6).Trim();
            return;
        }
        if (line.StartsWith("PROGRESS|"))
        {
            ReadProgress(line.Split('|'));
        }
        else if (line.StartsWith("[Merger]") || line.StartsWith("[VideoRemuxer]") || line.StartsWith("[Fixup"))
        {
            speedLabel.Text = "MP4 hazırlanıyor...";
            Text = AppName + " - MP4 hazırlanıyor...";
        }
    }

    void Finish(Process p, int code)
    {
        if (p != process) return;
        process = null;
        if (code == 0 && !stopped) targets.Clear(); // finished: nothing left to cancel
        SetBusy(false);
        if (cancelling)
        {
            ShowCancelled();
            return;
        }

        // The grey line keeps showing how much was downloaded.
        if (stopped)
        {
            speedLabel.Text = "Durduruldu";
            Text = AppName + " - Durduruldu";
        }
        else if (code == 0)
        {
            speedLabel.Text = "Tamamlandı";
            ShowPercent(100);
            Text = AppName + " - Tamamlandı";
        }
        else
        {
            speedLabel.Text = "Başarısız";
            Text = AppName + " - Başarısız";
            string reason = lastError ?? "Bilinmeyen hata (kod " + code + ").";
            if (reason.Length > 400) reason = reason.Substring(0, 400) + "...";
            if (tooMany) reason = "Sunucu çok fazla istek aldı. Birkaç dakika bekleyip tekrar İndir'e basın; kaldığı yerden devam eder.";
            Warn("İndirilemedi.\n\n" + reason);
        }
    }

    void Stop()
    {
        if (process == null) return;
        stopped = true;
        try
        {
            // /T also ends the ffmpeg process that yt-dlp starts.
            var kill = new ProcessStartInfo("taskkill.exe", "/PID " + process.Id + " /T /F");
            kill.UseShellExecute = false;
            kill.CreateNoWindow = true;
            using (var k = Process.Start(kill)) k.WaitForExit(5000);
        }
        catch (InvalidOperationException) { } // already exited
    }

    void SetBusy(bool busy)
    {
        downloadButton.Enabled = !busy;
        urlBox.ReadOnly = busy;
        stopButton.Enabled = busy;
        // A button that cannot be pressed turns grey, so its dimmed text stays readable.
        downloadButton.BackColor = busy ? Grey : Ink;
        downloadButton.ForeColor = Back;
        stopButton.BackColor = busy ? Box : Grey;
        // "İptal" also works after "Durdur" or a failure, while unfinished files remain.
        cancelButton.Enabled = busy || targets.Count > 0;
        cancelButton.BackColor = cancelButton.Enabled ? Box : Grey;
    }

    void OnUi(MethodInvoker action)
    {
        if (IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(action); }
        catch (InvalidOperationException) { } // window closed meanwhile
    }

    void Warn(string message)
    {
        MessageBox.Show(this, message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    // PATH as saved in Windows now, so tools installed after sign-in are found too.
    static string FreshPath()
    {
        return string.Join(";", new[]
        {
            Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.User),
            Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.Machine),
            Environment.GetEnvironmentVariable("Path")
        });
    }

    static string Find(string exe, string path)
    {
        string links = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\WinGet\Links");
        foreach (string dir in (links + ";" + path).Split(';'))
        {
            if (dir.Trim().Length == 0 || dir.IndexOfAny(Path.GetInvalidPathChars()) >= 0) continue;
            string full = Path.Combine(Environment.ExpandEnvironmentVariables(dir.Trim()), exe);
            if (File.Exists(full)) return full;
        }
        return null;
    }

    // Windows command-line quoting: backslashes before a quote must be doubled.
    static string Quote(string arg)
    {
        string escaped = Regex.Replace(arg, @"(\\*)""", "$1$1\\\"");
        escaped = Regex.Replace(escaped, @"(\\+)$", "$1$1");
        return "\"" + escaped + "\"";
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hWnd, int attribute, ref int value, int size);

    [STAThread]
    static void Main(string[] args)
    {
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var form = new MainForm();
        // A link given on the command line (HDFilm does this) is filled in, ready to download.
        if (args.Length > 0) form.urlBox.Text = args[0];
        if (args.Length > 1) form.referer = args[1].Trim();
        Application.Run(form);
    }
}
