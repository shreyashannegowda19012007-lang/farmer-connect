import 'package:flutter/material.dart';
import 'trust_ops_models.dart';
import 'trust_ops_repository.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({
    super.key,
    required this.repository,
    this.onUnreadChanged,
  });

  final TrustOpsRepository repository;
  final void Function(int unreadCount)? onUnreadChanged;

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  List<NotificationItemModel> _items = const [];
  NotificationPrefModel? _prefs;
  bool _loading = true;
  String? _feedback;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final inbox = await widget.repository.fetchNotifications();
      final prefs = await widget.repository.fetchPreferences();
      if (!mounted) return;
      widget.onUnreadChanged?.call(inbox.unreadCount);
      setState(() {
        _items = inbox.notifications;
        _prefs = prefs;
      });
    } catch (e) {
      if (mounted) setState(() => _feedback = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _togglePref(NotificationPrefModel updated) async {
    setState(() => _prefs = updated);
    try {
      final saved = await widget.repository.savePreferences(updated);
      if (!mounted) return;
      setState(() {
        _prefs = saved;
        _feedback = 'Notification preferences saved';
      });
    } catch (e) {
      if (mounted) setState(() => _feedback = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications & Channels'),
        actions: [
          TextButton(
            onPressed: () async {
              await widget.repository.markAllNotificationsRead();
              await _load();
            },
            child: const Text('Mark All Read'),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(14),
              children: [
                if (_feedback != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(_feedback!, style: const TextStyle(color: Color(0xFF14472A))),
                  ),
                if (_prefs != null) ...[
                  const Text('Alert Channels', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  SwitchListTile(
                    title: const Text('Push Alerts (FCM)'),
                    value: _prefs!.pushEnabled,
                    onChanged: (v) => _togglePref(NotificationPrefModel(
                      pushEnabled: v,
                      smsEnabled: _prefs!.smsEnabled,
                      whatsappEnabled: _prefs!.whatsappEnabled,
                      emailEnabled: _prefs!.emailEnabled,
                    )),
                  ),
                  SwitchListTile(
                    title: const Text('SMS Alerts (OTP & Fallback)'),
                    value: _prefs!.smsEnabled,
                    onChanged: (v) => _togglePref(NotificationPrefModel(
                      pushEnabled: _prefs!.pushEnabled,
                      smsEnabled: v,
                      whatsappEnabled: _prefs!.whatsappEnabled,
                      emailEnabled: _prefs!.emailEnabled,
                    )),
                  ),
                  SwitchListTile(
                    title: const Text('WhatsApp Order Updates'),
                    value: _prefs!.whatsappEnabled,
                    onChanged: (v) => _togglePref(NotificationPrefModel(
                      pushEnabled: _prefs!.pushEnabled,
                      smsEnabled: _prefs!.smsEnabled,
                      whatsappEnabled: v,
                      emailEnabled: _prefs!.emailEnabled,
                    )),
                  ),
                  const Divider(),
                ],
                const Text('Inbox', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                const SizedBox(height: 8),
                if (_items.isEmpty)
                  const Text('No notifications yet.')
                else
                  ..._items.map(
                    (item) => Card(
                      color: item.isUnread ? const Color(0xFFF0FDF4) : null,
                      child: ListTile(
                        title: Text(item.title, style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(item.body),
                        trailing: item.isUnread
                            ? TextButton(
                                onPressed: () async {
                                  await widget.repository.markNotificationRead(item.id);
                                  await _load();
                                },
                                child: const Text('Read'),
                              )
                            : const Text('Read', style: TextStyle(fontSize: 11, color: Colors.black45)),
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}
