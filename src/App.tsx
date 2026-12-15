import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState, type ComponentType } from "react";
import { api } from "./api.ts";
import { StoreProvider, useStore } from "./store.tsx";
import { Login } from "./components/Login.tsx";
import { CommandBar } from "./components/CommandBar.tsx";
import { Settings } from "./components/Settings.tsx";
import { Icon } from "./components/Icons.tsx";
import { Panel } from "./components/ui.tsx";
import { TodayModule } from "./modules/Today.tsx";
import { ScheduleModule } from "./modules/Schedule.tsx";
import { MoneyModule } from "./modules/Money.tsx";
import { CleaningModule } from "./modules/Cleaning.tsx";
import { CarModule } from "./modules/Car.tsx";
import { FitnessModule } from "./modules/Fitness.tsx";
import { GoalsModule } from "./modules/Goals.tsx";
import { ActivityModule } from "./modules/Activity.tsx";
import { COLLECTIONS } from "../shared/schema.ts";

interface PanelDef {
  id: string;
  title: string;
  icon: string;
  span: string;
  collections: string[];
  Body: ComponentType<{ expanded: boolean }>;
}

const PANELS: PanelDef[] = [
  { id: "today", title: "Today", icon: "sun", span: "span-8", collections: ["priorities", "checklist", "decisions", "shifts", "bills", "debts", "events"], Body: TodayModule },
  { id: "schedule", title: "Schedule", icon: "calendar", span: "span-4", collections: ["shifts", "events"], Body: ScheduleModule },
  { id: "money", title: "Money", icon: "money", span: "span-6", collections: ["accounts", "bills", "debts", "income"], Body: MoneyModule },
  { id: "goals", title: "Goals & Tasks", icon: "target", span: "span-6", collections: ["goals", "tasks"], Body: GoalsModule },
  { id: "cleaning", title: "Cleaning", icon: "sparkle", span: "span-4", collections: ["chores"], Body: CleaningModule },
  { id: "car", title: "Car", icon: "car", span: "span-4", collections: ["vehicles", "maintenance", "service_log"], Body: CarModule },
  { id: "fitness", title: "Fitness", icon: "heart", span: "span-4", collections: ["weigh_ins", "fitness_tests", "fitness_goals"], Body: FitnessModule },
  { id: "activity", title: "Activity log", icon: "activity", span: "span-12", collections: COLLECTIONS.map((c) => c.key), Body: ActivityModule },
];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const store = useStore();
  const [open, setOpen] = useState<string | null>(() => (location.hash.slice(1) || null));
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    const onHash = () => setOpen(location.hash.slice(1) || null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      history.replaceState(null, "", location.pathname);
      setOpen(null);
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
  }, [open]);

  const show = (id: string | null) => {
    if (id) location.hash = id;
    else history.replaceState(null, "", location.pathname);
    setOpen(id);
  };

  const active = PANELS.find((p) => p.id === open);
  if (!store.state) return <div className="login"><div className="reactor" /></div>;

  return (
    <>
      <div className="shell">
        <header className="topbar">
          <div className="reactor" />
          <div className="greeting">
            <h1>{greeting()}</h1>
            <p>
              {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
              <span className="time"> · {now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
            </p>
          </div>
          <div className="spacer" />
          <button className="icon-btn" onClick={() => store.refresh().then(() => store.notify("Synced."))} aria-label="Refresh">
            <Icon name="refresh" size={17} />
          </button>
          <button className="icon-btn" onClick={() => show("settings")} aria-label="Settings">
            <Icon name="gear" size={18} />
          </button>
        </header>

        <main className="grid">
          {PANELS.map((p) => (
            <div key={p.id} className={p.span} style={{ minWidth: 0 }}>
              <Panel id={p.id} title={p.title} icon={p.icon} collections={p.collections} onExpand={() => show(p.id)}>
                <p.Body expanded={false} />
              </Panel>
            </div>
          ))}
        </main>
      </div>

      <AnimatePresence>
        {(active || open === "settings") && (
          <motion.div className="overlay" key="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={() => show(null)}>
            {active ? (
              <Panel id={active.id} title={active.title} icon={active.icon} collections={active.collections} expanded onClose={() => show(null)}>
                <active.Body expanded />
              </Panel>
            ) : (
              <Panel id="settings" title="Settings" icon="gear" collections={[]} expanded onClose={() => show(null)}>
                <Settings onLogout={onLogout} />
              </Panel>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <CommandBar />
    </>
  );
}

export function App() {
  const [status, setStatus] = useState<{ authenticated: boolean; passkeys: number; ownerConfigured: boolean; emailDelivery: string } | null>(null);
  const check = useCallback(() => api<NonNullable<typeof status>>("/auth/status").then(setStatus).catch(() => setStatus({ authenticated: false, passkeys: 0, ownerConfigured: true, emailDelivery: "email" })), []);
  useEffect(() => {
    check();
  }, [check]);

  if (!status) return <div className="backdrop" />;
  return (
    <>
      <div className="backdrop" />
      {status.authenticated ? (
        <StoreProvider>
          <Welcome passkeys={status.passkeys} />
          <Dashboard onLogout={() => setStatus({ ...status, authenticated: false })} />
        </StoreProvider>
      ) : (
        <Login status={status} onDone={check} />
      )}
    </>
  );
}

function Welcome({ passkeys }: { passkeys: number }) {
  const store = useStore();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has("welcome") || params.has("login")) history.replaceState(null, "", location.pathname + location.hash);
    if (params.has("welcome") && passkeys === 0) {
      const t = window.setTimeout(() => store.notify("Signed in. Add a passkey in Settings (gear icon) for one-tap Face ID sign-in."), 800);
      return () => window.clearTimeout(t);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
