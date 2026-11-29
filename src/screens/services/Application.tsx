import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, CalendarDays, Check, FileText, IdCard, ImageIcon, LockKeyhole, CloudUpload, UserRound } from 'lucide-react'
import { CAIRO_QUERY, USER } from '@/data/demo'
import type { Application } from '@/data/types'
import { EGYPT_APPROVAL, getVisaCountry, NATIONALITIES } from '@/data/visas'
import { cn } from '@/lib/cn'
import { fromToday } from '@/lib/dates'
import type { TKey } from '@/lib/i18n'
import { api, ApiError, type Detail, type EgyptApprovalPrice, type Trip } from '@/mobile/api'
import { mediaFeedback, prepareBrowserPhoto } from '@/mobile/media'
import { useLoad } from '@/mobile/Requests'
import { useAppState, useDispatch, useI18n, useNav } from '@/state/store'
import { Button } from '@/ui/Button'
import { Chip } from '@/ui/Controls'
import { PickerField, TextField } from '@/ui/Field'
import { Flag } from '@/ui/Flag'
import { Heading } from '@/ui/Heading'
import { Card } from '@/ui/Misc'
import { EASE_OUT, FLIP_RTL } from '@/ui/motion'
import { Screen, ScreenHeader, StickyFooter } from '@/ui/Screen'
import { DatesSheet } from '../flights/parts'
import { applicationInfo, StatusTimeline } from './status'

type DocKey = 'passport' | 'photo' | 'residence' | 'ticket'
type Upload = { progress: number; done: boolean }

const DOCS: { key: DocKey; label: TKey; icon: typeof FileText; file: string; optional?: boolean }[] = [
  { key: 'passport', label: 'app.upload.passport', icon: IdCard, file: 'passport_ahmed_mohamed.pdf · 1.2 MB' },
  { key: 'photo', label: 'app.upload.photo', icon: ImageIcon, file: 'photo_white_background.jpg · 640 KB' },
  { key: 'residence', label: 'app.upload.residence', icon: FileText, file: 'uk_residence_permit.pdf · 860 KB', optional: true },
]

const PURPOSES: TKey[] = ['purpose.tourism', 'purpose.family', 'purpose.business']
const PURPOSE_VALUES = ['tourism', 'family', 'business'] as const
const MAX_DOCUMENT_BYTES = 1_048_576

type LiveApplication = {
  fullName: string | null
  countries: string[]
  openStatus: (id: string) => void
}

function reference(prefix: string) {
  return `${prefix}-${Math.floor(10_000 + Math.random() * 90_000)}`
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3 text-[13.5px]">
      <span className="text-fg-muted">{label}</span>
      <span className="text-end font-medium">{value}</span>
    </div>
  )
}

