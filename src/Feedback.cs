using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Media;
using System.Windows.Forms;

namespace AntigravityAppshot {
    internal sealed class Feedback:Form {
        readonly System.Windows.Forms.Timer tick=new System.Windows.Forms.Timer { Interval=12 };
        readonly Stopwatch timer=new Stopwatch();
        readonly IntPtr window;
        static readonly SoundPlayer click=ClickSound();
        const double Tau=2*Math.PI;
        // Synthesize a tiny shutter, a rounded body and a quieter release.
        static double Pulse(double seconds,double attack,double fall) {
            return seconds<=0?0:(1-Math.Exp(-seconds/attack))*Math.Exp(-seconds/fall);
        }
        static SoundPlayer ClickSound() {
            var s=new MemoryStream();var w=new BinaryWriter(s);
            const int rate=44100, count=14553;
            w.Write(0x46464952);w.Write(36+2*count);w.Write(0x45564157);w.Write(0x20746d66);w.Write(16);
            w.Write((short)1);w.Write((short)1);w.Write(rate);w.Write(rate*2);w.Write((short)2);w.Write((short)16);
            w.Write(0x61746164);w.Write(count*2);var random=new Random(346);
            var samples=new double[count];
            double prev=0,filtered=0,peak=0;
            for(int i=0;i<count;i++){
                double t=(double)i/rate,u=t-.016,v=t-.096;
                filtered=.72*filtered+.28*(2*random.NextDouble()-1);
                double tap=(filtered-prev)*1.25+.26*Math.Sin(Tau*2040*t)+.12*Math.Sin(Tau*3150*t);
                prev=filtered;
                double tone=Tau*(277*u-.46*(1-Math.Exp(-Math.Max(0,u)/.011)));
                double x=tap*Pulse(t,.0006,.0058)
                    +Math.Sin(tone)*Pulse(u,.0035,.057)
                    +.20*Math.Sin(2*tone+.24)*Pulse(u,.008,.102)
                    +(.44*Math.Sin(Tau*151*v)+.54*tap)*Pulse(v,.0012,.016);
                samples[i]=x*Math.Min(1,(count-1-i)/1180.0);
                peak=Math.Max(peak,Math.Abs(samples[i]));
            }
            foreach(double x in samples)w.Write((short)(x*7900/peak));
            s.Position=0;
            return new SoundPlayer(s);
        }
        protected override bool ShowWithoutActivation {get{return true;}}
        protected override CreateParams CreateParams {
            get {var p=base.CreateParams;p.ExStyle|=0x08000000|0x80|0x20;return p;}
        }
        internal Feedback(Rectangle from,IntPtr captured) {
            window=captured;
            AutoScaleMode=AutoScaleMode.None;
            FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;TopMost=true;
            StartPosition=FormStartPosition.Manual;Bounds=from;
            BackColor=Color.FromArgb(243,250,255);DoubleBuffered=true;
            Opacity=.09;
            tick.Tick+=(s,e)=>Step();
        }
        internal void Play(bool sound) {
            Show();Win.Reveal(Handle,false);timer.Start();
            if(sound)try{click.Play();}catch{}
            tick.Start();
        }
        static double Ease(double t) {
            return t*t*(3-2*t);
        }
        void Step() {
            double ms=timer.Elapsed.TotalMilliseconds;
            IntPtr active=Win.GetForegroundWindow();
            if(active!=window&&active!=Host.Hwnd&&active!=IntPtr.Zero){Close();return;}
            if(ms>=145){Close();return;}
            double t=ms/145;
            Opacity=t<.25?.09+.41*Ease(t/.25):.50*(1-Ease((t-.25)/.75));
        }
        protected override void Dispose(bool disposing) {
            if(disposing)tick.Dispose();
            base.Dispose(disposing);
        }
    }
}
