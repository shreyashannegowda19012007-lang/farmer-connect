import '../../core/api_client.dart';
import 'trip_models.dart';

class PublicCorridorModel {
  const PublicCorridorModel({
    required this.code,
    required this.name,
    required this.cityOrigin,
    required this.cityDestination,
    required this.centerLat,
    required this.centerLng,
    required this.corridorRadiusKm,
    required this.activeProduceCount,
  });

  final String code;
  final String name;
  final String cityOrigin;
  final String cityDestination;
  final double centerLat;
  final double centerLng;
  final double corridorRadiusKm;
  final int activeProduceCount;

  factory PublicCorridorModel.fromJson(Map<String, dynamic> json) {
    return PublicCorridorModel(
      code: (json['code'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      cityOrigin: (json['cityOrigin'] ?? '').toString(),
      cityDestination: (json['cityDestination'] ?? '').toString(),
      centerLat: (json['centerLat'] as num?)?.toDouble() ?? 12.6518,
      centerLng: (json['centerLng'] as num?)?.toDouble() ?? 77.2066,
      corridorRadiusKm: (json['corridorRadiusKm'] as num?)?.toDouble() ?? 15,
      activeProduceCount: (json['activeProduceCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class TripsRepository {
  TripsRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;

  Future<List<PublicCorridorModel>> fetchActiveCorridors() async {
    try {
      final res = await _api.getJson('/corridors');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final list = (data['corridors'] as List?) ?? const [];
      return list.map((e) => PublicCorridorModel.fromJson(e as Map<String, dynamic>)).toList();
    } catch (_) {
      return const [];
    }
  }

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
