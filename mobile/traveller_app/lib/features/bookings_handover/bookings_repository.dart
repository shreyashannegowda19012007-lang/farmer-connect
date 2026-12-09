import 'dart:convert';
import '../../core/api_client.dart';
import 'bookings_models.dart';

class BookingsRepository {
  BookingsRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;
  static const _bookingsCacheKey = 'cached_traveller_bookings';

  Future<List<BookingOrderModel>> fetchMyBookings() async {
    final res = await _api.getJson('/orders/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['orders'] as List?) ?? const [];
    try {
      await _api.tokenStorage.writeCache(_bookingsCacheKey, jsonEncode(list));
    } catch (_) {
      // Cache persistence is best-effort
    }
    return list.map((e) => BookingOrderModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<List<BookingOrderModel>> fetchCachedBookings() async {
    try {
      final raw = await _api.tokenStorage.readCache(_bookingsCacheKey);
      if (raw == null || raw.isEmpty) return const [];
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        return decoded
            .whereType<Map<String, dynamic>>()
            .map(BookingOrderModel.fromJson)
            .toList();
      }
    } catch (_) {
      // Ignore corrupt cache
    }
    return const [];
  }

  Future<HandoverPassModel> fetchHandoverPass(String orderId) async {
    final res = await _api.getJson('/orders/$orderId/handover');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final handoverJson = data['handover'] as Map<String, dynamic>? ?? const {};
    try {
      await _api.tokenStorage.writeCache('cached_handover_$orderId', jsonEncode(handoverJson));
    } catch (_) {
      // Cache persistence is best-effort
    }
    return HandoverPassModel.fromJson(handoverJson);
  }

  Future<HandoverPassModel?> fetchCachedHandoverPass(String orderId) async {
    try {
      final raw = await _api.tokenStorage.readCache('cached_handover_$orderId');
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        return HandoverPassModel.fromJson(decoded);
      }
    } catch (_) {
      // Ignore corrupt cache
    }
    return null;
  }

  Future<void> cancelBooking(String orderId) async {
    await _api.patchJson('/orders/$orderId/status', {'status': 'CANCELLED'});
  }

  Future<({String mode, String? disclosure})> fetchPaymentModeConfig() async {
    try {
      final res = await _api.getJson('/payments/config');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      return (
        mode: (data['mode'] ?? 'SIMULATED').toString(),
        disclosure: data['disclosure']?.toString(),
      );
    } catch (_) {
      return (mode: 'SIMULATED', disclosure: null);
    }
  }

  Future<BookingPaymentModel?> fetchOrderPayment(String orderId) async {
    try {
      final res = await _api.getJson('/orders/$orderId/payment');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final raw = data['payment'];
      if (raw is Map<String, dynamic>) {
        return BookingPaymentModel.fromJson(raw);
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<List<TravellerInvoiceModel>> fetchMyInvoices() async {
    try {
      final res = await _api.getJson('/invoices/mine');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final list = (data['invoices'] as List?) ?? const [];
      return list.map((e) => TravellerInvoiceModel.fromJson(e as Map<String, dynamic>)).toList();
    } catch (_) {
      return const [];
    }
  }
}
