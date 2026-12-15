using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Media3D;

// Procedural WPF 3D pets. No model files and no extra dependency:
// Media3D ships with PresentationCore, which start.ps1 already loads.
// 米粒 is a chibi orange cat; 西瓜 is a cream puppy with a watermelon cap
// and bandana. Named groups are the joints PetWindow.Animate() moves.
public static class Pet3D {
    public sealed class Rig {
        public Model3DGroup Root, Head, Tail, EarLeft, EarRight, PawLeft, PawRight;
        public AxisAngleRotation3D Yaw, Pitch, HeadTilt, HeadTurn, TailWag;
        public AxisAngleRotation3D EarLeftFlop, EarRightFlop, PawLeftSwing, PawRightSwing;
        public TranslateTransform3D Lift;
        public ScaleTransform3D EyeLeftBlink, EyeRightBlink;
    }

    static MeshGeometry3D sphere, cone, cylinder, torus;
    static readonly System.Collections.Generic.Dictionary<string,Material> materials =
        new System.Collections.Generic.Dictionary<string,Material>();

    static Material Mat(string color) {
        Material cached;
        if(materials.TryGetValue(color,out cached)) return cached;
        var group = new MaterialGroup();
        group.Children.Add(new DiffuseMaterial(new SolidColorBrush(
            (Color)ColorConverter.ConvertFromString(color))));
        group.Children.Add(new SpecularMaterial(new SolidColorBrush(
            Color.FromArgb(70,255,255,255)), 28));
        group.Freeze();
        materials[color] = group;
        return group;
    }

    static MeshGeometry3D Sphere() {
        if(sphere != null) return sphere;
        var mesh = new MeshGeometry3D();
        const int lat = 20, lon = 28;
        for(int i = 0; i <= lat; i++) {
            double phi = Math.PI * i / lat;
            for(int j = 0; j <= lon; j++) {
                double theta = 2 * Math.PI * j / lon;
                var point = new Point3D(Math.Sin(phi) * Math.Cos(theta),
                    Math.Cos(phi), Math.Sin(phi) * Math.Sin(theta));
                mesh.Positions.Add(point);
                mesh.Normals.Add(new Vector3D(point.X, point.Y, point.Z));
            }
        }
        for(int i = 0; i < lat; i++) for(int j = 0; j < lon; j++) {
            int a = i * (lon + 1) + j, b = a + lon + 1;
            mesh.TriangleIndices.Add(a); mesh.TriangleIndices.Add(b); mesh.TriangleIndices.Add(a + 1);
            mesh.TriangleIndices.Add(a + 1); mesh.TriangleIndices.Add(b); mesh.TriangleIndices.Add(b + 1);
        }
        mesh.Freeze();
        return sphere = mesh;
    }

    // Unit cone: base circle radius 1 at y=-0.5, apex at y=0.5.
    static MeshGeometry3D Cone() {
        if(cone != null) return cone;
        var mesh = new MeshGeometry3D();
        const int sides = 24;
        mesh.Positions.Add(new Point3D(0, 0.5, 0));
        mesh.Normals.Add(new Vector3D(0, 1, 0));
        mesh.Positions.Add(new Point3D(0, -0.5, 0));
        mesh.Normals.Add(new Vector3D(0, -1, 0));
        for(int j = 0; j <= sides; j++) {
            double theta = 2 * Math.PI * j / sides;
            double x = Math.Cos(theta), z = Math.Sin(theta);
            mesh.Positions.Add(new Point3D(x, -0.5, z));
            var normal = new Vector3D(x, 0.55, z); normal.Normalize();
            mesh.Normals.Add(normal);
        }
        for(int j = 0; j < sides; j++) {
            mesh.TriangleIndices.Add(0); mesh.TriangleIndices.Add(2 + j + 1); mesh.TriangleIndices.Add(2 + j);
            mesh.TriangleIndices.Add(1); mesh.TriangleIndices.Add(2 + j); mesh.TriangleIndices.Add(2 + j + 1);
        }
        mesh.Freeze();
        return cone = mesh;
    }

