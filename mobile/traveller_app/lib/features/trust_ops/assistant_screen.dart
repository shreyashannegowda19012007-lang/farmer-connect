import 'package:flutter/material.dart';
import '../../core/api_client.dart';

class AssistantScreen extends StatefulWidget {
  const AssistantScreen({super.key, required this.apiClient});

  final TravellerApiClient apiClient;

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends State<AssistantScreen> {
  final List<Map<String, String>> _messages = [];
  final _ctrl = TextEditingController();
  String? _conversationId;
  String _modeBadge = 'GROUNDED DB FALLBACK';
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _send([String? overrideText]) async {
    final text = (overrideText ?? _ctrl.text).trim();
    if (text.isEmpty || _sending) return;
    if (overrideText == null) _ctrl.clear();

    setState(() {
      _messages.add({'sender': 'USER', 'content': text});
      _sending = true;
      _error = null;
    });

    try {
      final res = await widget.apiClient.postJson('/ai/assistant/chat', {
        'message': text,
        if (_conversationId != null) 'conversationId': _conversationId,
      });
      if (!mounted) return;
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final msg = data['message'] as Map<String, dynamic>? ?? const {};
      final mode = (data['mode'] ?? 'FALLBACK_SIMULATION').toString();
      setState(() {
        _conversationId = data['conversationId']?.toString() ?? _conversationId;
        _modeBadge = mode == 'LIVE_AI' ? 'LIVE AI' : 'GROUNDED DB FALLBACK';
        _messages.add({
          'sender': 'ASSISTANT',
          'content': (msg['content'] ?? 'No response returned.').toString(),
        });
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Corridor Assistant'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: Chip(
              key: const Key('assistant_mode_chip'),
              label: Text(_modeBadge, style: const TextStyle(fontSize: 10)),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(10),
            child: Wrap(
              spacing: 8,
              children: ['My active orders', 'Tomato price trend', 'NH275 route tips']
                  .map(
                    (prompt) => ActionChip(
                      label: Text(prompt, style: const TextStyle(fontSize: 12)),
                      onPressed: () => _send(prompt),
                    ),
                  )
                  .toList(),
            ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C))),
            ),
          Expanded(
            child: ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: _messages.length,
              itemBuilder: (ctx, i) {
                final m = _messages[i];
                final isUser = m['sender'] == 'USER';
                return Align(
                  alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: isUser ? const Color(0xFFDCFCE7) : const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(m['content'] ?? ''),
                  ),
                );
              },
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('assistant_input'),
                      controller: _ctrl,
                      decoration: const InputDecoration(
                        hintText: 'Ask about your orders, trips, or prices...',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    key: const Key('assistant_send_btn'),
                    onPressed: _sending ? null : _send,
                    child: const Text('Send'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
