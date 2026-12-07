import '../../core/api_client.dart';
import 'trip_models.dart';

class TripsRepository {
  TripsRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;

  Future<List<TripModel>> fetchMyTrips() async {
    final res = await _api.getJson('/trips/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['trips'] as List?) ?? const [];
    return list.map((e) => TripModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<TripModel> createTrip({
    required String originName,
    required double originLat,
    required double originLng,
    required String destinationName,
    required double destinationLat,
    required double destinationLng,
    required DateTime departureTime,
    required String vehicleType,
    required double corridorRadiusKm,
  }) async {
    final res = await _api.postJson('/trips', {
      'originName': originName.trim(),
      'originLat': originLat,
      'originLng': originLng,
      'destinationName': destinationName.trim(),
      'destinationLat': destinationLat,
      'destinationLng': destinationLng,
      'departureTime': departureTime.toUtc().toIso8601String(),
      'vehicleType': vehicleType,
      'corridorRadiusKm': corridorRadiusKm,
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return TripModel.fromJson(data['trip'] as Map<String, dynamic>? ?? const {});
  }

  Future<void> cancelTrip(String tripId) async {
    await _api.deleteJson('/trips/$tripId');
  }
}
