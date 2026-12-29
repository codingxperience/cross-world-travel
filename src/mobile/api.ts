import { Capacitor } from "@capacitor/core";

const native = Capacitor.isNativePlatform();
const origin = import.meta.env.VITE_TRAVEL_ORIGIN as string | undefined;
const base = native ? (origin || "") + "/mobile/" : "/api/";
let bearer = "";
let csrf = "";
export type Session = {
  email: string | null;
  fullName?: string | null;
  csrf?: string;
  token?: string;
  inviteOnly?: boolean;
  googleSignIn?: boolean;
  passwordless?: boolean;
};
export type Service = "flight" | "hotel" | "holiday" | "visa" | "umrah" | "egypt" | "approval";
export type Trip = {
  id: string;
  destination: string;
  service: Service;
  departure: string;
  travellers: number;
  rooms?: number | null;
  preferredCurrency?: string;
  flightSearch?: Partial<import("@/screens/flights/JourneyResults").Journey>;
  created: string;
  /** Present on list results: the desk has issued a quote or recorded a supplier confirmation. */
  quoted?: boolean;
  confirmed?: boolean;
  applicationStage?: DeskStage | null;
};
export type FlightSegment = { from: string; to: string; departure: string; arrival: string; carrier: string };

export type DocumentKind = "invoice" | "booking" | "request" | "application" | "receipt" | "review";

