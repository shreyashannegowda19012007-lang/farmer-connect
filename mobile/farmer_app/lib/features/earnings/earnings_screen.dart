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

  String _fmtPaise(int paise) => '₹${(paise / 100).toStringAsFixed(2)}';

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

    final bannerText = (s.paymentDisclosure != null && s.paymentDisclosure!.isNotEmpty)
        ? s.paymentDisclosure!
        : t('earnings_notice');

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(t('earnings_title'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              Chip(label: Text(s.paymentMode, style: const TextStyle(fontSize: 11))),
            ],
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBE6),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFFFE58F)),
            ),
            child: Text(bannerText, style: const TextStyle(fontSize: 12, color: Color(0xFF614700))),
          ),
          const SizedBox(height: 14),
          Card(
            child: ListTile(
              title: const Text('Gross Order Value'),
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
              title: const Text('Completed Orders Value'),
              subtitle: Text('${s.deliveredOrders} delivered / picked-up orders'),
              trailing: Text(
                '₹${s.deliveredValueInr.toStringAsFixed(0)}',
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
              ),
            ),
          ),
          const SizedBox(height: 10),
          Card(
            child: ListTile(
              title: const Text('Scheduled vs Transferred Payouts'),
              subtitle: Text('Scheduled: ${_fmtPaise(s.scheduledPayoutPaise)} · Transferred: ${_fmtPaise(s.transferredPayoutPaise)}'),
              trailing: Text(
                _fmtPaise(s.scheduledPayoutPaise + s.transferredPayoutPaise),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Color(0xFF176B42)),
              ),
            ),
          ),
          if (s.payouts.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text('Payout Breakdown (After Commission & GST)', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            ...s.payouts.map(
              (p) => Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text('${p.crop} · Net ${_fmtPaise(p.netPayoutPaise)}'),
                  subtitle: Text('Gross ${_fmtPaise(p.grossAmountPaise)} | Fee ${_fmtPaise(p.platformFeePaise)} | GST ${_fmtPaise(p.gstOnFeePaise)}'),
                  trailing: Chip(label: Text(p.status, style: const TextStyle(fontSize: 11))),
                ),
              ),
            ),
          ],
          if (s.invoices.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text('GST Commission Tax Invoices', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            ...s.invoices.map(
              (inv) => Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text('${inv.invoiceNumber} (${inv.invoiceType})'),
                  subtitle: Text('SAC/HSN ${inv.hsnSacCode} · Tax ${_fmtPaise(inv.totalTaxPaise)}'),
                  trailing: Text(_fmtPaise(inv.grandTotalPaise), style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
