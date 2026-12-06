import { useState } from 'react';

function getSimulatedResponse(query: string): string {
  const q = query.toLowerCase();
  if (q.includes('onion')) {
    return 'Simulated Insight: Onion mandi wholesale prices are averaging ₹24–27/kg across Hubballi and Bengaluru with steady commercial demand.';
  }
  if (q.includes('potato')) {
    return 'Simulated Insight: Potato Grade A lots are trading around ₹21–24/kg with low spoilage along cold-chain corridors.';
  }
  if (q.includes('escrow') || q.includes('payment') || q.includes('refund')) {
    return 'Simulated Insight: Payments are captured into the simulated escrow ledger, held while in transit, and released by an Admin once marked DELIVERED (or refunded on cancellation).';
  }
  if (q.includes('route') || q.includes('transport') || q.includes('logistics') || q.includes('delivery')) {
    return 'Simulated Insight: Kolar → Bengaluru shipments via NH44/NH75 consolidate well at FPO hubs to reduce deadhead transit distance.';
  }
  if (q.includes('quality') || q.includes('grade')) {
    return 'Simulated Insight: Grade A produce (<3% defect tolerance) typically commands a 12–18% premium with institutional buyers.';
  }
  return `Simulated Insight for "${query}": Local Karnataka mandis show strong Grade A Tomato demand at ₹28–31/kg. Use Requirements & Matches to connect with verified counterparties.`;
}

export function ChatAssistant() {
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState<string[]>([]);

  const handleSendChat = () => {
    if (!chatInput.trim()) return;
    const q = chatInput.trim();
    setChatInput('');
    setChatHistory(prev => [
      ...prev,
      `User: ${q}`,
      getSimulatedResponse(q)
    ]);
  };

  return (
    <div className="chat">
      <button
        type="button"
        className="chathead"
        style={{ width: '100%', textAlign: 'left', border: 0, cursor: 'pointer' }}
        onClick={() => setMobileChatOpen(!mobileChatOpen)}
        aria-expanded={mobileChatOpen}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>✦ Farmer Connect Assistant (Simulation)</span>
          <span className="mobile-only">{mobileChatOpen ? '▼' : '▲'}</span>
        </div>
      </button>
      <div className={`chatbody ${mobileChatOpen ? 'open' : ''}`}>
        <div className="bubble">
          Ask about crop prices, escrow settlement, transport routes, or quality grading. (Simulated prototype responses only — no live AI or real transactions.)
        </div>
        {chatHistory.map((msg, i) => (
          <div key={`${i}-${msg.slice(0, 12)}`} className="bubble">
            {msg}
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input
            aria-label="Ask Farmer Connect Assistant"
            placeholder="Ask about crops, routes, or escrow..."
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') handleSendChat();
            }}
          />
          <button type="button" className="btn" style={{ padding: '8px 12px' }} onClick={handleSendChat}>
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
