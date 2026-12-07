import '../../core/api_client.dart';
import 'order_models.dart';

class OrdersRepository {
  OrdersRepository({required ApiClient apiClient}) : _api = apiClient;

  final ApiClient _api;

  Future<List<FarmerOrderModel>> fetchMyOrders() async {
    final res = await _api.getJson('/orders/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['orders'] as List?) ?? const [];
    return list.map((e) => FarmerOrderModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<void> advanceStatus(String orderId, String nextStatus) async {
    await _api.patchJson('/orders/$orderId/status', {'status': nextStatus});
  }

  Future<void> confirmHandover(
    String orderId, {
    String? otp,
    String? qrToken,
    String? notes,
  }) async {
    await _api.postJson('/orders/$orderId/handover/confirm', {
      if (otp != null && otp.trim().isNotEmpty) 'otp': otp.trim(),
      if (qrToken != null && qrToken.trim().isNotEmpty) 'qrToken': qrToken.trim(),
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
  }

  Future<void> markNoShow(String orderId, {String? reason}) async {
    await _api.postJson('/orders/$orderId/no-show', {
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    });
  }

  Future<void> dispatchShipment(String orderId, {String provider = 'MOCK'}) async {
    await _api.postJson('/orders/$orderId/shipment', {'provider': provider});
  }

  Future<List<StandingOrderSummaryModel>> fetchStandingOrders() async {
    try {
      final res = await _api.getJson('/b2b/standing-orders/mine');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final list = (data['standingOrders'] as List?) ?? const [];
      return list.map((e) => StandingOrderSummaryModel.fromJson(e as Map<String, dynamic>)).toList();
    } catch (_) {
      return const [];
    }
  }
}
