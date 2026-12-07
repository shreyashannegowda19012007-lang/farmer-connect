import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import 'order_models.dart';
import 'orders_repository.dart';

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({
    super.key,
    required this.repository,
    required this.localeController,
  });

  final OrdersRepository repository;
  final AppLocaleController localeController;

  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  List<FarmerOrderModel> _orders = [];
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
      final list = await widget.repository.fetchMyOrders();
      if (!mounted) return;
      setState(() => _orders = list);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _advance(FarmerOrderModel order) async {
    final next = order.nextSupplierStatus;
    if (next == null) return;
    try {
      await widget.repository.advanceStatus(order.id, next);
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _confirmHandoverDialog(FarmerOrderModel order) async {
    final t = widget.localeController.t;
    final ctrl = TextEditingController();
    final code = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('confirm_handover')),
        content: TextField(
          key: Key('handover_input_${order.id}'),
          controller: ctrl,
          decoration: InputDecoration(
            labelText: t('enter_otp_or_qr'),
            hintText: 'e.g. 482910 or fc_qr_...',
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
          ElevatedButton(
            key: Key('handover_submit_${order.id}'),
            onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()),
            child: const Text('Verify'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (code == null || code.isEmpty) return;

    try {
      final isNumericOtp = RegExp(r'^\d{6}$').hasMatch(code);
      await widget.repository.confirmHandover(
        order.id,
        otp: isNumericOtp ? code : null,
        qrToken: isNumericOtp ? null : code,
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(t('handover_success'))),
        );
      }
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _markNoShow(FarmerOrderModel order) async {
    try {
      await widget.repository.markNoShow(order.id, reason: 'Traveller did not arrive within pickup window');
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))));

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text('${t('tab_orders')} (${_orders.length})', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          if (_orders.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(20), child: Text('No buyer orders yet.')))
          else
            ..._orders.map((order) {
              final next = order.nextSupplierStatus;
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(order.crop, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                          ),
                          if (order.isRoutePickup)
                            Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: Chip(
                                label: Text(t('route_pickup'), style: const TextStyle(fontSize: 11)),
                                backgroundColor: const Color(0xFFE6F4EA),
                              ),
                            ),
                          Chip(label: Text(order.status)),
                        ],
                      ),
                      Text('${order.isRoutePickup ? 'Traveller' : 'Buyer'}: ${order.buyerName}${order.buyerLocation != null ? ' (${order.buyerLocation})' : ''}'),
                      Text('${order.agreedQuantity} ${order.unit} @ ₹${order.agreedPrice}/${order.unit} = ₹${order.totalInr.toStringAsFixed(0)}'),
                      if (order.tripRouteLabel != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text('Route: ${order.tripRouteLabel}', style: const TextStyle(fontSize: 12, color: Colors.black54)),
                        ),
                      if (next != null || order.canConfirmHandover || order.canMarkNoShow) ...[
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (next != null)
                              ElevatedButton(
                                onPressed: () => _advance(order),
                                child: Text('${t('advance_order')}: $next'),
                              ),
                            if (order.canConfirmHandover)
                              ElevatedButton.icon(
                                key: Key('handover_btn_${order.id}'),
                                onPressed: () => _confirmHandoverDialog(order),
                                icon: const Icon(Icons.qr_code_scanner, size: 18),
                                label: Text(t('confirm_handover')),
                              ),
                            if (order.canMarkNoShow)
                              OutlinedButton(
                                key: Key('noshow_btn_${order.id}'),
                                onPressed: () => _markNoShow(order),
                                child: Text(t('mark_no_show')),
                              ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
