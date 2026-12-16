using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;

// Flat 2D vector pets drawn with WPF shapes: no image files for the solo
// cast, crisp at the larger size, and every joint is a named element the
// animator can move. 米粒 is a chibi orange cat with a teal collar and bell;
// 西瓜 is a cream puppy with floppy ears, a watermelon cap and bandana.
public static class Pet2D {
    public sealed class Rig {
        public Canvas Root;
        public FrameworkElement Head, EarLeft, EarRight, Tail, PawLeft, PawRight;
        public FrameworkElement EyeLeft, EyeRight;
        public RotateTransform HeadTilt, EarLeftFlop, EarRightFlop, TailWag;
        public RotateTransform PawLeftSwing, PawRightSwing;
        public TranslateTransform Lift;
        public ScaleTransform Breathe;
        public bool Dog;
    }

    static Brush Paint(string color) {
        var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
        brush.Freeze();
        return brush;
    }
    static Ellipse Oval(Canvas parent, double x, double y, double w, double h,
            string fill, string stroke = null, double strokeWidth = 2.5) {
        var shape = new Ellipse {Width = w, Height = h, Fill = Paint(fill)};
        if(stroke != null) {shape.Stroke = Paint(stroke); shape.StrokeThickness = strokeWidth;}
        Canvas.SetLeft(shape, x); Canvas.SetTop(shape, y);
        parent.Children.Add(shape);
        return shape;
    }
    static Path Curve(Canvas parent, string data, string stroke, double width, string fill = null) {
        var shape = new Path {
            Data = Geometry.Parse(data), Stroke = Paint(stroke), StrokeThickness = width,
            StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round,
            StrokeLineJoin = PenLineJoin.Round,
            Fill = fill == null ? null : Paint(fill)
        };
        parent.Children.Add(shape);
        return shape;
    }
    static Polygon Poly(Canvas parent, string points, string fill, string stroke = null) {
        var shape = new Polygon {Points = PointCollection.Parse(points), Fill = Paint(fill),
            StrokeLineJoin = PenLineJoin.Round};
        if(stroke != null) {shape.Stroke = Paint(stroke); shape.StrokeThickness = 2.5;}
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
        var eye = new Canvas {Width = 18, Height = 22};
        Canvas.SetLeft(eye, x); Canvas.SetTop(eye, y);
        eye.RenderTransformOrigin = new Point(0.5, 0.5);
        Oval(eye, 2, 1, 14, 20, "#22302E");
        Oval(eye, 5, 4, 5, 6, "#FFFFFF");
        parent.Children.Add(eye);
        return eye;
    }
    static Rig NewRig(bool dog) {
        var rig = new Rig {Dog = dog};
        rig.Lift = new TranslateTransform(0, 0);
        rig.Breathe = new ScaleTransform(1, 1, 80, 146);
        var transform = new TransformGroup();
        transform.Children.Add(rig.Breathe);
        transform.Children.Add(rig.Lift);
        rig.Root = new Canvas {Width = 160, Height = 150, RenderTransform = transform};
        // Soft ground shadow.
        Oval(rig.Root, 34, 138, 92, 10, "#26096D66");
        return rig;
    }
    static void Paws(Rig rig, string fur, string cream, string outline) {
        rig.PawLeft = Layer(rig.Root, 66, 106, out rig.PawLeftSwing);
        rig.PawRight = Layer(rig.Root, 94, 106, out rig.PawRightSwing);
        foreach(Canvas paw in new[]{(Canvas)rig.PawLeft, (Canvas)rig.PawRight}) {
            double x = paw == rig.PawLeft ? 57 : 85;
            Oval(paw, x, 104, 18, 34, fur, outline);
            Oval(paw, x - 2, 128, 22, 13, cream, outline);
        }
    }