    // Unit cylinder along Y, radius 1, height 1, capped.
    static MeshGeometry3D Cylinder() {
        if(cylinder != null) return cylinder;
        var mesh = new MeshGeometry3D();
        const int sides = 20;
        for(int ring = 0; ring < 2; ring++) {
            double y = ring == 0 ? -0.5 : 0.5;
            for(int j = 0; j <= sides; j++) {
                double theta = 2 * Math.PI * j / sides;
                mesh.Positions.Add(new Point3D(Math.Cos(theta), y, Math.Sin(theta)));
                mesh.Normals.Add(new Vector3D(Math.Cos(theta), 0, Math.Sin(theta)));
            }
        }
        for(int j = 0; j < sides; j++) {
            int a = j, b = j + sides + 1;
            mesh.TriangleIndices.Add(a); mesh.TriangleIndices.Add(b); mesh.TriangleIndices.Add(a + 1);
            mesh.TriangleIndices.Add(a + 1); mesh.TriangleIndices.Add(b); mesh.TriangleIndices.Add(b + 1);
        }
        int bottom = mesh.Positions.Count;
        mesh.Positions.Add(new Point3D(0, -0.5, 0)); mesh.Normals.Add(new Vector3D(0, -1, 0));
        int top = mesh.Positions.Count;
        mesh.Positions.Add(new Point3D(0, 0.5, 0)); mesh.Normals.Add(new Vector3D(0, 1, 0));
        for(int j = 0; j < sides; j++) {
            mesh.TriangleIndices.Add(bottom); mesh.TriangleIndices.Add(j); mesh.TriangleIndices.Add(j + 1);
            mesh.TriangleIndices.Add(top); mesh.TriangleIndices.Add(sides + 1 + j + 1);
            mesh.TriangleIndices.Add(sides + 1 + j);
        }
        mesh.Freeze();
        return cylinder = mesh;
    }

    // Torus in the XZ plane (ring around Y), major radius 1, minor radius 0.16.
    static MeshGeometry3D Torus() {
        if(torus != null) return torus;
        var mesh = new MeshGeometry3D();
        const int ring = 32, tube = 12;
        const double minor = 0.16;
        for(int i = 0; i <= ring; i++) {
            double theta = 2 * Math.PI * i / ring;
            for(int j = 0; j <= tube; j++) {
                double phi = 2 * Math.PI * j / tube;
                double radius = 1 + minor * Math.Cos(phi);
                var point = new Point3D(radius * Math.Cos(theta), minor * Math.Sin(phi),
                    radius * Math.Sin(theta));
                mesh.Positions.Add(point);
                var normal = new Vector3D(Math.Cos(phi) * Math.Cos(theta), Math.Sin(phi),
                    Math.Cos(phi) * Math.Sin(theta));
                mesh.Normals.Add(normal);
            }
        }
        for(int i = 0; i < ring; i++) for(int j = 0; j < tube; j++) {
            int a = i * (tube + 1) + j, b = a + tube + 1;
            mesh.TriangleIndices.Add(a); mesh.TriangleIndices.Add(b); mesh.TriangleIndices.Add(a + 1);
            mesh.TriangleIndices.Add(a + 1); mesh.TriangleIndices.Add(b); mesh.TriangleIndices.Add(b + 1);
        }
        mesh.Freeze();
        return torus = mesh;
    }

    static Transform3D Place(double sx, double sy, double sz, double x, double y, double z,
            double rotX = 0, double rotY = 0, double rotZ = 0) {
        var group = new Transform3DGroup();
        group.Children.Add(new ScaleTransform3D(sx, sy, sz));
        if(rotX != 0) group.Children.Add(new RotateTransform3D(
            new AxisAngleRotation3D(new Vector3D(1, 0, 0), rotX)));
        if(rotY != 0) group.Children.Add(new RotateTransform3D(
            new AxisAngleRotation3D(new Vector3D(0, 1, 0), rotY)));
        if(rotZ != 0) group.Children.Add(new RotateTransform3D(
            new AxisAngleRotation3D(new Vector3D(0, 0, 1), rotZ)));
        group.Children.Add(new TranslateTransform3D(x, y, z));
        return group;
    }

