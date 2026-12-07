import '../../core/api_client.dart';
import 'trust_ops_models.dart';

class TravellerTrustOpsRepository {
  TravellerTrustOpsRepository({required TravellerApiClient apiClient}) : _api = apiClient;

  final TravellerApiClient _api;

  Future<({String roomStatus, List<ChatMessageModel> messages})> fetchOrderChat(String orderId) async {
    final res = await _api.getJson('/orders/$orderId/chat');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final room = data['room'] as Map<String, dynamic>? ?? const {};
    final list = (data['messages'] as List?) ?? const [];
    return (
      roomStatus: (room['status'] ?? 'ACTIVE').toString(),
      messages: list.map((e) => ChatMessageModel.fromJson(e as Map<String, dynamic>)).toList(),
    );
  }

  Future<({ChatMessageModel message, bool redacted})> sendChatMessage(String orderId, String body) async {
    final res = await _api.postJson('/orders/$orderId/chat/messages', {'body': body});
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return (
      message: ChatMessageModel.fromJson(data['message'] as Map<String, dynamic>? ?? const {}),
      redacted: data['redacted'] == true,
    );
  }

  Future<MaskedCallSessionModel> startMaskedCall(String orderId) async {
    final res = await _api.postJson('/orders/$orderId/masked-call', {});
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return MaskedCallSessionModel.fromJson(data['call'] as Map<String, dynamic>? ?? const {});
  }

  Future<({int unreadCount, List<NotificationItemModel> notifications})> fetchNotifications() async {
    final res = await _api.getJson('/notifications/mine', query: {'limit': '30'});
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['notifications'] as List?) ?? const [];
    return (
      unreadCount: (data['unreadCount'] as num?)?.toInt() ?? 0,
      notifications: list.map((e) => NotificationItemModel.fromJson(e as Map<String, dynamic>)).toList(),
    );
  }

  Future<void> markNotificationRead(String id) async {
    await _api.patchJson('/notifications/$id/read', {});
  }

  Future<void> markAllNotificationsRead() async {
    await _api.postJson('/notifications/read-all', {});
  }

  Future<NotificationPrefModel> fetchPreferences() async {
    final res = await _api.getJson('/notifications/preferences');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return NotificationPrefModel.fromJson(data['preferences'] as Map<String, dynamic>? ?? const {});
  }

  Future<NotificationPrefModel> savePreferences(NotificationPrefModel prefs) async {
    final res = await _api.putJson('/notifications/preferences', {
      'pushEnabled': prefs.pushEnabled,
      'smsEnabled': prefs.smsEnabled,
      'whatsappEnabled': prefs.whatsappEnabled,
      'emailEnabled': prefs.emailEnabled,
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return NotificationPrefModel.fromJson(data['preferences'] as Map<String, dynamic>? ?? const {});
  }

  Future<void> registerDeviceToken(String fcmToken, {String platform = 'ANDROID'}) async {
    await _api.postJson('/notifications/devices', {
      'platform': platform,
      'fcmToken': fcmToken,
    });
  }

  Future<void> submitOrderReview(String orderId, int rating, String? comment) async {
    await _api.postJson('/orders/$orderId/reviews', {
      'rating': rating,
      if (comment != null && comment.trim().isNotEmpty) 'comment': comment.trim(),
    });
  }

  Future<DisputeModel> openDispute(String orderId, String reason, String description) async {
    final res = await _api.postJson('/orders/$orderId/disputes', {
      'reason': reason,
      'description': description,
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return DisputeModel.fromJson(data['dispute'] as Map<String, dynamic>? ?? const {});
  }

  Future<List<DisputeModel>> fetchMyDisputes() async {
    final res = await _api.getJson('/disputes/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['disputes'] as List?) ?? const [];
    return list.map((e) => DisputeModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<List<SupportTicketModel>> fetchMyTickets() async {
    final res = await _api.getJson('/support/tickets/mine');
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    final list = (data['tickets'] as List?) ?? const [];
    return list.map((e) => SupportTicketModel.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<SupportTicketModel> createTicket({
    required String subject,
    required String category,
    required String body,
    String priority = 'MEDIUM',
  }) async {
    final res = await _api.postJson('/support/tickets', {
      'subject': subject,
      'category': category,
      'priority': priority,
      'body': body,
    });
    final data = res['data'] as Map<String, dynamic>? ?? const {};
    return SupportTicketModel.fromJson(data['ticket'] as Map<String, dynamic>? ?? const {});
  }
}
