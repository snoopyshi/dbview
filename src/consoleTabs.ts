import type { ResultView } from "./components/ResultsPanel.tsx";
import { DEFAULT_SQL } from "./mock/data.ts";

export type ConsoleTabState = {
  id: string;
  title: string;
  sql: string;
  resultView: ResultView;
};

let tabSeq = 1;

export function nextConsoleTabId(): string {
  const id = `query-${tabSeq}`;
  tabSeq += 1;
  return id;
}

export function createConsoleTab(options?: {
  title?: string;
  sql?: string;
  resultView?: ResultView;
}): ConsoleTabState {
  const id = nextConsoleTabId();
  const ordinal = Number(id.replace("query-", "")) || 1;
  return {
    id,
    title: options?.title ?? `查询 ${ordinal}`,
    sql: options?.sql ?? DEFAULT_SQL,
    resultView: options?.resultView ?? { kind: "empty" },
  };
}

export function resetConsoleTabSeq(next = 1) {
  tabSeq = next;
}
