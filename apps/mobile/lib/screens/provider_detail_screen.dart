import 'dart:math';

import 'package:flutter/material.dart';

import '../convex/convex_client.dart';
import '../convex/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'booking_detail_screen.dart';

/// Provider detail: services + prep guide + add-ons + 14-day strip + slot grid
/// + address/notes + requestBooking → booking detail.
class ProviderDetailScreen extends StatefulWidget {
  final AppState app;
  final String userId; // users._id (from searchProviders.userId)
  const ProviderDetailScreen({super.key, required this.app, required this.userId});

  @override
  State<ProviderDetailScreen> createState() => _ProviderDetailScreenState();
}

class _ProviderDetailScreenState extends State<ProviderDetailScreen> {
  ProviderDetail? _detail;
  String? _error;
  bool _loading = true;

  Service? _service;
  final Set<String> _addonIds = {};
  DateTime? _day;
  List<int> _slots = const [];
  bool _slotsLoading = false;
  int? _slot;

  final _address = TextEditingController();
  final _notes = TextEditingController();
  bool _booking = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _address.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.app.client.query('queries:providerDetail', {'userId': widget.userId});
      if (res == null) {
        throw const ConvexException('Provider not found');
      }
      final detail = ProviderDetail.fromJson((res as Map).cast<String, dynamic>());
      if (!mounted) return;
      setState(() {
        _detail = detail;
        _service = detail.services.isNotEmpty ? detail.services.first : null;
        _loading = false;
      });
      if (detail.services.isNotEmpty) await _loadSlotsFor(DateTime.now());
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is ConvexException ? e.message : e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _loadSlotsFor(DateTime day) async {
    final svc = _service;
    if (svc == null) return;
    setState(() {
      _day = day;
      _slot = null;
      _slotsLoading = true;
    });
    try {
      final res = await widget.app.client.query('queries:providerSlots', {
        'providerUserId': widget.userId,
        'date': _fmtDate(day),
        'durationMin': svc.durationMinutes,
      });
      if (!mounted) return;
      setState(() {
        _slots = (res as List?)?.map((e) => (e as num).toInt()).toList() ?? [];
        _slotsLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _slots = const [];
        _slotsLoading = false;
      });
    }
  }

