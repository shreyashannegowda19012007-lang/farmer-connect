class ChatMessageModel {
  const ChatMessageModel({
    required this.id,
    required this.senderId,
    required this.senderName,
    required this.senderRole,
    required this.body,
    required this.originalRedacted,
    required this.createdAt,
  });

  final String id;
  final String senderId;
  final String senderName;
  final String senderRole;
  final String body;
  final bool originalRedacted;
  final String createdAt;

  factory ChatMessageModel.fromJson(Map<String, dynamic> json) {
    final sender = json['sender'] as Map<String, dynamic>? ?? const {};
    return ChatMessageModel(
      id: (json['id'] ?? '').toString(),
      senderId: (json['senderId'] ?? '').toString(),
      senderName: (sender['name'] ?? 'User').toString(),
      senderRole: (sender['role'] ?? '').toString(),
      body: (json['body'] ?? '').toString(),
      originalRedacted: json['originalRedacted'] == true,
      createdAt: (json['createdAt'] ?? '').toString(),
    );
  }
}

class MaskedCallSessionModel {
  const MaskedCallSessionModel({
    required this.sessionId,
    required this.virtualNumber,
    required this.provider,
    required this.disclaimer,
  });

  final String sessionId;
  final String virtualNumber;
  final String provider;
  final String disclaimer;

  factory MaskedCallSessionModel.fromJson(Map<String, dynamic> json) {
    return MaskedCallSessionModel(
      sessionId: (json['sessionId'] ?? '').toString(),
      virtualNumber: (json['virtualNumber'] ?? '').toString(),
      provider: (json['provider'] ?? 'mock').toString(),
      disclaimer: (json['disclaimer'] ?? 'Numbers remain masked for privacy.').toString(),
    );
  }
}

class NotificationItemModel {
  const NotificationItemModel({
    required this.id,
    required this.title,
    required this.body,
    required this.channel,
    required this.status,
    this.readAt,
  });

  final String id;
  final String title;
  final String body;
  final String channel;
  final String status;
  final String? readAt;

  bool get isUnread => readAt == null || readAt!.isEmpty;

  factory NotificationItemModel.fromJson(Map<String, dynamic> json) {
    return NotificationItemModel(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      body: (json['body'] ?? '').toString(),
      channel: (json['channel'] ?? 'IN_APP').toString(),
      status: (json['status'] ?? '').toString(),
      readAt: json['readAt']?.toString(),
    );
  }
}

class NotificationPrefModel {
  const NotificationPrefModel({
    required this.pushEnabled,
    required this.smsEnabled,
    required this.whatsappEnabled,
    required this.emailEnabled,
  });

  final bool pushEnabled;
  final bool smsEnabled;
  final bool whatsappEnabled;
  final bool emailEnabled;

  factory NotificationPrefModel.fromJson(Map<String, dynamic> json) {
    return NotificationPrefModel(
      pushEnabled: json['pushEnabled'] != false,
      smsEnabled: json['smsEnabled'] != false,
      whatsappEnabled: json['whatsappEnabled'] != false,
      emailEnabled: json['emailEnabled'] != false,
    );
  }
}

class DisputeModel {
  const DisputeModel({
    required this.id,
    required this.disputeCode,
    required this.reason,
    required this.status,
    required this.description,
    this.payoutStatus,
  });

  final String id;
  final String disputeCode;
  final String reason;
  final String status;
  final String description;
  final String? payoutStatus;

  factory DisputeModel.fromJson(Map<String, dynamic> json) {
    final order = json['order'] as Map<String, dynamic>?;
    final payout = order?['farmerPayout'] as Map<String, dynamic>?;
    return DisputeModel(
      id: (json['id'] ?? '').toString(),
      disputeCode: (json['disputeCode'] ?? '').toString(),
      reason: (json['reason'] ?? '').toString(),
      status: (json['status'] ?? 'OPEN').toString(),
      description: (json['description'] ?? '').toString(),
      payoutStatus: payout?['status']?.toString(),
    );
  }
}

class SupportTicketModel {
  const SupportTicketModel({
    required this.id,
    required this.ticketCode,
    required this.subject,
    required this.category,
    required this.priority,
    required this.status,
  });

  final String id;
  final String ticketCode;
  final String subject;
  final String category;
  final String priority;
  final String status;

  factory SupportTicketModel.fromJson(Map<String, dynamic> json) {
    return SupportTicketModel(
      id: (json['id'] ?? '').toString(),
      ticketCode: (json['ticketCode'] ?? '').toString(),
      subject: (json['subject'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      priority: (json['priority'] ?? 'MEDIUM').toString(),
      status: (json['status'] ?? 'OPEN').toString(),
    );
  }
}
