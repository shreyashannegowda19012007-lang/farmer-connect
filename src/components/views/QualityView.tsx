import { useState, useRef } from 'react';
import { KPI } from '../KPI';

export function QualityView({
  onError,
}: {
  onError: (msg: string) => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [qaAnalyzed, setQaAnalyzed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleClear = () => {
    setSelectedFile(null);
    setQaAnalyzed(false);
    onError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <section className="grid2">
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>Computer Vision Quality Grading</h3>
          <span className="demo">PROTOTYPE · SIMULATED AI</span>
        </div>
        <p className="muted">Upload crop photo for simulated AI defect detection and grade classification (no live ML model).</p>
        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="quality-file-input" style={{ marginBottom: 8 }}>Produce Image</label>
          <input
            id="quality-file-input"
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={e => {
              const file = e.target.files?.[0] || null;
              setSelectedFile(file);
              setQaAnalyzed(false);
              if (file) onError('');
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!selectedFile) onError('Please choose an image file first.');
              else {
                onError('');
                setQaAnalyzed(true);
              }
            }}
          >
            Analyze Produce
          </button>
          {selectedFile && (
            <button type="button" className="btn light" onClick={handleClear}>
              Clear File
            </button>
          )}
        </div>
      </div>
      {qaAnalyzed && selectedFile && (
        <div className="card">
          <span className="demo">AI COMPUTER VISION REPORT (SIMULATION)</span>
          <h2 style={{ fontFamily: 'Fraunces', margin: '8px 0' }}>
            Sample: {selectedFile.name} · Grade A Confirmed
          </h2>
          <p className="muted" style={{ margin: '0 0 14px' }}>
            File size: {(selectedFile.size / 1024).toFixed(1)} KB ({selectedFile.type || 'image'})
          </p>
          <div className="metric-row cols3">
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
