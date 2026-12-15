// Single source of truth for every collection: drives the database layer, the REST API,
// the Jarvis tool descriptions and the auto-generated edit forms in the UI.

import { RECURRENCES } from "./dates.ts";

export type FieldType = "text" | "longtext" | "number" | "money" | "date" | "time" | "select" | "bool" | "ref";

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  options?: readonly string[];
  ref?: string; // collection referenced by a "ref" field
  default?: unknown;
  hint?: string;
}

export interface CollectionDef {
  key: string;
  label: string;
  singular: string;
  module: ModuleKey;
  titleLabel: string;
  /** What the "done" checkbox means for this collection, in the UI. */
  doneVerb: string;
  /** Label for the built-in due_date column, or null when it is not meaningful. */
  dueLabel: string | null;
  /** Recurring items advance their due date on completion instead of staying done. */
  recurring?: { from: "due" | "done"; defaultRule: string };
  /** Log-style entries (weigh-ins, service log) have no checkbox. */
  log?: boolean;
  fields: FieldDef[];
}

export type ModuleKey = "today" | "schedule" | "money" | "cleaning" | "car" | "fitness" | "goals";

export const MODULES: { key: ModuleKey; label: string; icon: string }[] = [
  { key: "today", label: "Today", icon: "sun" },
  { key: "schedule", label: "Schedule", icon: "calendar" },
  { key: "money", label: "Money", icon: "money" },
  { key: "cleaning", label: "Cleaning", icon: "sparkle" },
  { key: "car", label: "Car", icon: "car" },
  { key: "fitness", label: "Fitness", icon: "heart" },
  { key: "goals", label: "Goals & Tasks", icon: "target" },
];

const recurrence = (def: string): FieldDef => ({
  name: "recurrence",
  label: "Repeats",
  type: "select",
  options: RECURRENCES,
  default: def,
});

