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
    this.fulfillmentMode = 'B2B_DELIVERY',
    this.pickupSlotStart,
    this.pickupSlotEnd,
    this.tripRouteLabel,
  });

  final String id;
  final String crop;
  final String unit;
  final double agreedQuantity;
  final double agreedPrice;
  final String status;
  final String buyerName;
  final String? buyerLocation;
  final String fulfillmentMode;
  final String? pickupSlotStart;
  final String? pickupSlotEnd;
  final String? tripRouteLabel;

  bool get isRoutePickup => fulfillmentMode == 'ROUTE_PICKUP';

  double get totalInr => agreedQuantity * agreedPrice;

  String? get nextSupplierStatus {
    if (isRoutePickup) {
      if (status == 'CONFIRMED' || status == 'RESERVED') {
        return 'READY_FOR_PICKUP';
      }
      return null;
    }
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

  bool get canConfirmHandover =>
      isRoutePickup && (status == 'CONFIRMED' || status == 'READY_FOR_PICKUP');

  bool get canMarkNoShow =>
      isRoutePickup && (status == 'CONFIRMED' || status == 'READY_FOR_PICKUP');

  factory FarmerOrderModel.fromJson(Map<String, dynamic> json) {
    final produce = json['produce'] as Map<String, dynamic>? ?? const {};
    final buyer = json['buyer'] as Map<String, dynamic>? ?? const {};
    final slot = json['pickupSlot'] as Map<String, dynamic>?;
    final trip = json['trip'] as Map<String, dynamic>?;
    final tripRoute = trip != null && trip['originName'] != null && trip['destinationName'] != null
        ? '${trip['originName']} → ${trip['destinationName']}'
        : null;
    return FarmerOrderModel(
      id: (json['id'] ?? '').toString(),
      crop: (produce['crop'] ?? 'Produce').toString(),
      unit: (produce['unit'] ?? 'KG').toString(),
      agreedQuantity: (json['agreedQuantity'] as num?)?.toDouble() ?? 0,
      agreedPrice: (json['agreedPrice'] as num?)?.toDouble() ?? 0,
      status: (json['status'] ?? 'PENDING').toString(),
      buyerName: (buyer['name'] ?? 'Buyer').toString(),
      buyerLocation: buyer['location']?.toString(),
      fulfillmentMode: (json['fulfillmentMode'] ?? 'B2B_DELIVERY').toString(),
      pickupSlotStart: slot?['slotStart']?.toString(),
      pickupSlotEnd: slot?['slotEnd']?.toString(),
      tripRouteLabel: tripRoute,
    );
  }
}
