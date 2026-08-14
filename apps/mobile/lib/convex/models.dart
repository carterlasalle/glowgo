/// Typed models mirroring GlowGo's Convex tables (docs/API.md + schema.ts).
/// Money is integer cents; time is ms epoch — both come back as numbers.
library;

int _asInt(dynamic v) => v is int ? v : (v as num).toInt();
double _asDouble(dynamic v) => v is double ? v : (v as num).toDouble();
String _asStr(dynamic v) => (v ?? '').toString();

/// queries:searchProviders → one provider card row (PUBLIC)
class ProviderSummary {
  final String providerId; // providerProfiles._id
  final String userId; // users._id — used for slots + detail queries
  final String businessName;
  final String tagline;
  final String photoUrl;
  final double avgRating;
  final int ratingCount;
  final int bookingCount;
  final double distanceKm;
  final int priceFrom; // cents
  final bool verified;
  final int? nextSlot; // ms epoch

  ProviderSummary({
    required this.providerId,
    required this.userId,
    required this.businessName,
    required this.tagline,
    required this.photoUrl,
    required this.avgRating,
    required this.ratingCount,
    required this.bookingCount,
    required this.distanceKm,
    required this.priceFrom,
    required this.verified,
    this.nextSlot,
  });

  factory ProviderSummary.fromJson(Map<String, dynamic> j) => ProviderSummary(
        providerId: _asStr(j['providerId']),
        userId: _asStr(j['userId']),
        businessName: _asStr(j['businessName']),
        tagline: _asStr(j['tagline']),
        photoUrl: _asStr(j['photoUrl']),
        avgRating: _asDouble(j['avgRating'] ?? 0),
        ratingCount: _asInt(j['ratingCount'] ?? 0),
        bookingCount: _asInt(j['bookingCount'] ?? 0),
        distanceKm: _asDouble(j['distanceKm'] ?? 0),
        priceFrom: _asInt(j['priceFrom'] ?? 0),
        verified: j['verified'] == true,
        nextSlot: j['nextSlot'] == null ? null : _asInt(j['nextSlot']),
      );
}

/// queries:providerDetail → service row
class Service {
  final String id;
  final String name;
  final String description;
  final int durationMinutes;
  final int priceCents;
  final String prepGuide;

  Service({
    required this.id,
    required this.name,
    required this.description,
    required this.durationMinutes,
    required this.priceCents,
    required this.prepGuide,
  });

  factory Service.fromJson(Map<String, dynamic> j) => Service(
        id: _asStr(j['_id']),
        name: _asStr(j['name']),
        description: _asStr(j['description']),
        durationMinutes: _asInt(j['durationMinutes'] ?? 0),
        priceCents: _asInt(j['priceCents'] ?? 0),
        prepGuide: _asStr(j['prepGuide']),
      );
}

/// queries:providerDetail → addon row
class Addon {
  final String id;
  final String name;
  final int priceCents;
  final int durationMinutes;

  Addon({
    required this.id,
    required this.name,
    required this.priceCents,
    required this.durationMinutes,
  });

  factory Addon.fromJson(Map<String, dynamic> j) => Addon(
        id: _asStr(j['_id']),
        name: _asStr(j['name']),
        priceCents: _asInt(j['priceCents'] ?? 0),
        durationMinutes: _asInt(j['durationMinutes'] ?? 0),
      );
}

/// queries:providerDetail → review row
class Review {
  final String id;
  final int rating;
  final String title;
  final String body;
  final List<String> tags;
  final int createdAt;

  Review({
    required this.id,
    required this.rating,
    required this.title,
    required this.body,
    required this.tags,
    required this.createdAt,
  });

  factory Review.fromJson(Map<String, dynamic> j) => Review(
        id: _asStr(j['_id']),
        rating: _asInt(j['rating'] ?? 0),
        title: _asStr(j['title']),
        body: _asStr(j['body']),
        tags: (j['tags'] as List?)?.map((e) => e.toString()).toList() ?? [],
        createdAt: _asInt(j['createdAt'] ?? 0),
      );
}

/// queries:providerDetail → {profile, services[], addons[], reviews[]} (PUBLIC)
class ProviderDetail {
  final Map<String, dynamic> profile;
  final List<Service> services;
  final List<Addon> addons;
  final List<Review> reviews;

