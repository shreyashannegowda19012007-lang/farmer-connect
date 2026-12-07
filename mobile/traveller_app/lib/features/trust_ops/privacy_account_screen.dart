import 'dart:convert';
import 'package:flutter/material.dart';
import '../../core/api_client.dart';

class PrivacyAccountScreen extends StatefulWidget {
  const PrivacyAccountScreen({
    super.key,
    required this.apiClient,
    required this.onAccountDeleted,
  });

  final TravellerApiClient apiClient;
  final Future<void> Function() onAccountDeleted;

  @override
  State<PrivacyAccountScreen> createState() => _PrivacyAccountScreenState();
}

class _PrivacyAccountScreenState extends State<PrivacyAccountScreen> {
  Map<String, dynamic>? _policy;
  String? _exportedJson;
  String? _error;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadPolicy();
  }

  Future<void> _loadPolicy() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.apiClient.getJson('/legal/privacy-policy');
      if (!mounted) return;
      setState(() => _policy = res['data'] as Map<String, dynamic>?);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _exportData() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = await widget.apiClient.getJson('/users/me/data-export');
      if (!mounted) return;
      setState(() {
        _exportedJson = const JsonEncoder.withIndent('  ').convert(res['data'] ?? res);
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmAndDelete() async {
    var confirmInput = '';
    var reasonInput = '';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Permanent Account Deletion'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Your personal details (phone, email, device tokens, emergency contacts) will be anonymized immediately. Statutory GST and escrow records are retained anonymously. Type DELETE to confirm.',
              style: TextStyle(fontSize: 13),
            ),
            const SizedBox(height: 10),
            TextField(
              key: const Key('delete_confirm_input'),
              onChanged: (v) => confirmInput = v,
              decoration: const InputDecoration(labelText: 'Type DELETE'),
            ),
            const SizedBox(height: 8),
            TextField(
              onChanged: (v) => reasonInput = v,
              decoration: const InputDecoration(labelText: 'Reason (optional)'),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
          ElevatedButton(
            key: const Key('confirm_delete_account_btn'),
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFB91C1C), foregroundColor: Colors.white),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete Account'),
          ),
        ],
      ),
    );
    final confirmation = confirmInput.trim();
    final reason = reasonInput.trim();

    if (confirmed != true) return;
    if (confirmation != 'DELETE') {
      setState(() => _error = 'Please type exact DELETE to confirm account deletion.');
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.apiClient.postJson('/users/me/delete-account', {
        'confirmation': 'DELETE',
        if (reason.isNotEmpty) 'reason': reason,
      });
      await widget.onAccountDeleted();
      if (mounted && Navigator.of(context).canPop()) {
        Navigator.of(context).pop();
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Privacy & Account Data')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_error != null)
                  Container(
                    padding: const EdgeInsets.all(10),
                    margin: const EdgeInsets.only(bottom: 12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFFCA5A5)),
                    ),
                    child: Text(_error!, style: const TextStyle(color: Color(0xFF991B1B))),
                  ),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'DPDP Privacy Policy (${_policy?['version'] ?? 'dpdp-2026-v1'})',
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          (_policy?['retentionPolicy'] ??
                                  'Personal identifiers are erased upon deletion; statutory financial records remain anonymized.')
                              .toString(),
                          style: const TextStyle(fontSize: 13),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  key: const Key('export_my_data_btn'),
                  onPressed: _busy ? null : _exportData,
                  icon: const Icon(Icons.download_outlined),
                  label: const Text('Export My Personal Data (JSON)'),
                ),
                if (_exportedJson != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: SelectableText(
                      _exportedJson!,
                      style: const TextStyle(fontFamily: 'monospace', fontSize: 11),
                    ),
                  ),
                ],
                const SizedBox(height: 18),
                OutlinedButton.icon(
                  key: const Key('delete_account_open_btn'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFFB91C1C),
                    side: const BorderSide(color: Color(0xFFFCA5A5)),
                  ),
                  onPressed: _busy ? null : _confirmAndDelete,
                  icon: const Icon(Icons.delete_forever_outlined),
                  label: const Text('Delete My Account Permanently'),
                ),
              ],
            ),
    );
  }
}
