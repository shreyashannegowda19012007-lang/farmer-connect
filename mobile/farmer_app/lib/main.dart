import 'package:flutter/material.dart';
import 'core/api_client.dart';
import 'core/app_config.dart';
import 'core/crash_reporter.dart';
import 'core/theme.dart';
import 'core/token_storage.dart';
import 'features/auth/auth_models.dart';
import 'features/auth/auth_repository.dart';
import 'features/auth/auth_screen.dart';
import 'features/earnings/earnings_repository.dart';
import 'features/earnings/earnings_screen.dart';
import 'features/listings/listings_repository.dart';
import 'features/listings/listings_screen.dart';
import 'features/onboarding/onboarding_repository.dart';
import 'features/onboarding/onboarding_screen.dart';
import 'features/orders/orders_repository.dart';
import 'features/orders/orders_screen.dart';
import 'features/trust_ops/notifications_screen.dart';
import 'features/trust_ops/privacy_account_screen.dart';
import 'features/trust_ops/support_screen.dart';
import 'features/trust_ops/trust_ops_repository.dart';
import 'features/ai/ai_insights_screen.dart';
import 'l10n/app_strings.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  CrashReporter.install();
  runApp(const FarmerConnectApp());
}

class FarmerConnectApp extends StatefulWidget {
  const FarmerConnectApp({
    super.key,
    this.apiClient,
    this.tokenStorage,
    this.localeController,
    this.trustOpsRepository,
    this.apiBaseUrl = AppConfig.apiBaseUrl,
  });

  final ApiClient? apiClient;
  final TokenStorage? tokenStorage;
  final AppLocaleController? localeController;
  final TrustOpsRepository? trustOpsRepository;
  final String apiBaseUrl;

  @override
  State<FarmerConnectApp> createState() => _FarmerConnectAppState();
}

class _FarmerConnectAppState extends State<FarmerConnectApp> {
  late final TokenStorage _tokenStorage;
  late final ApiClient _apiClient;
  late final AuthRepository _authRepo;
  late final ListingsRepository _listingsRepo;
  late final OnboardingRepository _onboardingRepo;
  late final OrdersRepository _ordersRepo;
  late final EarningsRepository _earningsRepo;
  late final TrustOpsRepository _trustOpsRepo;
  late final AppLocaleController _localeController;

  FarmerUser? _user;
  bool _bootstrapping = true;
  int _tabIndex = 0;
  int _unreadNotifs = 0;

  @override
  void initState() {
    super.initState();
    _tokenStorage = widget.tokenStorage ?? SecureTokenStorage();
    _apiClient = widget.apiClient ??
        ApiClient(
          baseUrl: widget.apiBaseUrl,
          tokenStorage: _tokenStorage,
          onUnauthorized: _handleUnauthorized,
        );
    _localeController = widget.localeController ?? AppLocaleController();
    _authRepo = AuthRepository(apiClient: _apiClient, tokenStorage: _tokenStorage);
    _listingsRepo = ListingsRepository(apiClient: _apiClient);
    _onboardingRepo = OnboardingRepository(apiClient: _apiClient);
    _ordersRepo = OrdersRepository(apiClient: _apiClient);
    _earningsRepo = EarningsRepository(ordersRepository: _ordersRepo, apiClient: _apiClient);
    _trustOpsRepo = widget.trustOpsRepository ?? TrustOpsRepository(apiClient: _apiClient);
    _restoreSession();
  }

  void _handleUnauthorized() {
    if (!mounted) return;
    setState(() {
      _user = null;
      _tabIndex = 0;
    });
  }

  Future<void> _restoreSession() async {
    final restored = await _authRepo.restoreSession();
    if (!mounted) return;
    setState(() {
      _user = restored;
      _bootstrapping = false;
    });
    if (restored != null) {
      _trustOpsRepo.registerDeviceToken('fcm-farmer-${restored.id}').catchError((_) {});
      _trustOpsRepo.fetchNotifications().then((res) {
        if (mounted) setState(() => _unreadNotifs = res.unreadCount);
      }).catchError((_) {});
    }
  }

