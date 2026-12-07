import '../../core/api_client.dart';
import 'onboarding_models.dart';

class OnboardingRepository {
  OnboardingRepository({required ApiClient apiClient}) : _api = apiClient;

  final ApiClient _api;

  Future<OnboardingSnapshot> fetchOnboarding() async {
    final res = await _api.getJson('/farmers/me/onboarding');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return OnboardingSnapshot.fromJson(data['onboarding'] as Map<String, dynamic>? ?? const {});
  }

  Future<void> saveProfile({
    required String displayName,
    required String preferredLanguage,
    required String village,
    required String district,
    required String state,
    required String pincode,
    String? upiId,
    String? bankAccountNumber,
    String? ifscCode,
  }) async {
    await _api.putJson('/farmers/me/profile', {
      'displayName': displayName.trim(),
      'preferredLanguage': preferredLanguage,
      'village': village.trim(),
      'district': district.trim(),
      'state': state.trim(),
      'pincode': pincode.trim(),
      if (upiId != null && upiId.trim().isNotEmpty) 'upiId': upiId.trim(),
      if (bankAccountNumber != null && bankAccountNumber.trim().isNotEmpty)
        'bankAccountNumber': bankAccountNumber.trim(),
      if (ifscCode != null && ifscCode.trim().isNotEmpty) 'ifscCode': ifscCode.trim().toUpperCase(),
    });
  }

  Future<void> addFarm({
    required String name,
    required String address,
    required double latitude,
    required double longitude,
  }) async {
    await _api.postJson('/farmers/me/farms', {
      'name': name.trim(),
      'address': address.trim(),
      'latitude': latitude,
      'longitude': longitude,
    });
  }

  Future<void> uploadKycDocument({
    required String docType,
    required List<int> fileBytes,
    required String filename,
  }) async {
    await _api.multipartUpload(
      '/farmers/me/kyc/documents',
      fileBytes: fileBytes,
      filename: filename,
      fields: {'docType': docType},
    );
  }

  Future<String> submitKyc() async {
    final res = await _api.postJson('/farmers/me/kyc/submit');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return (data['verificationStatus'] ?? 'PENDING').toString();
  }
}
