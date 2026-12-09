import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../core/api_client.dart';
import '../../l10n/app_strings.dart';
import '../trust_ops/order_chat_screen.dart';
import '../trust_ops/trust_ops_repository.dart';
import 'bookings_models.dart';
import 'bookings_repository.dart';

class BookingsHandoverScreen extends StatefulWidget {
  const BookingsHandoverScreen({
    super.key,
    required this.repository,
    required this.localeController,
    this.trustOpsRepository,
    this.refreshTick = 0,
  });

  final BookingsRepository repository;
  final AppLocaleController localeController;
  final TravellerTrustOpsRepository? trustOpsRepository;
  final int refreshTick;

  @override
  State<BookingsHandoverScreen> createState() => _BookingsHandoverScreenState();
}

class _BookingsHandoverScreenState extends State<BookingsHandoverScreen> {
  List<BookingOrderModel> _orders = [];
  final Map<String, HandoverPassModel> _passes = {};
  final Map<String, BookingPaymentModel?> _payments = {};
  List<TravellerInvoiceModel> _invoices = const [];
  String _paymentMode = 'SIMULATED';
  String? _paymentDisclosure;
  bool _loading = true;
  bool _isOfflineFallback = false;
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
      _isOfflineFallback = false;
    });
    try {
      final list = await widget.repository.fetchMyBookings();
      final cfg = await widget.repository.fetchPaymentModeConfig();
      final invs = await widget.repository.fetchMyInvoices();
      final paymentEntries = await Future.wait(
        list.map((o) async => MapEntry(o.id, await widget.repository.fetchOrderPayment(o.id))),
      );
      if (!mounted) return;
      setState(() {
        _orders = list;
        _paymentMode = cfg.mode;
        _paymentDisclosure = cfg.disclosure;
        _invoices = invs;
        _payments
          ..clear()
          ..addEntries(paymentEntries);
      });
    } catch (e) {
      final cachedBookings = await widget.repository.fetchCachedBookings();
      if (!mounted) return;
      if (e is ApiException && e.isOffline && cachedBookings.isNotEmpty) {
        final cachedPasses = <String, HandoverPassModel>{};
        for (final ord in cachedBookings) {
          final pass = await widget.repository.fetchCachedHandoverPass(ord.id);
          if (pass != null) cachedPasses[ord.id] = pass;
        }
        if (!mounted) return;
        setState(() {
          _orders = cachedBookings;
          _passes.addAll(cachedPasses);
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

  Future<void> _showPass(BookingOrderModel order) async {
    try {
      final pass = await widget.repository.fetchHandoverPass(order.id);
      if (!mounted) return;
      setState(() => _passes[order.id] = pass);
    } catch (e) {
      final cachedPass = await widget.repository.fetchCachedHandoverPass(order.id);
      if (!mounted) return;
      if (cachedPass != null) {
        setState(() => _passes[order.id] = cachedPass);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Showing offline cached Pickup Pass OTP & QR.')),
        );
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  String _fmtPaise(int paise) => '₹${(paise / 100).toStringAsFixed(2)}';

  Future<void> _openRateDialog(BookingOrderModel order) async {
    final trust = widget.trustOpsRepository;
    if (trust == null) return;
    int selectedRating = 5;
    final commentCtrl = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Rate Order · ${order.crop}'),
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
                decoration: const InputDecoration(hintText: 'Produce freshness & pickup note'),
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
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Review submitted')));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _openDisputeDialog(BookingOrderModel order) async {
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
          decoration: const InputDecoration(hintText: 'Describe pickup or quality issue (>= 10 chars)'),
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
      final d = await trust.openDispute(order.id, 'QUALITY_MISMATCH', desc);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Dispute ${d.disputeCode} opened')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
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
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('${t('bookings_title')} (${_orders.length})', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              Chip(label: Text(_paymentMode, style: const TextStyle(fontSize: 11))),
            ],
          ),
          const SizedBox(height: 8),
          if (_paymentDisclosure != null && _paymentDisclosure!.isNotEmpty)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBE6),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFFFE58F)),
              ),
              child: Text(_paymentDisclosure!, style: const TextStyle(fontSize: 12, color: Color(0xFF614700))),
            ),
          const Text(
            'Free cancellation >= 2 hours before pickup window; missed slots may be marked NO_SHOW.',
            style: TextStyle(fontSize: 12, color: Colors.black54),
          ),
          const SizedBox(height: 12),
          if (_isOfflineFallback)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF3CD),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFFFEEBA)),
              ),
              child: Row(
                children: [
                  const Expanded(
                    child: Text(
                      'Offline Cached Mode — showing cached bookings & saved Pickup Pass OTP/QR.',
                      style: TextStyle(fontSize: 12, color: Color(0xFF664D03)),
                    ),
                  ),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
              ),
            ),
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else if (_error != null)
            Column(
              children: [
                Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _load,
                  icon: const Icon(Icons.refresh),
                  label: const Text('Retry'),
                ),
              ],
            )
          else if (_orders.isEmpty)
            const Card(child: Padding(padding: EdgeInsets.all(18), child: Text('No pickup bookings yet.')))
          else
            ..._orders.map((order) {
              final pass = _passes[order.id];
              final payment = _payments[order.id];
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
                      if (payment != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          'Payment: ${payment.status} (${_fmtPaise(payment.amountPaise)})'
                          '${payment.refundedAmountPaise > 0 ? ' · Refunded: ${_fmtPaise(payment.refundedAmountPaise)}' : ''}',
                          style: const TextStyle(fontSize: 12, color: Colors.black87),
                        ),
                        ...payment.refunds.map(
                          (rf) => Text(
                            'Refund ${rf.status}: ${_fmtPaise(rf.amountPaise)} (${rf.reason})'
                            '${rf.cancellationFeePaise > 0 ? ' · Fee ${_fmtPaise(rf.cancellationFeePaise)}' : ''}',
                            style: const TextStyle(fontSize: 11, color: Color(0xFF1F538D)),
                          ),
                        ),
                      ],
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
                          if (widget.trustOpsRepository != null) ...[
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
                            if (['PICKED_UP', 'DELIVERED'].contains(order.status))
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
          if (_invoices.isNotEmpty) ...[
            const SizedBox(height: 12),
            const Text('Receipts & Credit Notes', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            ..._invoices.map(
              (inv) => Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text(inv.invoiceNumber),
                  subtitle: Text(inv.invoiceType),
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