    public static Rig BuildMili() {
        Rig rig = NewRig(false);
        const string fur = "#F39C3D", dark = "#D97A26", cream = "#FFF3DF",
            pink = "#F49BB4", outline = "#C96A1E";
        // Tail curls up the right side and wags from its base.
        rig.Tail = Layer(rig.Root, 116, 122, out rig.TailWag);
        Curve((Canvas)rig.Tail, "M112,124 C146,126 156,96 140,70", fur, 17);
        Curve((Canvas)rig.Tail, "M146,104 L134,110 M148,86 L136,90", dark, 6);
        // Sitting body, haunches, cream belly and feet.
        Oval(rig.Root, 30, 104, 34, 36, fur, outline);
        Oval(rig.Root, 96, 104, 34, 36, fur, outline);
        Oval(rig.Root, 40, 76, 80, 66, fur, outline);
        Oval(rig.Root, 57, 92, 46, 46, cream);
        Oval(rig.Root, 30, 132, 30, 14, cream, outline);
        Oval(rig.Root, 100, 132, 30, 14, cream, outline);
        Paws(rig, fur, cream, outline);
        // Head with ears that twitch and droop.
        rig.Head = Layer(rig.Root, 80, 88, out rig.HeadTilt);
        Canvas head = (Canvas)rig.Head;
        rig.EarLeft = Layer(head, 52, 48, out rig.EarLeftFlop);
        rig.EarRight = Layer(head, 108, 48, out rig.EarRightFlop);
        Poly((Canvas)rig.EarLeft, "38,56 50,12 78,40", fur, outline);
        Poly((Canvas)rig.EarLeft, "48,48 54,26 68,40", pink);
        Poly((Canvas)rig.EarRight, "122,56 110,12 82,40", fur, outline);
        Poly((Canvas)rig.EarRight, "112,48 106,26 92,40", pink);
        Oval(head, 32, 30, 96, 82, fur, outline);
        Curve(head, "M62,38 L62,54 M80,34 L80,52 M98,38 L98,54", dark, 6);
        Oval(head, 54, 74, 52, 36, cream);
        rig.EyeLeft = Eye(head, 50, 58);
        rig.EyeRight = Eye(head, 92, 58);
        Poly(head, "73,84 87,84 80,93", "#E56B8C");
        Curve(head, "M80,93 Q74,101 65,97 M80,93 Q86,101 95,97", "#8A4B2A", 3.5);
        Oval(head, 38, 82, 18, 11, pink);
        Oval(head, 104, 82, 18, 11, pink);
        Curve(head, "M18,80 L44,86 M20,96 L44,92 M142,80 L116,86 M140,96 L116,92",
            "#FFFFFF", 3);
        // Teal collar and gold bell tie 米粒 to the magpie.
        Curve(rig.Root, "M48,104 Q80,122 112,104 L112,114 Q80,132 48,114 Z",
            "#0E7C6F", 2, "#0E7C6F");
        Oval(rig.Root, 71, 114, 18, 18, "#F2C14E", "#B9821E");
        Curve(rig.Root, "M75,126 L85,126", "#B9821E", 3);
        return rig;
    }

