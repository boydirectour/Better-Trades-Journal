import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchCloudJournal,
  JOURNAL_CHANGE_EVENT,
  mergeJournals,
  readLocalJournal,
  saveCloudJournal,
  writeLocalJournal,
  type CloudJournal,
  type JournalSnapshot,
} from "./journalCloud";

function snapshotsEqual(left: JournalSnapshot, right: JournalSnapshot) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => left[key] === right[key]);
}

export function useJournalCloudSync(
  userId: string,
  initial: CloudJournal,
) {
  const version = useRef(initial.version);
  const baseline = useRef(initial.payload);
  const syncing = useRef(false);
  const [status, setStatus] = useState("Cloud journal is up to date.");

  const syncNow = useCallback(async () => {
    if (syncing.current) return false;
    syncing.current = true;
    setStatus("Syncing your private journal…");
    try {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const remote = await fetchCloudJournal(userId);
        let local = readLocalJournal();

        if (remote && remote.version > version.current) {
          const merged = mergeJournals(
            baseline.current,
            local,
            remote.payload,
          );
          version.current = remote.version;
          baseline.current = remote.payload;
          if (!snapshotsEqual(local, merged)) writeLocalJournal(merged);
          local = merged;
          if (snapshotsEqual(local, remote.payload)) {
            setStatus("Cloud journal is up to date.");
            return true;
          }
        }

        if (snapshotsEqual(local, baseline.current)) {
          setStatus("Cloud journal is up to date.");
          return true;
        }

        const result = await saveCloudJournal(version.current, local);
        if (result.saved) {
          version.current = result.version;
          baseline.current = result.payload;
          setStatus("Cloud journal synced.");
          return true;
        }

        const merged = mergeJournals(
          baseline.current,
          readLocalJournal(),
          result.payload,
        );
        version.current = result.version;
        baseline.current = result.payload;
        if (!snapshotsEqual(readLocalJournal(), merged)) {
          writeLocalJournal(merged);
        }
      }
      throw new Error("The journal changed on another device repeatedly. Try syncing again.");
    } catch (error) {
      setStatus(`Cloud sync paused: ${String(error)}`);
      return false;
    } finally {
      syncing.current = false;
    }
  }, [userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void syncNow(), 0);
    let debounce: number | undefined;
    const scheduleSync = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => void syncNow(), 1_000);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void syncNow();
    };
    window.addEventListener(JOURNAL_CHANGE_EVENT, scheduleSync);
    window.addEventListener("online", handleVisibility);
    document.addEventListener("visibilitychange", handleVisibility);
    const interval = window.setInterval(() => void syncNow(), 15_000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(debounce);
      window.clearInterval(interval);
      window.removeEventListener(JOURNAL_CHANGE_EVENT, scheduleSync);
      window.removeEventListener("online", handleVisibility);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [syncNow]);

  return { status, syncNow };
}
