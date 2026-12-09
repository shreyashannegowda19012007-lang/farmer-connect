import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:farmer_app/core/api_client.dart';
import 'package:farmer_app/core/app_config.dart';
import 'package:farmer_app/core/crash_reporter.dart';
import 'package:farmer_app/core/token_storage.dart';
import 'package:farmer_app/features/ai/ai_insights_screen.dart';
import 'package:farmer_app/features/trust_ops/privacy_account_screen.dart';
import 'package:farmer_app/features/earnings/earnings_repository.dart';
import 'package:farmer_app/features/earnings/earnings_screen.dart';
import 'package:farmer_app/features/listings/listings_repository.dart';
import 'package:farmer_app/features/onboarding/onboarding_repository.dart';
import 'package:farmer_app/features/onboarding/onboarding_screen.dart';
import 'package:farmer_app/features/orders/order_models.dart';
import 'package:farmer_app/features/orders/orders_repository.dart';
import 'package:farmer_app/features/orders/orders_screen.dart';
import 'package:farmer_app/features/trust_ops/notifications_screen.dart';
import 'package:farmer_app/features/trust_ops/order_chat_screen.dart';
import 'package:farmer_app/features/trust_ops/support_screen.dart';
import 'package:farmer_app/features/trust_ops/trust_ops_repository.dart';
import 'package:farmer_app/l10n/app_strings.dart';
import 'package:farmer_app/main.dart';

