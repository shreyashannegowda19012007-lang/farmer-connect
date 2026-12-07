export type SupportedLang = 'en' | 'hi' | 'kn';

interface LocalizedCopy {
  title: string;
  body: string;
}

const TEMPLATE_MAP: Record<string, Record<SupportedLang, LocalizedCopy>> = {
  ORDER_CREATED: {
    en: { title: 'New Order Received', body: 'You have a new produce order awaiting confirmation.' },
    hi: { title: 'नया ऑर्डर प्राप्त हुआ', body: 'आपको उपज का एक नया ऑर्डर प्राप्त हुआ है।' },
    kn: { title: 'ಹೊಸ ಆರ್ಡರ್ ಬಂದಿದೆ', body: 'ನಿಮ್ಮ ಬೆಳೆಗೆ ಹೊಸ ಆರ್ಡರ್ ಬಂದಿದೆ.' },
  },
  ORDER_STATUS_CHANGED: {
    en: { title: 'Order Status Updated', body: 'Your order status has been updated.' },
    hi: { title: 'ऑर्डर स्थिति अपडेट', body: 'आपके ऑर्डर की स्थिति अपडेट हो गई है।' },
    kn: { title: 'ಆರ್ಡರ್ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ', body: 'ನಿಮ್ಮ ಆರ್ಡರ್ ಸ್ಥಿತಿ ಬದಲಾಗಿದೆ.' },
  },
  BOOKING_RESERVED: {
    en: { title: 'Route Pickup Reserved', body: 'Your highway pickup reservation is locked.' },
    hi: { title: 'रूट पिकअप आरक्षित', body: 'आपका हाईवे पिकअप स्लॉट सुरक्षित हो गया है।' },
    kn: { title: 'ಮಾರ್ಗ ಪಿಕಪ್ ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ', body: 'ನಿಮ್ಮ ಹೈವೇ ಪಿಕಪ್ ಸ್ಲಾಟ್ ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ.' },
  },
  PICKUP_SLOT_REMINDER: {
    en: { title: 'Pickup Slot Reminder', body: 'Your scheduled farm pickup window starts soon.' },
    hi: { title: 'पिकअप समय अनुस्मारक', body: 'आपका निर्धारित पिकअप समय जल्द शुरू होगा।' },
    kn: { title: 'ಪಿಕಪ್ ಸಮಯದ ಜ್ಞಾಪನೆ', body: 'ನಿಮ್ಮ ನಿಗದಿತ ಪಿಕಪ್ ಸಮಯ ಶೀಘ್ರದಲ್ಲೇ ಪ್ರಾರಂಭವಾಗುತ್ತದೆ.' },
  },
  READY_FOR_PICKUP: {
    en: { title: 'Produce Ready for Pickup', body: 'Produce crates are ready for handover verification.' },
    hi: { title: 'उपज पिकअप के लिए तैयार', body: 'उपज हैंडओवर सत्यापन के लिए तैयार है।' },
    kn: { title: 'ಬೆಳೆ ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧವಾಗಿದೆ', body: 'ಹ್ಯಾಂಡ್‌ಓವರ್ ಪರಿಶೀಲನೆಗೆ ಬೆಳೆ ಸಿದ್ಧವಾಗಿದೆ.' },
  },
  HANDOVER_CONFIRMED: {
    en: { title: 'Handover Confirmed', body: 'OTP/QR handover completed and escrow release triggered.' },
    hi: { title: 'हैंडओवर सफल', body: 'OTP/QR हैंडओवर पूरा हुआ और भुगतान प्रक्रिया शुरू हुई।' },
    kn: { title: 'ಹ್ಯಾಂಡ್‌ಓವರ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ', body: 'OTP/QR ಹ್ಯಾಂಡ್‌ಓವರ್ ಪೂರ್ಣಗೊಂಡಿದೆ ಮತ್ತು ಹಣ ಬಿಡುಗಡೆ ಆರಂಭವಾಗಿದೆ.' },
  },
  ORDER_NO_SHOW: {
    en: { title: 'Order Marked No-Show', body: 'Pickup window elapsed without handover.' },
    hi: { title: 'ऑर्डर नो-शो', body: 'निर्धारित समय में पिकअप पूरा नहीं हुआ।' },
    kn: { title: 'ಆರ್ಡರ್ ನೋ-ಶೋ', body: 'ನಿಗದಿತ ಅವಧಿಯಲ್ಲಿ ಪಿಕಪ್ ಆಗಲಿಲ್ಲ.' },
  },
  PAYMENT_CAPTURED: {
    en: { title: 'Escrow Payment Locked', body: 'Payment verified and held securely in escrow.' },
    hi: { title: 'एस्क्रो भुगतान सुरक्षित', body: 'भुगतान सत्यापित हो गया है और एस्क्रो में सुरक्षित है।' },
    kn: { title: 'ಎಸ್ಕ್ರೋ ಪಾವತಿ ಸುರಕ್ಷಿತವಾಗಿದೆ', body: 'ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ ಮತ್ತು ಎಸ್ಕ್ರೋನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿದೆ.' },
  },
  PAYOUT_TRANSFERRED: {
    en: { title: 'Farmer Payout Settled', body: 'Your net settlement payout has been transferred.' },
    hi: { title: 'किसान भुगतान भेजा गया', body: 'आपका शुद्ध भुगतान बैंक खाते में भेज दिया गया है।' },
    kn: { title: 'ರೈತರ ಪಾವತಿ ಜಮೆಯಾಗಿದೆ', body: 'ನಿಮ್ಮ ನಿವ್ವಳ ಪಾವತಿಯನ್ನು ಖಾತೆಗೆ ವರ್ಗಾಯಿಸಲಾಗಿದೆ.' },
  },
  PAYOUT_HELD: {
    en: { title: 'Payout Placed on Hold', body: 'A payout has been held pending dispute or compliance review.' },
    hi: { title: 'भुगतान अस्थायी रूप से रोका गया', body: 'विवाद या जांच तक भुगतान रोक दिया गया है।' },
    kn: { title: 'ಪಾವತಿ ತಡೆಹಿಡಿಯಲಾಗಿದೆ', body: 'ವಿವಾದದ ಪರಿಶೀಲನೆಗಾಗಿ ಪಾವತಿಯನ್ನು ತಡೆಹಿಡಿಯಲಾಗಿದೆ.' },
  },
  REFUND_PROCESSED: {
    en: { title: 'Refund Initiated', body: 'Your refund has been initiated to your original payment method.' },
    hi: { title: 'रिफंड शुरू किया गया', body: 'आपका रिफंड मूल भुगतान माध्यम में भेज दिया गया है।' },
    kn: { title: 'ಮರುಪಾವತಿ ಪ್ರಾರಂಭಿಸಲಾಗಿದೆ', body: 'ನಿಮ್ಮ ಮರುಪಾವತಿಯನ್ನು ಪ್ರಾರಂಭಿಸಲಾಗಿದೆ.' },
  },
  ORDER_CHAT_MESSAGE: {
    en: { title: 'New Order Chat Message', body: 'You have a new message on your order thread.' },
    hi: { title: 'ऑर्डर चैट संदेश', body: 'आपके ऑर्डर चैट में नया संदेश आया है।' },
    kn: { title: 'ಆರ್ಡರ್ ಚಾಟ್ ಸಂದೇಶ', body: 'ನಿಮ್ಮ ಆರ್ಡರ್ ಚಾಟ್‌ನಲ್ಲಿ ಹೊಸ ಸಂದೇಶ ಬಂದಿದೆ.' },
  },
  DISPUTE_OPENED: {
    en: { title: 'Order Dispute Opened', body: 'A dispute has been raised and payout is held pending review.' },
    hi: { title: 'ऑर्डर विवाद दर्ज', body: 'ऑर्डर पर विवाद दर्ज किया गया है और भुगतान होल्ड पर है।' },
    kn: { title: 'ಆರ್ಡರ್ ವಿವಾದ ದಾಖಲಾಗಿದೆ', body: 'ಆರ್ಡರ್‌ಗೆ ವಿವಾದ ದಾಖಲಾಗಿದ್ದು ಪಾವತಿ ತಡೆಹಿಡಿಯಲಾಗಿದೆ.' },
  },
  DISPUTE_RESOLVED: {
    en: { title: 'Dispute Resolved', body: 'Admin Operations has resolved the order dispute.' },
    hi: { title: 'विवाद का समाधान हो गया', body: 'प्रशासन ने ऑर्डर विवाद का समाधान कर दिया है।' },
    kn: { title: 'ವಿವಾದ ಬಗೆಹರಿಸಲಾಗಿದೆ', body: 'ಆಡಳಿತ ತಂಡವು ಆರ್ಡರ್ ವಿವಾದವನ್ನು ಬಗೆಹರಿಸಿದೆ.' },
  },
  KYC_SUBMITTED: {
    en: { title: 'KYC Submitted', body: 'Your verification documents are under review.' },
    hi: { title: 'केवाईसी जमा हो गया', body: 'आपके दस्तावेज़ समीक्षाधीन हैं।' },
    kn: { title: 'ಕೆವೈಸಿ ಸಲ್ಲಿಸಲಾಗಿದೆ', body: 'ನಿಮ್ಮ ದಾಖಲೆಗಳು ಪರಿಶೀಲನೆಯಲ್ಲಿವೆ.' },
  },
  KYC_APPROVED: {
    en: { title: 'KYC Verified', body: 'Your farm account is now verified for listings and payouts.' },
    hi: { title: 'केवाईसी स्वीकृत', body: 'आपका खाता लिस्टिंग और भुगतान के लिए सत्यापित हो गया है।' },
    kn: { title: 'ಕೆವೈಸಿ ಅನುಮೋದಿತವಾಗಿದೆ', body: 'ನಿಮ್ಮ ಖಾತೆ ಪಟ್ಟಿ ಮತ್ತು ಪಾವತಿಗಳಿಗೆ ದೃಢೀಕರಿಸಲ್ಪಟ್ಟಿದೆ.' },
  },
  KYC_REJECTED: {
    en: { title: 'KYC Action Required', body: 'Please review the verification note and re-upload documents.' },
    hi: { title: 'केवाईसी अपडेट आवश्यक', body: 'कृपया समीक्षा टिप्पणी देखें और दस्तावेज़ पुनः अपलोड करें।' },
    kn: { title: 'ಕೆವೈಸಿ ಮರುಸಲ್ಲಿಕೆ ಅಗತ್ಯವಿದೆ', body: 'ದಯವಿಟ್ಟು ಸೂಚನೆ ನೋಡಿ ದಾಖಲೆಗಳನ್ನು ಮರುಅಪ್‌ಲೋಡ್ ಮಾಡಿ.' },
  },
  OTP_DISPATCH: {
    en: { title: 'Verification OTP', body: 'Your one-time verification code has been dispatched.' },
    hi: { title: 'सत्यापन ओटीपी', body: 'आपका एक बार का सत्यापन कोड भेजा गया है।' },
    kn: { title: 'ಪರಿಶೀಲನೆ OTP', body: 'ನಿಮ್ಮ ಪರಿಶೀಲನಾ ಕೋಡ್ ಕಳುಹಿಸಲಾಗಿದೆ.' },
  },
  SUPPORT_TICKET_UPDATED: {
    en: { title: 'Support Ticket Update', body: 'There is a new update on your support ticket.' },
    hi: { title: 'सहायता टिकट अपडेट', body: 'आपके सहायता टिकट पर नया उत्तर आया है।' },
    kn: { title: 'ಬೆಂಬಲ ಟಿಕೆಟ್ ನವೀಕರಣ', body: 'ನಿಮ್ಮ ಬೆಂಬಲ ಟಿಕೆಟ್‌ಗೆ ಹೊಸ ಪ್ರತಿಕ್ರಿಯೆ ಬಂದಿದೆ.' },
  },
  PERSONALISED_RECOMMENDATION: {
    en: { title: 'Personalized Market Insight', body: 'You have a new price or demand opportunity in your dashboard.' },
    hi: { title: 'व्यक्तिगत बाज़ार सुझाव', body: 'आपके डैशबोर्ड में नया मूल्य या मांग अवसर उपलब्ध है।' },
    kn: { title: 'ವೈಯಕ್ತಿಕ ಮಾರುಕಟ್ಟೆ ಸಲಹೆ', body: 'ನಿಮ್ಮ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ನಲ್ಲಿ ಹೊಸ ಬೆಲೆ ಅಥವಾ ಬೇಡಿಕೆ ಸಲಹೆ ಲಭ್ಯವಿದೆ.' },
  },
};

export function renderNotificationTemplate(
  templateKey: string,
  lang: string | null | undefined,
  customTitle?: string,
  customBody?: string
): { title: string; body: string; lang: SupportedLang } {
  const normalized: SupportedLang =
    lang === 'hi' || lang === 'kn' ? lang : 'en';
  const fallback = TEMPLATE_MAP[templateKey]?.[normalized] ||
    TEMPLATE_MAP[templateKey]?.en || {
      title: templateKey.replace(/_/g, ' '),
      body: 'Farmer Connect update',
    };

  return {
    title: customTitle?.trim() || fallback.title,
    body: customBody?.trim() || fallback.body,
    lang: normalized,
  };
}
