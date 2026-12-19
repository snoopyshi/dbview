import { useEffect, useRef, useState } from "react";

type WindowMenuProps = {
  onOpenEditorFont: () => void;
  onOpenMcpInfo: () => void;
};

export function WindowMenu({ onOpenEditorFont, onOpenMcpInfo }: WindowMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="menu-bar" ref={rootRef}>
      <div className="menu">
        <button
          type="button"
          className={`menu-trigger${open ? " open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          视图
        </button>
        {open ? (
          <div className="menu-pop" role="menu">
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onOpenMcpInfo();
              }}
            >
              本机 MCP…
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                onOpenEditorFont();
              }}
            >
              编辑器字体…
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
