import 'dart:convert';
import 'package:http/http.dart' as http;
import 'token_storage.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.statusCode});

  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

class ApiClient {
  ApiClient({
    required this.baseUrl,
    required TokenStorage tokenStorage,
    http.Client? httpClient,
    this.onUnauthorized,
  })  : _tokenStorage = tokenStorage,
        _httpClient = httpClient ?? http.Client();

  final String baseUrl;
  final TokenStorage _tokenStorage;
  final http.Client _httpClient;
  final void Function()? onUnauthorized;

  Future<Map<String, dynamic>> getJson(String path) => _request('GET', path);

  Future<Map<String, dynamic>> postJson(String path, [Map<String, dynamic>? body]) =>
      _request('POST', path, body: body);

  Future<Map<String, dynamic>> putJson(String path, [Map<String, dynamic>? body]) =>
      _request('PUT', path, body: body);

  Future<Map<String, dynamic>> patchJson(String path, [Map<String, dynamic>? body]) =>
      _request('PATCH', path, body: body);

  Future<Map<String, dynamic>> deleteJson(String path) => _request('DELETE', path);

  Future<Map<String, dynamic>> multipartUpload(
    String path, {
    required List<int> fileBytes,
    required String filename,
    String fileField = 'file',
    Map<String, String> fields = const {},
  }) async {
    final uri = _buildUri(path);
    Future<http.StreamedResponse> sendWithToken(String? token) async {
      final request = http.MultipartRequest('POST', uri);
      if (token != null && token.isNotEmpty) {
        request.headers['Authorization'] = 'Bearer $token';
      }
      request.fields.addAll(fields);
      request.files.add(
        http.MultipartFile.fromBytes(fileField, fileBytes, filename: filename),
      );
      return _httpClient.send(request);
    }

    var tokens = await _tokenStorage.readTokens();
    var streamed = await sendWithToken(tokens?.accessToken);

    if (streamed.statusCode == 401 && tokens != null) {
      final refreshed = await _tryRefresh();
      if (refreshed != null) {
        streamed = await sendWithToken(refreshed);
      } else {
        await _tokenStorage.clearTokens();
        onUnauthorized?.call();
      }
    }

    final bodyStr = await streamed.stream.bytesToString();
    return _parseResponse(streamed.statusCode, bodyStr);
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    final uri = _buildUri(path);
    final isAuthEndpoint = path.startsWith('/auth/login') ||
        path.startsWith('/auth/register') ||
        path.startsWith('/auth/otp/') ||
        path.startsWith('/auth/refresh');

    Future<http.Response> send(String? token) async {
      final headers = <String, String>{
        'Content-Type': 'application/json',
        if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
      };
      final encoded = body != null ? jsonEncode(body) : null;
      switch (method) {
        case 'GET':
          return _httpClient.get(uri, headers: headers);
        case 'POST':
          return _httpClient.post(uri, headers: headers, body: encoded);
        case 'PUT':
          return _httpClient.put(uri, headers: headers, body: encoded);
        case 'PATCH':
          return _httpClient.patch(uri, headers: headers, body: encoded);
        case 'DELETE':
          return _httpClient.delete(uri, headers: headers, body: encoded);
        default:
          throw UnsupportedError('Unsupported HTTP method $method');
      }
    }

    final tokens = await _tokenStorage.readTokens();
    var response = await send(tokens?.accessToken);

    if (response.statusCode == 401 && tokens != null && !isAuthEndpoint) {
      final refreshedAccess = await _tryRefresh();
      if (refreshedAccess != null) {
        response = await send(refreshedAccess);
      } else {
        await _tokenStorage.clearTokens();
        onUnauthorized?.call();
      }
    }

    return _parseResponse(response.statusCode, response.body);
  }

  Future<String?> _tryRefresh() async {
    final tokens = await _tokenStorage.readTokens();
    final refreshToken = tokens?.refreshToken;
    if (refreshToken == null || refreshToken.isEmpty) return null;

    try {
      final resp = await _httpClient.post(
        _buildUri('/auth/refresh'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': refreshToken}),
      );
      if (resp.statusCode != 200) return null;
      final json = jsonDecode(resp.body) as Map<String, dynamic>;
      final data = json['data'] as Map<String, dynamic>?;
      final newAccess = data?['token'] as String?;
      final newRefresh = data?['refreshToken'] as String?;
      if (newAccess == null || newAccess.isEmpty) return null;
      await _tokenStorage.writeTokens(
        AuthTokens(accessToken: newAccess, refreshToken: newRefresh ?? refreshToken),
      );
      return newAccess;
    } catch (_) {
      return null;
    }
  }

  Map<String, dynamic> _parseResponse(int statusCode, String bodyStr) {
    Map<String, dynamic> json = const {};
    if (bodyStr.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(bodyStr);
        if (decoded is Map<String, dynamic>) {
          json = decoded;
        }
      } catch (_) {
        json = const {};
      }
    }

    if (statusCode < 200 || statusCode >= 300) {
      final msg = json['message']?.toString() ?? 'Request failed ($statusCode)';
      throw ApiException(msg, statusCode: statusCode);
    }
    return json;
  }

  Uri _buildUri(String path) {
    final cleanBase = baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl;
    final cleanPath = path.startsWith('/') ? path : '/$path';
    return Uri.parse('$cleanBase$cleanPath');
  }
}
