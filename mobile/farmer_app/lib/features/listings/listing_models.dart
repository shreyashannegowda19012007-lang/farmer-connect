class ProducePhotoModel {
  const ProducePhotoModel({
    required this.id,
    required this.publicUrl,
    this.thumbnailUrl,
    this.isPrimary = false,
  });

  final String id;
  final String publicUrl;
  final String? thumbnailUrl;
  final bool isPrimary;

  factory ProducePhotoModel.fromJson(Map<String, dynamic> json) {
    return ProducePhotoModel(
      id: (json['id'] ?? '').toString(),
      publicUrl: (json['publicUrl'] ?? '').toString(),
      thumbnailUrl: json['thumbnailUrl']?.toString(),
      isPrimary: json['isPrimary'] == true,
    );
  }
}

class ProduceListingModel {
  const ProduceListingModel({
    required this.id,
    required this.crop,
    required this.quantity,
    required this.unit,
    required this.listingTier,
    required this.minOrderQty,
    this.maxOrderQty,
    required this.harvestDate,
    required this.location,
    required this.qualityGrade,
    required this.expectedPrice,
    required this.status,
    this.pickupPointName,
    this.pickupInstructions,
    this.photos = const [],
  });

  final String id;
  final String crop;
  final double quantity;
  final String unit;
  final String listingTier;
  final double minOrderQty;
  final double? maxOrderQty;
  final String harvestDate;
  final String location;
  final String qualityGrade;
  final double expectedPrice;
  final String status;
  final String? pickupPointName;
  final String? pickupInstructions;
  final List<ProducePhotoModel> photos;

  factory ProduceListingModel.fromJson(Map<String, dynamic> json) {
    final rawPhotos = (json['photos'] as List?) ?? const [];
    return ProduceListingModel(
      id: (json['id'] ?? '').toString(),
      crop: (json['crop'] ?? '').toString(),
      quantity: (json['quantity'] as num?)?.toDouble() ?? 0,
      unit: (json['unit'] ?? 'KG').toString(),
      listingTier: (json['listingTier'] ?? 'BOTH').toString(),
      minOrderQty: (json['minOrderQty'] as num?)?.toDouble() ?? 1,
      maxOrderQty: (json['maxOrderQty'] as num?)?.toDouble(),
      harvestDate: (json['harvestDate'] ?? '').toString(),
      location: (json['location'] ?? '').toString(),
      qualityGrade: (json['qualityGrade'] ?? 'Grade A').toString(),
      expectedPrice: (json['expectedPrice'] as num?)?.toDouble() ?? 0,
      status: (json['status'] ?? 'AVAILABLE').toString(),
      pickupPointName: json['pickupPointName']?.toString(),
      pickupInstructions: json['pickupInstructions']?.toString(),
      photos: rawPhotos.map((p) => ProducePhotoModel.fromJson(p as Map<String, dynamic>)).toList(),
    );
  }
}
