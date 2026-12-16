using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;

// Soft, squishy 2D vector pets: rounded blob proportions, gradient fur,
// glossy highlights, big sparkly eyes, and squash-and-stretch animation so
// they feel like plush toys that bounce. 米粒 is a chibi orange cat with a
// teal collar and bell; 西瓜 is a cream puppy with floppy ears, a
// watermelon cap and bandana. No image files, crisp at the larger size.
public static class Pet2D {
    public sealed class Rig {
        public Canvas Root;
        public FrameworkElement Head, EarLeft, EarRight, Tail, PawLeft, PawRight;
        public FrameworkElement EyeLeft, EyeRight;
        public RotateTransform HeadTilt, EarLeftFlop, EarRightFlop, TailWag;
        public RotateTransform PawLeftSwing, PawRightSwing;
        public TranslateTransform Lift;
        public ScaleTransform Squash;
        public bool Dog;
    }

    static Color Col(string color) {
        return (Color)ColorConverter.ConvertFromString(color);
    }
    static Brush Paint(string color) {
        var brush = new SolidColorBrush(Col(color));
        brush.Freeze();
        return brush;
    }
    // Plush shading: light from the upper left, deeper at the edges.
    static Brush Plush(string light, string mid, string deep) {
        var brush = new RadialGradientBrush();
        brush.GradientOrigin = new Point(0.35, 0.28);
        brush.Center = new Point(0.5, 0.45);
        brush.RadiusX = 0.75; brush.RadiusY = 0.75;
        brush.GradientStops.Add(new GradientStop(Col(light), 0));
        brush.GradientStops.Add(new GradientStop(Col(mid), 0.55));
        brush.GradientStops.Add(new GradientStop(Col(deep), 1));
        brush.Freeze();
        return brush;
    }
    static Ellipse Oval(Canvas parent, double x, double y, double w, double h,
            Brush fill, string stroke = null, double strokeWidth = 3) {
        var shape = new Ellipse {Width = w, Height = h, Fill = fill};
        if(stroke != null) {shape.Stroke = Paint(stroke); shape.StrokeThickness = strokeWidth;}
        Canvas.SetLeft(shape, x); Canvas.SetTop(shape, y);
        parent.Children.Add(shape);
        return shape;
    }
    static Ellipse Oval(Canvas parent, double x, double y, double w, double h,
            string fill, string stroke = null, double strokeWidth = 3) {
        return Oval(parent, x, y, w, h, Paint(fill), stroke, strokeWidth);
    }
    static Path Curve(Canvas parent, string data, string stroke, double width, Brush fill = null) {
        var shape = new Path {
            Data = Geometry.Parse(data), Stroke = Paint(stroke), StrokeThickness = width,
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round,
            StrokeLineJoin = PenLineJoin.Round, Fill = fill
        };
        parent.Children.Add(shape);
        return shape;
    }
    static Path Blob(Canvas parent, string data, Brush fill, string stroke) {
        var shape = new Path {
            Data = Geometry.Parse(data), Fill = fill,
            Stroke = Paint(stroke), StrokeThickness = 3,
            StrokeLineJoin = PenLineJoin.Round
        };
        parent.Children.Add(shape);
        return shape;
    }
    static Canvas Layer(Canvas parent, double pivotX, double pivotY, out RotateTransform rotation) {
        rotation = new RotateTransform(0, pivotX, pivotY);
        var layer = new Canvas {Width = 160, Height = 150, RenderTransform = rotation};
        parent.Children.Add(layer);
        return layer;
    }
    static FrameworkElement Eye(Canvas parent, double x, double y) {
        var eye = new Canvas {Width = 22, Height = 27};
        Canvas.SetLeft(eye, x); Canvas.SetTop(eye, y);
        eye.RenderTransformOrigin = new Point(0.5, 0.5);
        Oval(eye, 2, 1, 18, 25, Plush("#4A3A34", "#2A201C", "#17110F"));
        Oval(eye, 6, 4, 7, 8, "#FFFFFF");
        Oval(eye, 13, 15, 4, 5, "#FFFFFF");
        parent.Children.Add(eye);
        return eye;
    }
    static void Gloss(Canvas parent, double x, double y, double w, double h) {
        Ellipse gloss = Oval(parent, x, y, w, h, "#40FFFFFF");
        gloss.RenderTransform = new RotateTransform(-24, x + w / 2, y + h / 2);
    }
    static Rig NewRig(bool dog) {
        var rig = new Rig {Dog = dog};
        rig.Lift = new TranslateTransform(0, 0);
        rig.Squash = new ScaleTransform(1, 1, 80, 146);
        var transform = new TransformGroup();
        transform.Children.Add(rig.Squash);
        transform.Children.Add(rig.Lift);
        rig.Root = new Canvas {Width = 160, Height = 150, RenderTransform = transform};
        Ellipse shadow = Oval(rig.Root, 32, 137, 96, 11, "#2E096D66");
        shadow.Effect = new BlurEffect {Radius = 5};
        return rig;
    }
    static void Paws(Rig rig, Brush fur, string cream, string outline, string bean) {
        rig.PawLeft = Layer(rig.Root, 66, 106, out rig.PawLeftSwing);
        rig.PawRight = Layer(rig.Root, 94, 106, out rig.PawRightSwing);
        foreach(Canvas paw in new[]{(Canvas)rig.PawLeft, (Canvas)rig.PawRight}) {
            double x = paw == rig.PawLeft ? 55 : 85;
            Oval(paw, x, 102, 20, 36, fur, outline);
            Oval(paw, x - 3, 126, 26, 16, cream, outline);
            Oval(paw, x + 4, 131, 5, 5, bean);
            Oval(paw, x + 12, 131, 5, 5, bean);
        }
    }

