import 'package:flutter/material.dart';

import '../state/app_state.dart';
import '../theme.dart';

/// Sign-in via Convex Auth action (auth:signIn over HTTP).
/// Falls back gracefully when the backend has no auth accounts yet —
/// the seeded demo users are public-query-only, so this stays usable.
class AuthScreen extends StatefulWidget {
  final AppState app;
  const AuthScreen({super.key, required this.app});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _obscure = true;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final email = _email.text.trim();
    final password = _password.text;
    if (email.isEmpty || password.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Email and password are both needed.')),
      );
      return;
    }
    final ok = await widget.app.signIn(email: email, password: password);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
    } else {
      // Surface the backend error (demo seed has no password accounts).
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(widget.app.authError ?? 'Sign-in failed')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Welcome back')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text('Your glow,\nremembered.', style: t.displaySmall),
            const SizedBox(height: 8),
            Text(
              'Sign in to see your bookings, confirm sessions, and leave reviews.',
              style: t.bodyMedium,
            ),
            const SizedBox(height: 24),
            TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              decoration: const InputDecoration(
                hintText: 'you@example.com',
                prefixIcon: Icon(Icons.mail_outline_rounded, color: GlowGoColors.espressoSoft),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _password,
              obscureText: _obscure,
              onSubmitted: (_) => _submit(),
              decoration: InputDecoration(
                hintText: 'Password',
                prefixIcon: const Icon(Icons.lock_outline_rounded, color: GlowGoColors.espressoSoft),
                suffixIcon: IconButton(
                  icon: Icon(_obscure ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                  onPressed: () => setState(() => _obscure = !_obscure),
                ),
              ),
            ),
            const SizedBox(height: 20),
            FilledButton(
              onPressed: widget.app.busy ? null : _submit,
              child: widget.app.busy
                  ? const SizedBox(
                      width: 22,
                      height: 22,
                      child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white),
                    )
                  : const Text('Sign in'),
            ),
            const SizedBox(height: 14),
            Text(
              'Demo tip: seeded accounts don’t have passwords yet, so sign-in may be declined by the backend. '
              'Browsing, slots, and provider pages all work signed-out.',
              style: t.bodySmall,
            ),
            const SizedBox(height: 6),
            Text(
              'Integration TODO: wire the returned token into ConvexClient.authToken '
              'once seed.ts creates password accounts (see state/app_state.dart).',
              style: t.bodySmall?.copyWith(fontStyle: FontStyle.italic),
            ),
          ],
        ),
      ),
    );
  }
}
