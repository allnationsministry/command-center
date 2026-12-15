import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { api } from "../api.ts";
import { useStore } from "../store.tsx";
import { Icon } from "./Icons.tsx";
import { spring } from "./ui.tsx";

interface JarvisResult {
  reply: string;
  batch_id: string | null;
  changes: { action: string; collection: string; id: string; title: string }[];
}

type SR = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

const SpeechRec = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;

const HINTS = ["paid Xfinity", "cleaned bathroom", "what's due this week", "add oil change Feb 1", "weighed 182", "swing shift Friday"];

export function CommandBar() {
  const store = useStore();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const rec = useRef<SR | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setHint((h) => (h + 1) % HINTS.length), 4000);
    const key = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("keydown", key);
    };
  }, []);

  const send = async (raw?: string) => {
    const cmd = (raw ?? text).trim();
    if (!cmd || busy) return;
    setBusy(true);
    try {
      const r = await api<JarvisResult>("/api/jarvis", { body: { text: cmd } });
      setText("");
      await store.refresh();
      store.notify(r.reply, r.batch_id ? { undo: async () => store.undoBatch(r.batch_id!).then(() => store.notify("Undone.")) } : undefined);
    } catch (e) {
      store.notify((e as Error).message, { error: true });
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    if (!SpeechRec) return store.notify("Voice input isn't supported in this browser.", { error: true });
    if (listening) return rec.current?.stop();
    const r = new SpeechRec();
    r.lang = navigator.language || "en-US";
    r.interimResults = true;
    r.continuous = false;
    let finalText = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText = res[0].transcript;
        else interim += res[0].transcript;
      }
      setText(finalText || interim);
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") store.notify(`Mic: ${e.error}`, { error: true });
    };
    r.onend = () => {
      setListening(false);
      if (finalText) send(finalText);
    };
    rec.current = r;
    setListening(true);
    r.start();
  };

  const t = store.toast;
  return (
    <div className="jarvis-wrap">
      <AnimatePresence>
        {t && (
          <motion.div
            key={t.id}
            className={`jarvis-reply ${t.error ? "error" : ""}`}
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={spring}
            role="status"
          >
            <span className="tag">{t.error ? "Error" : "Jarvis"}</span>
            <span className="msg">{t.text}</span>
            {t.undo && (
              <button className="btn sm" onClick={() => { const u = t.undo!; store.dismissToast(); u().catch(() => {}); }}>
                <Icon name="undo" size={13} /> Undo
              </button>
            )}
            <button className="icon-btn sm" style={{ width: 24, height: 24, border: "none" }} onClick={store.dismissToast} aria-label="Dismiss">
              <Icon name="close" size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <form
        className="jarvis"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <span className={`mini-reactor ${busy ? "busy" : ""}`} />
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={listening ? "Listening…" : `Ask Jarvis — “${HINTS[hint]}”`}
          aria-label="Command"
          enterKeyHint="send"
          autoComplete="off"
        />
        <button type="button" className={`mic ${listening ? "on" : ""}`} onClick={toggleMic} aria-label={listening ? "Stop listening" : "Voice command"}>
          <Icon name="mic" size={17} />
        </button>
        <button className="send" disabled={!text.trim() || busy} aria-label="Send">
          <Icon name="send" size={17} stroke={2.4} />
        </button>
      </form>
    </div>
  );
}
