import 'package:flutter/material.dart';

import 'convex/convex_client.dart';
import 'screens/shell.dart';
import 'state/app_state.dart';

/// GlowGo — golden-hour sunless tanning, at your door.
/// Backend: local Convex deployment (default http://127.0.0.1:3210).
const String kConvexUrl = String.fromEnvironment(
  'CONVEX_URL',
  defaultValue: 'http://127.0.0.1:3210',
);

void main() {
  final client = HttpConvexClient(kConvexUrl);
  final app = AppState(client: client, authApi: AuthApi(kConvexUrl));
  runApp(GlowGoApp(app: app));
}

/// Testable entry: builds the full app around a provided [AppState].
Widget buildGlowGo(AppState app) => GlowGoApp(app: app);
