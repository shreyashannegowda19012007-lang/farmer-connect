class FarmerOrderModel {
  const FarmerOrderModel({
    required this.id,
    required this.crop,
    required this.unit,
    required this.agreedQuantity,
    required this.agreedPrice,
    required this.status,
    required this.buyerName,
    this.buyerLocation,
  });

  final String id;
  final String crop;
  final String unit;
  final double agreedQuantity;
  final double agreedPrice;
  final String status;
  final String buyerName;
  final String? buyerLocation;

  double get totalInr => agreedQuantity * agreedPrice;

  String? get nextSupplierStatus {
    switch (status) {
      case 'PENDING':
        return 'CONFIRMED';
      case 'CONFIRMED':
        return 'PROCESSING';
      case 'PROCESSING':
        return 'PICKUP';
      case 'PICKUP':
        return 'IN_TRANSIT';
      default:
        return null;
    }
  }

  factory FarmerOrderModel.fromJson(Map<String, dynamic> json) {
    final produce = json['produce'] as Map<String, dynamic>? ?? const {};
    final buyer = json['buyer'] as Map<String, dynamic>? ?? const {};
    return FarmerOrderModel(
      id: (json['id'] ?? '').toString(),
      crop: (produce['crop'] ?? 'Produce').toString(),
      unit: (produce['unit'] ?? 'KG').toString(),
      agreedQuantity: (json['agreedQuantity'] as num?)?.toDouble() ?? 0,
      agreedPrice: (json['agreedPrice'] as num?)?.toDouble() ?? 0,
      status: (json['status'] ?? 'PENDING').toString(),
      buyerName: (buyer['name'] ?? 'Buyer').toString(),
      buyerLocation: buyer['location']?.toString(),
    );
  }
}
