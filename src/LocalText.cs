using System;
using System.Text;
using Windows.Globalization;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;
using WindowsAppshots;

namespace AntigravityAppshot {
    // Runs in the same user session. Never persists a bitmap or contacts an OCR service.
    internal static class LocalText {
        static T Wait<T>(IAsyncOperation<T> op) {
            var clock=System.Diagnostics.Stopwatch.StartNew();
            while(op.Status==AsyncStatus.Started) {
                if(clock.ElapsedMilliseconds>1350){op.Cancel();throw new TimeoutException();}
                System.Threading.Thread.Sleep(8);
            }
            return op.GetResults();
        }
        internal static string Recognize(string png,bool isCode) {
            var engine=OcrEngine.TryCreateFromLanguage(new Language(isCode?"en-US":"zh-Hans-CN"))
                ??OcrEngine.TryCreateFromUserProfileLanguages();
            if(engine==null)return "";
            using(var stream=new InMemoryRandomAccessStream()) {
                using(var w=new DataWriter(stream)){
                    w.WriteBytes(Convert.FromBase64String(png));
                    Wait<uint>(w.StoreAsync());
                    w.DetachStream();
                }
                stream.Seek(0);
                var decoder=Wait(BitmapDecoder.CreateAsync(stream));
                double ratio=Math.Min(2.0,2600.0/Math.Max(decoder.PixelWidth,decoder.PixelHeight));
                var transform=new BitmapTransform{ScaledWidth=(uint)(decoder.PixelWidth*ratio),ScaledHeight=(uint)(decoder.PixelHeight*ratio),InterpolationMode=BitmapInterpolationMode.Fant};
                using(var pixels=Wait(decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8,BitmapAlphaMode.Ignore,transform,
                    ExifOrientationMode.IgnoreExifOrientation,ColorManagementMode.DoNotColorManage))){
                    var result=Wait(engine.RecognizeAsync(pixels));
                    if(result==null||String.IsNullOrWhiteSpace(result.Text))return "";
                    var buf=new StringBuilder();
                    foreach(var line in result.Lines){
                        buf.AppendLine(line.Text);
                        if(buf.Length>34000)break;
                    }
                    return new CredentialRedactor().Redact(buf.ToString(),false).Trim();
                }
            }
        }
    }
}
