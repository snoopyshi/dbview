type ConfirmDialogProps = {
  title?: string;
  description?: string;
  statements?: string[];
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({
  title = "确认执行破坏性语句",
  description = "以下语句需要确认后才会发送到服务器：",
  statements,
  confirmLabel = "确认执行",
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <div className="overlay" role="presentation" onClick={onCancel}>
      <div
        className="dialog"
        role="dialog"
        aria-labelledby="confirm-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-head">
          <div className="dialog-title" id="confirm-dialog-title">
            {title}
          </div>
        </div>
        <div className="dialog-body">
          <div className="dialog-sub" style={{ marginTop: 0 }}>
            {description}
          </div>
          {statements ? (
            <div className="code-list">
              {statements.map((stmt, i) => (
                <div key={`${i}-${stmt}`}>
                  {i + 1}. {stmt};
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div className="dialog-foot">
          <div className="dialog-foot-right">
            <button type="button" className="btn btn-outline" onClick={onCancel}>
              取消
            </button>
            <button type="button" className="btn btn-danger" onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
