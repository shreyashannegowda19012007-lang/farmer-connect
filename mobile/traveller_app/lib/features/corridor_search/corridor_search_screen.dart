import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import '../cart_booking/cart_repository.dart';
import '../trips/trip_models.dart';
import 'corridor_models.dart';
import 'corridor_repository.dart';

class CorridorSearchScreen extends StatefulWidget {
  const CorridorSearchScreen({
    super.key,
    required this.corridorRepository,
    required this.cartRepository,
    required this.localeController,
    this.activeTrip,
    required this.onAddedToCart,
  });

  final CorridorRepository corridorRepository;
  final CartRepository cartRepository;
  final AppLocaleController localeController;
  final TripModel? activeTrip;
  final VoidCallback onAddedToCart;

  @override
  State<CorridorSearchScreen> createState() => _CorridorSearchScreenState();
}

class _CorridorSearchScreenState extends State<CorridorSearchScreen> {
  CorridorSearchResult? _result;
  bool _loading = true;
  bool _verifiedOnly = false;
  String _sortBy = 'recommended';
  String? _error;
  final _cropCtrl = TextEditingController();
  final Map<String, String> _selectedSlots = {};

  @override
  void initState() {
    super.initState();
    _search();
  }

  @override
  void didUpdateWidget(covariant CorridorSearchScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.activeTrip?.id != widget.activeTrip?.id) {
      _search();
    }
  }

  @override
  void dispose() {
    _cropCtrl.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final trip = widget.activeTrip;
      final res = trip != null
          ? await widget.corridorRepository.searchAlongTrip(
              tripId: trip.id,
              crop: _cropCtrl.text,
              verifiedOnly: _verifiedOnly,
              sortBy: _sortBy,
            )
          : await widget.corridorRepository.searchAdHoc(
              originLat: 12.9716,
              originLng: 77.5946,
              destinationLat: 12.2958,
              destinationLng: 76.6394,
              corridorRadiusKm: 12,
              crop: _cropCtrl.text,
              verifiedOnly: _verifiedOnly,
              sortBy: _sortBy,
            );
      if (!mounted) return;
      for (final p in res.produce) {
        if (p.pickupSlots.isNotEmpty && !_selectedSlots.containsKey(p.id)) {
          _selectedSlots[p.id] = p.pickupSlots.first.id;
        }
      }
      setState(() => _result = res);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addToCart(CorridorProduceModel p) async {
    try {
      await widget.cartRepository.addItem(
        produceId: p.id,
        quantity: p.minOrderQty > 0 ? p.minOrderQty : 1,
        pickupSlotId: _selectedSlots[p.id],
        tripId: widget.activeTrip?.id,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Added ${p.crop} to Cart')),
      );
      widget.onAddedToCart();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    final items = _result?.produce ?? const [];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(t('corridor_title'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        if (_result?.isSimulation != false)
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBE6),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: const Color(0xFFFFE58F)),
            ),
            child: Text(
              'Route: ${widget.activeTrip != null ? '${widget.activeTrip!.originName} → ${widget.activeTrip!.destinationName}' : 'NH275 Bengaluru → Mysuru'} · Provider: ${_result?.provider ?? 'mock'} (Simulation)',
              style: const TextStyle(fontSize: 12, color: Color(0xFF614700)),
            ),
          ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _cropCtrl,
                decoration: const InputDecoration(labelText: 'Filter Crop (e.g. Mango)'),
              ),
            ),
            const SizedBox(width: 8),
            ElevatedButton(onPressed: _search, child: const Text('Find')),
          ],
        ),
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Verified Farmers Only'),
          value: _verifiedOnly,
          onChanged: (v) {
            setState(() => _verifiedOnly = v == true);
            _search();
          },
        ),
        DropdownButtonFormField<String>(
          key: const Key('corridor_sort_dropdown'),
          initialValue: _sortBy,
          decoration: const InputDecoration(labelText: 'Sort By', isDense: true),
          items: const [
            DropdownMenuItem(value: 'recommended', child: Text('Recommended (Composite)')),
            DropdownMenuItem(value: 'detour', child: Text('Lowest Detour')),
            DropdownMenuItem(value: 'price_asc', child: Text('Price Low to High')),
            DropdownMenuItem(value: 'rating', child: Text('Highest Farmer Rating')),
            DropdownMenuItem(value: 'freshness', child: Text('Freshest Harvest')),
          ],
          onChanged: (val) {
            if (val != null) {
              setState(() => _sortBy = val);
              _search();
            }
          },
        ),
        const SizedBox(height: 8),
        if (_loading)
          const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator()))
        else if (_error != null)
          Text(_error!, style: const TextStyle(color: Color(0xFFA8071A)))
        else if (items.isEmpty)
          const Card(child: Padding(padding: EdgeInsets.all(18), child: Text('No route produce matches your filters.')))
        else
          ...items.map(
            (p) => Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            p.crop,
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                          ),
                        ),
                        if (p.supplierVerified)
                          const Chip(label: Text('Verified Farmer'), backgroundColor: Color(0xFFE6F4EA)),
                      ],
                    ),
                    Text('${p.supplierName} · ${p.pickupPointName ?? p.location}'),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 8,
                      children: [
                        Chip(label: Text('${p.distanceKm.toStringAsFixed(1)} km off-route')),
                        Chip(label: Text('~${p.detourMinutes} min detour')),
                        Chip(label: Text('ETA +${p.pickupEtaMinutesFromStart}m')),
                        if (p.rankingScore != null)
                          Chip(
                            label: Text('Score ${p.rankingScore!.toStringAsFixed(1)}/100'),
                            backgroundColor: const Color(0xFFE6F4EA),
                          ),
                        ...p.explanationTags.take(2).map((tag) => Chip(label: Text(tag))),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text('Bookable: ${p.availableNowQty} ${p.unit} · ₹${p.expectedPrice}/${p.unit} (Min ${p.minOrderQty})'),
                    if (p.pickupSlots.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      const Text('Pickup Slot:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12)),
                      Wrap(
                        spacing: 6,
                        children: p.pickupSlots.take(3).map((slot) {
                          final selected = _selectedSlots[p.id] == slot.id;
                          return ChoiceChip(
                            label: Text('${slot.slotStart.substring(11, 16)}-${slot.slotEnd.substring(11, 16)} (${slot.remainingCapacity})'),
                            selected: selected,
                            onSelected: (_) => setState(() => _selectedSlots[p.id] = slot.id),
                          );
                        }).toList(),
                      ),
                    ],
                    const SizedBox(height: 10),
                    ElevatedButton(
                      key: Key('add_cart_${p.crop}'),
                      onPressed: () => _addToCart(p),
                      child: const Text('Add to Cart'),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}
