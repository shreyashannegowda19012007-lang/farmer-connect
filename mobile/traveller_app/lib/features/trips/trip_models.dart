class TripModel {
  const TripModel({
    required this.id,
    required this.originName,
    required this.originLat,
    required this.originLng,
    required this.destinationName,
    required this.destinationLat,
    required this.destinationLng,
    required this.departureTime,
    this.estimatedArrivalTime,
    required this.vehicleType,
    required this.corridorRadiusKm,
    this.routeDistanceMeters,
    this.routeDurationSeconds,
    required this.status,
    this.routeProvider = 'mock',
    this.isSimulation = true,
  });

  final String id;
  final String originName;
  final double originLat;
  final double originLng;
  final String destinationName;
  final double destinationLat;
  final double destinationLng;
  final String departureTime;
  final String? estimatedArrivalTime;
  final String vehicleType;
  final double corridorRadiusKm;
  final int? routeDistanceMeters;
  final int? routeDurationSeconds;
  final String status;
  final String routeProvider;
  final bool isSimulation;

  factory TripModel.fromJson(Map<String, dynamic> json) {
    return TripModel(
      id: (json['id'] ?? '').toString(),
      originName: (json['originName'] ?? '').toString(),
      originLat: (json['originLat'] as num?)?.toDouble() ?? 0,
      originLng: (json['originLng'] as num?)?.toDouble() ?? 0,
      destinationName: (json['destinationName'] ?? '').toString(),
      destinationLat: (json['destinationLat'] as num?)?.toDouble() ?? 0,
      destinationLng: (json['destinationLng'] as num?)?.toDouble() ?? 0,
      departureTime: (json['departureTime'] ?? '').toString(),
      estimatedArrivalTime: json['estimatedArrivalTime']?.toString(),
      vehicleType: (json['vehicleType'] ?? 'SEDAN').toString(),
      corridorRadiusKm: (json['corridorRadiusKm'] as num?)?.toDouble() ?? 5,
      routeDistanceMeters: (json['routeDistanceMeters'] as num?)?.toInt(),
      routeDurationSeconds: (json['routeDurationSeconds'] as num?)?.toInt(),
      status: (json['status'] ?? 'PLANNED').toString(),
      routeProvider: (json['routeProvider'] ?? 'mock').toString(),
      isSimulation: json['isSimulation'] != false,
    );
  }
}
