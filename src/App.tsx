import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState, type ComponentType } from "react";
import { api } from "./api.ts";
import { StoreProvider, useStore } from "./store.tsx";
import { Login } from "./components/Login.tsx";
import { CommandBar } from "./components/CommandBar.tsx";
import { Settings } from "./components/Settings.tsx";
import { Icon } from "./components/Icons.tsx";
import { MODULE_META, PageHead, RecordSheet, Row, Section, Tile, Widget, softSpring } from "./components/ui.tsx";
import { TodayPage, TodayWidget } from "./modules/Today.tsx";
import { SchedulePage, ScheduleWidget } from "./modules/Schedule.tsx";
import { MoneyPage, MoneyWidget } from "./modules/Money.tsx";
import { CleaningPage, CleaningWidget } from "./modules/Cleaning.tsx";
import { CarPage, CarWidget } from "./modules/Car.tsx";
import { FitnessPage, FitnessWidget } from "./modules/Fitness.tsx";
import { GoalsPage, GoalsWidget } from "./modules/Goals.tsx";
import { ActivityPage } from "./modules/Activity.tsx";
import { billsDue, choresFor } from "../shared/logic.ts";

interface ModuleDef {
  id: string;
  collections: string[];
  Widget: ComponentType;
  Page: ComponentType;
}

const MODULES: ModuleDef[] = [
  { id: "today", collections: ["priorities", "checklist", "decisions", "shifts", "bills", "debts", "events"], Widget: TodayWidget, Page: TodayPage },
  { id: "schedule", collections: ["shifts", "events"], Widget: ScheduleWidget, Page: SchedulePage },
  { id: "money", collections: ["accounts", "bills", "debts", "income"], Widget: MoneyWidget, Page: MoneyPage },
  { id: "goals", collections: ["goals", "tasks"], Widget: GoalsWidget, Page: GoalsPage },
  { id: "cleaning", collections: ["chores"], Widget: CleaningWidget, Page: CleaningPage },
  { id: "car", collections: ["vehicles", "maintenance", "service_log"], Widget: CarWidget, Page: CarPage },
  { id: "fitness", collections: ["weigh_ins", "fitness_tests", "fitness_goals"], Widget: FitnessWidget, Page: FitnessPage },
];

const TABS = ["overview", "today", "schedule", "money", "more"];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good Evening" : h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening";
}

