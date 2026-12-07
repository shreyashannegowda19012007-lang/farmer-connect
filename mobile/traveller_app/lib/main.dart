import 'package:flutter/material.dart';
import 'core/api_client.dart';
import 'core/app_config.dart';
import 'core/crash_reporter.dart';
import 'core/theme.dart';
import 'core/token_storage.dart';
import 'features/auth/auth_models.dart';
import 'features/auth/auth_repository.dart';
import 'features/auth/auth_screen.dart';
import 'features/bookings_handover/bookings_handover_screen.dart';
import 'features/bookings_handover/bookings_repository.dart';
import 'features/cart_booking/cart_booking_screen.dart';
import 'features/cart_booking/cart_repository.dart';
import 'features/corridor_search/corridor_repository.dart';
import 'features/corridor_search/corridor_search_screen.dart';
import 'features/trips/trip_models.dart';
import 'features/trips/trips_repository.dart';
import 'features/trips/trips_screen.dart';
import 'features/trust_ops/notifications_screen.dart';
import 'features/trust_ops/privacy_account_screen.dart';
import 'features/trust_ops/support_screen.dart';
import 'features/trust_ops/trust_ops_repository.dart';
import 'features/trust_ops/assistant_screen.dart';
import 'l10n/app_strings.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  CrashReporter.install();
  runApp(const TravellerConnectApp());
}

class TravellerConnectApp extends StatefulWidget {
  const TravellerConnectApp({
    super.key,
    this.apiClient,
    this.tokenStorage,
    this.localeController,
    this.apiBaseUrl = AppConfig.apiBaseUrl,
  });

  final TravellerApiClient? apiClient;
  final TokenStorage? tokenStorage;
  final AppLocaleController? localeController;
  final String apiBaseUrl;

  @override
  State<TravellerConnectApp> createState() => _TravellerConnectAppState();
}

class _TravellerConnectAppState extends State<TravellerConnectApp> {
  late final TokenStorage _storage;
  late final TravellerApiClient _api;
  late final AuthRepository _authRepo;
  late final TripsRepository _tripsRepo;
  late final CorridorRepository _corridorRepo;
  late final CartRepository _cartRepo;
  late final BookingsRepository _bookingsRepo;
  late final TravellerTrustOpsRepository _trustOpsRepo;
  late final AppLocaleController _localeController;

  TravellerUser? _user;
  TripModel? _activeTrip;
  bool _bootstrapping = true;
  int _tabIndex = 0;
  int _cartRefreshTick = 0;
  int _bookingsRefreshTick = 0;
  int _unreadNotifs = 0;

  @override
  void initState() {
    super.initState();
    _storage = widget.tokenStorage ?? SecureTokenStorage();
    _api = widget.apiClient ??
        TravellerApiClient(
          baseUrl: widget.apiBaseUrl,
          tokenStorage: _storage,
          onUnauthorized: () {
            if (!mounted) return;
            setState(() {
              _user = null;
              _tabIndex = 0;
            });
          },
        );
    _localeController = widget.localeController ?? AppLocaleController();
    _authRepo = AuthRepository(apiClient: _api, tokenStorage: _storage);
    _tripsRepo = TripsRepository(apiClient: _api);
    _corridorRepo = CorridorRepository(apiClient: _api);
    _cartRepo = CartRepository(apiClient: _api);
    _bookingsRepo = BookingsRepository(apiClient: _api);
    _trustOpsRepo = TravellerTrustOpsRepository(apiClient: _api);
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final restored = await _authRepo.restoreSession();
    if (!mounted) return;
    setState(() {
      _user = restored;
      _bootstrapping = false;
    });
    if (restored != null) {
      _trustOpsRepo.registerDeviceToken('fcm-traveller-${restored.id}').catchError((_) {});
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
      _activeTrip = null;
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
          theme: TravellerTheme.build(),
          debugShowCheckedModeBanner: false,
          home: _bootstrapping
              ? const Scaffold(body: Center(child: CircularProgressIndicator()))
              : _user == null
                  ? AuthScreen(
                      authRepository: _authRepo,
                      localeController: _localeController,
                      onAuthenticated: (u) {
                        setState(() => _user = u);
                        _trustOpsRepo.registerDeviceToken('fcm-traveller-${u.id}').catchError((_) {});
                      },
                    )
                  : Scaffold(
                      appBar: AppBar(
                        title: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(t('app_title'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            Text(_user!.name, style: const TextStyle(fontSize: 11, color: Colors.black54)),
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
                                  key: const Key('assistant_nav_btn'),
                                  tooltip: 'Corridor AI Assistant',
                                  onPressed: () => Navigator.of(appBarCtx).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => AssistantScreen(apiClient: _api),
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
                                        apiClient: _api,
                                        onAccountDeleted: () async {
                                          await _storage.clearTokens();
                                          if (!mounted) return;
                                          setState(() {
                                            _user = null;
                                            _activeTrip = null;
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
                            onChanged: (l) {
                              if (l != null) _localeController.setLang(l);
                            },
                            items: AppLang.values.map((l) => DropdownMenuItem(value: l, child: Text(l.label))).toList(),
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
                          TripsScreen(
                            repository: _tripsRepo,
                            localeController: _localeController,
                            onExploreTripCorridor: (trip) {
                              setState(() {
                                _activeTrip = trip;
                                _tabIndex = 1;
                              });
                            },
                          ),
                          CorridorSearchScreen(
                            corridorRepository: _corridorRepo,
                            cartRepository: _cartRepo,
                            localeController: _localeController,
                            activeTrip: _activeTrip,
                            onAddedToCart: () => setState(() {
                              _cartRefreshTick++;
                              _tabIndex = 2;
                            }),
                          ),
                          CartBookingScreen(
                            repository: _cartRepo,
                            localeController: _localeController,
                            activeTripId: _activeTrip?.id,
                            refreshTick: _cartRefreshTick,
                            onCheckedOut: () => setState(() {
                              _bookingsRefreshTick++;
                              _tabIndex = 3;
                            }),
                          ),
                          BookingsHandoverScreen(
                            repository: _bookingsRepo,
                            localeController: _localeController,
                            trustOpsRepository: _trustOpsRepo,
                            refreshTick: _bookingsRefreshTick,
                          ),
                        ],
                      ),
                      bottomNavigationBar: NavigationBar(
                        selectedIndex: _tabIndex,
                        onDestinationSelected: (idx) => setState(() {
                          if (idx == 2) _cartRefreshTick++;
                          if (idx == 3) _bookingsRefreshTick++;
                          _tabIndex = idx;
                        }),
                        destinations: [
                          NavigationDestination(icon: const Icon(Icons.route), label: t('tab_trips')),
                          NavigationDestination(icon: const Icon(Icons.storefront), label: t('tab_corridor')),
                          NavigationDestination(icon: const Icon(Icons.shopping_cart), label: t('tab_cart')),
                          NavigationDestination(icon: const Icon(Icons.qr_code_2), label: t('tab_bookings')),
                        ],
                      ),
                    ),
        );
      },
    );
  }
}