export const COLLECTIONS: CollectionDef[] = [
  // ── Today ────────────────────────────────────────────────────────────────
  {
    key: "priorities",
    label: "Top priorities",
    singular: "priority",
    module: "today",
    titleLabel: "Priority",
    doneVerb: "Done",
    dueLabel: "For day",
    fields: [{ name: "rank", label: "Rank", type: "number", hint: "1 = most important" }],
  },
  {
    key: "checklist",
    label: "Daily checklist",
    singular: "checklist item",
    module: "today",
    titleLabel: "Item",
    doneVerb: "Done today",
    dueLabel: "Next due",
    recurring: { from: "done", defaultRule: "daily" },
    fields: [
      recurrence("daily"),
      { name: "time_of_day", label: "When", type: "select", options: ["anytime", "morning", "afternoon", "evening"], default: "anytime" },
    ],
  },
  {
    key: "decisions",
    label: "Open decisions",
    singular: "decision",
    module: "today",
    titleLabel: "Decision",
    doneVerb: "Decided",
    dueLabel: "Decide by",
    fields: [
      { name: "options", label: "Options", type: "longtext" },
      { name: "decision", label: "Decision", type: "text" },
    ],
  },
  // ── Schedule ─────────────────────────────────────────────────────────────
  {
    key: "shifts",
    label: "Work shifts",
    singular: "shift",
    module: "schedule",
    titleLabel: "Label",
    doneVerb: "Worked",
    dueLabel: "Date",
    fields: [
      { name: "shift_type", label: "Shift", type: "select", options: ["day", "swing", "night", "off"], default: "day" },
      { name: "start_time", label: "Start", type: "time" },
      { name: "end_time", label: "End", type: "time" },
      { name: "location", label: "Location", type: "text" },
    ],
  },
  {
    key: "events",
    label: "Events & reminders",
    singular: "event",
    module: "schedule",
    titleLabel: "Event",
    doneVerb: "Done",
    dueLabel: "Date",
    fields: [
      { name: "kind", label: "Type", type: "select", options: ["event", "appointment", "reminder", "birthday", "deadline"], default: "event" },
      { name: "time", label: "Time", type: "time" },
      { name: "end_time", label: "Ends", type: "time" },
      { name: "location", label: "Location", type: "text" },
      { name: "remind_days", label: "Remind (days before)", type: "text", default: "2,1", hint: "Comma separated, e.g. 2,1" },
      recurrence("none"),
    ],
  },
  // ── Money ────────────────────────────────────────────────────────────────
  {
    key: "accounts",
    label: "Accounts",
    singular: "account",
    module: "money",
    titleLabel: "Account",
    doneVerb: "Closed",
    dueLabel: null,
    fields: [
      { name: "balance", label: "Balance", type: "money", default: 0 },
      { name: "kind", label: "Type", type: "select", options: ["checking", "savings", "cash", "credit", "investment"], default: "checking" },
      { name: "institution", label: "Institution", type: "text" },
    ],
  },
  {
    key: "bills",
    label: "Bills",
    singular: "bill",
    module: "money",
    titleLabel: "Bill",
    doneVerb: "Paid",
    dueLabel: "Due",
    recurring: { from: "due", defaultRule: "monthly" },
    fields: [
      { name: "amount", label: "Amount", type: "money" },
      recurrence("monthly"),
      { name: "autopay", label: "Autopay", type: "bool", default: false },
      { name: "account", label: "Paid from", type: "ref", ref: "accounts" },
      { name: "category", label: "Category", type: "text" },
      { name: "last_paid_amount", label: "Last paid amount", type: "money" },
    ],
  },
  {
    key: "debts",
    label: "Debts",
    singular: "debt",
    module: "money",
    titleLabel: "Debt",
    doneVerb: "Payment made",
    dueLabel: "Payment due",
    recurring: { from: "due", defaultRule: "monthly" },
    fields: [
      { name: "balance", label: "Balance", type: "money" },
      { name: "min_payment", label: "Minimum", type: "money" },
      { name: "apr", label: "APR %", type: "number" },
      recurrence("monthly"),
      { name: "lender", label: "Lender", type: "text" },
      { name: "last_paid_amount", label: "Last paid amount", type: "money" },
    ],
  },
  {
    key: "income",
    label: "Paydays",
    singular: "payday",
    module: "money",
    titleLabel: "Income",
    doneVerb: "Received",
    dueLabel: "Next payday",
    recurring: { from: "due", defaultRule: "biweekly" },
    fields: [
      { name: "amount", label: "Amount", type: "money" },
      recurrence("biweekly"),
      { name: "account", label: "Deposits to", type: "ref", ref: "accounts" },
    ],
  },
  // ── Cleaning ─────────────────────────────────────────────────────────────
  {
    key: "chores",
    label: "Chores",
    singular: "chore",
    module: "cleaning",
    titleLabel: "Chore",
    doneVerb: "Done",
    dueLabel: "Next due",
    recurring: { from: "done", defaultRule: "weekly" },
    fields: [
      recurrence("weekly"),
      { name: "room", label: "Room", type: "text" },
      { name: "minutes", label: "Minutes", type: "number" },
      { name: "off_days_only", label: "Schedule on off days", type: "bool", default: true },
    ],
  },
  // ── Car ──────────────────────────────────────────────────────────────────
  {
    key: "vehicles",
    label: "Vehicles",
    singular: "vehicle",
    module: "car",
    titleLabel: "Name",
    doneVerb: "Sold",
    dueLabel: null,
    fields: [
      { name: "year", label: "Year", type: "number" },
      { name: "make", label: "Make", type: "text" },
      { name: "model", label: "Model", type: "text" },
      { name: "mileage", label: "Mileage", type: "number" },
      { name: "mileage_date", label: "Mileage as of", type: "date" },
    ],
  },
  {
    key: "maintenance",
    label: "Maintenance schedule",
    singular: "maintenance item",
    module: "car",
    titleLabel: "Service",
    doneVerb: "Serviced",
    dueLabel: "Next due",
    recurring: { from: "done", defaultRule: "none" },
    fields: [
      { name: "vehicle_id", label: "Vehicle", type: "ref", ref: "vehicles" },
      {
        name: "kind",
        label: "Type",
        type: "select",
        options: ["oil", "tires", "rotation", "air_filter", "cabin_filter", "brakes", "battery", "wipers", "inspection", "registration", "other"],
        default: "other",
      },
      { name: "interval_miles", label: "Every (miles)", type: "number" },
      { name: "interval_months", label: "Every (months)", type: "number" },
      { name: "due_mileage", label: "Due at mileage", type: "number" },
      { name: "last_date", label: "Last done", type: "date" },
      { name: "last_mileage", label: "Last mileage", type: "number" },
    ],
  },
  {
    key: "service_log",
    label: "Service log",
    singular: "service record",
    module: "car",
    titleLabel: "Service",
    doneVerb: "",
    dueLabel: "Date",
    log: true,
    fields: [
      { name: "vehicle_id", label: "Vehicle", type: "ref", ref: "vehicles" },
      { name: "kind", label: "Type", type: "text" },
      { name: "mileage", label: "Mileage", type: "number" },
      { name: "cost", label: "Cost", type: "money" },
      { name: "shop", label: "Shop", type: "text" },
    ],
  },
  // ── Fitness ──────────────────────────────────────────────────────────────
  {
    key: "weigh_ins",
    label: "Weigh-ins",
    singular: "weigh-in",
    module: "fitness",
    titleLabel: "Note",
    doneVerb: "",
    dueLabel: "Date",
    log: true,
    fields: [
      { name: "weight", label: "Weight (lb)", type: "number" },
      { name: "body_fat", label: "Body fat %", type: "number" },
    ],
  },
  {
    key: "fitness_tests",
    label: "Fitness tests",
    singular: "fitness test",
    module: "fitness",
    titleLabel: "Test",
    doneVerb: "",
    dueLabel: "Date",
    log: true,
    fields: [
      { name: "run_time", label: "Run time (mm:ss)", type: "text" },
      { name: "run_distance", label: "Run distance (mi)", type: "number" },
      { name: "pushups", label: "Push-ups", type: "number" },
      { name: "situps", label: "Sit-ups", type: "number" },
    ],
  },
  {
    key: "fitness_goals",
    label: "Fitness goals",
    singular: "fitness goal",
    module: "fitness",
    titleLabel: "Goal",
    doneVerb: "Achieved",
    dueLabel: "Target date",
    fields: [
      { name: "metric", label: "Metric", type: "select", options: ["weight", "body_fat", "pushups", "situps", "run_time"], default: "weight" },
      { name: "target", label: "Target", type: "text", hint: "Number, or mm:ss for run time" },
      { name: "start_value", label: "Starting value", type: "text" },
    ],
  },
  // ── Goals & tasks ────────────────────────────────────────────────────────
  {
    key: "goals",
    label: "Goals",
    singular: "goal",
    module: "goals",
    titleLabel: "Goal",
    doneVerb: "Achieved",
    dueLabel: "Target date",
    fields: [
      { name: "progress", label: "Progress %", type: "number", default: 0 },
      { name: "category", label: "Category", type: "text" },
    ],
  },
  {
    key: "tasks",
    label: "Tasks",
    singular: "task",
    module: "goals",
    titleLabel: "Task",
    doneVerb: "Done",
    dueLabel: "Due",
    fields: [
      { name: "priority", label: "Priority", type: "select", options: ["low", "normal", "high"], default: "normal" },
      { name: "goal_id", label: "Goal", type: "ref", ref: "goals" },
    ],
  },
];

export const COLLECTION_MAP: Record<string, CollectionDef> = Object.fromEntries(COLLECTIONS.map((c) => [c.key, c]));

/** Columns every record has, regardless of collection. */
export const CORE_FIELDS = ["id", "collection", "title", "done", "done_at", "last_done", "due_date", "comment", "created_at", "updated_at"] as const;

export interface RecordItem {
  id: string;
  collection: string;
  title: string;
  done: boolean;
  done_at: string | null;
  last_done: string | null;
  due_date: string | null;
  comment: string;
  created_at: string;
  updated_at: string;
  [field: string]: unknown;
}

export interface ActivityEntry {
  id: number;
  batch_id: string;
  ts: string;
  source: string;
  actor: string | null;
  action: string;
  collection: string | null;
  record_id: string | null;
  summary: string;
  undone_at: string | null;
  before?: RecordItem | null;
  after?: RecordItem | null;
}

export interface AppState {
  today: string;
  timezone: string;
  records: Record<string, RecordItem[]>;
  updated: Record<string, string | null>;
}
