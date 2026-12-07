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
    this.shipmentStatus,
    this.shipmentTrackingId,
    this.shipmentProvider,
    this.shipmentEtaMinutes,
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
  final String? shipmentStatus;
  final String? shipmentTrackingId;
  final String? shipmentProvider;
  final int? shipmentEtaMinutes;

  bool get canDispatchShipment =>
      !isRoutePickup &&
      shipmentStatus == null &&
      (status == 'CONFIRMED' || status == 'PROCESSING' || status == 'PICKUP');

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
    final shipment = json['shipment'] as Map<String, dynamic>?;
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
      shipmentStatus: shipment?['status']?.toString(),
      shipmentTrackingId: shipment?['externalTrackingId']?.toString(),
      shipmentProvider: shipment?['provider']?.toString(),
      shipmentEtaMinutes: (shipment?['etaMinutes'] as num?)?.toInt(),
    );
  }
}

class StandingOrderSummaryModel {
  const StandingOrderSummaryModel({
    required this.id,
    required this.crop,
    required this.qualityGrade,
    required this.quantityPerCycle,
    required this.cadence,
    required this.status,
    required this.buyerName,
    required this.totalCyclesExecuted,
  });

  final String id;
  final String crop;
  final String qualityGrade;
  final double quantityPerCycle;
  final String cadence;
  final String status;
  final String buyerName;
  final int totalCyclesExecuted;

  factory StandingOrderSummaryModel.fromJson(Map<String, dynamic> json) {
    final buyer = json['buyer'] as Map<String, dynamic>? ?? const {};
    return StandingOrderSummaryModel(
      id: (json['id'] ?? '').toString(),
      crop: (json['crop'] ?? '').toString(),
      qualityGrade: (json['qualityGrade'] ?? '').toString(),
      quantityPerCycle: (json['quantityPerCycle'] as num?)?.toDouble() ?? 0,
      cadence: (json['cadence'] ?? 'WEEKLY').toString(),
      status: (json['status'] ?? 'ACTIVE').toString(),
      buyerName: (buyer['name'] ?? 'Buyer').toString(),
      totalCyclesExecuted: (json['totalCyclesExecuted'] as num?)?.toInt() ?? 0,
    );
  }
}
