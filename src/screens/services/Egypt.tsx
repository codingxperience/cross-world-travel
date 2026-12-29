import { useState } from 'react'
import { ArrowRight, Check, ChevronLeft, CircleQuestionMark, Headset, IdCard, ImageIcon, Plane, ShieldCheck, Tag, Ticket } from 'lucide-react'
import { useApprovalCountries } from './approvalCountries'
import './egypt-web.css'
import { EGYPT_APPROVAL } from '@/data/visas'
import { cn } from '@/lib/cn'
import type { TKey } from '@/lib/i18n'
import { PHOTOS } from '@/lib/images'
import type { EgyptApprovalPrice } from '@/mobile/api'
import { useLoad } from '@/mobile/Requests'
import { useAppState, useI18n, useLiveApp, useNav } from '@/state/store'
import { Button, IconButton } from '@/ui/Button'
import { CountryFlag } from '@/ui/CountryFlag'
import { SelectField } from '@/ui/Field'
import { Flag } from '@/ui/Flag'
import { Heading } from '@/ui/Heading'
import { Img } from '@/ui/Img'
import { Badge, Card } from '@/ui/Misc'
import { FLIP_RTL } from '@/ui/motion'
import { Screen, StickyFooter } from '@/ui/Screen'

const BENEFITS: { icon: typeof Plane; label: TKey }[] = [
  { icon: ShieldCheck, label: 'egypt.b1' },
  { icon: Plane, label: 'egypt.b2' },
  { icon: Tag, label: 'egypt.b3' },
]

const DOCUMENTS: TKey[] = ['egypt.doc1', 'egypt.doc2', 'egypt.doc3']

