import '../../core/api_client.dart';
import 'listing_models.dart';

class ListingsRepository {
  ListingsRepository({required ApiClient apiClient}) : _api = apiClient;

  final ApiClient _api;

  Future<List<ProduceListingModel>> fetchMyListings() async {
    final res = await _api.getJson('/produce/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['produce'] as List?) ?? const [];
    return list.map((e) => ProduceListingModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<ProduceListingModel> createListing({
    required String crop,
    required double quantity,
    required String harvestDate,
    required String location,
    required String qualityGrade,
    required double expectedPrice,
    String unit = 'KG',
    String listingTier = 'BOTH',
    double minOrderQty = 1,
    double? maxOrderQty,
    String? pickupPointName,
    String? pickupInstructions,
  }) async {
    final res = await _api.postJson('/produce', {
      'crop': crop.trim(),
      'quantity': quantity,
      'harvestDate': harvestDate,
      'location': location.trim(),
      'qualityGrade': qualityGrade,
      'expectedPrice': expectedPrice,
      'unit': unit,
      'listingTier': listingTier,
      'minOrderQty': minOrderQty,
      if (maxOrderQty != null) 'maxOrderQty': maxOrderQty,
      if (pickupPointName != null && pickupPointName.trim().isNotEmpty)
        'pickupPointName': pickupPointName.trim(),
      if (pickupInstructions != null && pickupInstructions.trim().isNotEmpty)
        'pickupInstructions': pickupInstructions.trim(),
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return ProduceListingModel.fromJson(data['produce'] as Map<String, dynamic>? ?? const {});
  }

  Future<void> updateListing(
    String id, {
    required double quantity,
    required double expectedPrice,
    required String status,
  }) async {
    await _api.patchJson('/produce/$id', {
      'quantity': quantity,
      'expectedPrice': expectedPrice,
      'status': status,
    });
  }

  Future<void> deleteListing(String id) async {
    await _api.deleteJson('/produce/$id');
  }

  Future<void> uploadPhoto({
    required String produceId,
    required List<int> fileBytes,
    required String filename,
    bool isPrimary = true,
  }) async {
    await _api.multipartUpload(
      '/media/produce/$produceId/photos',
      fileBytes: fileBytes,
      filename: filename,
      fields: {'isPrimary': isPrimary ? 'true' : 'false'},
    );
  }
}
