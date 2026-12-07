class CartItemModel {
  const CartItemModel({
    required this.id,
    required this.produceId,
    required this.crop,
    required this.unit,
    required this.quantity,
    required this.unitPrice,
    required this.availableNowQty,
    this.pickupPointName,
    this.pickupSlotId,
    this.lineTotalPaise = 0,
  });

  final String id;
  final String produceId;
  final String crop;
  final String unit;
  final double quantity;
  final double unitPrice;
  final double availableNowQty;
  final String? pickupPointName;
  final String? pickupSlotId;
  final int lineTotalPaise;

  factory CartItemModel.fromJson(Map<String, dynamic> json) {
    final produce = json['produce'] as Map<String, dynamic>? ?? const {};
    return CartItemModel(
      id: (json['id'] ?? '').toString(),
      produceId: (json['produceId'] ?? '').toString(),
      crop: (produce['crop'] ?? 'Produce').toString(),
      unit: (produce['unit'] ?? 'KG').toString(),
      quantity: (json['quantity'] as num?)?.toDouble() ?? 0,
      unitPrice: (json['unitPrice'] as num?)?.toDouble() ?? 0,
      availableNowQty: (json['availableNowQty'] as num?)?.toDouble() ?? 0,
      pickupPointName: produce['pickupPointName']?.toString(),
      pickupSlotId: json['pickupSlotId']?.toString(),
      lineTotalPaise: (json['lineTotalPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class CartSummaryModel {
  const CartSummaryModel({
    required this.items,
    required this.totalAmountPaise,
    this.expiresAt,
    required this.activeReservationCount,
  });

  final List<CartItemModel> items;
  final int totalAmountPaise;
  final DateTime? expiresAt;
  final int activeReservationCount;

  factory CartSummaryModel.fromJson(Map<String, dynamic> json) {
    final rawItems = (json['items'] as List?) ?? const [];
    final rawRes = (json['activeReservations'] as List?) ?? const [];
    final rawExp = json['expiresAt']?.toString();
    return CartSummaryModel(
      items: rawItems.map((e) => CartItemModel.fromJson(e as Map<String, dynamic>)).toList(),
      totalAmountPaise: (json['totalAmountPaise'] as num?)?.toInt() ?? 0,
      expiresAt: rawExp != null ? DateTime.tryParse(rawExp) : null,
      activeReservationCount: rawRes.length,
    );
  }
}
