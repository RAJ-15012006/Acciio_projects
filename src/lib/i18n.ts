export type AppLanguage = "en" | "hi" | "ta" | "kn";

export interface LanguageOption {
  code: AppLanguage;
  label: string;
  shortLabel: string;
  speechLocale: string;
  regionHint: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "en", label: "English", shortLabel: "EN", speechLocale: "en-IN", regionHint: "Pan-India" },
  { code: "hi", label: "हिन्दी (Hindi)", shortLabel: "हिं", speechLocale: "hi-IN", regionHint: "North / West" },
  { code: "ta", label: "தமிழ் (Tamil)", shortLabel: "த", speechLocale: "ta-IN", regionHint: "Chennai / South" },
  { code: "kn", label: "ಕನ್ನಡ (Kannada)", shortLabel: "ಕ", speechLocale: "kn-IN", regionHint: "Bengaluru / South" },
];

export function normalizeLanguage(lang?: string | null): AppLanguage {
  const clean = (lang ?? "en").trim().toLowerCase();
  if (clean === "hi" || clean === "hindi") return "hi";
  if (clean === "ta" || clean === "tamil") return "ta";
  if (clean === "kn" || clean === "kannada") return "kn";
  return "en";
}

export function getSpeechLocale(lang: AppLanguage): string {
  return SUPPORTED_LANGUAGES.find((l) => l.code === lang)?.speechLocale ?? "en-IN";
}

/** Suggests a natural regional language for a Twiggy city while always keeping user choice paramount. */
export function getRegionalLanguageHint(city?: string): AppLanguage {
  const c = (city ?? "").trim().toLowerCase();
  if (c === "chennai") return "ta";
  if (c === "bengaluru" || c === "bangalore") return "kn";
  if (c === "delhi" || c === "pune" || c === "mumbai") return "hi";
  return "en";
}

export interface UiStrings {
  subtitle: string;
  chatTab: string;
  exploreTab: string;
  welcome: string;
  tryLabel: string;
  send: string;
  inputPlaceholder: string;
  liveCart: string;
  emptyCart: string;
  payAndCheckout: string;
  previewInChat: string;
  startGroupLink: string;
  liveOrderTracker: string;
  confirmAndPlace: string;
  editOrder: string;
  signInBannerTitle: string;
  signInBannerDesc: string;
  connectMcp: string;
  signInDemo: string;
  clear: string;
  openOnly: string;
}

