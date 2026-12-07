import 'package:flutter/material.dart';
import 'trust_ops_models.dart';
import 'trust_ops_repository.dart';

class OrderChatScreen extends StatefulWidget {
  const OrderChatScreen({
    super.key,
    required this.orderId,
    required this.cropName,
    required this.repository,
  });

  final String orderId;
  final String cropName;
  final TravellerTrustOpsRepository repository;

  @override
  State<OrderChatScreen> createState() => _OrderChatScreenState();
}

class _OrderChatScreenState extends State<OrderChatScreen> {
  final TextEditingController _msgCtrl = TextEditingController();
  List<ChatMessageModel> _messages = const [];
  String _roomStatus = 'ACTIVE';
  MaskedCallSessionModel? _callSession;
  String? _notice;
  String? _error;
  bool _loading = true;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.repository.fetchOrderChat(widget.orderId);
      if (!mounted) return;
      setState(() {
        _roomStatus = res.roomStatus;
        _messages = res.messages;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final text = _msgCtrl.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() {
      _sending = true;
      _error = null;
      _notice = null;
    });
    try {
      final res = await widget.repository.sendChatMessage(widget.orderId, text);
      if (!mounted) return;
      setState(() {
        _messages = [..._messages, res.message];
        _msgCtrl.clear();
        if (res.redacted) {
          _notice = 'Contact details automatically masked for privacy.';
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _startMaskedCall() async {
    setState(() => _error = null);
    try {
      final session = await widget.repository.startMaskedCall(widget.orderId);
      if (!mounted) return;
      setState(() => _callSession = session);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('Pickup Chat · ${widget.cropName}'),
        actions: [
          IconButton(
            key: const Key('masked_call_btn'),
            tooltip: 'Call via Masked Number',
            onPressed: _startMaskedCall,
            icon: const Icon(Icons.phone_in_talk),
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            color: const Color(0xFFEAF4EC),
            child: const Text(
              'Privacy active: phone numbers and emails are automatically hidden in chat.',
              style: TextStyle(fontSize: 12),
            ),
          ),
          if (_callSession != null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              color: const Color(0xFFF0FDF4),
              child: Text(
                'Masked Bridge: ${_callSession!.virtualNumber} (${_callSession!.disclaimer})',
                style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
              ),
            ),
          if (_notice != null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              color: const Color(0xFFFFF7ED),
              child: Text(_notice!, style: const TextStyle(fontSize: 12, color: Color(0xFF9A3412))),
            ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(8),
              child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
            ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : ListView.builder(
                    padding: const EdgeInsets.all(12),
                    itemCount: _messages.length,
                    itemBuilder: (_, idx) {
                      final m = _messages[idx];
                      return Card(
                        margin: const EdgeInsets.only(bottom: 8),
                        child: ListTile(
                          title: Text('${m.senderName} (${m.senderRole})', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(m.body),
                              if (m.originalRedacted)
                                const Text('Privacy mask applied', style: TextStyle(fontSize: 10, color: Colors.orange)),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
          if (_roomStatus == 'ACTIVE')
            Padding(
              padding: const EdgeInsets.all(10),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('chat_message_input'),
                      controller: _msgCtrl,
                      decoration: const InputDecoration(hintText: 'Coordinate pickup stall & arrival...'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    key: const Key('chat_send_btn'),
                    onPressed: _sending ? null : _send,
                    child: const Icon(Icons.send),
                  ),
                ],
              ),
            )
          else
            const Padding(
              padding: EdgeInsets.all(12),
              child: Text('Chat closed 48 hours after order completion.'),
            ),
        ],
      ),
    );
  }
}
