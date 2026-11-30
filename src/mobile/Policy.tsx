import { useText } from "./ui";
export function Policy({ terms, remove }: { terms: boolean; remove: () => void }) {
  const t = useText();
  return (
    <article className="panel policy">
      <h1>{terms ? t("Terms of use", "شروط الاستخدام") : t("Privacy", "الخصوصية")}</h1>
      {terms ? (
        <>
          <h2>{t("Travel requests", "طلبات السفر")}</h2>
          <p>
            {t(
              "Submit accurate information for yourself or people who have authorised you. Your request starts a conversation with the travel desk. Availability and supplier conditions must be confirmed separately.",
              "أرسل معلومات دقيقة عنك أو عمّن فوّضك. يبدأ الطلب محادثة مع مكتب السفر. يتطلب التوفر وشروط المورد تأكيداً منفصلاً.",
            )}
          </p>
          <h2>{t("Quotes and payments", "العروض والمدفوعات")}</h2>
          <p>
            {t(
              "Review the total, currency, inclusions, expiry, cancellation and refund terms before accepting your quote. If online payment is offered, you pay the quoted total on Flutterwave. The travel desk confirms your booking after the supplier confirms availability. Contact the desk about payment, cancellation or a refund.",
              "راجع المبلغ الإجمالي والعملة والتفاصيل والصلاحية وشروط الإلغاء والاسترداد قبل قبول العرض. عند توفر الدفع الإلكتروني، تدفع المبلغ المحدد عبر Flutterwave. يؤكد مكتب السفر حجزك بعد تأكيد التوفر من المورد. تواصل مع المكتب بخصوص الدفع أو الإلغاء أو الاسترداد.",
            )}
          </p>
        </>
      ) : (
        <>
          <h2>{t("Your travel file", "ملف السفر")}</h2>
          <p>
            {t(
              "Cross World Travel uses your email and a password hash to manage your account. When you create a tester account, we save your name, mobile number and when you accepted the terms. The travel desk receives the service, destination, date, party size, messages, quote decisions, supplier confirmations and any photo you choose to send. The desk also receives your optional request contact phone, preferred currency, selected rooms or flight legs and filters.",
              "تستخدم كروس وورلد ترافل بريدك وبصمة مشفرة لكلمة المرور لإدارة حسابك. عند إنشاء حساب اختباري نحفظ اسمك ورقم جوالك ووقت موافقتك على الشروط. يتلقى المكتب نوع الخدمة والوجهة والتاريخ وعدد المسافرين والرسائل وقرارات العروض وتأكيدات الحجز والصورة التي ترسلها. يتلقى المكتب أيضاً هاتف التواصل الاختياري للطلب والعملة المفضلة وعدد الغرف أو مسار الرحلات وتفضيلاتها.",
            )}
          </p>
          <p>
            {t(
              "If you attach a passport photo to a travel enquiry, the authorised travel desk can download it from your travel file. PDFs shared by the desk for Egypt security approval are available to you after you sign in.",
              "إذا أرفقت صورة جواز السفر باستفسار سفر، يمكن لمكتب السفر المخوّل تنزيلها من ملف سفرك. يمكنك الاطلاع على ملفات PDF التي يشاركها المكتب للموافقة الأمنية لمصر بعد تسجيل الدخول.",
            )}
          </p>
          <p>
            {t(
              "For Egypt security approval, the authorised travel desk receives your name, passport nationality and number, date of birth, travel purpose, passport scan, personal photo and flight ticket. The desk uses these details to review and process your application.",
              "للموافقة الأمنية لمصر، يتلقى مكتب السفر المخوّل اسمك وجنسية جواز سفرك ورقمه وتاريخ ميلادك والغرض من السفر وصورة جواز السفر وصورتك الشخصية وتذكرة الطيران. تُستخدم هذه البيانات لمراجعة طلبك ومعالجته.",
            )}
          </p>
          <p>
            {t(
              "For an application for a child, the authorised travel desk also receives the submitting parent or guardian’s name, date of birth, relationship and travel permission declaration. When another adult will accompany the child, the desk receives that adult’s name to review the travel arrangements.",
              "عند التقديم لطفل، يتلقى مكتب السفر المخوّل أيضًا اسم الوالد أو الوصي القانوني وتاريخ ميلادهما وصلتهما بالطفل وإقرار الإذن بالسفر. إذا سافر الطفل برفقة شخص بالغ آخر، يتلقى المكتب اسمه لمراجعة ترتيبات السفر.",
            )}
          </p>
          <p>
            {t(
              "If you sign in with Google, we receive your Google account identifier, verified email address and name to create or recognise your travel account.",
              "عند تسجيل الدخول عبر Google، نتلقى معرّف حسابك وبريدك الإلكتروني المؤكد واسمك لإنشاء حساب السفر أو التعرف عليه.",
            )}
          </p>
          <p>
            {t(
              "You can add a profile photo. We store a resized copy privately for your account. You can replace or remove it from Profile. Photos and voice notes you send in Support are shared with the travel desk.",
              "يمكنك إضافة صورة إلى ملفك الشخصي. نحفظ نسخة مصغّرة خاصة بحسابك. يمكنك استبدالها أو إزالتها من ملفك الشخصي. يطّلع مكتب السفر على الصور والرسائل الصوتية التي ترسلها عبر الدعم.",
            )}
          </p>
          <h2>{t("Storage and access", "التخزين والوصول")}</h2>
          <p>
            {t(
              "Authorised agency staff can read requests. Hosting and email providers process information to run the service and deliver account links. The app stores your language, navigation and currency choices on your device. Browser sessions use essential cookies. On a phone, the app holds the sign-in token in memory. Network and sign-in identifiers are keyed before use in rate limits. This client includes no advertising or analytics SDK.",
              "يمكن للموظفين المخولين قراءة الطلبات. يعالج مزودو الاستضافة والبريد البيانات لتشغيل الخدمة وإرسال روابط الحساب. يحفظ التطبيق تفضيلات اللغة والتنقل والعملة على جهازك. يستخدم المتصفح ملفات ارتباط أساسية، ويحتفظ تطبيق الهاتف برمز الدخول في الذاكرة. تُحوَّل معرّفات الشبكة والدخول إلى بصمات بمفتاح لتقييد المحاولات. لا يتضمن التطبيق أدوات إعلانات أو تحليلات.",
            )}
          </p>
          <h2>{t("Online payments", "الدفع الإلكتروني")}</h2>
          <p>
            {t(
              "For online checkout, we send Flutterwave your email, the quote total and currency, and a payment reference. You enter payment details on Flutterwave's checkout page. Cross World stores the amount, currency, payment reference, provider transaction ID and payment status for support and reconciliation.",
              "عند الدفع الإلكتروني، نرسل إلى Flutterwave بريدك الإلكتروني ومبلغ العرض وعملته ومرجع الدفع. تُدخل معلومات الدفع في صفحة Flutterwave. تحتفظ كروس وورلد بالمبلغ والعملة ومرجع الدفع ومعرّف المعاملة وحالتها لأغراض الدعم والمطابقة المالية.",
            )}
          </p>
          <h2>{t("Keeping and deleting data", "الاحتفاظ بالبيانات وحذفها")}</h2>
          <p>
            {t(
              "Account deletion removes your account and travel file from the active database. Payment records kept for reconciliation are detached from your account. Previously delivered email and backups have separate retention periods. Account links expire after 30 minutes and sign-in sessions after eight hours.",
              "يحذف حذف الحساب بيانات حسابك وملف السفر من قاعدة البيانات النشطة. تُفصل سجلات الدفع المحتفظ بها للمطابقة المالية عن حسابك. للبريد المرسل والنسخ الاحتياطية فترات احتفاظ منفصلة. تنتهي روابط الحساب بعد ٣٠ دقيقة وجلسات الدخول بعد ثماني ساعات.",
            )}
          </p>
          <button className="text-button" onClick={remove}>
            {t("Delete account and travel data", "حذف الحساب وبيانات السفر")}
          </button>
        </>
      )}
      <h2>{t("Contact", "للتواصل")}</h2>
      <a href="mailto:cwt@crossworldtravelagency.com">cwt@crossworldtravelagency.com</a>
    </article>
  );
}
