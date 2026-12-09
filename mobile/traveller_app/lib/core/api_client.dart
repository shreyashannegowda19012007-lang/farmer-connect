import 'dart:async';
import 'dart:io';
import 'package:dio/dio.dart';
import 'token_storage.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.statusCode, this.isOffline = false});

  final String message;
  final int? statusCode;
  final bool isOffline;

  @override
  String toString() => message;
}

class TravellerApiClient {
  TravellerApiClient({
    required this.baseUrl,
    required TokenStorage tokenStorage,
    HttpClientAdapter? httpClientAdapter,
    this.onUnauthorized,
  })  : _storage = tokenStorage,
        _dio = Dio(
          BaseOptions(
            baseUrl: baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl,
            connectTimeout: const Duration(seconds: 15),
            receiveTimeout: const Duration(seconds: 15),
            headers: const {'Content-Type': 'application/json'},
          ),
        ) {
    if (httpClientAdapter != null) {
      _dio.httpClientAdapter = httpClientAdapter;
    }

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final tokens = await _storage.readTokens();
          if (tokens != null && tokens.accessToken.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer ${tokens.accessToken}';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final req = err.requestOptions;
          final isAuthAttempt = req.path.startsWith('/auth/login') ||
              req.path.startsWith('/auth/register') ||
              req.path.startsWith('/auth/otp/') ||
              req.path.startsWith('/auth/refresh');
          final alreadyRetried = req.extra['retried'] == true;

          if (err.response?.statusCode == 401 && !isAuthAttempt && !alreadyRetried) {
            final newAccess = await _tryRefreshToken();
            if (newAccess != null) {
              req.extra['retried'] = true;
              req.headers['Authorization'] = 'Bearer $newAccess';
              try {
                final retryResp = await _dio.fetch<dynamic>(req);
                return handler.resolve(retryResp);
              } catch (retryErr) {
                if (retryErr is DioException) {
                  return handler.next(retryErr);
                }
              }
            } else {
              await _storage.clearTokens();
              onUnauthorized?.call();
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  final String baseUrl;
  final TokenStorage _storage;
  final Dio _dio;
  final void Function()? onUnauthorized;
  Future<String?>? _refreshFuture;

  TokenStorage get tokenStorage => _storage;

  Future<String?> _tryRefreshToken() {
    return _refreshFuture ??= _performRefreshToken().whenComplete(() {
      _refreshFuture = null;
    });
  }

  Future<String?> _performRefreshToken() async {
    final tokens = await _storage.readTokens();
    final rt = tokens?.refreshToken;
    if (rt == null || rt.isEmpty) return null;

    try {
      final refreshDio = Dio(
        BaseOptions(
          baseUrl: _dio.options.baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 15),
          headers: const {'Content-Type': 'application/json'},
        ),
      );
      refreshDio.httpClientAdapter = _dio.httpClientAdapter;
      final resp = await refreshDio.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refreshToken': rt},
      );
      if (resp.statusCode != 200 || resp.data == null) return null;
      final data = resp.data!['data'] as Map<String, dynamic>?;
      final newAccess = data?['token']?.toString();
      final newRefresh = data?['refreshToken']?.toString();
      if (newAccess == null || newAccess.isEmpty) return null;
      await _storage.writeTokens(
        TravellerTokens(accessToken: newAccess, refreshToken: newRefresh ?? rt),
      );
      return newAccess;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, dynamic>> getJson(String path, {Map<String, dynamic>? query}) =>
      _unwrap(() => _dio.get<Map<String, dynamic>>(path, queryParameters: query));

  Future<Map<String, dynamic>> postJson(String path, [Map<String, dynamic>? body]) =>
      _unwrap(() => _dio.post<Map<String, dynamic>>(path, data: body));

  Future<Map<String, dynamic>> putJson(String path, [Map<String, dynamic>? body]) =>
      _unwrap(() => _dio.put<Map<String, dynamic>>(path, data: body));

  Future<Map<String, dynamic>> patchJson(String path, [Map<String, dynamic>? body]) =>
      _unwrap(() => _dio.patch<Map<String, dynamic>>(path, data: body));

  Future<Map<String, dynamic>> deleteJson(String path) =>
      _unwrap(() => _dio.delete<Map<String, dynamic>>(path));

  Future<Map<String, dynamic>> _unwrap(Future<Response<Map<String, dynamic>>> Function() fn) async {
    try {
      final res = await fn();
      return res.data ?? <String, dynamic>{};
    } on DioException catch (e) {
      final offline = e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.sendTimeout ||
          e.type == DioExceptionType.receiveTimeout ||
          e.type == DioExceptionType.connectionError ||
          e.error is SocketException;
      final data = e.response?.data;
      final msg = data is Map<String, dynamic>
          ? (data['message']?.toString() ?? 'Request failed')
          : offline
              ? 'Offline or unstable highway signal. Showing cached bookings if available.'
              : (e.message ?? 'Network error');
      throw ApiException(msg, statusCode: e.response?.statusCode, isOffline: offline);
    }
  }
}
