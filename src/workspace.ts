import type { ConsoleTabState } from "./consoleTabs.ts";
import { createConsoleTab, resetConsoleTabSeq } from "./consoleTabs.ts";

export type WorkspaceTab = {
  id: string;
  title: string;
  sql: string;
};

export type WorkspaceFile = {
  tabs: WorkspaceTab[];
  activeTabId: string;
};

export type RestoredWorkspace = {
  tabs: ConsoleTabState[];
  activeTabId: string;
};

function isWorkspaceTab(value: unknown): value is WorkspaceTab {
  if (!value || typeof value !== "object") return false;
  const tab = value as Record<string, unknown>;
  return (
    typeof tab.id === "string" &&
    tab.id.trim() !== "" &&
    typeof tab.title === "string" &&
    typeof tab.sql === "string"
  );
}

export function parseWorkspaceFile(value: unknown): WorkspaceFile | null {
  if (!value || typeof value !== "object") return null;
  const file = value as Record<string, unknown>;
  if (!Array.isArray(file.tabs) || typeof file.activeTabId !== "string") return null;
  const tabs = file.tabs.filter(isWorkspaceTab);
  if (tabs.length === 0) return null;
  return { tabs, activeTabId: file.activeTabId };
}

function adoptTabIds(tabs: ConsoleTabState[]) {
  let max = 0;
  for (const tab of tabs) {
    const match = /^query-(\d+)$/.exec(tab.id);
    if (!match) continue;
    max = Math.max(max, Number(match[1]));
  }
  resetConsoleTabSeq(Math.max(1, max + 1));
}

export function restoreWorkspaceTabs(payload: unknown): RestoredWorkspace {
  const parsed = parseWorkspaceFile(payload);
  if (!parsed) {
    resetConsoleTabSeq(1);
    const tab = createConsoleTab();
    return { tabs: [tab], activeTabId: tab.id };
  }

  const tabs = parsed.tabs.map((saved) => ({
    id: saved.id,
    title: saved.title.trim() || "查询",
    sql: saved.sql,
    resultView: { kind: "empty" as const },
  }));
  adoptTabIds(tabs);
  const activeTabId = tabs.some((tab) => tab.id === parsed.activeTabId)
    ? parsed.activeTabId
    : tabs[0].id;
  return { tabs, activeTabId };
}

export function workspaceFromTabs(tabs: ConsoleTabState[], activeTabId: string): WorkspaceFile {
  return {
    tabs: tabs.map((tab) => ({
      id: tab.id,
      title: tab.title,
      sql: tab.sql,
    })),
    activeTabId,
  };
}
