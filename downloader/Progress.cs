using System;
using System.Globalization;

// Turns yt-dlp's progress lines into the speed, size and time shown in the window.
partial class MainForm
{
    // PROGRESS|percent|speed|downloaded|total|estimated total|seconds left; unknown values are "NA".
    void ReadProgress(string[] part)
    {
        if (part.Length < 7) return;
        double percent = Math.Max(0, Math.Min(100, Number(part[1].Replace("%", ""))));
        double speed = Number(part[2]), done = Number(part[3]), total = Number(part[4]), guess = Number(part[5]);
        // yt-dlp's own time left can be wildly wrong for streams, so work it out from what remains.
        double size = total > 0 ? total : guess;
        int left = speed > 0 && size > done ? (int)((size - done) / speed) : 0;

        string info = Bytes(done);
        if (total > 0) info += " / " + Bytes(total);
        else if (guess > 0) info += " / ≈" + Bytes(Math.Max(guess, done));
        if (left > 0) info += "  ·  " + (left >= 60 ? left / 60 + " dk " : "") + left % 60 + " sn kaldı";
        if (slow) info += "  ·  yavaş mod";

        ShowStatus(speed > 0 ? Bytes(speed) + "/s" : speedLabel.Text, info);
        ShowPercent(percent);
        Text = AppName + " - %" + (int)percent;
    }

    static double Number(string text)
    {
        double value;
        return double.TryParse(text.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out value) ? value : 0;
    }

    static string Bytes(double bytes)
    {
        if (bytes >= 1 << 30) return (bytes / (1 << 30)).ToString("0.00", Turkish) + " GB";
        if (bytes >= 1 << 20) return (bytes / (1 << 20)).ToString("0.0", Turkish) + " MB";
        return (bytes / 1024).ToString("0", Turkish) + " KB";
    }
}
