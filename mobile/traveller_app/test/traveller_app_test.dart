import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:traveller_app/core/api_client.dart';
import 'package:traveller_app/core/app_config.dart';
import 'package:traveller_app/core/crash_reporter.dart';
import 'package:traveller_app/core/token_storage.dart';
import 'package:traveller_app/features/trust_ops/privacy_account_screen.dart';
import 'package:traveller_app/features/bookings_handover/bookings_handover_screen.dart';
import 'package:traveller_app/features/bookings_handover/bookings_repository.dart';
import 'package:traveller_app/features/cart_booking/cart_repository.dart';
import 'package:traveller_app/features/corridor_search/corridor_repository.dart';
import 'package:traveller_app/features/corridor_search/corridor_search_screen.dart';
import 'package:traveller_app/features/trust_ops/assistant_screen.dart';
import 'package:traveller_app/features/trips/trips_repository.dart';
import 'package:traveller_app/features/trips/trips_screen.dart';
import 'package:traveller_app/features/trust_ops/notifications_screen.dart';
import 'package:traveller_app/features/trust_ops/order_chat_screen.dart';
import 'package:traveller_app/features/trust_ops/support_screen.dart';
import 'package:traveller_app/features/trust_ops/trust_ops_repository.dart';
import 'package:traveller_app/l10n/app_strings.dart';
import 'package:traveller_app/main.dart';

typedef DioHandler = Future<ResponseBody> Function(RequestOptions options);

class MockDioAdapter implements HttpClientAdapter {
  MockDioAdapter(this.handler);

  final DioHandler handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    return handler(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody jsonResponse(Map<String, dynamic> body, [int statusCode = 200]) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: ['application/json; charset=utf-8'],
    },
  );
}

