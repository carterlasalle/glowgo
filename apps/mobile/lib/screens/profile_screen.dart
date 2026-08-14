import 'package:flutter/material.dart';

import '../convex/convex_client.dart';
import '../convex/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'shell.dart';

/// Tab 3 — Profile: users:me + updateClientProfile + notifications + sign out.
class ProfileScreen extends StatefulWidget {
  final AppState app;
  const ProfileScreen({super.key, required this.app});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  MeResult? _me;
  List<AppNotification>? _notifications;
  String? _error;
  bool _loading = false;
  bool _saving = false;

  // form
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _skinTone = TextEditingController();
  final _glowLevel = TextEditingController();
  final _sensitivities = TextEditingController();
  final _address = TextEditingController();

  @override
  void initState() {
    super.initState();
    widget.app.addListener(_onAuth);
    _load();
  }

  @override
  void dispose() {
    widget.app.removeListener(_onAuth);
    _name.dispose();
    _phone.dispose();
    _skinTone.dispose();
    _glowLevel.dispose();
    _sensitivities.dispose();
    _address.dispose();
    super.dispose();
  }

  void _onAuth() {
    if (mounted) setState(() {});
  }

  Future<void> _load() async {
    if (!widget.app.signedIn) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final meRes = await widget.app.client.query('users:me');
      final notifRes = await widget.app.client.query('queries:myNotifications');
      if (!mounted) return;
      final me = MeResult.fromJson((meRes as Map).cast<String, dynamic>());
      final cp = me.clientProfile;
      setState(() {
        _me = me;
        _notifications = (notifRes as List?)
                ?.map((e) => AppNotification.fromJson((e as Map).cast<String, dynamic>()))
                .toList() ??
            [];
        _name.text = me.name;
        _phone.text = (cp?['phone'] ?? '').toString();
        _skinTone.text = (cp?['skinTone'] ?? '').toString();
        _glowLevel.text = (cp?['glowLevel'] ?? '').toString();
        _sensitivities.text = (cp?['sensitivities'] ?? '').toString();
        _address.text = (cp?['defaultAddress'] ?? '').toString();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is ConvexException ? e.message : e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final cp = _me?.clientProfile;
      await widget.app.client.mutation('social:updateClientProfile', {
        'name': _name.text.trim(),
        'phone': _phone.text.trim(),
        'skinTone': _skinTone.text.trim(),
        'glowLevel': _glowLevel.text.trim(),
        'sensitivities': _sensitivities.text.trim(),
        'defaultAddress': _address.text.trim(),
        if (cp?['defaultLat'] != null) 'defaultLat': cp!['defaultLat'],
        if (cp?['defaultLng'] != null) 'defaultLng': cp!['defaultLng'],
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Profile saved.')));
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is ConvexException ? e.message : e.toString())),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _markRead() async {
    try {
      await widget.app.client.mutation('social:markNotificationsRead', {});
      await _load();
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 4),
            child: Text('Profile', style: Theme.of(context).textTheme.displaySmall),
          ),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  Widget _buildBody() {
    if (!widget.app.signedIn) {
      return StateBlock(
        icon: Icons.person_outline_rounded,
        title: 'Sign in to see your profile',
        message: 'Save your glow profile, check notifications, and more.',
        action: FilledButton.icon(
          onPressed: () => pushAuth(context, widget.app),
          icon: const Icon(Icons.login_rounded),
          label: const Text('Sign in'),
        ),
      );
    }
    if (_loading) {
      return const Center(child: CircularProgressIndicator(color: GlowGoColors.amber));
    }
    if (_error != null || _me == null) {
      return StateBlock(
        icon: Icons.cloud_off_rounded,
        title: 'Couldn’t load profile',
        message: _error ?? 'Something went wrong.',
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Try again'),
        ),
      );
    }
    final me = _me!;
    final cp = me.clientProfile;
    final t = Theme.of(context).textTheme;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
      children: [
        // Identity card
        GlowCard(
          child: Row(
            children: [
              ProviderPhoto(url: '', name: me.name, size: 62),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(me.name, style: t.titleLarge),
                    Text(me.email, style: t.bodySmall),
                    const SizedBox(height: 4),
                    if (cp != null)
                      Text(
                        'GlowPoints balance: ${fmtMoney((cp['creditCents'] ?? 0) as int)}',
                        style: t.bodySmall?.copyWith(color: GlowGoColors.coralDeep, fontWeight: FontWeight.w600),
                      ),
                  ],
                ),
              ),
              const Icon(Icons.wb_sunny_rounded, color: GlowGoColors.amber),
            ],
          ),
        ),
        const SizedBox(height: 16),

        // Profile form
        Text('Your glow profile', style: t.titleLarge),
        const SizedBox(height: 10),
        TextField(
          controller: _name,
          decoration: const InputDecoration(labelText: 'Name'),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _phone,
          keyboardType: TextInputType.phone,
          decoration: const InputDecoration(labelText: 'Phone'),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _skinTone,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Skin tone (1–10)'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _glowLevel,
                decoration: const InputDecoration(labelText: 'Glow level'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _sensitivities,
          decoration: const InputDecoration(labelText: 'Sensitivities'),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _address,
          decoration: const InputDecoration(labelText: 'Default address'),
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: _saving ? null : _save,
          icon: const Icon(Icons.save_outlined),
          label: const Text('Save profile'),
        ),
        const SizedBox(height: 24),

        // Notifications
        Row(
          children: [
            Expanded(child: Text('Notifications', style: t.titleLarge)),
            if ((_notifications ?? []).any((n) => n.readAt == null))
              TextButton(onPressed: _markRead, child: const Text('Mark all read')),
          ],
        ),
        const SizedBox(height: 8),
        if ((_notifications ?? []).isEmpty)
          GlowCard(child: Text('Nothing here yet.', style: t.bodyMedium))
        else
          for (final n in _notifications!)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: GlowCard(
                color: n.readAt == null ? GlowGoColors.amber.withValues(alpha: 0.12) : GlowGoColors.cream,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text(n.title, style: t.titleMedium)),
                        Text(fmtDate(n.createdAt), style: t.bodySmall),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(n.body, style: t.bodyMedium),
                  ],
                ),
              ),
            ),
        const SizedBox(height: 24),

        // Sign out
        OutlinedButton.icon(
          onPressed: () {
            widget.app.signOut();
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(content: Text('Signed out. See you soon.')),
            );
          },
          icon: const Icon(Icons.logout_rounded),
          label: const Text('Sign out'),
          style: OutlinedButton.styleFrom(foregroundColor: GlowGoColors.coralDeep),
        ),
      ],
    );
  }
}
