import 'package:flutter/material.dart';
import 'trust_ops_models.dart';
import 'trust_ops_repository.dart';

class SupportScreen extends StatefulWidget {
  const SupportScreen({super.key, required this.repository});

  final TrustOpsRepository repository;

  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  final TextEditingController _subjectCtrl = TextEditingController();
  final TextEditingController _bodyCtrl = TextEditingController();
  List<DisputeModel> _disputes = const [];
  List<SupportTicketModel> _tickets = const [];
  bool _loading = true;
  String? _statusMsg;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _subjectCtrl.dispose();
    _bodyCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final d = await widget.repository.fetchMyDisputes();
      final t = await widget.repository.fetchMyTickets();
      if (!mounted) return;
      setState(() {
        _disputes = d;
        _tickets = t;
      });
    } catch (e) {
      if (mounted) setState(() => _statusMsg = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submitTicket() async {
    if (_subjectCtrl.text.trim().length < 4 || _bodyCtrl.text.trim().length < 5) return;
    try {
      final created = await widget.repository.createTicket(
        subject: _subjectCtrl.text.trim(),
        category: 'ORDER_ISSUE',
        body: _bodyCtrl.text.trim(),
      );
      _subjectCtrl.clear();
      _bodyCtrl.clear();
      if (mounted) {
        setState(() => _statusMsg = 'Ticket ${created.ticketCode} submitted');
      }
      await _load();
    } catch (e) {
      if (mounted) setState(() => _statusMsg = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Disputes & Support')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(14),
              children: [
                if (_statusMsg != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(_statusMsg!, style: const TextStyle(fontWeight: FontWeight.w600)),
                  ),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Open Support Ticket', style: TextStyle(fontWeight: FontWeight.w700)),
                        const SizedBox(height: 8),
                        TextField(
                          key: const Key('support_subject_input'),
                          controller: _subjectCtrl,
                          decoration: const InputDecoration(labelText: 'Subject'),
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          key: const Key('support_body_input'),
                          controller: _bodyCtrl,
                          maxLines: 2,
                          decoration: const InputDecoration(labelText: 'Issue Details'),
                        ),
                        const SizedBox(height: 8),
                        ElevatedButton(
                          key: const Key('support_submit_btn'),
                          onPressed: _submitTicket,
                          child: const Text('Submit Support Ticket'),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text('My Disputes (${_disputes.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                ..._disputes.map(
                  (d) => Card(
                    child: ListTile(
                      title: Text('${d.disputeCode} · ${d.reason}'),
                      subtitle: Text(d.description),
                      trailing: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(d.status, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 11)),
                          if (d.payoutStatus != null)
                            Text('Payout: ${d.payoutStatus}', style: const TextStyle(fontSize: 10)),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text('Support Tickets (${_tickets.length})', style: const TextStyle(fontWeight: FontWeight.w700)),
                ..._tickets.map(
                  (t) => Card(
                    child: ListTile(
                      title: Text('${t.ticketCode} · ${t.subject}'),
                      subtitle: Text('${t.category} · ${t.priority}'),
                      trailing: Chip(label: Text(t.status)),
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
