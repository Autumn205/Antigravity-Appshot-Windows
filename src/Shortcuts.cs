using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace AntigravityAppshot {
    internal sealed class Shortcut {
        internal const string Default="DualCtrl";
        internal readonly string Name;
        internal readonly int Modifiers, Key;
        internal string Label {get{return Name==Default?"左 Ctrl + 右 Ctrl":Name.Replace("+"," + ");}}
        internal static readonly Shortcut Dual=new Shortcut(Default,0,0);
        Shortcut(string name,int modifiers,int key){Name=name;Modifiers=modifiers;Key=key;}

        internal static Shortcut FromKeys(Keys input) {
            int key=(int)(input & Keys.KeyCode);
            int mods=((input&Keys.Control)!=0?2:0)|((input&Keys.Alt)!=0?1:0)|((input&Keys.Shift)!=0?4:0);
            bool function=key>=112 && key<=135 && key!=123; // F12 is reserved.
            bool letter=key>=65 && key<=90, digit=key>=48 && key<=57;
            if(!function && (!(letter||digit)||(mods&3)==0))return null;
            // Do not take over everyday text editing, clipboard or window commands.
            if((mods==2 && "ACVXZYSFPNOTWR".IndexOf((char)key)>=0)||
               (mods==1 && key==(int)Keys.F4)||(mods==6 && (key=='V'||key=='Z')))return null;
            string name=((mods&2)!=0?"Ctrl+":"")+((mods&1)!=0?"Alt+":"")+((mods&4)!=0?"Shift+":"")+
                (function?"F"+(key-111):((char)key).ToString());
            return new Shortcut(name,mods,key);
        }
        internal static Shortcut Parse(string value) {
            if(value==Default)return Dual;
            if(String.IsNullOrEmpty(value)||value.Length>22)return null;
            string[] parts=value.Split('+');
            Keys mods=Keys.None;
            for(int i=0;i<parts.Length-1;i++){
                if(parts[i]=="Ctrl")mods|=Keys.Control;
                else if(parts[i]=="Alt")mods|=Keys.Alt;
                else if(parts[i]=="Shift")mods|=Keys.Shift;
                else return null;
            }
            string last=parts[parts.Length-1];
            int n;
            Keys key;
            if(last.Length==1)key=(Keys)last[0];
            else if(last.StartsWith("F")&&Int32.TryParse(last.Substring(1),out n)&&n>=1&&n<=24)key=(Keys)(111+n);
            else return null;
            var result=FromKeys(mods|key);
            return result!=null&&result.Name==value?result:null;
        }
    }

    // Custom shortcuts are dispatched by Windows. No global keyboard hook, key log
    // or polling of character keys. Only DualCtrl needs left/right key state.
    internal sealed class ShortcutHost : Control {
        [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr window,int id,int modifiers,int key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window,int id);
        const int WM_HOTKEY=0x0312, MOD_NOREPEAT=0x4000;
        static readonly string EventName=@"Local\AntigravityAppshot-Settings-"+Environment.UserName;
        readonly System.Windows.Forms.Timer clock=new System.Windows.Forms.Timer{Interval=10};
        readonly string path;
        readonly Action trigger;
        readonly Action<string> changed;
        readonly Chord chord=new Chord();
        ShortcutDialog dialog;
        EventWaitHandle request;
        RegisteredWaitHandle listener;
        bool waitRelease;
        int activeId;
        internal Shortcut Current {get;private set;}
        internal bool NewAfter60s {get;private set;}
        internal string Warning {get;private set;}
        internal ShortcutHost(string file,Action onTrigger,Action<string> onChange) {
            path=file;
            trigger=onTrigger;changed=onChange;
            clock.Tick+=(s,e)=>Poll();
        }
        internal static int RequestSettings(){
            try{using(var ev=EventWaitHandle.OpenExisting(EventName))return ev.Set()?0:1;}
            catch(WaitHandleCannotBeOpenedException){return 3;}
        }
        internal void Start() {
            var handle=Handle;
            string warning=LoadShortcut();
            if(warning!=null){
                Apply(Shortcut.Dual,false);
                Warning=warning+" 当前使用左右 Ctrl。";
            }
            request=new EventWaitHandle(false,EventResetMode.AutoReset,EventName);
            listener=ThreadPool.RegisterWaitForSingleObject(request,(state,timedOut)=>{
                try{BeginInvoke(new Action(OpenSettings));}catch(InvalidOperationException){}
            },null,Timeout.Infinite,false);
        }
        internal string LoadShortcut() {
            if(!File.Exists(path))return Apply(Shortcut.Dual,false);
            try{
                var info=new FileInfo(path);
                if(info.Length>1024)throw new InvalidDataException();
                var config=new JavaScriptSerializer().Deserialize<Config>(File.ReadAllText(path,Encoding.UTF8));
                var choice=Shortcut.Parse(config.shortcut);
                if(choice!=null)return ApplyOptions(choice,false,config.newAfter60s);
            }catch(Exception){}
            return "无法读取原来的快捷键。";
        }
        sealed class Config {public string shortcut {get;set;} public bool newAfter60s {get;set;}}
        void Save(Shortcut shortcut,bool auto) {
            string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{
                var json=new JavaScriptSerializer().Serialize(new Config{shortcut=shortcut.Name,newAfter60s=auto});
                File.WriteAllText(temp,json,new UTF8Encoding(false));
                if(File.Exists(path))File.Replace(temp,path,null);
                else File.Move(temp,path);
            }finally{if(File.Exists(temp))File.Delete(temp);}
        }
        internal string Apply(Shortcut next,bool save) {
            return ApplyOptions(next,save,NewAfter60s);
        }
        internal string ApplyPanel(Shortcut next,bool auto) {
            if(dialog!=null&&!dialog.IsDisposed)return "请先关闭独立的快照设置窗口";
            return ApplyOptions(next,true,auto);
        }
        internal string ApplyOptions(Shortcut next,bool save,bool auto) {
            if(next==null)return "请先选择有效的快捷键。";
            bool same=Current!=null&&Current.Name==next.Name;
            int nextId=next==Shortcut.Dual?0:(same?activeId:(activeId==1?2:1));
            // Keep the old registration until both registration and persistence succeed.
            if(!same&&nextId!=0&&!RegisterHotKey(Handle,nextId,next.Modifiers|MOD_NOREPEAT,next.Key))
                return "快捷键已被占用或保留，请换一个";
            if(save)try{Save(next,auto);}catch(Exception){
                if(!same&&nextId!=0)UnregisterHotKey(Handle,nextId);
                return "未保存，请检查安装目录的写入权限";
            }
            if(!same&&activeId!=0)UnregisterHotKey(Handle,activeId);
            Current=next;activeId=nextId;Warning=null;NewAfter60s=auto;
            waitRelease=true;
            clock.Enabled=nextId==0;
            changed(next.Label);
            return null;
        }
        // Bind the non-modal camera panel to the verified Antigravity window.
        // Settings.cmd also works when the host is minimized.
        sealed class HostWindow : IWin32Window {
            public IntPtr Handle {get;private set;}
            internal HostWindow(IntPtr hwnd){Handle=hwnd;}
        }
        internal void OpenSettings() { OpenSettings(null,IntPtr.Zero); }
        internal void OpenSettings(bool? dark,IntPtr hostWindow) {
            if(IsDisposed||Current==null)return;
            IntPtr previous=Win.GetForegroundWindow();
            if(hostWindow!=IntPtr.Zero&&previous!=hostWindow)return;
            if(dialog==null||dialog.IsDisposed){
                dialog=dark.HasValue?new ShortcutDialog(this,dark.Value):new ShortcutDialog(this);
                dialog.FormClosed+=(s,e)=>{dialog=null;waitRelease=true;};
                if(hostWindow==IntPtr.Zero)dialog.Show();
                else dialog.Show(new HostWindow(hostWindow));
            }else if(dialog.WindowState==FormWindowState.Minimized)dialog.WindowState=FormWindowState.Normal;
            Win.Reveal(dialog.Handle,true);
            Win.Activate(dialog.Handle,previous);
        }
        void Fire(){
            if(dialog!=null&&dialog.ContainsFocus){dialog.UseCurrent();return;}
            try{trigger();}catch(InvalidOperationException){}
        }
        void Poll() {
            bool left=Win.GetAsyncKeyState(0xa2)<0,right=Win.GetAsyncKeyState(0xa3)<0;
            if(waitRelease){
                if(left||right)return;
                waitRelease=false;
            }
            bool modified=(left||right)&&(Win.GetAsyncKeyState(0x12)<0||Win.GetAsyncKeyState(0x10)<0||
                Win.GetAsyncKeyState(0x5b)<0||Win.GetAsyncKeyState(0x5c)<0);
            if(chord.Check(left,right,modified))Fire();
        }
        protected override void WndProc(ref Message m) {
            if(m.Msg==WM_HOTKEY){
                if(activeId!=0&&m.WParam.ToInt32()==activeId&&Current!=null&&
                   ((m.LParam.ToInt64()>>16)&0xffff)==Current.Key&&(m.LParam.ToInt64()&15)==Current.Modifiers)Fire();
                return;
            }
            base.WndProc(ref m);
        }
        protected override void Dispose(bool disposing) {
            if(disposing){
                if(listener!=null)listener.Unregister(null);
                if(request!=null)request.Dispose();
                clock.Dispose();
                if(activeId!=0&&IsHandleCreated)UnregisterHotKey(Handle,activeId);
                if(dialog!=null)dialog.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
