class BookingOrderModel {
  const BookingOrderModel({
    required this.id,
    required this.crop,
    required this.unit,
    required this.agreedQuantity,
    required this.agreedPrice,
    required this.status,
    required this.fulfillmentMode,
    required this.supplierName,
    this.pickupPointName,
    this.pickupWindowStart,
    this.pickupWindowEnd,
    this.cancellationFeePaise = 0,
  });

  final String id;
  final String crop;
  final String unit;
  final double agreedQuantity;
  final double agreedPrice;
  final String status;
  final String fulfillmentMode;
  final String supplierName;
  final String? pickupPointName;
  final String? pickupWindowStart;
  final String? pickupWindowEnd;
  final int cancellationFeePaise;

  factory BookingOrderModel.fromJson(Map<String, dynamic> json) {
    final produce = json['produce'] as Map<String, dynamic>? ?? const {};
    final supplier = json['supplier'] as Map<String, dynamic>? ?? const {};
    return BookingOrderModel(
      id: (json['id'] ?? '').toString(),
      crop: (produce['crop'] ?? 'Produce').toString(),
      unit: (produce['unit'] ?? 'KG').toString(),
      agreedQuantity: (json['agreedQuantity'] as num?)?.toDouble() ?? 0,
      agreedPrice: (json['agreedPrice'] as num?)?.toDouble() ?? 0,
      status: (json['status'] ?? 'RESERVED').toString(),
      fulfillmentMode: (json['fulfillmentMode'] ?? 'ROUTE_PICKUP').toString(),
      supplierName: (supplier['name'] ?? 'Farmer').toString(),
      pickupPointName: produce['pickupPointName']?.toString(),
      pickupWindowStart: json['pickupWindowStart']?.toString(),
      pickupWindowEnd: json['pickupWindowEnd']?.toString(),
      cancellationFeePaise: (json['cancellationFeePaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class HandoverPassModel {
  const HandoverPassModel({
    required this.orderId,
    required this.status,
    required this.otp,
    required this.qrToken,
    this.pickupPointName,
  });

  final String orderId;
  final String status;
  final String otp;
  final String qrToken;
  final String? pickupPointName;

  factory HandoverPassModel.fromJson(Map<String, dynamic> json) {
    return HandoverPassModel(
      orderId: (json['orderId'] ?? '').toString(),
      status: (json['status'] ?? '').toString(),
      otp: (json['otp'] ?? '').toString(),
      qrToken: (json['qrToken'] ?? '').toString(),
      pickupPointName: json['pickupPointName']?.toString(),
    );
  }
}
