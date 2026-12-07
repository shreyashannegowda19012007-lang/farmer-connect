import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, apiUpload } from '../../lib/api';
import { QualityAssessmentItem } from '../../types';
import { KPI } from '../KPI';

export function QualityView({
  onError,
}: {
  onError: (msg: string) => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [cropHint, setCropHint] = useState('Tomato');
  const [result, setResult] = useState<QualityAssessmentItem | null>(null);
  const [disclosure, setDisclosure] = useState('');
  const [history, setHistory] = useState<QualityAssessmentItem[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch('/ai/quality/history');
      setHistory(res.data?.assessments || []);
    } catch {
      // Non-fatal history read
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleClear = () => {
    setSelectedFile(null);
    setResult(null);
    setDisclosure('');
    onError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleAnalyze = async () => {
    if (!selectedFile) {
      onError('Please choose an image file first.');
      return;
    }
    setAnalyzing(true);
    onError('');
    try {
      const formData = new FormData();
      formData.append('image', selectedFile);
      if (cropHint.trim()) {
        formData.append('cropHint', cropHint.trim());
      }
      const res = await apiUpload('/ai/quality/assess', formData);
      setResult(res.data?.assessment || null);
      setDisclosure(res.data?.disclosure || '');
      await loadHistory();
    } catch (e: any) {
      onError(e.message || 'Quality analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const isLiveAi = result ? result.mode === 'LIVE_AI' : false;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <section className="grid2">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>Computer Vision Quality Grading</h3>
            {isLiveAi ? (
              <span className="badge green">LIVE AI VISION ({result?.provider})</span>
            ) : (
              <span className="demo">IMAGE ANALYSIS FALLBACK · SIMULATED AI</span>
            )}
          </div>
          <p className="muted">
            Upload a real JPEG, PNG, or WebP produce image for hosted Vision API or Sharp pixel/color/texture grading and defect assessment.
          </p>

          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="quality-crop-hint">Crop Hint (Optional)</label>
            <select id="quality-crop-hint" value={cropHint} onChange={e => setCropHint(e.target.value)}>
              <option value="Tomato">Tomato</option>
              <option value="Onion">Onion</option>
              <option value="Potato">Potato</option>
              <option value="Mango">Mango</option>
              <option value="Guava">Guava</option>
              <option value="Papaya">Papaya</option>
              <option value="Watermelon">Watermelon</option>
            </select>
          </div>

          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="quality-file-input" style={{ marginBottom: 8 }}>Produce Image (JPEG / PNG / WebP)</label>
            <input
              id="quality-file-input"
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={e => {
                const file = e.target.files?.[0] || null;
                setSelectedFile(file);
                setResult(null);
                if (file) onError('');
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              disabled={analyzing}
              onClick={() => void handleAnalyze()}
            >
              {analyzing ? 'Analyzing Image...' : 'Analyze Produce'}
            </button>
            {(selectedFile || result) && (
              <button type="button" className="btn light" onClick={handleClear}>
                Clear File
              </button>
            )}
          </div>
        </div>

        {result && (
          <div className="card" data-testid="quality-report-card">
            {isLiveAi ? (
              <span className="badge green">LIVE VISION QUALITY REPORT</span>
            ) : (
              <span className="demo">AI VISION REPORT (FALLBACK SIMULATION)</span>
            )}
            <h2 style={{ fontFamily: 'Fraunces', margin: '8px 0' }}>
              {result.predictedCrop} · Grade {result.predictedGrade}
            </h2>
            <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>
              Model: <b>{result.modelVersion}</b> ({result.provider}) · Latency: <b>{result.latencyMs}ms</b>
            </p>
            <div className="metric-row cols3">
              <KPI label="Freshness Score" value={`${result.freshnessScore}/100`} trend={`Grade ${result.predictedGrade}`} />
              <KPI label="Confidence" value={`${Math.round(result.confidenceScore * 100)}%`} trend={result.mode} />
              <KPI
                label="Defect Tags"
                value={String(Array.isArray(result.defectTags) ? result.defectTags.length : 0)}
                trend={(result.defectTags || []).join(', ')}
              />
            </div>
            {disclosure && (
              <p className="muted" style={{ marginTop: 14, fontSize: 12 }}>
                {disclosure}
              </p>
            )}
          </div>
        )}
      </section>

      {history.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Recent Quality Assessments</h3>
          <div className="tablewrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Crop</th>
                  <th>Predicted Grade</th>
                  <th>Freshness</th>
                  <th>Confidence</th>
                  <th>Mode / Provider</th>
                  <th>Inspector Ground Truth</th>
                </tr>
              </thead>
              <tbody>
                {history.slice(0, 8).map(item => (
                  <tr key={item.id}>
                    <td>{item.predictedCrop}</td>
                    <td><span className="badge green">Grade {item.predictedGrade}</span></td>
                    <td>{item.freshnessScore}/100</td>
                    <td>{Math.round(item.confidenceScore * 100)}%</td>
                    <td><code>{item.mode}</code> ({item.provider})</td>
                    <td>{item.groundTruthGrade ? `Grade ${item.groundTruthGrade}` : 'Pending'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
