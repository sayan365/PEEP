using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Threading;
using System.Text;

// Only the registered chord is queried, and only during an explicit press.
class PeepVoice {
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    static bool Held(int key) { return GetAsyncKeyState(0x11)<0 && GetAsyncKeyState(key==0?0x20:0x6F+key)<0; }
    static volatile bool cancel;
    static volatile bool busy;
    static SpeechRecognitionEngine engine;
    static SpeechSynthesizer speaker;
    static void Emit(string text) { Console.WriteLine(text); Console.Out.Flush(); }
    static void Capture(int key, bool test) {
        var words = new StringBuilder();
        var finished = new ManualResetEvent(false);
        float confidence = 1;
        bool failed = false;
        EventHandler<SpeechRecognizedEventArgs> heard = (s,e) => {
            words.Append(e.Result.Text).Append(' ');
            confidence = Math.Min(confidence,e.Result.Confidence);
        };
        EventHandler<RecognizeCompletedEventArgs> end = (s,e) => { failed = e.Error != null; finished.Set(); };
        engine.SpeechRecognized += heard;
        engine.RecognizeCompleted += end;
        try {
            if(test) {
                var wav=new MemoryStream();
                using(var synth=new SpeechSynthesizer()){
                    synth.SetOutputToWaveStream(wav);
                    synth.Speak("Remember to buy milk");
                    synth.SetOutputToNull();
                }
                wav.Position=0;
                engine.SetInputToWaveStream(wav);
            } else {
                if(!Held(key)) { Emit("empty"); return; }
                engine.SetInputToDefaultAudioDevice();
            }
            engine.RecognizeAsync(RecognizeMode.Multiple);
            Emit("listening");
            var timer=System.Diagnostics.Stopwatch.StartNew();
            while(!finished.WaitOne(18) && !cancel && timer.ElapsedMilliseconds<30000 && (test || Held(key))) {}
            Emit("processing");
            if(!finished.WaitOne(0)){
                if(cancel)engine.RecognizeAsyncCancel();
                else engine.RecognizeAsyncStop();
                if(!finished.WaitOne(3000)){engine.RecognizeAsyncCancel();failed=true;}
            }
        } catch { failed=true; }
        finally {
            engine.SpeechRecognized -= heard;
            engine.RecognizeCompleted -= end;
            try{engine.SetInputToNull();}catch{failed=true;}
            busy=false;
        }
        if(test) Emit(confidence.ToString()); if(cancel) Emit("canceled");
        else if(failed) Emit("error");
        else if(words.Length==0) Emit("empty");
        else Emit((confidence<0.30?"review ":"text ")+words.ToString().Trim().Replace("\n"," ").Replace("\r"," "));
    }
    static void Main(string[] args) {
        Console.OutputEncoding=new UTF8Encoding(false);
        try {
            engine=new SpeechRecognitionEngine();
            engine.LoadGrammar(new DictationGrammar());
            engine.AudioLevelUpdated += (s,e)=>Emit("level "+e.AudioLevel);
            if(args.Length==1 && args[0]=="--selftest"){Capture(8,true);return;}
            Emit("ready");
            string line;
            while((line=Console.ReadLine())!=null){
                if(line=="cancel"){cancel=true;continue;}
                if(line=="saved"||line=="done"){
                    try{
                        if(speaker==null)speaker=new SpeechSynthesizer();
                        speaker.SpeakAsync(line=="saved"?"Okay, I saved that.":"Done.");
                    }catch{}
                    continue;
                }
                int key;
                if(!busy && Int32.TryParse(line,out key) && key>=0 && key<=12){
                    if(speaker!=null)speaker.SpeakAsyncCancelAll();
                    busy=true;cancel=false;
                    new Thread(()=>Capture(key,false)){IsBackground=true}.Start();
                }
            }
        } catch {Emit("error");}
    }
}

