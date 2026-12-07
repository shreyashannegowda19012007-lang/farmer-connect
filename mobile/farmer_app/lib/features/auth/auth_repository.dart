import '../../core/api_client.dart';
import '../../core/token_storage.dart';
import 'auth_models.dart';

class AuthRepository {
  AuthRepository({
    required ApiClient apiClient,
    required TokenStorage tokenStorage,
  })  : _api = apiClient,
        _storage = tokenStorage;

  final ApiClient _api;
  final TokenStorage _storage;

  Future<FarmerUser?> restoreSession() async {
    final existing = await _storage.readTokens();
    if (existing == null) return null;
    try {
      final res = await _api.getJson('/auth/me');
      final data = res['data'] as Map<String, dynamic>? ?? const {};
      final userJson = data['user'] as Map<String, dynamic>?;
      if (userJson == null) return null;
      return FarmerUser.fromJson(userJson);
    } catch (_) {
      await _storage.clearTokens();
      return null;
    }
  }

  Future<String?> requestOtp({required String phone, String role = 'FARMER'}) async {
    final res = await _api.postJson('/auth/otp/request', {
      'phone': phone,
      'purpose': 'LOGIN',
      'role': role,
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return data['devOtp']?.toString();
  }

  Future<FarmerUser> verifyOtp({
    required String phone,
    required String otp,
    String? name,
    String role = 'FARMER',
  }) async {
    final res = await _api.postJson('/auth/otp/verify', {
      'phone': phone,
      'code': otp,
      'role': role,
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
    });
    return _persistAuth(res);
  }

  Future<FarmerUser> loginEmail({
    required String email,
    required String password,
  }) async {
    final res = await _api.postJson('/auth/login', {
      'email': email.trim(),
      'password': password,
    });
    return _persistAuth(res);
  }

  Future<void> logout() async {
    final tokens = await _storage.readTokens();
    await _storage.clearTokens();
    try {
      await _api.postJson('/auth/logout', {
        if (tokens?.refreshToken != null) 'refreshToken': tokens!.refreshToken,
      });
    } catch (_) {
      // Ignore network errors on logout
    }
  }

  Future<FarmerUser> _persistAuth(Map<String, dynamic> res) async {
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final token = (data['token'] ?? '').toString();
    final refreshToken = data['refreshToken']?.toString();
    if (token.isNotEmpty) {
      await _storage.writeTokens(AuthTokens(accessToken: token, refreshToken: refreshToken));
    }
    final userJson = data['user'] as Map<String, dynamic>? ?? const {};
    return FarmerUser.fromJson(userJson);
  }
}
