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
    }

    static Rig Build(string folder, string file, bool dog) {
        var rig = new Rig {Dog = dog};
        rig.Lift = new TranslateTransform(0, 0);
        rig.Squash = new ScaleTransform(1, 1, 80, 146);
        rig.Tilt = new RotateTransform(0, 80, 146);
        var transform = new TransformGroup();
        transform.Children.Add(rig.Squash);
        transform.Children.Add(rig.Tilt);
        transform.Children.Add(rig.Lift);
        rig.Root = new Canvas {Width = 160, Height = 150, RenderTransform = transform};
        var shadow = new Ellipse {Width = 96, Height = 11,
            Fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString("#2E096D66"))};
        Canvas.SetLeft(shadow, 32); Canvas.SetTop(shadow, 137);
        shadow.Effect = new BlurEffect {Radius = 5};
        rig.Root.Children.Add(shadow);
        var bitmap = new BitmapImage();
        bitmap.BeginInit();
        bitmap.UriSource = new Uri(System.IO.Path.Combine(folder, file));
        bitmap.CacheOption = BitmapCacheOption.OnLoad;
        bitmap.EndInit();
        bitmap.Freeze();
        var image = new Image {Source = bitmap, Width = 138, Height = 132,
            Stretch = Stretch.Uniform, VerticalAlignment = VerticalAlignment.Bottom};
        Canvas.SetLeft(image, 11); Canvas.SetTop(image, 12);
        RenderOptions.SetBitmapScalingMode(image, BitmapScalingMode.HighQuality);
        rig.Root.Children.Add(image);
        return rig;
    }
    public static Rig BuildMili(string folder) {return Build(folder, "mili.png", false);}
    public static Rig BuildXigua(string folder) {return Build(folder, "xigua.png", true);}

    // Whole-body jelly animation: airborne stretches tall, landing squashes
    // wide, idle wobbles and breathes, waiting tilts, failure droops,
    // completion and petting hop. 西瓜 bounces a little faster.
    public static void Animate(Rig rig, string state, bool happy, int tick, double phase) {
        if(rig == null) return;
        double time = tick * 0.05 + phase;
        bool working = state == "running" || state == "retrying";
        bool waiting = state == "question" || state == "approval";
        bool done = state == "completed" || state == "httpOk";
        bool down = state == "failed" || state == "httpError" ||
            state == "stopped" || state == "unknown";
        bool shaky = state == "limited" || state == "interrupted";
        bool idle = state == "idle" || state == null;
        double speed = (working ? 3.2 : happy || done ? 5.0 : 2.0) * (rig.Dog ? 1.1 : 1);
        double hop = working || happy || done ? Math.Abs(Math.Sin(time * speed)) : 0;
        double bounce = working ? hop * 3 : happy || done ? hop * 15 :
            down ? -3 : Math.Sin(time * speed) * 2;
        rig.Lift.Y = -bounce;
        rig.Lift.X = shaky ? Math.Sin(time * 26) * 2.5 : 0;
        double squashY, squashX;
        if(working || happy || done) {
            double air = Math.Sin(time * speed);
            squashY = 1 + air * (working ? 0.025 : 0.07) - (hop < 0.18 ? (working ? 0.03 : 0.09) : 0);
            squashX = 1 - (squashY - 1) * 0.8;
        } else if(idle || down) {
            double wobble = Math.Sin(time * 2.2) * 0.018;
            squashY = 1 + wobble;
            squashX = 1 - wobble * 0.8;
        } else {squashY = 1; squashX = 1;}
        rig.Squash.ScaleY = squashY;
        rig.Squash.ScaleX = squashX;
        rig.Tilt.Angle = waiting ? 7 : down ? 4 :
            happy || done ? Math.Sin(time * speed) * 5 : Math.Sin(time * 0.9) * 2;
    }
}
