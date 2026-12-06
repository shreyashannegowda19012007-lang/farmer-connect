export function ConfirmModal({
  title,
  message,
  confirmLabel = 'Confirm',
  loading = false,
  danger = true,
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
      <div className="modal-box">
        <div className="modal-header">
          <h3 id="confirm-modal-title">{title}</h3>
          <button type="button" className="close-btn" aria-label="Close confirmation" onClick={onCancel}>
            ×
          </button>
        </div>
        <p className="muted" style={{ margin: '0 0 22px', fontSize: 14, lineHeight: 1.5 }}>
          {message}
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn light" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button
            type="button"
            className="btn"
            style={danger ? { background: '#ba3d2d' } : undefined}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
