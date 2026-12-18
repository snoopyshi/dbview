export type ConsoleTabSummary = {
  id: string;
  title: string;
};

type ConsoleTabsProps = {
  tabs: ConsoleTabSummary[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
};

export function ConsoleTabs({
  tabs,
  activeId,
  onSelect,
  onClose,
  onNew,
  onRename,
}: ConsoleTabsProps) {
  return (
    <div className="console-tabs" role="tablist" aria-label="SQL 控制台">
      <div className="console-tabs-list">
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <div key={tab.id} className={`console-tab${active ? " active" : ""}`} role="presentation">
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="console-tab-title"
                onClick={() => onSelect(tab.id)}
                onDoubleClick={() => {
                  const next = window.prompt("重命名查询标签", tab.title);
                  if (next == null) return;
                  const trimmed = next.trim();
                  if (trimmed) onRename(tab.id, trimmed);
                }}
                title="双击重命名"
              >
                {tab.title}
              </button>
              <button
                type="button"
                className="console-tab-close"
                aria-label={`关闭 ${tab.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.id);
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" className="btn btn-outline btn-compact console-tab-new" onClick={onNew}>
        +
      </button>
    </div>
  );
}
