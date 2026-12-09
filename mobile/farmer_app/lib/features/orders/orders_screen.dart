import 'package:flutter/material.dart';
import '../../core/api_client.dart';
import '../../l10n/app_strings.dart';
import '../trust_ops/order_chat_screen.dart';
import '../trust_ops/trust_ops_repository.dart';
import 'order_models.dart';
import 'orders_repository.dart';

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({
    super.key,
    required this.repository,
    required this.localeController,
    this.trustOpsRepository,
  });

  final OrdersRepository repository;
  final AppLocaleController localeController;
  final TrustOpsRepository? trustOpsRepository;

  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  List<FarmerOrderModel> _orders = [];
  List<StandingOrderSummaryModel> _standingOrders = [];
  bool _loading = true;
  bool _isOfflineFallback = false;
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
      _isOfflineFallback = false;
    });
    try {
      final results = await Future.wait([
        widget.repository.fetchMyOrders(),
        widget.repository.fetchStandingOrders(),
      ]);
      if (!mounted) return;
      setState(() {
        _orders = results[0] as List<FarmerOrderModel>;
        _standingOrders = results[1] as List<StandingOrderSummaryModel>;
      });
    } catch (e) {
      final cached = await widget.repository.fetchCachedOrders();
      if (!mounted) return;
      if (e is ApiException && e.isOffline && cached.isNotEmpty) {
        setState(() {
          _orders = cached;
          _isOfflineFallback = true;
          _error = null;
        });
      } else {
        setState(() => _error = e.toString());
      }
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

  Future<void> _dispatchShipment(FarmerOrderModel order) async {
    try {
      await widget.repository.dispatchShipment(order.id);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Logistics shipment dispatched')),
        );
      }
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

  Future<void> _openRateDialog(FarmerOrderModel order) async {
    final trust = widget.trustOpsRepository;
    if (trust == null) return;
    int selectedRating = 5;
    final commentCtrl = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Rate Buyer · ${order.crop}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Wrap(
                spacing: 4,
                children: [1, 2, 3, 4, 5]
                    .map((s) => ChoiceChip(
                          label: Text('$s ★'),
                          selected: selectedRating == s,
                          onSelected: (_) => setDialogState(() => selectedRating = s),
                        ))
                    .toList(),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: commentCtrl,
                decoration: const InputDecoration(hintText: 'Optional feedback'),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
            ElevatedButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('Submit')),
          ],
        ),
      ),
    );
    final comment = commentCtrl.text.trim();
    commentCtrl.dispose();
    if (submitted != true) return;
    try {
      await trust.submitOrderReview(order.id, selectedRating, comment);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Rating submitted')));
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _openDisputeDialog(FarmerOrderModel order) async {
    final trust = widget.trustOpsRepository;
    if (trust == null) return;
    final descCtrl = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Raise Dispute · ${order.crop}'),
        content: TextField(
          controller: descCtrl,
          maxLines: 3,
          decoration: const InputDecoration(hintText: 'Describe issue (>= 10 characters)'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
          ElevatedButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('Submit Dispute')),
        ],
      ),
    );
    final desc = descCtrl.text.trim();
    descCtrl.dispose();
    if (submitted != true || desc.length < 10) return;
    try {
      final d = await trust.openDispute(order.id, 'OTHER', desc);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Dispute ${d.disputeCode} opened')),
        );
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFA8071A))),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _load,
                icon: const Icon(Icons.refresh),
                label: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_isOfflineFallback)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBE6),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFFFE58F)),
              ),
              child: Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Offline Cached Mode — showing last synced orders. Pull or tap Retry when connected.',
                      style: TextStyle(fontSize: 12, color: Color(0xFF614700)),
                    ),
                  ),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
              ),
            ),
          Text('${t('tab_orders')} (${_orders.length})', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 12),
          if (_standingOrders.isNotEmpty) ...[
            Card(
              color: const Color(0xFFF3F8F5),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Incoming B2B Standing Orders (${_standingOrders.length})',
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                    ),
                    const SizedBox(height: 6),
                    ..._standingOrders.take(3).map(
                          (s) => Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: Text(
                              '• ${s.buyerName}: ${s.quantityPerCycle} kg ${s.crop} (${s.cadence} · ${s.status}, ${s.totalCyclesExecuted} cycles)',
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                        ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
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
                      if (order.shipmentStatus != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Chip(
                            label: Text(
                              'Shipment: ${order.shipmentStatus}${order.shipmentEtaMinutes != null ? ' · ETA ${order.shipmentEtaMinutes}m' : ''}',
                              style: const TextStyle(fontSize: 11),
                            ),
                            backgroundColor: const Color(0xFFE6F4EA),
                          ),
                        ),
                      if (next != null || order.canConfirmHandover || order.canMarkNoShow || order.canDispatchShipment) ...[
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
                            if (order.canDispatchShipment)
                              OutlinedButton.icon(
                                key: Key('dispatch_shipment_btn_${order.id}'),
                                onPressed: () => _dispatchShipment(order),
                                icon: const Icon(Icons.local_shipping_outlined, size: 16),
                                label: const Text('Dispatch Logistics'),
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
                      if (widget.trustOpsRepository != null) ...[
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 8,
                          children: [
                            OutlinedButton.icon(
                              key: Key('order_chat_btn_${order.id}'),
                              onPressed: () => Navigator.of(context).push(
                                MaterialPageRoute<void>(
                                  builder: (_) => OrderChatScreen(
                                    orderId: order.id,
                                    cropName: order.crop,
                                    repository: widget.trustOpsRepository!,
                                  ),
                                ),
                              ),
                              icon: const Icon(Icons.chat_bubble_outline, size: 16),
                              label: const Text('Chat'),
                            ),
                            if (['DELIVERED', 'PICKED_UP'].contains(order.status))
                              OutlinedButton.icon(
                                key: Key('order_rate_btn_${order.id}'),
                                onPressed: () => _openRateDialog(order),
                                icon: const Icon(Icons.star_outline, size: 16),
                                label: const Text('Rate'),
                              ),
                            OutlinedButton.icon(
                              key: Key('order_dispute_btn_${order.id}'),
                              onPressed: () => _openDisputeDialog(order),
                              icon: const Icon(Icons.gavel_outlined, size: 16),
                              label: const Text('Dispute'),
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
