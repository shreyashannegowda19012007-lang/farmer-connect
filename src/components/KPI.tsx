export function KPI({ label, value, trend }: { label: string; value: string; trend: string }) {
  return (
    <div className="card">
      <span className="muted">{label}</span>
      <div className="stat">{value}</div>
      <span className="trend">{trend}</span>
    </div>
  );
}
