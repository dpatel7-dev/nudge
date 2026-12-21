// nudge's window on Windows: a real app window (Windows Forms), not a web page.
//
// It draws the same things as the web window does on a Mac: Tock's tree in big pixels, a pane of glass
// with the settings, the countdown while it runs, and the stats in the corner. It holds no state of its
// own: nudge (node) sends it the state as a line of JSON whenever something changes, and it sends back a
// line of JSON for each button pressed. Nothing goes over the network, not even to this computer.
//
// Compiled by Windows PowerShell's Add-Type when the window opens (C# 5: no newer syntax here).

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace NudgeUI {

  public static class Json {
    static readonly JavaScriptSerializer js = new JavaScriptSerializer();
    static Json() { js.MaxJsonLength = 16 * 1024 * 1024; }
    public static object Parse(string s) { return js.DeserializeObject(s); }
    public static string Write(object o) { return js.Serialize(o); }
  }

  // reading what nudge sends: a missing value is null, 0, "" or false
  static class V {
    public static Dictionary<string, object> D(object o) { return o as Dictionary<string, object>; }
    public static object G(Dictionary<string, object> d, string k) {
      object v;
      return d != null && d.TryGetValue(k, out v) ? v : null;
    }
    public static double N(object o) {
      if (o == null || o is string || o is bool) return 0;
      try { return Convert.ToDouble(o, CultureInfo.InvariantCulture); } catch { return 0; }
    }
    public static string S(object o) { return o == null ? "" : Convert.ToString(o, CultureInfo.InvariantCulture); }
    public static bool T(object o) {
      if (o == null) return false;
      if (o is bool) return (bool)o;
      if (o is string) return ((string)o).Length > 0;
      if (o is int || o is long || o is double || o is decimal) return N(o) != 0;
      return true;
    }
    public static object[] L(object o) {
      object[] a = o as object[];
      if (a != null) return a;
      System.Collections.ArrayList al = o as System.Collections.ArrayList;
      return al != null ? al.ToArray() : new object[0];
    }
  }

  class Draft {
    public int Every = 5, ForMin = 120;
    public string Action = "jump", Key = "e", Target = "roblox", After = "nothing";
    public bool Awake = true;
    public static Draft From(Dictionary<string, object> d) {
      Draft x = new Draft();
      if (d == null) return x;
      x.Every = (int)V.N(V.G(d, "every"));
      x.ForMin = (int)V.N(V.G(d, "forMin"));
      x.Action = V.S(V.G(d, "action"));
      x.Key = V.S(V.G(d, "key"));
      x.Target = V.S(V.G(d, "target"));
      x.After = V.S(V.G(d, "after"));
      x.Awake = V.T(V.G(d, "awake"));
      if (x.Every < 1) x.Every = 5;
      return x;
    }
    public Draft Copy() { return (Draft)MemberwiseClone(); }
    public Dictionary<string, object> ToDict() {
      Dictionary<string, object> d = new Dictionary<string, object>();
      d["every"] = Every; d["forMin"] = ForMin; d["action"] = Action; d["key"] = Key;
      d["target"] = Target; d["after"] = After; d["awake"] = Awake;
      return d;
    }
  }

  // the colours of the window, by day (light) and by night (dark), as in the web window
  class Pal {
    public Color Ink, Muted, Glass, Edge, Line, Field, Jade, Crown, Sky, Amber, Plum, Go, GoInk, BadBg, WarnBg, Shadow;
    public static Color H(string hex, int a) {
      int v = int.Parse(hex.Substring(1), NumberStyles.HexNumber);
      return Color.FromArgb(a, (v >> 16) & 255, (v >> 8) & 255, v & 255);
    }
    public static Pal Make(bool night) {
      Pal p = new Pal();
      if (!night) {
        p.Ink = H("#1b2420", 255); p.Muted = H("#5f6b66", 255);
        p.Glass = Color.FromArgb(196, 255, 255, 255); p.Edge = Color.FromArgb(230, 255, 255, 255); p.Line = Color.FromArgb(34, 30, 60, 45);
        p.Field = Color.FromArgb(190, 255, 255, 255);
        p.Jade = H("#2f9e6c", 255); p.Crown = H("#d63c43", 255); p.Sky = H("#3f7fc4", 255); p.Amber = H("#c98a12", 255); p.Plum = H("#8a5cc2", 255);
        p.BadBg = Color.FromArgb(30, 214, 60, 67); p.WarnBg = Color.FromArgb(34, 201, 138, 18); p.Shadow = Color.FromArgb(40, 20, 50, 35);
      } else {
        p.Ink = H("#eef3ef", 255); p.Muted = H("#a9b6b0", 255);
        p.Glass = Color.FromArgb(186, 10, 16, 30); p.Edge = Color.FromArgb(40, 255, 255, 255); p.Line = Color.FromArgb(28, 255, 255, 255);
        p.Field = Color.FromArgb(80, 0, 0, 0);
        p.Jade = H("#6fdba6", 255); p.Crown = H("#ff8086", 255); p.Sky = H("#8cbcff", 255); p.Amber = H("#ffc861", 255); p.Plum = H("#c7a2ff", 255);
        p.BadBg = Color.FromArgb(38, 255, 128, 134); p.WarnBg = Color.FromArgb(34, 255, 200, 97); p.Shadow = Color.FromArgb(90, 0, 0, 0);
      }
      p.Go = H("#5ccf98", 255); p.GoInk = H("#0f2a1d", 255);
      return p;
    }
    public static Color Mix(Color a, Color b, double t) {
      return Color.FromArgb(
        (int)Math.Round(a.A + (b.A - a.A) * t), (int)Math.Round(a.R + (b.R - a.R) * t),
        (int)Math.Round(a.G + (b.G - a.G) * t), (int)Math.Round(a.B + (b.B - a.B) * t));
    }
    public static Color A(Color c, int a) { return Color.FromArgb(Math.Max(0, Math.Min(255, a)), c.R, c.G, c.B); }
  }

  // ── Tock's tree, in big pixels (a port of web/scene.js) ──
  class Scene {
    class Star { public int X, Y; public int C; public double P; public bool Big; }
    class Cloud { public double X, Y, W, Vel; }
    class Fly { public double X, Y, P, S; }
    class Leaf { public double X, Y, P; public int C; }
    class Chip { public double X, Y, VX, VY; public int W, C; }
    class Zz { public double X, Y, Born; }

    public int W, H, Scale = 4;
    int ground, trunkX, trunkW, birdX, birdY, canX, canY, canR;
    int[] sky, bg, frame;
    Bitmap bmp;
    bool night;
    Dictionary<string, int[]> P = new Dictionary<string, int[]>();
    List<Star> stars = new List<Star>();
    List<Cloud> clouds = new List<Cloud>();
    List<Fly> flies = new List<Fly>();
    List<Leaf> leaves = new List<Leaf>();
    List<Chip> chips = new List<Chip>();
    List<Zz> zs = new List<Zz>();
    double peckAt = -1e9, blinkAt = 0, lastZ = 0, last = 0;
    public string Mood = "awake";
    string[] bird = new string[0];
    Dictionary<char, int> ink = new Dictionary<char, int>();
    Random rand = new Random();
    readonly List<double> peckChips = new List<double>();

    static int C(string hex) { return unchecked((int)0xFF000000) | int.Parse(hex.Substring(1), NumberStyles.HexNumber); }
    static int[] Cs(params string[] h) { int[] r = new int[h.Length]; for (int i = 0; i < h.Length; i++) r[i] = C(h[i]); return r; }

    public void SetTock(object[] birdRows, Dictionary<string, object> inks) {
      bird = new string[birdRows.Length];
      for (int i = 0; i < birdRows.Length; i++) bird[i] = V.S(birdRows[i]);
      ink.Clear();
      if (inks != null) foreach (KeyValuePair<string, object> kv in inks) if (kv.Key.Length == 1) ink[kv.Key[0]] = C(V.S(kv.Value));
    }

    // a small seeded random, so the hills and trees stay put
    class Seeded {
      uint s;
      public Seeded(uint seed) { s = seed; }
      public double Next() { s = unchecked(s * 1664525u + 1013904223u); return s / 4294967296.0; }
    }

    void Palette(bool n) {
      P.Clear();
      if (!n) {
        P["sky"] = Cs("#c9e2f4", "#e4f0f2", "#f8efd9");
        P["hills"] = Cs("#d3e6c9", "#b3d3a3", "#8fbe7c"); P["far"] = Cs("#9fc795");
        P["grass"] = Cs("#6aa955"); P["grassDark"] = Cs("#55934a"); P["tip"] = Cs("#8fcf6c");
        P["flower"] = Cs("#ff7a7a", "#ffd34d", "#b18cff", "#ffffff", "#ff9ad5");
        P["bark"] = Cs("#8a6a4f"); P["barkDark"] = Cs("#5e4634"); P["barkLight"] = Cs("#a8855f"); P["hole"] = Cs("#2c2019");
        P["leaf"] = Cs("#3f8a45", "#57a452", "#76be5f", "#9bd178");
        P["sun"] = Cs("#ffd34d"); P["sunRim"] = Cs("#ffb12e"); P["cloud"] = Cs("#ffffff"); P["cloudShade"] = Cs("#e3ebf1");
        P["fall"] = Cs("#7fb35a", "#a6c94b", "#e3b341", "#d9822b"); P["chip"] = Cs("#c7a47a", "#a8855f", "#e2c9a0");
      } else {
        P["sky"] = Cs("#070b18", "#101a36", "#1b3146");
        P["hills"] = Cs("#16213b", "#111a30", "#0c1324"); P["far"] = Cs("#1c2a47");
        P["grass"] = Cs("#0b1220"); P["grassDark"] = Cs("#080d18"); P["tip"] = Cs("#15223b");
        P["flower"] = new int[0];
        P["bark"] = Cs("#2e2a38"); P["barkDark"] = Cs("#1d1a26"); P["barkLight"] = Cs("#454056"); P["hole"] = Cs("#07080d");
        P["leaf"] = Cs("#0e1b2c", "#14283c", "#1c364d", "#27475f");
        P["moon"] = Cs("#f1f0ea"); P["moonShade"] = Cs("#cfd3d8"); P["star"] = Cs("#ffffff", "#dfe6ff", "#ffe8c2", "#cfd8ff");
        P["firefly"] = Cs("#ffd36b"); P["chip"] = Cs("#5a4f63", "#463d50", "#77697f");
      }
    }

    static int MixC(int a, int b, double t) {
      int r = (int)Math.Round(((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * t));
      int g = (int)Math.Round(((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * t));
      int bl = (int)Math.Round((a & 255) + (((b & 255) - (a & 255)) * t));
      return unchecked((int)0xFF000000) | (r << 16) | (g << 8) | bl;
    }

    void Px(int[] buf, int c, double x, double y, int w, int h, double alpha) {
      int x0 = (int)Math.Round(x), y0 = (int)Math.Round(y);
      for (int yy = Math.Max(0, y0); yy < Math.Min(H, y0 + h); yy++) {
        for (int xx = Math.Max(0, x0); xx < Math.Min(W, x0 + w); xx++) {
          int i = yy * W + xx;
          if (alpha >= 1 || buf[i] == 0) buf[i] = alpha >= 1 ? c : MixC(buf[i] == 0 ? c : buf[i], c, alpha);
          else buf[i] = MixC(buf[i], c, alpha);
        }
      }
    }
    void Px(int[] buf, int c, double x, double y) { Px(buf, c, x, y, 1, 1, 1); }

    public void Build(int clientW, int clientH, bool n) {
      night = n;
      Palette(n);
      Scale = clientW < 700 ? 3 : 4;
      W = Math.Max(40, (int)Math.Ceiling(clientW / (double)Scale));
      H = Math.Max(40, (int)Math.Ceiling(clientH / (double)Scale));
      ground = (int)Math.Round(H * 0.88);
      trunkW = Math.Max(12, (int)Math.Round(W * 0.05));
      trunkX = Math.Min(W - trunkW - 6, (int)Math.Round(W * 0.87 - trunkW / 2.0));
      birdX = trunkX - 11;
      birdY = Math.Min(ground - 26, (int)Math.Round(H * 0.56));
      canX = trunkX + trunkW / 2; canY = (int)Math.Round(H * 0.13);
      canR = Math.Max(26, Math.Min(70, (int)Math.Round(W * 0.15)));
      sky = new int[W * H]; bg = new int[W * H]; frame = new int[W * H];
      if (bmp != null) bmp.Dispose();
      bmp = new Bitmap(W, H, PixelFormat.Format32bppArgb);
      Seeded rnd = new Seeded(7);

      // the sky: three colours, banded the way pixel skies are
      int bands = 14;
      int[] sk = P["sky"];
      for (int i = 0; i < bands; i++) {
        double t = i / (double)(bands - 1);
        int c = t < 0.5 ? MixC(sk[0], sk[1], t * 2) : MixC(sk[1], sk[2], (t - 0.5) * 2);
        Px(sky, c, 0, Math.Floor(i * ground / (double)bands), W, (int)Math.Ceiling(ground / (double)bands) + 1, 1);
      }
      Px(sky, sk[2], 0, ground, W, H - ground, 1);

      // hills, far to near
      double[] baseY = { 0.64, 0.71, 0.79 };
      for (int l = 0; l < 3; l++) {
        double ph1 = rnd.Next() * 6, ph2 = rnd.Next() * 6, amp = 5 - l;
        for (int x = 0; x < W; x++) {
          int y = (int)Math.Round(H * baseY[l] + Math.Sin(x / (40.0 + l * 9) + ph1) * amp + Math.Sin(x / (17.0 + l * 5) + ph2) * (amp / 2));
          Px(bg, P["hills"][l], x, y, 1, H - y, 1);
        }
        if (l < 2) {
          for (int k = 0; k < 9; k++) {
            int tx = (int)Math.Floor(rnd.Next() * W * 0.72);
            int ty = (int)Math.Round(H * baseY[l] + Math.Sin(tx / (40.0 + l * 9) + ph1) * amp + Math.Sin(tx / (17.0 + l * 5) + ph2) * (amp / 2));
            int th = 5 + (int)Math.Floor(rnd.Next() * 5) - l;
            int tc = l == 0 ? P["far"][0] : P["hills"][2];
            for (int r = 0; r < th; r++) { int half = (int)Math.Floor((r / (double)th) * (th / 2.6)); Px(bg, tc, tx - half, ty - th + r, half * 2 + 1, 1, 1); }
          }
        }
      }

      // the grass
      Px(bg, P["grass"][0], 0, ground, W, H - ground, 1);
      for (int gx = 0; gx < W; gx++) {
        int hgt = 1 + (int)Math.Floor(rnd.Next() * 3);
        if (rnd.Next() < 0.55) Px(bg, P["tip"][0], gx, ground - hgt, 1, hgt, 1);
        if (rnd.Next() < 0.22) Px(bg, P["grassDark"][0], gx, ground + 1 + Math.Floor(rnd.Next() * (H - ground - 2)), 1, 1, 1);
        int[] fl = P["flower"];
        if (fl.Length > 0 && rnd.Next() < 0.035) Px(bg, fl[(int)Math.Floor(rnd.Next() * fl.Length)], gx, ground - hgt - 1, 1, 1, 1);
      }

      // the big tree: a branch, the leaves, then the trunk over them
      double cx = canX, cy = canY, R = canR;
      for (int bx = 0; bx < R * 0.9; bx++) Px(bg, P["barkDark"][0], Math.Round(cx - bx), Math.Round(cy + R * 0.55 - bx * 0.35), 2, 2, 1);
      List<double[]> blobs = new List<double[]>();
      for (int n2 = 0; n2 < 34; n2++) {
        double a = rnd.Next() * Math.PI * 2, d = Math.Sqrt(rnd.Next()) * R;
        blobs.Add(new double[] { cx + Math.Cos(a) * d * 1.2, cy + Math.Sin(a) * d * 0.75, 7 + rnd.Next() * (R * 0.32) });
      }
      blobs.Sort(delegate (double[] p, double[] q) { return p[1].CompareTo(q[1]); });
      int[][] passes = { new int[] { 0, 0, 0, 0 }, new int[] { 1, -1, -1, 2 }, new int[] { 2, -2, -3, 5 } };
      int[] lf = P["leaf"];
      foreach (int[] pass in passes) {
        foreach (double[] b in blobs) {
          double rr = b[2] - pass[3];
          if (rr < 2) continue;
          int ri = (int)Math.Ceiling(rr);
          for (int yy = -ri; yy <= ri; yy++) for (int xx = -ri; xx <= ri; xx++) {
            if (xx * xx + yy * yy > rr * rr) continue;
            int col = lf[pass[0] + (pass[0] == 2 && yy < -rr * 0.4 ? 1 : 0)];
            Px(bg, col, Math.Round(b[0] + xx + pass[1]), Math.Round(b[1] + yy + pass[2]));
          }
        }
      }
      for (int sp = 0; sp < R * R * 0.12; sp++) {
        double a2 = rnd.Next() * Math.PI * 2, d2 = Math.Sqrt(rnd.Next()) * R;
        Px(bg, lf[rnd.Next() < 0.5 ? 0 : 3], Math.Round(cx + Math.Cos(a2) * d2 * 1.1), Math.Round(cy + Math.Sin(a2) * d2 * 0.7));
      }
      // the trunk, with bark, a hole and roots
      int top = (int)Math.Round(cy + R * 0.2);
      for (int yy2 = top; yy2 < ground + 3; yy2++) {
        int flare = Math.Max(0, yy2 - (ground - 5));
        int x0 = trunkX - flare, w = trunkW + flare * 2;
        Px(bg, P["bark"][0], x0, yy2, w, 1, 1);
        Px(bg, P["barkDark"][0], x0 + w - 2, yy2, 2, 1, 1);
        Px(bg, P["barkLight"][0], x0 + 1, yy2, 1, 1, 1);
      }
      for (int s2 = 0; s2 < (ground - top) * 0.9; s2++) {
        int sx = trunkX + 2 + (int)Math.Floor(rnd.Next() * (trunkW - 4)), sy = top + (int)Math.Floor(rnd.Next() * (ground - top)), len = 2 + (int)Math.Floor(rnd.Next() * 4);
        Px(bg, rnd.Next() < 0.7 ? P["barkDark"][0] : P["barkLight"][0], sx, sy, 1, len, 1);
      }
      int hx = trunkX + (int)Math.Round(trunkW / 2.0) - 2, hy = birdY - 16;
      if (hy > top + 4) { Px(bg, P["barkDark"][0], hx - 1, hy - 1, 5, 6, 1); Px(bg, P["hole"][0], hx, hy, 3, 5, 1); Px(bg, P["hole"][0], hx - 1, hy + 1, 5, 3, 1); }

      // stars or clouds
      Seeded r2 = new Seeded(11);
      stars.Clear(); clouds.Clear(); flies.Clear(); leaves.Clear();
      if (night) {
        int count = (int)Math.Round(W * H / 700.0);
        for (int st = 0; st < count; st++) {
          Star s = new Star();
          s.X = (int)Math.Floor(r2.Next() * W); s.Y = (int)Math.Floor(r2.Next() * H * 0.58);
          s.C = P["star"][(int)Math.Floor(r2.Next() * 4)]; s.P = r2.Next() * 6; s.Big = r2.Next() < 0.08;
          stars.Add(s);
        }
        for (int f = 0; f < 10; f++) { Fly fl2 = new Fly(); fl2.X = r2.Next() * W; fl2.Y = ground - 4 - r2.Next() * H * 0.25; fl2.P = r2.Next() * 6; fl2.S = 0.4 + r2.Next() * 0.6; flies.Add(fl2); }
      } else {
        for (int cl = 0; cl < 4; cl++) { Cloud c = new Cloud(); c.X = W * (0.25 + cl * 0.2) + r2.Next() * W * 0.1; c.Y = 10 + r2.Next() * H * 0.28; c.W = 20 + r2.Next() * 24; c.Vel = 0.6 + r2.Next() * 0.9; clouds.Add(c); }
      }
      last = 0;
    }

    void DrawCloud(Cloud c) {
      int x = (int)Math.Round(c.X), y = (int)Math.Round(c.Y), w = (int)Math.Round(c.W);
      int r1 = Math.Max(3, (int)Math.Round(w * 0.16)), r2 = Math.Max(4, (int)Math.Round(w * 0.22));
      int[,] puffs = { { x + r1, y + r2 - r1, r1 }, { x + (int)Math.Round(w * 0.45), y, r2 }, { x + w - r1, y + r2 - r1 + 1, r1 } };
      for (int i = 0; i < 3; i++) {
        int pr = puffs[i, 2];
        for (int yy = -pr; yy <= 0; yy++) for (int xx = -pr; xx <= pr; xx++) if (xx * xx + yy * yy <= pr * pr) Px(frame, P["cloud"][0], puffs[i, 0] + xx, puffs[i, 1] + yy);
      }
      Px(frame, P["cloud"][0], x, y + r2 - 1, w + 1, 2, 1);
      Px(frame, P["cloudShade"][0], x + 1, y + r2 + 1, w - 1, 1, 1);
    }

    public void Peck(double t) {
      peckAt = t;
      peckChips.Add(t); peckChips.Add(t + 220); peckChips.Add(t + 440);
    }

    public bool Busy(double t) { return t - peckAt < 1500 || chips.Count > 0 || zs.Count > 0 || Mood == "nap"; }

    /** One frame, as a picture W x H (draw it Scale times bigger). */
    public Bitmap Frame(double t) {
      double dt = last == 0 ? 48 : Math.Min(200, t - last);
      last = t;
      Array.Copy(sky, frame, frame.Length);
      // the sky's things
      if (night) {
        int mx = (int)Math.Round(W * 0.13), my = (int)Math.Round(H * 0.13);
        for (int yy = -6; yy <= 6; yy++) for (int xx = -6; xx <= 6; xx++) {
          if (xx * xx + yy * yy > 36) continue;
          Px(frame, (xx - 2) * (xx - 2) + (yy + 1) * (yy + 1) < 30 && xx > 1 ? P["moonShade"][0] : P["moon"][0], mx + xx, my + yy);
        }
        foreach (Star s in stars) {
          double tw = 0.5 + 0.5 * Math.Sin(t / 700 + s.P);
          if (tw < 0.25) continue;
          Px(frame, s.C, s.X, s.Y, 1, 1, 0.45 + tw * 0.55);
          if (s.Big && tw > 0.8) { Px(frame, s.C, s.X - 1, s.Y); Px(frame, s.C, s.X + 1, s.Y); Px(frame, s.C, s.X, s.Y - 1); Px(frame, s.C, s.X, s.Y + 1); }
        }
      } else {
        int sx = (int)Math.Round(W * 0.12), sy = (int)Math.Round(H * 0.12);
        for (int y2 = -7; y2 <= 7; y2++) for (int x2 = -7; x2 <= 7; x2++) {
          int d = x2 * x2 + y2 * y2;
          if (d <= 49) Px(frame, d > 36 ? P["sunRim"][0] : P["sun"][0], sx + x2, sy + y2);
        }
        foreach (Cloud c in clouds) {
          c.X += c.Vel * 0.05 * (dt / 48);
          if (c.X > W + 10) c.X = -c.W - 10;
          DrawCloud(c);
        }
      }
      // the hills, grass and tree over the sky
      for (int i = 0; i < frame.Length; i++) if (bg[i] != 0) frame[i] = bg[i];
      // life: fireflies at night, a falling leaf by day
      if (night) {
        foreach (Fly f in flies) {
          f.X += Math.Sin(t / 1900 + f.P) * 0.08 * f.S; f.Y += Math.Cos(t / 1500 + f.P) * 0.05 * f.S;
          double glow = 0.5 + 0.5 * Math.Sin(t / 500 + f.P * 3);
          if (glow < 0.2) continue;
          Px(frame, P["firefly"][0], f.X - 1, f.Y - 1, 3, 3, glow * 0.35);
          Px(frame, P["firefly"][0], f.X, f.Y, 1, 1, glow);
        }
      } else {
        if (leaves.Count < 3 && rand.NextDouble() < dt / 9000) {
          Leaf l = new Leaf(); l.X = canX - canR + rand.NextDouble() * canR * 2; l.Y = canY + canR * 0.5;
          l.C = P["fall"][rand.Next(P["fall"].Length)]; l.P = rand.NextDouble() * 6; leaves.Add(l);
        }
        for (int i = leaves.Count - 1; i >= 0; i--) {
          Leaf l = leaves[i];
          l.Y += dt * 0.006; l.X += Math.Sin(t / 600 + l.P) * 0.12 - 0.03;
          Px(frame, l.C, l.X, l.Y, 2, 1, 1);
          if (l.Y >= ground) leaves.RemoveAt(i);
        }
      }
      // Tock: leaning in to tap (tok tok tok), blinking, napping
      double since = t - peckAt;
      bool pecking = since >= 0 && since < 660;
      int lean = pecking && ((int)Math.Floor(since / 110)) % 2 == 0 ? 1 : 0;
      bool shut = Mood == "nap" || (t > blinkAt && t < blinkAt + 130);
      if (t > blinkAt + 130) blinkAt = t + 2600 + rand.NextDouble() * 3800;
      for (int y = 0; y < bird.Length; y++) {
        int dx = y <= 8 ? lean : 0;
        for (int x = 0; x < bird[y].Length; x++) {
          char c = bird[y][x];
          if (c == '.') continue;
          if (shut && (c == 'E' || (y == 4 && x == 5))) c = 'K';
          int col;
          if (ink.TryGetValue(c, out col)) Px(frame, col, birdX + x + dx, birdY + y);
        }
      }
      // wood chips
      for (int i = peckChips.Count - 1; i >= 0; i--) {
        if (t < peckChips[i]) continue;
        peckChips.RemoveAt(i);
        for (int k = 0; k < 3; k++) {
          Chip ch = new Chip(); ch.X = trunkX - 1; ch.Y = birdY + 4; ch.VX = -0.4 - rand.NextDouble() * 0.8; ch.VY = -0.8 - rand.NextDouble() * 0.7;
          ch.W = rand.NextDouble() < 0.5 ? 2 : 1; ch.C = P["chip"][rand.Next(P["chip"].Length)]; chips.Add(ch);
        }
      }
      for (int i = chips.Count - 1; i >= 0; i--) {
        Chip ch = chips[i];
        double steps = dt / 48;
        ch.X += ch.VX * steps; ch.Y += ch.VY * steps; ch.VY += 0.09 * steps;
        Px(frame, ch.C, ch.X, ch.Y, ch.W, 1, 1);
        if (ch.Y >= ground) chips.RemoveAt(i);
      }
      // naps
      if (Mood == "nap" && t - lastZ > 1500) { Zz z0 = new Zz(); z0.X = birdX + 3; z0.Y = birdY - 2; z0.Born = t; zs.Add(z0); lastZ = t; }
      int zc = night ? C("#cfd8ff") : C("#5a6b80");
      for (int i = zs.Count - 1; i >= 0; i--) {
        Zz z = zs[i];
        double age = (t - z.Born) / 2400;
        if (age > 1) { zs.RemoveAt(i); continue; }
        double zx = Math.Round(z.X - age * 8), zy = Math.Round(z.Y - age * 10), al = 1 - age;
        Px(frame, zc, zx, zy, 3, 1, al); Px(frame, zc, zx + 1, zy + 1, 1, 1, al); Px(frame, zc, zx, zy + 2, 3, 1, al);
      }
      BitmapData data = bmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
      for (int y = 0; y < H; y++) Marshal.Copy(frame, y * W, new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride), W);
      bmp.UnlockBits(data);
      return bmp;
    }
  }

  class Hit {
    public RectangleF R;
    public string Id, V;
    public bool Off;
    public Hit(RectangleF r, string id, string v, bool off) { R = r; Id = id; V = v; Off = off; }
  }

  public class MainForm : Form {
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    StreamWriter outw;
    readonly object outLock = new object();
    Dictionary<string, object> st;
    Draft draft;
    double skew = 0;
    int seen = -1;
    double lastTried = -1, triedAt = 0;
    string tryNote = "";
    int tryKind = 0; // 0 neutral, 1 good, 2 bad
    string error = "";
    bool gone = false, statsOpen = false, quitting = false;
    string look = "auto";
    bool night = false;
    Pal pal = Pal.Make(false);
    Scene scene = new Scene();
    bool sceneReady = false;
    float K = 1;
    Font fTitle, fBody, fBodyB, fLede, fSmall, fSmallB, fChip, fChipB, fBig, fName, fTiny;
    StringFormat SF, SF1;
    Graphics G;
    List<Hit> hits = new List<Hit>();
    Hit hover;
    float scrollY = 0, contentH = 0;
    System.Windows.Forms.Timer timer;
    DateTime t0 = DateTime.UtcNow;
    string shotPath = Environment.GetEnvironmentVariable("NUDGE_WINDOW_SHOT");
    DateTime firstState = DateTime.MinValue;
    Bitmap tockMini;
    static readonly string[] KEYS = "a b c d e f g h i j k l m n o p q r s t u v w x y z 0 1 2 3 4 5 6 7 8 9 space enter tab left right up down".Split(' ');

    public MainForm() {
      timer = new System.Windows.Forms.Timer();
      timer.Interval = 60;
      timer.Tick += delegate { OnTick(); };
      outw = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
      outw.AutoFlush = true;
      Text = "nudge";
      SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
      using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) K = Math.Max(1f, g.DpiX / 96f);
      Rectangle wa = Screen.PrimaryScreen.WorkingArea;
      int w = (int)Math.Min(1000 * K, wa.Width - 40), h = (int)Math.Min(740 * K, wa.Height - 40);
      ClientSize = new Size(w, h);
      MinimumSize = new Size((int)(560 * K), (int)(420 * K));
      StartPosition = FormStartPosition.CenterScreen;
      KeyPreview = true;
      string ff = "Segoe UI";
      fTitle = new Font(ff, 26 * K, FontStyle.Bold, GraphicsUnit.Pixel);
      fBody = new Font(ff, 15 * K, FontStyle.Regular, GraphicsUnit.Pixel);
      fBodyB = new Font(ff, 15 * K, FontStyle.Bold, GraphicsUnit.Pixel);
      fLede = new Font(ff, 17 * K, FontStyle.Regular, GraphicsUnit.Pixel);
      fSmall = new Font(ff, 13.5f * K, FontStyle.Regular, GraphicsUnit.Pixel);
      fSmallB = new Font(ff, 13.5f * K, FontStyle.Bold, GraphicsUnit.Pixel);
      fChip = new Font(ff, 14 * K, FontStyle.Regular, GraphicsUnit.Pixel);
      fChipB = new Font(ff, 14 * K, FontStyle.Bold, GraphicsUnit.Pixel);
      fName = new Font(ff, 14 * K, FontStyle.Bold, GraphicsUnit.Pixel);
      fTiny = new Font(ff, 12.5f * K, FontStyle.Regular, GraphicsUnit.Pixel);
      fBig = new Font("Segoe UI Semibold", 44 * K, FontStyle.Regular, GraphicsUnit.Pixel);
      SF = new StringFormat(StringFormat.GenericTypographic);
      SF.FormatFlags |= StringFormatFlags.MeasureTrailingSpaces;
      SF.Trimming = StringTrimming.Word;
      SF1 = new StringFormat(SF);
      SF1.FormatFlags |= StringFormatFlags.NoWrap;
      SF1.Trimming = StringTrimming.EllipsisCharacter;
    }

    protected override void OnHandleCreated(EventArgs e) {
      base.OnHandleCreated(e);
      Thread th = new Thread(ReadLoop);
      th.IsBackground = true;
      th.Start();
      timer.Start();
    }

    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }

    // Really on the screen, in front. (nudge starts this without a console window, and Windows takes
    // that to mean "and hide its first window" too, whatever the window asks for. So: ask again.)
    void Reveal() {
      if (!IsWindowVisible(Handle) || IsIconic(Handle)) ShowWindow(Handle, 9); // SW_RESTORE
      if (!IsWindowVisible(Handle)) ShowWindow(Handle, 5); // SW_SHOW
      // (Windows only lets the app you're using take the front: on top for a moment does it)
      TopMost = true;
      TopMost = false;
      Activate();
      SetForegroundWindow(Handle);
    }

    protected override void OnShown(EventArgs e) {
      base.OnShown(e);
      bool was = IsWindowVisible(Handle);
      Reveal();
      Dictionary<string, object> d = new Dictionary<string, object>();
      d["t"] = "ready";
      d["visible"] = IsWindowVisible(Handle);
      d["wasVisible"] = was;
      Send(d);
    }

    void ReadLoop() {
      try {
        StreamReader rd = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        string line;
        while ((line = rd.ReadLine()) != null) {
          string l = line;
          try { BeginInvoke(new Action<string>(OnLine), l); } catch { }
        }
      } catch { }
      try { BeginInvoke(new Action(OnGone)); } catch { }
    }

    void OnGone() {
      // nudge itself has stopped (its terminal was closed): nothing to show any more
      gone = true;
      if (quitting) { Close(); return; }
      error = "nudge isn't running any more (its terminal window was closed). Type nudge in a terminal to start it again.";
      Invalidate();
    }

    void OnLine(string line) {
      Dictionary<string, object> m;
      try { m = V.D(Json.Parse(line)); } catch { return; }
      if (m == null) return;
      string t = V.S(V.G(m, "t"));
      if (t == "init") {
        Dictionary<string, object> tock = V.D(V.G(m, "tock"));
        look = V.S(V.G(m, "look"));
        statsOpen = V.T(V.G(m, "stats"));
        if (tock != null) {
          scene.SetTock(V.L(V.G(tock, "bird")), V.D(V.G(tock, "ink")));
          MakeIcon(V.L(V.G(tock, "mini")), V.D(V.G(tock, "ink")));
        }
        Theme();
      } else if (t == "state") {
        Take(V.D(V.G(m, "s")));
      } else if (t == "error") {
        error = V.S(V.G(m, "text"));
        Invalidate();
      } else if (t == "look") {
        look = V.S(V.G(m, "look"));
        Theme();
      } else if (t == "front") {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Reveal();
      } else if (t == "close") {
        quitting = true;
        Close();
      }
    }

    void Send(string k, object v) {
      Dictionary<string, object> d = new Dictionary<string, object>();
      d[k] = v;
      Send(d);
    }
    void Send(Dictionary<string, object> d) {
      try { lock (outLock) { outw.WriteLine(Json.Write(d)); } } catch { }
    }
    void Act(string action) { Act(action, false); }
    void Act(string action, bool withSettings) {
      error = "";
      Dictionary<string, object> d = new Dictionary<string, object>();
      d["action"] = action;
      if (withSettings && draft != null) d["settings"] = draft.ToDict();
      Send(d);
      Invalidate();
    }

    // light or dark: nudge's own choice (the same file as all the apps), else Windows' setting for apps
    void Theme() {
      bool n;
      if (look == "dark") n = true;
      else if (look == "light") n = false;
      else {
        n = false;
        try {
          object v = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1);
          n = v is int && (int)v == 0;
        } catch { }
      }
      night = n;
      pal = Pal.Make(n);
      BackColor = n ? Color.FromArgb(16, 26, 54) : Color.FromArgb(228, 240, 242);
      try { int on = n ? 1 : 0; DwmSetWindowAttribute(Handle, 20, ref on, 4); } catch { }
      scene.Build(ClientSize.Width, ClientSize.Height, night);
      sceneReady = true;
      Invalidate();
    }

    void MakeIcon(object[] rows, Dictionary<string, object> inks) {
      try {
        int h = rows.Length, w = 0;
        foreach (object r in rows) w = Math.Max(w, V.S(r).Length);
        tockMini = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        for (int y = 0; y < h; y++) {
          string row = V.S(rows[y]);
          for (int x = 0; x < row.Length; x++) {
            object c = V.G(inks, row[x].ToString());
            if (c != null) tockMini.SetPixel(x, y, Pal.H(V.S(c), 255));
          }
        }
        Bitmap big = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(big)) {
          g.InterpolationMode = InterpolationMode.NearestNeighbor;
          g.PixelOffsetMode = PixelOffsetMode.Half;
          int s = Math.Max(1, Math.Min(32 / w, 32 / h));
          g.DrawImage(tockMini, (32 - w * s) / 2, (32 - h * s) / 2, w * s, h * s);
        }
        Icon = Icon.FromHandle(big.GetHicon());
      } catch { }
    }

    protected override void OnResize(EventArgs e) {
      base.OnResize(e);
      if (sceneReady && ClientSize.Width > 0 && ClientSize.Height > 0) scene.Build(ClientSize.Width, ClientSize.Height, night);
      Invalidate();
    }

    double Ms() { return (DateTime.UtcNow - t0).TotalMilliseconds; }
    double Now() { return (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds + skew; }

    void OnTick() {
      Invalidate();
      if (shotPath != null && firstState != DateTime.MinValue && (DateTime.UtcNow - firstState).TotalMilliseconds > 1500) {
        // (the tests: a picture of the window, then goodbye)
        string p = shotPath;
        shotPath = null;
        try {
          using (Bitmap b = new Bitmap(ClientSize.Width, ClientSize.Height))
          using (Graphics g = Graphics.FromImage(b)) {
            g.Clear(BackColor);
            OnPaint(new PaintEventArgs(g, ClientRectangle));
            b.Save(p, ImageFormat.Png);
          }
          // and what's really on the screen there, to check it shows
          RECT r;
          GetWindowRect(Handle, out r);
          using (Bitmap b = new Bitmap(Math.Max(1, r.Right - r.Left), Math.Max(1, r.Bottom - r.Top)))
          using (Graphics g = Graphics.FromImage(b)) {
            g.CopyFromScreen(r.Left, r.Top, 0, 0, b.Size);
            b.Save(Path.Combine(Path.GetDirectoryName(p), Path.GetFileNameWithoutExtension(p) + "-screen.png"), ImageFormat.Png);
          }
        } catch (Exception x) { Send("shotError", x.Message); }
        Dictionary<string, object> d = new Dictionary<string, object>();
        d["shot"] = p;
        d["visible"] = IsWindowVisible(Handle);
        d["front"] = GetForegroundWindow() == Handle;
        Send(d);
      }
    }

    // ── the state from nudge ──
    void Take(Dictionary<string, object> s) {
      if (s == null) return;
      bool first = st == null;
      st = s;
      if (firstState == DateTime.MinValue) firstState = DateTime.UtcNow;
      skew = V.N(V.G(s, "now")) - (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
      Draft fresh = Draft.From(V.D(V.G(s, "settings")));
      string ph = V.S(V.G(s, "phase"));
      if (first || draft == null) draft = fresh.Copy();
      else { draft.Awake = fresh.Awake; draft.After = fresh.After; }
      if (ph == "running" || ph == "paused" || ph == "finishing") draft = fresh.Copy();
      int total = (int)(V.N(V.G(s, "count")) + V.N(V.G(s, "missed")));
      Dictionary<string, object> lastN = V.D(V.G(s, "last"));
      if (seen >= 0 && total > seen && lastN != null && V.T(V.G(lastN, "ok"))) scene.Peck(Ms());
      seen = total;
      Dictionary<string, object> tried = V.D(V.G(s, "tried"));
      double triedT = tried != null ? V.N(V.G(tried, "at")) : 0;
      if (lastTried >= 0 && triedT != 0 && triedT != lastTried) {
        bool ok = V.T(V.G(tried, "ok"));
        if (ok) scene.Peck(Ms());
        if ((DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds - triedAt < 120000) {
          tryKind = ok ? 1 : 2;
          tryNote = ok ? "\u2713 Tock " + V.S(V.G(tried, "what")) + " " + V.S(V.G(tried, "note")) + "." : "\u2717 " + V.S(V.G(tried, "note")) + ".";
        }
      }
      lastTried = triedT;
      scene.Mood = ph == "paused" ? "nap" : "awake";
      Invalidate();
    }

    // ── words and numbers (as the web window says them) ──
    static string Clock(double ms) {
      long s = (long)Math.Max(0, Math.Round(ms / 1000));
      long h = s / 3600, m = (s % 3600) / 60, r = s % 60;
      return h > 0 ? h + ":" + m.ToString("00") + ":" + r.ToString("00") : m + ":" + r.ToString("00");
    }
    static string Span(double ms) {
      if (ms < 60000) return "under a minute";
      long m = (long)Math.Round(ms / 60000);
      long h = m / 60, r = m % 60;
      return h > 0 ? (r > 0 ? h + " h " + r + " min" : h + " h") : r + " min";
    }
    string At(double ms) {
      DateTime d = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms - skew).ToLocalTime();
      return d.ToString("t", CultureInfo.CurrentCulture);
    }
    static string KeyName(string k) {
      switch (k) {
        case "space": return "Space"; case "enter": return "Enter"; case "tab": return "Tab";
        case "left": return "\u2190 (left arrow)"; case "right": return "\u2192 (right arrow)"; case "up": return "\u2191 (up arrow)"; case "down": return "\u2193 (down arrow)";
      }
      return k.ToUpperInvariant();
    }
    static string PressWords(Draft s) {
      switch (s.Action) {
        case "jump": return "jump";
        case "step": return "take a tiny step";
        case "turn": return "turn the camera a little";
        case "wiggle": return "wiggle the mouse";
      }
      string n = KeyName(s.Key);
      int i = n.IndexOf(" (");
      return "press " + (i > 0 ? n.Substring(0, i) : n);
    }
    static string InWords(Draft s) { return s.Target == "roblox" ? "in Roblox" : "in whatever window is in front"; }
    static string Cap(string s) { return s.Length > 0 ? char.ToUpperInvariant(s[0]) + s.Substring(1) : s; }

    // ── drawing helpers ──
    float P(float v) { return v * K; }
    static GraphicsPath Round(RectangleF r, float rad) {
      GraphicsPath p = new GraphicsPath();
      float d = Math.Min(rad * 2, Math.Min(r.Width, r.Height));
      if (d <= 0) { p.AddRectangle(r); return p; }
      p.AddArc(r.X, r.Y, d, d, 180, 90);
      p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
      p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
      p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
      p.CloseFigure();
      return p;
    }
    void Box(RectangleF r, float rad, Color fill, Color line) {
      using (GraphicsPath p = Round(r, rad)) {
        if (fill.A > 0) using (SolidBrush b = new SolidBrush(fill)) G.FillPath(b, p);
        if (line.A > 0) using (Pen pen = new Pen(line, Math.Max(1, K))) G.DrawPath(pen, p);
      }
    }
    SizeF Measure(string s, Font f, float maxW) { return G.MeasureString(s, f, new SizeF(maxW, 100000), SF); }
    float Width1(string s, Font f) { return G.MeasureString(s, f, new SizeF(100000, 1000), SF1).Width; }
    float Words(string s, Font f, Color c, float x, float y, float maxW) {
      if (string.IsNullOrEmpty(s)) return 0;
      SizeF z = Measure(s, f, maxW);
      using (SolidBrush b = new SolidBrush(c)) G.DrawString(s, f, b, new RectangleF(x, y, maxW + 1, z.Height + 2), SF);
      return z.Height;
    }
    void Text1(string s, Font f, Color c, float x, float y, float maxW) {
      using (SolidBrush b = new SolidBrush(c)) G.DrawString(s, f, b, new RectangleF(x, y, maxW, f.GetHeight(G) + 4), SF1);
    }
    bool Hov(string id, string v) { return hover != null && hover.Id == id && hover.V == v; }
    void AddHit(RectangleF r, string id, string v, bool off) { hits.Add(new Hit(r, id, v, off)); }

    // a button: 0 plain, 1 Start (green), 2 quiet, 3 the minute before sleep (plum)
    float ButtonW(string label) { return Width1(label, fBodyB) + P(32); }
    float Button(string id, string label, int kind, bool off, float x, float y) {
      float w = ButtonW(label), h = P(40);
      RectangleF r = new RectangleF(x, y, w, h);
      bool hv = Hov(id, "") && !off;
      Color fill = kind == 1 ? pal.Go : kind == 3 ? pal.Plum : kind == 2 ? Color.Transparent : pal.Field;
      Color line = kind == 1 ? Pal.Mix(pal.Go, Color.Black, hv ? 0.25 : 0.12) : kind == 3 ? Color.Transparent : hv ? Pal.A(pal.Ink, 72) : pal.Line;
      if (kind == 1 && hv) fill = Pal.Mix(pal.Go, Color.White, 0.1);
      if (off) { fill = Pal.A(fill, fill.A / 2); }
      Box(r, P(12), fill, line);
      Color ink = kind == 1 ? pal.GoInk : kind == 3 ? Color.White : pal.Ink;
      if (off) ink = Pal.A(ink, 120);
      Text1(label, fBodyB, ink, x + P(16), y + (h - fBodyB.GetHeight(G)) / 2, w);
      AddHit(r, id, "", off);
      return w;
    }
    float Link(string id, string label, float x, float y) {
      float w = Width1(label, fSmall);
      Color c = Hov(id, "") ? pal.Ink : pal.Muted;
      Text1(label, fSmall, c, x, y, w + 2);
      using (Pen pen = new Pen(c, 1)) G.DrawLine(pen, x, y + fSmall.GetHeight(G) + P(1), x + w, y + fSmall.GetHeight(G) + P(1));
      AddHit(new RectangleF(x - 2, y - 2, w + 4, fSmall.GetHeight(G) + 6), id, "", false);
      return w;
    }

    // chips: a choice, in its row's colour
    float ChipW(string label, bool on) { return Width1(label, on ? fChipB : fChip) + P(20); }
    float Chip(string id, string v, string label, Color c, bool on, bool off, float x, float y) {
      float w = ChipW(label, on), h = P(32);
      RectangleF r = new RectangleF(x, y, w, h);
      bool hv = Hov(id, v) && !off;
      Color fill = on ? Pal.Mix(pal.Field, Pal.A(c, Math.Max((int)pal.Field.A, 90)), 0.22) : pal.Field;
      Color line = on ? Pal.A(c, 190) : hv ? Pal.A(c, 140) : pal.Line;
      if (off) { fill = Pal.A(fill, fill.A / 2); line = Pal.A(line, line.A / 2); }
      Box(r, P(10), fill, line);
      if (on) Box(new RectangleF(x + K, y + K, w - 2 * K, h - 2 * K), P(9), Color.Transparent, Pal.A(c, 100));
      Text1(label, on ? fChipB : fChip, off ? Pal.A(pal.Ink, 110) : pal.Ink, x + P(10), y + (h - fChip.GetHeight(G)) / 2, w);
      AddHit(r, id, v, off);
      return w;
    }

    // a row of chips that wraps onto more lines when it must → the height used
    class Item { public string V, Label; public bool On, Off; public Item(string v, string l, bool on, bool off) { V = v; Label = l; On = on; Off = off; } }
    float Chips(string id, List<Item> items, Color c, float x, float y, float right) {
      float cx = x, cy = y, gap = P(6), h = P(32);
      foreach (Item it in items) {
        float w = it.V == "~" ? (it.On ? Width1(it.Label, fChipB) + P(64) : ChipW("Other\u2026", false)) : ChipW(it.Label, it.On);
        if (cx > x && cx + w > right) { cx = x; cy += h + gap; }
        if (it.V.StartsWith("~")) cx += Stepper(id, it, c, cx, cy) + gap;
        else cx += Chip(id, it.V, it.Label, c, it.On, it.Off, cx, cy) + gap;
      }
      return cy + h - y;
    }
    // "Other…": a chip with − and + either side of the number
    float Stepper(string id, Item it, Color c, float x, float y) {
      if (!it.On) return Chip(id, "other", "Other\u2026", c, false, false, x, y);
      float h = P(32), bw = P(28);
      float tw = Width1(it.Label, fChipB);
      float w = bw * 2 + tw + P(8);
      RectangleF r = new RectangleF(x, y, w, h);
      Box(r, P(10), Pal.Mix(pal.Field, Pal.A(c, Math.Max((int)pal.Field.A, 90)), 0.22), Pal.A(c, 190));
      RectangleF minus = new RectangleF(x, y, bw, h), plus = new RectangleF(x + w - bw, y, bw, h);
      Color mc = Hov(id + "-minus", "") ? c : pal.Muted, pc = Hov(id + "-plus", "") ? c : pal.Muted;
      Text1("\u2212", fBodyB, mc, minus.X + P(9), y + (h - fBodyB.GetHeight(G)) / 2, bw);
      Text1("+", fBodyB, pc, plus.X + P(8), y + (h - fBodyB.GetHeight(G)) / 2, bw);
      Text1(it.Label, fChipB, pal.Ink, x + bw + P(4), y + (h - fChipB.GetHeight(G)) / 2, tw + 2);
      AddHit(minus, id + "-minus", "", false);
      AddHit(plus, id + "-plus", "", false);
      return w;
    }

    // ── the window ──
    protected override void OnPaint(PaintEventArgs e) {
      G = e.Graphics;
      G.SmoothingMode = SmoothingMode.AntiAlias;
      G.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
      hits.Clear();
      // Tock's tree
      if (sceneReady) {
        Bitmap b = scene.Frame(Ms());
        G.InterpolationMode = InterpolationMode.NearestNeighbor;
        G.PixelOffsetMode = PixelOffsetMode.Half;
        G.DrawImage(b, new Rectangle(0, 0, scene.W * scene.Scale, scene.H * scene.Scale));
        G.PixelOffsetMode = PixelOffsetMode.Default;
      }
      float W = ClientSize.Width, H = ClientSize.Height;
      // the pane of glass: on the left, so the tree shows on the right (in the middle when it's narrow)
      float pw = Math.Min(P(560), W - P(32));
      float px = W >= P(820) ? P(40) : (W - pw) / 2;
      float top = P(28) - scrollY;
      float h = Panel(px, top, pw);
      contentH = h + P(56);
      float maxScroll = Math.Max(0, contentH - H);
      if (scrollY > maxScroll) { scrollY = maxScroll; Invalidate(); }
      Corner(W, H, px + pw);
    }

    // everything on the glass → its height
    float Panel(float px, float top, float pw) {
      float pad = P(28), x = px + pad, cw = pw - pad * 2, y = top + P(24);
      // first the height (drawn once off-screen-free: layout, then the glass behind it, then again on top)
      GraphicsState saved = G.Save();
      List<Hit> keep = new List<Hit>(hits);
      G.SetClip(new RectangleF(-10000, -10000, 1, 1));
      float h = Content(x, y, cw) - top + P(18);
      G.Restore(saved);
      hits = keep;
      RectangleF glass = new RectangleF(px, top, pw, h);
      Box(new RectangleF(px + P(2), top + P(10), pw, h), P(26), pal.Shadow, Color.Transparent);
      Box(glass, P(26), pal.Glass, pal.Line);
      using (Pen pen = new Pen(pal.Edge, Math.Max(1, K))) G.DrawLine(pen, px + P(26), top + K, px + pw - P(26), top + K);
      Content(x, y, cw);
      return h;
    }

    float Content(float x, float y, float cw) {
      Dictionary<string, object> s = st;
      string ph = s == null ? "idle" : V.S(V.G(s, "phase"));
      bool live = ph == "running" || ph == "paused";
      bool busy = s != null && V.T(V.G(s, "busy"));
      float right = x + cw;

      // the header: Tock, nudge, and how it's going
      if (tockMini != null) {
        G.InterpolationMode = InterpolationMode.NearestNeighbor;
        G.PixelOffsetMode = PixelOffsetMode.Half;
        G.DrawImage(tockMini, new RectangleF(x, y + P(2), tockMini.Width * P(3.6f), tockMini.Height * P(3.6f)));
        G.PixelOffsetMode = PixelOffsetMode.Default;
        G.InterpolationMode = InterpolationMode.HighQualityBicubic;
      }
      Text1("nudge", fTitle, pal.Jade, x + P(56), y - P(1), P(200));
      string stateText = s == null ? "Starting\u2026" : ph == "running" ? (busy ? "Nudging" : "Running") : ph == "paused" ? "Paused" : ph == "finishing" ? "Time's up" : ph == "done" ? "Done" : "Ready";
      float sw = Width1(stateText, fName) + P(40);
      RectangleF pill = new RectangleF(right - sw, y + P(2), sw, P(32));
      Box(pill, P(16), pal.Field, pal.Line);
      Color dot = ph == "running" ? pal.Jade : ph == "paused" ? pal.Amber : ph == "finishing" ? pal.Plum : pal.Muted;
      if (ph == "running" || ph == "finishing") using (SolidBrush b = new SolidBrush(Pal.A(dot, 64))) G.FillEllipse(b, pill.X + P(9), pill.Y + P(9.5f), P(14), P(14));
      using (SolidBrush b = new SolidBrush(dot)) G.FillEllipse(b, pill.X + P(12), pill.Y + P(12.5f), P(9), P(9));
      Text1(stateText, fName, pal.Ink, pill.X + P(28), pill.Y + (pill.Height - fName.GetHeight(G)) / 2, sw);
      y += P(52);

      if (s == null) {
        y += Words(error.Length > 0 ? error : "Opening\u2026", fLede, pal.Muted, x, y, cw) + P(12);
        return y;
      }

      if (!live && ph != "finishing") y += Words("Every few minutes, Tock presses a key in Roblox, so you don't get kicked for being away.", fLede, pal.Ink, x, y, cw) + P(16);

      // problems and warnings
      Dictionary<string, object> prob = V.D(V.G(s, "problem"));
      if (prob != null) {
        float bh = Measure(V.S(V.G(prob, "text")), fSmallB, cw - P(24)).Height + Measure(V.S(V.G(prob, "fix")), fSmall, cw - P(24)).Height + P(60);
        Box(new RectangleF(x, y, cw, bh), P(12), pal.BadBg, Color.Transparent);
        float yy = y + P(10);
        yy += Words(V.S(V.G(prob, "text")), fSmallB, pal.Ink, x + P(12), yy, cw - P(24)) + P(2);
        yy += Words(V.S(V.G(prob, "fix")), fSmall, pal.Ink, x + P(12), yy, cw - P(24)) + P(8);
        float bx = x + P(12);
        if (V.S(V.G(prob, "kind")) == "permission") bx += Button("permission", "Open the setting", 0, false, bx, yy) + P(12);
        Link("recheck", "Check again", bx, yy + P(10));
        y += bh + P(14);
      }
      string warn = V.S(V.G(s, "warn"));
      Dictionary<string, object> awake = V.D(V.G(s, "awake"));
      if (warn.Length == 0 && awake != null) warn = V.S(V.G(awake, "problem"));
      if (warn.Length > 0) y += Note(warn, pal.WarnBg, x, y, cw) + P(14);
      if (error.Length > 0) y += Note(error, pal.BadBg, x, y, cw) + P(14);

      Draft cur = Draft.From(V.D(V.G(s, "settings")));
      double t = Now();

      // while it runs
      if (live) {
        double nextAt = V.N(V.G(s, "nextAt")), endsAt = V.N(V.G(s, "endsAt")), startedAt = V.N(V.G(s, "startedAt"));
        double reference = ph == "paused" ? V.N(V.G(s, "pausedAt")) : t;
        double every = cur.Every * 60000.0;
        double leftNext = nextAt > 0 ? nextAt - reference : 0;
        bool lastOne = endsAt > 0 && nextAt > 0 && nextAt >= endsAt;
        if (lastOne) leftNext = endsAt - reference;
        bool waiting = V.T(V.G(s, "waiting"));
        string label = waiting ? "Waiting for a pause in your typing\u2026" : busy ? "Tock is tapping\u2026" : lastOne ? (ph == "paused" ? "Paused. That was the last one. Ends in" : "That was the last one. Ends in") : ph == "paused" ? "Paused. Next nudge in" : "Next nudge in";
        string count = waiting ? "\u2026" : busy ? "now" : Clock(leftNext);
        float bigH = fBig.GetHeight(G);
        float cwid = Width1(count, fBig);
        Text1(count, fBig, pal.Ink, right - cwid - P(2), y, cwid + P(6));
        Words(label, fBody, pal.Muted, x, y + bigH - fBody.GetHeight(G) - P(8), cw - cwid - P(16));
        y += bigH + P(8);
        int done = (int)V.N(V.G(s, "count")), missed = (int)V.N(V.G(s, "missed"));
        double cycle = done + missed == 0 ? Math.Max(5000, nextAt - startedAt) : every;
        double frac = Math.Max(0, Math.Min(1, 1 - leftNext / cycle));
        RectangleF track = new RectangleF(x, y, cw, P(9));
        Box(track, P(5), pal.Field, pal.Line);
        if (frac > 0) {
          RectangleF fill = new RectangleF(x, y, Math.Max(P(9), (float)(cw * frac)), P(9));
          if (ph == "paused") Box(fill, P(5), pal.Amber, Color.Transparent);
          else using (LinearGradientBrush lg = new LinearGradientBrush(new RectangleF(x - 1, y, cw + 2, P(9)), pal.Jade, Pal.Mix(pal.Jade, pal.Sky, 0.45), 0f))
            using (GraphicsPath gp = Round(fill, P(5))) G.FillPath(lg, gp);
        }
        y += P(19);
        string sub = done + " done";
        if (missed > 0) sub += " \u00b7 " + missed + " missed";
        if (endsAt > 0) sub += " \u00b7 " + Span(endsAt - reference) + " left \u00b7 ends " + At(endsAt);
        else sub += " \u00b7 until you stop it";
        y += Words(sub, fSmall, pal.Muted, x, y, cw) + P(12);
        float bx = x;
        bx += Button("pause", ph == "paused" ? "Keep going" : "Pause", 0, false, bx, y) + P(8);
        bx += Button("now", "Nudge now", 0, busy, bx, y) + P(8);
        Button("stop", "Stop", 2, false, bx, y);
        y += P(56);
      }

      // the minute before sleep or shut down
      if (ph == "finishing") {
        bool sleep = cur.After == "sleep";
        string word = sleep ? "Sleeping" : "Shutting down";
        string endText = word + " in " + Clock(V.N(V.G(s, "afterAt")) - t) + ".";
        float bh = P(104);
        Box(new RectangleF(x, y, cw, bh), P(16), Pal.A(pal.Plum, 34), Pal.A(pal.Plum, 76));
        float tw = Width1("Time's up. ", fBodyB);
        Text1("Time's up. ", fBodyB, pal.Ink, x + P(16), y + P(14), tw + 2);
        Text1(endText, fBody, pal.Ink, x + P(16) + tw, y + P(14), cw - tw - P(32));
        float bx = x + P(16);
        bx += Button("cancel", sleep ? "Don't sleep" : "Don't shut down", 3, false, bx, y + P(48)) + P(8);
        Button("afternow", sleep ? "Sleep now" : "Shut down now", 0, false, bx, y + P(48));
        y += bh + P(14);
      }

      // when it's finished
      if (ph == "done") {
        int done = (int)V.N(V.G(s, "count")), missed = (int)V.N(V.G(s, "missed"));
        double ended = V.N(V.G(s, "endedAt")), started = V.N(V.G(s, "startedAt"));
        string lasted = ended > 0 && started > 0 ? Span(ended - started) : "";
        string note = V.S(V.G(s, "endNote"));
        string text = (note.Length > 0 ? note : "Done.") + " " + done + " nudge" + (done == 1 ? "" : "s") + (lasted.Length > 0 ? " over " + lasted : "") + (missed > 0 ? ", " + missed + " missed" : "") + ".";
        y += Words(text, fBody, pal.Ink, x, y, cw) + P(14);
      }

      // the settings: while it runs, only "awake" and "when the time's up" can change
      bool locked = live || ph == "finishing";
      Draft d = draft ?? cur;
      if (locked) {
        string b1 = Cap(PressWords(cur)) + " " + InWords(cur);
        string rest = ", every " + cur.Every + " min " + (cur.ForMin > 0 ? "for " + Span(cur.ForMin * 60000.0) : "until you stop it") + ". Stop to change these.";
        y += Words(b1 + rest, fSmall, pal.Muted, x, y, cw) + P(10);
      } else {
        float nameW = P(64), cx = x + nameW, cr = right;
        y += Row("Every", "every", Items(new int[] { 2, 5, 10, 15 }, new string[] { "2 min", "5 min", "10 min", "15 min" }, d.Every, true, d.Every + " min"), pal.Jade, x, y, cx, cr);
        List<Item> forItems = Items(new int[] { 30, 60, 120, 240, 0 }, new string[] { "30 min", "1 h", "2 h", "4 h", "Until I stop it" }, d.ForMin, true, Span(d.ForMin * 60000.0));
        y += Row("For", "forMin", forItems, pal.Sky, x, y, cx, cr);
        List<Item> press = new List<Item>();
        string[] acts = { "jump", "step", "turn", "wiggle", "key" };
        string[] actWords = { "Jump", "Step", "Turn", "Wiggle mouse", "A key" };
        for (int i = 0; i < acts.Length; i++) press.Add(new Item(acts[i], actWords[i], d.Action == acts[i], false));
        if (d.Action == "key") press.Add(new Item("pick", "Key: " + KeyName(d.Key) + "  \u25be", false, false));
        y += Row("Press", "action", press, pal.Crown, x, y, cx, cr);
        List<Item> targets = new List<Item>();
        targets.Add(new Item("roblox", "Roblox", d.Target == "roblox", false));
        targets.Add(new Item("front", "Whatever's in front", d.Target == "front", false));
        y += Row("In", "target", targets, pal.Amber, x, y, cx, cr);
        string hint;
        bool bad = false;
        if (d.Every >= 20 && d.Target == "roblox") { hint = "Roblox kicks you after 20 minutes without a key press, so that's too long. Pick less than 20."; bad = true; }
        else if (d.ForMin > 0 && d.Every > d.ForMin) hint = "That's longer than the whole time, so there'd only be the first nudge.";
        else {
          int times = d.ForMin > 0 ? d.ForMin / d.Every + 1 : 0;
          hint = "Tock will " + PressWords(d) + " " + InWords(d) + " every " + d.Every + " min " + (d.ForMin > 0 ? "for " + Span(d.ForMin * 60000.0) + " (about " + times + " times)" : "until you stop him") + "."
            + (d.Target == "roblox" ? " If you're in another app, he brings Roblox to the front for a moment, then puts you back." : " Leave Roblox in front while you're away.");
        }
        y += P(4) + Words(hint, bad ? fSmallB : fSmall, bad ? pal.Crown : pal.Muted, x, y + P(4), cw) + P(4);
      }

      // the line, then the two settings that can always change
      y += P(12);
      using (Pen pen = new Pen(pal.Line, Math.Max(1, K))) G.DrawLine(pen, x, y, right, y);
      y += P(14);
      RectangleF sw2 = new RectangleF(x, y + P(1), P(40), P(24));
      bool aw = d.Awake;
      Box(sw2, P(12), aw ? pal.Jade : Pal.Mix(pal.Field, Pal.A(pal.Muted, 200), 0.35), pal.Line);
      using (SolidBrush b = new SolidBrush(Color.White)) G.FillEllipse(b, sw2.X + (aw ? P(18) : P(3)), sw2.Y + P(3), P(18), P(18));
      float tx = x + P(54);
      float th = Words("Keep the computer awake while it runs", fBodyB, pal.Ink, tx, y, cw - P(54));
      th += Words("Your sleep settings stay exactly as they are. nudge only holds the computer awake while it works, and the moment it stops, your settings are in charge again.", fSmall, pal.Muted, tx, y + th + P(2), cw - P(54)) + P(2);
      AddHit(new RectangleF(x, y, cw, th), "awake", "", false);
      y += th + P(12);
      List<Item> after = new List<Item>();
      after.Add(new Item("nothing", "Do nothing", d.After == "nothing", false));
      after.Add(new Item("sleep", "Sleep", d.After == "sleep", d.ForMin == 0));
      after.Add(new Item("shutdown", "Shut down", d.After == "shutdown", d.ForMin == 0));
      y += Row("When the time's up", "after", after, pal.Plum, x, y, x + P(150), right);
      string ah = d.ForMin == 0 ? "Sleep and shut down are for when there's an end time."
        : d.After == "sleep" ? "When the time's up, you get a minute to cancel, then the computer sleeps."
        : d.After == "shutdown" ? "When the time's up, you get a minute to cancel, then the computer shuts down. Save your work first: apps may ask to save, and that stops it." : "";
      if (ah.Length > 0) y += P(4) + Words(ah, fSmall, pal.Muted, x, y + P(4), cw) + P(4);

      // Start, and trying it once
      if (!locked) {
        y += P(16);
        Dictionary<string, object> p2 = V.D(V.G(s, "problem"));
        bool startOff = p2 != null && V.S(V.G(p2, "kind")) != "error";
        float bx = x;
        bx += Button("start", ph == "done" ? "Start again" : "Start", 1, startOff, bx, y) + P(8);
        bx += Button("try", "Try one now", 0, busy, bx, y) + P(10);
        if (tryNote.Length > 0) {
          Color tc = tryKind == 1 ? pal.Jade : tryKind == 2 ? pal.Crown : pal.Muted;
          float nh = Measure(tryNote, fSmall, right - bx).Height;
          Words(tryNote, fSmall, tc, bx, y + (P(40) - nh) / 2, right - bx);
        }
        y += P(40);
      }

      // the footer
      y += P(18);
      Text1("nudge " + V.S(V.G(s, "version")), fSmall, pal.Muted, x, y, P(200));
      float qw = Width1("Quit nudge", fSmall);
      Link("quit", "Quit nudge", right - qw, y);
      y += fSmall.GetHeight(G);
      return y;
    }

    float Note(string text, Color bg, float x, float y, float cw) {
      float h = Measure(text, fSmall, cw - P(24)).Height + P(20);
      Box(new RectangleF(x, y, cw, h), P(12), bg, Color.Transparent);
      Words(text, fSmall, pal.Ink, x + P(12), y + P(10), cw - P(24));
      return h;
    }

    List<Item> Items(int[] values, string[] labels, int current, bool other, string otherLabel) {
      List<Item> l = new List<Item>();
      bool hit = false;
      for (int i = 0; i < values.Length; i++) {
        bool on = values[i] == current;
        hit |= on;
        l.Add(new Item(values[i].ToString(CultureInfo.InvariantCulture), labels[i], on, false));
      }
      if (other) l.Add(new Item("~", otherLabel, !hit, false));
      return l;
    }

    float Row(string name, string id, List<Item> items, Color c, float x, float y, float cx, float right) {
      float h = Chips(id, items, c, cx, y + P(7), right);
      Words(name, fName, pal.Muted, x, y + P(7) + (P(32) - fName.GetHeight(G)) / 2, cx - x - P(8));
      return h + P(14);
    }

    // the stats, in the corner
    void Corner(float W, float H, float panelRight) {
      Dictionary<string, object> s = st;
      if (s == null) return;
      string ph = V.S(V.G(s, "phase"));
      bool live = ph == "running" || ph == "paused";
      int count = (int)V.N(V.G(s, "count")), missed = (int)V.N(V.G(s, "missed"));
      Dictionary<string, object> last = V.D(V.G(s, "last"));
      string lastWords = last != null ? (V.T(V.G(last, "ok")) ? "\u2713 " : "\u2717 ") + At(V.N(V.G(last, "at"))) : "";
      string tab = live || count > 0 || missed > 0 ? count + " nudge" + (count == 1 ? "" : "s") + (lastWords.Length > 0 ? " \u00b7 last " + lastWords : "") : "No nudges yet";
      float cw = P(256);
      float x = W - cw - P(14), y = P(14);
      bool low = x < panelRight + P(12); // (narrow: at the bottom instead, out of the way)
      float tabW = statsOpen ? cw : Math.Min(cw, Width1(tab, fSmallB) + P(52));
      float tx = statsOpen ? x : W - tabW - P(14);
      List<string[]> rows = new List<string[]>();
      List<object> log = new List<object>(V.L(V.G(s, "log")));
      if (statsOpen) {
        double t = Now();
        double nextAt = V.N(V.G(s, "nextAt")), startedAt = V.N(V.G(s, "startedAt")), endedAt = V.N(V.G(s, "endedAt")), endsAt = V.N(V.G(s, "endsAt")), pausedAt = V.N(V.G(s, "pausedAt"));
        Dictionary<string, object> aw = V.D(V.G(s, "awake"));
        rows.Add(new string[] { "Nudges", count.ToString() });
        rows.Add(new string[] { "Missed", missed.ToString() });
        rows.Add(new string[] { "Last", last != null ? At(V.N(V.G(last, "at"))) + " \u00b7 " + (V.T(V.G(last, "ok")) ? V.S(V.G(last, "what")) : "missed") : "\u2013" });
        rows.Add(new string[] { "Next", ph == "running" && nextAt > 0 ? (V.T(V.G(s, "busy")) ? "now" : At(nextAt)) : ph == "paused" ? "paused" : "\u2013" });
        rows.Add(new string[] { "Running for", startedAt > 0 && (live || ph == "finishing") ? Span((pausedAt > 0 ? pausedAt : t) - startedAt) : startedAt > 0 && endedAt > 0 ? Span(endedAt - startedAt) : "\u2013" });
        rows.Add(new string[] { "Ends", live ? (endsAt > 0 ? At(endsAt) : "when you stop it") : "\u2013" });
        rows.Add(new string[] { "Awake hold", aw != null && V.T(V.G(aw, "on")) ? "On" : aw != null && V.T(V.G(aw, "problem")) ? "Didn't work" : "Off" });
        rows.Add(new string[] { "All time", ((long)V.N(V.G(s, "allTime"))).ToString("N0", CultureInfo.CurrentCulture) });
      }
      float rowH = P(22), logH = P(19);
      float bodyH = statsOpen ? P(10) + rows.Count * rowH + (log.Count > 0 ? P(14) + Math.Min(log.Count, 8) * logH : 0) + P(10) : 0;
      if (low) y = H - P(14) - P(36) - bodyH;
      RectangleF box = new RectangleF(tx, y, tabW, P(36) + bodyH);
      Box(new RectangleF(box.X + P(1), box.Y + P(6), box.Width, box.Height), P(16), pal.Shadow, Color.Transparent);
      Box(box, P(16), pal.Glass, pal.Line);
      // the tab
      Color dot = ph == "running" ? pal.Jade : ph == "paused" ? pal.Amber : ph == "finishing" ? pal.Plum : pal.Muted;
      using (SolidBrush b = new SolidBrush(dot)) G.FillEllipse(b, tx + P(12), y + P(14), P(9), P(9));
      Text1(tab, fSmallB, pal.Ink, tx + P(29), y + (P(36) - fSmallB.GetHeight(G)) / 2, tabW - P(52));
      // the arrow
      using (Pen pen = new Pen(pal.Muted, Math.Max(1.5f, 1.5f * K))) {
        float ax = tx + tabW - P(20), ay = y + P(18);
        if (statsOpen) { G.DrawLine(pen, ax - P(4), ay + P(2), ax, ay - P(2)); G.DrawLine(pen, ax, ay - P(2), ax + P(4), ay + P(2)); }
        else { G.DrawLine(pen, ax - P(4), ay - P(2), ax, ay + P(2)); G.DrawLine(pen, ax, ay + P(2), ax + P(4), ay - P(2)); }
      }
      AddHit(new RectangleF(tx, y, tabW, P(36)), "stats", "", false);
      if (!statsOpen) return;
      float yy = y + P(36);
      using (Pen pen = new Pen(pal.Line, Math.Max(1, K))) G.DrawLine(pen, tx + P(12), yy, tx + tabW - P(12), yy);
      yy += P(10);
      foreach (string[] r in rows) {
        Text1(r[0], fSmall, pal.Muted, tx + P(12), yy, P(110));
        float vw = Width1(r[1], fSmallB);
        float maxV = tabW - P(24) - P(100);
        Text1(r[1], fSmallB, pal.Ink, tx + tabW - P(12) - Math.Min(vw, maxV), yy, maxV);
        yy += rowH;
      }
      if (log.Count > 0) {
        yy += P(4);
        using (Pen pen = new Pen(pal.Line, Math.Max(1, K))) G.DrawLine(pen, tx + P(12), yy, tx + tabW - P(12), yy);
        yy += P(10);
        int n = 0;
        foreach (object o in log) {
          if (n++ >= 8) break;
          Dictionary<string, object> e = V.D(o);
          if (e == null) continue;
          bool ok = V.T(V.G(e, "ok"));
          Text1(At(V.N(V.G(e, "at"))), fTiny, pal.Muted, tx + P(12), yy, P(60));
          Text1(ok ? "\u2713" : "\u2717", fTiny, ok ? pal.Jade : pal.Crown, tx + P(70), yy, P(14));
          string what = ok ? V.S(V.G(e, "what")) + " " + V.S(V.G(e, "note")) : V.S(V.G(e, "note"));
          Text1(what, fTiny, pal.Ink, tx + P(86), yy, tabW - P(98));
          yy += logH;
        }
      }
    }

    // ── the mouse ──
    Hit HitAt(Point p) {
      for (int i = hits.Count - 1; i >= 0; i--) if (hits[i].R.Contains(p)) return hits[i];
      return null;
    }
    protected override void OnMouseMove(MouseEventArgs e) {
      base.OnMouseMove(e);
      Hit h = HitAt(e.Location);
      bool same = (h == null && hover == null) || (h != null && hover != null && h.Id == hover.Id && h.V == hover.V);
      hover = h;
      Cursor = h != null && !h.Off ? Cursors.Hand : Cursors.Default;
      if (!same) Invalidate();
    }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hover = null; Invalidate(); }
    protected override void OnMouseWheel(MouseEventArgs e) {
      base.OnMouseWheel(e);
      scrollY = Math.Max(0, Math.Min(Math.Max(0, contentH - ClientSize.Height), scrollY - e.Delta / 120f * P(60)));
      Invalidate();
    }
    protected override void OnMouseUp(MouseEventArgs e) {
      base.OnMouseUp(e);
      if (e.Button != MouseButtons.Left) return;
      Hit h = HitAt(e.Location);
      if (h == null || h.Off) return;
      Pressed(h, e.Location);
    }

    void Changed(bool now) {
      // a setting changed: nudge keeps it (and shows it in the stats and terminal)
      Act("set", true);
    }

    void Pressed(Hit h, Point at) {
      string ph = st == null ? "idle" : V.S(V.G(st, "phase"));
      if (draft == null) draft = new Draft();
      switch (h.Id) {
        case "every":
          if (h.V == "other") draft.Every = draft.Every == 3 ? 7 : 3; else draft.Every = int.Parse(h.V, CultureInfo.InvariantCulture);
          Changed(false); break;
        case "every-minus": draft.Every = Math.Max(1, draft.Every - 1); Changed(false); break;
        case "every-plus": draft.Every = Math.Min(60, draft.Every + 1); Changed(false); break;
        case "forMin":
          if (h.V == "other") draft.ForMin = 90; else draft.ForMin = int.Parse(h.V, CultureInfo.InvariantCulture);
          if (draft.ForMin == 0) draft.After = "nothing";
          Changed(false); break;
        case "forMin-minus": draft.ForMin = Math.Max(5, draft.ForMin - (draft.ForMin <= 60 ? 5 : 15)); Changed(false); break;
        case "forMin-plus": draft.ForMin = Math.Min(1440, draft.ForMin + (draft.ForMin < 60 ? 5 : 15)); Changed(false); break;
        case "action":
          if (h.V == "pick") { PickKey(h); break; }
          draft.Action = h.V;
          Changed(false);
          if (h.V == "key") PickKey(null);
          break;
        case "target": draft.Target = h.V; Changed(false); break;
        case "after": draft.After = h.V; Changed(true); break;
        case "awake": draft.Awake = !draft.Awake; Changed(true); break;
        case "start": Act("start", true); break;
        case "try":
          tryKind = 0; tryNote = "Trying\u2026";
          triedAt = (DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
          Act("set", true);
          Act("now");
          break;
        case "pause": Act(ph == "paused" ? "resume" : "pause"); break;
        case "now": Act("now"); break;
        case "stop": Act("stop"); break;
        case "cancel": Act("cancel"); break;
        case "afternow": Act("after-now"); break;
        case "permission": Act("permission"); break;
        case "recheck": Act("recheck"); break;
        case "stats":
          statsOpen = !statsOpen;
          Dictionary<string, object> pref = new Dictionary<string, object>();
          pref["stats"] = statsOpen;
          Send("pref", pref);
          break;
        case "quit":
          if ((ph == "running" || ph == "paused") && MessageBox.Show(this, "Quit nudge? It stops nudging, and the computer can sleep again.", "nudge", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) break;
          quitting = true;
          Act("quit");
          break;
      }
      Invalidate();
    }

    void PickKey(Hit near) {
      ContextMenuStrip menu = new ContextMenuStrip();
      foreach (string k in KEYS) {
        string key = k;
        ToolStripMenuItem item = new ToolStripMenuItem(KeyName(k));
        item.Checked = draft.Key == k;
        item.Click += delegate { draft.Key = key; draft.Action = "key"; Changed(false); Invalidate(); };
        menu.Items.Add(item);
      }
      Point p = near != null ? new Point((int)near.R.X, (int)near.R.Bottom) : PointToClient(Control.MousePosition);
      menu.Show(this, p);
    }

    protected override void OnFormClosing(FormClosingEventArgs e) {
      // closing the window: nudge carries on in its terminal (press o there to open the window again)
      Send("t", quitting ? "bye" : "closed");
      base.OnFormClosing(e);
    }
  }

  public static class App {
    [DllImport("shell32.dll")] static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    public static void Run() {
      // (its own button on the taskbar, with Tock on it, rather than PowerShell's)
      try { SetCurrentProcessExplicitAppUserModelID("dpatel7.nudge"); } catch { }
      // (sharp text on high-DPI screens, rather than Windows stretching a blurry one)
      try { SetProcessDPIAware(); } catch { }
      try { Application.EnableVisualStyles(); } catch { }
      try { Application.SetCompatibleTextRenderingDefault(false); } catch { }
      Application.Run(new MainForm());
    }
  }
}
