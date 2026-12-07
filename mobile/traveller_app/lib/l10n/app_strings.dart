import 'package:flutter/foundation.dart';

enum AppLang {
  en('en', 'English'),
  hi('hi', 'हिन्दी'),
  kn('kn', 'ಕನ್ನಡ');

  const AppLang(this.code, this.label);
  final String code;
  final String label;
}

class AppLocaleController extends ChangeNotifier {
  AppLocaleController([this._lang = AppLang.en]);

  AppLang _lang;
  AppLang get lang => _lang;

  void setLang(AppLang next) {
    if (_lang == next) return;
    _lang = next;
    notifyListeners();
  }

  String t(String key) => TravellerStrings.lookup(_lang, key);
}

class TravellerStrings {
  static String lookup(AppLang lang, String key) {
    return _dict[lang]?[key] ?? _dict[AppLang.en]?[key] ?? key;
  }

  static const Map<AppLang, Map<String, String>> _dict = {
    AppLang.en: {
      'app_title': 'Farmer Connect · Traveller',
      'tab_trips': 'Trips',
      'tab_corridor': 'Corridor',
      'tab_cart': 'Cart',
      'tab_bookings': 'Bookings',
      'login_title': 'Traveller Sign In',
      'plan_trip': 'Plan Highway Trip',
      'corridor_title': 'Route Produce Discovery',
      'cart_title': 'Cart & Stock Lock',
      'bookings_title': 'My Pickup Bookings',
      'reserve_stock': 'Reserve Stock (15m Lock)',
      'checkout_btn': 'Checkout Route-Pickup',
      'sim_banner': 'SIMULATION MODE: Directions (when mock), Payment Gateway & Escrow Ledger run as simulated prototypes.',
      'voice_hint': 'Voice Hint',
      'logout': 'Logout',
    },
    AppLang.hi: {
      'app_title': 'फ़ार्मर कनेक्ट · यात्री',
      'tab_trips': 'यात्राएं',
      'tab_corridor': 'मार्ग उपज',
      'tab_cart': 'कार्ट',
      'tab_bookings': 'बुकिंग',
      'login_title': 'यात्री लॉग इन',
      'plan_trip': 'राजमार्ग यात्रा बनाएं',
      'corridor_title': 'मार्ग पर ताज़ा उपज खोजें',
      'cart_title': 'कार्ट और स्टॉक लॉक',
      'bookings_title': 'मेरी पिकअप बुकिंग',
      'reserve_stock': 'स्टॉक आरक्षित करें (15 मिनट लॉक)',
      'checkout_btn': 'रूट-पिकअप चेकआउट करें',
      'sim_banner': 'सिमुलेशन मोड: दिशा-निर्देश (मॉक), भुगतान और एस्क्रो प्रोटोटाइप सिमुलेशन हैं।',
      'voice_hint': 'आवाज़ संकेत',
      'logout': 'लॉग आउट',
    },
    AppLang.kn: {
      'app_title': 'ಫಾರ್ಮರ್ ಕನೆಕ್ಟ್ · ಪ್ರಯಾಣಿಕ',
      'tab_trips': 'ಪ್ರಯಾಣಗಳು',
      'tab_corridor': 'ಮಾರ್ಗ ಬೆಳೆ',
      'tab_cart': 'ಕಾರ್ಟ್',
      'tab_bookings': 'ಬುಕಿಂಗ್',
      'login_title': 'ಪ್ರಯಾಣಿಕ ಲಾಗಿನ್',
      'plan_trip': 'ಹೆದ್ದಾರಿ ಪ್ರಯಾಣ ಯೋಜಿಸಿ',
      'corridor_title': 'ಮಾರ್ಗದಲ್ಲಿ ತಾಜಾ ಬೆಳೆ ಹುಡುಕಿ',
      'cart_title': 'ಕಾರ್ಟ್ ಮತ್ತು ಸ್ಟಾಕ್ ಲಾಕ್',
      'bookings_title': 'ನನ್ನ ಪಿಕಪ್ ಬುಕಿಂಗ್‌ಗಳು',
      'reserve_stock': 'ಸ್ಟಾಕ್ ಕಾಯ್ದಿರಿಸಿ (15 ನಿಮಿಷ ಲಾಕ್)',
      'checkout_btn': 'ರೂಟ್-ಪಿಕಪ್ ಚೆಕ್‌ಔಟ್',
      'sim_banner': 'ಸಿಮ್ಯುಲೇಶನ್ ಮೋಡ್: ಮಾರ್ಗ, ಪಾವತಿ ಮತ್ತು ಎಸ್ಕ್ರೋ ಸಿಮ್ಯುಲೇಟೆಡ್ ಪ್ರೋಟೋಟೈಪ್ ಆಗಿವೆ.',
      'voice_hint': 'ಧ್ವನಿ ಮಾರ್ಗದರ್ಶಿ',
      'logout': 'ಲಾಗ್ ಔಟ್',
    },
  };
}
