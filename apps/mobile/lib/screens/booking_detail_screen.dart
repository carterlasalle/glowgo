import 'package:flutter/material.dart';

import '../convex/convex_client.dart';
import '../convex/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Booking detail: status, prep guide, chat, confirm-code + tip, cancel,
/// dispute, review — per docs/API.md.
class BookingDetailScreen extends StatefulWidget {
  final AppState app;
  final String bookingId;
  const BookingDetailScreen({super.key, required this.app, required this.bookingId});

  @override
  State<BookingDetailScreen> createState() => _BookingDetailScreenState();
}

class _BookingDetailScreenState extends State<BookingDetailScreen> {
  BookingDetail? _detail;
  String? _error;
  bool _loading = true;
  bool _busy = false;

  // confirm
  final _code = TextEditingController();
  int _tipCents = 0;
  // chat
  final _msg = TextEditingController();
  // review
  bool _showReview = false;
  int _rating = 5;
  final _reviewTitle = TextEditingController();
  final _reviewBody = TextEditingController();
  final Set<String> _tags = {};

  static const _tagChoices = ['Gentle', 'Even color', 'On time', 'Friendly', 'Great value'];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _code.dispose();
    _msg.dispose();
    _reviewTitle.dispose();
    _reviewBody.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.app.client.query('queries:bookingDetail', {'bookingId': widget.bookingId});
      if (res == null) throw const ConvexException('Booking not found');
      if (!mounted) return;
      setState(() {
        _detail = BookingDetail.fromJson((res as Map).cast<String, dynamic>());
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

  Future<void> _run(String label, Future<dynamic> Function() op) async {
    setState(() => _busy = true);
    try {
      await op();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(label)));
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e is ConvexException ? e.message : e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirm() async {
    final code = _code.text.trim();
    if (code.length != 4) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter the 4-digit code from your artist.')),
      );
      return;
    }
    await _run('Confirmed — thanks for glowing with us.', () => widget.app.client.mutation(
          'bookings:confirmBooking',
          {'bookingId': widget.bookingId, 'code': code, 'tipCents': _tipCents},
        ));
  }

  Future<void> _cancel() => _run('Booking cancelled.', () => widget.app.client.mutation(
        'bookings:clientCancelBooking',
        {'bookingId': widget.bookingId, 'reason': 'Changed my mind'},
      ));

  Future<void> _dispute() => _run('Dispute opened — we’re on it.', () => widget.app.client.mutation(
        'admin:openDispute',
        {'bookingId': widget.bookingId, 'reason': 'Issue with service'},
      ));

  Future<void> _sendMessage() async {
    final body = _msg.text.trim();
    if (body.isEmpty) return;
    _msg.clear();
    await _run('Message sent.', () => widget.app.client.mutation(
          'social:sendMessage',
          {'bookingId': widget.bookingId, 'body': body},
        ));
  }

