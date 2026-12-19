import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Mic,
  Clock3,
  Layers,
  Settings2,
  X,
  Square,
  ChevronLeft,
} from "lucide-react";
import type { Request, Card } from "./assistant";
import type { Job } from "./runtime";
import type { Fact } from "./memory";
import type { VoiceLanguage } from "./whisper";
import "./style.css";
import { chime } from "./chime";
type QuickEvent = {
  state: string;
  message: string;
  level: number;
  items?: string[];
  hint?: string;
  reminder?: string;
  ack?: { id: string; rev: number };
};
type TimedAlert = { jobs: Job[]; chime: boolean };
type AlertAction = "delivered" | "done" | "snoozed" | "dismissed";
type State = {
  quick: number;
  voiceLanguage: VoiceLanguage;
  hindiScript: "latin" | "native";
  spoken: boolean;
  chime: boolean;
  jobs: Job[];
  shortcut: string;
  enabled: boolean;
  connected: boolean;
  ai: boolean;
  warning: string;
};
type Library = { facts: Fact[]; sources: { id: string; status: string }[] };
declare global {
  interface Window {
    peep: {
      measure: (width: number, height: number, top: number) => void;
      shown: (id: string, rev: number) => void;
      quick: (f: (q: QuickEvent) => void) => void;
      hidden: (f: () => void) => void;
      alert: (f: (value: TimedAlert) => void) => void;
      alertSize: (height: number) => void;
      alertAction: (
        id: string,
        rev: number,
        action: AlertAction,
      ) => Promise<{ job?: Job; error?: string }>;
      review: (f: (r: { text: string; card?: Card }) => void) => void;
      send: (r: Request) => Promise<any>;
      listen: (f: (p: string) => void) => void;
    };
  }
}
const send = window.peep.send;
const date = (t: number) =>
  new Date(t).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
