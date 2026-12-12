import { ArrowDownUp, ArrowUpRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, MapPin, Moon, SlidersHorizontal, TreePalm } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { HolidayTheme } from '@/data/types'
import { formatDate } from '@/lib/format'
import { PHOTOS } from '@/lib/images'
import { useI18n } from '@/state/store'
import { Img } from '@/ui/Img'
import { Screen } from '@/ui/Screen'
import { TravelQuestions } from '../explore/DesktopCatalog'
import { DesktopFooter, WebLink, type OpenPage } from '../explore/DesktopNavigation'
import { InclusionList } from '../explore/Destination'
import { HolidaySearch, type HolidayQuery } from './HolidaySearch'
import { holidayDestinations, holidayMatch, holidayPackages, holidaySuggestions, preferredHolidayDate, upcomingMonths } from './holidayCatalogue'
import './web-holidays.css'
import './holiday-carousel.css'

type Theme = 'all' | HolidayTheme
const themes: { id: Theme; photo: string }[] = [
  { id: 'all', photo: PHOTOS.redSeaBay },
  { id: 'beach', photo: PHOTOS.maldivesVilla },
  { id: 'culture', photo: PHOTOS.istanbulMosque },
  { id: 'cruise', photo: PHOTOS.felucca },
  { id: 'nature', photo: PHOTOS.capeTownSunset },
]
const featured = ['zanzibar', 'sharm', 'istanbul', 'capetown']
const questions = [
  {
    question: { en: 'How do I book a holiday package?', ar: 'كيف أحجز باقة عطلة؟' },
    answer: { en: 'Choose a package and request a quote. The travel desk checks availability for your dates and shares the price and what’s included before you decide.', ar: 'اختر باقة واطلب عرض سعر. يتحقق مكتب السفر من التوفر في تواريخك ويشاركك السعر وما تشمله الباقة قبل اتخاذ القرار.' },
  },
  {
    question: { en: 'Can I change dates or customise a package?', ar: 'هل يمكنني تغيير التواريخ أو تخصيص باقة؟' },
    answer: { en: 'Yes. Enter your preferred departure date and traveller count in the request. Ask the travel desk about changes to the itinerary, hotel or room before accepting the quote.', ar: 'نعم. أدخل تاريخ المغادرة المفضل وعدد المسافرين في الطلب. يمكنك سؤال مكتب السفر عن تعديل البرنامج أو الفندق أو الغرفة قبل قبول العرض.' },
  },
]

function resultsPage(query: HolidayQuery, theme: Theme = 'all') {
  const params = new URLSearchParams()
  if (query.destination) params.set('destination', query.destination)
  if (query.query) params.set('q', query.query)
  if (query.month) params.set('month', query.month)
  if (theme !== 'all') params.set('theme', theme)
  return 'holidays/results' + (params.size ? '?' + params : '')
}
const holidayViewKey = (params: URLSearchParams) => `crossworld.holiday-view.v1.${encodeURIComponent(params.toString())}`
function readHolidayView(key: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (!saved || saved.expiresAt <= Date.now() || !saved.view) return null
    return saved.view as { theme?: Theme; city?: string; maxNights?: string; sort?: string }
  } catch { return null }
}

function HolidayCard({ item, onEnquire }: {
  item: (typeof holidayPackages)[number]
  onEnquire: () => void
}) {
  const { L, t, tp } = useI18n()
  const { pkg, place } = item
  return (
    <article className="holiday-package">
      <Img id={pkg.image} alt="" width={440} height={290} className="holiday-package-photo" />
      <div className="holiday-package-main">
        <p className="holiday-package-location"><MapPin size={14} aria-hidden />{L(place.region)}</p>
        <h3>{L(pkg.title)}</h3>
        <p className="holiday-package-duration"><Moon size={15} aria-hidden />{tp('common.nights', pkg.nights)}{pkg.theme && <> · {t(`holidays.filter.${pkg.theme}`)}</>}</p>
        <InclusionList includes={pkg.includes} />
        <details>
          <summary>{L({ en: 'View details', ar: 'عرض التفاصيل' })}<ChevronDown size={18} className="shrink-0 stroke-[2.5] text-orange-300" aria-hidden /></summary>
          <p>{L(pkg.summary)}</p>
          <p><strong>{L({ en: 'Meal plan', ar: 'نظام الوجبات' })}</strong> · {L(pkg.board)}</p>
        </details>
      </div>
      <div className="holiday-package-action">
        <span>{L({ en: 'Price on request', ar: 'السعر عند الطلب' })}</span>
        <button className="holiday-primary" type="button" onClick={onEnquire}
          aria-label={L({ en: `Request a quote for ${pkg.title.en}`, ar: `اطلب عرض سعر لـ ${pkg.title.ar}` })}>
          {L({ en: 'Request quote', ar: 'اطلب عرض سعر' })}<ArrowUpRight size={16} aria-hidden />
        </button>
      </div>
    </article>
  )
}

