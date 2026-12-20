using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using WindowsAppshots;

namespace AntigravityAppshot {
    internal sealed class Chord {
        bool held,blocked;
        internal bool Check(bool left,bool right,bool modified) {
            if(!left&&!right){held=false;blocked=false;return false;}
            if(modified)blocked=true;
            if(left&&right&&!held&&!blocked){held=true;return true;}
            return false;
        }
    }
    internal static class Host {
        internal static readonly int OurPid=Process.GetCurrentProcess().Id;
        static readonly int Session=Process.GetCurrentProcess().SessionId;
        [DllImport("iphlpapi.dll")]static extern uint GetExtendedTcpTable(IntPtr data,ref int size,bool order,int family,int tableClass,int reserved);
        // Only local listeners owned by the signed desktop installation the user selected.
        static HashSet<int> Listeners(int pid) {
            var ports=new HashSet<int>();int size=0;
            GetExtendedTcpTable(IntPtr.Zero,ref size,false,2,3,0);
            if(size<=4||size>16000000)return ports;
            var table=Marshal.AllocHGlobal(size);
            try{
                if(GetExtendedTcpTable(table,ref size,false,2,3,0)!=0)return ports;
                int n=Marshal.ReadInt32(table);
                for(int i=0;i<n;i++) {
                    int off=4+24*i;
                    if(Marshal.ReadInt32(table,off+20)==pid&&Marshal.ReadInt32(table,off+4)==0x0100007f)
                        ports.Add(Marshal.ReadByte(table,off+8)*256+Marshal.ReadByte(table,off+9));
                }
            }finally{Marshal.FreeHGlobal(table);}
            return ports;
        }
        internal static int Pid;
        internal static IntPtr Hwnd;
        internal static string[] Allowed;
        internal static void Report() {
            int count=0,pid=0;IntPtr h=IntPtr.Zero;
            foreach(var process in Process.GetProcessesByName("Antigravity"))using(process)try{
                if(process.SessionId!=Session || process.MainWindowHandle==IntPtr.Zero)continue;
                string file=process.MainModule.FileName;
                if(!Array.Exists(Allowed,x=>String.Equals(file,x,StringComparison.OrdinalIgnoreCase)))continue;
                count++;pid=process.Id;h=process.MainWindowHandle;
            }catch{}
            Pid=count==1?pid:0;Hwnd=count==1?h:IntPtr.Zero;
            Service.Write(new {kind="host",pid=Pid,ports=Pid==0?new HashSet<int>():Listeners(pid)});
        }
    }
    internal static class Service {
        static ShortcutHost ui;
        static readonly object pipe=new object();
        static readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=42000000};
        static readonly Stopwatch timer=Stopwatch.StartNew();
        static volatile bool ready;
        static int busy,readers,lastActive;
        static volatile string ticket;
        static IntPtr destination;
        static int destinationPid;
        static bool sound=true;
        internal static void Write(object obj) {
            lock(pipe){Console.WriteLine(json.Serialize(obj));Console.Out.Flush();}
        }
        static void OnUI(Action a) {
            try{ui.BeginInvoke(a);}catch(InvalidOperationException){}
        }
        static void Clear() {
            ticket=null;Interlocked.Exchange(ref busy,0);
        }
        static void Notify(string text) {
            var form=new Toast(text);form.Display();
        }
        static void Trigger() {
            var h=Win.GetForegroundWindow();
            if(!ready||Host.Pid==0||Win.Pid(Host.Hwnd)!=Host.Pid) {
                OnUI(()=>Notify("应用快照暂未连接，请检查反重力聊天窗口"));return;
            }
            // RegisterHotKey consumes the current combination before Electron
            // receives it. Let a focused in-app recorder select it again.
            if(h==Host.Hwnd){Write(new{kind="hostShortcut"});return;}
            if(Interlocked.CompareExchange(ref busy,1,0)!=0)return;
            int pid=Win.Pid(h);
            if(pid==Host.Pid||pid==Host.OurPid||!Win.Valid(h)) {
                Interlocked.Exchange(ref busy,0);
                OnUI(()=>Notify("请先切换到要截取的应用窗口"));return;
            }
            string id=Guid.NewGuid().ToString("N");
            destination=Host.Hwnd;destinationPid=Host.Pid;
            ticket=id;lastActive=(int)timer.ElapsedMilliseconds;
            Write(new{kind="begin",id=id});
            ThreadPool.QueueUserWorkItem(_=>Capture(h,pid,id));
        }
        static bool SameHost() {
            return destination!=IntPtr.Zero && destinationPid!=0 && Host.Hwnd==destination &&
                Host.Pid==destinationPid && Win.Pid(destination)==destinationPid;
        }
        // Run on the UI thread as soon as PrintWindow has finished. The signed
        // host was selected before the chord. Never let a late task reclaim focus.
        static bool ShowHost(IntPtr h,int pid,string id) {
            if(ticket!=id||!ready||!SameHost()||Win.Pid(h)!=pid||Win.GetForegroundWindow()!=h)return false;
            bool activated=Win.Activate(destination,h);
            IntPtr active=Win.GetForegroundWindow();
            if(active!=h&&active!=destination&&active!=IntPtr.Zero)return false;
            Write(new{kind="focus",id=id,native=activated||active==destination});
            return true;
        }
        static void Capture(IntPtr h,int pid,string id) {
            try {
                if(Win.GetForegroundWindow()!=h) throw new InvalidOperationException();
                var info=new TextSnapshot();
                if(Interlocked.Increment(ref readers)<=2){
                    var worker=new Thread(()=>{try{info.Run(h,pid);}finally{Interlocked.Decrement(ref readers);}});
                    worker.IsBackground=true;worker.SetApartmentState(ApartmentState.MTA);worker.Start();
                } else {Interlocked.Decrement(ref readers);info.Done=true;}
                string title=Win.Title(h);
                Rectangle area;
                using(var image=Win.Capture(h,pid,out area)) {
                    if(ticket!=id)return;
                    if(title!=Win.Title(h)||!(bool)ui.Invoke(new Func<bool>(()=>ShowHost(h,pid,id))))
                        throw new InvalidOperationException();
                    OnUI(()=>{
                        if(ticket==id)new Feedback(area,h).Play(sound);
                    });
                    // A lightweight preview travels ahead of OCR. The renderer owns
                    // the only moving thumbnail, including its final position.
                    try {
                        double k=Math.Min(1,Math.Min(440.0/image.Width,300.0/image.Height));
                        var r=Win.Bounds(destination);
                        using(var small=new Bitmap(image,Math.Max(1,(int)Math.Round(image.Width*k)),Math.Max(1,(int)Math.Round(image.Height*k)))){
                            if(ticket==id)Write(new{kind="preview",id=id,png=Win.Png(small),
                              x=(area.Left+area.Width*.5-r.Left)/Math.Max(1,r.Width),
                              y=(area.Top+area.Height*.5-r.Top)/Math.Max(1,r.Height)});
                        }
                    }catch(Exception){ /* Preview is optional; always keep the captured file. */ }
                    string app="Window",icon="";
                    var redactor=new CredentialRedactor();
                    string label=redactor.Redact(title,false);
                    using(var p=Process.GetProcessById(pid)){
                        app=p.ProcessName;
                        try{
                            string path=p.MainModule.FileName;
                            if(path.Length>2&&path[1]==':'&&new DriveInfo(Path.GetPathRoot(path)).DriveType==DriveType.Fixed)
                                using(var ico=Icon.ExtractAssociatedIcon(path))using(var b=ico.ToBitmap())icon=Win.Png(b);
                        }catch{}
                    }
                    string png=Win.Png(image);
                    bool code=String.Equals(app,"Code",StringComparison.OrdinalIgnoreCase)||String.Equals(app,"Cursor",StringComparison.OrdinalIgnoreCase);
                    string recognized="";
                    bool useOcr=code||String.Equals(app,"Weixin",StringComparison.OrdinalIgnoreCase)||String.Equals(app,"WeChat",StringComparison.OrdinalIgnoreCase);
                    if(useOcr)try{recognized=LocalText.Recognize(png,code);}catch{}
                    for(int i=0;i<85&&!info.Done;i++)Thread.Sleep(10);
                    if(ticket!=id)return;
                    var front=Win.GetForegroundWindow();
                    if(!SameHost()||Win.Pid(h)!=pid||(front!=destination&&front!=h&&front!=IntPtr.Zero)||redactor.Redact(Win.Title(h),false)!=label)
                        throw new InvalidOperationException();
                    var text=info.Result;
                    if(!String.IsNullOrWhiteSpace(recognized))text=(text+"\n\n【本机屏幕文字识别，可能有误】\n"+recognized).Trim();
                    Write(new{kind="capture",id=id,app=app,title=label,png=png,icon=icon,
                        text=text,partial=!info.Done||info.TimedOut,width=image.Width,height=image.Height});
                }
            }catch(Exception){
                if(ticket==id)Write(new{kind="failed",id=id});
            }
        }
        static void Finish(string id,string result) {
            if(ticket!=id)return;
            if(result!="1")Notify(result=="encode"?"快照打包失败或文件过大，未添加附件":"未添加快照，请检查窗口、对话和附件上限");
            Clear();
        }
        static void ReadPipe(){
            try{
                for(string line;(line=Console.ReadLine())!=null;) {
                    string[] command=line.Split(' ');
                    if(command[0]=="exit")break;
                    if(command[0]=="host"){Host.Report();continue;}
                    if(command[0]=="ready"){ready=command[1]=="1";continue;}
                    if(command[0]=="sound"){sound=command[1]=="1";continue;}
                    if(line=="wrong-window"){
                        OnUI(()=>{if(Win.GetForegroundWindow()==Host.Hwnd)Notify("请先切换到要截取的应用窗口");});
                        continue;
                    }
                    if(command[0]=="configure"&&command.Length==4){
                        Guid request;
                        if(!Guid.TryParseExact(command[1],"N",out request)||(command[3]!="0"&&command[3]!="1"))continue;
                        var choice=Shortcut.Parse(command[2]);
                        bool auto=command[3]=="1";
                        OnUI(()=>{
                            IntPtr hwnd=Host.Hwnd;
                            string error=!ready||ticket!=null||hwnd==IntPtr.Zero||Host.Pid==0||
                                Win.Pid(hwnd)!=Host.Pid||Win.GetForegroundWindow()!=hwnd?
                                "请回到反重力窗口后再保存":ui.ApplyPanel(choice,auto);
                            Write(new{kind="configured",id=request.ToString("N"),error=error});
                        });
                        continue;
                    }
                    if(line=="settings"||line=="settings dark"||line=="settings light"){
                        bool? dark=command.Length==2?(bool?)(command[1]=="dark"):null;
                        OnUI(()=>{
                            IntPtr hostWindow=Host.Hwnd;
                            if(hostWindow!=IntPtr.Zero&&Host.Pid!=0&&Win.Pid(hostWindow)==Host.Pid)
                                ui.OpenSettings(dark,hostWindow);
                        });
                        continue;
                    }
                    if(command[0]=="finish"&&command.Length==3)
                        OnUI(()=>Finish(command[1],command[2]));
                }
            }finally{OnUI(()=>Application.ExitThread());}
        }
        [STAThread]
        static int Main(string[] args) {
            if(args.Length==0)return 2;
            if(args.Length==1&&args[0]=="--settings")return ShortcutHost.RequestSettings();
            Win.SetProcessDpiAwarenessContext(new IntPtr(-4));
            Application.EnableVisualStyles();
            Host.Allowed=args;
            bool first;
            using(var mutex=new Mutex(true,@"Local\AntigravityAppshot-1-"+Environment.UserName,out first)) {
                if(!first)return 4;
                Console.OutputEncoding=new UTF8Encoding(false);
                ui=new ShortcutHost(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"hotkey.json"),
                    Trigger,label=>Write(new{kind="hotkey",label=label,name=ui.Current.Name,newAfter60s=ui.NewAfter60s}));
                ui.Start();
                if(ui.Warning!=null)Notify(ui.Warning);
                var th=new Thread(ReadPipe){IsBackground=true};th.Start();
                var health=new System.Windows.Forms.Timer{Interval=500};
                health.Tick+=(s,e)=>{if(ticket!=null&&unchecked((int)timer.ElapsedMilliseconds-lastActive)>12000) {
                    var id=ticket;Clear();Write(new{kind="expired",id=id});Notify("应用快照已超时，请重试");
                }};
                health.Start();
                try{Application.Run();}finally{health.Dispose();ui.Dispose();}
                return 0;
            }
        }
        sealed class Toast:Form {
            readonly System.Windows.Forms.Timer closeTimer=new System.Windows.Forms.Timer{Interval=2600};
            protected override bool ShowWithoutActivation {get{return true;}}
            protected override CreateParams CreateParams {get{var p=base.CreateParams;p.ExStyle|=0x08000000|0x80|0x20;return p;}}
            internal Toast(string text) {
                FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;TopMost=true;
                BackColor=Color.FromArgb(38,39,42);ForeColor=Color.White;
                AutoScaleMode=AutoScaleMode.Dpi;
                Controls.Add(new Label{Text=text,TextAlign=ContentAlignment.MiddleCenter,Dock=DockStyle.Fill,Font=new Font("Microsoft YaHei UI",10)});
                StartPosition=FormStartPosition.Manual;
                var r=Screen.FromHandle(Win.GetForegroundWindow()).WorkingArea;
                Bounds=new Rectangle(r.Left+(r.Width-375)/2,r.Bottom-95,375,44);
                closeTimer.Tick+=(s,e)=>{closeTimer.Dispose();Close();};
            }
            public void Display(){Show();Win.Reveal(Handle,false);closeTimer.Start();}
        }
    }
}