    static void Part(Model3DGroup parent, MeshGeometry3D mesh, string color,
            double sx, double sy, double sz, double x, double y, double z,
            double rotX = 0, double rotY = 0, double rotZ = 0) {
        parent.Children.Add(new GeometryModel3D(mesh, Mat(color)) {
            Transform = Place(sx, sy, sz, x, y, z, rotX, rotY, rotZ),
            BackMaterial = Mat(color)
        });
    }

    static void Ball(Model3DGroup parent, string color,
            double sx, double sy, double sz, double x, double y, double z,
            double rotX = 0, double rotY = 0, double rotZ = 0) {
        Part(parent, Sphere(), color, sx, sy, sz, x, y, z, rotX, rotY, rotZ);
    }

    // A joint group pivoting at (x,y,z); children use pivot-relative offsets.
    static Model3DGroup Joint(Model3DGroup parent, double x, double y, double z,
            out AxisAngleRotation3D rotation, Vector3D axis) {
        rotation = new AxisAngleRotation3D(axis, 0);
        var group = new Model3DGroup();
        var transform = new Transform3DGroup();
        transform.Children.Add(new RotateTransform3D(rotation));
        transform.Children.Add(new TranslateTransform3D(x, y, z));
        group.Transform = transform;
        parent.Children.Add(group);
        return group;
    }

    static Rig NewRig(out Model3DGroup body) {
        var rig = new Rig();
        rig.Yaw = new AxisAngleRotation3D(new Vector3D(0, 1, 0), 0);
        rig.Pitch = new AxisAngleRotation3D(new Vector3D(1, 0, 0), 0);
        rig.Lift = new TranslateTransform3D(0, 0, 0);
        var transform = new Transform3DGroup();
        transform.Children.Add(new RotateTransform3D(rig.Pitch));
        transform.Children.Add(new RotateTransform3D(rig.Yaw));
        transform.Children.Add(rig.Lift);
        rig.Root = new Model3DGroup { Transform = transform };
        body = new Model3DGroup();
        rig.Root.Children.Add(body);
        // Soft contact shadow so the pet sits on the desktop, not floats.
        Ball(rig.Root, "#2E4A44", 0.62, 0.035, 0.42, 0, -1.06, -0.05);
        return rig;
    }

    static Model3DGroup HeadJoint(Rig rig, Model3DGroup body, double y) {
        rig.Head = Joint(body, 0, y, 0, out rig.HeadTilt, new Vector3D(0, 0, 1));
        // HeadTurn rides inside the tilt joint so look + tilt compose.
        var turn = new Model3DGroup();
        rig.HeadTurn = new AxisAngleRotation3D(new Vector3D(0, 1, 0), 0);
        turn.Transform = new RotateTransform3D(rig.HeadTurn);
        rig.Head.Children.Add(turn);
        return turn;
    }

    static void Eye(Rig rig, Model3DGroup head, bool left, double x, double y, double z, double size) {
        var blink = new ScaleTransform3D(1, 1, 1);
        var group = new Model3DGroup();
        var transform = new Transform3DGroup();
        transform.Children.Add(blink);
        transform.Children.Add(new TranslateTransform3D(x, y, z));
        group.Transform = transform;
        Ball(group, "#22302E", size, size * 1.25, size * 0.55, 0, 0, 0);
        Ball(group, "#FFFFFF", size * 0.34, size * 0.34, size * 0.2,
            -size * 0.3, size * 0.42, size * 0.42);
        head.Children.Add(group);
        if(left) rig.EyeLeftBlink = blink; else rig.EyeRightBlink = blink;
    }

