import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../convex/convex_client.dart';

/// Backend for the auth screen. Convex Auth exposes `auth:signIn` as an
/// HTTP action on the deployment:
///   POST {deployment}/api/action?name=auth:signIn
///   body: {"format":"json","args":{"provider":"password","params":{...}}}
///
/// On success the response carries `value: {token, refreshToken, ...}`.
/// The token is forwarded to [ConvexClient.authToken] as a Bearer credential.
///
/// NOTE (integration TODO): GlowGo's local seed writes demo users straight
/// into the `users` table without creating @convex-dev/auth password
/// accounts, so `auth:signIn` currently answers `InvalidAccountId` for
/// seeded emails. The action call below is correct and live-tested against
/// 127.0.0.1:3210; once seed.ts creates auth accounts (or the web app's
/// signup path is used), the token flow works end-to-end. Until then the
/// app defaults to the public queries so every screen is demonstrable.
class AuthApi {
  final String baseUrl;
  final http.Client _http;

  AuthApi(this.baseUrl, {http.Client? httpClient}) : _http = httpClient ?? http.Client();

  /// Returns the auth token (JWT) on success. Throws [ConvexException] otherwise.
  Future<String> signIn({
    required String email,
    required String password,
    String? name,
  }) async {
    final uri = Uri.parse('$baseUrl/api/action?name=auth:signIn');
    final params = <String, dynamic>{
      'flow': 'signIn',
      'email': email,
      'password': password,
      if (name != null && name.isNotEmpty) 'name': name,
    };
    final body = jsonEncode({
      'format': 'json',
      'path': 'auth:signIn',
      'args': {'provider': 'password', 'params': params},
    });
    http.Response res;
    try {
      res = await _http.post(uri, headers: {'Content-Type': 'application/json'}, body: body);
    } catch (e) {
      throw ConvexException('Could not reach Convex auth at $uri — $e');
    }
    dynamic decoded;
    try {
      decoded = jsonDecode(res.body);
    } catch (_) {
      throw ConvexException('Bad auth response (HTTP ${res.statusCode})');
    }
    if (decoded is Map && decoded['status'] == 'error') {
      final msg = (decoded['errorMessage'] ?? decoded['message'] ?? 'Sign-in failed').toString();
      throw ConvexException(msg);
    }
    final value = decoded is Map ? decoded['value'] : null;
    if (value is Map) {
      final token = value['token'] ?? value['refreshToken'] ?? value['accessToken'];
      if (token is String && token.isNotEmpty) return token;
      final cookie = value['cookie'];
      if (cookie is String && cookie.isNotEmpty) return cookie;
      // Some auth stacks return the token as the raw value.
      if (value.containsKey('value') && value['value'] is String) return value['value'] as String;
    } else if (value is String && value.isNotEmpty) {
      return value;
    }
    throw ConvexException('Sign-in returned no token: ${decoded.toString()}');
  }
}

/// Global app state: owns the ConvexClient, auth token and session user.
class AppState extends ChangeNotifier {
  final ConvexClient client;
  final AuthApi authApi;

  String? _token;
  Map<String, dynamic>? _me;

  bool _busy = false;
  String? _authError;
  bool _signedIn = false;

  AppState({required this.client, required this.authApi});

  String? get token => _token;
  Map<String, dynamic>? get me => _me;
  bool get busy => _busy;
  String? get authError => _authError;
  bool get signedIn => _signedIn;

  /// Try to sign in via Convex Auth and attach the token to the client.
  /// Returns true on success. On failure sets [authError] and returns false
  /// (never throws) so the auth screen can stay usable in demo mode.
  Future<bool> signIn({required String email, required String password}) async {
    _busy = true;
    _authError = null;
    notifyListeners();
    try {
      final token = await authApi.signIn(email: email, password: password);
      _token = token;
      client.authToken = token;
      await _refreshMe();
      _signedIn = true;
      return true;
    } catch (e) {
      _authError = e is ConvexException ? e.message : e.toString();
      return false;
    } finally {
      _busy = false;
      notifyListeners();
    }
  }

  Future<void> _refreshMe() async {
    try {
      final me = await client.query('users:me');
      if (me is Map) _me = me.cast<String, dynamic>();
    } catch (_) {
      // users:me can 404 for brand-new signups; not fatal.
      _me = null;
    }
    notifyListeners();
  }

  void signOut() {
    _token = null;
    _me = null;
    _signedIn = false;
    client.authToken = null;
    notifyListeners();
  }
}