export function ApplicationScreen({ service, countryId, live }: { service: 'egypt' | 'visa'; countryId: string; live?: LiveApplication }) {
  const { t, tp, L, money, date, lang } = useI18n()
  const { pop, reset } = useNav()
  const { cards, defaultCardId } = useAppState()
  const dispatch = useDispatch()
  const isEgypt = service === 'egypt'
  const docs = isEgypt ? [...DOCS.filter(doc => doc.key !== 'residence'), { key: 'ticket' as const, label: 'egypt.doc3' as const, icon: FileText, file: 'flight-ticket.jpg' }] : DOCS
  const visaCountry = getVisaCountry(countryId)
  const country = isEgypt ? EGYPT_APPROVAL : visaCountry
  const fullFee = isEgypt ? EGYPT_APPROVAL.fullFee : (visaCountry?.fee ?? 0)
  const fee = isEgypt ? EGYPT_APPROVAL.fee : fullFee

  const [step, setStep] = useState(0)
  const [fullName, setFullName] = useState(live ? live.fullName ?? '' : USER.name)
  const [nationality, setNationality] = useState<string>(isEgypt && live ? countryId.toLowerCase() : 'gb')
  const [passport, setPassport] = useState(live ? '' : 'P04521873')
  const [dob, setDob] = useState(live ? '' : '12/04/1990')
  const [travelDate, setTravelDate] = useState(live ? fromToday(0) : isEgypt ? CAIRO_QUERY.depart : fromToday(30))
  const [purpose, setPurpose] = useState<TKey>('purpose.tourism')
  const [uploads, setUploads] = useState<Partial<Record<DocKey, Upload>>>({})
  const [datesOpen, setDatesOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [created, setCreated] = useState<Application | null>(null)
  const [documents, setDocuments] = useState<Partial<Record<DocKey, { file: File; name: string }>>>({})
  const [preparing, setPreparing] = useState<DocKey | null>(null)
  const [notice, setNotice] = useState('')
  const [clientId] = useState(() => live ? crypto.randomUUID() : '')
  const { data: priceData, error: priceError, refresh: refreshPrice } =
    useLoad<{ price: EgyptApprovalPrice | null }>(live && step === 2 ? 'approval-price' : null)
  const timers = useRef<number[]>([])

  useEffect(() => () => timers.current.forEach((timer) => window.clearInterval(timer)), [])

  const card = cards.find((c) => c.id === defaultCardId) ?? cards[0]
  const serviceTitle = isEgypt ? t('egypt.title') : `${L(country?.name ?? { en: '', ar: '' })} · ${L(visaCountry?.type ?? { en: '', ar: '' })}`
  const uploadedCount = docs.filter((doc) => live ? documents[doc.key] : uploads[doc.key]?.done).length
  const validIdentity = live
    ? /^[A-Z0-9]{3,20}$/.test(passport) && dob >= '1900-01-01' && dob <= fromToday(0)
    : passport.trim().length >= 6 && /^\d{2}\/\d{2}\/\d{4}$/.test(dob)
  const detailsValid = fullName.trim().length > 1 && validIdentity
  const docsValid = live ? uploadedCount === 3 && !preparing : !!uploads.passport?.done && !!uploads.photo?.done && (!isEgypt || !!uploads.ticket?.done)
  const countryNames = new Intl.DisplayNames([lang], { type: 'region' })
  const price = priceData?.price
  const displayedFee = price
    ? new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', currencyDisplay: 'code' }).format(Number(price.amount))
    : null

  async function chooseDocument(key: DocKey, file: File) {
    setPreparing(key)
    setNotice('')
    try {
      const image = await prepareBrowserPhoto(file, false, MAX_DOCUMENT_BYTES)
      setDocuments((current) => ({ ...current, [key]: { file: image, name: file.name } }))
    } catch (error) {
      setNotice(L(mediaFeedback(error, 'photo')))
    } finally {
      setPreparing(null)
    }
  }

  async function submitLive() {
    if (!priceData || submitting || !docsValid) return
    setSubmitting(true)
    setNotice('')
    const upload = new FormData()
    upload.set('details', JSON.stringify({
      clientId, service: 'approval', destination: L(EGYPT_APPROVAL.name),
      departure: travelDate, travellers: 1, preferredCurrency: 'USD',
    }))
    upload.set('nationality', nationality.toUpperCase())
    upload.set('applicant', JSON.stringify({
      fullName: fullName.trim(), passport, birthDate: dob,
      purpose: PURPOSE_VALUES[PURPOSES.indexOf(purpose)], priceId: priceData.price?.id ?? null,
    }))
    for (const { key } of docs) {
      const item = documents[key]
      if (item) upload.set(key, item.file, key + '.jpg')
    }
    try {
      const result = await api<Trip & { reference: string }>('approval', upload)
      const submittedAt = Date.parse(result.created)
      setCreated({ id: result.id, ref: result.reference, applicant: fullName, service, countryId,
        status: 'submitted', fee: Number(priceData.price?.amount ?? 0), submittedAt, updatedAt: submittedAt, travelDate, isNew: true })
      setStep(3)
      if (price?.checkout) {
        const route = 'trips/' + result.id
        try {
          const { quote } = await api<Detail>(route)
          if (quote?.amount === price.amount && quote.currency === price.currency && quote.payment?.available
            && quote.payment.test === (price.checkout === 'test')) {
            await api(route + '/accept', { quoteId: quote.id })
            const payment = await api<{ checkoutUrl?: string }>(route + '/payment/start', { quoteId: quote.id })
            if (payment.checkoutUrl) {
              window.location.assign(payment.checkoutUrl)
              return
            }
          }
        } catch {
          // The submitted application and payment status are available in My trips.
        }
        setNotice(L({ en: 'Your application was saved. Open it in My trips to check payment.', ar: 'حُفظ طلبك. افتحه في رحلاتي للتحقق من الدفع.' }))
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) refreshPrice()
      setNotice(error instanceof Error ? error.message : L({ en: 'Could not submit your application.', ar: 'تعذّر إرسال الطلب.' }))
    } finally {
      setSubmitting(false)
    }
  }

  const upload = (key: DocKey) => {
    let progress = 0
    setUploads((current) => ({ ...current, [key]: { progress: 0, done: false } }))
    const timer = window.setInterval(() => {
      progress = Math.min(100, progress + 14 + Math.random() * 20)
      setUploads((current) => ({ ...current, [key]: { progress: Math.round(progress), done: progress >= 100 } }))
      if (progress >= 100) window.clearInterval(timer)
    }, 170)
    timers.current.push(timer)
  }

  const submit = () => {
    setSubmitting(true)
    const timer = window.setTimeout(() => {
      const application: Application = {
        id: `ap-${Date.now()}`,
        ref: reference(isEgypt ? 'EA' : 'VA'),
        service,
        countryId,
        applicant: fullName,
        status: 'submitted',
        fee,
        submittedAt: Date.now(),
        updatedAt: Date.now(),
        travelDate,
        isNew: true,
      }
      dispatch({ type: 'ADD_APPLICATION', application })
      setCreated(application)
      setSubmitting(false)
      setStep(3)
    }, 1700)
    timers.current.push(timer)
  }

  const next = () => {
    setNotice('')
    if (step === 0 && detailsValid) setStep(1)
    else if (step === 1 && docsValid) setStep(2)
    else if (step === 2) {
      if (live) void submitLive()
      else submit()
    }
  }

  const stepTitles: TKey[] = ['app.details', 'app.documents', 'app.review']
  const canContinue = step === 0 ? detailsValid : step === 1 ? docsValid : !live || Boolean(priceData && !priceError)
  const plainReview = L({ en: 'Review application', ar: 'مراجعة الطلب' })

  const footer =
    step < 3 ? (
      <StickyFooter>
        {step === 1 && !docsValid && <p className="mb-2.5 text-center text-[12.5px] text-fg-subtle">{isEgypt ? L({en:'Attach your passport, personal photo and flight ticket to continue.',ar:'أرفق جواز السفر وصورتك وتذكرة الطيران للمتابعة.'}) : t('app.upload.needed')}</p>}
        <Button
          block
          onClick={next}
          disabled={!canContinue}
          loading={submitting}
          icon={step === 2 ? <LockKeyhole className="size-[18px]" /> : undefined}
          iconEnd={step < 2 ? <ArrowRight className={cn('size-5', FLIP_RTL)} /> : undefined}
        >
          {step === 2
            ? live
              ? price?.checkout && displayedFee ? t('app.submit', { amount: displayedFee }) : L({ en: 'Submit application', ar: 'إرسال الطلب' })
              : t('app.submit', { amount: money(fee) })
            : t('common.continue')}
        </Button>
      </StickyFooter>
    ) : (
      <StickyFooter className="space-y-2">
        <Button block disabled={submitting} onClick={() => {
          if (!created) return
          if (live) live.openStatus(created.id)
          else reset('trips', [{ name: 'applicationStatus', id: created.id }])
        }}>
          {t('app.track')}
        </Button>
        <Button block variant="ghost" size="md" disabled={submitting} onClick={() => reset('explore')}>
          {t('app.backHome')}
        </Button>
      </StickyFooter>
    )

  return (
    <Screen
      label={serviceTitle}
      header={
        <ScreenHeader
          title={isEgypt ? t('egypt.title') : L(country?.name ?? { en: '', ar: '' })}
          subtitle={step < 3 ? t('app.step', { n: step + 1, total: 3 }) : undefined}
          hideBack={step === 3}
          onBack={step > 0 && step < 3 ? () => setStep(step - 1) : pop}
        />
      }
      footer={footer}
      className="px-5 pb-8 pt-2"
    >
      {step < 3 && (
        <>
          <div className="flex gap-1.5" aria-hidden>
            {[0, 1, 2].map((index) => (
              <span key={index} className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                <motion.span className="block h-full origin-left rounded-full bg-brand-orange rtl:origin-right" initial={false} animate={{ scaleX: index <= step ? 1 : 0 }} transition={{ duration: 0.45, ease: EASE_OUT }} />
              </span>
            ))}
          </div>
          <div className="mt-5 flex items-center gap-3">
            {country && <Flag code={country.flag} className="size-9" />}
            <Heading as="h2" size="lg">
              {step === 2 && live && !price?.checkout ? plainReview : t(stepTitles[step])}
            </Heading>
          </div>
        </>
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE_OUT }}>
          {step === 0 && (
            <div className="mt-6 space-y-4">
              <TextField label={t('app.fullName')} icon={<UserRound />} value={fullName} maxLength={120} onChange={(event) => setFullName(event.target.value)} autoComplete="name" />
              <div>
                <p className="mb-2 text-[13px] font-medium text-fg-muted">{t('app.nationality')}</p>
                <div className="flex flex-wrap gap-2">
                  {(live
                    ? live.countries.map((code) => ({ id: code.toLowerCase(), label: countryNames.of(code) ?? code }))
                    : NATIONALITIES.map((option) => ({ id: option.id, label: L(option.name) }))).map(({ id, label }) => (
                    <Chip key={id} selected={nationality === id} onClick={() => setNationality(id)}>
                      {label}
                    </Chip>
                  ))}
                </div>
              </div>
              <TextField label={t('app.passportNo')} icon={<IdCard />} value={passport} maxLength={20} onChange={(event) => setPassport(event.target.value.toUpperCase())} ltr />
              <TextField label={t('app.dob')} value={dob} onChange={(event) => setDob(event.target.value)} {...(live ? { type: 'date', min: '1900-01-01', max: fromToday(0), autoComplete: 'bday' } : { placeholder: 'DD/MM/YYYY', inputMode: 'numeric' })} ltr />
              <PickerField
                className="w-full"
                label={t('app.travelDate')}
                icon={<CalendarDays />}
                value={date(travelDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
                onClick={() => setDatesOpen(true)}
              />
              <div>
                <p className="mb-2 text-[13px] font-medium text-fg-muted">{t('app.purpose')}</p>
                <div className="flex flex-wrap gap-2">
                  {PURPOSES.map((option) => (
                    <Chip key={option} selected={purpose === option} onClick={() => setPurpose(option)}>
                      {t(option)}
                    </Chip>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="mt-6 space-y-3">
              {docs.map((doc) => {
                const state = uploads[doc.key]
                const Icon = doc.icon
                if (live) {
                  const document = documents[doc.key]
                  return (
                    <label key={doc.key} className={cn(
                      'relative flex w-full cursor-pointer items-center gap-3.5 rounded-[22px] border p-4 text-start transition-colors focus-within:ring-2 focus-within:ring-orange-300',
                      document ? 'border-success/35 bg-success/[0.06]' : 'border-dashed border-white/15 bg-white/[0.03] hover:bg-white/[0.05]',
                    )}>
                      <span className={cn('grid size-11 shrink-0 place-items-center rounded-[14px]', document ? 'bg-success/15 text-success' : 'bg-white/[0.06] text-fg-muted')}>
                        {document ? <Check className="size-5" strokeWidth={2.5} /> : <Icon className="size-5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold">{t(doc.label)}</span>
                        <span className="mt-0.5 block truncate text-[12.5px] text-fg-muted" dir="auto">
                          {preparing === doc.key ? L({ en: 'Preparing image…', ar: 'جارٍ تجهيز الصورة…' }) : document?.name ?? L({ en: 'Tap to upload · JPEG or PNG', ar: 'اضغط للرفع · JPEG أو PNG' })}
                        </span>
                      </span>
                      {document ? <span className="text-[12.5px] font-semibold text-orange-300">{t('app.upload.replace')}</span> : <CloudUpload className="size-5 shrink-0 text-fg-subtle" />}
                      <input aria-label={t(doc.label)} type="file" accept="image/jpeg,image/png" className="sr-only" disabled={Boolean(preparing)} onChange={(event) => {
                        const file = event.currentTarget.files?.[0]
                        event.currentTarget.value = ''
                        if (file) void chooseDocument(doc.key, file)
                      }} />
                    </label>
                  )
                }
                return (
                  <button
                    key={doc.key}
                    type="button"
                    onClick={() => upload(doc.key)}
                    disabled={!!state && !state.done}
                    className={cn(
                      'flex w-full items-center gap-3.5 rounded-[22px] border p-4 text-start transition-colors',
                      state?.done ? 'border-success/35 bg-success/[0.06]' : 'border-dashed border-white/15 bg-white/[0.03] hover:bg-white/[0.05]',
                    )}
                  >
                    <span className={cn('grid size-11 shrink-0 place-items-center rounded-[14px]', state?.done ? 'bg-success/15 text-success' : 'bg-white/[0.06] text-fg-muted')}>
                      {state?.done ? <Check className="size-5" strokeWidth={2.5} /> : <Icon className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[15px] font-semibold">
                        {t(doc.label)}
                        {doc.optional && <span className="text-[11.5px] font-medium text-fg-subtle">· {t('common.optional')}</span>}
                      </span>
                      {state && !state.done ? (
                        <span className="mt-2 block">
                          <span className="block h-1.5 overflow-hidden rounded-full bg-white/10">
                            <motion.span className="block h-full rounded-full bg-brand-orange" animate={{ width: `${state.progress}%` }} transition={{ duration: 0.18 }} />
                          </span>
                          <span className="mt-1.5 block text-[12px] text-fg-muted">{t('app.upload.uploading', { p: state.progress })}</span>
                        </span>
                      ) : (
                        <span className="mt-0.5 block truncate text-[12.5px] text-fg-muted" dir={state?.done ? 'ltr' : undefined}>
                          {state?.done ? doc.file : t('app.upload.tap')}
                        </span>
                      )}
                    </span>
                    {state?.done ? (
                      <span className="text-[12.5px] font-semibold text-orange-300">{t('app.upload.replace')}</span>
                    ) : (
                      !state && <CloudUpload className="size-5 text-fg-subtle" />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {step === 2 && (
            <div className="mt-6 space-y-4">
              <Card className="divide-y divide-white/[0.06]">
                <Row label={t('app.service')} value={isEgypt ? t('egypt.title') : L(visaCountry?.type ?? { en: '', ar: '' })} />
                <Row label={t('app.destination')} value={L(country?.name ?? { en: '', ar: '' })} />
                <Row label={t('app.applicant')} value={fullName} />
                <Row label={t('app.nationality')} value={countryNames.of(nationality.toUpperCase())} />
                <Row label={t('app.passportNo')} value={<span dir="ltr">{passport}</span>} />
                <Row label={t('app.travelDate')} value={date(travelDate, { day: 'numeric', month: 'long', year: 'numeric' })} />
                <Row label={t('app.purpose')} value={t(purpose)} />
                <Row label={t('app.documents')} value={tp('app.documentsCount', uploadedCount)} />
              </Card>
              {live ? (
                <Card className="p-4" aria-live="polite">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[15px] font-semibold">{t('app.fee')}</span>
                    {displayedFee && <bdi className="text-[20px] font-semibold tabular-nums">{displayedFee}</bdi>}
                  </div>
                  <p className="mt-2 text-[13px] text-fg-muted">
                    {priceError || (displayedFee
                      ? price?.checkout === 'test'
                        ? L({ en: 'Test checkout. No money is collected.', ar: 'دفع تجريبي. لن يُحصّل أي مبلغ.' })
                        : price?.checkout
                          ? L({ en: 'Pay this service fee securely on Flutterwave.', ar: 'ادفع رسوم الخدمة بأمان عبر Flutterwave.' })
                          : L({ en: 'The travel desk will send payment instructions.', ar: 'سيرسل مكتب السفر تعليمات الدفع.' })
                      : priceData
                        ? L({ en: 'The travel desk will send a quote for your application.', ar: 'سيرسل مكتب السفر عرض سعر لطلبك.' })
                        : L({ en: 'Checking the current service fee…', ar: 'جارٍ تحميل رسوم الخدمة الحالية…' }))}
                  </p>
                  {priceError && <Button size="sm" variant="ghost" onClick={refreshPrice}>{L({ en: 'Try again', ar: 'إعادة المحاولة' })}</Button>}
                </Card>
              ) : <Card className="p-4">
                <div className="flex justify-between text-[13.5px]">
                  <span className="text-fg-muted">{t('app.fee')}</span>
                  <span className="font-medium tabular-nums">{money(fullFee)}</span>
                </div>
                {isEgypt && (
                  <div className="mt-2.5 flex justify-between text-[13.5px]">
                    <span className="text-fg-muted">{t('app.discount')}</span>
                    <span className="font-medium tabular-nums text-success">−{money(fullFee - fee)}</span>
                  </div>
                )}
                <div className="mt-4 flex items-center justify-between border-t border-white/[0.07] pt-4">
                  <span className="text-[15px] font-semibold">{t('common.total')}</span>
                  <span className="text-[20px] font-semibold tabular-nums">{money(fee)}</span>
                </div>
                <p className="mt-3 text-[12px] leading-relaxed text-fg-subtle">{t('app.govFees')}</p>
              </Card>}
              {!live && card && (
                <p className="flex items-center justify-center gap-2 text-[12.5px] text-fg-muted">
                  <LockKeyhole className="size-3.5" />
                  {t('pay.card', { brand: card.brand, last4: card.last4 })}
                </p>
              )}
            </div>
          )}

          {step === 3 && created && (
            <div className="pt-6 text-center">
              <motion.span
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                className="mx-auto grid size-20 place-items-center rounded-full bg-success/15 text-success ring-8 ring-success/[0.06]"
              >
                <Check className="size-9" strokeWidth={2.75} />
              </motion.span>
              <Heading as="h2" size="xl" className="mt-6">
                {t('app.submitted')}
              </Heading>
              <p className="mx-auto mt-3 max-w-[300px] text-[14.5px] leading-relaxed text-fg-muted">{live ? L({ en: 'Track your application and check for updates from the travel desk here in the app.', ar: 'تابع طلبك واطّلع على تحديثات مكتب السفر هنا في التطبيق.' }) : t('app.submittedBody')}</p>
              <Card className="mt-7 p-4 text-start">
                <div className="mb-5 flex items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
                  <div className="flex items-center gap-3">
                    <Flag code={applicationInfo(created).flag} className="size-9" />
                    <div>
                      <p className="text-[14.5px] font-semibold">{L(applicationInfo(created).title)}</p>
                      <p className="text-[12px] text-fg-subtle">{t('app.ref')}</p>
                    </div>
                  </div>
                  <span className="text-[15px] font-semibold tracking-[0.06em]" dir="ltr">
                    {created.ref}
                  </span>
                </div>
                <StatusTimeline application={created} />
              </Card>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
      {notice && <p className="mt-4 text-sm text-danger" role="alert">{notice}</p>}

      <DatesSheet open={datesOpen} onClose={() => setDatesOpen(false)} mode="single" start={travelDate} onApply={(value) => setTravelDate(value)} />
    </Screen>
  )
}
