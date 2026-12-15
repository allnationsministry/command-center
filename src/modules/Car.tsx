import { useState } from "react";
import { useStore } from "../store.tsx";
import { Due, ItemRow, List, Metric, PageHead, Section, Sub } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { money, toNum } from "../../shared/logic.ts";
import { friendlyDate } from "../../shared/dates.ts";
import type { RecordItem } from "../../shared/schema.ts";

const STANDARD = [
  { title: "Oil change", kind: "oil", interval_miles: 5000, interval_months: 6 },
  { title: "Tire rotation", kind: "rotation", interval_miles: 6000, interval_months: 6 },
  { title: "Tires", kind: "tires", interval_miles: 50000, interval_months: 60 },
  { title: "Engine air filter", kind: "air_filter", interval_miles: 15000, interval_months: 12 },
  { title: "Cabin air filter", kind: "cabin_filter", interval_miles: 15000, interval_months: 12 },
  { title: "Brake inspection", kind: "brakes", interval_miles: 20000, interval_months: 12 },
  { title: "Battery", kind: "battery", interval_months: 48 },
  { title: "Wiper blades", kind: "wipers", interval_months: 12 },
];

function milesLeft(m: RecordItem, v?: RecordItem) {
  return m.due_mileage && v?.mileage ? toNum(m.due_mileage) - toNum(v.mileage) : null;
}

function sortItems(items: RecordItem[], v: RecordItem) {
  const score = (m: RecordItem) => {
    const byDate = m.due_date ? Date.parse(m.due_date) : Infinity;
    const left = milesLeft(m, v);
    const byMiles = left !== null ? Date.now() + left * 3.6e6 : Infinity; // ~1000 mi/month
    return Math.min(byDate, byMiles);
  };
  return [...items].sort((a, b) => score(a) - score(b));
}

function ServiceRow({ m, v, today }: { m: RecordItem; v: RecordItem; today: string }) {
  const left = milesLeft(m, v);
  return (
    <ItemRow
      item={m}
      checked={false}
      sub={<Sub parts={[left !== null ? <span className={left < 0 ? "overdue" : undefined}>{left < 0 ? `${Math.abs(left).toLocaleString()} mi over` : `${left.toLocaleString()} mi`}</span> : null, m.due_date ? <Due date={m.due_date} today={today} /> : null]} />}
    />
  );
}

export function CarWidget() {
  const { records, today } = useStore();
  const v = (records.vehicles ?? []).find((x) => !x.done);
  if (!v) return <div className="empty-row">Add a vehicle to track service</div>;
  const items = sortItems((records.maintenance ?? []).filter((m) => m.vehicle_id === v.id && !m.done), v);
  return (
    <>
      <div className="metrics">
        <Metric k={v.title} v={v.mileage ? toNum(v.mileage).toLocaleString() : "—"} unit="mi" s={[v.year, v.make, v.model].filter(Boolean).join(" ")} />
      </div>
      <Section title="Next service">
        <List items={items} limit={3} empty="No schedule yet" render={(m) => <ServiceRow m={m} v={v} today={today} />} />
      </Section>
    </>
  );
}

function MileageRow({ v }: { v: RecordItem }) {
  const store = useStore();
  const [val, setVal] = useState("");
  return (
    <form
      className="field-row"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!val) return;
        await store.update("vehicles", v.id, { mileage: Number(val) }).catch(() => {});
        store.notify(`Mileage updated to ${Number(val).toLocaleString()}`);
        setVal("");
      }}
    >
      <span className="label">Update mileage</span>
      <span className="ctrl">
        <input className="row-input" inputMode="numeric" placeholder={v.mileage ? toNum(v.mileage).toLocaleString() : "Odometer"} value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d]/g, ""))} />
      </span>
      {val && <button className="text-btn bold" style={{ fontSize: 15 }}>Save</button>}
    </form>
  );
}

export function CarPage() {
  const store = useStore();
  const { records, today } = store;
  const vehicles = (records.vehicles ?? []).filter((x) => !x.done);
  const log = [...(records.service_log ?? [])].reverse();
  return (
    <>
      <PageHead title="Car" collections={["vehicles", "maintenance", "service_log"]} actions={<button className="circle-btn" aria-label="Add vehicle" onClick={() => store.newRecord("vehicles")}><Icon name="plus" size={18} stroke={2.4} /></button>} />
      {vehicles.length === 0 && (
        <Section foot="Track mileage, service history and what's due next.">
          <button className="action-row" onClick={() => store.newRecord("vehicles")}>Add Vehicle</button>
        </Section>
      )}
      {vehicles.map((v) => {
        const items = sortItems((records.maintenance ?? []).filter((m) => m.vehicle_id === v.id && !m.done), v);
        return (
          <div key={v.id}>
            <div className="metrics">
              <Metric k={[v.year, v.make, v.model].filter(Boolean).join(" ") || "Vehicle"} v={v.title} />
              <Metric k="Mileage" v={v.mileage ? toNum(v.mileage).toLocaleString() : "—"} unit="mi" s={v.mileage_date ? `As of ${friendlyDate(String(v.mileage_date), today)}` : ""} />
              <Metric k="Due soon" v={items.filter((m) => { const l = milesLeft(m, v); return (l !== null && l <= 500) || (m.due_date && m.due_date <= today); }).length} s="items" />
            </div>
            <div className="two-col">
              <div>
                <Section title="Maintenance" count={items.length} foot="Checking an item logs the service at the current mileage and schedules the next one.">
                  <MileageRow v={v} />
                  <List items={items} empty="No schedule yet" render={(m) => <ServiceRow m={m} v={v} today={today} />} />
                  <button className="action-row" onClick={() => store.newRecord("maintenance", { vehicle_id: v.id, last_mileage: v.mileage as number, last_date: today })}>Add Service Item</button>
                  {items.length === 0 && (
                    <button
                      className="action-row"
                      onClick={async () => {
                        for (const s of STANDARD) await store.create("maintenance", { ...s, vehicle_id: v.id, last_date: today, last_mileage: v.mileage ?? null });
                        store.notify("Added a standard schedule. Adjust dates to your last service.");
                      }}
                    >
                      Add Standard Schedule
                    </button>
                  )}
                </Section>
              </div>
              <div>
                <Section title="Service History" count={log.filter((s) => s.vehicle_id === v.id).length}>
                  <List
                    items={log.filter((s) => s.vehicle_id === v.id)}
                    limit={12}
                    empty="No services logged"
                    render={(s) => <ItemRow item={s} sub={<Sub parts={[friendlyDate(s.due_date, today), s.mileage ? `${toNum(s.mileage).toLocaleString()} mi` : null, s.shop as string]} />} right={s.cost ? <span className="value">{money(s.cost)}</span> : null} />}
                  />
                  <button className="action-row" onClick={() => store.newRecord("service_log", { due_date: today, vehicle_id: v.id, mileage: v.mileage as number })}>Log Past Service</button>
                </Section>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
