using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Media.Media3D;
using System.Windows.Shapes;
using System.Windows.Threading;

public sealed class PetWindow : Window {
    public class Slot { public string app, state, title, project; }
    public class SoloLine { public string app, state, title, dismissId; }
    public class Placement { public double anchorX, bottom; }
    public class Frame {
        public Slot[] slots;
        public SoloLine[] soloLines;
        public Placement placement;
        public string[] online;
        public bool demo, paused, solo;
        public int more, step, total, page, pages, totalRows;
        public string probe, action, magpie, character;
    }
    const int ExStyle = -20, NoActivate = 0x08000000, ToolWindow = 0x80;
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    readonly string[] names = {"米粒", "团子", "布丁", "松饼", "柚子"};
    readonly string[] scenes = {"开始工作", "待处理", "完成", "新一轮", "异常结束", "断开连接"};
    readonly Dictionary<string,string[]> status = new Dictionary<string,string[]> {
        {"question", new[]{"等待回答", "#903E0A", "#FFE4C5"}},
        {"approval", new[]{"等待授权", "#755000", "#FFEFAB"}},
        {"failed", new[]{"运行失败", "#A22837", "#FFE0E3"}},
        {"running", new[]{"运行中", "#15578A", "#DDEFFF"}},
        {"retrying", new[]{"重试中", "#15578A", "#DDEFFF"}},
        {"completed", new[]{"已完成", "#086257", "#D3F4E7"}},
        {"stopped", new[]{"已停止", "#4C5960", "#E8EEF0"}},
        {"unknown", new[]{"状态未知", "#4C5960", "#E8EEF0"}},
        {"httpOk", new[]{"请求成功", "#086257", "#D3F4E7"}},
        {"limited", new[]{"请求限流", "#903E0A", "#FFE4C5"}},
        {"interrupted", new[]{"请求中断", "#755000", "#FFEFAB"}},
        {"httpError", new[]{"请求失败", "#A22837", "#FFE0E3"}},
        {"noResult", new[]{"结果未知", "#4C5960", "#E8EEF0"}},
        {"idle", new[]{"陪伴中", "#526767", "#F5F9F7"}}
    };
    const string Ink = "#193C40", Teal = "#096D66";
    readonly Grid root = new Grid();
    readonly StackPanel cats = Row(), controls = Row(), summary = Row();
    readonly Grid soloPanel = new Grid();
    readonly StackPanel soloRows = new StackPanel();
    readonly Border soloBubble = new Border();
    readonly Border basePlate = new Border();
    readonly Border footerPlate = new Border();
    readonly Grid bar = new Grid();
    readonly Border rule = new Border();
    readonly ContextMenu petMenu = new ContextMenu();
    readonly Dictionary<string,MenuItem> menuActions = new Dictionary<string,MenuItem>();
    readonly TextBlock soloCue = Label(12,Ink);
    readonly Border soloBadge = new Border();
    readonly Polygon soloTail = new Polygon();
    readonly Image soloPicture = new Image();
    Viewport3D soloViewport;
    readonly Model3DGroup soloScene = new Model3DGroup();
    readonly Grid soloPet = new Grid {Width=82,Height=81,HorizontalAlignment=HorizontalAlignment.Center};
    readonly Dictionary<string,MenuItem> characterMenu = new Dictionary<string,MenuItem>();
    Pet3D.Rig miliRig, xiguaRig;
    string character = "mili";
    readonly TextBlock soloHeart = Label(21,"#BD254B"), soloEmpty = Label(13,Ink);
    readonly TextBlock mode = Label(12, Teal), detail = Label(12, Ink), overflow = Label(12, "#944309");
    readonly Dictionary<string,Button> buttons = new Dictionary<string,Button>();
    readonly BitmapSource[,] art = new BitmapSource[5,5];
    readonly Image[] pictures = new Image[5];
    readonly TextBlock[] hearts = new TextBlock[5], captions = new TextBlock[5], apps = new TextBlock[5];
    readonly Border[] bubbles = new Border[5];
    readonly Polygon[] tails = new Polygon[5];
    readonly Ellipse[] lights = new Ellipse[5];
    readonly TextBlock[] soloApps = new TextBlock[5], soloTitles = new TextBlock[5], soloStates = new TextBlock[5];
    readonly Ellipse[] soloLights = new Ellipse[5];
    readonly Button[] dismissButtons = new Button[5];
    readonly string[] soloLightColors = new string[5];
    readonly int[] affection = new int[5];
    readonly DispatcherTimer motion = new DispatcherTimer();
    readonly string evidence;
    readonly StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) {AutoFlush=true};
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    Frame frame;
    IntPtr handle;
    int tick, pressed = -1;
    bool dragging, collapsed;
    Point start, origin;

    static Brush Paint(string color) {
        SolidColorBrush brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
        brush.Freeze();
        return brush;
    }
    static StackPanel Row() { return new StackPanel {Orientation=Orientation.Horizontal, VerticalAlignment=VerticalAlignment.Center}; }
    static TextBlock Label(double size, string color) {
        return new TextBlock {FontSize=size, Foreground=Paint(color), VerticalAlignment=VerticalAlignment.Center,
            FontWeight=FontWeights.SemiBold, TextAlignment=TextAlignment.Center};
    }
    static void Attach(Grid panel, UIElement element, int row) { Grid.SetRow(element,row); panel.Children.Add(element); }
    static void Rows(Grid panel, params int[] heights) {
        foreach(int h in heights) panel.RowDefinitions.Add(new RowDefinition {Height=new GridLength(h)});
    }
    void Tool(string action, string icon, string hint) {
        var button = new Button {Width=30, Height=30, Content=icon, FontFamily=new FontFamily("Segoe MDL2 Assets"),
            Foreground=Paint(Ink), FontSize=14, Cursor=Cursors.Hand, BorderThickness=new Thickness(0),
            Background=Brushes.Transparent, Focusable=false, ToolTip=hint, Padding=new Thickness(0)};
        button.Click += delegate { Command(action); };
        buttons.Add(action,button);
        controls.Children.Add(button);
    }
    void Command(string action) {
        if(action=="exit")Close();
        else if(action=="toggleList"&&frame!=null&&frame.solo){
            collapsed=!collapsed;
            ShowFrame(frame,true);
        }
        else if(action=="resetPosition"){
            Position(SystemParameters.WorkArea.Right-Width-16,SystemParameters.WorkArea.Bottom-Height-16);
            SendPosition();
        }
        else {
            if(frame!=null&&frame.solo&&action=="less")action="previous";
            else if(frame!=null&&frame.solo&&action=="more")action="forward";
            Send(new {action=action});
        }
    }
    void MenuAction(string action,string title){
        var item=new MenuItem {Header=title};
        item.Click+=delegate {petMenu.IsOpen=false;Command(action);};
        menuActions.Add(action,item);petMenu.Items.Add(item);
    }
    string CharacterName(){
        return character=="xigua"?"西瓜":"米粒";
    }
    void SetCharacter(string next,bool notify){
        if(next!="mili"&&next!="xigua"&&next!="mili-2d")return;
        character=next;
        ApplyCharacter();
        if(notify)Send(new {action="character",character=character});
        Animate();
    }
    void ApplyCharacter(){
        bool threeD=character!="mili-2d";
        if(soloViewport!=null)soloViewport.Visibility=threeD?Visibility.Visible:Visibility.Collapsed;
        soloPicture.Visibility=threeD?Visibility.Collapsed:Visibility.Visible;
        soloScene.Children.Clear();
        // Lights live in the scene group; re-add them after clearing pets.
        var lights=new Model3DGroup();
        lights.Children.Add(new AmbientLight(Color.FromRgb(150,150,150)));
        lights.Children.Add(new DirectionalLight(Colors.White,new Vector3D(-0.55,-0.8,-1)));
        lights.Children.Add(new DirectionalLight(Color.FromRgb(190,220,210),new Vector3D(0.8,-0.25,-0.6)));
        soloScene.Children.Add(lights);
        if(threeD&&miliRig!=null)
            soloScene.Children.Add(character=="xigua"?xiguaRig.Root:miliRig.Root);
        soloPet.ToolTip=CharacterName()+" · 轻点摸头，按住拖动，右键切换角色";
        foreach(var entry in characterMenu)entry.Value.IsChecked=entry.Key==character;
    }
    void CharacterMenuItem(string id,string title){
        var item=new MenuItem {Header=title,IsCheckable=true};
        item.Click+=delegate {petMenu.IsOpen=false;SetCharacter(id,true);};
        characterMenu.Add(id,item);petMenu.Items.Add(item);
    }
    void OpenMenu(){
        if(frame==null)return;
        menuActions["toggleList"].Header=collapsed?"展开任务列表":"收起任务列表";
        menuActions["toggleList"].Visibility=frame.solo?Visibility.Visible:Visibility.Collapsed;
        foreach(var entry in characterMenu)
            entry.Value.Visibility=frame.solo?Visibility.Visible:Visibility.Collapsed;
        menuActions["previous"].IsEnabled=frame.solo&&frame.page>0;
        menuActions["forward"].IsEnabled=frame.solo&&frame.page+1<frame.pages;
        petMenu.PlacementTarget=this;
        petMenu.Placement=System.Windows.Controls.Primitives.PlacementMode.MousePoint;
        petMenu.IsOpen=true;
    }
    void SendPosition(){Send(new {action="position",anchorX=Left+Width/2,bottom=Top+Height});}
    void AddCat(int i) {
        Grid column = new Grid {Width=120, Cursor=Cursors.Hand, Background=Brushes.Transparent};
        Rows(column,32,98,26);
        StackPanel state = Row();
        lights[i] = new Ellipse {Width=7,Height=7,Margin=new Thickness(0,1,6,0)};
        captions[i] = Label(13,Ink);
        state.Children.Add(lights[i]); state.Children.Add(captions[i]);
        bubbles[i] = new Border {Child=state, CornerRadius=new CornerRadius(8), Padding=new Thickness(10,3,10,4),
            VerticalAlignment=VerticalAlignment.Top,HorizontalAlignment=HorizontalAlignment.Center,
            BorderBrush=Paint("#35495552"), BorderThickness=new Thickness(1)};
        tails[i] = new Polygon {Points=new PointCollection {new Point(0,0),new Point(12,0),new Point(6,6)},
            HorizontalAlignment=HorizontalAlignment.Center, VerticalAlignment=VerticalAlignment.Bottom};
        Attach(column,bubbles[i],0); Attach(column,tails[i],0);
        pictures[i] = new Image {Width=98,Height=98};
        RenderOptions.SetBitmapScalingMode(pictures[i],i==2 ? BitmapScalingMode.NearestNeighbor : BitmapScalingMode.HighQuality);
        Attach(column,pictures[i],1);
        hearts[i] = Label(21,"#BD254B"); hearts[i].Text="♥";
        hearts[i].HorizontalAlignment=HorizontalAlignment.Right; hearts[i].VerticalAlignment=VerticalAlignment.Top;
        hearts[i].Margin=new Thickness(0,0,6,0); hearts[i].Visibility=Visibility.Hidden;
        Attach(column,hearts[i],1);
        StackPanel name = Row(); name.HorizontalAlignment=HorizontalAlignment.Center;
        TextBlock title=Label(13,Ink); title.Text=names[i]; name.Children.Add(title);
        apps[i]=Label(11,Teal); apps[i].Margin=new Thickness(6,1,0,0); name.Children.Add(apps[i]);
        Attach(column,name,2);
        column.MouseLeftButtonDown += delegate(object sender,MouseButtonEventArgs e){Press(e,i);};
        ToolTipService.SetInitialShowDelay(column,300);
        ToolTipService.SetShowDuration(column,30000);
        cats.Children.Add(column);
    }
    void AddSoloPanel() {
        Rows(soloPanel,130,7,81);
        soloPanel.Visibility=Visibility.Collapsed;
        soloBubble.HorizontalAlignment=HorizontalAlignment.Center;
        soloBubble.VerticalAlignment=VerticalAlignment.Top;soloBubble.Padding=new Thickness(10,7,10,7);
        soloBubble.CornerRadius=new CornerRadius(12);soloBubble.Background=Paint("#F7F9F7");
        soloBubble.BorderBrush=Paint("#ABC6BE");soloBubble.BorderThickness=new Thickness(1);
        soloRows.Orientation=Orientation.Vertical;
        for(int i=0;i<5;i++){
            Grid row=new Grid {Height=21};
            ToolTipService.SetInitialShowDelay(row,300);ToolTipService.SetShowDuration(row,30000);
            row.ColumnDefinitions.Add(new ColumnDefinition {Width=GridLength.Auto});
            row.ColumnDefinitions.Add(new ColumnDefinition {Width=new GridLength(1,GridUnitType.Star)});
            row.ColumnDefinitions.Add(new ColumnDefinition {Width=GridLength.Auto});
            soloApps[i]=Label(12,Teal);soloApps[i].TextAlignment=TextAlignment.Left;
            soloApps[i].Margin=new Thickness(0,0,12,0);
            soloTitles[i]=Label(12,Ink);soloTitles[i].TextAlignment=TextAlignment.Left;
            soloTitles[i].TextTrimming=TextTrimming.CharacterEllipsis;
            StackPanel state=Row();state.HorizontalAlignment=HorizontalAlignment.Right;state.Margin=new Thickness(12,0,0,0);
            soloLights[i]=new Ellipse {Width=8,Height=8,Margin=new Thickness(0,0,6,0),VerticalAlignment=VerticalAlignment.Center};
            soloStates[i]=Label(12,Ink);soloStates[i].TextAlignment=TextAlignment.Left;
            state.Children.Add(soloLights[i]);state.Children.Add(soloStates[i]);
            var dismiss=new Button {Content="×",Width=20,Height=20,Margin=new Thickness(4,0,0,0),
                Foreground=Paint("#526C68"),FontSize=14,Cursor=Cursors.Hand,BorderThickness=new Thickness(0),
                Background=Brushes.Transparent,Focusable=false,Padding=new Thickness(0),
                ToolTip="从桌宠移除本轮状态，保留原会话"};
            dismiss.Click+=delegate {Send(new {action="dismiss",dismissId=dismiss.Tag});};
            dismissButtons[i]=dismiss;state.Children.Add(dismiss);
            Grid.SetColumn(soloTitles[i],1);Grid.SetColumn(state,2);
            row.Children.Add(soloApps[i]);row.Children.Add(soloTitles[i]);row.Children.Add(state);
            soloRows.Children.Add(row);
        }
        soloEmpty.Text="暂无任务记录";soloEmpty.Visibility=Visibility.Collapsed;
        Grid content=new Grid();content.Children.Add(soloRows);content.Children.Add(soloEmpty);
        soloBubble.Child=content;Attach(soloPanel,soloBubble,0);
        soloTail.Points=new PointCollection {new Point(0,0),new Point(14,0),new Point(7,7)};
        soloTail.Fill=Paint("#F7F9F7");soloTail.HorizontalAlignment=HorizontalAlignment.Center;
        soloTail.VerticalAlignment=VerticalAlignment.Top;Attach(soloPanel,soloTail,1);
        soloPicture.Width=82;soloPicture.Height=81;
        RenderOptions.SetBitmapScalingMode(soloPicture,BitmapScalingMode.HighQuality);
        soloHeart.Text="♥";soloHeart.HorizontalAlignment=HorizontalAlignment.Right;
        soloHeart.VerticalAlignment=VerticalAlignment.Top;soloHeart.Visibility=Visibility.Hidden;
        // Transparent hit layer keeps drag/pet working over the 3D viewport,
        // whose empty pixels do not hit-test on their own.
        var petHit=new Border {Background=Brushes.Transparent};
        petHit.MouseLeftButtonDown += delegate(object sender,MouseButtonEventArgs e){Press(e,0);};
        soloPet.Children.Add(petHit);
        miliRig=Pet3D.BuildMili();xiguaRig=Pet3D.BuildXigua();
        soloViewport=Pet3D.CreateViewport(soloScene);
        soloViewport.Width=82;soloViewport.Height=81;soloViewport.IsHitTestVisible=false;
        soloPet.Children.Add(soloViewport);
        soloPet.Children.Add(soloPicture);soloPet.Children.Add(soloHeart);
        soloBadge.Child=soloCue;soloBadge.Width=20;soloBadge.Height=20;
        soloBadge.CornerRadius=new CornerRadius(10);soloBadge.HorizontalAlignment=HorizontalAlignment.Right;
        soloBadge.VerticalAlignment=VerticalAlignment.Top;soloBadge.Margin=new Thickness(0,5,0,0);
        soloBadge.IsHitTestVisible=false;soloPet.Children.Add(soloBadge);
        soloPicture.MouseLeftButtonDown += delegate(object sender,MouseButtonEventArgs e){Press(e,0);};
        soloPet.ToolTip="米粒 · 轻点摸头，按住拖动，右键切换角色";
        Attach(soloPanel,soloPet,2);
        ApplyCharacter();
    }

    PetWindow(string sheet,string folder) {
        evidence=folder;
        Title="喜鹊桌宠"; WindowStyle=WindowStyle.None; ResizeMode=ResizeMode.NoResize;
        AllowsTransparency=true; Background=Brushes.Transparent; Topmost=true;
        ShowInTaskbar=false; ShowActivated=false; Focusable=false; UseLayoutRounding=true;
        FontFamily=new FontFamily("Microsoft YaHei UI");
        WindowStartupLocation=WindowStartupLocation.Manual;
        if(!String.IsNullOrEmpty(evidence)) Opacity=0;
        BitmapFrame atlas=BitmapFrame.Create(new Uri(sheet),BitmapCreateOptions.None,BitmapCacheOption.OnLoad);
        for(int i=0;i<5;i++)for(int pose=0;pose<5;pose++) {
            var tile = new CroppedBitmap(atlas,new Int32Rect(i*200,pose*200,200,200));
            tile.Freeze(); art[i,pose]=tile;
        }
        Content=root; Height=194; Width=616;
        Rows(root,156,38);
        basePlate.Height=67;basePlate.Background=Paint("#F7F9F7");basePlate.CornerRadius=new CornerRadius(14);
        basePlate.BorderBrush=Paint("#ABC6BE");basePlate.BorderThickness=new Thickness(1);basePlate.VerticalAlignment=VerticalAlignment.Bottom;
        Grid.SetRowSpan(basePlate,2); Attach(root,basePlate,0);
        cats.HorizontalAlignment=HorizontalAlignment.Center;
        for(int i=0;i<5;i++)AddCat(i);
        Attach(root,cats,0);
        AddSoloPanel();Attach(root,soloPanel,0);
        bar.Margin=new Thickness(10,0,6,2);bar.Background=Brushes.Transparent;
        rule.Background=Paint("#D4E4DE");rule.Height=1;rule.VerticalAlignment=VerticalAlignment.Top;
        bar.Children.Add(rule);
        summary.HorizontalAlignment=HorizontalAlignment.Left; summary.Cursor=Cursors.SizeAll;
        mode.Margin=new Thickness(3,0,9,0); overflow.Margin=new Thickness(8,0,0,0);
        summary.Children.Add(mode);summary.Children.Add(detail);summary.Children.Add(overflow);
        controls.HorizontalAlignment=HorizontalAlignment.Right;
        Tool("pause","\uE769","暂停演示"); Tool("next","\uE893","下一个场景");
        Tool("less","\uE738","减少一只猫"); Tool("more","\uE710","增加一只猫");
        Tool("toggleList","\uE70E","收起任务列表，也可双击猫咪");
        Tool("exit","\uE8BB","退出桌宠并关闭本机监视器");
        bar.Children.Add(summary);bar.Children.Add(controls);
        footerPlate.Child=bar;Attach(root,footerPlate,1);
        bar.MouseLeftButtonDown += delegate(object sender,MouseButtonEventArgs e){Press(e,-1);};
        MouseMove += Drag; MouseLeftButtonUp += Release;
        LostMouseCapture += delegate {pressed=-1;dragging=false;};
        MenuAction("toggleList","收起任务列表");
        MenuAction("previous","上一页");MenuAction("forward","下一页");
        MenuAction("resetPosition","回到右下角");
        petMenu.Items.Add(new Separator());
        CharacterMenuItem("mili","角色：米粒（3D 橘猫）");
        CharacterMenuItem("xigua","角色：西瓜（3D 小狗）");
        CharacterMenuItem("mili-2d","角色：米粒（经典 2D）");
        petMenu.Items.Add(new Separator());MenuAction("exit","退出桌宠");
        ApplyCharacter();
        if(!String.IsNullOrEmpty(evidence))petMenu.Opacity=0;
        MouseRightButtonUp += delegate(object sender,MouseButtonEventArgs e){OpenMenu();e.Handled=true;};
        SourceInitialized += delegate {
            handle = new WindowInteropHelper(this).Handle;
            SetWindowLong(handle,ExStyle,GetWindowLong(handle,ExStyle)|NoActivate|ToolWindow);
            HwndSource.FromHwnd(handle).AddHook(PreventActivation);
        };
        motion.Interval=TimeSpan.FromMilliseconds(50);
        motion.Tick += delegate {tick++;Animate();};
        Loaded += delegate {
            motion.Start();
            Send(new {action="ready"});
            new Thread(ReadFrames) {IsBackground=true}.Start();
        };
        Closed += delegate {motion.Stop(); Dispatcher.BeginInvokeShutdown(DispatcherPriority.Background);};
    }
    IntPtr PreventActivation(IntPtr hwnd,int message,IntPtr wp,IntPtr lp,ref bool handled) {
        if(message==0x21) {handled=true;return new IntPtr(3);} // WM_MOUSEACTIVATE: keep keyboard focus elsewhere.
        return IntPtr.Zero;
    }
    void Position(double x,double y) {
        Rect area=SystemParameters.WorkArea;
        Left=Math.Max(area.Left,Math.Min(x,area.Right-Width));
        Top=Math.Max(area.Top,Math.Min(y,area.Bottom-Height));
    }
    void Press(MouseButtonEventArgs e,int index) {
        if(e.ClickCount==2&&frame!=null&&frame.solo&&index>=0){Command("toggleList");e.Handled=true;return;}
        start=PointToScreen(e.GetPosition(this));origin=new Point(Left,Top);
        pressed=index;dragging=false;CaptureMouse();e.Handled=true;
    }
    void Drag(object sender,MouseEventArgs e) {
        if(!IsMouseCaptured||e.LeftButton!=MouseButtonState.Pressed)return;
        Vector delta=PointToScreen(e.GetPosition(this))-start;
        delta=PresentationSource.FromVisual(this).CompositionTarget.TransformFromDevice.Transform(delta);
        if(!dragging&&delta.Length<4)return;
        dragging=true;Position(origin.X+delta.X,origin.Y+delta.Y);
    }
    void Release(object sender,MouseButtonEventArgs e) {
        if(!IsMouseCaptured)return;
        if(!dragging&&pressed>=0)Pet(pressed);
        if(dragging)SendPosition();
        ReleaseMouseCapture();
    }
    void Pet(int index) {affection[index]=21; Animate();}
    // State-driven 3D pose: working bounces and paddles, waiting tilts the
    // head, failure droops, completion and petting hop. 西瓜 wags faster.
    void Animate3D(string state,bool happy) {
        Pet3D.Rig rig=character=="xigua"?xiguaRig:miliRig;
        if(rig==null)return;
        double time=tick*0.05;
        bool working=state=="running"||state=="retrying";
        bool waiting=state=="question"||state=="approval";
        bool done=state=="completed"||state=="httpOk";
        bool down=state=="failed"||state=="httpError"||state=="stopped"||state=="unknown";
        bool shaky=state=="limited"||state=="interrupted";
        double speed=working?7.0:happy||done?5.0:2.0;
        double bounce=working?Math.Abs(Math.Sin(time*speed))*0.09:
            happy||done?Math.Abs(Math.Sin(time*speed))*0.16:
            down?0:Math.Sin(time*speed)*0.025;
        rig.Lift.OffsetY=bounce-(down?0.05:0);
        rig.Lift.OffsetX=shaky?Math.Sin(time*26)*0.025:0;
        rig.Yaw.Angle=Math.Sin(time*(working?3.2:1.1))*(working?14:8);
        rig.Pitch.Angle=down?9:happy||done?-5:Math.Sin(time*1.7)*2;
        rig.HeadTilt.Angle=waiting?13:down?-4:Math.Sin(time*0.9)*3.5;
        rig.HeadTurn.Angle=waiting?Math.Sin(time*1.4)*16:Math.Sin(time*0.6)*7;
        double wagSpeed=character=="xigua"?(working||happy||done?13:6):(working||happy?8:3.5);
        rig.TailWag.Angle=Math.Sin(time*wagSpeed)*(character=="xigua"?30:18);
        double flop=down?16:happy||done?-10:Math.Sin(time*speed)*5;
        rig.EarLeftFlop.Angle=flop+(tick%140<4?-14:0);
        rig.EarRightFlop.Angle=-flop;
        double paddle=working?Math.Sin(time*speed)*26:happy||done?-32:0;
        rig.PawLeftSwing.Angle=paddle;
        rig.PawRightSwing.Angle=working?-paddle:paddle;
        bool blink=tick%96<4&&!happy;
        rig.EyeLeftBlink.ScaleY=rig.EyeRightBlink.ScaleY=blink?0.12:1;
    }
    void Animate() {
        if(frame==null)return;
        for(int i=0;i<frame.slots.Length;i++) {
            Slot slot=frame.slots[i]; int phase=(tick/3+7*i)%32;
            bool walking=slot!=null&&(slot.state=="running"||slot.state=="retrying");
            bool rest=slot==null||slot.state=="stopped"||slot.state=="unknown";
            bool happy=affection[i]>0;
            int pose=happy?1:walking?2+phase%2:phase==0?1:rest&&phase>12?4:0;
            if(frame.solo){
                string state=slot==null?"idle":slot.state;
                pose=happy?1:state=="completed"||state=="httpOk"?1:
                    state=="failed"||state=="httpError"||state=="stopped"?4:
                    walking?2+(phase<5?1:0):rest&&phase>12?4:phase<2?1:0;
                soloPicture.Source=art[0,pose];soloHeart.Visibility=happy?Visibility.Visible:Visibility.Hidden;
                soloCue.Text=state=="question"||state=="approval"?"?":state=="failed"||state=="httpError"?"!":
                    state=="completed"||state=="httpOk"?"✓":walking?"…":"";
                soloBadge.Visibility=soloCue.Text.Length>0&&!happy?Visibility.Visible:Visibility.Hidden;
                string[] palette=status.ContainsKey(state)?status[state]:status["unknown"];
                soloBadge.Background=Paint(palette[2]);soloCue.Foreground=Paint(palette[1]);
                soloPicture.RenderTransform=new TranslateTransform(0,walking?Math.Sin(phase*Math.PI/16)*0.8:0);
                if(character!="mili-2d")Animate3D(state,happy);
            }
            else {pictures[i].Source=art[i,pose];hearts[i].Visibility=happy?Visibility.Visible:Visibility.Hidden;}
            if(happy&&tick%3==0)affection[i]--;
        }
    }
    string SoloState(string state) {
        if(state=="completed")return "已完成";
        if(state=="failed")return "出错";
        if(state=="running"||state=="retrying")return "进行中";
        return status.ContainsKey(state)?status[state][0]:"状态未知";
    }
    string SoloLight(string state) {
        if(state=="completed"||state=="httpOk")return "#FF169865";
        if(state=="failed"||state=="httpError")return "#FFD64853";
        if(state=="running"||state=="retrying"||state=="question"||state=="limited"||state=="interrupted")return "#FFF28A26";
        if(state=="approval")return "#FFFFBF43";
        return "#FF88949B";
    }
    string SoloApp(string app) {
        if(app=="pi")return "PI";if(app=="codex")return "Codex";
        if(app=="claude")return "Claude";if(app=="dsh")return "DSH";
        if(app=="opencode")return "OpenCode";if(app=="openclaw")return "OpenClaw";
        return "客户端";
    }
    void ShowSoloLines() {
        SoloLine[] lines=frame.soloLines??new SoloLine[0];
        soloRows.Visibility=lines.Length==0?Visibility.Collapsed:Visibility.Visible;
        soloEmpty.Visibility=lines.Length==0?Visibility.Visible:Visibility.Collapsed;
        soloEmpty.Text=frame.magpie!=null&&frame.magpie.StartsWith("读取失败",StringComparison.Ordinal)?
            "读取失败 · 自动重试":frame.magpie!=null&&frame.magpie.StartsWith("读取中",StringComparison.Ordinal)?
            "正在读取喜鹊…":"暂无任务记录";
        for(int i=0;i<5;i++){
            Grid row=(Grid)soloRows.Children[i];bool visible=i<lines.Length;
            row.Visibility=visible?Visibility.Visible:Visibility.Collapsed;
            Button dismiss=dismissButtons[i];
            string token=visible?lines[i].dismissId:null;
            if(dismiss.IsMouseCaptured&&(string)dismiss.Tag!=token)dismiss.ReleaseMouseCapture();
            dismiss.Tag=token;
            dismiss.Visibility=String.IsNullOrEmpty(token)?Visibility.Collapsed:Visibility.Visible;
            if(!visible)continue;
            SoloLine line=lines[i];string state=line.state??"unknown";
            soloApps[i].Text=SoloApp(line.app);
            soloTitles[i].Text=String.IsNullOrEmpty(line.title)?"会话":line.title;
            soloStates[i].Text=SoloState(state);soloLightColors[i]=SoloLight(state);
            soloLights[i].Fill=Paint(soloLightColors[i]);
            row.ToolTip=soloApps[i].Text+" · "+soloTitles[i].Text+" · "+soloStates[i].Text;
        }
    }
    void ShowFrame(Frame update,bool userAction=false) {
        bool first=frame==null;
        frame=update;
        if(!String.IsNullOrEmpty(update.character)&&update.character!=character)
            SetCharacter(update.character,false);
        int count=update.slots.Length;
        bool local=update.magpie!=null;
        int soloCount=(update.soloLines??new SoloLine[0]).Length;
        double width;
        if(update.solo){
            ShowSoloLines();
            double titleWidth=0,appWidth=0,stateWidth=0;
            for(int i=0;i<soloCount;i++){
                foreach(TextBlock text in new[]{soloApps[i],soloTitles[i],soloStates[i]})
                    text.Measure(new Size(Double.PositiveInfinity,Double.PositiveInfinity));
                titleWidth=Math.Max(titleWidth,soloTitles[i].DesiredSize.Width+8);
                appWidth=Math.Max(appWidth,soloApps[i].DesiredSize.Width);
                var statusRow=(StackPanel)soloStates[i].Parent;
                statusRow.Measure(new Size(Double.PositiveInfinity,Double.PositiveInfinity));
                stateWidth=Math.Max(stateWidth,statusRow.DesiredSize.Width);
            }
            for(int i=0;i<5;i++){
                Grid row=(Grid)soloRows.Children[i];
                row.ColumnDefinitions[0].Width=new GridLength(appWidth);
                row.ColumnDefinitions[2].Width=new GridLength(stateWidth);
            }
            soloEmpty.Measure(new Size(Double.PositiveInfinity,Double.PositiveInfinity));
            double screenLimit=Math.Max(1,SystemParameters.WorkArea.Width-32);
            double maximum=Math.Min(460,screenLimit),minimum=Math.Min(180,maximum);
            double requested=54+(soloCount>0?titleWidth+appWidth+stateWidth:soloEmpty.DesiredSize.Width);
            width=Math.Min(maximum,Math.Max(minimum,Math.Ceiling(requested)));
            if(collapsed)width=Math.Min(104,screenLimit);
        }else width=Math.Max(local?380:update.demo?338:310,16+120*count);
        double bubbleHeight=update.solo?Math.Max(44,soloCount*21+16):124;
        double footer=update.solo?(collapsed?0:26):38;
        double height=update.solo?(collapsed?89:bubbleHeight+114):194;
        if(first||Width!=width||Height!=height) {
            double center=first?SystemParameters.WorkArea.Right-16-width/2:Left+Width/2;
            double bottom=first?SystemParameters.WorkArea.Bottom-16:Top+Height;
            if(first&&update.placement!=null){center=update.placement.anchorX;bottom=update.placement.bottom;}
            Width=width;Height=height;root.RowDefinitions[0].Height=new GridLength(height-footer);
            root.RowDefinitions[1].Height=new GridLength(footer);
            soloPanel.RowDefinitions[0].Height=new GridLength(collapsed?0:bubbleHeight);
            soloPanel.RowDefinitions[1].Height=new GridLength(collapsed?0:7);
            soloBubble.Width=Math.Max(1,width-32);soloBubble.Height=bubbleHeight;
            Position(center-width/2,bottom-height);
        }
        basePlate.Visibility=frame.solo?Visibility.Collapsed:Visibility.Visible;
        rule.Visibility=frame.solo?Visibility.Collapsed:Visibility.Visible;
        bar.Visibility=frame.solo&&collapsed?Visibility.Collapsed:Visibility.Visible;
        footerPlate.Visibility=bar.Visibility;
        footerPlate.Width=frame.solo?Math.Min(width-16,220):Double.NaN;
        footerPlate.Height=frame.solo?24:Double.NaN;
        footerPlate.HorizontalAlignment=frame.solo?HorizontalAlignment.Center:HorizontalAlignment.Stretch;
        footerPlate.VerticalAlignment=VerticalAlignment.Center;
        footerPlate.CornerRadius=new CornerRadius(frame.solo?12:0);
        footerPlate.Background=frame.solo?Paint("#F7F9F7"):Brushes.Transparent;
        footerPlate.BorderBrush=Paint("#ABC6BE");footerPlate.BorderThickness=new Thickness(frame.solo?1:0);
        bar.Margin=frame.solo?new Thickness(6,0,4,0):new Thickness(10,0,6,2);
        soloBubble.Visibility=soloTail.Visibility=collapsed?Visibility.Collapsed:Visibility.Visible;
        cats.Visibility=frame.solo?Visibility.Collapsed:Visibility.Visible;
        soloPanel.Visibility=frame.solo?Visibility.Visible:Visibility.Collapsed;
        mode.Text=frame.solo?"单猫汇总":local ? "本地喜鹊" : frame.demo ? "演示  "+frame.step+"/"+frame.total : "实时";
        mode.ToolTip=local ? "显示喜鹊记录的最近一次请求结果。整轮任务进度请在原应用查看。" : null;
        if(frame.solo)detail.Text=frame.demo?(frame.paused?"已暂停":scenes[frame.step-1]):frame.totalRows+" 项"+
            (frame.pages>1?" · "+(frame.page+1)+"/"+frame.pages:"");
        else if(local)detail.Text=frame.magpie;
        else if(frame.demo)detail.Text=frame.paused?"已暂停":scenes[frame.step-1];
        else detail.Text="PI "+(Array.IndexOf(frame.online,"pi")<0?"未连":"在线")+
            "   DSH "+(Array.IndexOf(frame.online,"dsh")<0?"未连":"在线");
        detail.ToolTip=local ? "每次查询后间隔 15 秒刷新。读取失败时请检查喜鹊命令行是否在 PATH 中。" : null;
        overflow.Text=frame.solo?"共 "+frame.totalRows+" 项":frame.more==0?"":"另 "+frame.more+" 项";
        mode.Visibility=overflow.Visibility=frame.solo?Visibility.Collapsed:Visibility.Visible;
        detail.FontSize=frame.solo?11:12;
        if(frame.solo&&!local)detail.ToolTip="PI "+(Array.IndexOf(frame.online,"pi")<0?"未连":"在线")+
            " · DSH "+(Array.IndexOf(frame.online,"dsh")<0?"未连":"在线")+" · 右键打开菜单";
        overflow.ToolTip=local ? "未显示的会话数，按最近请求时间选取" : "未显示的会话数，优先显示等待、失败和工作中的会话";
        buttons["pause"].Visibility=frame.demo?Visibility.Visible:Visibility.Collapsed;
        buttons["next"].Visibility=frame.demo?Visibility.Visible:Visibility.Collapsed;
        buttons["pause"].Content=frame.paused?"\uE768":"\uE769";
        buttons["pause"].ToolTip=frame.paused?"继续演示":"暂停演示";
        buttons["less"].Visibility=!frame.solo||frame.pages>1?Visibility.Visible:Visibility.Collapsed;
        buttons["more"].Visibility=!frame.solo||frame.pages>1?Visibility.Visible:Visibility.Collapsed;
        buttons["less"].IsEnabled=frame.solo?frame.page>0:count>1;
        buttons["more"].IsEnabled=frame.solo?frame.page+1<frame.pages:count<5;
        buttons["less"].Content=frame.solo?"‹":"\uE738";buttons["more"].Content=frame.solo?"›":"\uE710";
        buttons["less"].FontFamily=buttons["more"].FontFamily=new FontFamily(frame.solo?"Microsoft YaHei UI":"Segoe MDL2 Assets");
        buttons["less"].ToolTip=frame.solo?"上一页":"减少一只猫";
        buttons["more"].ToolTip=frame.solo?"下一页":"增加一只猫";
        buttons["toggleList"].Visibility=frame.solo?Visibility.Visible:Visibility.Collapsed;
        buttons["exit"].Visibility=frame.solo?Visibility.Collapsed:Visibility.Visible;
        foreach(Button button in buttons.Values){button.Width=button.Height=frame.solo?24:30;}
        if(frame.solo&&!collapsed){
            double limit=Math.Min(460,Math.Max(1,SystemParameters.WorkArea.Width-32));
            for(int attempt=0;attempt<3;attempt++){
                root.UpdateLayout();
                summary.Measure(new Size(Double.PositiveInfinity,Double.PositiveInfinity));
                controls.Measure(new Size(Double.PositiveInfinity,Double.PositiveInfinity));
                double extra=summary.DesiredSize.Width+controls.DesiredSize.Width-bar.ActualWidth+8;
                if(extra<=0)break;
                double adjusted=Math.Min(limit,Width+Math.Ceiling(extra));
                if(adjusted<=Width)break;
                double center=Left+Width/2,bottom=Top+Height;
                Width=adjusted;soloBubble.Width=Math.Max(1,Width-32);
                footerPlate.Width=Math.Min(Width-16,220);
                Position(center-Width/2,bottom-Height);
            }
        }
        for(int i=0;i<5;i++) {
            FrameworkElement column=(FrameworkElement)cats.Children[i];
            column.Visibility=i<count?Visibility.Visible:Visibility.Collapsed;
            if(i>=count)continue;
            Slot slot=frame.slots[i]; string[] palette=status[slot==null?"idle":slot.state];
            apps[i].Text=slot==null?"":SoloApp(slot.app);
            apps[i].Visibility=slot==null?Visibility.Collapsed:Visibility.Visible;
            captions[i].Text=palette[0];captions[i].Foreground=lights[i].Fill=Paint(palette[1]);
            bubbles[i].Background=tails[i].Fill=Paint(palette[2]);
            string label=slot==null?names[i]+" · 暂无会话":apps[i].Text+" · "+(String.IsNullOrEmpty(slot.project)?"未指定项目":slot.project)+"\n"+
                (String.IsNullOrEmpty(slot.title)?"未命名会话":slot.title)+" · "+palette[0];
            column.ToolTip=new TextBlock {Text=label,FontFamily=FontFamily,FontSize=13,Foreground=Paint(Ink),TextWrapping=TextWrapping.Wrap,MaxWidth=310};
        }
        Animate();
        if(!userAction&&!String.IsNullOrEmpty(evidence)&&!String.IsNullOrEmpty(frame.probe))Probe();
    }
    void Send(object obj) {
        try {output.WriteLine(json.Serialize(obj));}
        catch(IOException){Close();}
    }
    void ReadFrames() {
        try {
            var reader = new StreamReader(Console.OpenStandardInput(),new UTF8Encoding(false,true));
            var decoder = new JavaScriptSerializer();
            string line;
            while((line=reader.ReadLine())!=null) {
                Frame next=decoder.Deserialize<Frame>(line);
                Dispatcher.Invoke(new Action(delegate {ShowFrame(next);}));
            }
        } catch(OperationCanceledException) {return;}
        catch(Exception ex) {Console.Error.WriteLine(ex.Message);Environment.ExitCode=1;}
        if(!Dispatcher.HasShutdownStarted)Dispatcher.BeginInvoke(new Action(Close));
    }
    void Probe() {
        if(!System.Text.RegularExpressions.Regex.IsMatch(frame.probe,"^[a-zA-Z0-9_]+$"))throw new InvalidDataException();
        if(frame.action=="pet")Pet(0);
        else if(frame.action=="characterMili")SetCharacter("mili",true);
        else if(frame.action=="characterXigua")SetCharacter("xigua",true);
        else if(frame.action=="character2d")SetCharacter("mili-2d",true);
        else if(frame.action=="dismiss1"||frame.action=="dismiss2"){
            Button dismiss=dismissButtons[frame.action=="dismiss1"?0:1];
            if(dismiss.IsVisible)dismiss.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        }
        else if(frame.action=="toggleList")Command("toggleList");
        else if(frame.action=="resetPosition")Command("resetPosition");
        else if(frame.action=="openMenu")OpenMenu();
        else if(frame.action=="menuToggleList")menuActions["toggleList"].RaiseEvent(new RoutedEventArgs(MenuItem.ClickEvent));
        else if(frame.action=="previous"&&buttons.ContainsKey("less"))buttons["less"].RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        else if(frame.action=="forward"&&buttons.ContainsKey("more"))buttons["more"].RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        else if(frame.action!=null&&frame.action!="exit"&&buttons.ContainsKey(frame.action))
            buttons[frame.action].RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        UpdateLayout();root.UpdateLayout();
        int style=GetWindowLong(handle,ExStyle);
        var bitmap=new RenderTargetBitmap((int)Width*2,(int)Height*2,192,192,PixelFormats.Pbgra32);
        bitmap.Render(root);
        var encoder=new PngBitmapEncoder(); encoder.Frames.Add(BitmapFrame.Create(bitmap));
        using(Stream stream=File.Create(System.IO.Path.Combine(evidence,frame.probe+".png")))encoder.Save(stream);
        int count=frame.slots.Length;
        int visible=frame.solo?(collapsed?0:(frame.soloLines??new SoloLine[0]).Length):count;
        var states=new string[visible]; var sources=new string[visible];
        var titles=new string[visible];var colors=new string[visible];
        bool fits=frame.solo?(collapsed||summary.DesiredSize.Width+controls.DesiredSize.Width<=bar.ActualWidth&&
                soloBubble.ActualWidth<=Width-16&&soloBubble.ActualHeight<=soloPanel.RowDefinitions[0].ActualHeight):
            summary.DesiredSize.Width+controls.DesiredSize.Width<=Width-16&&cats.DesiredSize.Width<=Width;
        for(int i=0;i<visible;i++) {
            if(frame.solo){states[i]=soloStates[i].Text;sources[i]=soloApps[i].Text;
                titles[i]=soloTitles[i].Text;colors[i]=soloLightColors[i];}
            else {states[i]=captions[i].Text;sources[i]=apps[i].Text;
                fits &= bubbles[i].DesiredSize.Width<=120 && bubbles[i].ActualHeight<=32;}
        }
        string tip=frame.solo?String.Join("\n",titles):((TextBlock)((FrameworkElement)cats.Children[0]).ToolTip).Text;
        Rect workArea=SystemParameters.WorkArea;
        var menuTitles=new List<string>();
        foreach(object item in petMenu.Items){var menu=item as MenuItem;if(menu!=null)menuTitles.Add((string)menu.Header);}
        Send(new {probe=frame.probe,handle=handle.ToInt64(),topmost=Topmost,transparent=AllowsTransparency,
            noActivate=(style&NoActivate)!=0,toolWindow=(style&ToolWindow)!=0,taskbar=ShowInTaskbar,
            states=states,apps=sources,titles=titles,lights=colors,online=frame.online,more=frame.more,
            page=frame.page,pages=frame.pages,bubbles=frame.solo?(collapsed?0:1):count,
            collapsed=collapsed,height=Height,petState=frame.slots.Length>0&&frame.slots[0]!=null?frame.slots[0].state:"idle",
            cue=soloCue.Text,menuOpen=petMenu.IsOpen,menuItems=menuTitles.ToArray(),
            left=Left,bottom=Top+Height,workAreaLeft=workArea.Left,workAreaRight=workArea.Right,
            workAreaTop=workArea.Top,workAreaBottom=workArea.Bottom,bubbleWidth=frame.solo?soloBubble.ActualWidth:0,
            bubbleHeight=frame.solo?soloBubble.ActualHeight:0,
            lessVisible=buttons["less"].Visibility==Visibility.Visible,
            moreVisible=buttons["more"].Visibility==Visibility.Visible,
            count=count,width=Width,barWidth=bar.ActualWidth,summaryWidth=summary.ActualWidth,
            controlsWidth=controls.ActualWidth,fits=fits,tip=tip,
            heart=frame.solo?soloHeart.IsVisible:hearts[0].IsVisible,emptyMessage=soloEmpty.Text,
            character=character,characterName=CharacterName(),threeD=character!="mili-2d",
            demo=frame.demo,paused=frame.paused,mode=mode.Text,detail=detail.Text});
        if(frame.action=="exit")buttons["exit"].RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    }
    public static void Run(string sheet,string evidence) {
        PetWindow window=new PetWindow(sheet,evidence);
        window.Position(SystemParameters.WorkArea.Right-window.Width-16,SystemParameters.WorkArea.Bottom-window.Height-16);
        window.Show();Dispatcher.Run();
        if(Environment.ExitCode!=0)throw new Exception("桌宠数据流中断");
    }
}
