// Window geometry and capture adapted from Brian Mulder's Windows AppShots (MIT).
// Only the selected HWND is rendered. Never fall back to copying the desktop.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using WindowsAppshots;

namespace AntigravityAppshot {
    internal static class Win {
        [StructLayout(LayoutKind.Sequential)] internal struct Rect {
            public int left, top, right, bottom;
            public Rectangle Area { get { return Rectangle.FromLTRB(left,top,right,bottom); } }
        }
        [DllImport("user32.dll")] internal static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a,uint b,bool attach);
        [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
        [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
        internal static bool Activate(IntPtr target,IntPtr previous) {
            if(GetForegroundWindow()==target)return true;
            if(GetForegroundWindow()!=previous||IsHungAppWindow(target))return false;
            if(IsIconic(target))ShowWindowAsync(target,9);
            if(SetForegroundWindow(target))return true;
            if(GetForegroundWindow()!=previous)return false;
            int ignored;
            uint caller=GetCurrentThreadId(), active=GetWindowThreadProcessId(previous,out ignored);
            if(active==0||active==caller||!AttachThreadInput(caller,active,true))return false;
            try{
                if(GetForegroundWindow()!=previous)return GetForegroundWindow()==target;
                BringWindowToTop(target);return SetForegroundWindow(target);
            }finally{AttachThreadInput(caller,active,false);}
        }
        [DllImport("user32.dll")] internal static extern bool ShowWindowAsync(IntPtr h,int show);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int show);
        // windowsHide may consume the first WinForms Show in a newly started
        // sidecar. Reveal only the UI the user explicitly just requested.
        internal static void Reveal(IntPtr h,bool activate) {
            if(!IsWindowVisible(h))ShowWindow(h,activate?5:8);
        }
        [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] internal static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")] internal static extern bool IsHungAppWindow(IntPtr h);
        [DllImport("user32.dll")] internal static extern bool GetWindowRect(IntPtr h,out Rect r);
        [DllImport("user32.dll")] internal static extern bool GetWindowDisplayAffinity(IntPtr h,out uint affinity);
        [DllImport("dwmapi.dll")] internal static extern int DwmGetWindowAttribute(IntPtr h,int attr,out Rect r,int size);
        [DllImport("user32.dll")] internal static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
        [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] internal static extern int GetWindowText(IntPtr h,StringBuilder text,int len);
        [DllImport("user32.dll",CharSet=CharSet.Unicode)] internal static extern int GetClassName(IntPtr h,StringBuilder text,int len);
        internal static int Pid(IntPtr h) { int p; GetWindowThreadProcessId(h,out p);return p; }
        internal static string Title(IntPtr h) {
            var t=new StringBuilder(1024); GetWindowText(h,t,t.Capacity); return t.ToString();
        }
        internal static bool Valid(IntPtr h) {
            uint affinity;
            if (h==IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h) || IsHungAppWindow(h) ||
                (GetWindowDisplayAffinity(h,out affinity) && affinity!=0)) return false;
            var name=new StringBuilder(128); GetClassName(h,name,name.Capacity);
            switch(name.ToString()) {
                case "Shell_TrayWnd": case "Progman": case "WorkerW": case "Shell_SecondaryTrayWnd":
                case "Windows.UI.Core.CoreWindow_Desktop_Background": return false;
            }
            return true;
        }
        internal static Rectangle Bounds(IntPtr h) {
            Rect r;
            if(DwmGetWindowAttribute(h,9,out r,16)!=0 || r.Area.IsEmpty) GetWindowRect(h,out r);
            return r.Area;
        }
        internal static string Png(Image b) {
            using(var s=new MemoryStream()) {
                b.Save(s,ImageFormat.Png);
                // Even a noisy 3840x2160 RGB capture fits this transport budget.
                // The single-file encoder applies the smaller attachment limit.
                if(s.Length>28*1024*1024) throw new InvalidOperationException("too-big");
                return Convert.ToBase64String(s.GetBuffer(),0,(int)s.Length);
            }
        }
        internal static Bitmap Capture(IntPtr h,int pid, out Rectangle area) {
            Rect win;
            if(!Valid(h)||Pid(h)!=pid||!GetWindowRect(h,out win)) throw new InvalidOperationException("window");
            var w=win.Area;
            area=Rectangle.Intersect(w,Bounds(h));
            if(area.Width<8||area.Height<8||(long)w.Width*w.Height>50000000) throw new InvalidOperationException("size");
            using(var raw=new Bitmap(w.Width,w.Height,PixelFormat.Format32bppRgb)) {
                using(var g=Graphics.FromImage(raw)) {
                    IntPtr dc=g.GetHdc();
                    try { if(!PrintWindow(h,dc,2))throw new InvalidOperationException("render"); }
                    finally {g.ReleaseHdc(dc);}
                }
                if(!Valid(h)||Pid(h)!=pid)throw new InvalidOperationException("window");
                var cut=area; cut.Offset(-w.Left,-w.Top);
                bool solidBlack=true;
                for(int y=cut.Top+1;y<cut.Bottom && solidBlack;y+=Math.Max(1,cut.Height/48))
                    for(int x=cut.Left+1;x<cut.Right;x+=Math.Max(1,cut.Width/48)) {
                        var c=raw.GetPixel(x,y);
                        if(c.R>4||c.G>4||c.B>4){solidBlack=false;break;}
                    }
                if(solidBlack)throw new InvalidOperationException("blank");
                return raw.Clone(cut,PixelFormat.Format24bppRgb);
            }
        }
    }

    // UI Automation providers can stall. The caller enforces an independent deadline.
    internal sealed class TextSnapshot {
        readonly CredentialRedactor redact=new CredentialRedactor();
        readonly HashSet<string> seen=new HashSet<string>(StringComparer.Ordinal);
        readonly StringBuilder body=new StringBuilder();
        readonly Stopwatch watch=Stopwatch.StartNew();
        const int Limit=96000;
        internal volatile string Result="";
        internal volatile bool Done=false;
        internal volatile bool TimedOut=false;
        bool Full {get{return body.Length>=Limit||watch.ElapsedMilliseconds>800;}}
        void Add(string s,bool credential) {
            if(String.IsNullOrWhiteSpace(s)||Full)return;
            s=s.Trim().Replace("\0","");
            if(s.Length>Limit-body.Length)s=s.Substring(0,Limit-body.Length);
            if(s.Length>0 && char.IsHighSurrogate(s[s.Length-1]))s=s.Substring(0,s.Length-1);
            s=redact.Redact(s,credential);
            if(!String.IsNullOrWhiteSpace(s)&&seen.Add(s))body.AppendLine(s);
        }
        void Read(AutomationElement a,bool useName) {
            if(a==null||Full)return;
            try {
                if(a.Current.IsPassword)return;
                var name=a.Current.Name;
                bool secret=CredentialRedactor.IsCredentialLabel(name,a.Current.AutomationId);
                if(secret)return;
                object p;
                if(a.TryGetCurrentPattern(TextPattern.Pattern,out p)){
                    Add(((TextPattern)p).DocumentRange.GetText(Math.Max(1,Limit-body.Length)),false);
                }else if(a.TryGetCurrentPattern(ValuePattern.Pattern,out p))
                    Add(((ValuePattern)p).Current.Value,false);
                if(useName&&name!=null&&name.Length<=3500)Add(name,false);
            }catch(CredentialRedactionException){throw;}catch(Exception){}
        }
        internal void Run(IntPtr h,int pid) {
            try {
                if(Win.Pid(h)!=pid)return;
                var root=AutomationElement.FromHandle(h);
                if(root==null||root.Current.IsPassword)return;
                // Fetch document ranges first, including text outside the scroll viewport.
                Read(root,false);
                var documentType=new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document);
                var docs=root.FindAll(TreeScope.Descendants,documentType);
                var className=root.Current.ClassName??"";
                if(docs.Count==0 && className.StartsWith("Chrome_",StringComparison.Ordinal)) {
                    // Chromium enables the accessibility tree lazily on the first query.
                    for(int retry=0;retry<3&&docs.Count==0&&!Full;retry++){
                        Thread.Sleep(60+retry*25);
                        docs=root.FindAll(TreeScope.Descendants,documentType);
                    }
                }
                foreach(AutomationElement doc in docs) {
                    if(Full)break;
                    if(!doc.Current.IsOffscreen){
                        Read(doc,true);
                        if(!Full && body.Length<400) {
                            var documentText=body.ToString();
                            var request=new CacheRequest();
                            request.Add(AutomationElement.NameProperty);
                            request.Add(AutomationElement.IsPasswordProperty);
                            var names=new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text);
                            using(request.Activate()){
                                foreach(AutomationElement text in doc.FindAll(TreeScope.Descendants,names)) {
                                    if(Full)break;
                                    if(!text.Cached.IsPassword && !documentText.Contains(text.Cached.Name??""))
                                        Add(text.Cached.Name,false);
                                }
                            }
                        }
                    }
                }
                Result=body.ToString().Trim();
                if(body.Length<600 && !Full) {
                    var matches=new OrCondition(
                        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit),
                        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text),
                        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ListItem),
                        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.DataItem),
                        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
                        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.TreeItem));
                    var cache=new CacheRequest();
                    cache.Add(AutomationElement.NameProperty);
                    cache.Add(AutomationElement.IsPasswordProperty);
                    cache.Add(AutomationElement.ControlTypeProperty);
                    cache.Add(AutomationElement.AutomationIdProperty);
                    cache.Add(AutomationElement.IsOffscreenProperty);
                    AutomationElementCollection nodes;
                    using(cache.Activate())nodes=root.FindAll(TreeScope.Descendants,matches);
                    int count=0;
                    foreach(AutomationElement a in nodes) {
                        if(Full||++count>1600)break;
                        try {
                            if(a.Cached.IsPassword||a.Cached.IsOffscreen)continue;
                            if(a.Cached.ControlType==ControlType.Edit)Read(a,false);
                            var name=a.Cached.Name;
                            if(!CredentialRedactor.IsCredentialLabel(name,a.Cached.AutomationId))Add(name,false);
                        }catch(CredentialRedactionException){throw;}catch(Exception){}
                    }
                }
                if(Win.Pid(h)==pid)Result=body.ToString().Trim();
                else Result="";
            }catch(CredentialRedactionException){Result="";}catch(Exception){}
            finally {TimedOut=Full;Done=true;}
        }
    }
}