export const UI_STRINGS: Record<AppLanguage, UiStrings> = {
  en: {
    subtitle: "Safe AI food ordering across 6 Indian cities",
    chatTab: "Genie AI Chat",
    exploreTab: "Explore Restaurants (120)",
    welcome:
      "Namaste! I'm **Twiggy Genie** — your AI food assistant powered by live MCP tools. Tell me what you're craving (in English, Hindi, Tamil, or Kannada!), your budget, or ETA, and I'll enforce your diet and allergen guardrails automatically.",
    tryLabel: "Try:",
    send: "Send",
    inputPlaceholder: "Ask Genie in English, Hindi, Tamil, or Kannada...",
    liveCart: "Live Cart",
    emptyCart: "Your cart is empty. Ask Genie to add dishes or browse the menu.",
    payAndCheckout: "Pay & Checkout (UPI / Card / Razorpay)",
    previewInChat: "Preview Order in Genie Chat",
    startGroupLink: "Start Group Order Link",
    liveOrderTracker: "Live Order Tracker",
    confirmAndPlace: "Confirm & Place Order",
    editOrder: "Edit Order",
    signInBannerTitle: "Start ordering in 1 click (Incognito-ready)",
    signInBannerDesc:
      "Pick a seeded profile to test diet, allergen, and preference memory guardrails, or create your own account.",
    connectMcp: "Connect MCP",
    signInDemo: "Sign In / Demo",
    clear: "Clear",
    openOnly: "Open restaurants only",
  },
  hi: {
    subtitle: "भारत के 6 शहरों में सुरक्षित AI फूड ऑर्डरिंग",
    chatTab: "जिनी AI चैट",
    exploreTab: "रेस्टोरेंट देखें (120)",
    welcome:
      "नमस्ते! मैं **Twiggy Genie** हूँ — आपका AI फूड असिस्टेंट। बताइए आपको क्या खाना है, कितना बजट है या कितनी देर में चाहिए — मैं आपकी डाइट और एलर्जी सुरक्षा नियमों का पूरा ध्यान रखूँगा।",
    tryLabel: "कोशिश करें:",
    send: "भेजें",
    inputPlaceholder: "हिन्दी, हिंग्लिश या इंग्लिश में पूछें...",
    liveCart: "लाइव कार्ट",
    emptyCart: "आपका कार्ट खाली है। जिनी से डिश जोड़ने को कहें या मेन्यू देखें।",
    payAndCheckout: "पेमेंट करें (UPI / कार्ड / Razorpay)",
    previewInChat: "चैट में ऑर्डर प्रीव्यू देखें",
    startGroupLink: "ग्रुप ऑर्डर लिंक बनाएं",
    liveOrderTracker: "लाइव ऑर्डर ट्रैकर",
    confirmAndPlace: "कन्फर्म और ऑर्डर करें",
    editOrder: "ऑर्डर बदलें",
    signInBannerTitle: "1 क्लिक में ऑर्डर शुरू करें",
    signInBannerDesc:
      "डाइट और एलर्जी सुरक्षा जांचने के लिए डेमो प्रोफाइल चुनें या नया अकाउंट बनाएं।",
    connectMcp: "MCP कनेक्ट करें",
    signInDemo: "साइन इन / डेमो",
    clear: "साफ करें",
    openOnly: "केवल खुले रेस्टोरेंट",
  },
  ta: {
    subtitle: "இந்தியாவின் 6 நகரங்களில் பாதுகாப்பான AI உணவு ஆர்டர்",
    chatTab: "ஜீனி AI அரட்டை",
    exploreTab: "உணவகங்கள் (120)",
    welcome:
      "வணக்கம்! நான் **Twiggy Genie** — உங்கள் AI உணவு உதவியாளர். தமிழ் அல்லது ஆங்கிலத்தில் உங்கள் விருப்பம், பட்ஜெட், நேரத்தைச் சொல்லுங்கள்; உங்கள் உணவு முறை மற்றும் ஒவ்வாமை பாதுகாப்பை நான் உறுதி செய்வேன்.",
    tryLabel: "முயற்சிக்கவும்:",
    send: "அனுப்பு",
    inputPlaceholder: "தமிழ் அல்லது ஆங்கிலத்தில் கேளுங்கள்...",
    liveCart: "நேரலை கூடை",
    emptyCart: "உங்கள் கூடை காலியாக உள்ளது. ஜீனியிடம் உணவு சேர்க்கச் சொல்லுங்கள்.",
    payAndCheckout: "பணம் செலுத்த (UPI / கார்டு / Razorpay)",
    previewInChat: "அரட்டையில் முன்னோட்டம் பார்",
    startGroupLink: "குழு ஆர்டர் இணைப்பைத் தொடங்கு",
    liveOrderTracker: "நேரலை ஆர்டர் நிலை",
    confirmAndPlace: "உறுதி செய்து ஆர்டர் செய்",
    editOrder: "ஆர்டரை மாற்று",
    signInBannerTitle: "1 கிளிக்கில் ஆர்டர் தொடங்குங்கள்",
    signInBannerDesc:
      "உணவு முறை மற்றும் ஒவ்வாமை பாதுகாப்பைச் சோதிக்க டெமோ கணக்கைத் தேர்ந்தெடுக்கவும்.",
    connectMcp: "MCP இணைப்பு",
    signInDemo: "உள்நுழைக / டெமோ",
    clear: "காலி செய்",
    openOnly: "திறந்த உணவகங்கள் மட்டும்",
  },
  kn: {
    subtitle: "ಭಾರತದ 6 ನಗರಗಳಲ್ಲಿ ಸುರಕ್ಷಿತ AI ಆಹಾರ ಆರ್ಡರ್",
    chatTab: "ಜೀನಿ AI ಚಾಟ್",
    exploreTab: "ರೆಸ್ಟೋರೆಂಟ್‌ಗಳು (120)",
    welcome:
      "ನಮಸ್ಕಾರ! ನಾನು **Twiggy Genie** — ನಿಮ್ಮ AI ಆಹಾರ ಸಹಾಯಕ. ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ನಿಮಗೆ ಏನು ಬೇಕು, ಬಜೆಟ್ ಮತ್ತು ಸಮಯವನ್ನು ತಿಳಿಸಿ; ನಿಮ್ಮ ಆಹಾರ ಕ್ರಮ ಮತ್ತು ಅಲರ್ಜಿ ಸುರಕ್ಷತೆಯನ್ನು ನಾನು ಖಚಿತಪಡಿಸುತ್ತೇನೆ.",
    tryLabel: "ಪ್ರಯತ್ನಿಸಿ:",
    send: "ಕಳುಹಿಸಿ",
    inputPlaceholder: "ಕನ್ನಡ ಅಥವಾ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಕೇಳಿ...",
    liveCart: "ಲೈವ್ ಕಾರ್ಟ್",
    emptyCart: "ನಿಮ್ಮ ಕಾರ್ಟ್ ಖಾಲಿಯಾಗಿದೆ. ಜೀನಿಗೆ ಆಹಾರ ಸೇರಿಸಲು ಹೇಳಿ ಅಥವಾ ಮೆನು ನೋಡಿ.",
    payAndCheckout: "ಪಾವತಿಸಿ (UPI / ಕಾರ್ಡ್ / Razorpay)",
    previewInChat: "ಚಾಟ್‌ನಲ್ಲಿ ಆರ್ಡರ್ ಪೂರ್ವವೀಕ್ಷಣೆ",
    startGroupLink: "ಗ್ರೂಪ್ ಆರ್ಡರ್ ಲಿಂಕ್ ರಚಿಸಿ",
    liveOrderTracker: "ಲೈವ್ ಆರ್ಡರ್ ಟ್ರ್ಯಾಕರ್",
    confirmAndPlace: "ದೃಢೀಕರಿಸಿ ಮತ್ತು ಆರ್ಡರ್ ಮಾಡಿ",
    editOrder: "ಆರ್ಡರ್ ಬದಲಿಸಿ",
    signInBannerTitle: "1 ಕ್ಲಿಕ್‌ನಲ್ಲಿ ಆರ್ಡರ್ ಪ್ರಾರಂಭಿಸಿ",
    signInBannerDesc:
      "ಆಹಾರ ಮತ್ತು ಅಲರ್ಜಿ ಸುರಕ್ಷತೆಯನ್ನು ಪರೀಕ್ಷಿಸಲು ಡೆಮೊ ಪ್ರೊಫೈಲ್ ಆಯ್ಕೆಮಾಡಿ.",
    connectMcp: "MCP ಸಂಪರ್ಕಿಸಿ",
    signInDemo: "ಸೈನ್ ಇನ್ / ಡೆಮೊ",
    clear: "ತೆರವುಗೊಳಿಸಿ",
    openOnly: "ತೆರೆದ ರೆಸ್ಟೋರೆಂಟ್‌ಗಳು ಮಾತ್ರ",
  },
};
