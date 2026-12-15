import { useStore } from "../store.tsx";
import { AddForm, DueChip, ItemRow, List, QuickAdd, SectionLabel, Stat } from "../components/ui.tsx";
import { cashFlow, money, toNum } from "../../shared/logic.ts";
import { friendlyDate } from "../../shared/dates.ts";

export function MoneyModule({ expanded }: { expanded: boolean }) {
  const { records, today } = useStore();
  const cf = cashFlow(records, today);
  const accounts = (records.accounts ?? []).filter((a) => !a.done);
  const bills = (records.bills ?? []).filter((b) => !b.done);
  const debts = (records.debts ?? []).filter((d) => !d.done);
  const totalDebt = debts.reduce((s, d) => s + toNum(d.balance), 0);
  const recentlyPaid = (b: { last_done: string | null }) => !!b.last_done && b.last_done >= today.slice(0, 8) + "01";
  const visibleBills = expanded ? bills : bills.slice(0, 5);

  return (
    <div>
      <div className="stats">
        <Stat k="Available now" v={money(cf.available)} s="checking + cash" />
        <Stat k={`Left at payday`} v={money(cf.projected)} tone={cf.projected < 0 ? "neg" : "pos"} s={cf.next_payday ? `${friendlyDate(cf.next_payday, today)} · ${money(cf.total_out)} out` : "add a payday"} />
        {expanded && <Stat k="Total debt" v={money(totalDebt)} s={`${debts.length} accounts`} />}
        {expanded && cf.payday_amount > 0 && <Stat k="Next paycheck" v={money(cf.payday_amount)} s={friendlyDate(cf.next_payday, today)} />}
      </div>

      <div className={expanded ? "two-col" : undefined}>
        <div>
          <SectionLabel count={bills.length}>Upcoming bills</SectionLabel>
          <List
            items={visibleBills}
            empty="No bills yet."
            render={(b) => (
              <ItemRow
                item={b}
                checked={false}
                sub={[recentlyPaid(b) ? `Paid ${friendlyDate(b.last_done, today)}${b.last_paid_amount ? ` (${money(b.last_paid_amount)})` : ""}` : "Not paid", b.autopay ? "autopay" : null, b.recurrence !== "monthly" ? String(b.recurrence) : null].filter(Boolean).join(" · ")}
                right={
                  <>
                    <span className="amount">{money(b.amount)}</span>
                    <DueChip date={b.due_date} today={today} />
                  </>
                }
              />
            )}
          />
          {!expanded && bills.length > 5 && <div className="faint" style={{ fontSize: 12.5, padding: "4px 8px" }}>+{bills.length - 5} more</div>}
          {expanded ? <AddForm collection="bills" /> : <QuickAdd collection="bills" placeholder="Add bill…" />}

          {expanded && (
            <>
              <SectionLabel>Cash flow to next payday</SectionLabel>
              {cf.outflows.length === 0 ? (
                <div className="empty">Nothing scheduled before {cf.next_payday ? friendlyDate(cf.next_payday, today) : "payday"}.</div>
              ) : (
                <div className="rows">
                  {cf.outflows.map((o) => (
                    <div key={o.id} className="row-main" style={{ minHeight: 36 }}>
                      <span className="dot" style={{ background: "var(--red)" }} />
                      <div className="row-text">{o.title}</div>
                      <span className="faint" style={{ fontSize: 12.5 }}>{friendlyDate(o.due_date, today)}</span>
                      <span className="amount neg">−{money(o.amount)}</span>
                    </div>
                  ))}
                  <div className="row-main" style={{ minHeight: 36, borderTop: "1px solid var(--stroke)" }}>
                    <span className="dot" />
                    <div className="row-text" style={{ fontWeight: 600 }}>Projected balance</div>
                    <span className={`amount ${cf.projected < 0 ? "neg" : "pos"}`}>{money(cf.projected)}</span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        <div>
          <SectionLabel count={accounts.length}>Accounts</SectionLabel>
          <List items={accounts} empty="Add your checking account to see cash flow." render={(a) => <ItemRow item={a} noCheck sub={[a.kind, a.institution].filter(Boolean).join(" · ")} right={<span className={`amount ${toNum(a.balance) < 0 ? "neg" : ""}`}>{money(a.balance)}</span>} />} />
          {expanded && <AddForm collection="accounts" />}

          {(expanded || debts.length > 0) && <SectionLabel count={debts.length}>Debts</SectionLabel>}
          {(expanded ? debts : debts.slice(0, 3)).length > 0 ? (
            <List
              items={expanded ? debts : debts.slice(0, 3)}
              empty=""
              render={(d) => (
                <ItemRow
                  item={d}
                  checked={false}
                  sub={`${money(d.balance)} · min ${money(d.min_payment)}${d.apr ? ` · ${d.apr}% APR` : ""}${recentlyPaid(d) ? ` · paid ${friendlyDate(d.last_done, today)}` : ""}`}
                  right={<DueChip date={d.due_date} today={today} />}
                />
              )}
            />
          ) : expanded ? <div className="empty">No debts tracked.</div> : null}
          {expanded && <AddForm collection="debts" />}

          {expanded && (
            <>
              <SectionLabel>Paydays</SectionLabel>
              <List items={records.income ?? []} empty="Add a payday to project cash flow." render={(i) => <ItemRow item={i} checked={false} sub={`${money(i.amount)} · ${i.recurrence}`} right={<DueChip date={i.due_date} today={today} />} />} />
              <AddForm collection="income" label="New payday" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
