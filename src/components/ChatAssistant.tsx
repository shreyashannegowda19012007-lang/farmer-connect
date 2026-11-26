import { useState } from 'react';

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
      `AI: For "${q}", Karnataka local mandis report high tomato demand at ₹29–31/kg. Recommended route via NH44 reduces transit time by 42 minutes.`
    ]);
  };

  return (
    <div className="chat">
      <div
        className="chathead"
        style={{ cursor: 'pointer' }}
        onClick={() => setMobileChatOpen(!mobileChatOpen)}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>✦ AgriFlow Assistant (Simulation)</span>
          <span className="mobile-only">{mobileChatOpen ? '▼' : '▲'}</span>
        </div>
      </div>
      <div className={`chatbody ${mobileChatOpen ? 'open' : ''}`}>
        <div className="bubble">
          Ask about market prices, buyers, transport routes, or demand trends.
        </div>
        {chatHistory.map((msg, i) => (
          <div key={i} className="bubble">
            {msg}
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input
            placeholder="Ask about crops or prices..."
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
