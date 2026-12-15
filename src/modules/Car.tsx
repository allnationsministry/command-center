import { useState } from "react";
import { useStore } from "../store.tsx";
import { AddForm, DueChip, ItemRow, List, SectionLabel } from "../components/ui.tsx";
import { money, toNum } from "../../shared/logic.ts";
import { friendlyDate, todayIn } from "../../shared/dates.ts";
import type { RecordItem } from "../../shared/schema.ts";

const STANDARD = [
  { title: "Oil change", kind: "oil", interval_miles: 5000, interval_months: 6 },
  { title: "Tire rotation", kind: "rotation", interval_miles: 6000, interval_months: 6 },
  { title: "Tires", kind: "tires", interval_miles: 50000, interval_months: 60 },
  { title: "Engine air filter", kind: "air_filter", interval_miles: 15000, interval_months: 12 },
  { title: "Cabin air filter", kind: "cabin_filter", interval_miles: 15000, interval_months: 12 },
  { title: "Brakes inspection", kind: "brakes", interval_miles: 20000, interval_months: 12 },
  { title: "Battery", kind: "battery", interval_months: 48 },
  { title: "Wiper blades", kind: "wipers", interval_months: 12 },
];

function MileageEditor({ v }: { v: RecordItem }) {
  const store = useStore();
  const [val, setVal] = useState("");
  return (
    <form
      className="row-flex"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!val) return;
        await store.update("vehicles", v.id, { mileage: Number(val) }).catch(() => {});
        setVal("");
      }}
    >
      <input className="input" style={{ width: 140, padding: "6px 10px" }} inputMode="numeric" placeholder="New mileage" value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d]/g, ""))} />
      <button className="btn sm" disabled={!val}>Update</button>
    </form>
  );
}

function dueText(m: RecordItem, v?: RecordItem) {
  const parts: string[] = [];
  if (m.due_mileage) {
    const left = toNum(m.due_mileage) - toNum(v?.mileage);
    parts.push(left < 0 ? `${Math.abs(left).toLocaleString()} mi overdue` : `in ${left.toLocaleString()} mi`);
  }
  if (m.last_date) parts.push(`last ${friendlyDate(String(m.last_date), todayIn())}`);
  return parts.join(" · ");
}

export function CarModule({ expanded }: { expanded: boolean }) {
  const store = useStore();
  const { records, today } = store;
  const vehicles = (records.vehicles ?? []).filter((v) => !v.done);
  const log = [...(records.service_log ?? [])].reverse();

  if (!vehicles.length)
    return (
      <div>
        <div className="empty">Add a vehicle to track mileage and service.</div>
        <AddForm collection="vehicles" label="Add vehicle" hide={["mileage_date"]} />
      </div>
    );

  return (
    <div>
      {vehicles.map((v) => {
        const items = (records.maintenance ?? []).filter((m) => m.vehicle_id === v.id && !m.done);
        const sorted = [...items].sort((a, b) => {
          const sa = Math.min(a.due_date ? Date.parse(a.due_date) : Infinity, a.due_mileage ? Date.now() + (toNum(a.due_mileage) - toNum(v.mileage)) * 3.6e6 : Infinity);
          const sb = Math.min(b.due_date ? Date.parse(b.due_date) : Infinity, b.due_mileage ? Date.now() + (toNum(b.due_mileage) - toNum(v.mileage)) * 3.6e6 : Infinity);
          return sa - sb;
        });
        const shown = expanded ? sorted : sorted.slice(0, 4);
        return (
          <div key={v.id} style={{ marginBottom: 10 }}>
            <div className="stats">
              <div className="stat" style={{ gridColumn: "span 2" }}>
                <div className="k">{[v.year, v.make, v.model].filter(Boolean).join(" ") || "Vehicle"}</div>
                <div className="v">{v.title}</div>
              </div>
              <div className="stat">
                <div className="k">Mileage</div>
                <div className="v">{v.mileage ? toNum(v.mileage).toLocaleString() : "—"}</div>
                <div className="s">{v.mileage_date ? `as of ${friendlyDate(String(v.mileage_date), today)}` : ""}</div>
              </div>
            </div>
            {expanded && <MileageEditor v={v} />}
            <SectionLabel count={items.length}>Next due</SectionLabel>
            <List
              items={shown}
              empty="No maintenance schedule yet."
              render={(m) => {
                const left = m.due_mileage ? toNum(m.due_mileage) - toNum(v.mileage) : null;
                return (
                  <ItemRow
                    item={m}
                    checked={false}
                    sub={dueText(m, v)}
                    right={
                      <>
                        {left !== null && left <= 500 && <span className={`chip ${left < 0 ? "red" : "orange"}`}>{left < 0 ? "over miles" : `${left} mi`}</span>}
                        <DueChip date={m.due_date} today={today} />
                      </>
                    }
                  />
                );
              }}
            />
            {expanded && (
              <div className="row-flex mt">
                <AddForm collection="maintenance" initial={{ vehicle_id: v.id, last_mileage: v.mileage as number }} label="Add service item" />
                {items.length === 0 && (
                  <button
                    className="btn sm mt"
                    onClick={async () => {
                      for (const s of STANDARD) await store.create("maintenance", { ...s, vehicle_id: v.id, last_date: today, last_mileage: v.mileage ?? null });
                      store.notify("Added a standard maintenance schedule — adjust the dates to your last service.");
                    }}
                  >
                    Add standard schedule
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {expanded && (
        <>
          <AddForm collection="vehicles" label="Add another vehicle" hide={["mileage_date"]} />
          <SectionLabel count={log.length}>Service log</SectionLabel>
          <List
            items={log.slice(0, 50)}
            empty="Checking off a service item logs it here."
            render={(s) => <ItemRow item={s} sub={[s.due_date, s.mileage ? `${toNum(s.mileage).toLocaleString()} mi` : null, s.shop].filter(Boolean).join(" · ")} right={s.cost ? <span className="amount">{money(s.cost)}</span> : null} />}
          />
          <AddForm collection="service_log" initial={{ due_date: today, vehicle_id: vehicles[0]?.id }} label="Log past service" />
        </>
      )}
    </div>
  );
}