    public static Rig BuildMili() {
        Rig rig = NewRig(false);
        Brush fur = Plush("#FFC978", "#F7A94B", "#E8892E");
        const string dark = "#D97A26", cream = "#FFF3DF",
            pink = "#F7A8BC", outline = "#D98A3D";
        rig.Tail = Layer(rig.Root, 114, 124, out rig.TailWag);
        Curve((Canvas)rig.Tail, "M110,126 C148,128 158,94 140,66", "#F2A24A", 19);
        Curve((Canvas)rig.Tail, "M149,102 L135,109 M151,83 L138,88", dark, 7);
        Oval(rig.Root, 26, 102, 38, 40, fur, outline);
        Oval(rig.Root, 96, 102, 38, 40, fur, outline);
        Oval(rig.Root, 36, 72, 88, 70, fur, outline);
        Oval(rig.Root, 54, 90, 52, 48, Plush("#FFFBF2", cream, "#F5DFC2"));
        Oval(rig.Root, 26, 131, 34, 16, cream, outline);
        Oval(rig.Root, 100, 131, 34, 16, cream, outline);
        Paws(rig, fur, cream, outline, pink);
        rig.Head = Layer(rig.Root, 80, 90, out rig.HeadTilt);
        Canvas head = (Canvas)rig.Head;
        rig.EarLeft = Layer(head, 50, 50, out rig.EarLeftFlop);
        rig.EarRight = Layer(head, 110, 50, out rig.EarRightFlop);
        Blob((Canvas)rig.EarLeft, "M34,58 Q36,18 56,10 Q74,16 80,42 Q58,54 34,58 Z", fur, outline);
        Blob((Canvas)rig.EarLeft, "M45,50 Q47,28 57,22 Q66,28 69,42 Q56,50 45,50 Z",
            Paint(pink), pink);
        Blob((Canvas)rig.EarRight, "M126,58 Q124,18 104,10 Q86,16 80,42 Q102,54 126,58 Z", fur, outline);
        Blob((Canvas)rig.EarRight, "M115,50 Q113,28 103,22 Q94,28 91,42 Q104,50 115,50 Z",
            Paint(pink), pink);
        Oval(head, 28, 26, 104, 88, fur, outline);
        Gloss(head, 46, 36, 26, 12);
        Curve(head, "M60,36 L60,52 M80,32 L80,50 M100,36 L100,52", dark, 7);
        Oval(head, 50, 72, 60, 40, Plush("#FFFBF2", cream, "#F5DFC2"));
        rig.EyeLeft = Eye(head, 46, 54);
        rig.EyeRight = Eye(head, 92, 54);
        Blob(head, "M72,84 Q80,79 88,84 Q86,93 80,95 Q74,93 72,84 Z",
            Paint("#F27D9B"), "#E56B8C");
        Curve(head, "M80,95 Q73,103 64,98 M80,95 Q87,103 96,98", "#A05A34", 3.5);
        Oval(head, 34, 80, 22, 13, "#B3F7A8BC");
        Oval(head, 104, 80, 22, 13, "#B3F7A8BC");
        Curve(head, "M14,78 L42,85 M16,95 L42,91 M146,78 L118,85 M144,95 L118,91",
            "#FFFFFF", 3.5);
        Curve(rig.Root, "M46,104 Q80,124 114,104 L114,115 Q80,135 46,115 Z",
            "#0B6B5E", 2.5, Plush("#2AA88F", "#0E7C6F", "#09594F"));
        Oval(rig.Root, 70, 114, 20, 20, Plush("#FFE29A", "#F2C14E", "#D99A26"), "#B9821E");
        Curve(rig.Root, "M75,128 L85,128", "#B9821E", 3);
        return rig;
    }