  String get businessName => _asStr(profile['businessName']);
  String get tagline => _asStr(profile['tagline']);
  String get bio => _asStr(profile['bio']);
  String get photoUrl => _asStr(profile['photoUrl']);
  String get baseAddress => _asStr(profile['baseAddress']);
  double get avgRating => _asDouble(profile['avgRating'] ?? 0);
  int get ratingCount => _asInt(profile['ratingCount'] ?? 0);
  int get bookingCount => _asInt(profile['bookingCount'] ?? 0);
  double get baseLat => _asDouble(profile['baseLat'] ?? 0);
  double get baseLng => _asDouble(profile['baseLng'] ?? 0);
  int get perKmRateCents => _asInt(profile['perKmRateCents'] ?? 0);
  int get freeRadiusKm => _asInt(profile['freeRadiusKm'] ?? 0);
  int get radiusKm => _asInt(profile['radiusKm'] ?? 0);

  ProviderDetail({
    required this.profile,
    required this.services,
    required this.addons,
    required this.reviews,
  });

  factory ProviderDetail.fromJson(Map<String, dynamic> j) => ProviderDetail(
        profile: (j['profile'] as Map?)?.cast<String, dynamic>() ?? {},
        services: (j['services'] as List?)
                ?.map((e) => Service.fromJson((e as Map).cast<String, dynamic>()))
                .toList() ??
            [],
        addons: (j['addons'] as List?)
                ?.map((e) => Addon.fromJson((e as Map).cast<String, dynamic>()))
                .toList() ??
            [],
        reviews: (j['reviews'] as List?)
                ?.map((e) => Review.fromJson((e as Map).cast<String, dynamic>()))
                .toList() ??
            [],
      );
}

/// queries:myBookings → booking row (AUTH)
class Booking {
  final String id;
  final String ref;
  final String status;
  final int scheduledStart;
  final int scheduledEnd;
  final int durationMinutes;
  final String address;
  final String notes;
  final int servicePriceCents;
  final int addonsPriceCents;
  final int subtotalCents;
  final int totalCents;
  final int depositCents;
  final int balanceCents;
  final int tipCents;
  final String confirmCode;
  final String serviceName;
  final String otherName;
  final String businessName;
  final int createdAt;

  Booking({
    required this.id,
    required this.ref,
    required this.status,
    required this.scheduledStart,
    required this.scheduledEnd,
    required this.durationMinutes,
    required this.address,
    required this.notes,
    required this.servicePriceCents,
    required this.addonsPriceCents,
    required this.subtotalCents,
    required this.totalCents,
    required this.depositCents,
    required this.balanceCents,
    required this.tipCents,
    required this.confirmCode,
    required this.serviceName,
    required this.otherName,
    required this.businessName,
    required this.createdAt,
  });

  factory Booking.fromJson(Map<String, dynamic> j) => Booking(
        id: _asStr(j['_id']),
        ref: _asStr(j['ref']),
        status: _asStr(j['status']),
        scheduledStart: _asInt(j['scheduledStart'] ?? 0),
        scheduledEnd: _asInt(j['scheduledEnd'] ?? 0),
        durationMinutes: _asInt(j['durationMinutes'] ?? 0),
        address: _asStr(j['address']),
        notes: _asStr(j['notes']),
        servicePriceCents: _asInt(j['servicePriceCents'] ?? 0),
        addonsPriceCents: _asInt(j['addonsPriceCents'] ?? 0),
        subtotalCents: _asInt(j['subtotalCents'] ?? 0),
        totalCents: _asInt(j['totalCents'] ?? 0),
        depositCents: _asInt(j['depositCents'] ?? 0),
        balanceCents: _asInt(j['balanceCents'] ?? 0),
        tipCents: _asInt(j['tipCents'] ?? 0),
        confirmCode: _asStr(j['confirmCode']),
        serviceName: _asStr(j['serviceName']),
        otherName: _asStr(j['otherName']),
        businessName: _asStr(j['businessName']),
        createdAt: _asInt(j['createdAt'] ?? 0),
      );
}

/// queries:bookingDetail → chat message (AUTH)
class ChatMessage {
  final String id;
  final String senderId;
  final String kind;
  final String body;
  final int createdAt;

  ChatMessage({
    required this.id,
    required this.senderId,
    required this.kind,
    required this.body,
    required this.createdAt,
  });

