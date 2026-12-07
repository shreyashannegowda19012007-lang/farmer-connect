import '../../core/api_client.dart';
import 'cart_models.dart';

class CartRepository {
  CartRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;

  Future<CartSummaryModel> fetchCart() async {
    final res = await _api.getJson('/cart');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return CartSummaryModel.fromJson(data);
  }

  Future<void> addItem({
    required String produceId,
    required double quantity,
    String? pickupSlotId,
    String? tripId,
  }) async {
    await _api.postJson('/cart/items', {
      'produceId': produceId,
      'quantity': quantity,
      if (pickupSlotId != null) 'pickupSlotId': pickupSlotId,
      if (tripId != null) 'tripId': tripId,
    });
  }

  Future<void> removeItem(String itemId) async {
    await _api.deleteJson('/cart/items/$itemId');
  }

  Future<DateTime?> reserveCart() async {
    final res = await _api.postJson('/cart/reserve');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final expStr = data['expiresAt']?.toString();
    return expStr != null ? DateTime.tryParse(expStr) : null;
  }

  Future<List<String>> checkout({String? tripId}) async {
    final res = await _api.postJson('/bookings/checkout', {
      if (tripId != null) 'tripId': tripId,
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final rawOrders = (data['orders'] as List?) ?? const [];
    return rawOrders.map((o) => (o as Map<String, dynamic>)['id'].toString()).toList();
  }

  Future<void> payAndLockOrderEscrow(String orderId) async {
    final keyBase = '${orderId}_${DateTime.now().millisecondsSinceEpoch}';
    final pmtRes = await _api.postJson('/payments', {
      'orderId': orderId,
      'idempotencyKey': 'trav_pmt_$keyBase',
    });
    final pmtData = pmtRes['data'] as Map<String, dynamic>? ?? const {};
    final payment = pmtData['payment'] as Map<String, dynamic>? ?? const {};
    final paymentId = payment['id'].toString();

    await _api.postJson('/payments/$paymentId/simulate', {'success': true});
    await _api.postJson('/escrow/lock', {
      'paymentId': paymentId,
      'idempotencyKey': 'trav_lock_$keyBase',
    });
  }
}
