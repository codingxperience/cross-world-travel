import { useState } from 'react'
import { useApprovalCountries } from './approvalCountries'
import { ArrowRight, Check, ChevronLeft, CircleQuestionMark, Plane, ShieldCheck, Tag } from 'lucide-react'
import { EGYPT_APPROVAL } from '@/data/visas'
import { cn } from '@/lib/cn'
import type { TKey } from '@/lib/i18n'
import { PHOTOS } from '@/lib/images'
import type { EgyptApprovalPrice } from '@/mobile/api'
import { useLoad } from '@/mobile/Requests'
import { useAppState, useI18n, useLiveApp, useNav } from '@/state/store'
import { Button, IconButton } from '@/ui/Button'
import { CountryFlag } from '@/ui/CountryFlag'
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
  const { data } = useLoad<{ prices: Partial<Record<'USD' | 'GBP', EgyptApprovalPrice>> }>(live ? 'approval-price' : null)
  const [nationality, setNationality] = useState('')
  const { pop, push } = useNav()
  const price = data?.prices[currency] ?? data?.prices.USD ?? data?.prices.GBP
  const displayPrice = price && new Intl.NumberFormat(lang, { style: 'currency', currency: price.currency, currencyDisplay: 'code' })

  return (
    <Screen
      label={t('egypt.title')}
      surfaceClassName="travel-egypt-surface"
      footer={
        <StickyFooter className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[12px] text-fg-subtle">{t('egypt.fee')}</p>
            <p className="flex items-baseline gap-2">
              {live ? price
                ? <bdi className="text-[22px] font-semibold tabular-nums">{displayPrice?.format(Number(price.amount))}</bdi>
                : <span className="text-sm text-fg-muted">{L({ en: 'Quote from the travel desk', ar: 'عرض سعر من مكتب السفر' })}</span>
                : <>
                    <span className="text-[22px] font-semibold tabular-nums">{money(EGYPT_APPROVAL.fee)}</span>
                    <span className="text-[13px] text-fg-subtle line-through tabular-nums">{money(EGYPT_APPROVAL.fullFee)}</span>
                  </>}
            </p>
          </div>
          <Button disabled={live && !countries?.includes(nationality)} onClick={() => push({ name: 'application', service: 'egypt', countryId: live ? nationality : 'egypt' })} className="shrink-0" iconEnd={<ArrowRight className={cn('size-5', FLIP_RTL)} />}>
            {t('egypt.start')}
          </Button>
        </StickyFooter>
      }
      className="pb-8 wide-egypt-screen"
    >
      <div className="relative h-[420px] overflow-hidden wide-panoramic-hero wide-egypt-hero">
        <Img id={PHOTOS.sphinxKhafre} alt={t('egypt.title')} width={1800} height={760} priority className="absolute inset-0 size-full" />
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,23,0.55)_0%,rgba(5,11,23,0.05)_38%,#081226_100%)]" />
        {!web && <div className="absolute start-4 top-[calc(var(--sat)+8px)]">
          <IconButton label={t('common.back')} variant="onImage" onClick={pop}>
            <ChevronLeft className={FLIP_RTL} />
          </IconButton>
        </div>}
        <div className="absolute inset-x-5 bottom-6 wide-panoramic-copy">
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

      <div className="px-5 wide-egypt-content">
        <p className="text-[19px] font-semibold leading-snug">{t('egypt.lead')}</p>
        <p className="mt-2 text-[14.5px] leading-relaxed text-fg-muted">{t('egypt.body')}</p>

        <ul className="mt-6 grid grid-cols-3 gap-2.5 wide-egypt-benefits">
          {BENEFITS.map(({ icon: Icon, label }) => (
            <li key={label} className="flex flex-col items-center gap-2.5 rounded-[20px] border border-white/[0.07] bg-white/[0.035] px-2 py-4 text-center">
              <span className="grid size-10 place-items-center rounded-[13px] bg-brand-orange/14 text-orange-300">
                <Icon className="size-5" />
              </span>
              <span className="text-[12.5px] font-semibold leading-tight">{t(label)}</span>
            </li>
          ))}
        </ul>

        <div className="wide-egypt-columns">
        <Card className="mt-6 p-4 wide-egypt-eligibility">
          <div className="flex items-center gap-2.5">
            <CircleQuestionMark className="size-5 text-sky" />
            <h2 className="text-[15.5px] font-semibold">{t('egypt.who')}</h2>
          </div>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg-muted">{L({en:'Eligibility follows the passport-country list published by the agency.',ar:'تتحدد الأهلية وفق قائمة دول الجوازات التي ينشرها المكتب.'})}</p>
          {live && (
            <div className="mt-3 text-[13.5px]">
              {failed ? <p role="status">
                {L({ en: 'Eligibility is temporarily unavailable.', ar: 'قائمة الأهلية غير متاحة مؤقتاً.' })}{' '}
                <button onClick={retry} className="font-semibold text-orange-300">{L({ en: 'Try again', ar: 'إعادة المحاولة' })}</button>
              </p> : countries === null ? <p role="status">{L({ en: 'Checking passport countries…', ar: 'جارٍ تحميل دول جواز السفر…' })}</p>
                : countries.length === 0 ? <p role="status">{L({ en: 'Applications open when the desk publishes the eligible passport countries.', ar: 'تُفتح الطلبات عندما ينشر المكتب دول جواز السفر المؤهلة.' })}</p>
                : <label className="block font-medium text-fg-muted">
                    {L({ en: 'Passport country', ar: 'دولة جواز السفر' })}
                    <span className="relative mt-2 block">
                      {nationality && <CountryFlag code={nationality} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2" />}
                      <select className={cn("w-full rounded-xl border border-white/10 bg-ink-850 p-3 text-fg", nationality && "ps-12")} value={nationality} onChange={(event) => setNationality(event.target.value)}>
                        <option value="">{L({ en: 'Select your passport country', ar: 'اختر دولة جواز السفر' })}</option>
                        {countries.map((code) => <option value={code} key={code}>{new Intl.DisplayNames([lang], { type: 'region' }).of(code)}</option>)}
                      </select>
                    </span>
                  </label>}
            </div>
          )}
        </Card>

        <section className="wide-egypt-documents"><h2 className="mb-3 mt-7 text-[16px] font-semibold">{t('egypt.docs')}</h2>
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
        </section>
        </div>
      </div>
    </Screen>
  )
}
