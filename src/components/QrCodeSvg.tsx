import React from 'react';

/**
 * Deterministic lightweight SVG matrix representation of a handover qrToken
 * so the web portal requires zero heavy QR runtime dependencies.
 */
export function QrCodeSvg({ value, size = 112 }: { value: string; size?: number }) {
  const gridSize = 13;
  const cells: React.ReactElement[] = [];

  // Deterministic hash from token string to populate internal cells
  let seed = 2166136261;
  for (let i = 0; i < value.length; i++) {
    seed ^= value.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  const isFinderCell = (r: number, c: number) =>
    (r < 4 && c < 4) || (r < 4 && c >= gridSize - 4) || (r >= gridSize - 4 && c < 4);

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      let filled = false;
      if (isFinderCell(r, c)) {
        const localR = r >= gridSize - 4 ? r - (gridSize - 4) : r;
        const localC = c >= gridSize - 4 ? c - (gridSize - 4) : c;
        const border = localR === 0 || localR === 3 || localC === 0 || localC === 3;
        const center = (localR === 1 || localR === 2) && (localC === 1 || localC === 2);
        filled = border || center;
      } else {
        const bitHash = Math.imul(seed ^ (r * 31 + c * 17), 2654435761) >>> 0;
        filled = bitHash % 2 === 0;
      }
      if (filled) {
        cells.push(
          <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#143322" />
        );
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`-1 -1 ${gridSize + 2} ${gridSize + 2}`}
      role="img"
      aria-label={`Handover QR code for token ${value}`}
      style={{ background: '#ffffff', border: '1px solid #d7e3da', borderRadius: 6 }}
    >
      {cells}
    </svg>
  );
}