export function WebHolidays({ results, params, open, enquire }: {
  results: boolean
  params: URLSearchParams
  open: OpenPage
  enquire: (place: string, date?: string) => void
}) {
  const { L, t, tp, lang, num } = useI18n()
  const tx = (en: string, ar: string) => L({ en, ar })
  const savedViewKey = holidayViewKey(params)
  const [savedView] = useState(() => results ? readHolidayView(savedViewKey) : null)
  const [months] = useState(upcomingMonths)
  const destination = holidaySuggestions.find(({ id }) => id === params.get('destination'))
  const rawMonth = params.get('month') || ''
  const query = {
    destination: destination?.id || '',
    query: destination ? '' : (params.get('q') || '').trim().slice(0, 80),
    month: months.includes(rawMonth) ? rawMonth : '',
  }
  const [editing, setEditing] = useState(false)
  const [theme, setTheme] = useState<Theme>(() => savedView?.theme ?? themes.find(({ id }) => id === params.get('theme'))?.id ?? 'all')
  const [city, setCity] = useState(() => savedView?.city ?? '')
  const [maxNights, setMaxNights] = useState(() => savedView?.maxNights ?? '')
  const [sort, setSort] = useState(() => savedView?.sort ?? 'recommended')
  const heading = useRef<HTMLHeadingElement>(null)
  const modify = useRef<HTMLButtonElement>(null)
  const themeTrack = useRef<HTMLDivElement>(null)

  function scrollThemes(direction: -1 | 1) {
    const track = themeTrack.current
    if (!track) return
    const localeDirection = lang === 'ar' ? -1 : 1
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    track.scrollBy({ left: direction * localeDirection * track.clientWidth * 0.82, behavior: reducedMotion ? 'auto' : 'smooth' })
  }

  useEffect(() => {
    if (results) heading.current?.focus({ preventScroll: true })
  }, [results])
  useEffect(() => {
    if (!results) return
    try {
      sessionStorage.setItem(savedViewKey, JSON.stringify({
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
        view: { theme, city, maxNights, sort },
      }))
    } catch { /* Filter restoration is optional when browser storage is unavailable. */ }
  }, [results, savedViewKey, theme, city, maxNights, sort])

  const placeName = destination ? L(destination.label) : query.query
  const monthName = query.month
    ? formatDate(lang, query.month + '-01', { month: 'long', year: 'numeric' })
    : tx('Anytime', 'أي وقت')
  const scope = holidayPackages.filter(({ code, country, pkg, place }) => {
    if (query.destination && query.destination !== code && query.destination !== place.id) return false
    if (query.month && pkg.fixedDates && !pkg.fixedDates.start.startsWith(query.month)) return false
    if (!query.query) return true
    return [place.name, place.region, country, pkg.title].some(({ en, ar }) =>
      holidayMatch(en, query.query) || holidayMatch(ar, query.query))
  })
  const cities = holidayDestinations.filter(({ id }) => scope.some(({ place }) => place.id === id))
  const durations = Array.from(new Set(scope.map(({ pkg }) => pkg.nights))).sort((a, b) => a - b)
  const shown = scope.filter(({ pkg, place }) => (
    (theme === 'all' || theme === pkg.theme) && (!city || place.id === city)
      && (!maxNights || pkg.nights <= Number(maxNights))
  ))
  if (sort !== 'recommended') shown.sort((a, b) => (
    sort === 'shortest' ? a.pkg.nights - b.pkg.nights : b.pkg.nights - a.pkg.nights
  ))

  function search(next: HolidayQuery) {
    setEditing(false)
    if (editing) modify.current?.focus()
    open(resultsPage(next))
  }

  function clearFilters() {
    setTheme('all')
    setCity('')
    setMaxNights('')
  }

  const themeChoices = (
    <div className="holiday-theme-carousel" role="group" aria-label={tx('Holiday styles', 'أنواع العطلات')}>
      <button className="holiday-theme-nav" type="button" aria-label={tx('Previous holiday styles', 'أنواع العطلات السابقة')} onClick={() => scrollThemes(-1)}>
        <ChevronLeft size={19} className={lang === 'ar' ? 'rotate-180' : undefined} aria-hidden />
      </button>
      <div className="holiday-themes" ref={themeTrack}>
      {themes.map(({ id, photo }) => (
        <button key={id} type="button" aria-pressed={results ? theme === id : undefined}
          onClick={() => results ? setTheme(id) : open(resultsPage(query, id))}>
          <Img id={photo} width={300} height={120} alt="" />
          <span>{id === 'all' ? tx('All packages', 'كل الباقات') : t(`holidays.filter.${id}`)}</span>
        </button>
      ))}
      </div>
      <button className="holiday-theme-nav" type="button" aria-label={tx('Next holiday styles', 'أنواع العطلات التالية')} onClick={() => scrollThemes(1)}>
        <ChevronRight size={19} className={lang === 'ar' ? 'rotate-180' : undefined} aria-hidden />
      </button>
    </div>
  )

  return (
    <Screen label={t('holidays.title')} className="web-holidays">
      {results ? (
        <div className="travel-catalog-content holiday-results">
          <nav className="holiday-breadcrumb" aria-label={tx('Breadcrumb', 'مسار التنقل')}>
            <WebLink page="holidays" open={open}>{t('holidays.title')}</WebLink>
            <span aria-hidden>/</span><span aria-current="page">{tx('Search results', 'نتائج البحث')}</span>
          </nav>
          <header className="holiday-results-header">
            <div className="holiday-search-summary">
              <div><MapPin size={19} aria-hidden /><span><small>{tx('Destination', 'الوجهة')}</small><strong>{placeName || tx('All destinations', 'كل الوجهات')}</strong></span></div>
              <div><CalendarDays size={19} aria-hidden /><span><small>{tx('Travel month', 'شهر السفر')}</small><strong>{monthName}</strong></span></div>
              <button ref={modify} className="holiday-secondary" type="button" aria-expanded={editing}
                onClick={() => setEditing(!editing)}>
                {editing ? tx('Close search', 'إغلاق البحث') : tx('Modify search', 'تعديل البحث')}
              </button>
            </div>
            {editing && <HolidaySearch initial={query} months={months} search={search} autoFocus />}
            <h1 ref={heading} tabIndex={-1}>{placeName
              ? tx(`Holiday packages for ${placeName}`, `باقات العطلات إلى ${placeName}`)
              : tx('Holiday packages', 'باقات العطلات')}</h1>
            <p>{tx('Compare packages and request a quote. Our travel desk confirms pricing and availability for your dates.', 'قارن الباقات واطلب عرض سعر. يؤكد مكتب السفر السعر والتوفر لتواريخك.')}</p>
          </header>
          {themeChoices}
          <div className="holiday-result-layout">
            <aside className="holiday-filters" aria-label={tx('Filter holiday packages', 'تصفية باقات العطلات')}>
              <div><h2><SlidersHorizontal size={17} aria-hidden />{tx('Filters', 'التصفية')}</h2>
                <button type="button" onClick={clearFilters}>{tx('Clear', 'مسح')}</button>
              </div>
              <label>{tx('Destination', 'الوجهة')}<select value={city} onChange={(event) => setCity(event.target.value)} disabled={cities.length < 2}>
                <option value="">{tx('All matching places', 'كل الوجهات المطابقة')}</option>
                {cities.map(({ id, label }) => <option key={id} value={id}>{L(label)}</option>)}
              </select></label>
              <label>{tx('Maximum duration', 'المدة القصوى')}<select value={maxNights} onChange={(event) => setMaxNights(event.target.value)} disabled={!durations.length}>
                <option value="">{tx('Any duration', 'أي مدة')}</option>
                {durations.map((nights) => <option key={nights} value={nights}>{tp('common.nights', nights)}</option>)}
              </select></label>
            </aside>
            <section className="holiday-result-list" aria-label={tx('Matching packages', 'الباقات المطابقة')}>
              <div className="holiday-result-toolbar">
                <p role="status">{tx(`Packages found · ${num(shown.length)}`, `الباقات المطابقة · ${num(shown.length)}`)}</p>
                <label><ArrowDownUp size={16} aria-hidden /><span>{tx('Sort by', 'ترتيب حسب')}</span><select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="recommended">{tx('Recommended', 'موصى بها')}</option>
                  <option value="shortest">{tx('Shortest trip', 'أقصر رحلة')}</option>
                  <option value="longest">{tx('Longest trip', 'أطول رحلة')}</option>
                </select></label>
              </div>
              {shown.length ? shown.map((item) => <HolidayCard key={item.pkg.id} item={item}
                onEnquire={() => enquire(L(item.pkg.title), item.pkg.fixedDates?.start || preferredHolidayDate(query.month))} />) : (
                <div className="holiday-empty">
                  <TreePalm size={32} aria-hidden />
                  <h2>{!scope.length && placeName ? tx(`Plan a custom holiday in ${placeName}`, `خطط لعطلة مخصصة في ${placeName}`) : tx('No matching packages', 'لا توجد باقات مطابقة')}</h2>
                  <p>{scope.length ? tx('Try a different holiday style, destination or duration.', 'جرّب نوع عطلة أو وجهة أو مدة مختلفة.')
                    : tx('Tell the Travel Desk your dates and group size. We’ll check options and send you a quote.', 'أخبر مكتب السفر بالتواريخ وعدد المسافرين لنبحث عن خيارات ونرسل عرض سعر.')}</p>
                  {scope.length ? <button className="holiday-secondary" type="button" onClick={clearFilters}>{tx('Clear filters', 'مسح التصفية')}</button>
                    : <button className="holiday-primary" type="button" onClick={() => enquire(placeName, preferredHolidayDate(query.month))}>{tx('Request a custom holiday', 'اطلب عطلة مخصصة')}</button>}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        <>
          <section className="holiday-hero">
            <Img id={PHOTOS.redSeaBay} alt="" width={1600} height={520} priority />
            <div className="travel-catalog-content holiday-hero-content">
              <h1>{tx('Find your next holiday', 'اعثر على عطلتك القادمة')}</h1>
              <p>{tx('Find a package that suits the way you travel.', 'اعثر على باقة تناسب طريقة سفرك.')}</p>
              <HolidaySearch initial={query} months={months} search={search} />
            </div>
          </section>
          <div className="travel-catalog-content holiday-home">
            <h2>{tx('Browse by holiday style', 'تصفح حسب نوع العطلة')}</h2>
            {themeChoices}
            <div className="holiday-section-heading">
              <h2>{tx('Popular destinations', 'وجهات شائعة')}</h2>
              <WebLink page={resultsPage(query)} open={open}>{tx('View all packages', 'عرض كل الباقات')}<ArrowUpRight size={15} aria-hidden /></WebLink>
            </div>
            <div className="holiday-places">
              {featured.map((id) => {
                const place = holidayDestinations.find((item) => item.id === id)!
                return <WebLink key={id} page={resultsPage({ ...query, destination: id })} open={open}>
                  <Img id={place.image} alt="" width={400} height={240} />
                  <span><small>{L(place.hint)}</small><strong>{L(place.label)}</strong></span><ArrowUpRight size={18} aria-hidden />
                </WebLink>
              })}
            </div>
          </div>
        </>
      )}
      <div className="travel-catalog-content holiday-questions">
        <TravelQuestions title={{ en: 'Holiday questions', ar: 'أسئلة عن العطلات' }} items={questions} />
      </div>
      <DesktopFooter />
    </Screen>
  )
}
