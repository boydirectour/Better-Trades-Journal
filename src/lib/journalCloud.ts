import { supabase } from "./supabase";

export type JournalSnapshot = Record<string, string | null>;

export type CloudJournal = {
  version: number;
  payload: JournalSnapshot;
};

const journalKeys = [
  "tj-theme",
  "tj-accent",
  "tj-range",
  "tj-sidebar-collapsed",
  "tj-trades",
  "tj-strategies",
  "tj-weekly-reviews",
  "tj-learning-center",
  "tj-accounts",
  "tj-active-account",
  "tj-deleted-trade-ids",
  "tj-settings",
];

export const JOURNAL_CHANGE_EVENT = "dirrtrades:journal-change";

export function readLocalJournal(): JournalSnapshot {
  return Object.fromEntries(
    journalKeys.map((key) => [key, localStorage.getItem(key)]),
  );
}

export function writeLocalJournal(snapshot: JournalSnapshot) {
  for (const key of journalKeys) {
    const value = snapshot[key];
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  window.dispatchEvent(new Event(JOURNAL_CHANGE_EVENT));
}

export function hasLocalJournal(snapshot: JournalSnapshot) {
  return journalKeys.some((key) => snapshot[key] !== null);
}

function parse(value: string | null): unknown {
  if (value == null) return undefined;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function mergeValue(base: unknown, local: unknown, remote: unknown): unknown {
  if (same(local, base)) return remote;
  if (same(remote, base) || same(local, remote)) return local;

  if (
    Array.isArray(local) &&
    Array.isArray(remote) &&
    (local.every(isIdentifiedObject) && remote.every(isIdentifiedObject))
  ) {
    const baseItems = new Map(
      (Array.isArray(base) ? base : [])
        .filter(isIdentifiedObject)
        .map((item) => [item.id, item]),
    );
    const localItems = new Map(local.map((item) => [item.id, item]));
    const remoteItems = new Map(remote.map((item) => [item.id, item]));
    const ids = new Set([...baseItems.keys(), ...localItems.keys(), ...remoteItems.keys()]);
    const merged = [];
    for (const id of ids) {
      const baseItem = baseItems.get(id);
      const localItem = localItems.get(id);
      const remoteItem = remoteItems.get(id);
      const item = mergeValue(baseItem, localItem, remoteItem);
      if (item !== undefined) merged.push(item);
    }
    return merged;
  }

  if (
    isObject(local) &&
    isObject(remote) &&
    (base === undefined || isObject(base))
  ) {
    const baseObject = isObject(base) ? base : {};
    const keys = new Set([
      ...Object.keys(baseObject),
      ...Object.keys(local),
      ...Object.keys(remote),
    ]);
    const merged: Record<string, unknown> = {};
    for (const key of keys) {
      const value = mergeValue(baseObject[key], local[key], remote[key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }

  return local;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdentifiedObject(
  value: unknown,
): value is Record<string, unknown> & { id: string } {
  return isObject(value) && typeof value.id === "string";
}

export function mergeJournals(
  base: JournalSnapshot,
  local: JournalSnapshot,
  remote: JournalSnapshot,
): JournalSnapshot {
  const merged: JournalSnapshot = {};
  for (const key of journalKeys) {
    const value = mergeValue(
      parse(base[key]),
      parse(local[key]),
      parse(remote[key]),
    );
    merged[key] = value === undefined ? null : JSON.stringify(value);
  }

  const deletedIds = new Set<string>();
  for (const snapshot of [base, local, remote]) {
    const ids = parse(snapshot["tj-deleted-trade-ids"]);
    if (Array.isArray(ids)) {
      for (const id of ids) if (typeof id === "string") deletedIds.add(id);
    }
  }
  if (deletedIds.size > 0) {
    merged["tj-deleted-trade-ids"] = JSON.stringify([...deletedIds]);
    const trades = parse(merged["tj-trades"]);
    if (Array.isArray(trades)) {
      merged["tj-trades"] = JSON.stringify(
        trades.filter(
          (trade) =>
            !isIdentifiedObject(trade) || !deletedIds.has(trade.id),
        ),
      );
    }
  }
  return merged;
}

export async function fetchCloudJournal(
  userId: string,
): Promise<CloudJournal | null> {
  if (!supabase) throw new Error("Cloud sync is not configured.");
  const { data, error } = await supabase
    .from("journal_snapshots")
    .select("version,payload")
    .eq("owner", userId)
    .maybeSingle();
  if (error) throw error;
  return data
    ? {
        version: Number(data.version),
        payload: (data.payload ?? {}) as JournalSnapshot,
      }
    : null;
}

export async function saveCloudJournal(
  expectedVersion: number,
  payload: JournalSnapshot,
): Promise<CloudJournal & { saved: boolean }> {
  if (!supabase) throw new Error("Cloud sync is not configured.");
  const { data, error } = await supabase.rpc("save_journal_snapshot", {
    p_expected_version: expectedVersion,
    p_payload: payload,
  });
  if (error) throw error;
  const result = data as {
    saved: boolean;
    version: number;
    payload: JournalSnapshot;
  } | null;
  if (!result || typeof result.version !== "number") {
    throw new Error("The cloud journal returned an invalid sync response.");
  }
  return {
    saved: result.saved,
    version: result.version,
    payload: result.payload ?? {},
  };
}