  factory ChatMessage.fromJson(Map<String, dynamic> j) => ChatMessage(
        id: _asStr(j['_id']),
        senderId: _asStr(j['senderId']),
        kind: _asStr(j['kind']),
        body: _asStr(j['body']),
        createdAt: _asInt(j['createdAt'] ?? 0),
      );
}

/// queries:bookingDetail → full detail payload (AUTH)
class BookingDetail {
  final Booking booking;
  final String providerName;
  final String clientName;
  final String businessName;
  final String providerPhoto;
  final String prepGuide;
  final List<ChatMessage> messages;
  final Review? review;
  final List<Addon> addons;

  BookingDetail({
    required this.booking,
    required this.providerName,
    required this.clientName,
    required this.businessName,
    required this.providerPhoto,
    required this.prepGuide,
    required this.messages,
    this.review,
    required this.addons,
  });

  factory BookingDetail.fromJson(Map<String, dynamic> j) {
    final bookingRaw = (j['booking'] as Map?)?.cast<String, dynamic>() ?? {};
    // myBookings-enriched fields may be absent in bookingDetail — default them.
    final booking = Booking.fromJson({
      ...bookingRaw,
      'serviceName': _asStr(j['service']?['name']),
      'businessName': _asStr(j['businessName']),
      'otherName': _asStr(j['providerName']),
    });
    return BookingDetail(
      booking: booking,
      providerName: _asStr(j['providerName']),
      clientName: _asStr(j['clientName']),
      businessName: _asStr(j['businessName']),
      providerPhoto: _asStr(j['providerPhoto']),
      prepGuide: _asStr(j['prepGuide']),
      messages: (j['messages'] as List?)
              ?.map((e) => ChatMessage.fromJson((e as Map).cast<String, dynamic>()))
              .toList() ??
          [],
      review: j['review'] == null
          ? null
          : Review.fromJson((j['review'] as Map).cast<String, dynamic>()),
      addons: (j['addons'] as List?)
              ?.map((e) => Addon.fromJson((e as Map).cast<String, dynamic>()))
              .toList() ??
          [],
    );
  }
}

/// queries:myNotifications → row (AUTH)
class AppNotification {
  final String id;
  final String kind;
  final String title;
  final String body;
  final String link;
  final int? readAt;
  final int createdAt;

  AppNotification({
    required this.id,
    required this.kind,
    required this.title,
    required this.body,
    required this.link,
    this.readAt,
    required this.createdAt,
  });

  factory AppNotification.fromJson(Map<String, dynamic> j) => AppNotification(
        id: _asStr(j['_id']),
        kind: _asStr(j['kind']),
        title: _asStr(j['title']),
        body: _asStr(j['body']),
        link: _asStr(j['link']),
        readAt: j['readAt'] == null ? null : _asInt(j['readAt']),
        createdAt: _asInt(j['createdAt'] ?? 0),
      );
}

/// users:me → {user, clientProfile} (AUTH)
class MeResult {
  final Map<String, dynamic> user;
  final Map<String, dynamic>? clientProfile;

  String get name => _asStr(user['name']);
  String get email => _asStr(user['email']);
  String get role => _asStr(user['role']);

  MeResult({required this.user, this.clientProfile});

  factory MeResult.fromJson(Map<String, dynamic> j) => MeResult(
        user: (j['user'] as Map?)?.cast<String, dynamic>() ?? {},
        clientProfile: (j['clientProfile'] as Map?)?.cast<String, dynamic>(),
      );
}

/// Money + time formatters (cents / ms epoch), mirroring web fmtMoney/fmtTime.
String fmtMoney(int cents) {
  final dollars = cents / 100;
  if (dollars == dollars.roundToDouble()) {
    return '\$${dollars.round()}';
  }
  return '\$${dollars.toStringAsFixed(2)}';
}

String fmtTime(int ms) {
  final dt = DateTime.fromMillisecondsSinceEpoch(ms).toLocal();
  final h = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
  final m = dt.minute.toString().padLeft(2, '0');
  final ampm = dt.hour >= 12 ? 'PM' : 'AM';
  return '$h:$m $ampm';
}

String fmtDate(int ms) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  final dt = DateTime.fromMillisecondsSinceEpoch(ms).toLocal();
  return '${days[dt.weekday - 1]}, ${months[dt.month - 1]} ${dt.day}';
}
