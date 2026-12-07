import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class TravellerTokens {
  const TravellerTokens({required this.accessToken, this.refreshToken});

  final String accessToken;
  final String? refreshToken;
}

abstract class TokenStorage {
  Future<TravellerTokens?> readTokens();
  Future<void> writeTokens(TravellerTokens tokens);
  Future<void> clearTokens();
}

class SecureTokenStorage implements TokenStorage {
  SecureTokenStorage({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
            );

  static const _accessKey = 'fc_traveller_access_token';
  static const _refreshKey = 'fc_traveller_refresh_token';
  final FlutterSecureStorage _storage;

  @override
  Future<TravellerTokens?> readTokens() async {
    final access = await _storage.read(key: _accessKey);
    if (access == null || access.isEmpty) return null;
    final refresh = await _storage.read(key: _refreshKey);
    return TravellerTokens(accessToken: access, refreshToken: refresh);
  }

  @override
  Future<void> writeTokens(TravellerTokens tokens) async {
    await _storage.write(key: _accessKey, value: tokens.accessToken);
    if (tokens.refreshToken != null && tokens.refreshToken!.isNotEmpty) {
      await _storage.write(key: _refreshKey, value: tokens.refreshToken);
    }
  }

  @override
  Future<void> clearTokens() async {
    await _storage.delete(key: _accessKey);
    await _storage.delete(key: _refreshKey);
  }
}

class MemoryTokenStorage implements TokenStorage {
  TravellerTokens? _tokens;

  @override
  Future<TravellerTokens?> readTokens() async => _tokens;

  @override
  Future<void> writeTokens(TravellerTokens tokens) async {
    _tokens = tokens;
  }

  @override
  Future<void> clearTokens() async {
    _tokens = null;
  }
}
