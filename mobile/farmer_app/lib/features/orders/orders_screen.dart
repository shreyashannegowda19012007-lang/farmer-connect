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
                          Text(order.crop, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                          Chip(label: Text(order.status)),
                        ],
                      ),
                      Text('Buyer: ${order.buyerName}${order.buyerLocation != null ? ' (${order.buyerLocation})' : ''}'),
                      Text('${order.agreedQuantity} ${order.unit} @ ₹${order.agreedPrice}/${order.unit} = ₹${order.totalInr.toStringAsFixed(0)}'),
                      if (next != null) ...[
                        const SizedBox(height: 10),
                        ElevatedButton(
                          onPressed: () => _advance(order),
                          child: Text('${t('advance_order')}: $next'),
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
