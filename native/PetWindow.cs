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
using System.Windows.Shapes;
using System.Windows.Threading;

public sealed class PetWindow : Window {
    public class Slot { public string app, state, title, project; }
    public class SoloLine { public string app, state, title; }
    public class Frame {
        public Slot[] slots;
        public SoloLine[] soloLines;
        public string[] online;
        public bool demo, paused, solo;
        public int more, step, total, page, pages, totalRows;
        public string probe, action, magpie;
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
    readonly Polygon soloTail = new Polygon();
    readonly Image soloPicture = new Image();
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
    readonly string[] soloLightColors = new string[5];
    readonly int[] affection = new int[5];
    readonly DispatcherTimer motion = new DispatcherTimer();
    readonly string evidence;
    readonly StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) {AutoFlush=true};
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    Frame frame;
    IntPtr handle;
    int tick, pressed = -1;
    bool dragging;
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
        else {
            if(frame!=null&&frame.solo&&action=="less")action="previous";
            else if(frame!=null&&frame.solo&&action=="more")action="forward";
            Send(new {action=action});
        }
    }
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
        soloBubble.Width=648;soloBubble.Height=124;soloBubble.HorizontalAlignment=HorizontalAlignment.Center;
        soloBubble.VerticalAlignment=VerticalAlignment.Top;soloBubble.Padding=new Thickness(12,7,12,7);
        soloBubble.CornerRadius=new CornerRadius(12);soloBubble.Background=Paint("#F7F9F7");
        soloBubble.BorderBrush=Paint("#ABC6BE");soloBubble.BorderThickness=new Thickness(1);
        soloRows.Orientation=Orientation.Vertical;
        for(int i=0;i<5;i++){
            Grid row=new Grid {Height=21};
            ToolTipService.SetInitialShowDelay(row,300);ToolTipService.SetShowDuration(row,30000);
            row.ColumnDefinitions.Add(new ColumnDefinition {Width=new GridLength(70)});
            row.ColumnDefinitions.Add(new ColumnDefinition {Width=new GridLength(1,GridUnitType.Star)});
            row.ColumnDefinitions.Add(new ColumnDefinition {Width=new GridLength(112)});
            soloApps[i]=Label(12,Teal);soloApps[i].TextAlignment=TextAlignment.Left;
            soloTitles[i]=Label(12,Ink);soloTitles[i].TextAlignment=TextAlignment.Left;
            soloTitles[i].TextTrimming=TextTrimming.CharacterEllipsis;
            StackPanel state=Row();state.HorizontalAlignment=HorizontalAlignment.Right;
            soloLights[i]=new Ellipse {Width=8,Height=8,Margin=new Thickness(0,0,6,0),VerticalAlignment=VerticalAlignment.Center};
            soloStates[i]=Label(12,Ink);soloStates[i].TextAlignment=TextAlignment.Left;
            state.Children.Add(soloLights[i]);state.Children.Add(soloStates[i]);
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
        Grid pet=new Grid {Width=82,Height=81,HorizontalAlignment=HorizontalAlignment.Center};
        soloPicture.Width=82;soloPicture.Height=81;
        RenderOptions.SetBitmapScalingMode(soloPicture,BitmapScalingMode.HighQuality);
        soloHeart.Text="♥";soloHeart.HorizontalAlignment=HorizontalAlignment.Right;
        soloHeart.VerticalAlignment=VerticalAlignment.Top;soloHeart.Visibility=Visibility.Hidden;
        pet.Children.Add(soloPicture);pet.Children.Add(soloHeart);
        soloPicture.MouseLeftButtonDown += delegate(object sender,MouseButtonEventArgs e){Press(e,0);};
        Attach(soloPanel,pet,2);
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
        var basePlate = new Border {Height=67, Background=Paint("#F7F9F7"), CornerRadius=new CornerRadius(14),
            BorderBrush=Paint("#ABC6BE"), BorderThickness=new Thickness(1), VerticalAlignment=VerticalAlignment.Bottom};
        Grid.SetRowSpan(basePlate,2); Attach(root,basePlate,0);
        cats.HorizontalAlignment=HorizontalAlignment.Center;
        for(int i=0;i<5;i++)AddCat(i);
        Attach(root,cats,0);
        AddSoloPanel();Attach(root,soloPanel,0);
        Grid bar = new Grid {Margin=new Thickness(10,0,6,2),Background=Brushes.Transparent};
        var rule = new Border {Background=Paint("#D4E4DE"),Height=1,VerticalAlignment=VerticalAlignment.Top};
        bar.Children.Add(rule);
        summary.HorizontalAlignment=HorizontalAlignment.Left; summary.Cursor=Cursors.SizeAll;
        mode.Margin=new Thickness(3,0,9,0); overflow.Margin=new Thickness(8,0,0,0);
        summary.Children.Add(mode);summary.Children.Add(detail);summary.Children.Add(overflow);
        controls.HorizontalAlignment=HorizontalAlignment.Right;
        Tool("pause","\uE769","暂停演示"); Tool("next","\uE893","下一个场景");
        Tool("less","\uE738","减少一只猫"); Tool("more","\uE710","增加一只猫");
        Tool("exit","\uE8BB","退出桌宠并关闭本机监视器");
        bar.Children.Add(summary);bar.Children.Add(controls); Attach(root,bar,1);
        bar.MouseLeftButtonDown += delegate(object sender,MouseButtonEventArgs e){Press(e,-1);};
        MouseMove += Drag; MouseLeftButtonUp += Release;
        LostMouseCapture += delegate {pressed=-1;dragging=false;};
        MouseRightButtonUp += delegate {Close();};
        SourceInitialized += delegate {
            handle = new WindowInteropHelper(this).Handle;
            SetWindowLong(handle,ExStyle,GetWindowLong(handle,ExStyle)|NoActivate|ToolWindow);
            HwndSource.FromHwnd(handle).AddHook(PreventActivation);
        };
        motion.Interval=TimeSpan.FromMilliseconds(150);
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
        ReleaseMouseCapture();
    }
    void Pet(int index) {affection[index]=7; Animate();}
    void Animate() {
        if(frame==null)return;
        for(int i=0;i<frame.slots.Length;i++) {
            Slot slot=frame.slots[i]; int phase=(tick+7*i)%32;
            bool walking=slot!=null&&(slot.state=="running"||slot.state=="retrying");
            bool rest=slot==null||slot.state=="stopped"||slot.state=="unknown";
            bool happy=affection[i]>0;
            int pose=happy?1:walking?2+phase%2:phase==0?1:rest&&phase>12?4:0;
            if(frame.solo){soloPicture.Source=art[0,pose];soloHeart.Visibility=happy?Visibility.Visible:Visibility.Hidden;}
            else {pictures[i].Source=art[i,pose];hearts[i].Visibility=happy?Visibility.Visible:Visibility.Hidden;}
            if(happy)affection[i]--;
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
            if(!visible)continue;
            SoloLine line=lines[i];string state=line.state??"unknown";
            soloApps[i].Text=SoloApp(line.app);
            soloTitles[i].Text=String.IsNullOrEmpty(line.title)?"会话":line.title;
            soloStates[i].Text=SoloState(state);soloLightColors[i]=SoloLight(state);
            soloLights[i].Fill=Paint(soloLightColors[i]);
            row.ToolTip=soloApps[i].Text+" · "+soloTitles[i].Text+" · "+soloStates[i].Text;
        }
    }
    void ShowFrame(Frame update) {
        int count=update.slots.Length;
        bool local=update.magpie!=null;
        double width=update.solo?Math.Min(460,Math.Max(360,SystemParameters.WorkArea.Width-32)):
            Math.Max(local?380:update.demo?338:310,16+120*count);
        int soloCount=(update.soloLines??new SoloLine[0]).Length;
        double bubbleHeight=update.solo?Math.Max(44,soloCount*21+16):124;
        double height=update.solo?bubbleHeight+126:194;
        if(frame==null||Width!=width||Height!=height) {
            double right=frame==null?SystemParameters.WorkArea.Right-16:Left+Width;
            double bottom=frame==null?SystemParameters.WorkArea.Bottom-16:Top+Height;
            Width=width;Height=height;root.RowDefinitions[0].Height=new GridLength(height-38);
            soloPanel.RowDefinitions[0].Height=new GridLength(bubbleHeight);
            soloBubble.Width=Math.Max(328,width-32);soloBubble.Height=bubbleHeight;
            Position(right-width,bottom-height);
        }
        frame=update;
        cats.Visibility=frame.solo?Visibility.Collapsed:Visibility.Visible;
        soloPanel.Visibility=frame.solo?Visibility.Visible:Visibility.Collapsed;
        mode.Text=frame.solo?"单猫汇总":local ? "本地喜鹊" : frame.demo ? "演示  "+frame.step+"/"+frame.total : "实时";
        mode.ToolTip=local ? "显示喜鹊记录的最近一次请求结果。整轮任务进度请在原应用查看。" : null;
        if(frame.solo)detail.Text=frame.demo?(frame.paused?"已暂停":scenes[frame.step-1]):(frame.page+1)+" / "+frame.pages+" 页";
        else if(local)detail.Text=frame.magpie;
        else if(frame.demo)detail.Text=frame.paused?"已暂停":scenes[frame.step-1];
        else detail.Text="PI "+(Array.IndexOf(frame.online,"pi")<0?"未连":"在线")+
            "   DSH "+(Array.IndexOf(frame.online,"dsh")<0?"未连":"在线");
        detail.ToolTip=local ? "每次查询后间隔 15 秒刷新。读取失败时请检查喜鹊命令行是否在 PATH 中。" : null;
        overflow.Text=frame.solo?"共 "+frame.totalRows+" 项":frame.more==0?"":"另 "+frame.more+" 项";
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
        if(frame.solo)ShowSoloLines();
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
        if(!String.IsNullOrEmpty(evidence)&&!String.IsNullOrEmpty(frame.probe))Probe();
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
        int visible=frame.solo?(frame.soloLines??new SoloLine[0]).Length:count;
        var states=new string[visible]; var sources=new string[visible];
        var titles=new string[visible];var colors=new string[visible];
        bool fits=summary.DesiredSize.Width+controls.DesiredSize.Width<=Width-16 &&
            (frame.solo?soloBubble.ActualWidth<=Width-16&&soloBubble.ActualHeight<=soloPanel.RowDefinitions[0].ActualHeight:
                cats.DesiredSize.Width<=Width);
        for(int i=0;i<visible;i++) {
            if(frame.solo){states[i]=soloStates[i].Text;sources[i]=soloApps[i].Text;
                titles[i]=soloTitles[i].Text;colors[i]=soloLightColors[i];}
            else {states[i]=captions[i].Text;sources[i]=apps[i].Text;
                fits &= bubbles[i].DesiredSize.Width<=120 && bubbles[i].ActualHeight<=32;}
        }
        string tip=frame.solo?String.Join("\n",titles):((TextBlock)((FrameworkElement)cats.Children[0]).ToolTip).Text;
        Send(new {probe=frame.probe,handle=handle.ToInt64(),topmost=Topmost,transparent=AllowsTransparency,
            noActivate=(style&NoActivate)!=0,toolWindow=(style&ToolWindow)!=0,taskbar=ShowInTaskbar,
            states=states,apps=sources,titles=titles,lights=colors,online=frame.online,more=frame.more,
            page=frame.page,pages=frame.pages,bubbles=frame.solo?1:count,
            bubbleHeight=frame.solo?soloBubble.ActualHeight:0,
            lessVisible=buttons["less"].Visibility==Visibility.Visible,
            moreVisible=buttons["more"].Visibility==Visibility.Visible,
            count=count,width=Width,fits=fits,tip=tip,
            heart=frame.solo?soloHeart.IsVisible:hearts[0].IsVisible,emptyMessage=soloEmpty.Text,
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
