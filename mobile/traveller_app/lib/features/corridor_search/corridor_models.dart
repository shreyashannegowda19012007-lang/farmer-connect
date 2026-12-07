class PickupSlotModel {
  const PickupSlotModel({
    required this.id,
    required this.slotStart,
    required this.slotEnd,
    required this.remainingCapacity,
  });

  final String id;
  final String slotStart;
  final String slotEnd;
  final int remainingCapacity;

  factory PickupSlotModel.fromJson(Map<String, dynamic> json) {
    return PickupSlotModel(
      id: (json['id'] ?? '').toString(),
      slotStart: (json['slotStart'] ?? '').toString(),
      slotEnd: (json['slotEnd'] ?? '').toString(),
      remainingCapacity: (json['remainingCapacity'] as num?)?.toInt() ?? 1,
    );
  }
}

class CorridorProduceModel {
  const CorridorProduceModel({
    required this.id,
    required this.crop,
    required this.unit,
    required this.expectedPrice,
    required this.availableNowQty,
    required this.minOrderQty,
    this.maxOrderQty,
    required this.location,
    this.pickupPointName,
    this.pickupInstructions,
    required this.supplierName,
    required this.supplierVerified,
    required this.distanceKm,
    required this.detourMinutes,
    required this.pickupEtaMinutesFromStart,
    this.estimatedPickupTime,
    this.primaryPhotoUrl,
    this.pickupSlots = const [],
    this.rankingScore,
    this.explanationTags = const [],
    this.supplierRating = 0,
  });

  final String id;
  final String crop;
  final String unit;
  final double expectedPrice;
  final double availableNowQty;
  final double minOrderQty;
  final double? maxOrderQty;
  final String location;
  final String? pickupPointName;
  final String? pickupInstructions;
  final String supplierName;
  final bool supplierVerified;
  final double distanceKm;
  final double detourMinutes;
  final int pickupEtaMinutesFromStart;
  final String? estimatedPickupTime;
  final String? primaryPhotoUrl;
  final List<PickupSlotModel> pickupSlots;
  final double? rankingScore;
  final List<String> explanationTags;
  final double supplierRating;

  factory CorridorProduceModel.fromJson(Map<String, dynamic> json) {
    final rawSlots = (json['pickupSlots'] as List?) ?? const [];
    final rawTags = (json['explanationTags'] as List?) ?? const [];
    return CorridorProduceModel(
      id: (json['id'] ?? '').toString(),
      crop: (json['crop'] ?? '').toString(),
      unit: (json['unit'] ?? 'KG').toString(),
      expectedPrice: (json['expectedPrice'] as num?)?.toDouble() ?? 0,
      availableNowQty: (json['availableNowQty'] as num?)?.toDouble() ??
          (json['quantity'] as num?)?.toDouble() ??
          0,
      minOrderQty: (json['minOrderQty'] as num?)?.toDouble() ?? 1,
      maxOrderQty: (json['maxOrderQty'] as num?)?.toDouble(),
      location: (json['location'] ?? '').toString(),
      pickupPointName: json['pickupPointName']?.toString(),
      pickupInstructions: json['pickupInstructions']?.toString(),
      supplierName: (json['supplierName'] ?? 'Farmer').toString(),
      supplierVerified: json['supplierVerified'] == true,
      distanceKm: (json['distanceKm'] as num?)?.toDouble() ?? 0,
      detourMinutes: (json['detourMinutes'] as num?)?.toDouble() ?? 0,
      pickupEtaMinutesFromStart: (json['pickupEtaMinutesFromStart'] as num?)?.toInt() ?? 0,
      estimatedPickupTime: json['estimatedPickupTime']?.toString(),
      primaryPhotoUrl: json['primaryPhotoUrl']?.toString(),
      pickupSlots: rawSlots.map((s) => PickupSlotModel.fromJson(s as Map<String, dynamic>)).toList(),
      rankingScore: (json['rankingScore'] as num?)?.toDouble(),
      explanationTags: rawTags.map((e) => e.toString()).toList(),
      supplierRating: (json['supplierRating'] as num?)?.toDouble() ?? 0,
    );
  }
}

class CorridorSearchResult {
  const CorridorSearchResult({
    required this.produce,
    required this.provider,
    required this.isSimulation,
  });

  final List<CorridorProduceModel> produce;
  final String provider;
  final bool isSimulation;
}
