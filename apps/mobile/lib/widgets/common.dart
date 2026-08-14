import 'package:flutter/material.dart';

import '../convex/models.dart';
import '../theme.dart';

/// Warm, rounded card with the GlowGo ivory-on-cream treatment.
class GlowCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color color;

  const GlowCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(18),
    this.onTap,
    this.color = GlowGoColors.cream,
  });

  @override
  Widget build(BuildContext context) {
    final card = Card(
      color: color,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      elevation: 0,
      margin: EdgeInsets.zero,
      child: Padding(padding: padding, child: child),
    );
    if (onTap == null) return card;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: card,
    );
  }
}

/// Status pill colored by booking lifecycle.
Color statusColor(String status) {
  switch (status) {
    case 'requested':
      return GlowGoColors.amber;
    case 'confirmed':
      return GlowGoColors.sage;
    case 'in_progress':
      return GlowGoColors.coral;
    case 'completed':
    case 'reviewed':
      return GlowGoColors.gold;
    case 'cancelled':
    case 'no_show':
      return GlowGoColors.espressoSoft;
    case 'disputed':
    case 'refunded':
      return GlowGoColors.coralDeep;
    default:
      return GlowGoColors.espressoSoft;
  }
}

String statusLabel(String status) {
  switch (status) {
    case 'requested':
      return 'Requested';
    case 'confirmed':
      return 'Confirmed';
    case 'in_progress':
      return 'In progress';
    case 'completed':
      return 'Completed';
    case 'reviewed':
      return 'Reviewed';
    case 'cancelled':
      return 'Cancelled';
    case 'no_show':
      return 'No show';
    case 'disputed':
      return 'Disputed';
    case 'refunded':
      return 'Refunded';
    default:
      return status;
  }
}

class StatusPill extends StatelessWidget {
  final String status;
  const StatusPill({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final color = statusColor(status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.18),
        borderRadius: BorderRadius.circular(30),
      ),
      child: Text(
        statusLabel(status),
        style: Theme.of(context).textTheme.labelMedium?.copyWith(color: GlowGoColors.espresso),
      ),
    );
  }
}

/// ★★★★★ row; interactive when [onChanged] is given.
class StarRow extends StatelessWidget {
  final int rating;
  final double size;
  final ValueChanged<int>? onChanged;

  const StarRow({super.key, required this.rating, this.size = 22, this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: List.generate(5, (i) {
        final filled = i < rating;
        return InkWell(
          onTap: onChanged == null ? null : () => onChanged!(i + 1),
          borderRadius: BorderRadius.circular(20),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2),
            child: Icon(
              filled ? Icons.star_rounded : Icons.star_border_rounded,
              size: size,
              color: filled ? GlowGoColors.amber : GlowGoColors.espressoSoft.withValues(alpha: 0.45),
            ),
          ),
        );
      }),
    );
  }
}

/// Provider photo with graceful fallback to a warm gradient monogram.
class ProviderPhoto extends StatelessWidget {
  final String url;
  final String name;
  final double size;
  final double radius;

  const ProviderPhoto({
    super.key,
    required this.url,
    required this.name,
    this.size = 64,
    this.radius = 18,
  });

  @override
  Widget build(BuildContext context) {
    final initials = name.trim().isEmpty
        ? 'G'
        : name.trim().split(RegExp(r'\s+')).take(2).map((w) => w[0].toUpperCase()).join();
    final fallback = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [GlowGoColors.amber, GlowGoColors.coral],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(radius),
      ),
      alignment: Alignment.center,
      child: Text(
        initials,
        style: TextStyle(
          color: Colors.white,
          fontSize: size * 0.38,
          fontWeight: FontWeight.w700,
          fontFamily: 'Georgia',
        ),
      ),
    );
    if (url.isEmpty) return fallback;
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: Image.network(
        url,
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => fallback,
      ),
    );
  }
}

/// "From $45 · 2.3 mi · ★ 4.9 (12)" summary line used on cards.
class ProviderMetaLine extends StatelessWidget {
  final ProviderSummary provider;
  const ProviderMetaLine({super.key, required this.provider});

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final rating = provider.avgRating > 0
        ? '★ ${provider.avgRating.toStringAsFixed(1)} (${provider.ratingCount})'
        : '★ New';
    final distance = '${provider.distanceKm.toStringAsFixed(1)} mi';
    return Text(
      '${fmtMoney(provider.priceFrom)} · $distance · $rating',
      style: t.bodySmall?.copyWith(color: GlowGoColors.espressoSoft),
    );
  }
}

class SectionHeader extends StatelessWidget {
  final String title;
  final String? subtitle;
  const SectionHeader({super.key, required this.title, this.subtitle});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: Theme.of(context).textTheme.titleLarge),
        if (subtitle != null) ...[
          const SizedBox(height: 2),
          Text(subtitle!, style: Theme.of(context).textTheme.bodySmall),
        ],
      ],
    );
  }
}

/// Simple error/empty state block.
class StateBlock extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;
  final Widget? action;

  const StateBlock({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.action,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 44, color: GlowGoColors.amber),
            const SizedBox(height: 14),
            Text(title, style: Theme.of(context).textTheme.titleLarge, textAlign: TextAlign.center),
            const SizedBox(height: 6),
            Text(
              message,
              style: Theme.of(context).textTheme.bodyMedium,
              textAlign: TextAlign.center,
            ),
            if (action != null) ...[const SizedBox(height: 18), action!],
          ],
        ),
      ),
    );
  }
}
