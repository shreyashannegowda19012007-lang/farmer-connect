import { useState } from 'react';
import { apiFetch } from '../lib/api';

interface ChatLine {
  id: string;
  sender: 'USER' | 'ASSISTANT';
  content: string;
}

export function ChatAssistant() {
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [modeLabel, setModeLabel] = useState('GROUNDED FALLBACK');
  const [loading, setLoading] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatLine[]>([]);

  const sendMessage = async (textOverride?: string) => {
    const q = (textOverride ?? chatInput).trim();
    if (!q || loading) return;
    if (!textOverride) setChatInput('');

    const tempUserId = `u-${Date.now()}`;
    setChatHistory(prev => [...prev, { id: tempUserId, sender: 'USER', content: q }]);
    setLoading(true);
    try {
      const res = await apiFetch('/ai/assistant/chat', {
        method: 'POST',
        data: { message: q, conversationId },
      });
      const payload = res.data;
      if (payload?.conversationId) setConversationId(payload.conversationId);
      setModeLabel(payload?.mode === 'LIVE_AI' ? `LIVE AI (${payload.provider})` : 'GROUNDED DB FALLBACK');
      setChatHistory(prev => [
        ...prev,
        {
          id: payload?.message?.id || `a-${Date.now()}`,
          sender: 'ASSISTANT',
          content: payload?.message?.content || 'Unable to fetch grounded assistant response.',
        },
      ]);
    } catch (e: any) {
      setChatHistory(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'ASSISTANT',
          content: e?.message || 'Assistant temporarily unavailable.',
        },
      ]);
    } finally {
      setLoading(false);
    }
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
          <span>✦ Farmer Connect Assistant ({modeLabel})</span>
          <span className="mobile-only">{mobileChatOpen ? '▼' : '▲'}</span>
        </div>
      </button>
      <div className={`chatbody ${mobileChatOpen ? 'open' : ''}`}>
        <div className="bubble">
          Context-aware assistant scoped cleanly to your orders, listings, trips, and real market price guidance (PII-scrubbed).
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          {['My active orders', 'Tomato price trend', 'NH275 route tips'].map(chip => (
            <button
              key={chip}
              type="button"
              className="btn light"
              style={{ fontSize: 11, padding: '3px 8px' }}
              disabled={loading}
              onClick={() => void sendMessage(chip)}
            >
              {chip}
            </button>
          ))}
        </div>
        {chatHistory.map(msg => (
          <div key={msg.id} className="bubble">
            <b>{msg.sender === 'USER' ? 'You' : 'Assistant'}:</b> {msg.content}
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input
            aria-label="Ask Farmer Connect Assistant"
            placeholder="Ask about your orders, prices, or routes..."
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void sendMessage();
            }}
          />
          <button
            type="button"
            className="btn"
            style={{ padding: '8px 12px' }}
            disabled={loading}
            onClick={() => void sendMessage()}
          >
            {loading ? '...' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
