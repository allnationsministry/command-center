import { useStore } from "../store.tsx";
import { AddRow, Due, ItemRow, List, Metric, PageHead, Row, Section, Sub } from "../components/ui.tsx";
import { Icon } from "../components/Icons.tsx";
import { cashFlow, money, toNum } from "../../shared/logic.ts";
import { friendlyDate } from "../../shared/dates.ts";
import type { RecordItem } from "../../shared/schema.ts";

function useMoney() {
  const { records, today } = useStore();
  const cf = cashFlow(records, today);
  const bills = (records.bills ?? []).filter((b) => !b.done);
  const debts = (records.debts ?? []).filter((d) => !d.done);
  const accounts = (records.accounts ?? []).filter((a) => !a.done);
  const paidThisMonth = (r: RecordItem) => !!r.last_done && r.last_done >= today.slice(0, 8) + "01";
  return { records, today, cf, bills, debts, accounts, paidThisMonth, totalDebt: debts.reduce((s, d) => s + toNum(d.balance), 0) };
}

export function MoneyWidget() {
  const m = useMoney();
  return (
    <>
      <div className="metrics">
        <Metric k="Available" v={money(m.cf.available)} />
        <Metric k={m.cf.next_payday ? `After bills · ${friendlyDate(m.cf.next_payday, m.today)}` : "After bills"} v={money(m.cf.projected)} tone={m.cf.projected < 0 ? "red" : undefined} />
      </div>
      <div className="section">
        <div className="section-head"><h2>Upcoming bills</h2></div>
        <div className="group">
          <List items={m.bills} limit={4} empty="No bills yet" render={(b) => <ItemRow item={b} checked={false} sub={<Due date={b.due_date} today={m.today} />} right={<span className="value">{money(b.amount)}</span>} />} />
        </div>
      </div>
    </>
  );
}

export function MoneyPage() {
  const store = useStore();
  const m = useMoney();
  return (
    <>
      <PageHead title="Money" collections={["accounts", "bills", "debts", "income"]} actions={<button className="circle-btn" aria-label="New bill" onClick={() => store.newRecord("bills")}><Icon name="plus" size={18} stroke={2.4} /></button>} />
      <div className="metrics">
        <Metric k="Available now" v={money(m.cf.available)} s="Checking and cash" />
        <Metric k="Left at payday" v={money(m.cf.projected)} tone={m.cf.projected < 0 ? "red" : "green"} s={m.cf.next_payday ? `${friendlyDate(m.cf.next_payday, m.today)} · ${money(m.cf.total_out)} going out` : "Add a payday"} />
        <Metric k="Next paycheck" v={m.cf.payday_amount ? money(m.cf.payday_amount) : "—"} s={m.cf.next_payday ? friendlyDate(m.cf.next_payday, m.today) : ""} />
        <Metric k="Total debt" v={money(m.totalDebt)} s={`${m.debts.length} account${m.debts.length === 1 ? "" : "s"}`} />
      </div>
      <div className="two-col">
        <div>
          <Section title="Bills" count={m.bills.length} foot="Checking a bill marks this cycle paid and moves it to the next due date.">
            <List
              items={m.bills}
              empty="No bills yet"
              render={(b) => (
                <ItemRow
                  item={b}
                  checked={false}
                  sub={<Sub parts={[<Due date={b.due_date} today={m.today} />, m.paidThisMonth(b) ? `Paid ${friendlyDate(b.last_done, m.today)}` : null, b.autopay ? "Autopay" : null]} />}
                  right={<span className="value">{money(b.amount)}</span>}
                />
              )}
            />
            <AddRow collection="bills" placeholder="New bill" />
          </Section>
          <Section title="Cash Flow to Payday" foot={m.cf.next_payday ? `Bills and minimum payments due before ${friendlyDate(m.cf.next_payday, m.today)}.` : "Add a payday to project cash flow."}>
            <Row title="Available now" right={<span className="value">{money(m.cf.available)}</span>} />
            {m.cf.outflows.map((o) => (
              <Row key={o.id} title={o.title} sub={friendlyDate(o.due_date, m.today)} right={<span className="value">−{money(o.amount)}</span>} />
            ))}
            <Row title={<strong>Projected</strong>} right={<strong className={m.cf.projected < 0 ? "red-text" : "green-text"}>{money(m.cf.projected)}</strong>} />
          </Section>
        </div>
        <div>
          <Section title="Accounts">
            <List items={m.accounts} empty="Add your checking account" render={(a) => <ItemRow item={a} noCheck sub={<Sub parts={[String(a.kind ?? "").replace(/^./, (c) => c.toUpperCase()), a.institution as string]} />} right={<span className={`value ${toNum(a.balance) < 0 ? "red-text" : ""}`}>{money(a.balance)}</span>} />} />
            <button className="action-row" onClick={() => store.newRecord("accounts")}>Add Account</button>
          </Section>
          <Section title="Debts" count={m.debts.length}>
            <List
              items={m.debts}
              empty="No debts tracked"
              render={(d) => <ItemRow item={d} checked={false} sub={<Sub parts={[`Min ${money(d.min_payment)}`, d.apr ? `${d.apr}% APR` : null, <Due date={d.due_date} today={m.today} />]} />} right={<span className="value">{money(d.balance)}</span>} />}
            />
            <button className="action-row" onClick={() => store.newRecord("debts")}>Add Debt</button>
          </Section>
          <Section title="Paydays">
            <List items={m.records.income ?? []} empty="No paydays" render={(i) => <ItemRow item={i} checked={false} sub={<Sub parts={[<Due date={i.due_date} today={m.today} />, String(i.recurrence ?? "")]} />} right={<span className="value">{money(i.amount)}</span>} />} />
            <button className="action-row" onClick={() => store.newRecord("income")}>Add Payday</button>
          </Section>
        </div>
      </div>
    </>
  );
}