  static String _fmtDate(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  int get _totalCents {
    final svc = _service;
    if (svc == null) return 0;
    var total = svc.priceCents;
    final detail = _detail;
    if (detail != null) {
      for (final a in detail.addons) {
        if (_addonIds.contains(a.id)) total += a.priceCents;
      }
    }
    return total;
  }

  Future<void> _book() async {
    final svc = _service;
    final slot = _slot;
    if (svc == null || slot == null) return;
    final address = _address.text.trim().isEmpty ? (_detail?.baseAddress ?? '') : _address.text.trim();
    setState(() => _booking = true);
    try {
      final res = await widget.app.client.mutation('requestBooking:requestBooking', {
        'providerUserId': widget.userId,
        'serviceId': svc.id,
        'addonIds': _addonIds.toList(),
        'start': slot,
        'address': address,
        'lat': _detail?.baseLat ?? 0,
        'lng': _detail?.baseLng ?? 0,
        'notes': _notes.text.trim(),
        'clientTz': 'America/New_York',
        'idemKey': 'flutter-${DateTime.now().millisecondsSinceEpoch}-${Random().nextInt(1 << 20)}',
      });
      if (!mounted) return;
      final bookingId = (res as Map)['bookingId']?.toString();
      if (bookingId == null || bookingId.isEmpty) {
        throw const ConvexException('No bookingId returned');
      }
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Request sent — we’ll let you know once they confirm.')),
      );
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => BookingDetailScreen(app: widget.app, bookingId: bookingId)),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is ConvexException ? e.message : e.toString())),
      );
    } finally {
      if (mounted) setState(() => _booking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_detail?.businessName ?? 'Provider')),
      body: _buildBody(),
      bottomSheet: _detail == null || _loading ? null : _buildBookingBar(),
    );
  }

  Widget _buildBody() {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(color: GlowGoColors.amber));
    }
    if (_error != null || _detail == null) {
      return StateBlock(
        icon: Icons.error_outline_rounded,
        title: 'Couldn’t load this artist',
        message: _error ?? 'Something went wrong.',
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Try again'),
        ),
      );
    }
    final d = _detail!;
    return ListView(
      padding: const EdgeInsets.only(bottom: 120),
      children: [
        // Hero header
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
          child: Row(
            children: [
              ProviderPhoto(url: d.photoUrl, name: d.businessName, size: 84, radius: 22),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(children: [
                      Expanded(child: Text(d.businessName, style: Theme.of(context).textTheme.headlineSmall)),
                      if (d.avgRating > 0) ...[
                        const Icon(Icons.star_rounded, size: 20, color: GlowGoColors.amber),
                        Text(' ${d.avgRating.toStringAsFixed(1)}', style: Theme.of(context).textTheme.titleMedium),
                      ],
                    ]),
                    const SizedBox(height: 2),
                    Text(d.tagline, style: Theme.of(context).textTheme.bodySmall),
                    const SizedBox(height: 4),
                    Text('${d.bookingCount} bookings · serves within ${d.radiusKm} mi',
                        style: Theme.of(context).textTheme.bodySmall),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (d.bio.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            child: Text(d.bio, style: Theme.of(context).textTheme.bodyMedium),
          ),
        const SizedBox(height: 20),

        // Services
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: SectionHeader(title: 'Services', subtitle: 'Tap to see prep notes.'),
        ),
        const SizedBox(height: 10),
        for (final s in d.services) _ServiceTile(
          service: s,
          selected: _service?.id == s.id,
          onTap: () {
            setState(() => _service = s);
            _loadSlotsFor(_day ?? DateTime.now());
          },
        ),

        // Add-ons
        if (d.addons.isNotEmpty) ...[
          const SizedBox(height: 22),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: SectionHeader(title: 'Add-ons', subtitle: 'Extra glow, if you’re feeling it.'),
          ),
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final a in d.addons)
                  ChoiceChip(
                    label: Text('${a.name} · +${fmtMoney(a.priceCents)}'),
                    selected: _addonIds.contains(a.id),
                    onSelected: (on) {
                      setState(() {
                        if (on) {
                          _addonIds.add(a.id);
                        } else {
                          _addonIds.remove(a.id);
                        }
                      });
                    },
                  ),
              ],
            ),
          ),
        ],

        // Prep guide
        if ((_service?.prepGuide ?? '').isNotEmpty) ...[
          const SizedBox(height: 22),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: GlowCard(
              color: GlowGoColors.ivoryDeep.withValues(alpha: 0.6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    const Icon(Icons.light_mode_outlined, size: 18, color: GlowGoColors.amberDeep),
                    const SizedBox(width: 8),
                    Text('Prep guide', style: Theme.of(context).textTheme.titleMedium),
                  ]),
                  const SizedBox(height: 6),
                  Text(_service!.prepGuide, style: Theme.of(context).textTheme.bodyMedium),
                ],
              ),
            ),
          ),
        ],

        // Day strip + slots
        const SizedBox(height: 22),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: SectionHeader(title: 'Pick a time', subtitle: 'We’ll confirm with the artist.'),
        ),
        const SizedBox(height: 10),
        _DayStrip(
          selected: _day,
          onSelect: (d) => _loadSlotsFor(d),
        ),
        const SizedBox(height: 10),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: _slotsLoading
              ? const Padding(
                  padding: EdgeInsets.all(20),
                  child: Center(child: CircularProgressIndicator(color: GlowGoColors.amber)),
                )
              : _slots.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      child: Text('No openings that day — try another date.',
                          style: Theme.of(context).textTheme.bodySmall),
                    )
                  : Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final s in _slots)
                          ChoiceChip(
                            label: Text(fmtTime(s)),
                            selected: _slot == s,
                            onSelected: (_) => setState(() => _slot = s),
                          ),
                      ],
                    ),
        ),

        // Address + notes
        const SizedBox(height: 22),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: SectionHeader(title: 'Where should they come?'),
        ),
        const SizedBox(height: 10),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: TextField(
            controller: _address,
            decoration: InputDecoration(
              hintText: d.baseAddress.isEmpty ? 'Address' : '${d.baseAddress} (default)',
              prefixIcon: const Icon(Icons.location_on_outlined, color: GlowGoColors.espressoSoft),
            ),
          ),
        ),
        const SizedBox(height: 10),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: TextField(
            controller: _notes,
            maxLines: 2,
            decoration: const InputDecoration(
              hintText: 'Notes for the artist (optional)',
              prefixIcon: Icon(Icons.chat_bubble_outline_rounded, color: GlowGoColors.espressoSoft),
            ),
          ),
        ),

        // Reviews
        if (d.reviews.isNotEmpty) ...[
          const SizedBox(height: 24),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: SectionHeader(title: 'What clients say'),
          ),
          const SizedBox(height: 10),
          for (final r in d.reviews.take(3))
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
              child: GlowCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(children: [
                      StarRow(rating: r.rating, size: 16),
                      const Spacer(),
                      Text(fmtDate(r.createdAt), style: Theme.of(context).textTheme.bodySmall),
                    ]),
                    if (r.title.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(r.title, style: Theme.of(context).textTheme.titleMedium),
                    ],
                    if (r.body.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(r.body, style: Theme.of(context).textTheme.bodyMedium),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ],
    );
  }

  // Bottom booking bar
  Widget _buildBookingBar() {
    final svc = _service;
    final canBook = svc != null && _slot != null;
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
      decoration: const BoxDecoration(
        color: GlowGoColors.cream,
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        boxShadow: [BoxShadow(color: Color(0x22000000), blurRadius: 18, offset: Offset(0, -4))],
      ),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(_totalCents > 0 ? 'Total ${fmtMoney(_totalCents)}' : 'Select a service',
                      style: Theme.of(context).textTheme.titleMedium),
                  if (_slot != null)
                    Text('${fmtTime(_slot!)} · ${_day == null ? '' : fmtDate(_day!.millisecondsSinceEpoch)}',
                        style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
            const SizedBox(width: 12),
            FilledButton(
              onPressed: canBook && !_booking ? _book : null,
              child: _booking
                  ? const SizedBox(
                      width: 22,
                      height: 22,
                      child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white),
                    )
                  : const Text('Book it'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ServiceTile extends StatelessWidget {
  final Service service;
  final bool selected;
  final VoidCallback onTap;

  const _ServiceTile({required this.service, required this.selected, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
      child: GlowCard(
        color: selected ? GlowGoColors.amber.withValues(alpha: 0.14) : GlowGoColors.cream,
        onTap: onTap,
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(service.name, style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 2),
                  Text('${service.durationMinutes} min', style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
            Text(fmtMoney(service.priceCents), style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(width: 6),
            Icon(
              selected ? Icons.radio_button_checked_rounded : Icons.radio_button_off_rounded,
              color: selected ? GlowGoColors.coral : GlowGoColors.espressoSoft,
            ),
          ],
        ),
      ),
    );
  }
}

class _DayStrip extends StatelessWidget {
  final DateTime? selected;
  final ValueChanged<DateTime> onSelect;
  const _DayStrip({required this.selected, required this.onSelect});

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    final days = List.generate(14, (i) => DateTime(today.year, today.month, today.day).add(Duration(days: i)));
    return SizedBox(
      height: 86,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: days.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final d = days[i];
          final isSelected = selected != null &&
              selected!.year == d.year &&
              selected!.month == d.month &&
              selected!.day == d.day;
          const weekday = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
          final isToday = d.year == today.year && d.month == today.month && d.day == today.day;
          return InkWell(
            onTap: () => onSelect(d),
            borderRadius: BorderRadius.circular(16),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              width: 58,
              decoration: BoxDecoration(
                color: isSelected ? GlowGoColors.espresso : GlowGoColors.cream,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: isSelected ? GlowGoColors.espresso : GlowGoColors.ivoryDeep,
                ),
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    isToday ? 'Today' : weekday[d.weekday - 1],
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                          color: isSelected ? GlowGoColors.ivory : GlowGoColors.espressoSoft,
                        ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${d.day}',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          color: isSelected ? GlowGoColors.amber : GlowGoColors.espresso,
                        ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