    public static Rig BuildXigua() {
        Rig rig = NewRig(true);
        const string fur = "#F7E8CF", tan = "#D9A05F", brown = "#A96F3C",
            cream = "#FFFBF2", pink = "#F49BB4", outline = "#C79A5B";
        const string melon = "#2E9E5B", melonDark = "#1F7A43", flesh = "#F4506B";
        // Tail points up behind and wags fast when 西瓜 is happy or working.
        rig.Tail = Layer(rig.Root, 112, 116, out rig.TailWag);
        Curve((Canvas)rig.Tail, "M110,120 C136,112 142,84 130,60", fur, 16);
        Curve((Canvas)rig.Tail, "M134,78 C132,70 131,65 130,60", tan, 15);
        Oval(rig.Root, 30, 104, 34, 36, fur, outline);
        Oval(rig.Root, 96, 104, 34, 36, fur, outline);
        Oval(rig.Root, 40, 76, 80, 66, fur, outline);
        Oval(rig.Root, 57, 92, 46, 46, cream);
        Oval(rig.Root, 44, 88, 26, 30, tan);
        Oval(rig.Root, 30, 132, 30, 14, cream, outline);
        Oval(rig.Root, 100, 132, 30, 14, cream, outline);
        Paws(rig, fur, cream, outline);
        rig.Head = Layer(rig.Root, 80, 88, out rig.HeadTilt);
        Canvas head = (Canvas)rig.Head;
        // Floppy ears pivot at the top of the head.
        rig.EarLeft = Layer(head, 40, 46, out rig.EarLeftFlop);
        rig.EarRight = Layer(head, 120, 46, out rig.EarRightFlop);
        Ellipse earL = Oval((Canvas)rig.EarLeft, 14, 40, 34, 66, brown, "#8A5A2E");
        earL.RenderTransform = new RotateTransform(10, 31, 46);
        Ellipse earR = Oval((Canvas)rig.EarRight, 112, 40, 34, 66, brown, "#8A5A2E");
        earR.RenderTransform = new RotateTransform(-10, 129, 46);
        Oval(head, 32, 30, 96, 82, fur, outline);
        Oval(head, 40, 48, 42, 46, tan);
        Oval(head, 52, 72, 56, 40, cream);
        rig.EyeLeft = Eye(head, 50, 56);
        rig.EyeRight = Eye(head, 92, 56);
        Oval(head, 68, 80, 24, 17, "#33302B");
        Oval(head, 73, 83, 7, 5, "#FFFFFF");
        Curve(head, "M62,102 Q80,116 98,102", "#7A4A35", 4);
        // Tongue out, always a little bit happy.
        Curve(head, "M71,106 L89,106 L89,120 Q80,128 71,120 Z", "#7A4A35", 2, "#F78CA5");
        Curve(head, "M80,110 L80,121", "#E56B8C", 3);
        Oval(head, 38, 84, 18, 11, pink);
        Oval(head, 104, 84, 18, 11, pink);
        // Watermelon slice cap, tilted like it was just put on.
        var cap = new Canvas {Width = 160, Height = 150};
        cap.RenderTransform = new RotateTransform(-13, 98, 34);
        head.Children.Add(cap);
        Curve(cap, "M58,40 A42,30 0 0 1 142,40 Z", melonDark, 2.5, melon);
        Curve(cap, "M66,40 A34,23 0 0 1 134,40 Z", cream, 1, cream);
        Curve(cap, "M73,40 A27,17 0 0 1 127,40 Z", flesh, 1, flesh);
        Oval(cap, 88, 26, 5, 8, "#33302B");
        Oval(cap, 102, 21, 5, 8, "#33302B");
        Oval(cap, 114, 28, 5, 8, "#33302B");
        Curve(cap, "M96,12 Q92,4 84,3", melonDark, 5);
        // Watermelon bandana: green collar, red triangle, seed dots.
        Curve(rig.Root, "M48,104 Q80,122 112,104 L112,112 Q80,130 48,112 Z",
            melonDark, 2, melonDark);
        Poly(rig.Root, "56,110 104,110 80,142", flesh, "#D63A55");
        Oval(rig.Root, 68, 118, 5, 8, "#33302B");
        Oval(rig.Root, 86, 120, 5, 8, "#33302B");
        Oval(rig.Root, 77, 129, 5, 8, "#33302B");
        return rig;
    }

    // State-driven 2D pose: working bounces and paddles, waiting tilts the
    // head, failure droops, completion and petting hop, idle breathes and
    // eventually sleeps. 西瓜 wags faster than 米粒.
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
        double bounce = working ? Math.Abs(Math.Sin(time * speed)) * 7 :
            happy || done ? Math.Abs(Math.Sin(time * speed)) * 13 :
            down ? 3 : Math.Sin(time * speed) * 2;
        rig.Lift.OffsetY = -bounce;
        rig.Lift.OffsetX = shaky ? Math.Sin(time * 26) * 2.5 : 0;
        double breathe = idle || down ? 1 + Math.Sin(time * 1.6) * 0.012 : 1;
        rig.Breathe.ScaleX = breathe;
        rig.Breathe.ScaleY = 2 - breathe > 1.012 ? 1 : breathe;
        rig.HeadTilt.Angle = waiting ? 11 : down ? 5 :
            happy || done ? Math.Sin(time * speed) * 6 : Math.Sin(time * 0.9) * 3;
        double wagSpeed = rig.Dog ? (working || happy || done ? 13 : 6) :
            (working || happy ? 8 : 3.5);
        rig.TailWag.Angle = Math.Sin(time * wagSpeed) * (rig.Dog ? 16 : 10);
        double flop = down ? 14 : happy || done ? -9 : Math.Sin(time * speed) * 4;
        rig.EarLeftFlop.Angle = flop + ((tick + (int)(phase * 20)) % 140 < 4 ? -12 : 0);
        rig.EarRightFlop.Angle = -flop;
        double paddle = working ? Math.Sin(time * speed) * 24 : happy || done ? -30 : 0;
        rig.PawLeftSwing.Angle = paddle;
        rig.PawRightSwing.Angle = working ? -paddle : paddle;
        bool blink = (tick + (int)(phase * 20)) % 96 < 4 && !happy;
        double eyeScale = blink ? 0.12 : happy || done ? 0.55 : 1;
        rig.EyeLeft.RenderTransform = new ScaleTransform(1, eyeScale);
        rig.EyeRight.RenderTransform = new ScaleTransform(1, eyeScale);
    }
}