export type Detail = Trip & {
  documentKind?: DocumentKind;
  flightSegments?: FlightSegment[];
  flightTotal?: { amount: string; currency: string };
  reference: string;
  applicant?: string;
  passportLast4?: string;
  statusHistory: { id: number; stage: DeskStage; at: string; note: string }[];
  confirmation: null | { supplier: string; reference: string; itinerary: string; created: string };
  bookingProgress?: null | {
    test: boolean;
    startedAt: string | null;
    paidAt: string | null;
    bookingStartedAt: string | null;
    bookedAt: string | null;
    needsReview: boolean;
  };
  flightBooking?: null | { airline: string; reference: string; documentAvailable?: boolean };
  stayBooking?: null | {
    accommodation: string;
    checkIn: string;
    checkOut: string;
    checkInAfter: string | null;
    checkInBefore: string | null;
    checkOutBefore: string | null;
    keyCollection: string | null;
    reference: string | null;
  };
  attachmentRequested: boolean;
  attached: boolean;
  passportPhotoReceived?: boolean;
  approvalPdfMessageId?: number | null;
  quote: null | {
    id: string;
    amount: string;
    currency: string;
    details: string;
    until: string;
    accepted: boolean;
    acceptedAt: string | null;
    issuedAt: string;
    expired: boolean;
    payment?: QuotePayment;
  };
  messages: {
    id: number;
    body: string;
    staff: boolean;
    created: string;
    media: "photo" | "voice" | "pdf" | null;
    stage?: DeskStage;
  }[];
};
export type DeskStage = "reviewing" | "waiting" | "documents" | "review" | "approved" | "declined";
export type AccountDetails = {
  fullName: string;
  email: string;
  phone: string;
  memberSince: string;
  passwordSignIn: boolean;
  googleSignIn: boolean;
};
export type PaymentRecord = {
  processor: "stripe" | "flutterwave";
  reference: string;
  kind: "quote" | "flight" | "stay";
  description: string;
  service: Service;
  amount: string;
  currency: string;
  status: "paid" | "pending" | "review";
  test: boolean;
  at: string;
  tripId: string | null;
};
export type TravelOffer = {
  id: number;
  title: string;
  titleAr: string | null;
  summary: string;
  summaryAr: string | null;
  label: string | null;
  labelAr: string | null;
  destination: string;
  service: Exclude<Service, "approval">;
  image: string | null;
  priceFrom: string | null;
  currency: "GBP" | "USD";
  validUntil: string | null;
};
export type AppRating = { rating: number; comment: string; updated: string };
export type EgyptApprovalPrice = { id: number; amount: string; currency: "USD" | "GBP"; checkout: "live" | "test" | null };
export type EgyptApprovalPrices = { prices: Partial<Record<EgyptApprovalPrice["currency"], EgyptApprovalPrice>> };
export type QuotePayment = {
  processor: "stripe" | "flutterwave";
  reference: string;
  status: "ready" | "preparing" | "open" | "pending" | "review" | "paid";
  paidAt: string | null;
  test: boolean;
  available: boolean;
};
export type StaySuggestion = {
  id: string;
  name: string;
  city: string;
  country: string;
  latitude: number;
  longitude: number;
};
export type StaySearch = {
  destination: string;
  location: { latitude: number; longitude: number };
  checkIn: string;
  checkOut: string;
  adults: number;
  rooms: number;
};
export type StayResult = {
  id: string;
  accommodationId: string;
  name: string;
  type: string | null;
  city: string;
  country: string;
  address: string;
  description: string;
  image: string;
  rating: number | null;
  reviewCount: number | null;
  amount: string;
  currency: string;
  dueAtAccommodationAmount: string | null;
  dueAtAccommodationCurrency: string | null;
  latitude: number | null;
  longitude: number | null;
  destination: string;
};
export type StayRate = {
  id: string;
  roomName: string;
  rateName: string;
  description: string;
  boardType: string;
  amount: string;
  currency: string;
  dueAtAccommodationAmount: string | null;
  dueAtAccommodationCurrency: string;
  cancellation: { refundAmount: string; currency: string; before: string }[];
  benefits: string[];
};
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
function responseMessage(status: number, message?: string) {
  const arabic = document.documentElement.lang === "ar";
  if (status === 0) {
    return arabic
      ? "تعذّر الاتصال بخدمة السفر. تحقّق من اتصالك بالإنترنت ثم حاول مجدداً."
      : "We couldn’t connect to the travel service. Check your internet connection and try again.";
  }
  if (status >= 500 && !message) {
    return arabic
      ? "خدمة السفر غير متاحة مؤقتاً. حاول مجدداً بعد بضع دقائق."
      : "The travel service is temporarily unavailable. Try again in a few minutes.";
  }
  if (!arabic)
    return message || "The travel desk could not complete this request. Please try again.";
  const translations: Record<string, string> = {
    "Enter a valid email address.": "أدخل عنوان بريد إلكتروني صالحاً.",
    "Enter your full name.": "أدخل اسمك الكامل.",
    "Enter a valid mobile number with its country calling code.":
      "أدخل رقم جوال صالحاً مع رمز الاتصال الدولي.",
    "Accept the Terms of Service and Privacy Policy to continue.":
      "وافق على شروط الخدمة وسياسة الخصوصية للمتابعة.",
    "Enter the 32-character invite code from the travel desk.":
      "أدخل رمز الدعوة المكوّن من ٣٢ حرفاً من مكتب السفر.",
    "That invite could not be used. Check the email and code or ask the travel desk for a new invite.":
      "تعذّر استخدام الدعوة. تحقّق من البريد الإلكتروني والرمز أو اطلب دعوة جديدة من مكتب السفر.",
    "Use the email link to create your account.": "استخدم رابط البريد الإلكتروني لإنشاء حسابك.",
    "Password must be at most 256 characters.": "يجب ألّا تتجاوز كلمة المرور ٢٥٦ حرفاً.",
    "Use at least 12 characters for your password.": "استخدم ١٢ حرفاً على الأقل في كلمة المرور.",
    "Choose a less common password.": "اختر كلمة مرور أقل شيوعاً.",
    "Add letters to your password so it is not all numbers.":
      "أضف حروفاً إلى كلمة المرور لتجنب استخدام الأرقام فقط.",
    "Choose a password that is different from your email address.":
      "اختر كلمة مرور مختلفة عن عنوان بريدك الإلكتروني.",
    "Check your email and password.": "تحقق من بريدك الإلكتروني وكلمة المرور.",
    "Check your current password.": "تحقق من كلمة المرور الحالية.",
    "Choose a new password that is different from your current one.":
      "اختر كلمة مرور جديدة مختلفة عن كلمة مرورك الحالية.",
    "This account signs in with Google. Request a password email to add a password.":
      "يسجّل هذا الحساب الدخول عبر Google. اطلب رسالة بريد إلكتروني لإضافة كلمة مرور.",
    "Choose a rating from one to five stars.": "اختر تقييماً من نجمة إلى خمس نجوم.",
    "Keep your comment under 1,000 characters.": "اجعل تعليقك أقل من ١٠٠٠ حرف.",
    "Too many attempts. Try again later.": "محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.",
    "Request unavailable.": "الطلب غير متاح.",
    "Message limit reached. Try again later.": "بلغت الحد الأقصى للرسائل. حاول مجدداً لاحقاً.",
    "Check the text and try again.": "تحقق من النص وأعد المحاولة.",
    "Account email is unavailable during testing.":
      "خدمات البريد الإلكتروني للحساب غير متاحة أثناء الاختبار.",
    "Email registration is currently unavailable.": "التسجيل بالبريد الإلكتروني غير متاح حالياً.",
    "Account email is temporarily unavailable. Contact the travel desk.":
      "خدمة البريد الإلكتروني للحساب غير متاحة مؤقتاً. تواصل مع مكتب السفر.",
    "This link has expired or has already been used.":
      "انتهت صلاحية الرابط أو سبق استخدامه. اطلب رابطاً جديداً.",
    "The quote has expired.": "انتهت صلاحية عرض السعر.",
    "The quote has changed. Refresh to see the current one.":
      "تغيّر عرض السعر. حدّث الملف للاطلاع على العرض الحالي.",
    "Choose a date in the next two years.": "اختر تاريخاً خلال السنتين المقبلتين.",
    "Choose a valid travel date.": "اختر تاريخ سفر صالحًا.",
    "Enter a valid date of birth.": "أدخل تاريخ ميلاد صالحًا.",
    "Applicants under 18 need a parent or legal guardian to submit for them.":
      "يجب أن يقدم الوالد أو الوصي القانوني الطلب نيابة عن المسافر دون ١٨ عامًا.",
    "The child application is for travellers under 18.": "طلب الطفل مخصص للمسافرين دون ١٨ عامًا.",
    "Enter the parent or legal guardian’s details.": "أدخل بيانات الوالد أو الوصي القانوني.",
    "Enter the parent or legal guardian’s full name.": "أدخل الاسم الكامل للوالد أو الوصي القانوني.",
    "Enter the parent or legal guardian’s date of birth.": "أدخل تاريخ ميلاد الوالد أو الوصي القانوني.",
    "The parent or legal guardian must be aged 18 or over.": "يجب ألا يقل عمر الوالد أو الوصي القانوني عن ١٨ عامًا.",
    "Choose parent or legal guardian.": "اختر الوالد أو الوصي القانوني.",
    "Choose who will accompany the child.": "حدد الشخص الذي سيرافق الطفل.",
    "Choose one accompanying adult.": "حدد شخصًا بالغًا واحدًا لمرافقة الطفل.",
    "Enter the accompanying adult’s full name.": "أدخل الاسم الكامل للشخص البالغ المرافق.",
    "Confirm that you are authorised to apply and that the child has permission to travel.":
      "أكّد أنك مخوّل بالتقديم وأن الطفل لديه إذن بالسفر.",
    "Enter your full name as shown on the passport, using letters.": "أدخل اسمك الكامل كما يظهر في جواز السفر باستخدام الحروف.",
    "Enter the Sudanese passport number, including its leading letter and eight digits.":
      "أدخل رقم جواز السفر السوداني، بما في ذلك الحرف الأول والأرقام الثمانية.",
    "Enter the passport number as printed, using 6 to 12 letters or digits and at least one digit.":
      "أدخل رقم جواز السفر كما هو مطبوع، من ٦ إلى ١٢ حرفًا أو رقمًا، بما في ذلك رقم واحد على الأقل.",
    "Choose a purpose of travel.": "اختر الغرض من السفر.",
    "This passport country is unavailable for Egypt security approval.": "الموافقة الأمنية لمصر غير متاحة حاليًا لدولة جواز السفر هذه.",
    "Attach your passport scan, personal photo and flight ticket.": "أرفق صورة جواز السفر وصورة شخصية وتذكرة الطيران.",
    "Upload a separate image for each document.": "أرفق صورة مختلفة لكل مستند.",
    "Each document image must be at least 160 pixels wide and tall.": "يجب ألا يقل عرض وارتفاع صورة كل مستند عن ١٦٠ بكسل.",
    "Choose a clear photo or scan of the document. The image appears blank.": "اختر صورة واضحة للمستند. تبدو الصورة فارغة.",
    "Open Cross World Travel in your browser to complete the applicant details and documents.":
      "افتح موقع كروس وورلد ترافل في المتصفح لإكمال بيانات مقدم الطلب والمستندات.",
    "Choose a valid JPEG or PNG.": "اختر صورة JPEG أو PNG صالحة.",
    "Choose a profile photo.": "اختر صورة لملفك الشخصي.",
    "Choose one profile photo.": "اختر صورة واحدة لملفك الشخصي.",
    "Choose an image under 2 MB.": "اختر صورة أصغر من ٢ ميغابايت.",
    "Choose one passport photo.": "اختر صورة واحدة لجواز السفر.",
    "Choose a passport photo up to 2 MB.": "اختر صورة لجواز السفر بحد أقصى ٢ ميغابايت.",
    "Choose one passport photo up to 2 MB.": "اختر صورة واحدة لجواز السفر بحد أقصى ٢ ميغابايت.",
    "This request was already submitted with a different passport photo.": "أُرسل هذا الطلب من قبل مع صورة مختلفة لجواز السفر.",
    "Choose a file under 2 MB.": "اختر ملفاً أصغر من ٢ ميغابايت.",
    "Choose a photo or record a voice note.": "اختر صورة أو سجّل رسالة صوتية.",
    "Record a voice note between a quarter of a second and 45 seconds.":
      "سجّل رسالة صوتية تتراوح مدتها بين ربع ثانية و٤٥ ثانية.",
    "This voice note could not be read. Record it again.":
      "تعذّر قراءة الرسالة الصوتية. سجّلها مرة أخرى.",
    "Invalid upload. Choose the file again.": "تعذّر تجهيز الملف. اختره مرة أخرى.",
    "Online payment is unavailable. Contact the travel desk.": "الدفع الإلكتروني غير متاح. تواصل مع مكتب السفر.",
    "Accept the current quote before paying.": "اقبل العرض الحالي قبل الدفع.",
    "Online payment is unavailable for this quote.": "الدفع الإلكتروني غير متاح لهذا العرض.",
    "This quote can no longer be paid online. Contact the travel desk.": "لم يعد الدفع الإلكتروني متاحاً لهذا العرض. تواصل مع مكتب السفر.",
    "Online payment is unavailable in the quoted currency.": "الدفع الإلكتروني غير متاح بعملة العرض.",
    "The quote needs review before payment. Contact the travel desk.": "يحتاج العرض إلى المراجعة قبل الدفع. تواصل مع مكتب السفر.",
    "Payment mode has changed. Contact the travel desk.": "تغيّر وضع الدفع. تواصل مع مكتب السفر.",
    "Payment unavailable.": "الدفعة غير متاحة.",
    "Payment status is temporarily unavailable. Check again before paying.": "حالة الدفع غير متاحة مؤقتاً. تحقق مرة أخرى قبل الدفع.",
  };
  if (message && translations[message]) return translations[message];
  if (status === 429) return "محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.";
  if (status === 401) return "سجّل الدخول للمتابعة.";
  if (status === 404) return "الطلب غير متاح.";
  if (status === 413) return "الملف أو الطلب أكبر من المسموح به.";
  return status === 400 ? "تحقق من البيانات وأعد المحاولة." : "تعذر إكمال الطلب. حاول مجدداً.";
}

