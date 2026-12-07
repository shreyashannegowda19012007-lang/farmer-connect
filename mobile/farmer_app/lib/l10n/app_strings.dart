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

  String t(String key) => AppStrings.lookup(_lang, key);
}

class AppStrings {
  static String lookup(AppLang lang, String key) {
    return _dict[lang]?[key] ?? _dict[AppLang.en]?[key] ?? key;
  }

  static const Map<AppLang, Map<String, String>> _dict = {
    AppLang.en: {
      'app_title': 'Farmer Connect',
      'tab_listings': 'Listings',
      'tab_orders': 'Orders',
      'tab_onboarding': 'KYC',
      'tab_earnings': 'Earnings',
      'login_title': 'Farmer Sign In',
      'login_otp_tab': 'Phone OTP',
      'login_email_tab': 'Email',
      'send_otp': 'Send OTP',
      'verify_otp': 'Verify & Sign In',
      'email_sign_in': 'Sign In with Email',
      'add_listing': 'Add Listing',
      'save_profile': 'Save Profile',
      'save_farm': 'Map Farm GPS',
      'upload_kyc': 'Upload KYC Document',
      'submit_kyc': 'Submit KYC for Review',
      'advance_order': 'Advance Status',
      'earnings_title': 'Simulated Earnings',
      'earnings_notice': 'SIMULATION: Read-only earnings estimate in Phase 2 — no real bank payouts.',
      'sandbox_notice': 'SANDBOX KYC MODE: Verification runs in sandbox simulation.',
      'voice_hint': 'Voice Hint',
      'logout': 'Logout',
      'route_pickup': 'Route Pickup',
      'confirm_handover': 'Confirm Pickup Handover',
      'enter_otp_or_qr': 'Enter Traveller 6-digit OTP or QR Token',
      'mark_no_show': 'Mark No-Show',
      'handover_success': 'Handover verified! Order marked PICKED_UP.',
    },
    AppLang.hi: {
      'app_title': 'फ़ार्मर कनेक्ट',
      'tab_listings': 'उपज',
      'tab_orders': 'ऑर्डर',
      'tab_onboarding': 'KYC',
      'tab_earnings': 'आय',
      'login_title': 'किसान लॉग इन',
      'login_otp_tab': 'फ़ोन OTP',
      'login_email_tab': 'ईमेल',
      'send_otp': 'OTP भेजें',
      'verify_otp': 'OTP सत्यापित करें',
      'email_sign_in': 'ईमेल से लॉग इन करें',
      'add_listing': 'उपज जोड़ें',
      'save_profile': 'प्रोफ़ाइल सहेजें',
      'save_farm': 'खेत का स्थान जोड़ें',
      'upload_kyc': 'KYC दस्तावेज़ अपलोड करें',
      'submit_kyc': 'समीक्षा के लिए KYC भेजें',
      'advance_order': 'ऑर्डर आगे बढ़ाएं',
      'earnings_title': 'सिम्युलेटेड आय',
      'earnings_notice': 'सिमुलेशन: यह केवल अनुमानित आय सारांश है — कोई वास्तविक बैंक भुगतान नहीं।',
      'sandbox_notice': 'सैंडबॉक्स KYC मोड: सत्यापन सिम्युलेटेड मोड में चलता है।',
      'voice_hint': 'आवाज़ संकेत',
      'logout': 'लॉग आउट',
      'route_pickup': 'रूट पिकअप',
      'confirm_handover': 'पिकअप हैंडओवर सत्यापित करें',
      'enter_otp_or_qr': 'यात्री का 6 अंकों का OTP या QR टोकन दर्ज करें',
      'mark_no_show': 'नो-शो चिह्नित करें',
      'handover_success': 'हैंडओवर सत्यापित! ऑर्डर PICKED_UP चिह्नित।',
    },
    AppLang.kn: {
      'app_title': 'ಫಾರ್ಮರ್ ಕನೆಕ್ಟ್',
      'tab_listings': 'ಬೆಳೆಗಳು',
      'tab_orders': 'ಆರ್ಡರ್‌ಗಳು',
      'tab_onboarding': 'KYC',
      'tab_earnings': 'ಆದಾಯ',
      'login_title': 'ರೈತ ಲಾಗಿನ್',
      'login_otp_tab': 'ಫೋನ್ OTP',
      'login_email_tab': 'ಇಮೇಲ್',
      'send_otp': 'OTP ಕಳುಹಿಸಿ',
      'verify_otp': 'OTP ದೃಢೀಕರಿಸಿ',
      'email_sign_in': 'ಇಮೇಲ್ ಮೂಲಕ ಸೈನ್ ಇನ್',
      'add_listing': 'ಬೆಳೆ ಸೇರಿಸಿ',
      'save_profile': 'ಪ್ರೊಫೈಲ್ ಉಳಿಸಿ',
      'save_farm': 'ಜಮೀನು GPS ಉಳಿಸಿ',
      'upload_kyc': 'KYC ದಾಖಲೆ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
      'submit_kyc': 'ಪರಿಶೀಲನೆಗೆ KYC ಸಲ್ಲಿಸಿ',
      'advance_order': 'ಮುಂದಿನ ಹಂತ',
      'earnings_title': 'ಸಿಮ್ಯುಲೇಟೆಡ್ ಆದಾಯ',
      'earnings_notice': 'ಸಿಮ್ಯುಲೇಶನ್: ಹಂತ 2ರಲ್ಲಿ ಇದು ಕೇವಲ ಅಂದಾಜು ಆದಾಯ ಸಾರಾಂಶ — ನಿಜವಾದ ಬ್ಯಾಂಕ್ ಪಾವತಿ ಅಲ್ಲ.',
      'sandbox_notice': 'ಸ್ಯಾಂಡ್‌ಬಾಕ್ಸ್ KYC ಮೋಡ್: ಪರಿಶೀಲನೆ ಸಿಮ್ಯುಲೇಟೆಡ್ ಮೋಡ್‌ನಲ್ಲಿ ನಡೆಯುತ್ತದೆ.',
      'voice_hint': 'ಧ್ವನಿ ಮಾರ್ಗದರ್ಶಿ',
      'logout': 'ಲಾಗ್ ಔಟ್',
      'route_pickup': 'ಮಾರ್ಗ ಪಿಕಪ್',
      'confirm_handover': 'ಪಿಕಪ್ ಹ್ಯಾಂಡ್‌ಓವರ್ ದೃಢೀಕರಿಸಿ',
      'enter_otp_or_qr': 'ಪ್ರಯಾಣಿಕರ 6-ಅಂಕಿಯ OTP ಅಥವಾ QR ಟೋಕನ್ ನಮೂದಿಸಿ',
      'mark_no_show': 'ನೋ-ಶೋ ಗುರುತಿಸಿ',
      'handover_success': 'ಹ್ಯಾಂಡ್‌ಓವರ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ! ಆರ್ಡರ್ PICKED_UP ಆಗಿದೆ.',
    },
  };
}
