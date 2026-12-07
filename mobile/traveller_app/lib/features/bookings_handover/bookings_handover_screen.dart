import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../l10n/app_strings.dart';
import 'bookings_models.dart';
import 'bookings_repository.dart';

class BookingsHandoverScreen extends StatefulWidget {
  const BookingsHandoverScreen({
    super.key,
    required this.repository,
    required this.localeController,
    this.refreshTick = 0,
  });

  final BookingsRepository repository;
  final AppLocaleController localeController;
  final int refreshTick;

  @override
  State<BookingsHandoverScreen> createState() => _BookingsHandoverScreenState();
}

class _BookingsHandoverScreenState extends State<BookingsHandoverScreen> {
  List<BookingOrderModel> _orders = [];
  final Map<String, HandoverPassModel> _passes = {};
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant BookingsHandoverScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshTick != widget.refreshTick) {
      _load();
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.repository.fetchMyBookings();
      if (!mounted) return;
      setState(() => _orders = list);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _showPass(BookingOrderModel order) async {
    try {
      final pass = await widget.repository.fetchHandoverPass(order.id);
      if (!mounted) return;
      setState(() => _passes[order.id] = pass);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text('${t('bookings_title')} (${_orders.length})', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          const Text(
            'Free cancellation >= 2 hours before pickup window; missed slots may be marked NO_SHOW.',
            style: TextStyle(fontSize: 12, color: Colors.black54),
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else if (_error != null)
            Text(_error!, style: const TextStyle(color: Color(0xFFA8071A)))
          else if (_orders.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(18), child: Text('No pickup bookings yet.')))
          else
            ..._orders.map((order) {
              final pass = _passes[order.id];
              final canShowPass = order.fulfillmentMode == 'ROUTE_PICKUP' &&
                  ['RESERVED', 'CONFIRMED', 'READY_FOR_PICKUP'].contains(order.status);
              final canCancel = ['RESERVED', 'CONFIRMED', 'PENDING'].contains(order.status);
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
                      Text('${order.agreedQuantity} ${order.unit} @ ₹${order.agreedPrice}/${order.unit} · ${order.supplierName}'),
                      if (order.pickupPointName != null) Text('Pickup: ${order.pickupPointName}'),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        children: [
                          if (canShowPass)
                            ElevatedButton.icon(
                              key: Key('show_pass_${order.id}'),
                              onPressed: () => _showPass(order),
                              icon: const Icon(Icons.qr_code_2),
                              label: const Text('Pickup Pass (OTP & QR)'),
                            ),
                          if (canCancel)
                            OutlinedButton(
                              onPressed: () async {
                                await widget.repository.cancelBooking(order.id);
                                await _load();
                              },
                              child: const Text('Cancel Booking'),
                            ),
                        ],
                      ),
                      if (pass != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFFF3FAF5),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: const Color(0xFFB7D4C1)),
                          ),
                          child: Column(
                            children: [
                              const Text('Show to Farmer at Pickup', style: TextStyle(fontWeight: FontWeight.w700)),
                              const SizedBox(height: 6),
                              Text(
                                'OTP: ${pass.otp}',
                                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: 4),
                              ),
                              const SizedBox(height: 8),
                              QrImageView(
                                data: pass.qrToken,
                                size: 132,
                                backgroundColor: Colors.white,
                              ),
                            ],
                          ),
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