    // 米粒：大头橘猫，奶油肚皮与口鼻，额头条纹，青色项圈配金铃铛。
    public static Rig BuildMili() {
        Model3DGroup body;
        Rig rig = NewRig(out body);
        const string fur = "#F39C3D", dark = "#D97A26", cream = "#FFF3DF", pink = "#F49BB4";
        // Sitting body, haunches and cream belly.
        Ball(body, fur, 0.52, 0.58, 0.46, 0, -0.52, 0);
        Ball(body, cream, 0.34, 0.44, 0.2, 0, -0.56, 0.34);
        Ball(body, fur, 0.3, 0.34, 0.34, -0.44, -0.78, 0.08);
        Ball(body, fur, 0.3, 0.34, 0.34, 0.44, -0.78, 0.08);
        Ball(body, cream, 0.17, 0.1, 0.24, -0.42, -1.0, 0.34);
        Ball(body, cream, 0.17, 0.1, 0.24, 0.42, -1.0, 0.34);
        // Front legs swing from the shoulder while working.
        rig.PawLeft = Joint(body, -0.2, -0.62, 0.36, out rig.PawLeftSwing, new Vector3D(1, 0, 0));
        rig.PawRight = Joint(body, 0.2, -0.62, 0.36, out rig.PawRightSwing, new Vector3D(1, 0, 0));
        foreach(Model3DGroup paw in new[]{rig.PawLeft, rig.PawRight}) {
            Part(paw, Cylinder(), fur, 0.11, 0.42, 0.11, 0, -0.2, 0);
            Ball(paw, cream, 0.13, 0.09, 0.17, 0, -0.42, 0.05);
        }
        // Tail curls around the right side; striped tip wags from its base.
        rig.Tail = Joint(body, 0.42, -0.92, -0.18, out rig.TailWag, new Vector3D(0, 1, 0));
        double[][] tailPath = new[]{
            new[]{0.1, 0.02, 0.12}, new[]{0.24, 0.03, 0.34}, new[]{0.26, 0.05, 0.56},
            new[]{0.16, 0.07, 0.74}, new[]{0.0, 0.09, 0.84}};
        for(int i = 0; i < tailPath.Length; i++)
            Ball(rig.Tail, i % 2 == 0 ? fur : dark, 0.13, 0.11, 0.15,
                tailPath[i][0], tailPath[i][1], tailPath[i][2]);
        // Collar and bell tie 米粒 to the magpie teal.
        Part(body, Torus(), "#0E7C6F", 0.4, 0.55, 0.4, 0, -0.02, 0.02, 8);
        Ball(body, "#F2C14E", 0.09, 0.09, 0.09, 0, -0.16, 0.42);
        Ball(body, "#B9821E", 0.035, 0.02, 0.02, 0, -0.2, 0.5);

        Model3DGroup head = HeadJoint(rig, body, 0.18);
        Ball(head, fur, 0.62, 0.56, 0.54, 0, 0.34, 0);
        Ball(head, cream, 0.42, 0.3, 0.24, 0, 0.16, 0.38);
        // Forehead stripes.
        foreach(double x in new[]{-0.2, 0.0, 0.2})
            Ball(head, dark, 0.055, 0.16, 0.05, x, 0.78, 0.36, 18, 0, x * -28);
        // Ears pivot at their base so they can twitch and droop.
        rig.EarLeft = Joint(head, -0.38, 0.78, -0.02, out rig.EarLeftFlop, new Vector3D(0, 0, 1));
        rig.EarRight = Joint(head, 0.38, 0.78, -0.02, out rig.EarRightFlop, new Vector3D(0, 0, 1));
        foreach(Model3DGroup ear in new[]{rig.EarLeft, rig.EarRight}) {
            double side = ear == rig.EarLeft ? -1 : 1;
            Part(ear, Cone(), fur, 0.24, 0.46, 0.16, side * 0.05, 0.2, 0, 0, 0, side * -14);
            Part(ear, Cone(), pink, 0.13, 0.28, 0.07, side * 0.05, 0.16, 0.13, 0, 0, side * -14);
        }
        Eye(rig, head, true, -0.24, 0.42, 0.5, 0.085);
        Eye(rig, head, false, 0.24, 0.42, 0.5, 0.085);
        // Nose, mouth and whiskers.
        Part(head, Cone(), "#E56B8C", 0.07, 0.07, 0.05, 0, 0.27, 0.63, 180);
        Ball(head, "#8A4B2A", 0.055, 0.03, 0.03, -0.05, 0.18, 0.62);
        Ball(head, "#8A4B2A", 0.055, 0.03, 0.03, 0.05, 0.18, 0.62);
        Ball(head, pink, 0.11, 0.07, 0.05, -0.4, 0.24, 0.42);
        Ball(head, pink, 0.11, 0.07, 0.05, 0.4, 0.24, 0.42);
        foreach(double side in new[]{-1.0, 1.0})
            foreach(double tilt in new[]{-9.0, 3.0})
                Part(head, Cylinder(), "#FFFFFF", 0.012, 0.42, 0.012,
                    side * 0.52, 0.26 + tilt * 0.004, 0.44, 0, side * -18, 90 + tilt * side);
        return rig;
    }