export async function api<T>(route: string, data?: unknown): Promise<T> {
  if (native && !origin) throw new Error("The agency server address is missing from this build.");
  const headers: Record<string, string> = {};
  const form = data instanceof FormData;
  if (data !== undefined && !form) headers["Content-Type"] = "application/json";
  if (native && bearer) headers.Authorization = "Bearer " + bearer;
  if (!native && data !== undefined) {
    if (!csrf) await loadSession();
    headers["X-CSRFToken"] = csrf;
  }
  let response: Response;
  try {
    response = await fetch(base + route, {
      method: data === undefined ? "GET" : "POST",
      headers,
      credentials: native ? "omit" : "same-origin",
      body: form ? data : data === undefined ? undefined : JSON.stringify(data),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiError(responseMessage(0), 0);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    if (response.status === 401 && route !== "login") {
      clearSession();
      window.dispatchEvent(new Event("travel-session-ended"));
    }
    throw new ApiError(responseMessage(response.status, result.error), response.status);
  }
  return result as T;
}

export async function apiBlob(route: string): Promise<Blob> {
  if (native && !origin) throw new Error("The agency server address is missing from this build.");
  const headers: Record<string, string> = {};
  if (native && bearer) headers.Authorization = "Bearer " + bearer;
  let response: Response;
  try {
    response = await fetch(base + route, {
      headers,
      credentials: native ? "omit" : "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiError(responseMessage(0), 0);
  }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new ApiError(responseMessage(response.status, result.error), response.status);
  }
  return response.blob();
}
export function remember(session: Session) {
  csrf = session.csrf || "";
  bearer = session.token || "";
}
export function clearSession() {
  csrf = "";
  bearer = "";
}
export async function loadSession() {
  const s = await api<Session>("session");
  if (!native) csrf = s.csrf || "";
  return s;
}
