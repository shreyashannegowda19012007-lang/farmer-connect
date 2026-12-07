import '../../core/api_client.dart';
import 'bookings_models.dart';

class BookingsRepository {
  BookingsRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;

  Future<List<BookingOrderModel>> fetchMyBookings() async {
    final res = await _api.getJson('/orders/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['orders'] as List?) ?? const [];
    return list.map((e) => BookingOrderModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<HandoverPassModel> fetchHandoverPass(String orderId) async {
    final res = await _api.getJson('/orders/$orderId/handover');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return HandoverPassModel.fromJson(data['handover'] as Map<String, dynamic>? ?? const {});
  }

  Future<void> cancelBooking(String orderId) async {
    await _api.patchJson('/orders/$orderId/status', {'status': 'CANCELLED'});
  }
}