  Future<void> _logout() async {
    await _authRepo.logout();
    if (!mounted) return;
    setState(() {
      _user = null;
      _tabIndex = 0;
    });
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _localeController,
      builder: (context, _) {
        final t = _localeController.t;
        return MaterialApp(
          title: t('app_title'),
          theme: FarmerTheme.build(),
          debugShowCheckedModeBanner: false,
          home: _bootstrapping
              ? const Scaffold(body: Center(child: CircularProgressIndicator()))
              : _user == null
                  ? AuthScreen(
                      authRepository: _authRepo,
                      localeController: _localeController,
                      onAuthenticated: (u) {
                        setState(() => _user = u);
                        _trustOpsRepo.registerDeviceToken('fcm-farmer-${u.id}').catchError((_) {});
                      },
                    )
                  : Scaffold(
                      appBar: AppBar(
                        title: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(t('app_title'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                            Text(
                              '${_user!.name} · ${_user!.verificationStatus}',
                              style: const TextStyle(fontSize: 11, color: Colors.black54),
                            ),
                          ],
                        ),
                        actions: [
                          Builder(
                            builder: (appBarCtx) => Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  key: const Key('notifications_nav_btn'),
                                  tooltip: 'Notifications',
                                  onPressed: () => Navigator.of(appBarCtx).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => NotificationsScreen(
                                        repository: _trustOpsRepo,
                                        onUnreadChanged: (c) {
                                          if (mounted) setState(() => _unreadNotifs = c);
                                        },
                                      ),
                                    ),
                                  ),
                                  icon: Badge(
                                    isLabelVisible: _unreadNotifs > 0,
                                    label: Text('$_unreadNotifs'),
                                    child: const Icon(Icons.notifications_outlined),
                                  ),
                                ),
                                IconButton(
                                  key: const Key('support_nav_btn'),
                                  tooltip: 'Disputes & Support',
                                  onPressed: () => Navigator.of(appBarCtx).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => SupportScreen(repository: _trustOpsRepo),
                                    ),
                                  ),
                                  icon: const Icon(Icons.support_agent),
                                ),
                                IconButton(
                                  key: const Key('ai_insights_nav_btn'),
                                  tooltip: 'AI Price & Quality Insights',
                                  onPressed: () => Navigator.of(appBarCtx).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => AiInsightsScreen(apiClient: _apiClient),
                                    ),
                                  ),
                                  icon: const Icon(Icons.auto_awesome),
                                ),
                                IconButton(
                                  key: const Key('privacy_nav_btn'),
                                  tooltip: 'Privacy & Account Data',
                                  onPressed: () => Navigator.of(appBarCtx).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => PrivacyAccountScreen(
                                        apiClient: _apiClient,
                                        onAccountDeleted: () async {
                                          await _tokenStorage.clearTokens();
                                          if (!mounted) return;
                                          setState(() {
                                            _user = null;
                                            _tabIndex = 0;
                                          });
                                        },
                                      ),
                                    ),
                                  ),
                                  icon: const Icon(Icons.privacy_tip_outlined),
                                ),
                              ],
                            ),
                          ),
                          DropdownButton<AppLang>(
                            value: _localeController.lang,
                            underline: const SizedBox.shrink(),
                            onChanged: (lang) {
                              if (lang != null) _localeController.setLang(lang);
                            },
                            items: AppLang.values
                                .map((l) => DropdownMenuItem(value: l, child: Text(l.label)))
                                .toList(),
                          ),
                          IconButton(
                            tooltip: t('logout'),
                            onPressed: _logout,
                            icon: const Icon(Icons.logout),
                          ),
                        ],
                      ),
                      body: IndexedStack(
                        index: _tabIndex,
                        children: [
                          ListingsScreen(
                            repository: _listingsRepo,
                            localeController: _localeController,
                            defaultLocation: _user?.location ?? 'Mandya',
                          ),
                          OrdersScreen(
                            repository: _ordersRepo,
                            localeController: _localeController,
                            trustOpsRepository: _trustOpsRepo,
                          ),
                          OnboardingScreen(
                            repository: _onboardingRepo,
                            localeController: _localeController,
                            onVerificationUpdated: (status) {
                              if (_user != null && _user!.verificationStatus != status) {
                                setState(() {
                                  _user = FarmerUser(
                                    id: _user!.id,
                                    name: _user!.name,
                                    role: _user!.role,
                                    email: _user!.email,
                                    phone: _user!.phone,
                                    phoneVerified: _user!.phoneVerified,
                                    location: _user!.location,
                                    verificationStatus: status,
                                  );
                                });
                              }
                            },
                          ),
                          EarningsScreen(
                            repository: _earningsRepo,
                            localeController: _localeController,
                          ),
                        ],
                      ),
                      bottomNavigationBar: NavigationBar(
                        selectedIndex: _tabIndex,
                        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
                        destinations: [
                          NavigationDestination(icon: const Icon(Icons.grass), label: t('tab_listings')),
                          NavigationDestination(icon: const Icon(Icons.local_shipping), label: t('tab_orders')),
                          NavigationDestination(icon: const Icon(Icons.verified_user), label: t('tab_onboarding')),
                          NavigationDestination(icon: const Icon(Icons.currency_rupee), label: t('tab_earnings')),
                        ],
                      ),
                    ),
        );
      },
    );
  }
}
