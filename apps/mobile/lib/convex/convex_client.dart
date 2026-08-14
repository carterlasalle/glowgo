import 'dart:convert';

import 'package:http/http.dart' as http;

/// Thrown when Convex returns an error payload (`{"status":"error",...}`)
/// or the HTTP request itself fails.
class ConvexException implements Exception {
  final String message;
  final int? statusCode;

  const ConvexException(this.message, {this.statusCode});

  @override
  String toString() => message;
}

/// Minimal typed interface so the UI can be driven with a fake in tests.
abstract class ConvexClient {
  String get baseUrl;

  /// Auth token attached as `Authorization: Bearer <token>`.
  /// Passed the value Convex auth returns (token / refreshToken / cookie).
  String? get authToken;
  set authToken(String? value);

  Future<dynamic> query(String path, [Map<String, dynamic> args = const {}]);
  Future<dynamic> mutation(String path, [Map<String, dynamic> args = const {}]);
  Future<dynamic> action(String path, [Map<String, dynamic> args = const {}]);
}

/// HTTP implementation of the Convex JSON API:
///   POST {baseUrl}/api/query | /api/mutation | /api/action
///   body: {"format":"json","path":"module:function","args":{...}}
/// Verified against GlowGo's local Convex backend (127.0.0.1:3210).
class HttpConvexClient implements ConvexClient {
  final http.Client _http;
  final Uri _base;

  @override
  final String baseUrl;

  @override
  String? authToken;

  HttpConvexClient(this.baseUrl, {http.Client? httpClient})
      : _base = Uri.parse(baseUrl),
        _http = httpClient ?? http.Client();

  Future<dynamic> _post(String endpoint, String path, Map<String, dynamic> args) async {
    final uri = _base.replace(path: '/api/$endpoint');
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      if (authToken != null && authToken!.isNotEmpty) 'Authorization': 'Bearer $authToken',
    };
    final body = jsonEncode({'format': 'json', 'path': path, 'args': args});
    http.Response res;
    try {
      res = await _http.post(uri, headers: headers, body: body);
    } catch (e) {
      throw ConvexException('Could not reach Convex at $uri — $e');
    }
    dynamic decoded;
    try {
      decoded = jsonDecode(res.body);
    } catch (_) {
      throw ConvexException('Bad response from Convex (HTTP ${res.statusCode})');
    }
    if (decoded is Map && decoded['status'] == 'error') {
      throw ConvexException(
        (decoded['errorMessage'] ?? decoded['message'] ?? 'Convex error').toString(),
        statusCode: res.statusCode,
      );
    }
    if (decoded is Map && decoded['status'] == 'success') {
      return decoded['value'];
    }
    throw ConvexException(
      (decoded is Map ? decoded.toString() : 'Unexpected Convex response (HTTP ${res.statusCode})'),
      statusCode: res.statusCode,
    );
  }

  @override
  Future<dynamic> query(String path, [Map<String, dynamic> args = const {}]) =>
      _post('query', path, args);

  @override
  Future<dynamic> mutation(String path, [Map<String, dynamic> args = const {}]) =>
      _post('mutation', path, args);

  @override
  Future<dynamic> action(String path, [Map<String, dynamic> args = const {}]) =>
      _post('action', path, args);
}
