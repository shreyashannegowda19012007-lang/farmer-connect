import '../../core/api_client.dart';
import 'corridor_models.dart';

class CorridorRepository {
  CorridorRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;

  Future<CorridorSearchResult> searchAlongTrip({
    required String tripId,
    String? crop,
    bool verifiedOnly = false,
    String sortBy = 'recommended',
  }) async {
    final res = await _api.getJson(
      '/trips/$tripId/corridor-produce',
      query: {
        if (crop != null && crop.trim().isNotEmpty) 'crop': crop.trim(),
        if (verifiedOnly) 'verifiedOnly': 'true',
        'sortBy': sortBy,
      },
    );
    return _parse(res);
  }

  Future<CorridorSearchResult> searchAdHoc({
    required double originLat,
    required double originLng,
    required double destinationLat,
    required double destinationLng,
    double corridorRadiusKm = 10,
    String? crop,
    bool verifiedOnly = false,
    String sortBy = 'recommended',
  }) async {
    final res = await _api.postJson('/geo/corridor-search', {
      'originLat': originLat,
      'originLng': originLng,
      'destinationLat': destinationLat,
      'destinationLng': destinationLng,
      'corridorRadiusKm': corridorRadiusKm,
      if (crop != null && crop.trim().isNotEmpty) 'crop': crop.trim(),
      'verifiedOnly': verifiedOnly,
      'sortBy': sortBy,
    });
    return _parse(res);
  }

  CorridorSearchResult _parse(Map<String, dynamic> res) {
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final route = data['route'] as Map<String, dynamic>? ?? const {};
    final rawProduce = (data['produce'] as List?) ?? const [];
    return CorridorSearchResult(
      produce: rawProduce.map((e) => CorridorProduceModel.fromJson(e as Map<String, dynamic>)).toList(),
      provider: (route['provider'] ?? 'mock').toString(),
      isSimulation: route['isSimulation'] != false,
    );
  }
}
