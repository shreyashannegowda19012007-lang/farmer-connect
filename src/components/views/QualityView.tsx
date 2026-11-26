import { useState } from 'react';
import { KPI } from '../KPI';

export function QualityView({
  onError,
}: {
  onError: (msg: string) => void;
}) {
  const [qaFileSelected, setQaFileSelected] = useState(false);
  const [qaAnalyzed, setQaAnalyzed] = useState(false);

  return (
    <section className="grid2">
      <div className="card">
        <h3>Computer Vision Quality Grading</h3>
        <p className="muted">Upload crop photo for simulated AI defect detection and grade classification.</p>
        <div className="field" style={{ marginTop: 12 }}>
          <label style={{ marginBottom: 8 }}>Produce Image</label>
          <input type="file" accept="image/*" onChange={e => setQaFileSelected(!!e.target.files?.length)} />
        </div>
        <button
          type="button"
          className="btn"
          style={{ marginTop: 18 }}
          onClick={() => {
            if (!qaFileSelected) onError('Please choose an image file first.');
            else { onError(''); setQaAnalyzed(true); }
          }}
        >
          Analyze Produce
        </button>
      </div>
      {qaAnalyzed && (
        <div className="card">
          <span className="demo">AI COMPUTER VISION REPORT</span>
          <h2 style={{ fontFamily: 'Fraunces', margin: '8px 0' }}>Tomato · Grade A Confirmed</h2>
          <div className="metric-row">
            <KPI label="Quality Score" value="94/100" trend="Premium" />
            <KPI label="Defect Rate" value="2.1%" trend="Low" />
            <KPI label="Maturity Index" value="Optimal" trend="Ready" />
          </div>
          <p className="muted" style={{ marginTop: 18 }}>
            Meets commercial grade export standards. Certified by simulation engine.
          </p>
        </div>
      )}
    </section>
  );
}
