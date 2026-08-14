import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:glowgo/convex/convex_client.dart';
import 'package:glowgo/screens/shell.dart';
import 'package:glowgo/state/app_state.dart';

/// In-memory fake ConvexClient so the smoke test never touches the network.
class FakeConvexClient implements ConvexClient {
  @override
  String get baseUrl => 'http://127.0.0.1:3210';

  @override
  String? authToken;

  @override
  Future<dynamic> query(String path, [Map<String, dynamic> args = const {}]) async {
    switch (path) {
      case 'queries:searchProviders':
        return [
          {
            'providerId': 'mh-seed-1',
            'userId': 'nh-seed-1',
            'businessName': 'Golden Hour by Dana',
            'tagline': 'Certified DHA artist · 8 yrs',
            'photoUrl': '',
            'avgRating': 4.9,
            'ratingCount': 12,
            'bookingCount': 34,
            'lat': 33.749,
            'lng': -84.388,
            'distanceKm': 0.4,
            'priceFrom': 4500,
            'verified': true,
            'nextSlot': DateTime.now().millisecondsSinceEpoch + 3600000,
          },
          {
            'providerId': 'mh-seed-2',
            'userId': 'nh-seed-2',
            'businessName': 'Bronze Bar ATL',
            'tagline': 'Sunless, not clueless',
            'photoUrl': '',
            'avgRating': 0,
            'ratingCount': 0,
            'bookingCount': 8,
            'lat': 33.77,
            'lng': -84.39,
            'distanceKm': 2.1,
            'priceFrom': 6500,
            'verified': false,
            'nextSlot': null,
          },
        ];
      case 'queries:myBookings':
        return [
          {
            '_id': 'bk-1',
            'ref': 'GG-1001',
            'status': 'confirmed',
            'scheduledStart': DateTime.now().millisecondsSinceEpoch + 86400000,
            'scheduledEnd': DateTime.now().millisecondsSinceEpoch + 86400000 + 2700000,
            'durationMinutes': 45,
            'address': 'Atlanta, GA',
            'notes': '',
            'servicePriceCents': 6500,
            'addonsPriceCents': 0,
            'subtotalCents': 6500,
            'totalCents': 6500,
            'depositCents': 1950,
            'balanceCents': 4550,
            'tipCents': 0,
            'confirmCode': '',
            'serviceName': 'Signature Glow',
            'otherName': 'Dana Reyes',
            'businessName': 'Golden Hour by Dana',
            'createdAt': DateTime.now().millisecondsSinceEpoch,
          },
        ];
      default:
        return null;
    }
  }

  @override
  Future<dynamic> mutation(String path, [Map<String, dynamic> args = const {}]) async => null;

  @override
  Future<dynamic> action(String path, [Map<String, dynamic> args = const {}]) async => null;
}

void main() {
  testWidgets('app shell renders the three bottom-nav tabs', (tester) async {
    final app = AppState(
      client: FakeConvexClient(),
      authApi: AuthApi('http://127.0.0.1:3210'),
    );

    await tester.pumpWidget(GlowGoApp(app: app));
    await tester.pumpAndSettle();

    // Golden-hour shell chrome is present.
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('Discover'), findsOneWidget);
    expect(find.text('Bookings'), findsOneWidget);
    expect(find.text('Profile'), findsOneWidget);

    // Discover tab shows seeded provider cards from the fake client.
    expect(find.text('Golden Hour by Dana'), findsOneWidget);
    expect(find.text('Bronze Bar ATL'), findsOneWidget);

    // Bookings tab: signed-out state prompts sign-in.
    await tester.tap(find.text('Bookings'));
    await tester.pumpAndSettle();
    expect(find.text('Sign in to see your bookings'), findsOneWidget);

    // Profile tab: signed-out state prompts sign-in.
    await tester.tap(find.text('Profile'));
    await tester.pumpAndSettle();
    expect(find.text('Sign in to see your profile'), findsOneWidget);

    // Back to Discover.
    await tester.tap(find.text('Discover'));
    await tester.pumpAndSettle();
    expect(find.text('Golden Hour by Dana'), findsOneWidget);
  });
}
