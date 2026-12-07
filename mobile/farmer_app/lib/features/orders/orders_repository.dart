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
}
