using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace AntigravityAppshot {
    // Keep real buttons and radio buttons for focus, keyboard and accessibility.
    internal sealed partial class ShortcutDialog {
        sealed class Palette {
            internal readonly Color Page,Ink,Muted,Line,Well,Key,Hover,Active,Accent,Primary,OnPrimary,Error;
            static Color Hex(int color){return Color.FromArgb(color|unchecked((int)0xff000000));}
            internal Palette(bool dark){
                if(SystemInformation.HighContrast){
                    Page=Well=Key=Hover=SystemColors.Window;
                    Ink=Line=Muted=Error=SystemColors.WindowText;
                    Primary=Active=SystemColors.Highlight;
                    OnPrimary=Accent=SystemColors.HighlightText;
                    return;
                }
                Page=Hex(dark?0x1a1b20:0xffffff);
                Ink=Hex(dark?0xf2f3f7:0x191b23);
                Muted=Hex(dark?0xabaebc:0x616774);
                Line=Hex(dark?0x373941:0xdfe2e8);
                Well=Hex(dark?0x111217:0xf3f5f8);
                Key=Hex(dark?0x2c2e36:0xffffff);
                Hover=Hex(dark?0x25272e:0xecf0f6);
                Active=Hex(dark?0x293851:0xddeaff);
                Accent=Hex(dark?0xa9c9ff:0x1b55ac);
                Primary=Hex(dark?0xa4c6ff:0x245ec7);
                OnPrimary=Hex(dark?0x102445:0xffffff);
                Error=Hex(dark?0xff9d98:0xb3261e);
            }
        }
        static bool SystemDark() {
            try{
                return (int)Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1)==0;
            }catch(Exception){return false;}
        }
        readonly Palette skin;
        readonly Font bodyFont=new Font("Microsoft YaHei UI",10f);
        readonly Font heading=new Font("Microsoft YaHei UI",14f,FontStyle.Bold);
        readonly Font captionFont=new Font("Microsoft YaHei UI",10f,FontStyle.Bold);
        readonly Font small=new Font("Microsoft YaHei UI",9.5f);
        readonly Font keyFont=new Font("Segoe UI Semibold",10f);
        protected override void Dispose(bool disposing) {
            base.Dispose(disposing);
            if(disposing){
                bodyFont.Dispose();heading.Dispose();captionFont.Dispose();small.Dispose();keyFont.Dispose();
            }
        }
        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr h,int key,ref int value,int size);
        protected override CreateParams CreateParams {
            get {var p=base.CreateParams;p.ClassStyle|=0x20000;return p;} // CS_DROPSHADOW
        }
        protected override void OnLoad(EventArgs e) {
            base.OnLoad(e);
            if(!TopLevel)return;
            int rounded=2,line=ColorTranslator.ToWin32(skin.Line);
            DwmSetWindowAttribute(Handle,33,ref rounded,4);
            DwmSetWindowAttribute(Handle,34,ref line,4);
            // Keep the panel on the monitor where the camera was clicked.
            Win.Rect host;
            if(Host.Hwnd!=IntPtr.Zero&&!Win.IsIconic(Host.Hwnd)&&Win.GetWindowRect(Host.Hwnd,out host)){
                var screen=Screen.FromHandle(Host.Hwnd).WorkingArea;
                int x=(host.left+host.right-Width)/2,y=(host.top+host.bottom-Height)/2;
                Location=new Point(Math.Max(screen.Left,Math.Min(screen.Right-Width,x)),
                                   Math.Max(screen.Top,Math.Min(screen.Bottom-Height,y)));
            }
        }
        protected override void WndProc(ref Message m) {
            base.WndProc(ref m);
            if(m.Msg==0x84&&m.Result==(IntPtr)1){ // Let Windows drag the empty header.
                var p=PointToClient(new Point(unchecked((int)m.LParam.ToInt64())));
                if(p.Y<D(57)&&p.X<D(388))m.Result=(IntPtr)2;
            }
        }
        int D(float value){return (int)Math.Round(value*ClientSize.Width/PageWidth);}
        Label Note(string name,int x,int y,int width,int height,ContentAlignment align){
            var label=new Label{Name=name,TextAlign=align,ForeColor=skin.Muted,Font=small,UseMnemonic=false};
            label.SetBounds(x,y,width,height);Controls.Add(label);
            return label;
        }
        void Caption(string text,int y){
            var label=Note("",24,y,94,22,ContentAlignment.MiddleLeft);
            label.ForeColor=skin.Ink;label.Font=captionFont;label.Text=text;
        }
        Button ActionAt(string name,string text,int x,int y,int w,int h) {
            var button=new ActionButton{Name=name,Text=text,Cursor=Cursors.Hand,UseMnemonic=false};
            button.SetBounds(x,y,w,h);Controls.Add(button);
            return button;
        }
        RadioButton Choice(string name,string text,int x) {
            var option=new ChoiceButton{Name=name,Text=text,Cursor=Cursors.Hand,UseMnemonic=false};
            option.AccessibleName=name=="current"?"始终添加到当前对话":"超过 60 秒未操作，下次截图新建对话";
            option.SetBounds(x,196,190,36);Controls.Add(option);
            return option;
        }
        sealed class ActionButton:Button {
            internal ActionButton(){FlatStyle=FlatStyle.Flat;DoubleBuffered=true;}
            protected override void OnPaint(PaintEventArgs e){
                ((ShortcutDialog)Parent).PaintAction(e.Graphics,this,Focused&&ShowFocusCues);
            }
        }
        sealed class ChoiceButton:RadioButton {
            internal ChoiceButton(){FlatStyle=FlatStyle.Flat;DoubleBuffered=true;}
            protected override void OnPaint(PaintEventArgs e){
                ((ShortcutDialog)Parent).PaintChoice(e.Graphics,this,Focused&&ShowFocusCues);
            }
        }

        const TextFormatFlags Flags=TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|
            TextFormatFlags.NoPrefix|TextFormatFlags.NoPadding;
        static void Write(Graphics g,string text,Font font,Color color,Rectangle rect,bool left=false){
            TextRenderer.DrawText(g,text,font,rect,color,Flags|(left?TextFormatFlags.Left:TextFormatFlags.HorizontalCenter));
        }
        static int Measure(Graphics g,string text,Font font){
            return TextRenderer.MeasureText(g,text,font,Size.Empty,Flags).Width;
        }
        void Tile(Graphics g,Rectangle rect,int radius,Color fill,Color border=default(Color)){
            float d=2*D(radius),x=rect.X+.5f,y=rect.Y+.5f,right=rect.Right-d-.5f,bottom=rect.Bottom-d-.5f;
            using(var path=new GraphicsPath()){
                path.AddArc(x,y,d,d,180,90);path.AddArc(right,y,d,d,270,90);
                path.AddArc(right,bottom,d,d,0,90);path.AddArc(x,bottom,d,d,90,90);path.CloseFigure();
                if(!fill.IsEmpty)using(var brush=new SolidBrush(fill))g.FillPath(brush,path);
                if(!border.IsEmpty)using(var pen=new Pen(border))g.DrawPath(pen,path);
            }
        }
        void Glyph(Graphics g,string icon,Color ink,int x,int y,int size){
            var state=g.Save();
            g.TranslateTransform(x,y);g.ScaleTransform(size/24f,size/24f);
            using(var pen=new Pen(ink,1.85f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
                switch(icon){
                    case "camera":
                        using(var path=new GraphicsPath()){
                            path.AddLines(new[]{new Point(4,7),new Point(7,7),new Point(9,4),new Point(15,4),new Point(17,7),new Point(20,7)});
                            path.AddArc(18,7,4,4,270,90);path.AddArc(18,16,4,4,0,90);
                            path.AddArc(2,16,4,4,90,90);path.AddArc(2,7,4,4,180,90);
                            path.CloseFigure();g.DrawPath(pen,path);
                        }
                        g.DrawEllipse(pen,8,9,8,8);break;
                    case "close":
                        g.DrawLine(pen,5,5,19,19);g.DrawLine(pen,19,5,5,19);break;
                    case "reset":
                        g.DrawArc(pen,4,4,16,16,205,300);
                        g.DrawLines(pen,new[]{new Point(4,3),new Point(4,9),new Point(10,9)});break;
                    case "record":
                        g.DrawPolygon(pen,new[]{new Point(4,15),new Point(16,3),new Point(21,8),new Point(9,20),new Point(3,21)});
                        g.DrawLine(pen,13,6,18,11);break;
                    case "current":
                        using(var path=new GraphicsPath()){
                            path.AddArc(3,4,6,6,180,90);path.AddArc(15,4,6,6,270,90);
                            path.AddArc(15,12,6,6,0,90);path.AddLine(10,18,4,21);
                            path.AddLine(4,21,4,17);path.AddLine(4,17,3,15);
                            path.CloseFigure();g.DrawPath(pen,path);
                        }
                        break;
                    case "after60":
                        g.DrawEllipse(pen,3,3,18,18);
                        g.DrawLines(pen,new[]{new Point(12,7),new Point(12,12),new Point(15,14)});break;
                }
            }
            g.Restore(state);
        }

        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            Glyph(g,"camera",skin.Primary,D(24),D(20),D(24));
            Write(g,"快照设置",heading,skin.Ink,new Rectangle(D(58),D(14),D(240),D(36)),true);
            Tile(g,new Rectangle(D(24),D(192),D(392),D(44)),11,skin.Well);
            using(var p=new Pen(skin.Line)){
                g.DrawLine(p,D(24),D(278),Width-D(24),D(278));
                if(Environment.OSVersion.Version.Build<22000)g.DrawRectangle(p,0,0,Width-1,Height-1);
            }
        }
        static bool Hover(Control c){return c.Enabled&&c.ClientRectangle.Contains(c.PointToClient(Cursor.Position));}
        void PaintChoice(Graphics g,RadioButton b,bool focus) {
            bool active=b.Checked;
            var r=b.ClientRectangle;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.Clear(skin.Well);
            Color text=active?skin.Accent:skin.Muted;
            Tile(g,r,8,active?skin.Active:Hover(b)?skin.Hover:skin.Well,focus?skin.Primary:Color.Empty);
            var font=active?captionFont:bodyFont;
            int tw=Measure(g,b.Text,font),x=(b.Width-tw-D(25))/2;
            Glyph(g,b.Name,text,x,(b.Height-D(18))/2,D(18));
            Write(g,b.Text,font,text,new Rectangle(x+D(25),0,tw+D(2),r.Height),true);
        }
        void PaintAction(Graphics g,Button b,bool focus){
            var r=b.ClientRectangle;
            bool hover=Hover(b),pressed=hover&&b.Capture;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.Clear(skin.Page);
            if(b==record){
                var line=hasError?skin.Error:recording||focus?skin.Primary:hover?skin.Muted:skin.Line;
                Tile(g,r,11,recording?skin.Active:skin.Well,line);
                if(recording){
                    Write(g,b.Text,bodyFont,skin.Accent,new Rectangle(D(16),0,D(210),b.Height),true);
                    Write(g,"Esc 取消",small,skin.Accent,new Rectangle(b.Width-D(86),0,D(84),b.Height));
                }else{
                    PaintKeys(g,b);
                    var edit=hover?skin.Ink:skin.Muted;
                    Glyph(g,"record",edit,b.Width-D(66),D(18),D(17));
                    Write(g,"修改",small,edit,new Rectangle(b.Width-D(43),0,D(40),b.Height),true);
                }
                return;
            }
            var bg=pressed&&!SystemInformation.HighContrast?skin.Active:hover?skin.Hover:skin.Page;
            var fg=b==cancel?skin.Ink:skin.Muted;
            if(b==save){
                fg=b.Enabled?skin.OnPrimary:skin.Muted;
                bg=!b.Enabled?skin.Well:SystemInformation.HighContrast?skin.Primary:pressed?ControlPaint.Dark(skin.Primary,.1f):
                    hover?ControlPaint.Light(skin.Primary,.15f):skin.Primary;
            }
            Tile(g,r,9,bg,focus?skin.Ink:Color.Empty);
            if(b==reset){
                if(!b.Enabled)fg=SystemInformation.HighContrast?skin.Muted:Color.FromArgb(
                    (skin.Muted.R*2+skin.Page.R)/3,(skin.Muted.G*2+skin.Page.G)/3,(skin.Muted.B*2+skin.Page.B)/3);
                Glyph(g,"reset",fg,D(10),D(10),D(16));
                Write(g,b.Text,small,fg,new Rectangle(D(32),0,D(70),r.Height),true);
            }else if(b.Name=="close"){
                Glyph(g,"close",hover?skin.Ink:fg,D(7),D(7),D(20));
            }else Write(g,b.Text,b==save?captionFont:bodyFont,fg,r);
        }
        void PaintKeys(Graphics g,Button b) {
            int x=D(14);
            foreach(string token in next.Name==Shortcut.Default?new[]{"左 Ctrl","右 Ctrl"}:next.Name.Split('+')){
                if(x>D(14)){
                    Write(g,"+",bodyFont,skin.Muted,new Rectangle(x,0,D(23),b.Height));
                    x+=D(23);
                }
                var font=next.Name==Shortcut.Default?bodyFont:keyFont;
                int width=Math.Max(D(30),Measure(g,token,font)+D(20));
                var cap=new Rectangle(x,(b.Height-D(29))/2,width,D(29));
                Tile(g,cap,6,skin.Key,skin.Line);
                Write(g,token,font,skin.Ink,cap);
                x+=width;
            }
        }
    }
}
