import '../../core/api_client.dart';
import '../../core/token_storage.dart';
import 'auth_models.dart';

class AuthRepository {
  AuthRepository({required TravellerApiClient apiClient, required TokenStorage tokenStorage})
      : _api = apiClient,
        _storage = tokenStorage;

  final TravellerApiClient _api;
  final TokenStorage _storage;

  Future<TravellerUser?> restoreSession() async {
    final existing = await _storage.readTokens();
    if (existing == null) return null;
    try {
      final res = await _api.getJson('/auth/me');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final userJson = data['user'] as Map<String, dynamic>?;
      if (userJson == null) return null;
      return TravellerUser.fromJson(userJson);
    } catch (_) {
      await _storage.clearTokens();
      return null;
    }
  }

  Future<String?> requestOtp({required String phone}) async {
    final res = await _api.postJson('/auth/otp/request', {
      'phone': phone.trim(),
      'purpose': 'LOGIN',
      'role': 'TRAVELLER',
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return data['devOtp']?.toString();
  }

  Future<TravellerUser> verifyOtp({
    required String phone,
    required String code,
    String? name,
  }) async {
    final res = await _api.postJson('/auth/otp/verify', {
      'phone': phone.trim(),
      'code': code.trim(),
      'role': 'TRAVELLER',
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
    });
    return _persistAuth(res);
  }

  Future<TravellerUser> loginEmail({required String email, required String password}) async {
    final res = await _api.postJson('/auth/login', {
      'email': email.trim(),
      'password': password,
    });
    return _persistAuth(res);
  }

  Future<TravellerUser> registerTraveller({
    required String email,
    required String password,
    required String name,
    String? location,
  }) async {
    final res = await _api.postJson('/auth/register', {
      'email': email.trim(),
      'password': password,
      'name': name.trim(),
      'role': 'TRAVELLER',
      if (location != null && location.trim().isNotEmpty) 'location': location.trim(),
    });
    return _persistAuth(res);
  }

  Future<TravellerProfileModel> saveVehicleProfile({
    required String displayName,
    required String preferredLanguage,
    required String defaultVehicleType,
    String? vehicleNumber,
  }) async {
    final res = await _api.putJson('/travellers/me/profile', {
      'displayName': displayName.trim(),
      'preferredLanguage': preferredLanguage,
      'defaultVehicleType': defaultVehicleType,
      if (vehicleNumber != null && vehicleNumber.trim().isNotEmpty) 'vehicleNumber': vehicleNumber.trim(),
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return TravellerProfileModel.fromJson(data['profile'] as Map<String, dynamic>? ?? const {});
  }

  Future<void> logout() async {
    final tokens = await _storage.readTokens();
    await _storage.clearTokens();
    try {
      await _api.postJson('/auth/logout', {
        if (tokens?.refreshToken != null) 'refreshToken': tokens!.refreshToken,
      });
    } catch (_) {
      // Non-fatal
    }
  }

  Future<TravellerUser> _persistAuth(Map<String, dynamic> res) async {
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final token = (data['token'] ?? '').toString();
    final rt = data['refreshToken']?.toString();
    if (token.isNotEmpty) {
      await _storage.writeTokens(TravellerTokens(accessToken: token, refreshToken: rt));
    }
    return TravellerUser.fromJson(data['user'] as Map<String, dynamic>? ?? const {});
  }
}
