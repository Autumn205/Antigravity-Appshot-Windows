using System;
using System.Drawing;
using System.Threading;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Windows.Forms;

class AppshotFixture {
    [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,System.Text.StringBuilder text,int limit);
    [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")]static extern bool AttachThreadInput(uint a,uint b,bool attach);
    [DllImport("kernel32.dll")]static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")]static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")]static extern bool GetWindowDisplayAffinity(IntPtr hwnd,out uint affinity);
    [DllImport("user32.dll")]static extern bool ShowWindowAsync(IntPtr hwnd,int state);
    [DllImport("user32.dll")]static extern uint GetClipboardSequenceNumber();
    [StructLayout(LayoutKind.Sequential)]
    struct Box { public int left,top,right,bottom; }
    delegate bool Enumerate(IntPtr h,IntPtr state);
    [DllImport("user32.dll")]static extern bool EnumWindows(Enumerate callback,IntPtr state);
    [DllImport("user32.dll")]static extern bool GetWindowRect(IntPtr h,out Box box);
    [DllImport("user32.dll")]static extern bool GetLayeredWindowAttributes(IntPtr h,out uint color,out byte alpha,out uint flags);
    // Read bounds and opacity only for the test helper. No screen capture.
    static void Measure(int helper) {
        var timer=Stopwatch.StartNew();
        IntPtr start=GetForegroundWindow();
        while(timer.ElapsedMilliseconds<3900){
            if(start!=IntPtr.Zero&&GetForegroundWindow()!=start){
                Console.WriteLine("focus changed at "+timer.ElapsedMilliseconds+"ms");
                start=IntPtr.Zero;
            }
            EnumWindows((h,state)=>{
                int pid;GetWindowThreadProcessId(h,out pid);
                if(pid!=helper||!IsWindowVisible(h))return true;
                uint color,flags;byte alpha;Box b;
                if(GetLayeredWindowAttributes(h,out color,out alpha,out flags)&&GetWindowRect(h,out b))
                    Console.WriteLine("frame {0} {1} {2} {3} {4} {5} {6}",h,timer.ElapsedMilliseconds,alpha,b.left,b.top,b.right-b.left,b.bottom-b.top);
                return true;
            },IntPtr.Zero);
            Thread.Sleep(7);
        }
    }
    [DllImport("user32.dll")]static extern void keybd_event(byte key,byte scan,uint flags,UIntPtr extra);
    [DllImport("user32.dll")]static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")]static extern bool SetProcessDpiAwarenessContext(IntPtr awareness);
    static void Ctrl(bool right,bool up) {
        keybd_event((byte)(right?0xA3:0xA2),0x1D,(uint)((right?1:0)|(up?2:0)),UIntPtr.Zero);
    }
    static bool Trigger(IntPtr h,string mode){
        if(IsIconic(h)){ShowWindowAsync(h,9);Thread.Sleep(260);}
        bool focused=SetForegroundWindow(h);
        if(!focused) {
            int tmp;uint th=GetCurrentThreadId(), fg=GetWindowThreadProcessId(GetForegroundWindow(),out tmp);
            bool connected=AttachThreadInput(th,fg,true);
            try{BringWindowToTop(h);focused=SetForegroundWindow(h);}
            finally{if(connected)AttachThreadInput(th,fg,false);}
            Console.WriteLine("foregroundQueue="+connected+" visible="+IsWindowVisible(h));
        }
        Thread.Sleep(375);
        int pid; GetWindowThreadProcessId(GetForegroundWindow(),out pid);
        Console.WriteLine("focusRequest="+focused+" foreground="+(pid==0?"none":Process.GetProcessById(pid).ProcessName)+" ctrl="+GetAsyncKeyState(0x11)+" shift="+GetAsyncKeyState(0x10)+" alt="+GetAsyncKeyState(0x12));
        if(h!=GetForegroundWindow()||GetAsyncKeyState(0x11)<0||GetAsyncKeyState(0x10)<0||GetAsyncKeyState(0x12)<0)return false;
        bool reverse=mode=="reverse";
        int helper;
        if(Int32.TryParse(Environment.GetEnvironmentVariable("APPTEST_FEEDBACK"),out helper))
            new Thread(()=>Measure(helper)){IsBackground=true}.Start();
        int host;
        bool measure=Int32.TryParse(Environment.GetEnvironmentVariable("APPTEST_HOST"),out host)&&host>0;
        var clock=new Stopwatch();
        try {
            Ctrl(reverse,false);Thread.Sleep(48);
            if(mode!="single"){
                clock.Start();
                Ctrl(!reverse,false);
                if(measure)new Thread(()=>{
                    while(clock.ElapsedMilliseconds<3500){
                        int current;
                        IntPtr active=GetForegroundWindow();
                        GetWindowThreadProcessId(active,out current);
                        if(current==host&&!IsIconic(active)){
                            Console.WriteLine("foregroundMs="+clock.ElapsedMilliseconds);
                            return;
                        }
                        Thread.Sleep(1);
                    }
                    Console.WriteLine("foregroundMs=timeout");
                }){IsBackground=true}.Start();
            }
            Thread.Sleep(60);
            uint affinity;GetWindowDisplayAffinity(h,out affinity);
            Console.WriteLine("keys="+GetAsyncKeyState(0xa2)+"/"+GetAsyncKeyState(0xa3)+" minimized="+IsIconic(h)+" affinity="+affinity);
            Thread.Sleep(mode=="hold"?1390:68);
        }finally{
            if(mode!="single")Ctrl(!reverse,true);
            Ctrl(reverse,true);
        }
        return true;
    }
    static int Main(string[] args) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        uint seq=GetClipboardSequenceNumber();
        if(args.Length>1) {
            // Only drive a controlled test document, never an arbitrary foreground window.
            using(var p=Process.GetProcessById(int.Parse(args[1]))) {
                IntPtr target=args.Length==3?new IntPtr(long.Parse(args[2])):p.MainWindowHandle;
                var title=new System.Text.StringBuilder(400);int id;
                GetWindowText(target,title,title.Capacity);GetWindowThreadProcessId(target,out id);
                if(!title.ToString().Contains("AG-CTRL-TEST")||id!=p.Id||target==IntPtr.Zero)return 7;
                bool ok=Trigger(target,args[0]);
                Thread.Sleep(2350);
                for(int n=0;n<40&&GetForegroundWindow()==target;n++)Thread.Sleep(100);
                Console.WriteLine("trigger="+ok+" clipboardUnchanged="+(seq==GetClipboardSequenceNumber()));
                return ok?0:5;
            }
        }
        Application.EnableVisualStyles();
        using(var f=new Form()){
            f.Text="AG-CTRL-TEST · 窗口校验";
            f.StartPosition=FormStartPosition.Manual;f.Location=new Point(74,95);
            f.ClientSize=new Size(750,430);f.BackColor=Color.FromArgb(247,249,251);
            if(Environment.GetEnvironmentVariable("APPTEST_MAXIMIZED")=="1"){
                f.WindowState=FormWindowState.Maximized;
                f.Paint+=(sender,e)=>{
                    // Exercise PNG encoding and transport with a synthetic, full-size canvas.
                    using(var brush=new SolidBrush(Color.Black)){
                        var rand=new Random(814);
                        for(int y=0;y<f.ClientSize.Height;y+=6)for(int x=0;x<f.ClientSize.Width;x+=8){
                            brush.Color=Color.FromArgb(rand.Next(40,130),rand.Next(120,185),rand.Next(140,206));
                            e.Graphics.FillRectangle(brush,x,y,8,6);
                        }
                    }
                };
            }
            var banner=new Label{Text="  Appshot    /    窗口测试",BackColor=Color.FromArgb(16,104,112),ForeColor=Color.White,Font=new Font("Microsoft YaHei UI",18),TextAlign=ContentAlignment.MiddleLeft};
            banner.SetBounds(0,0,750,78);f.Controls.Add(banner);
            var edit=new RichTextBox{Font=new Font("Consolas",13),ReadOnly=true,BorderStyle=BorderStyle.None,BackColor=Color.White};
            edit.Text="APP-SHOT-VISIBLE\n窗口文字 abc 123\n"+new string('\n',40)+"APP-SHOT-OFFSCREEN";
            edit.SetBounds(24,100,700,220);f.Controls.Add(edit);
            var password=new TextBox{UseSystemPasswordChar=true,Text="QA-HIDDEN-CONTROL",AccessibleName="Password"};
            password.SetBounds(24,360,246,36);f.Controls.Add(password);
            bool success=false;
            f.Shown+=delegate{
                var th=new Thread(()=>{
                    Thread.Sleep(440);success=Trigger(f.Handle,args.Length>0?args[0]:"hold");
                    Thread.Sleep(2100);
                    for(int n=0;n<40&&GetForegroundWindow()==f.Handle&&args.Length>0&&args[0]!="single";n++)Thread.Sleep(100);
                    Console.WriteLine("trigger="+success+" clipboardUnchanged="+(seq==GetClipboardSequenceNumber())+" switched="+(f.Handle!=GetForegroundWindow()));
                    f.BeginInvoke(new Action(()=>f.Close()));
                });th.IsBackground=true;th.Start();
            };
            Application.Run(f);
            return success?0:2;
        }
    }
}
