class AppConfig {
  const AppConfig._();

  static const String appEnv = String.fromEnvironment('APP_ENV', defaultValue: 'dev');
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3001/api',
  );
  static const String sentryDsn = String.fromEnvironment('SENTRY_DSN', defaultValue: '');

  static bool get isProduction => appEnv == 'prod';
  static String get consentVersion => 'dpdp-2026-v1';
}
