import 'dart:async';
import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import 'cart_models.dart';
import 'cart_repository.dart';

class CartBookingScreen extends StatefulWidget {
  const CartBookingScreen({
    super.key,
    required this.repository,
    required this.localeController,
    this.activeTripId,
    this.refreshTick = 0,
    required this.onCheckedOut,
  });

  final CartRepository repository;
  final AppLocaleController localeController;
  final String? activeTripId;
  final int refreshTick;
  final VoidCallback onCheckedOut;

  @override
  State<CartBookingScreen> createState() => _CartBookingScreenState();
}

class _CartBookingScreenState extends State<CartBookingScreen> {
  CartSummaryModel? _cart;
  bool _loading = true;
  bool _busy = false;
  String? _error;
  Timer? _countdownTimer;
  Duration _remaining = Duration.zero;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant CartBookingScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshTick != widget.refreshTick) {
      _load();
    }
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    super.dispose();
  }

  void _startCountdown(DateTime? expiresAt) {
    _countdownTimer?.cancel();
    if (expiresAt == null) {
      _remaining = Duration.zero;
      return;
    }
    void sync() {
      final diff = expiresAt.difference(DateTime.now());
      if (!mounted) return;
      setState(() => _remaining = diff.isNegative ? Duration.zero : diff);
    }

    sync();
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (_) => sync());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final cart = await widget.repository.fetchCart();
      if (!mounted) return;
      setState(() => _cart = cart);
      _startCountdown(cart.expiresAt);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _reserve() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.repository.reserveCart();
      await _load();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _checkout({bool withSimulatedPayment = false}) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final orderIds = await widget.repository.checkout(tripId: widget.activeTripId);
      if (withSimulatedPayment) {
        for (final oid in orderIds) {
          await widget.repository.payAndLockOrderEscrow(oid);
        }
      }
      await _load();
      widget.onCheckedOut();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _formatCountdown(Duration d) {
    final mins = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final secs = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return '$mins:$secs';
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    final cart = _cart;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(t('cart_title'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBE6),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: const Color(0xFFFFE58F)),
            ),
            child: Text(t('sim_banner'), style: const TextStyle(fontSize: 12, color: Color(0xFF614700))),
          ),
          if (cart?.expiresAt != null && _remaining > Duration.zero) ...[
            const SizedBox(height: 10),
            Card(
              color: const Color(0xFFE6F4EA),
              child: ListTile(
                leading: const Icon(Icons.lock_clock, color: Color(0xFF176B42)),
                title: const Text('Atomic Stock Reservation Active'),
                trailing: Text(
                  _formatCountdown(_remaining),
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: Color(0xFF176B42)),
                ),
              ),
            ),
          ],
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
            ),
          const SizedBox(height: 12),
          if (_loading && cart == null)
            const Center(child: CircularProgressIndicator())
          else if (cart == null || cart.items.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(20), child: Text('Your cart is empty. Browse corridor produce to add items.')))
          else ...[
            ...cart.items.map(
              (item) => Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  title: Text('${item.crop} · ${item.quantity} ${item.unit}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text('${item.pickupPointName ?? 'Farm Pickup'} · ₹${item.unitPrice}/${item.unit}'),
                  trailing: IconButton(
                    icon: const Icon(Icons.delete_outline, color: Color(0xFFBA3D2D)),
                    onPressed: _busy ? null : () async {
                      await widget.repository.removeItem(item.id);
                      await _load();
                    },
                  ),
                ),
              ),
            ),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Total Estimated:', style: TextStyle(fontWeight: FontWeight.w600)),
                        Text(
                          '₹${(cart.totalAmountPaise / 100).toStringAsFixed(2)}',
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Color(0xFF176B42)),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton(
                      key: const Key('reserve_cart_btn'),
                      onPressed: _busy ? null : _reserve,
                      child: Text(t('reserve_stock')),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      key: const Key('checkout_btn'),
                      onPressed: _busy ? null : () => _checkout(withSimulatedPayment: false),
                      child: Text(t('checkout_btn')),
                    ),
                    const SizedBox(height: 8),
                    ElevatedButton(
                      onPressed: _busy ? null : () => _checkout(withSimulatedPayment: true),
                      child: const Text('Checkout & Simulate Payment + Escrow'),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
