using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

// "İptal": stops the download and deletes its unfinished files. ("Durdur" keeps them, to continue later.)
partial class MainForm
{
    const string Destination = "[download] Destination: ";

    // The files this download is writing to, as yt-dlp names them.
    readonly HashSet<string> targets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    bool cancelling;

    void Cancel()
    {
        if (MessageBox.Show(this, "İndirme iptal edilsin mi?\nYarım kalan dosyalar silinir.", AppName,
                MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        if (process != null)
        {
            cancelling = true;
            Stop(); // Finish deletes the files once the download has ended
        }
        else if (targets.Count > 0) ShowCancelled(); // stopped or failed earlier
    }

    void ShowCancelled()
    {
        cancelling = false;
        bool deleted = DeleteUnfinished();
        cancelButton.Enabled = !deleted;
        cancelButton.BackColor = deleted ? Grey : Box;
        ShowStatus("İptal edildi", deleted ? "Yarım dosyalar silindi" : "Bazı dosyalar silinemedi, İptal'e tekrar basın");
        ShowPercent(0);
        Text = AppName;
    }

    bool DeleteUnfinished()
    {
        bool all = true;
        foreach (string target in targets)
        {
            string dir = Path.GetDirectoryName(target), name = Path.GetFileName(target);
            if (!Directory.Exists(dir)) continue;
            // "film.f123.mp4" is a finished half (picture or sound only) still waiting to be joined.
            bool half = Regex.IsMatch(name, @"\.f[\w-]+\.\w+$");
            string joining = Path.GetFileNameWithoutExtension(Regex.Replace(name, @"\.f[\w-]+(?=\.\w+$)", "")) + ".temp.";
            foreach (string file in Directory.GetFiles(dir))
            {
                string found = Path.GetFileName(file);
                if (found.StartsWith(name + ".part", StringComparison.OrdinalIgnoreCase) ||
                    found.StartsWith(joining, StringComparison.OrdinalIgnoreCase) ||
                    found.Equals(name + ".ytdl", StringComparison.OrdinalIgnoreCase) ||
                    (half && found.Equals(name, StringComparison.OrdinalIgnoreCase)))
                {
                    all &= Delete(file);
                }
            }
        }
        if (all) targets.Clear();
        return all;
    }

    // A file can stay locked for a moment after the download program is closed.
    static bool Delete(string file)
    {
        for (int attempt = 0; attempt < 10; attempt++)
        {
            try
            {
                File.Delete(file);
                return true;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Thread.Sleep(200);
        }
        return false;
    }
}