  Future<void> _submitReview() async {
    await _run('Review posted — thank you.', () => widget.app.client.mutation(
          'social:createReview',
          {
            'bookingId': widget.bookingId,
            'rating': _rating,
            'title': _reviewTitle.text.trim(),
            'body': _reviewBody.text.trim(),
            'tags': _tags.toList(),
          },
        ));
    if (mounted) setState(() => _showReview = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_detail?.booking.ref.isNotEmpty == true ? _detail!.booking.ref : 'Booking')),
      body: _buildBody(),
    );
  }

  Widget _buildBody() {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(color: GlowGoColors.amber));
    }
    if (_error != null || _detail == null) {
      return StateBlock(
        icon: Icons.error_outline_rounded,
        title: 'Couldn’t load this booking',
        message: _error ?? 'Something went wrong.',
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Try again'),
        ),
      );
    }
    final d = _detail!;
    final b = d.booking;
    final canConfirm = b.confirmCode.isNotEmpty && b.status != 'completed';
    final canReview = (b.status == 'completed' || b.status == 'reviewed') && d.review == null;
    final canCancel = b.status == 'requested' || b.status == 'confirmed';
    final canDispute = b.status == 'completed' || b.status == 'in_progress' || b.status == 'reviewed';

    return RefreshIndicator(
      color: GlowGoColors.amber,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
        children: [
          // Status header
          GlowCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    ProviderPhoto(url: d.providerPhoto, name: d.businessName, size: 52, radius: 14),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(d.businessName.isEmpty ? d.providerName : d.businessName,
                              style: Theme.of(context).textTheme.titleMedium),
                          Text('${d.providerName} · ${b.serviceName}', style: Theme.of(context).textTheme.bodySmall),
                        ],
                      ),
                    ),
                    StatusPill(status: b.status),
                  ],
                ),
                const SizedBox(height: 14),
                _InfoRow(icon: Icons.schedule_rounded, text: '${fmtDate(b.scheduledStart)} · ${fmtTime(b.scheduledStart)}'),
                _InfoRow(icon: Icons.timer_outlined, text: '${b.durationMinutes} min'),
                _InfoRow(icon: Icons.location_on_outlined, text: b.address),
                if (b.notes.isNotEmpty) _InfoRow(icon: Icons.notes_rounded, text: b.notes),
                const Divider(height: 24),
                _InfoRow(icon: Icons.receipt_long_outlined, text: 'Total ${fmtMoney(b.totalCents)}'),
                if (b.depositCents > 0)
                  _InfoRow(icon: Icons.payment_rounded, text: 'Deposit paid ${fmtMoney(b.depositCents)}'),
                if (b.tipCents > 0)
                  _InfoRow(icon: Icons.favorite_outline_rounded, text: 'Tip ${fmtMoney(b.tipCents)}'),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // Prep guide
          if (d.prepGuide.isNotEmpty) ...[
            GlowCard(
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
                  Text(d.prepGuide, style: Theme.of(context).textTheme.bodyMedium),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],

          // Confirm + tip
          if (canConfirm) ...[
            GlowCard(
              color: GlowGoColors.amber.withValues(alpha: 0.12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Service done? Confirm the code', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 4),
                  Text('Your artist shared a 4-digit code. Enter it to complete & tip.',
                      style: Theme.of(context).textTheme.bodySmall),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _code,
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    style: const TextStyle(fontSize: 22, letterSpacing: 8, fontWeight: FontWeight.w700),
                    decoration: const InputDecoration(counterText: '', hintText: '••••'),
                  ),
                  const SizedBox(height: 12),
                  Text('Add a tip', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final t in [0, 500, 1000, 2000])
                        ChoiceChip(
                          label: Text(t == 0 ? 'No tip' : fmtMoney(t)),
                          selected: _tipCents == t,
                          onSelected: (_) => setState(() => _tipCents = t),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  FilledButton.icon(
                    onPressed: _busy ? null : _confirm,
                    icon: const Icon(Icons.verified_rounded),
                    label: const Text('Confirm & pay balance'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],

          // Review
          if (canReview) ...[
            GlowCard(
              color: GlowGoColors.sage.withValues(alpha: 0.1),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Leave a review', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 4),
                  Text('How was your glow?', style: Theme.of(context).textTheme.bodySmall),
                  const SizedBox(height: 10),
                  Center(child: StarRow(rating: _rating, size: 30, onChanged: (r) => setState(() => _rating = r))),
                  const SizedBox(height: 12),
                  if (_showReview) ...[
                    TextField(
                      controller: _reviewTitle,
                      decoration: const InputDecoration(hintText: 'Title (optional)'),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _reviewBody,
                      maxLines: 3,
                      decoration: const InputDecoration(hintText: 'Tell others about it…'),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final tag in _tagChoices)
                          ChoiceChip(
                            label: Text(tag),
                            selected: _tags.contains(tag),
                            onSelected: (on) => setState(() {
                              if (on) {
                                _tags.add(tag);
                              } else {
                                _tags.remove(tag);
                              }
                            }),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed: _busy ? null : _submitReview,
                      icon: const Icon(Icons.star_rounded),
                      label: const Text('Post review'),
                    ),
                  ] else
                    OutlinedButton.icon(
                      onPressed: () => setState(() => _showReview = true),
                      icon: const Icon(Icons.edit_outlined),
                      label: const Text('Write a review'),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],

          // Actions
          if (canCancel || canDispute) ...[
            Row(
              children: [
                if (canCancel) ...[
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _busy ? null : _cancel,
                      icon: const Icon(Icons.close_rounded),
                      label: const Text('Cancel'),
                    ),
                  ),
                  const SizedBox(width: 10),
                ],
                if (canDispute) ...[
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _busy ? null : _dispute,
                      icon: const Icon(Icons.report_gmailerrorred_rounded),
                      label: const Text('Dispute'),
                      style: OutlinedButton.styleFrom(foregroundColor: GlowGoColors.coralDeep),
                    ),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 14),
          ],

          // Chat
          GlowCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Chat with ${d.providerName.split(' ').first}', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 10),
                if (d.messages.isEmpty)
                  Text('No messages yet — say hi!', style: Theme.of(context).textTheme.bodySmall)
                else
                  for (final m in d.messages)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            m.kind == 'system' ? Icons.info_outline_rounded : Icons.circle,
                            size: m.kind == 'system' ? 16 : 8,
                            color: m.kind == 'system'
                                ? GlowGoColors.espressoSoft
                                : GlowGoColors.amber,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              m.body,
                              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                                    fontStyle: m.kind == 'system' ? FontStyle.italic : FontStyle.normal,
                                  ),
                            ),
                          ),
                        ],
                      ),
                    ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _msg,
                        onSubmitted: (_) => _sendMessage(),
                        decoration: const InputDecoration(hintText: 'Message…', isDense: true),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      onPressed: _busy ? null : _sendMessage,
                      icon: const Icon(Icons.send_rounded),
                      style: IconButton.styleFrom(backgroundColor: GlowGoColors.coral, foregroundColor: Colors.white),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  final IconData icon;
  final String text;
  const _InfoRow({required this.icon, required this.text});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          Icon(icon, size: 16, color: GlowGoColors.espressoSoft),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: Theme.of(context).textTheme.bodyMedium)),
        ],
      ),
    );
  }
}