void main() {
  group('ApiClient & Token Refresh', () {
    test('refreshes expired access token on 401 and retries original GET', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'expired-jwt', refreshToken: 'refresh-1'));
      var produceCalls = 0;

      final client = MockClient((req) async {
        if (req.url.path == '/api/produce/mine') {
          produceCalls++;
          if (produceCalls == 1) {
            return http.Response(jsonEncode({'success': false, 'message': 'Expired'}), 401);
          }
          expect(req.headers['Authorization'], 'Bearer new-jwt');
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {'produce': []},
            }),
            200,
          );
        }
        if (req.url.path == '/api/auth/refresh') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {'token': 'new-jwt', 'refreshToken': 'refresh-2'},
            }),
            200,
          );
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = ListingsRepository(apiClient: api);
      final items = await repo.fetchMyListings();

      expect(items, isEmpty);
      expect(produceCalls, 2);
      final updatedTokens = await storage.readTokens();
      expect(updatedTokens?.accessToken, 'new-jwt');
      expect(updatedTokens?.refreshToken, 'refresh-2');
    });
  });

  group('Domain Repositories & Translations', () {
    test('OrdersRepository progression & EarningsRepository simulated totals', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'valid-jwt'));
      String? patchedStatus;

      final client = MockClient((req) async {
        if (req.url.path == '/api/orders/mine') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'orders': [
                  {
                    'id': 'ord-1',
                    'agreedQuantity': 10,
                    'agreedPrice': 50,
                    'status': 'DELIVERED',
                    'buyer': {'name': 'FreshMart', 'location': 'Bengaluru'},
                    'produce': {'crop': 'Tomato', 'unit': 'CRATE'},
                  },
                  {
                    'id': 'ord-2',
                    'agreedQuantity': 5,
                    'agreedPrice': 100,
                    'status': 'PENDING',
                    'buyer': {'name': 'Metro', 'location': 'Mysuru'},
                    'produce': {'crop': 'Onion', 'unit': 'KG'},
                  },
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/orders/ord-2/status') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          patchedStatus = body['status']?.toString();
          return http.Response(jsonEncode({'success': true}), 200);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final ordersRepo = OrdersRepository(apiClient: api);
      final earningsRepo = EarningsRepository(ordersRepository: ordersRepo);

      final orders = await ordersRepo.fetchMyOrders();
      expect(orders.length, 2);
      expect(orders[0].nextSupplierStatus, isNull);
      expect(orders[1].nextSupplierStatus, 'CONFIRMED');

      await ordersRepo.advanceStatus('ord-2', 'CONFIRMED');
      expect(patchedStatus, 'CONFIRMED');

      final summary = await earningsRepo.computeSimulatedSummary();
      expect(summary.totalOrders, 2);
      expect(summary.deliveredOrders, 1);
      expect(summary.grossOrderValueInr, 1000);
      expect(summary.deliveredValueInr, 500);

      expect(const FarmerOrderModel(
        id: 'x',
        crop: 'Tomato',
        unit: 'KG',
        agreedQuantity: 1,
        agreedPrice: 1,
        status: 'PICKUP',
        buyerName: 'B',
      ).nextSupplierStatus, 'IN_TRANSIT');
    });

    test('Multilingual AppLocaleController switches EN -> HI -> KN', () {
      final ctrl = AppLocaleController();
      expect(ctrl.t('tab_listings'), 'Listings');
      ctrl.setLang(AppLang.hi);
      expect(ctrl.t('tab_listings'), 'उपज');
      ctrl.setLang(AppLang.kn);
      expect(ctrl.t('tab_listings'), 'ಬೆಳೆಗಳು');
    });
  });

  group('FarmerConnectApp Widget Flows', () {
    testWidgets('OTP login flow, rich listing creation, language switch, and simulated earnings tab', (tester) async {
      final storage = MemoryTokenStorage();
      final listingsStore = <Map<String, dynamic>>[
        {
          'id': 'p-1',
          'crop': 'Banana',
          'quantity': 40,
          'unit': 'CRATE',
          'listingTier': 'RETAIL_SMALL',
          'minOrderQty': 2,
          'harvestDate': '2026-12-20T00:00:00Z',
          'location': 'Mandya',
          'qualityGrade': 'Grade A',
          'expectedPrice': 450,
          'status': 'AVAILABLE',
        }
      ];

      final client = MockClient((req) async {
        if (req.url.path == '/api/auth/otp/request') {
          return http.Response(
            jsonEncode({'success': true, 'data': {'phone': '+919876543210', 'devOtp': '123456'}}),
            200,
          );
        }
        if (req.url.path == '/api/auth/otp/verify') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'token': 'jwt-farmer',
                'refreshToken': 'rt-farmer',
                'user': {
                  'id': 'u-1',
                  'name': 'Ramesh Farmer',
                  'role': 'FARMER',
                  'phone': '+919876543210',
                  'verificationStatus': 'VERIFIED',
                },
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/produce/mine') {
          return http.Response(jsonEncode({'success': true, 'data': {'produce': listingsStore}}), 200);
        }
        if (req.url.path == '/api/produce' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          listingsStore.add({
            'id': 'p-2',
            'crop': body['crop'],
            'quantity': body['quantity'],
            'unit': body['unit'] ?? 'KG',
            'listingTier': body['listingTier'] ?? 'BOTH',
            'minOrderQty': body['minOrderQty'] ?? 1,
            'harvestDate': body['harvestDate'],
            'location': body['location'],
            'qualityGrade': body['qualityGrade'],
            'expectedPrice': body['expectedPrice'],
            'status': 'AVAILABLE',
          });
          return http.Response(jsonEncode({'success': true, 'data': {'produce': listingsStore.last}}), 201);
        }
        if (req.url.path == '/api/orders/mine') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'orders': [
                  {
                    'id': 'ord-9',
                    'agreedQuantity': 4,
                    'agreedPrice': 450,
                    'status': 'CONFIRMED',
                    'buyer': {'name': 'B2B Buyer', 'location': 'Bengaluru'},
                    'produce': {'crop': 'Banana', 'unit': 'CRATE'},
                  }
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/farmers/me/onboarding') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'onboarding': {
                  'phoneVerified': true,
                  'profileComplete': true,
                  'farmMapped': true,
                  'kycDocumentsUploaded': true,
                  'verificationStatus': 'VERIFIED',
                  'farms': [],
                  'documents': [],
                }
              },
            }),
            200,
          );
        }
        return http.Response('{}', 404);
      });

      final localeCtrl = AppLocaleController();
      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);

      await tester.pumpWidget(
        FarmerConnectApp(
          apiClient: api,
          tokenStorage: storage,
          localeController: localeCtrl,
        ),
      );
      await tester.pumpAndSettle();

      // Starts at Phone OTP sign-in screen
      expect(find.text('Farmer Sign In'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('phone_input')), '+919876543210');
      await tester.tap(find.byKey(const Key('send_otp_btn')));
      await tester.pumpAndSettle();

      expect(find.text('Sandbox Dev OTP: 123456'), findsOneWidget);
      await tester.enterText(find.byKey(const Key('otp_input')), '123456');
      await tester.tap(find.byKey(const Key('verify_otp_btn')));
      await tester.pumpAndSettle();

      // Dashboard shows Banana listing
      expect(find.textContaining('Banana'), findsWidgets);

      // Create new listing via FAB dialog
      await tester.tap(find.byKey(const Key('add_listing_fab')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('create_crop')), 'Cabbage');
      await tester.tap(find.byKey(const Key('submit_listing_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Cabbage'), findsWidgets);

      // Switch to Earnings tab and verify simulation banner
      await tester.tap(find.text('Earnings'));
      await tester.pumpAndSettle();
      expect(find.textContaining('SIMULATION'), findsOneWidget);
      expect(find.textContaining('₹1800'), findsOneWidget);

      // Switch language to Kannada and verify navigation label changes
      localeCtrl.setLang(AppLang.kn);
      await tester.pumpAndSettle();
      expect(find.text('ಸಿಮ್ಯುಲೇಟೆಡ್ ಆದಾಯ'), findsOneWidget);
    });

    testWidgets('OnboardingScreen uploads private KYC bytes and submits', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt'));
      var kycSubmitted = false;
      var uploadCount = 0;

      final client = MockClient.streaming((req, bodyStream) async {
        await bodyStream.drain<void>();
        if (req.url.path == '/api/farmers/me/onboarding') {
          return http.StreamedResponse(
            Stream.value(
              utf8.encode(
                jsonEncode({
                  'success': true,
                  'data': {
                    'onboarding': {
                      'phoneVerified': true,
                      'profileComplete': true,
                      'farmMapped': true,
                      'kycDocumentsUploaded': uploadCount > 0,
                      'verificationStatus': kycSubmitted ? 'PENDING' : 'UNVERIFIED',
                      'farms': [
                        {'id': 'f1', 'name': 'Plot 1', 'address': 'Mandya', 'latitude': 12.5, 'longitude': 76.8}
                      ],
                      'documents': [],
                    }
                  },
                }),
              ),
            ),
            200,
          );
        }
        if (req.url.path == '/api/farmers/me/kyc/documents') {
          uploadCount++;
          return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode({'success': true}))), 201);
        }
        if (req.url.path == '/api/farmers/me/kyc/submit') {
          kycSubmitted = true;
          return http.StreamedResponse(
            Stream.value(utf8.encode(jsonEncode({'success': true, 'data': {'verificationStatus': 'PENDING'}}))),
            200,
          );
        }
        return http.StreamedResponse(Stream.value(utf8.encode('{}')), 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = OnboardingRepository(apiClient: api);
      final localeCtrl = AppLocaleController();

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: OnboardingScreen(
              repository: repo,
              localeController: localeCtrl,
              pickFileBytes: () async => (bytes: [0x89, 0x50, 0x4E, 0x47], filename: 'aadhaar.png'),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final listFinder = find.byType(Scrollable).first;
      await tester.scrollUntilVisible(find.byKey(const Key('upload_kyc_btn')), 300, scrollable: listFinder);
      await tester.tap(find.byKey(const Key('upload_kyc_btn')));
      await tester.pumpAndSettle();
      expect(uploadCount, 1);

      await tester.scrollUntilVisible(find.byKey(const Key('submit_kyc_btn')), 200, scrollable: listFinder);
      await tester.tap(find.byKey(const Key('submit_kyc_btn')));
      await tester.pumpAndSettle();
      expect(kycSubmitted, isTrue);
      await tester.scrollUntilVisible(find.text('KYC: PENDING'), -300, scrollable: listFinder);
      expect(find.text('KYC: PENDING'), findsOneWidget);
    });

    test('ROUTE_PICKUP order supports READY_FOR_PICKUP, OTP handover, and no-show calls', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'valid-jwt'));
      String? handoverOtp;
      bool noShowCalled = false;

      final client = MockClient((req) async {
        if (req.url.path == '/api/orders/mine') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'orders': [
                  {
                    'id': 'ord-route-1',
                    'fulfillmentMode': 'ROUTE_PICKUP',
                    'agreedQuantity': 4,
                    'agreedPrice': 60,
                    'status': 'CONFIRMED',
                    'buyer': {'name': 'Asha Traveller', 'location': 'Bengaluru'},
                    'produce': {'crop': 'Banana', 'unit': 'KG'},
                    'trip': {'originName': 'Bengaluru', 'destinationName': 'Mysuru'},
                  },
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/orders/ord-route-1/handover/confirm') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          handoverOtp = body['otp']?.toString();
          return http.Response(jsonEncode({'success': true, 'data': {'order': {'id': 'ord-route-1', 'status': 'PICKED_UP'}}}), 200);
        }
        if (req.url.path == '/api/orders/ord-route-1/no-show') {
          noShowCalled = true;
          return http.Response(jsonEncode({'success': true, 'data': {'order': {'id': 'ord-route-1', 'status': 'NO_SHOW'}}}), 200);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = OrdersRepository(apiClient: api);
      final orders = await repo.fetchMyOrders();

      expect(orders.first.isRoutePickup, isTrue);
      expect(orders.first.nextSupplierStatus, 'READY_FOR_PICKUP');
      expect(orders.first.canConfirmHandover, isTrue);
      expect(orders.first.tripRouteLabel, 'Bengaluru → Mysuru');

      await repo.confirmHandover('ord-route-1', otp: '123456');
      expect(handoverOtp, '123456');

      await repo.markNoShow('ord-route-1', reason: 'Absent');
      expect(noShowCalled, isTrue);
    });

    testWidgets('EarningsScreen renders scheduled/transferred payouts, GST invoices & payment mode', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'valid-jwt'));
      final client = MockClient((req) async {
        if (req.url.path == '/api/orders/mine') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'orders': [
                {
                  'id': 'ord-p4',
                  'agreedQuantity': 10,
                  'agreedPrice': 100,
                  'status': 'PICKED_UP',
                  'buyer': {'name': 'Traveller'},
                  'produce': {'crop': 'Mango', 'unit': 'KG'},
                },
              ],
            },
          }), 200);
        }
        if (req.url.path == '/api/payments/config') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'provider': 'razorpay',
              'mode': 'TEST_MODE',
              'disclosure': 'RAZORPAY TEST MODE: Connected to Razorpay sandbox',
            },
          }), 200);
        }
        if (req.url.path == '/api/payouts/mine') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'payouts': [
                {
                  'id': 'pay-1',
                  'orderId': 'ord-p4',
                  'grossAmountPaise': 100000,
                  'platformFeePaise': 5000,
                  'gstOnFeePaise': 900,
                  'netPayoutPaise': 94100,
                  'status': 'TRANSFERRED',
                  'providerTransferId': 'trf_mock_123',
                  'order': {'produce': {'crop': 'Mango'}},
                }
              ],
            },
          }), 200);
        }
        if (req.url.path == '/api/invoices/mine') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'invoices': [
                {
                  'id': 'inv-1',
                  'invoiceNumber': 'FC-2026-27-000001',
                  'invoiceType': 'COMMISSION_TAX_INVOICE',
                  'grandTotalPaise': 5900,
                  'totalTaxPaise': 900,
                  'hsnSacCode': '998599',
                }
              ],
            },
          }), 200);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = EarningsRepository(ordersRepository: OrdersRepository(apiClient: api), apiClient: api);
      final localeCtrl = AppLocaleController();

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: EarningsScreen(repository: repo, localeController: localeCtrl),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('TEST_MODE'), findsOneWidget);
      expect(find.textContaining('RAZORPAY TEST MODE'), findsOneWidget);
      expect(find.textContaining('Net ₹941.00'), findsOneWidget);
      expect(find.textContaining('FC-2026-27-000001'), findsOneWidget);
    });
  });

  group('Phase 5: Chat, Masked Call, Notifications & Support UI', () {
    testWidgets('OrderChatScreen renders masked PII banner, sends chat message & initiates masked call', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt-farmer'));

      final client = MockClient((req) async {
        if (req.url.path == '/api/orders/ord-p5/chat') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'room': {'status': 'ACTIVE'},
              'messages': [
                {
                  'id': 'm1',
                  'senderId': 'buyer-1',
                  'body': 'Arriving at layby by 4 PM',
                  'originalRedacted': false,
                  'createdAt': '2026-12-07T10:00:00Z',
                  'sender': {'name': 'Demo Buyer', 'role': 'BUYER'},
                }
              ],
            },
          }), 200);
        }
        if (req.url.path == '/api/orders/ord-p5/chat/messages') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'redacted': true,
              'message': {
                'id': 'm2',
                'senderId': 'farmer-1',
                'body': 'Call me at [contact hidden for privacy]',
                'originalRedacted': true,
                'createdAt': '2026-12-07T10:01:00Z',
                'sender': {'name': 'Demo Farmer', 'role': 'FARMER'},
              },
            },
          }), 201);
        }
        if (req.url.path == '/api/orders/ord-p5/masked-call') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'call': {
                'sessionId': 'call-1',
                'virtualNumber': '+91-80-4092-1234',
                'provider': 'mock',
                'disclaimer': 'Phone numbers remain masked.',
              },
            },
          }), 201);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = TrustOpsRepository(apiClient: api);

      await tester.pumpWidget(
        MaterialApp(
          home: OrderChatScreen(orderId: 'ord-p5', cropName: 'Tomato', repository: repo),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Privacy active'), findsOneWidget);
      expect(find.text('Arriving at layby by 4 PM'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('chat_message_input')), 'Call me at 9876543210');
      await tester.tap(find.byKey(const Key('chat_send_btn')));
      await tester.pumpAndSettle();

      expect(find.textContaining('[contact hidden for privacy]'), findsOneWidget);
      expect(find.textContaining('Contact details automatically masked'), findsOneWidget);

      await tester.tap(find.byKey(const Key('masked_call_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('+91-80-4092-1234'), findsOneWidget);
    });

    testWidgets('NotificationsScreen toggles channels and SupportScreen submits tickets & shows dispute hold', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt-farmer'));

      final client = MockClient((req) async {
        if (req.url.path == '/api/notifications/mine') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'unreadCount': 1,
              'notifications': [
                {
                  'id': 'n1',
                  'title': 'Payout Placed on Hold',
                  'body': 'Held under DSP-2026-00001',
                  'channel': 'IN_APP',
                  'status': 'DELIVERED',
                  'readAt': null,
                }
              ],
            },
          }), 200);
        }
        if (req.url.path == '/api/notifications/preferences') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'preferences': {
                'pushEnabled': true,
                'smsEnabled': true,
                'whatsappEnabled': false,
                'emailEnabled': true,
              },
            },
          }), 200);
        }
        if (req.url.path == '/api/disputes/mine') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'disputes': [
                {
                  'id': 'd1',
                  'disputeCode': 'DSP-2026-00001',
                  'reason': 'QUALITY_MISMATCH',
                  'status': 'OPEN',
                  'description': 'Crate damage check',
                  'order': {'farmerPayout': {'status': 'ON_HOLD'}},
                }
              ],
            },
          }), 200);
        }
        if (req.url.path == '/api/support/tickets/mine') {
          return http.Response(jsonEncode({'success': true, 'data': {'tickets': []}}), 200);
        }
        if (req.url.path == '/api/support/tickets' && req.method == 'POST') {
          return http.Response(jsonEncode({
            'success': true,
            'data': {
              'ticket': {
                'id': 't1',
                'ticketCode': 'SUP-2026-00009',
                'subject': 'Need payout clarification',
                'category': 'ORDER_ISSUE',
                'priority': 'MEDIUM',
                'status': 'OPEN',
              },
            },
          }), 201);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = TrustOpsRepository(apiClient: api);

      await tester.pumpWidget(MaterialApp(home: NotificationsScreen(repository: repo)));
      await tester.pumpAndSettle();
      expect(find.text('Payout Placed on Hold'), findsOneWidget);
      expect(find.text('Push Alerts (FCM)'), findsOneWidget);

      await tester.pumpWidget(MaterialApp(home: SupportScreen(repository: repo)));
      await tester.pumpAndSettle();
      expect(find.textContaining('DSP-2026-00001'), findsOneWidget);
      expect(find.text('Payout: ON_HOLD'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('support_subject_input')), 'Need payout clarification');
      await tester.enterText(find.byKey(const Key('support_body_input')), 'Please check dispute status.');
      await tester.tap(find.byKey(const Key('support_submit_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('SUP-2026-00009 submitted'), findsOneWidget);
    });
  });

  group('Phase 6: Store Readiness, CrashReporter & DPDP Privacy Controls', () {
    test('AppConfig exposes env defaults & CrashReporter records breadcrumbs', () {
      expect(AppConfig.consentVersion, 'dpdp-2026-v1');
      expect(AppConfig.apiBaseUrl, isNotEmpty);

      CrashReporter.recentCrashBreadcrumbs.clear();
      var captured = false;
      CrashReporter.install(onRecord: (src, err, _) {
        if (src == 'flutter_error' && err.toString().contains('SyntheticCrash')) {
          captured = true;
        }
      });
      FlutterError.onError?.call(FlutterErrorDetails(exception: StateError('SyntheticCrash')));
      expect(captured, isTrue);
      expect(CrashReporter.recentCrashBreadcrumbs, isNotEmpty);
    });

    testWidgets('PrivacyAccountScreen exports JSON, displays 409 block, and deletes on DELETE', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt-p6', refreshToken: 'rt-p6'));
      var deleteAttempt = 0;
      var accountDeletedCallbackCalled = false;

      final client = MockClient((req) async {
        if (req.url.path == '/api/legal/privacy-policy') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'version': 'dpdp-2026-v1',
                'retentionPolicy': 'PII erased immediately; statutory GST records retained.',
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/users/me/data-export') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'user': {'name': 'Ramesh Farmer', 'role': 'FARMER'},
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/users/me/delete-account' && req.method == 'POST') {
          deleteAttempt++;
          if (deleteAttempt == 1) {
            return http.Response(
              jsonEncode({
                'success': false,
                'code': 'ACCOUNT_DELETION_BLOCKED',
                'message': 'Complete active order before deleting account.',
              }),
              409,
            );
          }
          return http.Response(
            jsonEncode({'success': true, 'data': {'status': 'COMPLETED'}}),
            200,
          );
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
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
      expect(find.textContaining('Ramesh Farmer'), findsOneWidget);

      // Attempt 1 -> 409 blocked
      await tester.tap(find.byKey(const Key('delete_account_open_btn')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('delete_confirm_input')), 'DELETE');
      await tester.tap(find.byKey(const Key('confirm_delete_account_btn')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Complete active order'), findsOneWidget);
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

  group('Phase 7: AI Price Guidance, Vision Fallback & Recommendations', () {
    testWidgets('AiInsightsScreen shows STATISTICAL MODEL badge for price history, fallback badge for vision & dismisses recommendations', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt-p7', refreshToken: 'rt-p7'));

      final client = MockClient((req) async {
        if (req.url.path == '/api/ai/price-guidance') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'crop': 'Tomato',
                'mode': 'STATISTICAL_MODEL',
                'sampleCount': 60,
                'disclosure': 'Statistical Holt-Linear + WMA model trained on 60 daily observations',
                'metrics': {
                  'recommendation': 'HOLD',
                  'currentPricePaise': 2800,
                  'projected7dPaise': 3050,
                },
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/recommendations/mine') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'recommendations': [
                  {
                    'id': 'rec-f1',
                    'title': 'NH275 Demand Alert: Tomato',
                    'body': 'Expected gap of 120 kg ahead of Saturday peak.',
                  },
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/ai/quality/assess' && req.method == 'POST') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'assessment': {
                  'id': 'qa-1',
                  'predictedGrade': 'A',
                  'freshnessScore': 91,
                  'mode': 'FALLBACK_SIMULATION',
                  'provider': 'sharp-heuristic-v1',
                },
              },
            }),
            201,
          );
        }
        if (req.url.path == '/api/recommendations/rec-f1/dismiss' && req.method == 'POST') {
          return http.Response(jsonEncode({'success': true}), 200);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      await tester.pumpWidget(MaterialApp(home: AiInsightsScreen(apiClient: api)));
      await tester.pumpAndSettle();

      expect(find.text('STATISTICAL MODEL'), findsOneWidget);
      expect(find.textContaining('Recommendation: HOLD'), findsOneWidget);
      expect(find.textContaining('NH275 Demand Alert: Tomato'), findsOneWidget);

      await tester.tap(find.byKey(const Key('run_quality_check_btn')));
      await tester.pumpAndSettle();
      expect(find.text('IMAGE FALLBACK (SIMULATED)'), findsOneWidget);
      expect(find.textContaining('Grade A · Freshness 91/100'), findsOneWidget);

      await tester.tap(find.byKey(const Key('dismiss_reco_rec-f1')));
      await tester.pumpAndSettle();
      expect(find.textContaining('NH275 Demand Alert: Tomato'), findsNothing);
    });
  });

  group('Phase 8: B2B Standing Orders Summary & Partner Logistics Dispatch', () {
    testWidgets('OrdersScreen renders B2B Standing Orders card and dispatches Mock logistics shipment', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt'));
      var dispatched = false;

      final client = MockClient((req) async {
        if (req.url.path == '/api/orders/mine') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'orders': [
                  {
                    'id': 'ord-b2b-p8',
                    'fulfillmentMode': 'B2B_DELIVERY',
                    'agreedQuantity': 120,
                    'agreedPrice': 26.6,
                    'status': 'CONFIRMED',
                    'buyer': {'name': 'Metro Fresh B2B', 'location': 'Bengaluru'},
                    'produce': {'crop': 'Onion', 'unit': 'KG'},
                    'shipment': dispatched
                        ? {
                            'status': 'ASSIGNED',
                            'provider': 'MOCK',
                            'externalTrackingId': 'MOCK-TRK-B2BP8',
                            'etaMinutes': 69,
                          }
                        : null,
                  },
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/b2b/standing-orders/mine') {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'standingOrders': [
                  {
                    'id': 'so-1',
                    'crop': 'Onion',
                    'qualityGrade': 'Grade A',
                    'quantityPerCycle': 120,
                    'cadence': 'WEEKLY',
                    'status': 'ACTIVE',
                    'totalCyclesExecuted': 2,
                    'buyer': {'name': 'Metro Fresh B2B'},
                  },
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path == '/api/orders/ord-b2b-p8/shipment' && req.method == 'POST') {
          dispatched = true;
          return http.Response(jsonEncode({'success': true, 'data': {'shipment': {'id': 'shp-1'}}}), 201);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = OrdersRepository(apiClient: api);
      final localeCtrl = AppLocaleController();

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: OrdersScreen(repository: repo, localeController: localeCtrl),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Incoming B2B Standing Orders (1)'), findsOneWidget);
      expect(find.textContaining('Metro Fresh B2B: 120.0 kg Onion'), findsOneWidget);
      expect(find.byKey(const Key('dispatch_shipment_btn_ord-b2b-p8')), findsOneWidget);

      await tester.tap(find.byKey(const Key('dispatch_shipment_btn_ord-b2b-p8')));
      await tester.pumpAndSettle();
      expect(dispatched, isTrue);
      expect(find.textContaining('Shipment: ASSIGNED · ETA 69m'), findsOneWidget);
    });
  });

  group('Production Resilience: Refresh Deduplication & Offline Orders Cache', () {
    test('deduplicates concurrent 401 refresh calls so rotating tokens are refreshed once', () async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'expired', refreshToken: 'refresh-1'));
      int refreshCalls = 0;

      final client = MockClient((req) async {
        if (req.url.path.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          await Future<void>.delayed(const Duration(milliseconds: 20));
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {'token': 'fresh-jwt', 'refreshToken': 'refresh-2'},
            }),
            200,
          );
        }
        if (req.headers['Authorization'] == 'Bearer expired') {
          return http.Response(jsonEncode({'message': 'Expired'}), 401);
        }
        return http.Response(jsonEncode({'success': true, 'data': {'ok': true}}), 200);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      await Future.wait([
        api.getJson('/orders/mine'),
        api.getJson('/produce/mine'),
        api.getJson('/payouts/mine'),
      ]);
      expect(refreshCalls, 1);
    });

    testWidgets('OrdersScreen renders offline cached orders banner on SocketException', (tester) async {
      final storage = MemoryTokenStorage();
      await storage.writeTokens(const AuthTokens(accessToken: 'jwt'));
      bool offline = false;

      final client = MockClient((req) async {
        if (offline) throw const SocketException('Network down');
        if (req.url.path.endsWith('/orders/mine')) {
          return http.Response(
            jsonEncode({
              'success': true,
              'data': {
                'orders': [
                  {
                    'id': 'ord-cache-1',
                    'status': 'READY_FOR_PICKUP',
                    'fulfillmentMode': 'ROUTE_PICKUP',
                    'agreedQuantity': 5,
                    'agreedPrice': 50,
                    'buyer': {'name': 'Kiran'},
                    'produce': {'crop': 'Tomato', 'unit': 'KG'},
                  },
                ],
              },
            }),
            200,
          );
        }
        if (req.url.path.endsWith('/b2b/standing-orders/mine')) {
          return http.Response(jsonEncode({'success': true, 'data': {'standingOrders': []}}), 200);
        }
        return http.Response('{}', 404);
      });

      final api = ApiClient(baseUrl: 'http://localhost:3001/api', tokenStorage: storage, httpClient: client);
      final repo = OrdersRepository(apiClient: api);
      // Seed cache while online
      await repo.fetchMyOrders();

      offline = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: OrdersScreen(repository: repo, localeController: AppLocaleController()),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Offline Cached Mode'), findsOneWidget);
      expect(find.textContaining('Tomato'), findsOneWidget);
    });
  });
}
