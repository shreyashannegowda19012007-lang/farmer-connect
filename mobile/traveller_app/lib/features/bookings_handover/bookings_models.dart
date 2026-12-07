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

class RefundSummaryModel {
  const RefundSummaryModel({
    required this.id,
    required this.amountPaise,
    required this.cancellationFeePaise,
    required this.reason,
    required this.status,
  });

  final String id;
  final int amountPaise;
  final int cancellationFeePaise;
  final String reason;
  final String status;

  factory RefundSummaryModel.fromJson(Map<String, dynamic> json) {
    return RefundSummaryModel(
      id: (json['id'] ?? '').toString(),
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      cancellationFeePaise: (json['cancellationFeePaise'] as num?)?.toInt() ?? 0,
      reason: (json['reason'] ?? '').toString(),
      status: (json['status'] ?? '').toString(),
    );
  }
}

class BookingPaymentModel {
  const BookingPaymentModel({
    required this.id,
    required this.status,
    required this.amountPaise,
    required this.refundedAmountPaise,
    required this.refunds,
  });

  final String id;
  final String status;
  final int amountPaise;
  final int refundedAmountPaise;
  final List<RefundSummaryModel> refunds;

  factory BookingPaymentModel.fromJson(Map<String, dynamic> json) {
    final refundList = (json['refunds'] as List?) ?? const [];
    return BookingPaymentModel(
      id: (json['id'] ?? '').toString(),
      status: (json['status'] ?? 'PENDING').toString(),
      amountPaise: (json['amount'] as num?)?.toInt() ?? 0,
      refundedAmountPaise: (json['refundedAmountPaise'] as num?)?.toInt() ?? 0,
      refunds: refundList.map((e) => RefundSummaryModel.fromJson(e as Map<String, dynamic>)).toList(),
    );
  }
}

class TravellerInvoiceModel {
  const TravellerInvoiceModel({
    required this.id,
    required this.invoiceNumber,
    required this.invoiceType,
    required this.grandTotalPaise,
  });

  final String id;
  final String invoiceNumber;
  final String invoiceType;
  final int grandTotalPaise;

  factory TravellerInvoiceModel.fromJson(Map<String, dynamic> json) {
    return TravellerInvoiceModel(
      id: (json['id'] ?? '').toString(),
      invoiceNumber: (json['invoiceNumber'] ?? '').toString(),
      invoiceType: (json['invoiceType'] ?? '').toString(),
      grandTotalPaise: (json['grandTotalPaise'] as num?)?.toInt() ?? 0,
    );
  }
}
