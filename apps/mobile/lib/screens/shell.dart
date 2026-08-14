import 'package:flutter/material.dart';

import '../state/app_state.dart';
import '../theme.dart';
import 'auth_screen.dart';
import 'bookings_screen.dart';
import 'discover_screen.dart';
import 'profile_screen.dart';

/// App shell: bottom navigation between Discover / Bookings / Profile.
class AppShell extends StatefulWidget {
  final AppState app;
  const AppShell({super.key, required this.app});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final pages = [
      DiscoverScreen(app: widget.app),
      BookingsScreen(app: widget.app),
      ProfileScreen(app: widget.app),
    ];
    return Scaffold(
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.wb_sunny_outlined),
            selectedIcon: Icon(Icons.wb_sunny, color: GlowGoColors.amberDeep),
            label: 'Discover',
          ),
          NavigationDestination(
            icon: Icon(Icons.event_note_outlined),
            selectedIcon: Icon(Icons.event_note, color: GlowGoColors.amberDeep),
            label: 'Bookings',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded, color: GlowGoColors.amberDeep),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}

/// Opens the sign-in screen; used by tabs that need a session.
Future<void> pushAuth(BuildContext context, AppState app) async {
  await Navigator.of(context).push(
    MaterialPageRoute(builder: (_) => AuthScreen(app: app)),
  );
}

/// Thin wrapper so tests can pump the whole app.
class GlowGoApp extends StatelessWidget {
  final AppState app;
  const GlowGoApp({super.key, required this.app});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'GlowGo',
      debugShowCheckedModeBanner: false,
      theme: glowGoTheme(),
      home: AppShell(app: app),
    );
  }
}
