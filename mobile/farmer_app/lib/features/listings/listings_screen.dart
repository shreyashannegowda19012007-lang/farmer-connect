import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import '../../l10n/voice_hint_button.dart';
import 'listing_models.dart';
import 'listings_repository.dart';

class ListingsScreen extends StatefulWidget {
  const ListingsScreen({
    super.key,
    required this.repository,
    required this.localeController,
    this.defaultLocation = 'Mandya',
  });

  final ListingsRepository repository;
  final AppLocaleController localeController;
  final String defaultLocation;

  @override
  State<ListingsScreen> createState() => _ListingsScreenState();
}

class _ListingsScreenState extends State<ListingsScreen> {
  List<ProduceListingModel> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await widget.repository.fetchMyListings();
      if (!mounted) return;
      setState(() => _items = list);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openCreateDialog() async {
    final cropCtrl = TextEditingController(text: 'Tomato');
    final qtyCtrl = TextEditingController(text: '200');
    final priceCtrl = TextEditingController(text: '35');
    final locCtrl = TextEditingController(text: widget.defaultLocation);
    final minCtrl = TextEditingController(text: '5');
    final pickupCtrl = TextEditingController();
    var unit = 'KG';
    var tier = 'BOTH';
    var grade = 'Grade A';

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              title: Text(widget.localeController.t('add_listing')),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextField(key: const Key('create_crop'), controller: cropCtrl, decoration: const InputDecoration(labelText: 'Crop')),
                    const SizedBox(height: 8),
                    TextField(key: const Key('create_qty'), controller: qtyCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Quantity')),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      initialValue: unit,
                      decoration: const InputDecoration(labelText: 'Unit'),
                      items: const [
                        DropdownMenuItem(value: 'KG', child: Text('KG')),
                        DropdownMenuItem(value: 'QUINTAL', child: Text('QUINTAL')),
                        DropdownMenuItem(value: 'CRATE', child: Text('CRATE')),
                        DropdownMenuItem(value: 'BUNCH', child: Text('BUNCH')),
                      ],
                      onChanged: (v) => setDialogState(() => unit = v ?? 'KG'),
                    ),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String>(
                      initialValue: tier,
                      decoration: const InputDecoration(labelText: 'Selling Tier'),
                      items: const [
                        DropdownMenuItem(value: 'BOTH', child: Text('Retail & Bulk')),
                        DropdownMenuItem(value: 'RETAIL_SMALL', child: Text('Retail Small')),
                        DropdownMenuItem(value: 'BULK_WHOLESALE', child: Text('Bulk Wholesale')),
                      ],
                      onChanged: (v) => setDialogState(() => tier = v ?? 'BOTH'),
                    ),
                    const SizedBox(height: 8),
                    TextField(key: const Key('create_price'), controller: priceCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Expected Price (INR/unit)')),
                    const SizedBox(height: 8),
                    TextField(controller: minCtrl, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Min Order Qty')),
                    const SizedBox(height: 8),
                    TextField(controller: locCtrl, decoration: const InputDecoration(labelText: 'Location')),
                    const SizedBox(height: 8),
                    TextField(controller: pickupCtrl, decoration: const InputDecoration(labelText: 'Pickup Point (Optional)')),
                  ],
                ),
              ),
              actions: [
                TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
                ElevatedButton(
                  key: const Key('submit_listing_btn'),
                  onPressed: () async {
                    final nav = Navigator.of(ctx);
                    await widget.repository.createListing(
                      crop: cropCtrl.text,
                      quantity: double.tryParse(qtyCtrl.text) ?? 100,
                      harvestDate: DateTime.now().toIso8601String().split('T').first,
                      location: locCtrl.text,
                      qualityGrade: grade,
                      expectedPrice: double.tryParse(priceCtrl.text) ?? 30,
                      unit: unit,
                      listingTier: tier,
                      minOrderQty: double.tryParse(minCtrl.text) ?? 1,
                      pickupPointName: pickupCtrl.text,
                    );
                    if (ctx.mounted) nav.pop(true);
                  },
                  child: const Text('Publish'),
                ),
              ],
            );
          },
        );
      },
    );

    if (created == true) {
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('add_listing_fab'),
        onPressed: _openCreateDialog,
        icon: const Icon(Icons.add),
        label: Text(t('add_listing')),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${t('tab_listings')} (${_items.length})',
                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                          ),
                          VoiceHintButton(
                            label: t('voice_hint'),
                            hintText: 'Tap Add Listing to publish harvest with unit and pickup point.',
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      if (_items.isEmpty)
                        const Card(
                          child: Padding(
                            padding: EdgeInsets.all(20),
                            child: Text('No produce listings yet. Tap + Add Listing below.'),
                          ),
                        )
                      else
                        ..._items.map((item) => Card(
                              margin: const EdgeInsets.only(bottom: 12),
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text('${item.crop} (${item.qualityGrade})', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                                        Chip(label: Text(item.status)),
                                      ],
                                    ),
                                    Text('${item.quantity} ${item.unit} · ₹${item.expectedPrice}/${item.unit} · ${item.listingTier}'),
                                    Text('${item.location}${item.pickupPointName != null ? ' · Pickup: ${item.pickupPointName}' : ''}'),
                                    const SizedBox(height: 8),
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.end,
                                      children: [
                                        TextButton.icon(
                                          onPressed: () async {
                                            await widget.repository.deleteListing(item.id);
                                            await _load();
                                          },
                                          icon: const Icon(Icons.delete_outline, color: Color(0xFFBA3D2D)),
                                          label: const Text('Delete', style: TextStyle(color: Color(0xFFBA3D2D))),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            )),
                    ],
                  ),
                ),
    );
  }
}
