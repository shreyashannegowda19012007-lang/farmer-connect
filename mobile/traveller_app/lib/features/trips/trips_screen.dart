import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';
import 'trip_models.dart';
import 'trips_repository.dart';

class TripsScreen extends StatefulWidget {
  const TripsScreen({
    super.key,
    required this.repository,
    required this.localeController,
    required this.onExploreTripCorridor,
  });

  final TripsRepository repository;
  final AppLocaleController localeController;
  final void Function(TripModel trip) onExploreTripCorridor;

  @override
  State<TripsScreen> createState() => _TripsScreenState();
}

class _TripsScreenState extends State<TripsScreen> {
  List<TripModel> _trips = [];
  List<PublicCorridorModel> _corridors = [];
  String? _selectedCorridorCode;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  final _originCtrl = TextEditingController(text: 'Bengaluru Majestic');
  final _destCtrl = TextEditingController(text: 'Mysuru Palace');
  double _originLat = 12.9716;
  double _originLng = 77.5946;
  double _destLat = 12.2958;
  double _destLng = 76.6394;
  String _vehicleType = 'SUV';
  double _radiusKm = 10;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _originCtrl.dispose();
    _destCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.repository.fetchMyTrips(),
        widget.repository.fetchActiveCorridors(),
      ]);
      if (!mounted) return;
      final list = results[0] as List<TripModel>;
      final corridors = results[1] as List<PublicCorridorModel>;
      setState(() {
        _trips = list;
        _corridors = corridors;
        if (_selectedCorridorCode == null && corridors.isNotEmpty) {
          _selectedCorridorCode = corridors.first.code;
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createTrip() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final trip = await widget.repository.createTrip(
        originName: _originCtrl.text,
        originLat: _originLat,
        originLng: _originLng,
        destinationName: _destCtrl.text,
        destinationLat: _destLat,
        destinationLng: _destLng,
        departureTime: DateTime.now().add(const Duration(hours: 4)),
        vehicleType: _vehicleType,
        corridorRadiusKm: _radiusKm,
      );
      await _load();
      widget.onExploreTripCorridor(trip);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t('plan_trip'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                if (_corridors.isNotEmpty) ...[
                  DropdownButtonFormField<String>(
                    key: const Key('corridor_picker_dropdown'),
                    initialValue: _selectedCorridorCode,
                    decoration: const InputDecoration(labelText: 'Highway Corridor'),
                    items: _corridors
                        .map(
                          (c) => DropdownMenuItem(
                            value: c.code,
                            child: Text('${c.code}: ${c.cityOrigin} → ${c.cityDestination}'),
                          ),
                        )
                        .toList(),
                    onChanged: (code) {
                      if (code == null) return;
                      final found = _corridors.firstWhere(
                        (c) => c.code == code,
                        orElse: () => _corridors.first,
                      );
                      setState(() {
                        _selectedCorridorCode = code;
                        _originCtrl.text = found.cityOrigin;
                        _destCtrl.text = found.cityDestination;
                        if (code == 'BLR_TMK_NH48') {
                          _originLat = 12.9716;
                          _originLng = 77.5946;
                          _destLat = 13.3379;
                          _destLng = 77.1173;
                        } else if (code == 'BLR_MYS_NH275') {
                          _originLat = 12.9716;
                          _originLng = 77.5946;
                          _destLat = 12.2958;
                          _destLng = 76.6394;
                        } else {
                          _originLat = found.centerLat + 0.12;
                          _originLng = found.centerLng + 0.12;
                          _destLat = found.centerLat - 0.12;
                          _destLng = found.centerLng - 0.12;
                        }
                      });
                    },
                  ),
                  const SizedBox(height: 8),
                ],
                Wrap(
                  spacing: 8,
                  children: [
                    ActionChip(
                      label: const Text('NH275: Bengaluru → Mysuru'),
                      onPressed: () => setState(() {
                        _originCtrl.text = 'Bengaluru Majestic';
                        _originLat = 12.9716;
                        _originLng = 77.5946;
                        _destCtrl.text = 'Mysuru Palace';
                        _destLat = 12.2958;
                        _destLng = 76.6394;
                      }),
                    ),
                    ActionChip(
                      label: const Text('NH48: Bengaluru → Tumakuru'),
                      onPressed: () => setState(() {
                        _originCtrl.text = 'Bengaluru Yeshwantpur';
                        _originLat = 12.9716;
                        _originLng = 77.5946;
                        _destCtrl.text = 'Tumakuru';
                        _destLat = 13.3379;
                        _destLng = 77.1173;
                      }),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(key: const Key('trip_origin_input'), controller: _originCtrl, decoration: const InputDecoration(labelText: 'Origin')),
                const SizedBox(height: 8),
                TextField(key: const Key('trip_dest_input'), controller: _destCtrl, decoration: const InputDecoration(labelText: 'Destination')),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: _vehicleType,
                  decoration: const InputDecoration(labelText: 'Vehicle Type'),
                  items: const [
                    DropdownMenuItem(value: 'TWO_WHEELER', child: Text('Two Wheeler')),
                    DropdownMenuItem(value: 'HATCHBACK', child: Text('Hatchback')),
                    DropdownMenuItem(value: 'SEDAN', child: Text('Sedan')),
                    DropdownMenuItem(value: 'SUV', child: Text('SUV')),
                    DropdownMenuItem(value: 'VAN', child: Text('Van')),
                    DropdownMenuItem(value: 'OTHER', child: Text('Other')),
                  ],
                  onChanged: (v) {
                    if (v != null) setState(() => _vehicleType = v);
                  },
                ),
                const SizedBox(height: 8),
                Text('Corridor Radius: ${_radiusKm.round()} km'),
                Slider(
                  min: 2,
                  max: 25,
                  divisions: 23,
                  value: _radiusKm,
                  onChanged: (v) => setState(() => _radiusKm = v),
                ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
                  ),
                ElevatedButton(
                  key: const Key('create_trip_btn'),
                  onPressed: _saving ? null : _createTrip,
                  child: Text(_saving ? 'Planning...' : 'Create Trip & Find Farms'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Text('My Trips (${_trips.length})', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        if (_loading)
          const Center(child: CircularProgressIndicator())
        else if (_trips.isEmpty)
          const Card(child: Padding(padding: EdgeInsets.all(18), child: Text('No trips created yet.')))
        else
          ..._trips.map(
            (trip) => Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                title: Text('${trip.originName} → ${trip.destinationName}', style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text(
                  '${trip.vehicleType} · Radius ${trip.corridorRadiusKm} km · ${((trip.routeDistanceMeters ?? 0) / 1000).toStringAsFixed(0)} km',
                ),
                trailing: ElevatedButton(
                  onPressed: () => widget.onExploreTripCorridor(trip),
                  child: const Text('Explore'),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
