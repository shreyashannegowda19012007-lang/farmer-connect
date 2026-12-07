import 'package:flutter/foundation.dart';
import 'app_config.dart';

typedef CrashRecordCallback = void Function(String source, Object error, StackTrace? stack);

class CrashReporter {
  CrashReporter._();

  static final List<String> recentCrashBreadcrumbs = [];

  static void install({CrashRecordCallback? onRecord}) {
    FlutterError.onError = (FlutterErrorDetails details) {
      _record('flutter_error', details.exception, details.stack, onRecord: onRecord);
    };

    PlatformDispatcher.instance.onError = (Object error, StackTrace stack) {
      _record('platform_error', error, stack, onRecord: onRecord);
      return true;
    };
  }

  static void _record(
    String source,
    Object error,
    StackTrace? stack, {
    CrashRecordCallback? onRecord,
  }) {
    final entry = '[${AppConfig.appEnv}] $source: $error';
    recentCrashBreadcrumbs.add(entry);
    if (recentCrashBreadcrumbs.length > 25) {
      recentCrashBreadcrumbs.removeAt(0);
    }
    onRecord?.call(source, error, stack);
    if (kDebugMode) {
      debugPrint('CrashReporter captured $entry');
    }
  }
}