void main() {
  group('TravellerApiClient Dio JWT & Refresh Interceptor', () {
    test('automatically refreshes expired JWT on 401 and retries original request', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'expired-t', refreshToken: 'rt-1'));
      var tripCalls = 0;

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/trips/mine') {
          tripCalls++;
          if (tripCalls == 1) {
            return jsonResponse({'success': false, 'message': 'Expired'}, 401);
          }
          expect(opts.headers['Authorization'], 'Bearer fresh-t');
          return jsonResponse({'success': true, 'data': {'trips': []}});
        }
        if (opts.path == '/auth/refresh') {
          return jsonResponse({
            'success': true,
            'data': {'token': 'fresh-t', 'refreshToken': 'rt-2'},
          });
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );
      final res = await api.getJson('/trips/mine');
      expect(res['success'], isTrue);
      expect(tripCalls, 2);
      expect((await storage.readTokens())?.accessToken, 'fresh-t');
    });

    test('CorridorRepository parses route provider, detour minutes, ETA, and PickupSlots', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt'));
      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/trips/trip-1/corridor-produce') {
          return jsonResponse({
            'success': true,
            'data': {
              'route': {'provider': 'mock', 'isSimulation': true},
              'produce': [
                {
                  'id': 'prod-1',
                  'crop': 'Mango',
                  'unit': 'KG',
                  'expectedPrice': 95,
                  'availableNowQty': 80,
                  'minOrderQty': 2,
                  'location': 'Channapatna NH-275',
                  'pickupPointName': 'Channapatna Layby',
                  'supplierName': 'Channapatna Orchards',
                  'supplierVerified': true,
                  'distanceKm': 0.8,
                  'detourMinutes': 3.5,
                  'pickupEtaMinutesFromStart': 42,
                  'pickupSlots': [
                    {
                      'id': 'slot-1',
                      'slotStart': '2026-12-10T07:00:00.000Z',
                      'slotEnd': '2026-12-10T10:00:00.000Z',
                      'remainingCapacity': 4,
                    }
                  ],
                }
              ],
            },
          });
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );
      final repo = CorridorRepository(apiClient: api);
      final res = await repo.searchAlongTrip(tripId: 'trip-1', verifiedOnly: true);
      expect(res.produce.length, 1);
      expect(res.produce.first.detourMinutes, 3.5);
      expect(res.produce.first.pickupEtaMinutesFromStart, 42);
      expect(res.produce.first.pickupSlots.first.remainingCapacity, 4);
    });

    test('AppLocaleController switches EN -> HI -> KN', () {
      final ctrl = AppLocaleController();
      expect(ctrl.t('tab_trips'), 'Trips');
      ctrl.setLang(AppLang.hi);
      expect(ctrl.t('tab_trips'), 'यात्राएं');
      ctrl.setLang(AppLang.kn);
      expect(ctrl.t('tab_trips'), 'ಪ್ರಯಾಣಗಳು');
    });
  });

  group('TravellerConnectApp Widget Flows', () {
    testWidgets('OTP sign-in -> Create NH275 Trip -> Corridor -> Cart Reserve & Checkout -> OTP/QR Handover Pass', (tester) async {
      final storage = MemoryTokenStorage();
      final cartItems = <Map<String, dynamic>>[];
      DateTime? reservedExpiry;
      final orders = <Map<String, dynamic>>[];

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/auth/otp/request') {
          return jsonResponse({'success': true, 'data': {'devOtp': '654321'}});
        }
        if (opts.path == '/auth/otp/verify') {
          return jsonResponse({
            'success': true,
            'data': {
              'token': 'trav-jwt',
              'refreshToken': 'trav-rt',
              'user': {'id': 'u-trav', 'name': 'Ananya Traveller', 'role': 'TRAVELLER'},
            },
          });
        }
        if (opts.path == '/trips/mine') {
          return jsonResponse({'success': true, 'data': {'trips': []}});
        }
        if (opts.path == '/trips' && opts.method == 'POST') {
          return jsonResponse({
            'success': true,
            'data': {
              'trip': {
                'id': 'trip-nh275',
                'originName': 'Bengaluru Majestic',
                'originLat': 12.9716,
                'originLng': 77.5946,
                'destinationName': 'Mysuru Palace',
                'destinationLat': 12.2958,
                'destinationLng': 76.6394,
                'departureTime': '2026-12-10T06:00:00.000Z',
                'vehicleType': 'SUV',
                'corridorRadiusKm': 10,
                'routeDistanceMeters': 145000,
                'routeDurationSeconds': 9000,
                'status': 'PLANNED',
              }
            },
          }, 201);
        }
        if (opts.path == '/trips/trip-nh275/corridor-produce') {
          return jsonResponse({
            'success': true,
            'data': {
              'route': {'provider': 'mock', 'isSimulation': true},
              'produce': [
                {
                  'id': 'prod-mango',
                  'crop': 'Mango',
                  'unit': 'KG',
                  'expectedPrice': 95,
                  'availableNowQty': 50,
                  'minOrderQty': 2,
                  'location': 'Channapatna',
                  'pickupPointName': 'Channapatna Layby',
                  'supplierName': 'Orchards',
                  'supplierVerified': true,
                  'distanceKm': 0.5,
                  'detourMinutes': 3.0,
                  'pickupEtaMinutesFromStart': 40,
                  'pickupSlots': [
                    {
                      'id': 'slot-m1',
                      'slotStart': '2026-12-10T07:00:00.000Z',
                      'slotEnd': '2026-12-10T10:00:00.000Z',
                      'remainingCapacity': 5,
                    }
                  ],
                }
              ],
            },
          });
        }
        if (opts.path == '/cart/items' && opts.method == 'POST') {
          cartItems.add({
            'id': 'ci-1',
            'produceId': 'prod-mango',
            'quantity': 2,
            'unitPrice': 95,
            'availableNowQty': 50,
            'lineTotalPaise': 19000,
            'pickupSlotId': 'slot-m1',
            'produce': {'crop': 'Mango', 'unit': 'KG', 'pickupPointName': 'Channapatna Layby'},
          });
          return jsonResponse({'success': true, 'data': {'item': cartItems.last}}, 201);
        }
        if (opts.path == '/cart' && opts.method == 'GET') {
          return jsonResponse({
            'success': true,
            'data': {
              'items': cartItems,
              'activeReservations': reservedExpiry != null ? [{'id': 'res-1'}] : [],
              'totalAmountPaise': cartItems.fold<int>(0, (s, e) => s + (e['lineTotalPaise'] as int)),
              'expiresAt': reservedExpiry?.toIso8601String(),
            },
          });
        }
        if (opts.path == '/cart/reserve') {
          reservedExpiry = DateTime.now().add(const Duration(minutes: 15));
          return jsonResponse({
            'success': true,
            'data': {'expiresAt': reservedExpiry!.toIso8601String()},
          }, 201);
        }
        if (opts.path == '/bookings/checkout') {
          cartItems.clear();
          reservedExpiry = null;
          orders.add({
            'id': 'ord-p3-1',
            'agreedQuantity': 2,
            'agreedPrice': 95,
            'status': 'READY_FOR_PICKUP',
            'fulfillmentMode': 'ROUTE_PICKUP',
            'produce': {'crop': 'Mango', 'unit': 'KG', 'pickupPointName': 'Channapatna Layby'},
            'supplier': {'name': 'Orchards'},
          });
          return jsonResponse({'success': true, 'data': {'orders': orders}}, 201);
        }
        if (opts.path == '/orders/mine') {
          return jsonResponse({'success': true, 'data': {'orders': orders}});
        }
        if (opts.path == '/orders/ord-p3-1/handover') {
          return jsonResponse({
            'success': true,
            'data': {
              'handover': {
                'orderId': 'ord-p3-1',
                'status': 'READY_FOR_PICKUP',
                'otp': '847291',
                'qrToken': 'fc:handover:ord-p3-1:mocktoken',
                'pickupPointName': 'Channapatna Layby',
              }
            },
          });
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );

      await tester.pumpWidget(TravellerConnectApp(apiClient: api, tokenStorage: storage));
      await tester.pumpAndSettle();

      // OTP Sign-In
      await tester.tap(find.byKey(const Key('trav_send_otp_btn')));
      await tester.pumpAndSettle();
      expect(find.text('Sandbox Dev OTP: 654321'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('trav_otp_input')), '654321');
      await tester.tap(find.byKey(const Key('trav_verify_otp_btn')));
      await tester.pumpAndSettle();

      // Plan & Create NH275 Trip
      await tester.tap(find.byKey(const Key('create_trip_btn')));
      await tester.pumpAndSettle();

      // Corridor search shows detour & ETA
      expect(find.text('Mango'), findsOneWidget);
      expect(find.text('~3.0 min detour'), findsOneWidget);
      expect(find.text('ETA +40m'), findsOneWidget);

      // Scroll Add to Cart into view above NavigationBar and tap
      await tester.ensureVisible(find.byKey(const Key('add_cart_Mango')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('add_cart_Mango')));
      await tester.pumpAndSettle();

      // Reserve Stock (15m Lock) + verify simulation notice + countdown
      expect(find.textContaining('SIMULATION MODE'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const Key('reserve_cart_btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('reserve_cart_btn')));
      await tester.pumpAndSettle();
      expect(find.text('Atomic Stock Reservation Active'), findsOneWidget);

      // Checkout Booking -> Bookings tab shows order & OTP/QR Handover Pass
      await tester.ensureVisible(find.byKey(const Key('checkout_btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('checkout_btn')));
      await tester.pumpAndSettle();
      expect(find.text('READY_FOR_PICKUP'), findsOneWidget);

      await tester.ensureVisible(find.byKey(const Key('show_pass_ord-p3-1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('show_pass_ord-p3-1')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byType(QrImageView));
      await tester.pumpAndSettle();
      expect(find.text('OTP: 847291'), findsOneWidget);
      expect(find.byType(QrImageView), findsOneWidget);
    });

    testWidgets('BookingsHandoverScreen displays payment refund breakdown, policy fee, and GST credit note', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt'));
      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/orders/mine') {
          return jsonResponse({
            'success': true,
            'data': {
              'orders': [
                {
                  'id': 'ord-ref-1',
                  'agreedQuantity': 10,
                  'agreedPrice': 100,
                  'status': 'CANCELLED',
                  'fulfillmentMode': 'ROUTE_PICKUP',
                  'produce': {'crop': 'Tomato', 'unit': 'KG'},
                  'supplier': {'name': 'Ramanagara Farm'},
                },
              ],
            },
          });
        }
        if (opts.path == '/payments/config') {
          return jsonResponse({
            'success': true,
            'data': {
              'mode': 'SIMULATED',
              'disclosure': 'SIMULATED PAYMENTS: No real funds moved.',
            },
          });
        }
        if (opts.path == '/orders/ord-ref-1/payment') {
          return jsonResponse({
            'success': true,
            'data': {
              'payment': {
                'id': 'pmt-1',
                'status': 'REFUNDED',
                'amount': 100000,
                'refundedAmountPaise': 90000,
                'refunds': [
                  {
                    'id': 'rf-1',
                    'amountPaise': 90000,
                    'cancellationFeePaise': 10000,
                    'reason': 'TRAVELLER_LATE_CANCEL',
                    'status': 'PROCESSED',
                  }
                ],
              }
            },
          });
        }
        if (opts.path == '/invoices/mine') {
          return jsonResponse({
            'success': true,
            'data': {
              'invoices': [
                {
                  'id': 'inv-cn-1',
                  'invoiceNumber': 'FC-2026-27-000009',
                  'invoiceType': 'CREDIT_NOTE',
                  'grandTotalPaise': 90000,
                }
              ],
            },
          });
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );
      final repo = BookingsRepository(apiClient: api);
      final localeCtrl = AppLocaleController();

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BookingsHandoverScreen(repository: repo, localeController: localeCtrl),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('SIMULATED'), findsOneWidget);
      expect(find.textContaining('Refund PROCESSED: ₹900.00 (TRAVELLER_LATE_CANCEL) · Fee ₹100.00'), findsOneWidget);
      expect(find.text('FC-2026-27-000009'), findsOneWidget);
    });
  });

  group('Phase 5: Order Chat, Notifications & Disputes', () {
    testWidgets('OrderChatScreen hides PII, triggers masked call, and SupportScreen submits ticket', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt-traveller'));

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/orders/ord-t5/chat') {
          return jsonResponse({
            'success': true,
            'data': {
              'room': {'status': 'ACTIVE'},
              'messages': [],
            },
          });
        }
        if (opts.path == '/orders/ord-t5/chat/messages') {
          return jsonResponse({
            'success': true,
            'data': {
              'redacted': true,
              'message': {
                'id': 'tm-1',
                'senderId': 'trav-1',
                'body': 'Reach me at [contact hidden for privacy]',
                'originalRedacted': true,
                'createdAt': '2026-12-07T11:00:00Z',
                'sender': {'name': 'Demo Traveller', 'role': 'TRAVELLER'},
              },
            },
          }, 201);
        }
        if (opts.path == '/orders/ord-t5/masked-call') {
          return jsonResponse({
            'success': true,
            'data': {
              'call': {
                'sessionId': 'c-t1',
                'virtualNumber': '+91-80-4092-5678',
                'provider': 'mock',
                'disclaimer': 'Numbers remain masked.',
              },
            },
          }, 201);
        }
        if (opts.path == '/notifications/mine') {
          return jsonResponse({
            'success': true,
            'data': {
              'unreadCount': 1,
              'notifications': [
                {
                  'id': 'tn-1',
                  'title': 'Produce Ready for Pickup',
                  'body': 'Crates ready at Channapatna layby',
                  'channel': 'IN_APP',
                  'status': 'DELIVERED',
                  'readAt': null,
                }
              ],
            },
          });
        }
        if (opts.path == '/notifications/preferences') {
          return jsonResponse({
            'success': true,
            'data': {
              'preferences': {
                'pushEnabled': true,
                'smsEnabled': true,
                'whatsappEnabled': true,
                'emailEnabled': true,
              },
            },
          });
        }
        if (opts.path == '/disputes/mine') {
          return jsonResponse({'success': true, 'data': {'disputes': []}});
        }
        if (opts.path == '/support/tickets/mine') {
          return jsonResponse({'success': true, 'data': {'tickets': []}});
        }
        if (opts.path == '/support/tickets' && opts.method == 'POST') {
          return jsonResponse({
            'success': true,
            'data': {
              'ticket': {
                'id': 'tt-1',
                'ticketCode': 'SUP-2026-00010',
                'subject': 'Layby gate locked',
                'category': 'ORDER_ISSUE',
                'priority': 'MEDIUM',
                'status': 'OPEN',
              },
            },
          }, 201);
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );
      final repo = TravellerTrustOpsRepository(apiClient: api);

      await tester.pumpWidget(
        MaterialApp(
          home: OrderChatScreen(orderId: 'ord-t5', cropName: 'Mango', repository: repo),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('chat_message_input')), 'Call 9988776655');
      await tester.tap(find.byKey(const Key('chat_send_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('[contact hidden for privacy]'), findsOneWidget);

      await tester.tap(find.byKey(const Key('masked_call_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('+91-80-4092-5678'), findsOneWidget);

      await tester.pumpWidget(MaterialApp(home: NotificationsScreen(repository: repo)));
      await tester.pumpAndSettle();
      expect(find.text('Produce Ready for Pickup'), findsOneWidget);

      await tester.pumpWidget(MaterialApp(home: SupportScreen(repository: repo)));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('support_subject_input')), 'Layby gate locked');
      await tester.enterText(find.byKey(const Key('support_body_input')), 'Reached stall 2, gate closed.');
      await tester.tap(find.byKey(const Key('support_submit_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('SUP-2026-00010 submitted'), findsOneWidget);
    });
  });

  group('Phase 6: Store Readiness, CrashReporter & DPDP Privacy Controls', () {
    test('AppConfig exposes env defaults & CrashReporter records breadcrumbs', () {
      expect(AppConfig.consentVersion, 'dpdp-2026-v1');
      expect(AppConfig.apiBaseUrl, isNotEmpty);

      CrashReporter.recentCrashBreadcrumbs.clear();
      var captured = false;
      CrashReporter.install(onRecord: (src, err, _) {
        if (src == 'flutter_error' && err.toString().contains('SyntheticTravellerCrash')) {
          captured = true;
        }
      });
      FlutterError.onError?.call(FlutterErrorDetails(exception: StateError('SyntheticTravellerCrash')));
      expect(captured, isTrue);
      expect(CrashReporter.recentCrashBreadcrumbs, isNotEmpty);
    });

    testWidgets('PrivacyAccountScreen exports JSON, displays 409 block, and deletes on DELETE', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt-t-p6', refreshToken: 'rt-t-p6'));
      var deleteAttempt = 0;
      var accountDeletedCallbackCalled = false;

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/legal/privacy-policy') {
          return jsonResponse({
            'success': true,
            'data': {
              'version': 'dpdp-2026-v1',
              'retentionPolicy': 'PII erased immediately; statutory GST records retained.',
            },
          });
        }
        if (opts.path == '/users/me/data-export') {
          return jsonResponse({
            'success': true,
            'data': {
              'user': {'name': 'Asha Traveller', 'role': 'TRAVELLER'},
            },
          });
        }
        if (opts.path == '/users/me/delete-account' && opts.method == 'POST') {
          deleteAttempt++;
          if (deleteAttempt == 1) {
            return jsonResponse({
              'success': false,
              'code': 'ACCOUNT_DELETION_BLOCKED',
              'message': 'Complete active reservation before deleting account.',
            }, 409);
          }
          return jsonResponse({'success': true, 'data': {'status': 'COMPLETED'}});
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: PrivacyAccountScreen(
            apiClient: api,
            onAccountDeleted: () async {
              accountDeletedCallbackCalled = true;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('DPDP Privacy Policy (dpdp-2026-v1)'), findsOneWidget);

      await tester.tap(find.byKey(const Key('export_my_data_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Asha Traveller'), findsOneWidget);

      // Attempt 1 -> 409 blocked
      await tester.tap(find.byKey(const Key('delete_account_open_btn')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('delete_confirm_input')), 'DELETE');
      await tester.tap(find.byKey(const Key('confirm_delete_account_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Complete active reservation'), findsOneWidget);
      expect(accountDeletedCallbackCalled, isFalse);

      // Attempt 2 -> 200 completed & callback invoked
      await tester.tap(find.byKey(const Key('delete_account_open_btn')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('delete_confirm_input')), 'DELETE');
      await tester.tap(find.byKey(const Key('confirm_delete_account_btn')));
      await tester.pumpAndSettle();
      expect(accountDeletedCallbackCalled, isTrue);
    });
  });

  group('Phase 7: Corridor Composite Ranking & Grounded Assistant', () {
    testWidgets('CorridorSearchScreen shows composite rankingScore, tags & passes sortBy + AssistantScreen responds grounded', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt-t-p7', refreshToken: 'rt-t-p7'));
      String? lastSortBy;

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/geo/corridor-search' && opts.method == 'POST') {
          lastSortBy = (opts.data as Map<String, dynamic>?)?['sortBy']?.toString();
          return jsonResponse({
            'success': true,
            'data': {
              'route': {'provider': 'mock', 'isSimulation': true},
              'produce': [
                {
                  'id': 'prod-r1',
                  'crop': 'Tomato',
                  'unit': 'KG',
                  'expectedPrice': 26,
                  'availableNowQty': 35,
                  'minOrderQty': 2,
                  'location': 'Channapatna NH275',
                  'supplierName': 'Verified Farmer',
                  'supplierVerified': true,
                  'distanceKm': 1.8,
                  'detourMinutes': 4,
                  'pickupEtaMinutesFromStart': 22,
                  'rankingScore': 93.5,
                  'explanationTags': ['Verified KYC', 'Fresh Harvest'],
                  'pickupSlots': [],
                },
              ],
            },
          });
        }
        if (opts.path == '/ai/assistant/chat' && opts.method == 'POST') {
          return jsonResponse({
            'success': true,
            'data': {
              'conversationId': 'conv-t7',
              'mode': 'FALLBACK_SIMULATION',
              'message': {
                'id': 'm-t7',
                'content': 'Your active order #11223344 (Tomato 5kg) is CONFIRMED.',
              },
            },
          });
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CorridorSearchScreen(
              corridorRepository: CorridorRepository(apiClient: api),
              cartRepository: CartRepository(apiClient: api),
              localeController: AppLocaleController(),
              onAddedToCart: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(lastSortBy, 'recommended');
      expect(find.text('Score 93.5/100'), findsOneWidget);
      expect(find.text('Fresh Harvest'), findsOneWidget);

      await tester.tap(find.byKey(const Key('corridor_sort_dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Price Low to High').last);
      await tester.pumpAndSettle();
      expect(lastSortBy, 'price_asc');

      // Now verify Grounded Assistant screen
      await tester.pumpWidget(MaterialApp(home: AssistantScreen(apiClient: api)));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('assistant_input')), 'My active orders');
      await tester.tap(find.byKey(const Key('assistant_send_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('#11223344'), findsOneWidget);
      expect(find.text('GROUNDED DB FALLBACK'), findsOneWidget);
    });
  });

  group('Phase 8: Multi-Corridor Picker on TripsScreen', () {
    testWidgets('TripsScreen loads /corridors dropdown and updates origin/destination on selection', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt'));
      String? postedDest;

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/trips/mine') {
          return jsonResponse({'success': true, 'data': {'trips': []}});
        }
        if (opts.path == '/corridors') {
          return jsonResponse({
            'success': true,
            'data': {
              'corridors': [
                {
                  'code': 'BLR_MYS_NH275',
                  'name': 'Bengaluru-Mysuru NH275',
                  'cityOrigin': 'Bengaluru',
                  'cityDestination': 'Mysuru',
                  'centerLat': 12.6518,
                  'centerLng': 77.2066,
                  'corridorRadiusKm': 15,
                  'activeProduceCount': 4,
                },
                {
                  'code': 'BLR_TMK_NH48',
                  'name': 'Bengaluru-Tumakuru NH48',
                  'cityOrigin': 'Bengaluru',
                  'cityDestination': 'Tumakuru',
                  'centerLat': 13.1547,
                  'centerLng': 77.356,
                  'corridorRadiusKm': 45,
                  'activeProduceCount': 2,
                },
              ],
            },
          });
        }
        if (opts.path == '/trips' && opts.method == 'POST') {
          final body = opts.data as Map<String, dynamic>;
          postedDest = body['destinationName']?.toString();
          return jsonResponse({
            'success': true,
            'data': {
              'trip': {
                'id': 'tr-nh48',
                'originName': body['originName'],
                'destinationName': body['destinationName'],
                'originLat': body['originLat'],
                'originLng': body['originLng'],
                'destinationLat': body['destinationLat'],
                'destinationLng': body['destinationLng'],
                'vehicleType': body['vehicleType'],
                'corridorRadiusKm': body['corridorRadiusKm'],
                'status': 'PLANNED',
              },
            },
          }, 201);
        }
        return jsonResponse({}, 404);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: TripsScreen(
              repository: TripsRepository(apiClient: api),
              localeController: AppLocaleController(),
              onExploreTripCorridor: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('corridor_picker_dropdown')), findsOneWidget);
      await tester.tap(find.byKey(const Key('corridor_picker_dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('BLR_TMK_NH48: Bengaluru → Tumakuru').last);
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('create_trip_btn')));
      await tester.pumpAndSettle();
      expect(postedDest, 'Tumakuru');
    });
  });

  group('Production Resilience: Refresh Deduplication & Offline Pickup Pass Cache', () {
    test('deduplicates concurrent 401 refresh calls so rotating tokens refresh once', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'expired-t', refreshToken: 'rt-1'));
      int refreshCalls = 0;

      final adapter = MockDioAdapter((opts) async {
        if (opts.path == '/auth/refresh') {
          refreshCalls += 1;
          await Future<void>.delayed(const Duration(milliseconds: 20));
          return jsonResponse({
            'success': true,
            'data': {'token': 'fresh-t', 'refreshToken': 'rt-2'},
          }, 200);
        }
        if (opts.headers['Authorization'] == 'Bearer expired-t') {
          return jsonResponse({'message': 'Expired'}, 401);
        }
        return jsonResponse({'success': true, 'data': {'ok': true}}, 200);
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );

      await Future.wait([
        api.getJson('/orders/mine'),
        api.getJson('/trips/mine'),
        api.getJson('/invoices/mine'),
      ]);
      expect(refreshCalls, 1);
    });

    testWidgets(
      'BookingsHandoverScreen displays offline cached bookings & Pickup OTP/QR on signal drop',
      timeout: const Timeout(Duration(seconds: 30)),
      (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const TravellerTokens(accessToken: 'jwt'));
      await storage.writeCache(
        'cached_traveller_bookings',
        jsonEncode([
          {
            'id': 'ord-cache-trav-1',
            'status': 'READY_FOR_PICKUP',
            'fulfillmentMode': 'ROUTE_PICKUP',
            'agreedQuantity': 4,
            'agreedPrice': 60,
            'supplier': {'name': 'Ramesh'},
            'produce': {'crop': 'Mango', 'unit': 'KG', 'pickupPointName': 'Channapatna Gate'},
          },
        ]),
      );
      await storage.writeCache(
        'cached_handover_ord-cache-trav-1',
        jsonEncode({
          'orderId': 'ord-cache-trav-1',
          'status': 'READY_FOR_PICKUP',
          'otp': '839201',
          'qrToken': 'fc:handover:ord-cache-trav-1:offline',
          'otpExpiresAt': '2026-12-10T10:00:00Z',
        }),
      );

      final adapter = MockDioAdapter((opts) async {
        throw DioException(
          requestOptions: opts,
          type: DioExceptionType.connectionError,
          error: const SocketException('No signal on NH275'),
        );
      });

      final api = TravellerApiClient(
        baseUrl: 'http://localhost:3001/api',
        tokenStorage: storage,
        httpClientAdapter: adapter,
      );
      final repo = BookingsRepository(apiClient: api);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BookingsHandoverScreen(repository: repo, localeController: AppLocaleController()),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Offline Cached Mode'), findsOneWidget);
      expect(find.textContaining('839201'), findsOneWidget);
    },
    );
  });
}
