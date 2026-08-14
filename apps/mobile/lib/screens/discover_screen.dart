import 'package:flutter/material.dart';

import '../convex/convex_client.dart';
import '../convex/models.dart';
import '../state/app_state.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'provider_detail_screen.dart';

/// Tab 1 — Discover: search providers near a location, tap through to detail.
class DiscoverScreen extends StatefulWidget {
  final AppState app;
  const DiscoverScreen({super.key, required this.app});

  @override
  State<DiscoverScreen> createState() => _DiscoverScreenState();
}

class _DiscoverScreenState extends State<DiscoverScreen> {
  List<ProviderSummary>? _providers;
  String? _error;
  bool _loading = true;
  final _search = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.app.client.query('queries:searchProviders', {
        'lat': 33.749,
        'lng': -84.388,
        'radiusKm': 25,
        if (_search.text.trim().isNotEmpty) 'service': _search.text.trim(),
      });
      final list = (res as List?)?.cast<Map<String, dynamic>>() ?? const [];
      if (!mounted) return;
      setState(() {
        _providers = list.map(ProviderSummary.fromJson).toList();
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
            child: Text('Golden hour,\nhome delivered.', style: Theme.of(context).textTheme.displaySmall),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 6, 20, 10),
            child: Text(
              'Sunless tanning artists who come to you — in Atlanta.',
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: TextField(
              controller: _search,
              onSubmitted: (_) => _load(),
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                hintText: 'Search services, e.g. "express tan"',
                prefixIcon: const Icon(Icons.search_rounded, color: GlowGoColors.espressoSoft),
                suffixIcon: _search.text.isEmpty
                    ? null
                    : IconButton(
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () {
                          _search.clear();
                          _load();
                        },
                      ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Expanded(child: _buildBody()),
        ],
      ),
    );
  }

  Widget _buildBody() {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(color: GlowGoColors.amber));
    }
    if (_error != null) {
      return StateBlock(
        icon: Icons.cloud_off_rounded,
        title: 'Couldn’t reach GlowGo',
        message: _error!,
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Try again'),
        ),
      );
    }
    final providers = _providers ?? const [];
    if (providers.isEmpty) {
      return StateBlock(
        icon: Icons.search_off_rounded,
        title: 'No artists nearby',
        message: 'Try a different search, or widen the radius.',
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh_rounded),
          label: const Text('Reset search'),
        ),
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
      itemCount: providers.length,
      separatorBuilder: (_, _) => const SizedBox(height: 12),
      itemBuilder: (context, i) => _ProviderCard(
        provider: providers[i],
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ProviderDetailScreen(app: widget.app, userId: providers[i].userId),
          ),
        ),
      ),
    );
  }
}

class _ProviderCard extends StatelessWidget {
  final ProviderSummary provider;
  final VoidCallback onTap;
  const _ProviderCard({required this.provider, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final next = provider.nextSlot;
    return GlowCard(
      onTap: onTap,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ProviderPhoto(url: provider.photoUrl, name: provider.businessName, size: 72),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(provider.businessName, style: t.titleMedium, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                    if (provider.verified)
                      const Padding(
                        padding: EdgeInsets.only(left: 6),
                        child: Icon(Icons.verified_rounded, size: 16, color: GlowGoColors.sage),
                      ),
                  ],
                ),
                const SizedBox(height: 2),
                Text(provider.tagline, style: t.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                const SizedBox(height: 6),
                ProviderMetaLine(provider: provider),
                if (next != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    'Next opening ${fmtTime(next)} · ${fmtDate(next)}',
                    style: t.bodySmall?.copyWith(color: GlowGoColors.coralDeep, fontWeight: FontWeight.w600),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 4),
          const Padding(
            padding: EdgeInsets.only(top: 26),
            child: Icon(Icons.chevron_right_rounded, color: GlowGoColors.espressoSoft),
          ),
        ],
      ),
    );
  }
}
