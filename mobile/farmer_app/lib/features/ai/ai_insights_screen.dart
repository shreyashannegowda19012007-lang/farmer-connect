import 'dart:convert';
import 'package:flutter/material.dart';
import '../../core/api_client.dart';

// Valid minimal 1x1 PNG sample bytes used when testing quick camera/sample snapshot fallback
final List<int> _sampleProducePngBytes = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

class AiInsightsScreen extends StatefulWidget {
  const AiInsightsScreen({super.key, required this.apiClient});

  final ApiClient apiClient;

  @override
  State<AiInsightsScreen> createState() => _AiInsightsScreenState();
}

class _AiInsightsScreenState extends State<AiInsightsScreen> {
  String _crop = 'Tomato';
  Map<String, dynamic>? _priceData;
  Map<String, dynamic>? _qualityResult;
  List<Map<String, dynamic>> _recommendations = [];
  bool _loading = true;
  bool _busyVision = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadInsights();
  }

  Future<void> _loadInsights() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final priceRes = await widget.apiClient.getJson('/ai/price-guidance?crop=$_crop&region=Bengaluru');
      final recoRes = await widget.apiClient.getJson('/recommendations/mine');
      if (!mounted) return;
      final recos = (recoRes['data']?['recommendations'] as List?) ?? const [];
      setState(() {
        _priceData = priceRes['data'] as Map<String, dynamic>?;
        _recommendations = recos.map((e) => Map<String, dynamic>.from(e as Map)).toList();
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _runSampleVisionCheck() async {
    setState(() {
      _busyVision = true;
      _error = null;
    });
    try {
      final res = await widget.apiClient.multipartUpload(
        '/ai/quality/assess',
        fileBytes: _sampleProducePngBytes,
        filename: '${_crop.toLowerCase()}-sample.png',
        fileField: 'image',
        fields: {'cropHint': _crop},
      );
      if (!mounted) return;
      setState(() => _qualityResult = res['data'] as Map<String, dynamic>?);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busyVision = false);
    }
  }

  Future<void> _dismissReco(String id) async {
    try {
      await widget.apiClient.postJson('/recommendations/$id/dismiss');
      if (!mounted) return;
      setState(() {
        _recommendations.removeWhere((r) => r['id'] == id);
      });
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final priceMode = (_priceData?['mode'] ?? 'FALLBACK_SIMULATION').toString();
    final isStatisticalPrice =
        priceMode == 'STATISTICAL_MODEL' && ((_priceData?['sampleCount'] as num?)?.toInt() ?? 0) >= 14;
    final metrics = _priceData?['metrics'] as Map<String, dynamic>?;

    final assessment = _qualityResult?['assessment'] as Map<String, dynamic>?;
    final isLiveVision = assessment?['mode'] == 'LIVE_AI';

    return Scaffold(
      appBar: AppBar(title: const Text('AI Price & Quality Insights')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (_error != null)
                  Container(
                    padding: const EdgeInsets.all(10),
                    margin: const EdgeInsets.only(bottom: 12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(_error!, style: const TextStyle(color: Color(0xFF991B1B))),
                  ),
                Row(
                  children: [
                    const Text('Crop: ', style: TextStyle(fontWeight: FontWeight.w600)),
                    const SizedBox(width: 8),
                    DropdownButton<String>(
                      key: const Key('ai_crop_dropdown'),
                      value: _crop,
                      items: const ['Tomato', 'Onion', 'Potato', 'Mango', 'Guava']
                          .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                          .toList(),
                      onChanged: (val) {
                        if (val != null) {
                          setState(() => _crop = val);
                          _loadInsights();
                        }
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text('Statistical Price Guidance', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                            Chip(
                              key: const Key('farmer_price_mode_chip'),
                              label: Text(
                                isStatisticalPrice ? 'STATISTICAL MODEL' : 'FALLBACK ESTIMATE',
                                style: const TextStyle(fontSize: 11),
                              ),
                              backgroundColor: isStatisticalPrice ? const Color(0xFFE6F4EA) : const Color(0xFFFFF7ED),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        if (metrics != null) ...[
                          Text(
                            'Recommendation: ${metrics['recommendation']} · Current ₹${(((metrics['currentPricePaise'] as num?) ?? 0) / 100).toStringAsFixed(2)}/kg → 7d ₹${(((metrics['projected7dPaise'] as num?) ?? 0) / 100).toStringAsFixed(2)}/kg',
                            style: const TextStyle(fontSize: 13),
                          ),
                          const SizedBox(height: 4),
                          Text((_priceData?['disclosure'] ?? '').toString(), style: const TextStyle(fontSize: 12, color: Colors.black54)),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Text('Produce Quality Vision', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                            Chip(
                              key: const Key('farmer_vision_mode_chip'),
                              label: Text(
                                isLiveVision ? 'LIVE AI VISION' : 'IMAGE FALLBACK (SIMULATED)',
                                style: const TextStyle(fontSize: 11),
                              ),
                              backgroundColor: isLiveVision ? const Color(0xFFE6F4EA) : const Color(0xFFFFF7ED),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        ElevatedButton.icon(
                          key: const Key('run_quality_check_btn'),
                          onPressed: _busyVision ? null : _runSampleVisionCheck,
                          icon: const Icon(Icons.camera_alt_outlined),
                          label: Text(_busyVision ? 'Analyzing...' : 'Run Quality Grading Sample'),
                        ),
                        if (assessment != null) ...[
                          const SizedBox(height: 8),
                          Text(
                            'Grade ${assessment['predictedGrade']} · Freshness ${assessment['freshnessScore']}/100 (${assessment['provider']})',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                const Text('Personalized Recommendations', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                if (_recommendations.isEmpty)
                  const Card(child: Padding(padding: EdgeInsets.all(14), child: Text('No active recommendations right now.')))
                else
                  ..._recommendations.map(
                    (rec) => Card(
                      child: ListTile(
                        title: Text((rec['title'] ?? '').toString()),
                        subtitle: Text((rec['body'] ?? '').toString()),
                        trailing: IconButton(
                          key: Key('dismiss_reco_${rec['id']}'),
                          icon: const Icon(Icons.close),
                          onPressed: () => _dismissReco((rec['id'] ?? '').toString()),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}