export function EgyptScreen({ web = false }: { web?: boolean }) {
  const live = useLiveApp()
  const { t, money, isRtl, L, lang } = useI18n()
  const { currency } = useAppState()
  const { countries, failed, retry } = useApprovalCountries(live)
  const { data, error: priceError, refresh: refreshPrice } = useLoad<{ prices: Partial<Record<'USD' | 'GBP', EgyptApprovalPrice>> }>(live ? 'approval-price' : null)
  const [nationality, setNationality] = useState('')
  const { pop, push } = useNav()
  const price = data?.prices[currency] ?? data?.prices.USD ?? data?.prices.GBP
  const displayPrice = price && new Intl.NumberFormat(lang, { style: 'currency', currency: price.currency, currencyDisplay: 'code' })

  const countryPicker = live && (
    <div className="mt-3 text-[13.5px]">
      {failed ? <p role="status">
        {L({ en: 'Eligibility is temporarily unavailable.', ar: 'قائمة الأهلية غير متاحة مؤقتاً.' })}{' '}
        <button onClick={retry} className="font-semibold text-orange-300">{L({ en: 'Try again', ar: 'إعادة المحاولة' })}</button>
      </p> : countries === null ? <p role="status">{L({ en: 'Checking passport countries…', ar: 'جارٍ تحميل دول جواز السفر…' })}</p>
        : countries.length === 0 ? <p role="status">{L({ en: 'Applications open when the desk publishes the eligible passport countries.', ar: 'تُفتح الطلبات عندما ينشر المكتب دول جواز السفر المؤهلة.' })}</p>
        : <SelectField
            label={L({ en: 'Passport country', ar: 'دولة جواز السفر' })}
            leading={nationality && <CountryFlag code={nationality} />}
            value={nationality}
            onChange={(event) => setNationality(event.target.value)}
          >
            <option value="">{L({ en: 'Choose a country', ar: 'اختر دولة' })}</option>
            {countries.map((code) => <option value={code} key={code}>{new Intl.DisplayNames([lang], { type: 'region' }).of(code)}</option>)}
          </SelectField>}
    </div>
  )
  const startButton = (
    <Button disabled={live && !countries?.includes(nationality)} onClick={() => push({ name: 'application', service: 'egypt', countryId: live ? nationality : 'egypt' })} className="max-w-full max-[374px]:grow max-[374px]:px-3 max-[374px]:text-sm" iconEnd={<ArrowRight className={cn('size-5', FLIP_RTL)} />}>
      {t('egypt.start')}
    </Button>
  )

  if (web) {
    const documentIcons = [IdCard, ImageIcon, Ticket]
    return (
      <Screen key="desktop" label={t('egypt.title')} className="egypt-web">
        <div className="egypt-overview">
          <header className="egypt-intro">
            <Img id={PHOTOS.sphinxKhafre} alt="" width={1200} height={500} priority className="absolute inset-0 size-full object-cover" />
            <Flag code="eg" className="relative size-9" />
            <h1>{t('egypt.title')}</h1>
            <p>{L({ en: 'Send your documents to the travel desk for review and track your application in My trips.', ar: 'أرسل مستنداتك إلى مكتب السفر لمراجعتها وتابع طلبك في «رحلاتي».' })}</p>
          </header>
          <section className="egypt-docs">
            <h2>{t('egypt.docs')}</h2>
            <ul>
              {DOCUMENTS.map((doc, index) => {
                const Icon = documentIcons[index]
                return <li key={doc}><Icon aria-hidden size={20} />{t(doc)}</li>
              })}
            </ul>
            <p>{L({ en: 'Upload one clear JPEG or PNG image for each document.', ar: 'ارفع صورة واضحة بصيغة JPEG أو PNG لكل مستند.' })}</p>
          </section>
        </div>
        <section className="egypt-eligibility">
          <h2><ShieldCheck size={24} aria-hidden />{L({ en: 'Passport eligibility', ar: 'أهلية جواز السفر' })}</h2>
          <p>{L({ en: 'Select the country that issued your passport. Only eligible countries are listed.', ar: 'اختر الدولة التي أصدرت جواز سفرك. تظهر في القائمة الدول المؤهلة فقط.' })}</p>
          {countryPicker}
          <div className="egypt-fee" aria-live="polite">
            <span>{t('egypt.fee')}</span>
            {!live ? <strong>{money(EGYPT_APPROVAL.fee)}</strong>
              : priceError ? <button onClick={refreshPrice}>{L({ en: 'Retry fee lookup', ar: 'إعادة تحميل الرسوم' })}</button>
              : price ? <strong><bdi>{displayPrice?.format(Number(price.amount))}</bdi></strong>
              : data ? L({ en: 'By quotation', ar: 'حسب عرض السعر' }) : L({ en: 'Checking…', ar: 'جارٍ التحميل…' })}
          </div>
          {startButton}
          <a href="#support"><Headset size={18} aria-hidden />{L({ en: 'Ask the travel desk', ar: 'اسأل مكتب السفر' })}</a>
        </section>
      </Screen>
    )
  }

  return (
    <Screen
      label={t('egypt.title')}
      footer={
        <StickyFooter className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[12px] text-fg-subtle">{t('egypt.fee')}</p>
            <p className="flex items-baseline gap-2">
              {live ? price
                ? <bdi className="text-[22px] font-semibold tabular-nums max-[374px]:text-lg">{displayPrice?.format(Number(price.amount))}</bdi>
                : <span className="text-sm text-fg-muted">{L({ en: 'Quote from the travel desk', ar: 'عرض سعر من مكتب السفر' })}</span>
                : <>
                    <span className="text-[22px] font-semibold tabular-nums">{money(EGYPT_APPROVAL.fee)}</span>
                    <span className="text-[13px] text-fg-subtle line-through tabular-nums">{money(EGYPT_APPROVAL.fullFee)}</span>
                  </>}
            </p>
          </div>
          {startButton}
        </StickyFooter>
      }
      className="pb-8"
    >
      <div className="relative h-[420px] overflow-hidden">
        <Img id={PHOTOS.sphinxKhafre} alt={t('egypt.title')} width={1800} height={760} priority className="absolute inset-0 size-full" />
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,23,0.55)_0%,rgba(5,11,23,0.05)_38%,#081226_100%)]" />
        <div className="absolute start-4 top-[calc(var(--sat)+8px)]">
          <IconButton label={t('common.back')} variant="onImage" onClick={pop}>
            <ChevronLeft className={FLIP_RTL} />
          </IconButton>
        </div>
        <div className="absolute inset-x-5 bottom-6">
          <Badge tone="solid">{live ? t('service.egypt') : t('egypt.kicker')}</Badge>
          <div className="mt-4 flex items-center gap-3">
            <Flag code="eg" className="size-8" />
            <Heading as="h1" size="xl" className="text-white">
              {t('egypt.title')}
            </Heading>
          </div>
          {!isRtl && (
            <p className="mt-1.5 text-[17px] font-bold text-orange-300" lang="ar" dir="rtl">
              الموافقة الأمنية لمصر
            </p>
          )}
        </div>
      </div>

      <div className="px-5">
        <p className="text-[19px] font-semibold leading-snug">{t('egypt.lead')}</p>
        <p className="mt-2 text-[14.5px] leading-relaxed text-fg-muted">{t('egypt.body')}</p>

        <ul className="mt-6 grid grid-cols-3 gap-2.5">
          {BENEFITS.map(({ icon: Icon, label }) => (
            <li key={label} className="flex flex-col items-center gap-2.5 rounded-[20px] border border-white/[0.07] bg-white/[0.035] px-2 py-4 text-center">
              <span className="grid size-10 place-items-center rounded-[13px] bg-brand-orange/14 text-orange-300">
                <Icon className="size-5" />
              </span>
              <span className="text-[12.5px] font-semibold leading-tight">{t(label)}</span>
            </li>
          ))}
        </ul>

        <Card className="mt-6 p-4">
          <div className="flex items-center gap-2.5">
            <CircleQuestionMark className="size-5 text-sky" />
            <h2 className="text-[15.5px] font-semibold">{t('egypt.who')}</h2>
          </div>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg-muted">{L({en:'Choose the country that issued your passport from the list of eligible countries.',ar:'اختر الدولة التي أصدرت جواز سفرك من قائمة الدول المؤهلة.'})}</p>
          {countryPicker}
        </Card>

        <h2 className="mb-3 mt-7 text-[16px] font-semibold">{t('egypt.docs')}</h2>
        <Card className="divide-y divide-white/[0.06]">
          {DOCUMENTS.map((doc) => (
            <div key={doc} className="flex items-center gap-3 px-4 py-3.5">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-success/15 text-success">
                <Check className="size-3.5" strokeWidth={3} />
              </span>
              <span className="text-[14px]">{t(doc)}</span>
            </div>
          ))}
        </Card>
      </div>
    </Screen>
  )
}