    // 西瓜：奶油色小狗，垂耳、吐舌、眼斑，西瓜帽配西瓜红领巾。
    public static Rig BuildXigua() {
        Model3DGroup body;
        Rig rig = NewRig(out body);
        const string fur = "#F7E8CF", tan = "#D9A05F", brown = "#A96F3C", cream = "#FFFBF2";
        const string melon = "#2E9E5B", melonDark = "#1F7A43", flesh = "#F4506B";
        Ball(body, fur, 0.54, 0.56, 0.48, 0, -0.52, 0);
        Ball(body, cream, 0.36, 0.42, 0.2, 0, -0.56, 0.35);
        Ball(body, tan, 0.24, 0.3, 0.18, -0.42, -0.42, 0.24);
        Ball(body, fur, 0.3, 0.34, 0.34, -0.44, -0.78, 0.08);
        Ball(body, fur, 0.3, 0.34, 0.34, 0.44, -0.78, 0.08);
        Ball(body, cream, 0.18, 0.1, 0.25, -0.42, -1.0, 0.34);
        Ball(body, cream, 0.18, 0.1, 0.25, 0.42, -1.0, 0.34);
        rig.PawLeft = Joint(body, -0.21, -0.62, 0.37, out rig.PawLeftSwing, new Vector3D(1, 0, 0));
        rig.PawRight = Joint(body, 0.21, -0.62, 0.37, out rig.PawRightSwing, new Vector3D(1, 0, 0));
        foreach(Model3DGroup paw in new[]{rig.PawLeft, rig.PawRight}) {
            Part(paw, Cylinder(), fur, 0.12, 0.42, 0.12, 0, -0.2, 0);
            Ball(paw, cream, 0.14, 0.09, 0.18, 0, -0.42, 0.05);
        }
        // Tail points up behind and wags fast when 西瓜 is happy or working.
        rig.Tail = Joint(body, 0.3, -0.72, -0.34, out rig.TailWag, new Vector3D(0, 0, 1));
        Ball(rig.Tail, fur, 0.13, 0.2, 0.13, 0.08, 0.16, -0.06, 0, 0, -18);
        Ball(rig.Tail, tan, 0.12, 0.18, 0.12, 0.2, 0.42, -0.1, 0, 0, -30);
        Ball(rig.Tail, cream, 0.11, 0.14, 0.11, 0.34, 0.62, -0.12, 0, 0, -42);
        // Watermelon bandana: green collar, red triangle, seed dots.
        Part(body, Torus(), melonDark, 0.42, 0.55, 0.42, 0, -0.04, 0.02, 8);
        Part(body, Cone(), flesh, 0.3, 0.42, 0.09, 0, -0.3, 0.44, 0, 0, 180);
        foreach(double[] seed in new[]{new[]{-0.1, -0.24}, new[]{0.08, -0.3}, new[]{0.0, -0.42}})
            Ball(body, "#33302B", 0.028, 0.045, 0.02, seed[0], seed[1], 0.52);

        Model3DGroup head = HeadJoint(rig, body, 0.18);
        Ball(head, fur, 0.62, 0.56, 0.54, 0, 0.34, 0);
        // Tan eye patch on the left, cream muzzle.
        Ball(head, tan, 0.3, 0.34, 0.22, -0.3, 0.44, 0.3);
        Ball(head, cream, 0.4, 0.3, 0.3, 0, 0.14, 0.4);
        // Floppy ears pivot at the top of the head.
        rig.EarLeft = Joint(head, -0.5, 0.66, 0, out rig.EarLeftFlop, new Vector3D(0, 0, 1));
        rig.EarRight = Joint(head, 0.5, 0.66, 0, out rig.EarRightFlop, new Vector3D(0, 0, 1));
        foreach(Model3DGroup ear in new[]{rig.EarLeft, rig.EarRight}) {
            double side = ear == rig.EarLeft ? -1 : 1;
            Ball(ear, brown, 0.2, 0.42, 0.14, side * 0.1, -0.34, 0, 0, 0, side * 10);
            Ball(ear, tan, 0.12, 0.3, 0.07, side * 0.1, -0.36, 0.1, 0, 0, side * 10);
        }
        Eye(rig, head, true, -0.24, 0.46, 0.5, 0.082);
        Eye(rig, head, false, 0.24, 0.46, 0.5, 0.082);
        // Nose, open smile and tongue.
        Ball(head, "#33302B", 0.11, 0.085, 0.08, 0, 0.28, 0.64);
        Ball(head, "#FFFFFF", 0.035, 0.025, 0.02, -0.04, 0.32, 0.7);
        Ball(head, "#7A4A35", 0.17, 0.1, 0.06, 0, 0.12, 0.67);
        Ball(head, "#F78CA5", 0.1, 0.16, 0.045, 0, -0.02, 0.66, 12);
        Ball(head, "#F49BB4", 0.11, 0.07, 0.05, -0.42, 0.26, 0.4);
        Ball(head, "#F49BB4", 0.11, 0.07, 0.05, 0.42, 0.26, 0.4);
        // Watermelon slice cap, tilted like it was just put on.
        var cap = new Model3DGroup();
        cap.Transform = Place(1, 1, 1, 0.16, 0.86, 0.08, -14, 0, -16);
        Ball(cap, melon, 0.34, 0.2, 0.3, 0, 0, 0);
        Ball(cap, cream, 0.3, 0.17, 0.27, 0, 0.015, 0.035);
        Ball(cap, flesh, 0.26, 0.145, 0.24, 0, 0.03, 0.07);
        foreach(double[] seed in new[]{new[]{-0.12, 0.1}, new[]{0.02, 0.14}, new[]{0.13, 0.08},
                new[]{-0.05, 0.02}, new[]{0.09, -0.01}})
            Ball(cap, "#33302B", 0.024, 0.04, 0.02, seed[0], seed[1], 0.31);
        Part(cap, Cylinder(), melonDark, 0.03, 0.14, 0.03, -0.05, 0.24, -0.05, 0, 0, 24);
        head.Children.Add(cap);
        return rig;
    }

    public static Viewport3D CreateViewport(Model3DGroup scene) {
        var viewport = new Viewport3D { ClipToBounds = false };
        viewport.Camera = new PerspectiveCamera(new Point3D(0, 0.15, 4.5),
            new Vector3D(0, -0.04, -1), new Vector3D(0, 1, 0), 36);
        var lights = new Model3DGroup();
        lights.Children.Add(new AmbientLight(Color.FromRgb(150, 150, 150)));
        lights.Children.Add(new DirectionalLight(Colors.White, new Vector3D(-0.55, -0.8, -1)));
        lights.Children.Add(new DirectionalLight(Color.FromRgb(190, 220, 210),
            new Vector3D(0.8, -0.25, -0.6)));
        scene.Children.Add(lights);
        viewport.Children.Add(new ModelVisual3D { Content = scene });
        return viewport;
    }
}