    public static Rig BuildXigua() {
        Rig rig = NewRig(true);
        Brush fur = Plush("#FFF6E3", "#F9EBCB", "#EFD3A4");
        const string tan = "#D9A05F", brown = "#B07B45",
            cream = "#FFFBF2", pink = "#F7A8BC", outline = "#D3A96A";
        const string melon = "#35B06A", melonDark = "#1F7A43", flesh = "#F95D78";
        rig.Tail = Layer(rig.Root, 110, 118, out rig.TailWag);
        Curve((Canvas)rig.Tail, "M108,122 C138,114 146,82 132,56", "#F3DFAE", 18);
        Curve((Canvas)rig.Tail, "M138,74 C136,66 134,60 132,56", tan, 16);
        Oval(rig.Root, 26, 102, 38, 40, fur, outline);
        Oval(rig.Root, 96, 102, 38, 40, fur, outline);
        Oval(rig.Root, 36, 72, 88, 70, fur, outline);
        Oval(rig.Root, 54, 90, 52, 48, Plush("#FFFFFF", cream, "#F3E4C8"));
        Oval(rig.Root, 40, 86, 28, 32, Plush("#EFC088", tan, "#C48A45"));
        Oval(rig.Root, 26, 131, 34, 16, cream, outline);
        Oval(rig.Root, 100, 131, 34, 16, cream, outline);
        Paws(rig, fur, cream, outline, pink);
        rig.Head = Layer(rig.Root, 80, 90, out rig.HeadTilt);
        Canvas head = (Canvas)rig.Head;
        rig.EarLeft = Layer(head, 38, 44, out rig.EarLeftFlop);
        rig.EarRight = Layer(head, 122, 44, out rig.EarRightFlop);
        Ellipse earL = Oval((Canvas)rig.EarLeft, 10, 38, 38, 72,
            Plush("#C99A63", brown, "#8A5A2E"), "#8A5A2E");
        earL.RenderTransform = new RotateTransform(11, 29, 44);
        Ellipse earR = Oval((Canvas)rig.EarRight, 112, 38, 38, 72,
            Plush("#C99A63", brown, "#8A5A2E"), "#8A5A2E");
        earR.RenderTransform = new RotateTransform(-11, 131, 44);
        Oval(head, 28, 26, 104, 88, fur, outline);
        Gloss(head, 46, 36, 26, 12);
        Oval(head, 36, 44, 46, 50, Plush("#EFC088", tan, "#C48A45"));
        Oval(head, 48, 70, 64, 44, Plush("#FFFFFF", cream, "#F3E4C8"));
        rig.EyeLeft = Eye(head, 46, 52);
        rig.EyeRight = Eye(head, 92, 52);
        Oval(head, 66, 78, 28, 20, Plush("#5A4A42", "#33302B", "#1C1917"));
        Oval(head, 72, 81, 8, 6, "#FFFFFF");
        Curve(head, "M60,102 Q80,118 100,102", "#8A5A3B", 4);
        Curve(head, "M70,107 L90,107 L90,122 Q80,131 70,122 Z", "#D63A55", 2.5,
            Plush("#FFB3C2", "#F78CA5", "#EE6B8C"));
        Curve(head, "M80,112 L80,124", "#E56B8C", 3);
        Oval(head, 34, 82, 22, 13, "#B3F7A8BC");
        Oval(head, 104, 82, 22, 13, "#B3F7A8BC");
        var cap = new Canvas {Width = 160, Height = 150};
        cap.RenderTransform = new RotateTransform(-13, 98, 34);
        head.Children.Add(cap);
        Curve(cap, "M56,42 A44,32 0 0 1 144,42 Z", melonDark, 3,
            Plush("#5CC98A", melon, "#23854E"));
        Curve(cap, "M65,42 A35,24 0 0 1 135,42 Z", cream, 1, Paint(cream));
        Curve(cap, "M72,42 A28,18 0 0 1 128,42 Z", "#D63A55", 1,
            Plush("#FF93A8", flesh, "#E8435F"));
        Gloss(cap, 82, 20, 26, 10);
        Oval(cap, 88, 27, 5, 8, "#33302B");
        Oval(cap, 102, 22, 5, 8, "#33302B");
        Oval(cap, 114, 29, 5, 8, "#33302B");
        Curve(cap, "M96,12 Q92,3 83,2", melonDark, 5);
        Curve(rig.Root, "M46,104 Q80,124 114,104 L114,113 Q80,133 46,113 Z",
            melonDark, 2.5, Plush("#2AA88F", melonDark, "#145C31"));
        Blob(rig.Root, "M56,116 L104,116 Q92,134 80,145 Q68,134 56,116 Z",
            Plush("#FF93A8", flesh, "#E8435F"), "#D63A55");
        Oval(rig.Root, 68, 123, 5, 8, "#33302B");
        Oval(rig.Root, 86, 125, 5, 8, "#33302B");
        Oval(rig.Root, 77, 133, 5, 8, "#33302B");
        return rig;
    }

