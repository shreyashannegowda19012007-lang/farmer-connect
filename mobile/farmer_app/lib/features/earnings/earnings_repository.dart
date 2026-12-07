import '../../core/api_client.dart';
import '../orders/orders_repository.dart';

class FarmerPayoutModel {
  const FarmerPayoutModel({
    required this.id,
    required this.orderId,
    required this.crop,
    required this.grossAmountPaise,
    required this.platformFeePaise,
    required this.gstOnFeePaise,
    required this.netPayoutPaise,
    required this.status,
    this.providerTransferId,
  });

  final String id;
  final String orderId;
  final String crop;
  final int grossAmountPaise;
  final int platformFeePaise;
  final int gstOnFeePaise;
  final int netPayoutPaise;
  final String status;
  final String? providerTransferId;

  factory FarmerPayoutModel.fromJson(Map<String, dynamic> json) {
    final order = json['order'] as Map<String, dynamic>? ?? const {};
    final produce = order['produce'] as Map<String, dynamic>? ?? const {};
    return FarmerPayoutModel(
      id: (json['id'] ?? '').toString(),
      orderId: (json['orderId'] ?? '').toString(),
      crop: (produce['crop'] ?? 'Produce').toString(),
      grossAmountPaise: (json['grossAmountPaise'] as num?)?.toInt() ?? 0,
      platformFeePaise: (json['platformFeePaise'] as num?)?.toInt() ?? 0,
      gstOnFeePaise: (json['gstOnFeePaise'] as num?)?.toInt() ?? 0,
      netPayoutPaise: (json['netPayoutPaise'] as num?)?.toInt() ?? 0,
      status: (json['status'] ?? 'SCHEDULED').toString(),
      providerTransferId: json['providerTransferId']?.toString(),
    );
  }
}

class FarmerInvoiceModel {
  const FarmerInvoiceModel({
    required this.id,
    required this.invoiceNumber,
    required this.invoiceType,
    required this.grandTotalPaise,
    required this.totalTaxPaise,
    required this.hsnSacCode,
  });

  final String id;
  final String invoiceNumber;
  final String invoiceType;
  final int grandTotalPaise;
  final int totalTaxPaise;
  final String hsnSacCode;

  factory FarmerInvoiceModel.fromJson(Map<String, dynamic> json) {
    return FarmerInvoiceModel(
      id: (json['id'] ?? '').toString(),
      invoiceNumber: (json['invoiceNumber'] ?? '').toString(),
      invoiceType: (json['invoiceType'] ?? '').toString(),
      grandTotalPaise: (json['grandTotalPaise'] as num?)?.toInt() ?? 0,
      totalTaxPaise: (json['totalTaxPaise'] as num?)?.toInt() ?? 0,
      hsnSacCode: (json['hsnSacCode'] ?? '').toString(),
    );
  }
}

class SimulatedEarningsSummary {
  const SimulatedEarningsSummary({
    required this.totalOrders,
    required this.deliveredOrders,
    required this.grossOrderValueInr,
    required this.deliveredValueInr,
    this.paymentMode = 'SIMULATED',
    this.paymentDisclosure,
    this.payouts = const [],
    this.invoices = const [],
  });

  final int totalOrders;
  final int deliveredOrders;
  final double grossOrderValueInr;
  final double deliveredValueInr;
  final String paymentMode;
  final String? paymentDisclosure;
  final List<FarmerPayoutModel> payouts;
  final List<FarmerInvoiceModel> invoices;

  int get scheduledPayoutPaise => payouts
      .where((p) => p.status == 'SCHEDULED' || p.status == 'PROCESSING')
      .fold<int>(0, (s, p) => s + p.netPayoutPaise);

  int get transferredPayoutPaise => payouts
      .where((p) => p.status == 'TRANSFERRED')
      .fold<int>(0, (s, p) => s + p.netPayoutPaise);
}

class EarningsRepository {
  EarningsRepository({required OrdersRepository ordersRepository, ApiClient? apiClient})
      : _ordersRepo = ordersRepository,
        _api = apiClient;

  final OrdersRepository _ordersRepo;
  final ApiClient? _api;

  Future<SimulatedEarningsSummary> computeSimulatedSummary() async {
    final orders = await _ordersRepo.fetchMyOrders();
    final active = orders.where((o) => o.status != 'CANCELLED' && o.status != 'NO_SHOW').toList();
    final delivered = active.where((o) => o.status == 'DELIVERED' || o.status == 'PICKED_UP').toList();

    String mode = 'SIMULATED';
    String? disclosure;
    List<FarmerPayoutModel> payouts = const [];
    List<FarmerInvoiceModel> invoices = const [];

    final api = _api;
    if (api != null) {
      try {
        final cfg = await api.getJson('/payments/config');
        final data = cfg['data'] as Map<String, dynamic>? ?? const {};
        mode = (data['mode'] ?? 'SIMULATED').toString();
        disclosure = data['disclosure']?.toString();
      } catch (_) {}

      try {
        final pRes = await api.getJson('/payouts/mine');
        final pList = ((pRes['data'] as Map<String, dynamic>?)?['payouts'] as List?) ?? const [];
        payouts = pList.map((e) => FarmerPayoutModel.fromJson(e as Map<String, dynamic>)).toList();
      } catch (_) {}

      try {
        final iRes = await api.getJson('/invoices/mine');
        final iList = ((iRes['data'] as Map<String, dynamic>?)?['invoices'] as List?) ?? const [];
        invoices = iList.map((e) => FarmerInvoiceModel.fromJson(e as Map<String, dynamic>)).toList();
      } catch (_) {}
    }

    return SimulatedEarningsSummary(
      totalOrders: active.length,
      deliveredOrders: delivered.length,
      grossOrderValueInr: active.fold<double>(0, (acc, o) => acc + o.totalInr),
      deliveredValueInr: delivered.fold<double>(0, (acc, o) => acc + o.totalInr),
      paymentMode: mode,
      paymentDisclosure: disclosure,
      payouts: payouts,
      invoices: invoices,
    );
  }
}
