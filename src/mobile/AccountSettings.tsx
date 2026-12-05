import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { KeyRound, LockKeyhole, LogOut, Mail, PenLine, Trash2, UserRound } from "lucide-react";
import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import { cn } from "@/lib/cn";
import { PasswordToggle } from "@/screens/welcome/Auth";
import { useToast } from "@/state/store";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/Field";
import { GoogleIcon } from "@/ui/Icons";
import { InternationalPhone } from "@/ui/InternationalPhone";
import { Badge, Card, ListRow } from "@/ui/Misc";
import { Sheet } from "@/ui/Overlay";
import { api, type AccountDetails } from "./api";
import { ProfileAvatar } from "./ProfileAvatar";
import { useLoad } from "./Requests";
import { DetailRow, ProfilePage, RowChevron, SettingsGroup } from "./sections";
import { useText } from "./ui";

const formatPhone = (value: string) => parsePhoneNumberFromString(value)?.formatInternational() ?? value;

function Alert({ children, tone = "danger" }: { children: ReactNode; tone?: "danger" | "success" }) {
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "rounded-2xl px-4 py-3 text-sm leading-relaxed",
        tone === "danger" ? "bg-danger/10 text-danger" : "bg-success/10 text-success",
      )}
    >
      {children}
    </p>
  );
}

function EditDetailsSheet({ open, details, onClose, onSaved }: {
  open: boolean;
  details: AccountDetails;
  onClose: () => void;
  onSaved: (details: AccountDetails) => void;
}) {
  const t = useText();
  const [name, setName] = useState(details.fullName);
  const [phone, setPhone] = useState(details.phone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(details.fullName);
    setPhone(details.phone);
    setError("");
  }, [open, details]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSaved(await api<AccountDetails>("profile/update", { fullName: name.trim(), phone }));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("Edit personal details", "تعديل البيانات الشخصية")}
      label={t("Edit personal details", "تعديل البيانات الشخصية")}
      footer={
        <Button block type="submit" form="account-details-form" loading={busy}>
          {t("Save details", "حفظ البيانات")}
        </Button>
      }
    >
      <form id="account-details-form" className="space-y-5 pb-1" onSubmit={(event) => void submit(event)}>
        <TextField
          label={t("Full name", "الاسم الكامل")}
          icon={<UserRound />}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="name"
          minLength={2}
          maxLength={150}
          required
          hint={t("As shown on your passport, so the desk can book in your name.", "كما يظهر في جواز سفرك، ليتمكن المكتب من الحجز باسمك.")}
        />
        <InternationalPhone
          label={t("Mobile number (optional)", "رقم الجوال (اختياري)")}
          initialValue={details.phone || undefined}
          onChange={setPhone}
        />
        <div className="flex gap-3 rounded-2xl bg-white/[0.04] px-4 py-3.5 text-[13px] leading-relaxed text-fg-muted">
          <LockKeyhole aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
          <p>
            {t(
              `Your sign-in email (${details.email}) can’t be changed here. Message the travel desk if you need to change it.`,
              `لا يمكن تغيير بريد تسجيل الدخول (${details.email}) من هنا. راسل مكتب السفر إذا احتجت إلى تغييره.`,
            )}
          </p>
        </div>
        {error && <Alert>{error}</Alert>}
      </form>
    </Sheet>
  );
}

