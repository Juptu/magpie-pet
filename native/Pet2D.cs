using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;

// Sprite pets: soft plush-style illustrations (native/mili.png and
// native/xigua.png, transparent PNGs) animated as whole bodies with
// squash-and-stretch, tilt and bounce, like a jelly toy. 米粒 is a white
// fluffy kitten with a mint bow and bell collar; 西瓜 (just a name, no
// watermelon props) is a white Maltese puppy with a pink scarf.
public static class Pet2D {
    public sealed class Rig {
        public Canvas Root;
        public TranslateTransform Lift;
        public ScaleTransform Squash;
        public RotateTransform Tilt;
        public bool Dog;
        public string Pet;
        public string Frame = "idle";
        public Image Front, Back;
        public System.Collections.Generic.Dictionary<string,BitmapSource> Frames =
            new System.Collections.Generic.Dictionary<string,BitmapSource>();
        public double Fade = 1;
    }

    static BitmapSource LoadBitmap(string path) {
        var bitmap = new BitmapImage();
        bitmap.BeginInit();
        bitmap.UriSource = new Uri(path);
        bitmap.CacheOption = BitmapCacheOption.OnLoad;
        bitmap.EndInit(); bitmap.Freeze();
        return bitmap;
    }
    static BitmapSource Placeholder() {
        var visual = new DrawingVisual();
        using(DrawingContext context = visual.RenderOpen()) {
            var outline = new Pen(Brushes.LightGray, 2); outline.Freeze();
            context.DrawEllipse(Brushes.White, outline, new Point(62, 62), 42, 44);
            context.DrawEllipse(Brushes.DimGray, null, new Point(48, 60), 3, 4);
            context.DrawEllipse(Brushes.DimGray, null, new Point(76, 60), 3, 4);
            context.DrawEllipse(Brushes.LightPink, null, new Point(62, 70), 5, 4);
        }
        var bitmap = new RenderTargetBitmap(124, 124, 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(visual); bitmap.Freeze();
        return bitmap;
    }

    static Rig Build(string folder, string file, bool dog) {
        var rig = new Rig {Dog = dog, Pet = dog ? "xigua" : "mili"};
        rig.Lift = new TranslateTransform(0, 0);
        rig.Squash = new ScaleTransform(1, 1, 88, 146);
        rig.Tilt = new RotateTransform(0, 88, 146);
        var transform = new TransformGroup();
        transform.Children.Add(rig.Squash);
        transform.Children.Add(rig.Tilt);
        transform.Children.Add(rig.Lift);
        rig.Root = new Canvas {Width = 176, Height = 150, RenderTransform = transform};
        var shadow = new Ellipse {Width = 96, Height = 11,
            Fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#2E096D66"))};
        Canvas.SetLeft(shadow, 40); Canvas.SetTop(shadow, 137);
        shadow.Effect = new BlurEffect {Radius = 5};
        rig.Root.Children.Add(shadow);
        foreach(string name in new[]{"idle","blink","working","waiting","happy","down","sleep","petted"}) {
            string path = System.IO.Path.Combine(folder, rig.Pet + "-" + name + ".png");
            if(!System.IO.File.Exists(path)) continue;
            try { rig.Frames[name] = LoadBitmap(path); }
            catch(Exception) { }
        }
        if(!rig.Frames.ContainsKey("idle")) {
            BitmapSource idle = null;
            try {
                string path = System.IO.Path.Combine(folder, file);
                if(System.IO.File.Exists(path)) idle = LoadBitmap(path);
            } catch(Exception) { }
            if(idle == null)
                foreach(string name in new[]{"blink","working","waiting","happy","down","sleep","petted"})
                    if(rig.Frames.TryGetValue(name, out idle)) break;
            if(idle == null) idle = Placeholder();
            rig.Frames["idle"] = idle;
        }
        foreach(bool front in new[]{false,true}) {
            var image = new Image {Source = rig.Frames["idle"], Width = 124, Height = 124,
                Stretch = Stretch.Uniform, VerticalAlignment = VerticalAlignment.Bottom};
            Canvas.SetLeft(image, 26); Canvas.SetTop(image, 16);
            RenderOptions.SetBitmapScalingMode(image, BitmapScalingMode.HighQuality);
            rig.Root.Children.Add(image);
            if(front) rig.Front = image; else rig.Back = image;
        }
        rig.Back.Opacity = 0;
        return rig;
    }
    public static Rig BuildMili(string folder) {return Build(folder, "mili.png", false);}
    public static Rig BuildXigua(string folder) {return Build(folder, "xigua.png", true);}

    // Whole-body jelly animation: airborne stretches tall, landing squashes
    // wide, idle wobbles and breathes, waiting tilts, failure droops,
    // completion and petting hop. 西瓜 bounces a little faster.
    public static void Animate(Rig rig, string state, bool happy, bool sleeping, int tick, double phase) {
        if(rig == null) return;
        double time = tick * 0.05 + phase;
        bool working = state == "running" || state == "retrying";
        bool waiting = state == "question" || state == "approval";
        bool done = state == "completed";
        bool down = state == "failed" || state == "httpError" ||
            state == "stopped" || state == "unknown";
        bool shaky = state == "limited" || state == "interrupted";
        string want = happy ? "petted" : working ? "working" : waiting ? "waiting" :
            done ? "happy" : down ? "down" : sleeping ? "sleep" :
            (tick + (rig.Dog ? 47 : 0)) % 83 < 4 ? "blink" : "idle";
        if(!rig.Frames.ContainsKey(want)) want = "idle";
        if(want != rig.Frame) {
            rig.Back.Source = rig.Front.Source; rig.Back.Opacity = 1;
            rig.Front.Source = rig.Frames[want]; rig.Front.Opacity = 0;
            rig.Frame = want; rig.Fade = 0;
        }
        if(rig.Fade < 1) {
            rig.Fade = Math.Min(1, rig.Fade + 0.18);
            rig.Front.Opacity = rig.Fade; rig.Back.Opacity = 1 - rig.Fade;
        }
        // Layered life: slow breathing, gentle sway, weight shifting,
        // and an occasional curious head tilt, all at different periods
        // so the motion never looks like a metronome.
        double breath = Math.Sin(time * 1.7) * 0.014 + Math.Sin(time * 0.63) * 0.006;
        double sway = Math.Sin(time * 0.9) * 1.6 + Math.Sin(time * 0.37) * 1.1;
        double shift = Math.Sin(time * 0.53) * 2.2;
        double curious = Math.Pow(Math.Max(0, Math.Sin(time * 0.21)), 6) * 6;
        double bounce = 0, squashY = 1 + breath, tilt = sway + curious;
        if(working) {
            // Focused little bob with an uneven rhythm, like typing along.
            double bob = Math.Sin(time * 3.1) + Math.Sin(time * 5.3) * 0.35;
            bounce = Math.Max(0, bob) * 1.8;
            squashY += Math.Sin(time * 3.1) * 0.02;
            tilt = sway * 0.6 + Math.Sin(time * 1.55) * 2.2;
            shift *= 0.5;
        } else if(happy || done) {
            // Hop with anticipation: crouch, spring up stretched, land soft.
            double cycle = (time * 0.9) % 1.0;
            if(cycle < 0.25) {squashY = 1 - Math.Sin(cycle / 0.25 * Math.PI) * 0.1; bounce = 0;}
            else if(cycle < 0.62) {
                double air = Math.Sin((cycle - 0.25) / 0.37 * Math.PI);
                bounce = air * 16; squashY = 1 + air * 0.06;
            } else if(cycle < 0.8) {
                squashY = 1 - Math.Sin((cycle - 0.62) / 0.18 * Math.PI) * 0.08; bounce = 0;
            }
            tilt = Math.Sin(time * 2.8) * 4;
        } else if(sleeping) {
            // Asleep: slow deep breathing only, no sway or curious tilts.
            squashY = 1 + Math.Sin(time * 0.8) * 0.012;
            tilt = Math.Sin(time * 0.8) * 0.8;
            shift = 0;
        } else if(waiting) {
            tilt = 6 + Math.Sin(time * 1.3) * 2.5;
            bounce = Math.Max(0, Math.Sin(time * 2.6)) * 1.2;
        } else if(down) {
            tilt = 3.5 + sway * 0.3; squashY = 0.985 + breath * 0.5; bounce = -2;
        }
        rig.Lift.Y = -bounce;
        rig.Lift.X = shaky ? Math.Sin(time * 26) * 2.5 : shift;
        rig.Squash.ScaleY = squashY;
        rig.Squash.ScaleX = 1 - (squashY - 1) * 0.75;
        rig.Tilt.Angle = tilt;
    }
}