function App() {
  const [page, setPage] = useState("home"),
    [text, setText] = useState(""),
    [card, setCard] = useState<Card>(),
    [state, setState] = useState<State>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [mic, setMic] = useState(false),
    [lib, setLib] = useState<Library>(),
    [edit, setEdit] = useState<Fact>(),
    [shortcut, key] = useState(""),
    [enabled, toggle] = useState(true);
  const input = useRef<HTMLInputElement>(null),
    panel = useRef<HTMLElement>(null);
  const [quick, setQuick] = useState(0),
    [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("auto"),
    [hindiScript, setHindiScript] = useState<State["hindiScript"]>("latin"),
    [sound, setSound] = useState(true),
    [spoken, setSpoken] = useState(false);
  const playChime = () =>
    void chime().catch(() =>
      setError("Sound unavailable. Check your audio output."),
    );
  const hide = () => send({ op: "hide" });
  async function reload() {
    const s = await send({ op: "state" });
    setState(s);
    return s;
  }
  async function open(p: string) {
    setError("");
    const s = await reload();
    if (p === "settings") {
      key(s.shortcut);
      setQuick(s.quick);
      setVoiceLanguage(s.voiceLanguage);
      setHindiScript(s.hindiScript);
      setSpoken(s.spoken);
      setSound(s.chime);
      toggle(s.enabled);
    }
    if (p === "memories") {
      setLib(undefined);
      setEdit(undefined);
      const lib = await send({ op: "list" });
      if (lib.error) setError(lib.error);
      else setLib(lib);
    }
    setPage(p);
    if (p === "home")
      setTimeout(() => input.current?.focus({ preventScroll: true }), 20);
  }
  useEffect(() => {
    window.peep.review((r) => {
      setCard(r.card);
      if (r.text) setText(r.text);
      setError("");
      setPage("home");
    });
    window.peep.hidden(() => {
      setCard((current) => (current?.choices ? current : undefined));
      setError("");
    });
    window.peep.listen((p) => void open(p));
    void reload();
    const observer = new ResizeObserver(() =>
      send({ op: "resize", height: panel.current!.offsetHeight + 32 }),
    );
    observer.observe(panel.current!);
    window.onkeydown = (e) => {
      if (e.key === "Escape") void hide();
    };
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!card?.alerts?.length) return;
    const ack = () => {
      if (!document.hidden && page === "home")
        for (const a of card.alerts!)
          void send({ op: "job", id: a.id, rev: a.rev, action: "delivered" });
    };
    const id = setTimeout(ack, 200);
    document.addEventListener("visibilitychange", ack);
    return () => {
      clearTimeout(id);
      document.removeEventListener("visibilitychange", ack);
    };
  }, [card, page]);
  useEffect(() => {
    if (!card?.auto || card.alerts?.length || text || page !== "home" || busy)
      return;
    const timer = setTimeout(() => {
      setCard(undefined);
      void hide();
    }, 4500);
    return () => clearTimeout(timer);
  }, [card, text, page, busy]);
  async function act(r: Request) {
    setBusy(true);
    setError("");
    try {
      const result = await send(r);
      if (result.error) {
        setError(result.error);
        if (r.op === "choose") setCard(undefined);
        return;
      }
      if (r.op === "voice") {
        setText(result.text);
        return;
      }
      if (r.op === "settings" || r.op === "job") {
        setState(result);
        if (r.op === "settings") {
          setPage("home");
          if (!r.enabled) {
            setLib(undefined);
            setEdit(undefined);
            if (!card?.choices) setCard(undefined);
          }
        }
        return;
      }
      panel.current?.querySelector("section")?.scrollTo(0, 0);
      setCard(result);
      setPage("home");
      setText("");
      void reload();
    } finally {
      setBusy(false);
      setMic(false);
      setTimeout(() => input.current?.focus({ preventScroll: true }), 20);
    }
  }
  function jobButtons(j: Job) {
    const action =
      (action: "done" | "snoozed" | "dismissed" | "pending" | "canceled") =>
      () =>
        act({ op: "job", id: j.id, rev: j.rev, action });
    if (j.status === "delivered")
      return j.time ? (
        <div className="row">
          <button onClick={action("done")}>Done</button>
          <button onClick={action("snoozed")}>Snooze 5 min</button>
          <button onClick={action("dismissed")}>Dismiss</button>
        </div>
      ) : (
        <button onClick={action("pending")}>Re-arm</button>
      );
    if (["pending", "snoozed"].includes(j.status))
      return <button onClick={action("canceled")}>Cancel alert</button>;
  }
  return (
    <main ref={panel}>
      <header>
        <button
          aria-label="Home"
          className="brand"
          onClick={() => open("home")}
        >
          <span className={"pet " + (busy ? "thinking" : "")}>
            <i />
            <i />
          </span>
          peep
        </button>
        <nav>
          {(
            [
              ["upcoming", "Upcoming", Clock3],
              ["memories", "Memories", Layers],
              ["settings", "Settings", Settings2],
            ] as const
          ).map(([p, title, Icon]) => (
            <button
              key={p}
              className={page === p ? "selected" : ""}
              title={title}
              aria-label={title}
              onClick={() => open(p)}
            >
              <Icon />
            </button>
          ))}
          <button title="Hide (Esc)" aria-label="Hide" onClick={hide}>
            <X />
          </button>
        </nav>
      </header>
      <section aria-live="polite">
        {error && <p className="error">{error}</p>}
        {page !== "home" && (
          <h2>
            <button aria-label="Back" onClick={() => open("home")}>
              <ChevronLeft />
            </button>
            {page[0].toUpperCase() + page.slice(1)}
          </h2>
        )}
        {page === "home" && (
          <>
            {card && (
              <div className="answer">
                {card.message}
                {card.change && (
                  <small>
                    {new Date(card.change.at).toLocaleString()} ·{" "}
                    {card.change.title} · Source {card.change.source}
                  </small>
                )}
                {card.items?.map((item, i) => (
                  <label key={i}>
                    <input type="checkbox" />
                    {item}
                  </label>
                ))}
                {card.alerts?.map((a) => (
                  <article key={a.id}>
                    <b>As you asked</b>
                    <p>{a.note}</p>
                    <small>{a.why}</small>
                  </article>
                ))}
                {!!card.facts?.length && (
                  <details>
                    <summary>Memory evidence · {card.elapsed} ms</summary>
                    {card.facts.map((f) => (
                      <p key={f.id}>
                        {f.text}
                        <small>
                          Fact {f.id} · Source {f.source}
                        </small>
                      </p>
                    ))}
                  </details>
                )}
                {card.source && <small>Source {card.source}</small>}
                {card.choices && (
                  <div className="row">
                    {card.choices.map((label, index) => (
                      <button
                        disabled={busy}
                        key={index}
                        onClick={() => act({ op: "choose", index })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!card?.choices && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim() && !busy) void act({ op: "submit", text });
                }}
              >
                <input
                  ref={input}
                  autoFocus
                  maxLength={1500}
                  disabled={busy}
                  aria-label="Message"
                  placeholder={
                    mic
                      ? "Listening…"
                      : busy
                        ? "Thinking…"
                        : "What’s on your mind?"
                  }
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button
                  type="button"
                  title="Local Whisper transcription"
                  aria-label={mic ? "Stop" : "Speak"}
                  disabled={busy && !mic}
                  onClick={() => {
                    if (mic) void send({ op: "quitVoice" });
                    else {
                      setMic(true);
                      void act({ op: "voice" });
                    }
                  }}
                >
                  {mic ? <Square /> : <Mic />}
                </button>
                <button
                  className="send"
                  aria-label="Send"
                  disabled={busy || !text.trim()}
                >
                  <ArrowUp />
                </button>
              </form>
            )}
          </>
        )}
        {page === "settings" && state && (
          <>
            <p>{state.warning}</p>
            <label>
              Hold to talk
              <select
                value={quick}
                onChange={(e) => setQuick(Number(e.target.value))}
              >
                {Array.from({ length: 13 }, (_, k) => (
                  <option value={k} key={k}>
                    Ctrl + {k ? "F" + k : "Space"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Speech language
              <select
                value={voiceLanguage}
                onChange={(e) =>
                  setVoiceLanguage(e.target.value as VoiceLanguage)
                }
              >
                <option value="auto">Auto-detect</option>
                <option value="en">English</option>
                <option value="bn">বাংলা · Bengali</option>
                <option value="hi">हिन्दी · Hindi</option>
              </select>
            </label>
            <label>
              Hindi replies
              <select
                value={hindiScript}
                onChange={(e) =>
                  setHindiScript(
                    e.target.value === "native" ? "native" : "latin",
                  )
                }
              >
                <option value="latin">Hinglish · Latin letters</option>
                <option value="native">हिन्दी · Devanagari</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={spoken}
                onChange={(e) => setSpoken(e.target.checked)}
              />
              Speak save confirmation
            </label>
            <div className="row">
              <label>
                <input
                  type="checkbox"
                  checked={sound}
                  onChange={(e) => setSound(e.target.checked)}
                />
                Reminder chime
              </label>
              <button onClick={playChime}>Preview sound</button>
            </div>
            <label>
              Full view
              <input value={shortcut} onChange={(e) => key(e.target.value)} />
            </label>
            <label>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => toggle(e.target.checked)}
              />
              Use Geniffy memory
            </label>
            <p>
              When enabled, requests and relevant memories go to Geniffy and the
              configured AI service. Context alerts only run during PEEP
              conversations.
            </p>
            <p>
              Whisper transcribes on this device. Auto-detect picks a language
              for each recording. Choose a language if short or mixed speech is
              hard to recognize.
            </p>
            <button
              onClick={() =>
                act({
                  op: "settings",
                  shortcut,
                  enabled,
                  quick,
                  voiceLanguage,
                  hindiScript,
                  spoken,
                  chime: sound,
                })
              }
            >
              Apply
            </button>
          </>
        )}
        {page === "upcoming" && (
          <>
            {!state?.jobs.length && (
              <p>No reminders yet. Try “Remind me in 5 minutes”.</p>
            )}
            {state?.jobs
              .slice()
              .reverse()
              .map((j) => (
                <article key={j.id}>
                  {j.time?.text ?? "Conversation reminder"}
                  <small>
                    {j.time ? date(j.time.due) : j.source} · {j.status} ·{" "}
                    {j.sync}
                  </small>
                  {jobButtons(j)}
                </article>
              ))}
          </>
        )}
        {page === "memories" && (
          <>
            {!lib && !error && "Reading Geniffy…"}
            {lib && (
              <>
                <button onClick={() => open("memories")}>Refresh</button>
                <details>
                  <summary>Recent sources ({lib.sources.length})</summary>
                  {lib.sources.map((s) => (
                    <small key={s.id}>
                      {s.status} · {s.id}
                    </small>
                  ))}
                </details>
                {lib.facts.map((f) => (
                  <article key={f.id}>
                    {edit?.id === f.id ? (
                      <textarea
                        value={edit.text}
                        onChange={(e) =>
                          setEdit({ ...edit, text: e.target.value })
                        }
                      />
                    ) : (
                      f.text
                    )}
                    <small>
                      {f.status} · Fact {f.id} · Source {f.source}
                    </small>
                    <div className="row">
                      <button
                        onClick={() =>
                          edit?.id === f.id
                            ? act({ op: "manage", id: f.id, text: edit.text })
                            : setEdit(f)
                        }
                      >
                        {edit?.id === f.id ? "Review" : "Edit"}
                      </button>
                      <button onClick={() => act({ op: "manage", id: f.id })}>
                        Forget
                      </button>
                    </div>
                  </article>
                ))}
              </>
            )}
          </>
        )}
      </section>
      <footer>
        <span>
          {busy
            ? mic
              ? "Listening on device"
              : "Working…"
            : state?.connected
              ? state.ai
                ? "Memory on"
                : "AI key missing"
              : "Local timers only"}
        </span>
        <span>
          Hold Ctrl + {state?.quick ? "F" + state.quick : "Space"} to talk
        </span>
      </footer>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  location.hash === "#quick" ? (
    <Quick />
  ) : location.hash === "#alert" ? (
    <TimedReminder />
  ) : (
    <App />
  ),
);

function Quick() {
  const [q, set] = useState<QuickEvent>({
    state: "idle",
    message: "",
    level: 0,
  });
  const [levels, samples] = useState<number[]>(Array(9).fill(0));
  useEffect(() => {
    if (q.state !== "reply") return;
    const bubble = document.querySelector<HTMLElement>(".whisper");
    if (bubble)
      window.peep.measure(
        bubble.offsetWidth,
        bubble.offsetHeight,
        bubble.offsetTop,
      );
  }, [q]);
  useEffect(() => {
    if (!q.ack) return;
    const { id, rev } = q.ack;
    const timer = setTimeout(() => {
      if (!document.hidden) window.peep.shown(id, rev);
    }, 300);
    return () => clearTimeout(timer);
  }, [q.ack]);
  useEffect(() => {
    window.peep.quick((e) => {
      set(e);
      if (e.state === "listening")
        samples((values) => [
          ...values.slice(1),
          Math.min(1, Math.sqrt(e.level / 65)),
        ]);
      if (e.state === "starting") samples(Array(9).fill(0));
    });
    document.body.dataset.quickReady = "true";
  }, []);
  if (q.state === "idle") return null;
  return (
    <div className={"mini " + q.state} role="status">
      <div className="sprite">
        <i />
        <i />
      </div>
      <strong>peep</strong>
      {q.message && q.state !== "listening" ? (
        <div className={"whisper" + (q.items?.length ? " list-answer" : "")}>
          <div>{q.message}</div>
          {!!q.items?.length && (
            <ul>
              {q.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          {q.reminder && <div className="cue">{q.reminder}</div>}
          {q.hint && <div className="more">{q.hint}</div>}
        </div>
      ) : (
        <div className="wave" aria-label={q.state}>
          {levels.map((level, i) => (
            <i
              key={i}
              style={{
                height: 4 + level * (23 - Math.abs(i - 4) * 3),
                animationDelay: i * 65 + "ms",
              }}
            />
          ))}
        </div>
      )}
      {q.state === "listening" && q.message && (
        <div className="whisper live-transcript" dir="auto">
          {q.message}
        </div>
      )}
    </div>
  );
}

function TimedReminder() {
  const [alerts, setAlerts] = useState<TimedAlert>({ jobs: [], chime: false });
  const popup = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.peep.alert(setAlerts);
    const element = popup.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      window.peep.alertSize(element.offsetHeight),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="reminder-stack">
      <div ref={popup} className="reminder-stack-inner">
        {alerts.jobs.map((job) => (
          <ReminderCard key={job.id} job={job} ring={alerts.chime} />
        ))}
      </div>
    </div>
  );
}

function ReminderCard({ job, ring }: { job: Job; ring: boolean }) {
  const [delivered, setDelivered] = useState<Job>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = delivered && delivered.rev > job.rev ? delivered : job;
  useEffect(() => {
    if (current.status !== "showing") return;
    // Confirm delivery only after the notification has painted.
    let frame = 0,
      painted = 0,
      acknowledging = false;
    function acknowledge() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(painted);
      frame = requestAnimationFrame(() => {
        painted = requestAnimationFrame(async () => {
          if (acknowledging) return;
          if (document.hidden) return;
          acknowledging = true;
          const result = await window.peep.alertAction(
            current.id,
            current.rev,
            "delivered",
          );
          if (!result.job) {
            acknowledging = false;
            if (result.error) setError(result.error);
            return;
          }
          setDelivered(result.job);
          if (ring) void chime().catch(() => {});
        });
      });
    }
    acknowledge();
    document.addEventListener("visibilitychange", acknowledge);
    return () => {
      document.removeEventListener("visibilitychange", acknowledge);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(painted);
    };
  }, [current.id, current.rev, current.status, ring]);
  async function respond(action: AlertAction) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await window.peep.alertAction(
        current.id,
        current.rev,
        action,
      );
      if (result.error) setError(result.error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside
      className="reminder-popup"
      role="alertdialog"
      aria-label="Peep reminder"
    >
      <div className="reminder-popup-heading">
        <span className="pet" aria-hidden="true">
          <i />
          <i />
        </span>
        <strong>Reminder</strong>
      </div>
      <p className="reminder-popup-text">{job.time!.text}</p>
      {error && <p role="status">{error}</p>}
      <div className="reminder-popup-actions">
        <button
          disabled={busy || current.status !== "delivered"}
          onClick={() => respond("done")}
        >
          Done
        </button>
        <button
          disabled={busy || current.status !== "delivered"}
          onClick={() => respond("snoozed")}
        >
          Snooze 5 min
        </button>
        <button
          disabled={busy || current.status !== "delivered"}
          onClick={() => respond("dismissed")}
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}