    // Squash-and-stretch pose: airborne stretches tall, landing squashes
    // wide, idle wobbles like jelly and breathes. Waiting tilts the head,
    // failure droops, completion and petting hop. 西瓜 wags faster.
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
        double speed = working ? 7.0 : happy || done ? 5.0 : 2.0;
        double hop = working || happy || done ? Math.Abs(Math.Sin(time * speed)) : 0;
        double bounce = working ? hop * 8 : happy || done ? hop * 15 :
            down ? 3 : Math.Sin(time * speed) * 2;
        rig.Lift.OffsetY = -bounce;
        rig.Lift.OffsetX = shaky ? Math.Sin(time * 26) * 2.5 : 0;
        // Jelly body: stretch while rising, squash on landing, wobble at rest.
        double squashY, squashX;
        if(working || happy || done) {
            double air = Math.Sin(time * speed);
            squashY = 1 + air * 0.07 - (hop < 0.18 ? 0.09 : 0);
            squashX = 2 - squashY > 1 ? 1 - (squashY - 1) * 0.8 : 1 + (1 - squashY) * 0.8;
        } else if(idle || down) {
            double wobble = Math.Sin(time * 2.2) * 0.018;
            squashY = 1 + wobble;
            squashX = 1 - wobble * 0.8;
        } else {squashY = 1; squashX = 1;}
        rig.Squash.ScaleY = squashY;
        rig.Squash.ScaleX = squashX;
        rig.HeadTilt.Angle = waiting ? 11 : down ? 5 :
            happy || done ? Math.Sin(time * speed) * 6 : Math.Sin(time * 0.9) * 3;
        double wagSpeed = rig.Dog ? (working || happy || done ? 13 : 6) :
            (working || happy ? 8 : 3.5);
        rig.TailWag.Angle = Math.Sin(time * wagSpeed - 0.6) * (rig.Dog ? 17 : 11);
        double flop = down ? 15 : happy || done ? -10 :
            Math.Sin(time * speed - 0.9) * (working ? 8 : 4);
        rig.EarLeftFlop.Angle = flop + ((tick + (int)(phase * 20)) % 140 < 4 ? -12 : 0);
        rig.EarRightFlop.Angle = -flop;
        double paddle = working ? Math.Sin(time * speed) * 24 : happy || done ? -30 : 0;
        rig.PawLeftSwing.Angle = paddle;
        rig.PawRightSwing.Angle = working ? -paddle : paddle;
        bool blink = (tick + (int)(phase * 20)) % 96 < 4 && !happy;
        double eyeScale = blink ? 0.12 : happy || done ? 0.5 : 1;
        rig.EyeLeft.RenderTransform = new ScaleTransform(1, eyeScale);
        rig.EyeRight.RenderTransform = new ScaleTransform(1, eyeScale);
    }
}