function useRoute(): [string, (r: string) => void] {
  const read = () => location.hash.replace(/^#\/?/, "") || "overview";
  const [route, set] = useState(read);
  useEffect(() => {
    const on = () => set(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const go = useCallback((r: string) => {
    if (r === "overview") history.pushState(null, "", location.pathname);
    else location.hash = `/${r}`;
    set(r);
    window.scrollTo({ top: 0 });
  }, []);
  return [route, go];
}

function useColumns() {
  const calc = () => (window.innerWidth >= 1400 ? 3 : window.innerWidth >= 1000 ? 2 : 1);
  const [n, set] = useState(calc);
  useEffect(() => {
    const on = () => set(calc());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return n;
}

function Overview({ go }: { go: (r: string) => void }) {
  const cols = useColumns();
  const { today } = useStore();
  const layout: Record<number, string[][]> = {
    3: [["today", "goals"], ["schedule", "cleaning"], ["money", "car", "fitness"]],
    2: [["today", "money", "cleaning", "fitness"], ["schedule", "goals", "car"]],
    1: [MODULES.map((m) => m.id)],
  };
  const columns = layout[cols].map((ids) => ids.map((id) => MODULES.find((m) => m.id === id)!));
  return (
    <>
      <PageHead eyebrow={new Date(today + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} title={greeting()} />
      <div className="columns">
        {columns.map((col, i) => (
          <div className="column" key={i}>
            {col.map((m) => (
              <Widget key={m.id} module={m.id} collections={m.collections} onOpen={() => go(m.id)}>
                <m.Widget />
              </Widget>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

function MorePage({ go }: { go: (r: string) => void }) {
  return (
    <>
      <PageHead title="More" />
      <Section>
        <div className="rows">
          {["goals", "cleaning", "car", "fitness"].map((id) => (
            <Row key={id} lead={<Tile module={id} size="sm" />} title={MODULE_META[id].title} chevron onClick={() => go(id)} />
          ))}
        </div>
      </Section>
      <Section>
        <div className="rows">
          {["activity", "settings"].map((id) => (
            <Row key={id} lead={<Tile module={id} size="sm" />} title={MODULE_META[id].title} chevron onClick={() => go(id)} />
          ))}
        </div>
      </Section>
    </>
  );
}

function Sidebar({ route, go }: { route: string; go: (r: string) => void }) {
  const { records, today } = useStore();
  const badges: Record<string, number> = {
    money: billsDue(records, today, 7).length,
    cleaning: choresFor(records, today, today).length,
    goals: (records.tasks ?? []).filter((t) => !t.done && t.due_date && t.due_date <= today).length,
  };
  const item = (id: string) => (
    <button key={id} className={`side-item ${route === id ? "active" : ""}`} onClick={() => go(id)}>
      <Tile module={id} size="sm" />
      {MODULE_META[id].title}
      {badges[id] ? <span className="badge">{badges[id]}</span> : null}
    </button>
  );
  return (
    <nav className="sidebar material" aria-label="Sections">
      <div className="brand">
        <img src="/icons/icon-192.png" alt="" />
        Command Center
      </div>
      {item("overview")}
      <div className="group-label">Modules</div>
      {MODULES.map((m) => item(m.id))}
      <div className="spacer" />
      {item("activity")}
      {item("settings")}
    </nav>
  );
}

function TabBar({ route, go }: { route: string; go: (r: string) => void }) {
  const active = TABS.includes(route) ? route : "more";
  const label: Record<string, string> = { overview: "Overview", today: "Today", schedule: "Schedule", money: "Money", more: "More" };
  const icon: Record<string, string> = { overview: "grid", today: "sun", schedule: "calendar", money: "money", more: "list" };
  return (
    <nav className="tabbar material" aria-label="Sections">
      {TABS.map((t) => (
        <button key={t} className={`tab ${active === t ? "active" : ""}`} onClick={() => go(t)} aria-current={active === t ? "page" : undefined}>
          {active === t && <motion.span layoutId="tab-pill" className="tab-pill" transition={softSpring} />}
          <Icon name={icon[t]} size={21} stroke={active === t ? 2.2 : 1.8} />
          {label[t]}
        </button>
      ))}
    </nav>
  );
}

function Shell({ onLogout }: { onLogout: () => void }) {
  const store = useStore();
  const [route, go] = useRoute();
  if (!store.state) return <div className="loading" />;
  const mod = MODULES.find((m) => m.id === route);
  let page;
  if (mod) page = <mod.Page />;
  else if (route === "activity") page = <ActivityPage />;
  else if (route === "settings") page = <Settings onLogout={onLogout} />;
  else if (route === "more") page = <MorePage go={go} />;
  else page = <Overview go={go} />;
  return (
    <>
      <Sidebar route={route} go={go} />
      <main className="main">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={route} className="page" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            {page}
          </motion.div>
        </AnimatePresence>
      </main>
      <TabBar route={route} go={go} />
      <CommandBar />
      <RecordSheet />
    </>
  );
}

export function App() {
  const [status, setStatus] = useState<{ authenticated: boolean; passkeys: number; ownerConfigured: boolean; emailDelivery: string } | null>(null);
  const check = useCallback(() => api<NonNullable<typeof status>>("/auth/status").then(setStatus).catch(() => setStatus({ authenticated: false, passkeys: 0, ownerConfigured: true, emailDelivery: "email" })), []);
  useEffect(() => {
    check();
  }, [check]);

  if (!status) return null;
  return status.authenticated ? (
    <StoreProvider>
      <Welcome passkeys={status.passkeys} />
      <Shell onLogout={() => setStatus({ ...status, authenticated: false })} />
    </StoreProvider>
  ) : (
    <Login status={status} onDone={check} />
  );
}

function Welcome({ passkeys }: { passkeys: number }) {
  const store = useStore();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has("welcome") || params.has("login")) history.replaceState(null, "", location.pathname + location.hash);
    if (params.has("welcome") && passkeys === 0) {
      const t = window.setTimeout(() => store.notify("Signed in. Add a passkey in Settings for Face ID sign-in."), 800);
      return () => window.clearTimeout(t);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
