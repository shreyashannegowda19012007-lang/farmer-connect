import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import 'earnings_repository.dart';

class EarningsScreen extends StatefulWidget {
  const EarningsScreen({
    super.key,
    required this.repository,
    required this.localeController,
  });

  final EarningsRepository repository;
  final AppLocaleController localeController;

  @override
  State<EarningsScreen> createState() => _EarningsScreenState();
}

class _EarningsScreenState extends State<EarningsScreen> {
  SimulatedEarningsSummary? _summary;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final sum = await widget.repository.computeSimulatedSummary();
      if (!mounted) return;
      setState(() => _summary = sum);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))));

    final s = _summary ??
        const SimulatedEarningsSummary(
          totalOrders: 0,
          deliveredOrders: 0,
          grossOrderValueInr: 0,
          deliveredValueInr: 0,
        );

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(t('earnings_title'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: const Color(0xFFFFFBE6),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: const Color(0xFFFFE58F)),
          ),
          child: Text(t('earnings_notice'), style: const TextStyle(fontSize: 12, color: Color(0xFF614700))),
        ),
        const SizedBox(height: 14),
        Card(
          child: ListTile(
            title: const Text('Simulated Gross Order Value'),
            subtitle: Text('${s.totalOrders} non-cancelled orders'),
            trailing: Text(
              '₹${s.grossOrderValueInr.toStringAsFixed(0)}',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Color(0xFF176B42)),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: ListTile(
            title: const Text('Delivered Orders Estimate'),
            subtitle: Text('${s.deliveredOrders} delivered orders'),
            trailing: Text(
              '₹${s.deliveredValueInr.toStringAsFixed(0)}',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
            ),
          ),
        ),
      ],
    );
  }
}
