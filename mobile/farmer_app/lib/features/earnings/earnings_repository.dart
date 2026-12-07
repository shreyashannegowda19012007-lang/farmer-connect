import '../orders/orders_repository.dart';

class SimulatedEarningsSummary {
  const SimulatedEarningsSummary({
    required this.totalOrders,
    required this.deliveredOrders,
    required this.grossOrderValueInr,
    required this.deliveredValueInr,
  });

  final int totalOrders;
  final int deliveredOrders;
  final double grossOrderValueInr;
  final double deliveredValueInr;
}

class EarningsRepository {
  EarningsRepository({required OrdersRepository ordersRepository}) : _ordersRepo = ordersRepository;

  final OrdersRepository _ordersRepo;

  Future<SimulatedEarningsSummary> computeSimulatedSummary() async {
    final orders = await _ordersRepo.fetchMyOrders();
    final active = orders.where((o) => o.status != 'CANCELLED' && o.status != 'NO_SHOW').toList();
    final delivered = active.where((o) => o.status == 'DELIVERED' || o.status == 'PICKED_UP').toList();

    return SimulatedEarningsSummary(
      totalOrders: active.length,
      deliveredOrders: delivered.length,
      grossOrderValueInr: active.fold<double>(0, (acc, o) => acc + o.totalInr),
      deliveredValueInr: delivered.fold<double>(0, (acc, o) => acc + o.totalInr),
    );
  }
}
