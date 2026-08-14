import 'package:flutter/material.dart';

import '../convex/convex_client.dart';
import '../convex/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'booking_detail_screen.dart';
import 'shell.dart';

/// Tab 2 — Bookings: my upcoming & past sessions (client view).
class BookingsScreen extends StatefulWidget {
  final AppState app;
  const BookingsScreen({super.key, required this.app});

  @override
  State<BookingsScreen> createState() => _BookingsScreenState();
}

class _BookingsScreenState extends State<BookingsScreen> {
  List<Booking>? _bookings;
  String? _error;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    widget.app.addListener(_onAuth);
    _load();
  }

  @override
  void dispose() {
    widget.app.removeListener(_onAuth);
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
      final res = await widget.app.client.query('queries:myBookings', {'asProvider': false});
      if (!mounted) return;
      setState(() {
        _bookings = (res as List?)
                ?.map((e) => Booking.fromJson((e as Map).cast<String, dynamic>()))
                .toList() ??
            [];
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

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 4),
            child: Text('Your bookings', style: Theme.of(context).textTheme.displaySmall),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 12),
            child: Text(
              'Requests, confirmations, and the glow that came after.',
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  Widget _buildBody() {
    if (!widget.app.signedIn) {
      return StateBlock(
        icon: Icons.lock_outline_rounded,
        title: 'Sign in to see your bookings',
        message: 'Your sessions live behind your account. Takes a second.',
        action: FilledButton.icon(
          onPressed: () => pushAuth(context, widget.app),
          icon: const Icon(Icons.login_rounded),
          label: const Text('Sign in'),
        ),
      );
    }
    if (_loading && _bookings == null) {
      return const Center(child: CircularProgressIndicator(color: GlowGoColors.amber));
    }
    if (_error != null) {
      return StateBlock(
        icon: Icons.cloud_off_rounded,
        title: 'Couldn’t load bookings',
        message: _error!,
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Try again'),
        ),
      );
    }
    final bookings = _bookings ?? const [];
    if (bookings.isEmpty) {
      return StateBlock(
        icon: Icons.wb_sunny_outlined,
        title: 'No bookings yet',
        message: 'Head to the Discover tab and find an artist for your golden hour.',
      );
    }
    return RefreshIndicator(
      color: GlowGoColors.amber,
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
        itemCount: bookings.length,
        separatorBuilder: (_, _) => const SizedBox(height: 12),
        itemBuilder: (context, i) => _BookingCard(
          booking: bookings[i],
          onTap: () async {
            await Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => BookingDetailScreen(app: widget.app, bookingId: bookings[i].id),
              ),
            );
            _load();
          },
        ),
      ),
    );
  }
}

/// Booking card summary.
class _BookingCard extends StatelessWidget {
  final Booking booking;
  final VoidCallback onTap;
  const _BookingCard({required this.booking, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return GlowCard(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  booking.businessName.isEmpty ? booking.otherName : booking.businessName,
                  style: t.titleMedium,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              StatusPill(status: booking.status),
            ],
          ),
          const SizedBox(height: 4),
          Text('${booking.serviceName} · ${booking.durationMinutes} min', style: t.bodySmall),
          const SizedBox(height: 8),
          Row(
            children: [
              Icon(Icons.schedule_rounded, size: 15, color: GlowGoColors.espressoSoft),
              const SizedBox(width: 5),
              Text('${fmtDate(booking.scheduledStart)} · ${fmtTime(booking.scheduledStart)}',
                  style: t.bodySmall),
            ],
          ),
          const SizedBox(height: 2),
          Row(
            children: [
              Icon(Icons.location_on_outlined, size: 15, color: GlowGoColors.espressoSoft),
              const SizedBox(width: 5),
              Expanded(
                child: Text(booking.address, style: t.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              Text(fmtMoney(booking.totalCents), style: t.titleMedium),
            ],
          ),
        ],
      ),
    );
  }
}
