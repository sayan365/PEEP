using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Speech.Synthesis;
using System.Speech.AudioFormat;
using System.Threading;
using System.Text;

// 16 kHz mono PCM, in memory only. No microphone handle exists while idle.
class PeepVoice {
    [StructLayout(LayoutKind.Sequential, Pack=2)]
    struct Format {
        public ushort tag, channels;
        public uint rate, bytes;
        public ushort align, bits, extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Header {
        public IntPtr data;
        public uint length, recorded;
        public IntPtr user;
        public uint flags, loops;
        public IntPtr next, reserved;
    }
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr h, uint device, ref Format format, IntPtr callback, IntPtr instance, uint flags);
    [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr h, IntPtr header, int size);
    [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr h, IntPtr header, int size);
    [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr h, IntPtr header, int size);
    [DllImport("winmm.dll")] static extern int waveInStart(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveInReset(IntPtr h);
    [DllImport("winmm.dll")] static extern int waveInClose(IntPtr h);
    static bool Held(int key) { return GetAsyncKeyState(0x11)<0 && GetAsyncKeyState(key==0?0x20:0x6F+key)<0; }
    static volatile bool cancel, busy;
    static long releasedAt;
    static void Emit(string text) { Console.WriteLine(text); Console.Out.Flush(); }
    static void Check(int code) { if(code!=0)throw new IOException(); }
    static readonly int size=Marshal.SizeOf(typeof(Header));
    const int block=1280; // 40 ms
    static int Drain(IntPtr h,IntPtr ptr,MemoryStream audio,bool recycle) {
        var head=(Header)Marshal.PtrToStructure(ptr,typeof(Header));
        if((head.flags&1)==0)return -1;
        var bytes=new byte[head.recorded];
        Marshal.Copy(head.data,bytes,0,bytes.Length);
        audio.Write(bytes,0,bytes.Length);
        int peak=0;
        for(int i=0;i+1<bytes.Length;i+=2)peak=Math.Max(peak,Math.Abs((int)BitConverter.ToInt16(bytes,i)));
        if(recycle)Check(waveInAddBuffer(h,ptr,size));
        return peak;
    }
    static byte[] Record(int key) {
        bool button=key<0;
        if(!button&&!Held(key))return null;
        var format=new Format{tag=1,channels=1,rate=16000,bytes=32000,align=2,bits=16};
        var audio=new MemoryStream();
        var buffers=new IntPtr[8];
        IntPtr h;
        Check(waveInOpen(out h,uint.MaxValue,ref format,IntPtr.Zero,IntPtr.Zero,0));
        try {
            for(int i=0;i<buffers.Length;i++){
                var ptr=buffers[i]=Marshal.AllocHGlobal(size+block);
                Marshal.StructureToPtr(new Header{data=IntPtr.Add(ptr,size),length=block},ptr,false);
                Check(waveInPrepareHeader(h,ptr,size));
                Check(waveInAddBuffer(h,ptr,size));
            }
            if(!button&&!Held(key))return null;
            Check(waveInStart(h));
            Emit("listening");
            int next=0,quiet=0,voiced=0;
            var timer=System.Diagnostics.Stopwatch.StartNew();
            while(!cancel && timer.ElapsedMilliseconds<(button?10000:90000) && (button||Held(key))){
                int peak=Drain(h,buffers[next],audio,true);
                if(peak<0){Thread.Sleep(8);continue;}
                next=(next+1)%buffers.Length;
                Emit("level "+Math.Min(100,peak/130));
                if(!button){
                    Emit("frame "+Convert.ToBase64String(audio.GetBuffer(),0,(int)audio.Length));
                    audio.SetLength(0);
                }
                if(peak>400){voiced++;quiet=0;}else quiet++;
                if(button&&voiced>=4&&quiet>25)break;
            }
            releasedAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            Check(waveInReset(h));
            for(int i=0;i<buffers.Length;i++)Drain(h,buffers[(next+i)%buffers.Length],audio,false);
            if(!button && Held(key) && !cancel) Emit("limit");
            return cancel||timer.ElapsedMilliseconds<200||voiced<2?null:audio.ToArray();
        } finally {
            waveInReset(h);
            foreach(var ptr in buffers)if(ptr!=IntPtr.Zero){
                waveInUnprepareHeader(h,ptr,size);
                Marshal.FreeHGlobal(ptr);
            }
            waveInClose(h);
        }
    }
    static void Capture(int key) {
        try {
            releasedAt=0;
            var audio=Record(key);
            Emit("processing "+releasedAt);
            Emit(cancel?"canceled":audio==null?"empty":"pcm "+Convert.ToBase64String(audio));
        }catch{Emit("error");}
        finally{busy=false;}
    }
    static void Main(string[] args) {
        Console.OutputEncoding=new UTF8Encoding(false);
        if(args.Length==1&&args[0]=="--selftest"){
            using(var synth=new SpeechSynthesizer()){
                var audio=new MemoryStream();
                synth.SetOutputToAudioStream(audio,new SpeechAudioFormatInfo(16000,AudioBitsPerSample.Sixteen,AudioChannel.Mono));
                synth.Speak("Remember to buy milk");
                synth.SetOutputToNull();
                Emit("listening");
                Emit("processing");
                Emit("pcm "+Convert.ToBase64String(audio.ToArray()));
            }
            return;
        }
        if(args.Length==1&&args[0]=="--button"){Capture(-1);return;}
        Emit("ready");
        string line;
        SpeechSynthesizer speaker=null;
        while((line=Console.ReadLine())!=null){
            if(line=="cancel"){cancel=true;continue;}
            if(line=="saved"){
                try{if(speaker==null)speaker=new SpeechSynthesizer();speaker.SpeakAsync("Okay, I saved that.");}catch{}
                continue;
            }
            int key;
            if(!busy&&Int32.TryParse(line,out key)&&key>=0&&key<=12){
                if(speaker!=null)speaker.SpeakAsyncCancelAll();
                busy=true;cancel=false;
                new Thread(()=>Capture(key)){IsBackground=true}.Start();
            }
        }
    }
}