function ChangePasswordSheet({ open, email, onClose, onChanged }: {
  open: boolean;
  email: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useText();
  const [current, setCurrent] = useState("");
  const [chosen, setChosen] = useState("");
  const [repeat, setRepeat] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mismatchMessage = t("The new passwords don’t match.", "كلمتا المرور الجديدتان غير متطابقتين.");
  const mismatch = Boolean(repeat) && repeat !== chosen;

  useEffect(() => {
    if (!open) return;
    setCurrent("");
    setChosen("");
    setRepeat("");
    setVisible(false);
    setError("");
    setNotice("");
  }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setNotice("");
    if (chosen !== repeat) {
      setError(mismatchMessage);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("profile/password", { currentPassword: current, newPassword: chosen });
      onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function emailLink() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("email", { email, purpose: "reset" });
      setNotice(t(
        `We’ve sent a reset link to ${email}. It works for 30 minutes.`,
        `أرسلنا رابط إعادة التعيين إلى ${email}. يعمل الرابط لمدة ٣٠ دقيقة.`,
      ));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const toggle = <PasswordToggle visible={visible} onToggle={() => setVisible((value) => !value)} />;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("Change password", "تغيير كلمة المرور")}
      label={t("Change password", "تغيير كلمة المرور")}
      footer={
        <Button block type="submit" form="account-password-form" loading={busy}>
          {t("Update password", "تحديث كلمة المرور")}
        </Button>
      }
    >
      <form id="account-password-form" className="space-y-5 pb-1" onSubmit={(event) => void submit(event)}>
        {/* Lets password managers file the new password under the right account. */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <TextField
          label={t("Current password", "كلمة المرور الحالية")}
          icon={<LockKeyhole />}
          type={visible ? "text" : "password"}
          autoComplete="current-password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          maxLength={256}
          required
          ltr
          trailing={toggle}
        />
        <TextField
          label={t("New password", "كلمة المرور الجديدة")}
          icon={<KeyRound />}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
          minLength={12}
          maxLength={256}
          required
          ltr
          hint={t("At least 12 characters. Avoid common words and your email address.", "١٢ حرفاً على الأقل. تجنب الكلمات الشائعة وعنوان بريدك الإلكتروني.")}
        />
        <TextField
          label={t("Confirm new password", "تأكيد كلمة المرور الجديدة")}
          icon={<KeyRound />}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
          minLength={12}
          maxLength={256}
          required
          ltr
          error={mismatch ? mismatchMessage : undefined}
        />
        <p className="text-[13px] leading-relaxed text-fg-muted">
          {t("You’ll stay signed in here. Other browsers and devices will be signed out.", "ستبقى مسجلاً للدخول هنا، وسيُسجَّل خروجك من المتصفحات والأجهزة الأخرى.")}
        </p>
        {error && <Alert>{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        <button
          type="button"
          disabled={busy}
          onClick={() => void emailLink()}
          className="text-start text-[13.5px] font-semibold text-orange-300 transition-colors hover:text-orange-200 disabled:opacity-60"
        >
          {t("Forgot your current password? Email me a reset link", "نسيت كلمة المرور الحالية؟ أرسل لي رابط إعادة التعيين")}
        </button>
      </form>
    </Sheet>
  );
}

function AddPasswordSheet({ open, email, onClose }: { open: boolean; email: string; onClose: () => void }) {
  const t = useText();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSent(false);
    setError("");
  }, [open]);

  async function send() {
    setBusy(true);
    setError("");
    try {
      await api("email", { email, purpose: "reset" });
      setSent(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t("Add a password", "إضافة كلمة مرور")}
      label={t("Add a password", "إضافة كلمة مرور")}
      footer={
        sent ? (
          <Button block variant="secondary" onClick={onClose}>{t("Done", "تم")}</Button>
        ) : (
          <Button block loading={busy} onClick={() => void send()}>{t("Email me a secure link", "أرسل لي رابطاً آمناً")}</Button>
        )
      }
    >
      <div className="space-y-4 pb-1">
        <p className="text-[14.5px] leading-relaxed text-fg-muted">
          {t(
            `You sign in with Google. To also sign in with your email and a password, we’ll send a secure link to ${email} where you can choose one.`,
            `تسجّل الدخول عبر Google. لتتمكن أيضاً من الدخول ببريدك الإلكتروني وكلمة مرور، سنرسل رابطاً آمناً إلى ${email} لتختار كلمة مرور.`,
          )}
        </p>
        {sent && <Alert tone="success">{t("Check your inbox. The link works for 30 minutes.", "تحقق من بريدك الوارد. يعمل الرابط لمدة ٣٠ دقيقة.")}</Alert>}
        {error && <Alert>{error}</Alert>}
      </div>
    </Sheet>
  );
}

/** Manage account: the traveller's personal details and how they sign in. */
export function AccountSettings({ onDetailsChange, onSignOut, onDelete, openPrivacy }: {
  onDetailsChange: (details: AccountDetails) => void;
  onSignOut: () => Promise<void>;
  onDelete: () => void;
  openPrivacy: () => void;
}) {
  const t = useText();
  const toast = useToast();
  const { data, error, refresh } = useLoad<AccountDetails>("profile");
  const [saved, setSaved] = useState<AccountDetails | null>(null);
  const [sheet, setSheet] = useState<"details" | "password" | "add-password" | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const details = saved ?? data;
  const title = t("Manage account", "إدارة الحساب");
  const close = () => setSheet(null);

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await onSignOut();
    } catch (failure) {
      setSignOutError((failure as Error).message);
      setSigningOut(false);
    }
  }

  if (!details) {
    return (
      <ProfilePage title={title}>
        <Card className="mt-6 p-5">
          {error ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-fg-muted">
              <span>{error}</span>
              <Button size="sm" variant="secondary" onClick={refresh}>{t("Try again", "إعادة المحاولة")}</Button>
            </div>
          ) : (
            <div role="status" aria-label={t("Loading your account", "جارٍ تحميل حسابك")} className="space-y-3">
              <span className="block h-4 w-1/3 animate-pulse rounded-full bg-white/[0.08]" />
              <span className="block h-4 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
              <span className="block h-4 w-1/2 animate-pulse rounded-full bg-white/[0.06]" />
            </div>
          )}
        </Card>
      </ProfilePage>
    );
  }

  const memberSince = new Intl.DateTimeFormat(t("en-GB", "ar"), { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(details.memberSince + "T12:00:00Z"),
  );
  const notAdded = <span className="font-normal text-fg-subtle">{t("Not added", "غير مضاف")}</span>;

  return (
    <ProfilePage
      title={title}
      intro={t("Your personal details and how you sign in to Cross World.", "بياناتك الشخصية وطريقة تسجيل دخولك إلى كروس وورلد.")}
    >
      <div className="mt-6 flex justify-center">
        <ProfileAvatar key={details.email} name={details.fullName || details.email.split("@")[0]} />
      </div>

      <SettingsGroup
        title={t("Personal details", "البيانات الشخصية")}
        action={
          <button
            type="button"
            onClick={() => setSheet("details")}
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-orange-300 transition-colors hover:text-orange-200"
          >
            <PenLine aria-hidden className="size-3.5" />
            {t("Edit", "تعديل")}
          </button>
        }
      >
        <dl className="divide-y divide-white/[0.06]">
          <DetailRow label={t("Full name", "الاسم الكامل")}>{details.fullName ? <bdi>{details.fullName}</bdi> : notAdded}</DetailRow>
          <DetailRow label={t("Email", "البريد الإلكتروني")} hint={t("Used to sign in", "يُستخدم لتسجيل الدخول")}>
            <bdi dir="ltr" className="break-all">{details.email}</bdi>
          </DetailRow>
          <DetailRow label={t("Mobile", "الجوال")}>{details.phone ? <bdi dir="ltr">{formatPhone(details.phone)}</bdi> : notAdded}</DetailRow>
          <DetailRow label={t("Member since", "عضو منذ")}>{memberSince}</DetailRow>
        </dl>
      </SettingsGroup>

      <SettingsGroup title={t("Sign-in & security", "تسجيل الدخول والأمان")}>
        {details.passwordSignIn ? (
          <ListRow
            icon={<KeyRound />}
            title={t("Change password", "تغيير كلمة المرور")}
            subtitle={t("Signs you out on your other devices", "يسجّل خروجك من أجهزتك الأخرى")}
            trailing={<RowChevron />}
            onClick={() => setSheet("password")}
          />
        ) : (
          <ListRow
            icon={<KeyRound />}
            title={t("Add a password", "إضافة كلمة مرور")}
            subtitle={t("Also sign in with your email", "سجّل الدخول ببريدك الإلكتروني أيضاً")}
            trailing={<RowChevron />}
            onClick={() => setSheet("add-password")}
          />
        )}
        <ListRow
          icon={<Mail />}
          title={t("Email and password", "البريد الإلكتروني وكلمة المرور")}
          trailing={details.passwordSignIn ? <Badge tone="success" dot>{t("On", "مفعّل")}</Badge> : <Badge>{t("Off", "غير مفعّل")}</Badge>}
        />
        <ListRow
          icon={<GoogleIcon className="size-[19px]" />}
          title="Google"
          trailing={details.googleSignIn ? <Badge tone="success" dot>{t("Connected", "متصل")}</Badge> : <Badge>{t("Not connected", "غير متصل")}</Badge>}
        />
      </SettingsGroup>

      <div className="mt-10 space-y-3">
        <Button block variant="secondary" icon={<LogOut className="size-5" />} loading={signingOut} onClick={() => void signOut()}>
          {t("Sign out", "تسجيل الخروج")}
        </Button>
        {signOutError && <Alert>{signOutError}</Alert>}
        <Button block variant="ghost" icon={<Trash2 className="size-5" />} className="text-danger hover:text-danger" onClick={onDelete}>
          {t("Delete account", "حذف الحساب")}
        </Button>
      </div>

      <p className="mt-8 text-center text-[12.5px] leading-relaxed text-fg-subtle">
        {t("We share your details with the travel desk only to arrange your trips.", "نشارك بياناتك مع مكتب السفر فقط لترتيب رحلاتك.")}{" "}
        <button type="button" onClick={openPrivacy} className="font-semibold text-fg-muted underline-offset-4 hover:text-fg hover:underline">
          {t("Privacy policy", "سياسة الخصوصية")}
        </button>
      </p>

      <EditDetailsSheet
        open={sheet === "details"}
        details={details}
        onClose={close}
        onSaved={(next) => {
          setSaved(next);
          onDetailsChange(next);
          close();
          toast(t("Personal details saved", "تم حفظ البيانات الشخصية"));
        }}
      />
      <ChangePasswordSheet
        open={sheet === "password"}
        email={details.email}
        onClose={close}
        onChanged={() => {
          close();
          toast(t("Password updated. Other devices are signed out.", "تم تحديث كلمة المرور وتسجيل الخروج من الأجهزة الأخرى."));
        }}
      />
      <AddPasswordSheet open={sheet === "add-password"} email={details.email} onClose={close} />
    </ProfilePage>
  );
}
