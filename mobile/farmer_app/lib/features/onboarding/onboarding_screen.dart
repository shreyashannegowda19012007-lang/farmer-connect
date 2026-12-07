import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../l10n/app_strings.dart';
import '../../l10n/voice_hint_button.dart';
import 'onboarding_models.dart';
import 'onboarding_repository.dart';

typedef PickFileBytesCallback = Future<({List<int> bytes, String filename})?> Function();

class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({
    super.key,
    required this.repository,
    required this.localeController,
    this.onVerificationUpdated,
    this.pickFileBytes,
  });

  final OnboardingRepository repository;
  final AppLocaleController localeController;
  final void Function(String status)? onVerificationUpdated;
  final PickFileBytesCallback? pickFileBytes;

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  OnboardingSnapshot? _snapshot;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _success;

  final _nameCtrl = TextEditingController();
  final _villageCtrl = TextEditingController();
  final _districtCtrl = TextEditingController();
  final _stateCtrl = TextEditingController(text: 'Karnataka');
  final _pincodeCtrl = TextEditingController();
  final _upiCtrl = TextEditingController();

  final _farmNameCtrl = TextEditingController();
  final _farmAddrCtrl = TextEditingController();
  final _farmLatCtrl = TextEditingController(text: '12.5218');
  final _farmLngCtrl = TextEditingController(text: '76.8951');

  String _selectedDocType = 'AADHAAR_FRONT';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _villageCtrl.dispose();
    _districtCtrl.dispose();
    _stateCtrl.dispose();
    _pincodeCtrl.dispose();
    _upiCtrl.dispose();
    _farmNameCtrl.dispose();
    _farmAddrCtrl.dispose();
    _farmLatCtrl.dispose();
    _farmLngCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final snap = await widget.repository.fetchOnboarding();
      if (!mounted) return;
      if (snap.profile != null) {
        _nameCtrl.text = snap.profile!.displayName;
        _villageCtrl.text = snap.profile!.village;
        _districtCtrl.text = snap.profile!.district;
        _stateCtrl.text = snap.profile!.state;
        _pincodeCtrl.text = snap.profile!.pincode;
        _upiCtrl.text = snap.profile!.upiId ?? '';
      }
      widget.onVerificationUpdated?.call(snap.verificationStatus);
      setState(() => _snapshot = snap);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _saveProfile() async {
    setState(() {
      _saving = true;
      _error = null;
      _success = null;
    });
    try {
      await widget.repository.saveProfile(
        displayName: _nameCtrl.text,
        preferredLanguage: widget.localeController.lang.code,
        village: _villageCtrl.text,
        district: _districtCtrl.text,
        state: _stateCtrl.text,
        pincode: _pincodeCtrl.text,
        upiId: _upiCtrl.text,
      );
      _success = 'Profile saved.';
      await _load();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _addFarm() async {
    setState(() {
      _saving = true;
      _error = null;
      _success = null;
    });
    try {
      await widget.repository.addFarm(
        name: _farmNameCtrl.text,
        address: _farmAddrCtrl.text,
        latitude: double.tryParse(_farmLatCtrl.text) ?? 12.5218,
        longitude: double.tryParse(_farmLngCtrl.text) ?? 76.8951,
      );
      _farmNameCtrl.clear();
      _farmAddrCtrl.clear();
      _success = 'Farm GPS mapped.';
      await _load();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _pickAndUploadKyc() async {
    setState(() {
      _error = null;
      _success = null;
    });
    final pickerResult = widget.pickFileBytes != null
        ? await widget.pickFileBytes!()
        : await _defaultPickImage();
    if (pickerResult == null) return;

    setState(() => _saving = true);
    try {
      await widget.repository.uploadKycDocument(
        docType: _selectedDocType,
        fileBytes: pickerResult.bytes,
        filename: pickerResult.filename,
      );
      _success = 'Private KYC document uploaded.';
      await _load();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<({List<int> bytes, String filename})?> _defaultPickImage() async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(source: ImageSource.gallery, maxWidth: 1600);
    if (picked == null) return null;
    final bytes = await picked.readAsBytes();
    return (bytes: bytes, filename: picked.name);
  }

  Future<void> _submitKyc() async {
    setState(() {
      _saving = true;
      _error = null;
      _success = null;
    });
    try {
      await widget.repository.submitKyc();
      _success = 'KYC submitted for Admin review.';
      await _load();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.localeController.t;
    if (_loading && _snapshot == null) {
      return const Center(child: CircularProgressIndicator());
    }

    final snap = _snapshot;
    final status = snap?.verificationStatus ?? 'UNVERIFIED';

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Chip(
                        label: Text('KYC: $status'),
                        backgroundColor: status == 'VERIFIED'
                            ? const Color(0xFFE6F4EA)
                            : status == 'REJECTED'
                                ? const Color(0xFFFFF1F0)
                                : const Color(0xFFFFF7E6),
                      ),
                      VoiceHintButton(
                        label: t('voice_hint'),
                        hintText: 'Complete profile, farm GPS, and upload identity plus bank proof.',
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(t('sandbox_notice'), style: const TextStyle(fontSize: 12, color: Color(0xFF614700))),
                  if (status == 'REJECTED' && snap?.rejectionReason != null) ...[
                    const SizedBox(height: 8),
                    Text('Rejected: ${snap!.rejectionReason}', style: const TextStyle(color: Color(0xFFA8071A), fontWeight: FontWeight.w600)),
                  ],
                ],
              ),
            ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(_error!, style: const TextStyle(color: Color(0xFFA8071A))),
            ),
          if (_success != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(_success!, style: const TextStyle(color: Color(0xFF176B42), fontWeight: FontWeight.w600)),
            ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Step 2 · Farmer Profile', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'Full Name')),
                  const SizedBox(height: 8),
                  TextField(controller: _villageCtrl, decoration: const InputDecoration(labelText: 'Village')),
                  const SizedBox(height: 8),
                  TextField(controller: _districtCtrl, decoration: const InputDecoration(labelText: 'District')),
                  const SizedBox(height: 8),
                  TextField(controller: _stateCtrl, decoration: const InputDecoration(labelText: 'State')),
                  const SizedBox(height: 8),
                  TextField(controller: _pincodeCtrl, decoration: const InputDecoration(labelText: 'PIN Code (6 digits)')),
                  const SizedBox(height: 8),
                  TextField(controller: _upiCtrl, decoration: const InputDecoration(labelText: 'UPI ID (Optional)')),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: _saving ? null : _saveProfile,
                    child: Text(t('save_profile')),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Step 3 · Map Farm (${snap?.farms.length ?? 0} mapped)', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  TextField(controller: _farmNameCtrl, decoration: const InputDecoration(labelText: 'Farm Name')),
                  const SizedBox(height: 8),
                  TextField(controller: _farmAddrCtrl, decoration: const InputDecoration(labelText: 'Farm Address')),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(child: TextField(controller: _farmLatCtrl, decoration: const InputDecoration(labelText: 'Lat'))),
                      const SizedBox(width: 8),
                      Expanded(child: TextField(controller: _farmLngCtrl, decoration: const InputDecoration(labelText: 'Lng'))),
                    ],
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: _saving ? null : _addFarm,
                    child: Text(t('save_farm')),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Step 4 · Private KYC Docs (${snap?.documents.length ?? 0})', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedDocType,
                    items: const [
                      DropdownMenuItem(value: 'AADHAAR_FRONT', child: Text('Aadhaar Front')),
                      DropdownMenuItem(value: 'AADHAAR_BACK', child: Text('Aadhaar Back')),
                      DropdownMenuItem(value: 'PAN_CARD', child: Text('PAN Card')),
                      DropdownMenuItem(value: 'BANK_PASSBOOK', child: Text('Bank Passbook')),
                      DropdownMenuItem(value: 'FARM_PROOF', child: Text('Farm Land Proof')),
                      DropdownMenuItem(value: 'SELFIE', child: Text('Selfie')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _selectedDocType = v);
                    },
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    key: const Key('upload_kyc_btn'),
                    onPressed: _saving ? null : _pickAndUploadKyc,
                    icon: const Icon(Icons.upload_file),
                    label: Text(t('upload_kyc')),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    key: const Key('submit_kyc_btn'),
                    onPressed: (_saving || snap == null || !snap.profileComplete || !snap.farmMapped || !snap.kycDocumentsUploaded)
                        ? null
                        : _submitKyc,
                    child: Text(t('submit_kyc')),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
