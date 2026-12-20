using System;
using System.Drawing;
using System.Windows.Forms;

namespace AntigravityAppshot {
    internal sealed partial class ShortcutDialog : Form {
        const int PageWidth=440, PageHeight=346;
        readonly ShortcutHost owner;
        readonly Button record,save,reset,cancel;
        readonly RadioButton current,after60;
        readonly Label tip,description;
        Shortcut next;
        bool recording,hasError;

        internal ShortcutDialog(ShortcutHost host):this(host,SystemDark()) {}
        internal ShortcutDialog(ShortcutHost host,bool dark) {
            owner=host;
            next=owner.Current;
            skin=new Palette(dark);
            SuspendLayout();
            Text="反重力 · 应用快照";
            AccessibleName=Text;
            Font=bodyFont;
            AutoScaleDimensions=new SizeF(96f,96f);
            AutoScaleMode=AutoScaleMode.Dpi;
            FormBorderStyle=FormBorderStyle.None;
            StartPosition=FormStartPosition.CenterScreen;
            ShowInTaskbar=false;
            ShowIcon=false;MaximizeBox=false;MinimizeBox=false;
            BackColor=skin.Page;ForeColor=skin.Ink;
            ClientSize=new Size(PageWidth,PageHeight);
            KeyPreview=true;DoubleBuffered=true;

            Caption("截图快捷键",66);
            tip=Note("tip",120,65,296,24,ContentAlignment.MiddleRight);
            record=ActionAt("record","",24,94,392,54);
            record.Click+=(s,e)=>SetRecording(!recording);
            record.Leave+=(s,e)=>{if(recording)SetRecording(false);};

            Caption("目标对话",166);
            current=Choice("current","当前对话",28);
            after60=Choice("after60","60 秒后新建",222);
            description=Note("description",24,240,392,26,ContentAlignment.MiddleLeft);
            current.CheckedChanged+=(s,e)=>UpdateTarget();
            after60.CheckedChanged+=(s,e)=>UpdateTarget();

            reset=ActionAt("reset","恢复默认",14,294,102,36);
            reset.Click+=(s,e)=>{next=Shortcut.Dual;current.Checked=true;SetRecording(false);};
            cancel=ActionAt("cancel","取消",240,294,80,36);
            cancel.DialogResult=DialogResult.Cancel;CancelButton=cancel;
            cancel.Click+=(s,e)=>Close();
            save=ActionAt("save","保存",332,294,84,36);
            save.Click+=(s,e)=>SaveChanges();
            AcceptButton=save;
            var close=ActionAt("close","关闭",392,14,34,34);
            close.Click+=(s,e)=>Close();

            if(owner.NewAfter60s)after60.Checked=true;else current.Checked=true;
            SetRecording(false);
            if(owner.Warning!=null)Message("原快捷键不可用，已改用左右 Ctrl",true);
            Deactivate+=(s,e)=>{if(recording)SetRecording(false);};
            ResumeLayout(true);
        }

        void SaveChanges() {
            if(recording)return;
            if(owner.Warning==null&&owner.Current.Name==next.Name&&owner.NewAfter60s==after60.Checked){
                Close();return;
            }
            string error=owner.ApplyOptions(next,true,after60.Checked);
            if(error==null)Close();
            else Message(error,true);
        }
        void UpdateTarget() {
            description.Text=after60.Checked?
                "空闲超过 60 秒，下次截图新建对话。有草稿时不切换。":
                "每次截图都追加到当前对话的草稿中。";
            reset.Enabled=after60.Checked||next!=Shortcut.Dual||recording;
        }
        void Message(string text,bool error){
            hasError=error;
            tip.ForeColor=error?skin.Error:skin.Muted;
            tip.Text=text;
            record.AccessibleDescription=text;
            record.Invalidate();
        }
        void SetRecording(bool enabled) {
            recording=enabled;
            save.Enabled=!recording;
            record.Text=recording?"请按下快捷键":next.Label;
            record.AccessibleName=recording?"请按下快捷键，按 Esc 取消":"修改截图快捷键，"+next.Label;
            Message(recording?"Ctrl 或 Alt 加字母、数字，也可用功能键":
                next.Name==owner.Current.Name?"":"原快捷键  "+owner.Current.Label,false);
            UpdateTarget();
        }
        void Pick(Shortcut choice){
            next=choice;
            SetRecording(false);
            // Enter now confirms the edit rather than immediately recording again.
            if(record.Focused)save.Select();
        }
        internal void UseCurrent(){
            if(recording)Pick(owner.Current);
        }
        bool Record(Keys input) {
            if(!recording)return false;
            Keys key=input&Keys.KeyCode;
            if(key==Keys.Escape){SetRecording(false);return true;}
            if(key==Keys.Tab){SetRecording(false);return false;}
            if(key==Keys.ControlKey||key==Keys.ShiftKey||key==Keys.Menu){
                if(Win.GetAsyncKeyState(0xa2)<0&&Win.GetAsyncKeyState(0xa3)<0){
                    Pick(Shortcut.Dual);
                }
                return true;
            }
            var choice=Shortcut.FromKeys(input);
            if(choice==null||Win.GetAsyncKeyState(0x5b)<0||Win.GetAsyncKeyState(0x5c)<0){
                Message("此组合不可用，可试试 Ctrl + Shift + J",true);
                return true;
            }
            Pick(choice);return true;
        }
        protected override bool ProcessCmdKey(ref Message msg,Keys keyData){
            if(Record(keyData))return true;
            if(current.Focused||after60.Focused){
                if(keyData==Keys.Left||keyData==Keys.Right||keyData==Keys.Up||keyData==Keys.Down){
                    var option=current.Checked?after60:current;
                    option.Checked=true;option.Focus();return true;
                }
            }
            return base.ProcessCmdKey(ref msg,keyData);
        }
        protected override void OnKeyDown(KeyEventArgs e){
            if(Record(e.KeyData)){e.Handled=true;e.SuppressKeyPress=true;}
            else base.OnKeyDown(e);
        }
    }
}
