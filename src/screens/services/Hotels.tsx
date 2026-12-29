import { openCheckout } from "@/mobile/checkout";
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, CalendarDays, Check, Coffee, Dumbbell, MapPin, Mountain, Search, Sparkles, Star, Users, WavesHorizontal, Wifi, type LucideIcon } from 'lucide-react'
import { HOTEL_CITIES, HOTELS } from '@/data/hotels'
import { useDestinations, type City } from '@/data/useDestinations'
import type { Amenity, Hotel } from '@/data/types'
import { cn } from '@/lib/cn'
import { daysBetween, fromToday } from '@/lib/dates'
import type { TKey } from '@/lib/i18n'
import { useI18n, useLiveApp, useNav } from '@/state/store'
import { Button } from '@/ui/Button'
import { Stepper } from '@/ui/Controls'
import { PickerField } from '@/ui/Field'
import { Img } from '@/ui/Img'
import { Badge, Card, RatingPill } from '@/ui/Misc'
import { Sheet } from '@/ui/Overlay'
import { EASE_OUT, FLIP_RTL } from '@/ui/motion'
import { Screen, ScreenHeader } from '@/ui/Screen'
import { DatesSheet } from '../flights/parts'
import { ApiError, api, loadSession, type StayRate, type StayResult, type StaySuggestion } from '@/mobile/api'

const AMENITIES: Record<Amenity, { icon: LucideIcon; label: TKey }> = {
  wifi: { icon: Wifi, label: 'amenity.wifi' },
  pool: { icon: WavesHorizontal, label: 'amenity.pool' },
  breakfast: { icon: Coffee, label: 'amenity.breakfast' },
  spa: { icon: Sparkles, label: 'amenity.spa' },
  view: { icon: Mountain, label: 'amenity.view' },
  gym: { icon: Dumbbell, label: 'amenity.gym' },
}

function HotelCard({ hotel, index, onBook }: { hotel: Hotel; index: number; onBook: () => void }) {
  const live = useLiveApp()
  const { t, L, money, num, lang } = useI18n()
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE_OUT, delay: index * 0.07 }}>
      <Card className="overflow-hidden">
        <div className="relative h-44 bg-ink-800">
          <Img id={hotel.image} alt={L(hotel.name)} width={350} height={176} className="absolute inset-0 size-full" />
          <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,23,0.4),transparent_40%,rgba(5,11,23,0.55))]" />
          <div className="absolute inset-x-3 top-3 flex items-start justify-between">
            {!live && <RatingPill rating={hotel.rating} />}
            {hotel.haramDistance && <Badge tone="glass">{t('hotels.fromHaram', { m: num(hotel.haramDistance) })}</Badge>}
          </div>
        </div>
        <div className="p-4">
          {!live && <div className="flex items-center gap-0.5" role="img" aria-label={t('common.ratingAria', { rating: num(hotel.stars) })}>
            {Array.from({ length: hotel.stars }, (_, i) => (
              <Star key={i} className="size-3 fill-warning text-warning" aria-hidden />
            ))}
          </div>}
          <h3 className="mt-1 text-[16.5px] font-semibold leading-snug">{L(hotel.name)}</h3>
          <p className="mt-1 flex items-center gap-1 text-[12.5px] text-fg-muted">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{L(hotel.area)}</span>
          </p>
          <ul className="mt-3.5 flex flex-wrap gap-x-3.5 gap-y-2">
            {hotel.amenities.map((amenity) => {
              const { icon: Icon, label } = AMENITIES[amenity]
              return (
                <li key={amenity} className="flex items-center gap-1.5 text-[12.5px] text-fg-muted">
                  <Icon className="size-4 text-orange-300" />
                  {t(label)}
                </li>
              )
            })}
          </ul>
          <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/[0.06] pt-4">
            {live ? <span className="text-xs text-fg-muted">{lang === 'ar' ? 'السعر عند الطلب' : 'Quote on request'}</span> : <p>
              <span className="text-[20px] font-semibold tabular-nums">{money(hotel.pricePerNight)}</span>
              <span className="text-[12px] text-fg-muted"> / {t('hotels.night')}</span>
            </p>}
            <Button size="sm" onClick={onBook} iconEnd={<ArrowRight className={cn('size-4', FLIP_RTL)} />}>
              {live ? (lang === 'ar' ? 'استفسر' : 'Enquire') : t('hotels.book')}
            </Button>
          </div>
        </div>
      </Card>
    </motion.div>
  )
}

export type HotelSearch = {
  cityId: string
  start: string
  end: string
  adults: number
  rooms: number
  destination?: string
  location?: { latitude: number; longitude: number }
}

type StayGuestDraft = {
  email: string;
  phone: string;
  names: { givenName: string; familyName: string }[];
  consent: boolean;
  clientId: string;
};
type StayBookingResume = {
  expiresAt: number;
  searchKey: string;
  query: HotelSearch;
  results: StayResult[];
  stay: StayResult;
  rates: StayRate[];
  rate: StayRate;
  guest: StayGuestDraft;
};
const stayBookingResumeKey = 'crossworld.stay-booking-return.v1';
const staySearchCacheKey = (query: HotelSearch) => `crossworld.stay-search.v1.${encodeURIComponent(JSON.stringify(query))}`;
function readStayBookingResume(query: HotelSearch): StayBookingResume | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(stayBookingResumeKey) || 'null') as StayBookingResume | null;
    if (saved && saved.expiresAt > Date.now() && saved.searchKey === staySearchCacheKey(query)) return saved;
    if (saved && saved.expiresAt <= Date.now()) sessionStorage.removeItem(stayBookingResumeKey);
  } catch { /* Resume data is optional when browser storage is unavailable. */ }
  return null;
}
function readStaySearchCache(query: HotelSearch) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(staySearchCacheKey(query)) || 'null');
    return saved && saved.expiresAt > Date.now() && Array.isArray(saved.results) ? saved.results as StayResult[] : null;
  } catch { return null; }
}

export function makeHotelSearch(cityId = 'cairo'): HotelSearch {
  const city = HOTEL_CITIES.find((item) => item.id === cityId) ?? HOTEL_CITIES[0]
  return {
    cityId: city.id,
    start: fromToday(21),
    end: fromToday(26),
    adults: 2,
    rooms: 1,
    destination: city.name.en,
    location: { latitude: city.latitude, longitude: city.longitude },
  }
}

export function HotelSearchForm({ initial, onSearch }: {
  initial?: HotelSearch
  onSearch: (query: HotelSearch) => void
}) {
  const { t, tp, L, date } = useI18n()
  const live = useLiveApp()
  const [draft, setDraft] = useState(initial ?? makeHotelSearch)
  const [sheet, setSheet] = useState<'city' | 'dates' | 'guests' | null>(null)
  const [query, setQuery] = useState(draft.destination ?? '')
  const [suggestions, setSuggestions] = useState<StaySuggestion[]>([])
  const world = useDestinations(query)
  const [suggestionError, setSuggestionError] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const { cityId, start, end, rooms, adults } = draft
  const city = HOTEL_CITIES.find((item) => item.id === cityId) ?? HOTEL_CITIES[0]
  const fmt = (iso: string) => date(iso, { day: 'numeric', month: 'short' })
  const update = (change: Partial<HotelSearch>) => setDraft((current) => ({ ...current, ...change }))

  useEffect(() => {
    if (!live || query.trim().length < 3 || query.trim() === draft.destination) {
      setSuggestions([])
      setSuggesting(false)
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      setSuggesting(true)
      setSuggestionError('')
      api<{ suggestions: StaySuggestion[]; available: boolean }>('stays/suggestions', { query: query.trim() })
        .then((result) => {
          if (!active) return
          setSuggestions(Array.isArray(result.suggestions) ? result.suggestions : [])
          if (!result.available) setSuggestionError('Live stay suggestions are unavailable right now.')
        })
        .catch((error) => {
          if (active) setSuggestionError(error instanceof ApiError ? error.message : 'Could not load destination suggestions.')
        })
        .finally(() => { if (active) setSuggesting(false) })
    }, 350)
    return () => { active = false; window.clearTimeout(timer) }
  }, [draft.destination, live, query])

  function selectWorldCity(item: City) {
    const name = world.cityName(item), country = world.regionName(item.code)
    setQuery(name + ', ' + country)
    update({ cityId: HOTEL_CITIES.find(city => city.name.en.toLowerCase() === item.name.toLowerCase())?.id ?? item.id, destination: name, location: { latitude: item.latitude, longitude: item.longitude } })
    setSuggestions([]); setSuggestionError(''); setSheet(null)
  }

  function selectSuggestion(item: StaySuggestion) {
    setQuery(item.city ? `${item.city}${item.country ? `, ${item.country}` : ''}` : item.name)
    update({
      cityId: HOTEL_CITIES.find((city) => city.name.en.toLowerCase() === item.city.toLowerCase())?.id ?? cityId,
      destination: item.city || item.name,
      location: { latitude: item.latitude, longitude: item.longitude },
    })
    setSuggestions([])
    setSheet(null)
  }

  function selectCity(option: typeof HOTEL_CITIES[number]) {
    setQuery(option.name.en)
    update({ cityId: option.id, destination: option.name.en, location: { latitude: option.latitude, longitude: option.longitude } })
    setSheet(null)
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const selectedCity = HOTEL_CITIES.find((item) => item.id === cityId) ?? HOTEL_CITIES[0]
    const hasCoordinates = draft.location && Number.isFinite(draft.location.latitude) && Number.isFinite(draft.location.longitude)
    if (!hasCoordinates && !live) {
      update({ destination: selectedCity.name.en, location: { latitude: selectedCity.latitude, longitude: selectedCity.longitude } })
      onSearch({ ...draft, destination: selectedCity.name.en, location: { latitude: selectedCity.latitude, longitude: selectedCity.longitude } })
      return
    }
    if (!hasCoordinates || !draft.destination?.trim()) {
      setSheet('city')
      return
    }
    onSearch(draft)
  }

  return (
    <form className="hotel-search-form" onSubmit={onSubmit}>
      <PickerField label={t('hotels.destination')} icon={<MapPin />} value={draft.destination || L(city.name)} onClick={() => setSheet('city')} />
      <PickerField label={t('hotels.dates')} icon={<CalendarDays />} value={fmt(start) + ' – ' + fmt(end)} onClick={() => setSheet('dates')} />
      <PickerField label={t('hotels.guests')} icon={<Users />} value={tp('common.adults', adults) + ' · ' + tp('booking.rooms', rooms)} onClick={() => setSheet('guests')} />
      <Button type="submit" icon={<Search size={18} />}>{t('hotels.search')}</Button>
      <Sheet open={sheet === 'city'} onClose={() => setSheet(null)} title={t('hotels.destination')} label={t('hotels.destination')}>
        <label className="mb-4 block text-sm">
          {L({ en: 'Search destinations worldwide', ar: 'ابحث عن وجهات حول العالم' })}
          <input className="mt-2 w-full rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-base outline-none focus:border-orange-300" value={query} onChange={(event) => { setQuery(event.target.value); update({ destination: '', location: undefined }) }} placeholder={L({ en: 'City or country', ar: 'مدينة أو دولة' })} maxLength={100} autoComplete="off" />
        </label>
        {world.cities.map(item => <button key={item.id} type="button" onClick={() => selectWorldCity(item)} className="flex w-full items-center gap-3 border-b border-white/10 py-3 text-start"><MapPin className="size-5 shrink-0 text-orange-300" /><span className="flex-1">{world.cityName(item)}<small className="block text-xs text-fg-muted">{world.regionName(item.code)}</small></span></button>)}{!!world.cities.length && <small className="mt-2 block text-xs text-fg-muted"><a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a> · CC BY 4.0</small>}
        {world.pending && <p className="py-2 text-sm text-fg-muted" role="status">{L({ en: 'Finding cities worldwide…', ar: 'جارٍ البحث عن مدن حول العالم…' })}</p>}
        {suggesting && <p className="py-2 text-sm text-fg-muted" role="status">{L({ en: 'Finding places to stay…', ar: 'جارٍ البحث عن أماكن إقامة…' })}</p>}
        {suggestionError && <p className="mb-3 rounded-xl bg-amber-300/10 p-3 text-sm text-amber-100" role="status">{suggestionError}</p>}
        {suggestions.length > 0 && <ul className="mb-4 divide-y divide-white/10">
          {suggestions.map((item) => <li key={item.id}>
            <button type="button" onClick={() => selectSuggestion(item)} className="flex w-full items-center gap-3 py-3 text-start">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/[0.06]"><MapPin className="size-5 text-orange-300" /></span>
              <span className="min-w-0 flex-1"><strong className="block truncate">{item.city || item.name}</strong><span className="block truncate text-xs text-fg-muted">{item.name}{item.country ? ` · ${item.country}` : ''}</span></span>
            </button>
          </li>)}
        </ul>}
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-muted">{L({ en: 'Popular destinations', ar: 'وجهات شائعة' })}</p>
        <ul>
          {HOTEL_CITIES.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                onClick={() => {
                  selectCity(option)
                }}
                className="flex w-full items-center gap-3.5 py-3 text-start"
              >
                <span className="grid size-11 place-items-center rounded-[14px] bg-white/[0.06]">
                  <MapPin className="size-5 text-orange-300" />
                </span>
                <span className="flex-1 text-[15.5px] font-semibold">{L(option.name)}</span>
                {option.id === cityId && <Check className="size-5 text-brand-orange" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
      <DatesSheet open={sheet === 'dates'} onClose={() => setSheet(null)} mode="range" start={start} end={end} onApply={(start, end) => end && update({ start, end })} />
      <Sheet
        open={sheet === 'guests'}
        onClose={() => setSheet(null)}
        title={t('hotels.guests')}
        label={t('hotels.guests')}
        footer={
          <Button block onClick={() => setSheet(null)}>
            {t('common.done')}
          </Button>
        }
      >
        <div className="flex items-center justify-between py-3">
          <div>
            <p className="text-[15px] font-semibold">{t('booking.adults')}</p>
            <p className="text-[12.5px] text-fg-subtle">{tp('booking.rooms', rooms)}</p>
          </div>
          <Stepper label={t('booking.adults')} value={adults} min={1} max={9} onChange={(n) => update({ adults: n, rooms: Math.min(rooms, n) })} />
        </div>
        <div className="flex items-center justify-between py-3"><span>{L({en:'Rooms',ar:'الغرف'})}</span><Stepper label={L({en:'Rooms',ar:'الغرف'})} value={rooms} min={1} max={adults} onChange={(n) => update({ rooms: n })} /></div>
      </Sheet>
    </form>
  )
}

export function HotelsScreen({ cityId, initial, web = false, enquire, onSignIn }: { cityId?: string; initial?: HotelSearch; web?: boolean; enquire?: (query: HotelSearch) => void; onSignIn?: () => void }) {
  const live = useLiveApp()
  if (live) return <LiveHotelsScreen cityId={cityId} initial={initial} web={web} enquire={enquire} onSignIn={onSignIn} />
  const { t, tp, L, num } = useI18n()
  const { push } = useNav()
  const [shown, setShown] = useState(() => initial ?? makeHotelSearch(cityId))
  const city = HOTEL_CITIES.find((item) => item.id === shown.cityId)!
  const nights = daysBetween(shown.start, shown.end)

  return (
    <Screen label={t('hotels.title')} header={<ScreenHeader title={t('hotels.title')} />} className="hotel-results px-5 pt-2" surfaceClassName={web ? 'travel-results-surface' : undefined} bottomInset={38}>
      <Card className="p-3">
        <HotelSearchForm initial={shown} onSearch={setShown} />
      </Card>
      <div className="mt-8 flex items-end justify-between gap-3">
        <h2 className="text-xl font-semibold">{t('hotels.results', { city: L(city.name) })}</h2>
        <span className="shrink-0 text-sm text-fg-muted">{tp('common.nights', nights)}</span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={shown.cityId} className="hotel-results-grid">
          {HOTELS.filter((hotel) => hotel.cityId === shown.cityId).map((hotel, index) => (
            <HotelCard key={hotel.id} hotel={hotel} index={index} onBook={() => push({
              name: 'booking',
              item: { kind: 'hotel', hotelId: hotel.id, checkIn: shown.start, checkOut: shown.end, adults: shown.adults, rooms: shown.rooms },
            })} />
          ))}
        </motion.div>
      </AnimatePresence>
    </Screen>
  )
}

function LiveHotelsScreen({ cityId, initial, web = false, enquire, onSignIn }: { cityId?: string; initial?: HotelSearch; web?: boolean; enquire?: (query: HotelSearch) => void; onSignIn?: () => void }) {
  const { t, tp, L, num, date, lang } = useI18n()
  const stayDate = (iso: string) => date(iso, { day: 'numeric', month: 'short', year: 'numeric' })
  function refundDeadline(value: string) {
    // Don't infer a time zone for supplier-local times.
    if (!/(?:Z|[+-]\d\d:\d\d)$/.test(value) || Number.isNaN(Date.parse(value))) return value
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', timeZoneName: 'short',
    }).format(new Date(value))
  }
  const startingQuery = initial ?? makeHotelSearch(cityId)
  const [resume] = useState(() => readStayBookingResume(startingQuery))
  const [cachedResults] = useState(() => readStaySearchCache(startingQuery))
  const [query, setQuery] = useState<HotelSearch>(() => resume?.query ?? startingQuery)
  const [results, setResults] = useState<StayResult[]>(() => resume?.results ?? cachedResults ?? [])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [hasSearched, setHasSearched] = useState(() => Boolean(resume || cachedResults))
  const [selectedStay, setSelectedStay] = useState<StayResult | null>(() => resume?.stay ?? null)
  const [rates, setRates] = useState<StayRate[]>(() => resume?.rates ?? [])
  const [loadingRates, setLoadingRates] = useState(false)
  const [rateError, setRateError] = useState('')
  const [bookingSheet, setBookingSheet] = useState(() => Boolean(resume))
  const [selectedRate, setSelectedRate] = useState<StayRate | null>(() => resume?.rate ?? null)

  useEffect(() => {
    if (resume) {
      try { sessionStorage.removeItem(stayBookingResumeKey) } catch { /* Storage is optional. */ }
      return
    }
    if (cachedResults) return
    if (initial?.destination && initial.location) void search(initial)
  }, [])

  async function search(query: HotelSearch) {
    const fallback = HOTEL_CITIES.find((city) => city.id === query.cityId) ?? HOTEL_CITIES[0]
    const location = query.location ?? { latitude: fallback.latitude, longitude: fallback.longitude }
    const destination = query.destination || fallback.name.en
    const searchedQuery = { ...query, destination, location }
    setQuery(searchedQuery)
    history.replaceState({ ...history.state, hotelSearch: searchedQuery, hotelDraft: searchedQuery }, '')
    setSearching(true)
    setHasSearched(true)
    setSearchError('')
    setResults([])
    try {
      const response = await api<{ stays: StayResult[] }>('stays/search', {
        destination, location, checkIn: query.start, checkOut: query.end, adults: query.adults, rooms: query.rooms,
      })
      if (!Array.isArray(response.stays)) throw new Error('Missing stays')
      setResults(response.stays)
      try {
        sessionStorage.setItem(staySearchCacheKey(searchedQuery), JSON.stringify({ expiresAt: Date.now() + 5 * 60 * 1000, results: response.stays }))
      } catch { /* Search result restoration is optional when storage is unavailable. */ }
    } catch (error) {
      setSearchError(error instanceof ApiError ? error.message : 'Stay availability is temporarily unavailable. Ask the travel desk for help.')
    } finally {
      setSearching(false)
    }
  }

  function signInToContinue(guest: StayGuestDraft) {
    if (selectedStay && selectedRate) {
      try {
        sessionStorage.setItem(stayBookingResumeKey, JSON.stringify({
          expiresAt: Date.now() + 5 * 60 * 1000,
          searchKey: staySearchCacheKey(query),
          query,
          results,
          stay: selectedStay,
          rates,
          rate: selectedRate,
          guest,
        } satisfies StayBookingResume))
      } catch { /* The sign-in handoff still works if browser storage is unavailable. */ }
    }
    if (onSignIn) onSignIn()
    else window.location.hash = 'account'
  }

  async function showRates(stay: StayResult) {
    setSelectedStay(stay)
    setSelectedRate(null)
    setRates([])
    setRateError('')
    setLoadingRates(true)
    setBookingSheet(true)
    try {
      const response = await api<{ rates: StayRate[] }>('stays/rates', { searchResultId: stay.id })
      if (!Array.isArray(response.rates)) throw new Error('Missing rates')
      setRates(response.rates)
    } catch (error) {
      setRateError(error instanceof ApiError ? error.message : 'Room rates could not be loaded. Try again.')
    } finally {
      setLoadingRates(false)
    }
  }

  return (
    <Screen label={t('hotels.title')} header={!web && <ScreenHeader title={t('hotels.title')} />} className={cn('hotel-results px-5', web ? 'pt-6' : 'pt-2')} surfaceClassName={web ? 'travel-results-surface' : undefined} bottomInset={38}>
      <Card className="p-3">
        <HotelSearchForm initial={query} onSearch={(next) => void search(next)} />
      </Card>
      <div className="mt-7 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{hasSearched ? L({ en: `Places to stay in ${query.destination}`, ar: `أماكن الإقامة في ${query.destination}` }) : L({ en: 'Places to stay', ar: 'أماكن الإقامة' })}</h1>
          {hasSearched && <p className="mt-1 text-sm text-fg-muted">{tp('common.nights', daysBetween(query.start, query.end))} · {tp('common.adults', query.adults)} · {tp('booking.rooms', query.rooms)}</p>}
        </div>
        {!searching && results.length > 0 && <span className="shrink-0 text-sm text-fg-muted">{num(results.length)} {L({ en: results.length === 1 ? 'place' : 'places', ar: results.length === 1 ? 'مكان' : 'أماكن' })}</span>}
      </div>
      {searching && <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={L({ en: 'Searching places to stay', ar: 'جارٍ البحث عن أماكن الإقامة' })}>
        {[0, 1, 2].map((item) => <div key={item} className="h-72 animate-pulse rounded-3xl bg-white/[0.05]" />)}
      </div>}
      {searchError && <div className="mt-5 rounded-2xl border border-amber-200/20 bg-amber-200/[0.06] p-4 text-sm" role="alert"><strong>{L({ en: 'Search unavailable', ar: 'البحث غير متاح' })}</strong><p className="mt-1 text-fg-muted">{searchError}</p>{enquire && <Button className="mt-3" onClick={() => enquire(query)}>{L({ en: 'Ask the Travel Desk about this stay', ar: 'اسأل مكتب السفر عن هذه الإقامة' })}</Button>}</div>}
      {!searching && !searchError && hasSearched && !results.length && <Card className="mt-5 p-5 text-center">
        <MapPin className="mx-auto size-7 text-orange-300" />
        <h3 className="mt-3 font-semibold">{L({ en: 'No available stays found', ar: 'لم نعثر على أماكن إقامة متاحة' })}</h3>
        <p className="mt-1 text-sm text-fg-muted">{L({ en: 'Try a nearby area, different dates or fewer rooms.', ar: 'جرّب منطقة قريبة أو تواريخ مختلفة أو عدد غرف أقل.' })}</p>{enquire && <Button className="mt-4" onClick={() => enquire(query)}>{L({ en: 'Ask the Travel Desk to check these dates', ar: 'اطلب من مكتب السفر التحقق من هذه التواريخ' })}</Button>}
      </Card>}
      {!searching && results.length > 0 && <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {results.map((stay, index) => <motion.article key={stay.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 8) * 0.035 }}>
          <Card className="h-full overflow-hidden">
            <div className="relative h-48 bg-ink-800">
              {stay.image ? <img src={stay.image} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" /> : <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_top,#284266,#101b2f)]"><MapPin className="size-10 text-orange-200/80" /></div>}
              <span className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-ink-950/85 to-transparent" />
              <span className="absolute bottom-3 left-4 rounded-full bg-ink-950/65 px-3 py-1 text-xs font-semibold">{L({ en: (stay.type || 'accommodation').replace(/^./, type => type.toUpperCase()), ar: 'مكان إقامة' })}</span>
            </div>
            <div className="p-4">
              <h3 className="line-clamp-2 text-lg font-semibold">{stay.name}</h3>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-fg-muted"><MapPin className="size-4 shrink-0 text-orange-300" />{[stay.city, stay.country].filter(Boolean).join(', ') || stay.destination}</p>
              {stay.description && <p className="mt-2 line-clamp-2 text-sm text-fg-muted">{stay.description}</p>}
              {typeof stay.rating === 'number' && <p className="mt-2 text-sm"><Star className="mr-1 inline size-3.5 fill-warning text-warning" />{stay.rating.toFixed(1)}{stay.reviewCount ? <span className="ml-1 text-fg-muted">({num(stay.reviewCount)})</span> : null}</p>}
              <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/[0.06] pt-4">
                <p><strong className="text-xl tabular-nums">{new Intl.NumberFormat(undefined, { style: 'currency', currency: stay.currency }).format(Number(stay.amount))}</strong><span className="block text-xs text-fg-muted">{L({ en: `total · ${daysBetween(query.start, query.end)} nights`, ar: `الإجمالي · ${daysBetween(query.start, query.end)} ليالٍ` })}</span>{stay.dueAtAccommodationAmount && Number(stay.dueAtAccommodationAmount) > 0 && <span className="mt-1 block text-xs text-amber-100">+ {new Intl.NumberFormat(undefined, { style: 'currency', currency: stay.dueAtAccommodationCurrency || stay.currency }).format(Number(stay.dueAtAccommodationAmount))} {L({ en: 'at property', ar: 'في مكان الإقامة' })}</span>}</p>
                <Button size="sm" onClick={() => void showRates(stay)} iconEnd={<ArrowRight className={cn('size-4', FLIP_RTL)} />}>{L({ en: 'See rooms', ar: 'عرض الغرف' })}</Button>
              </div>
            </div>
          </Card>
        </motion.article>)}
      </div>}
      <Sheet open={bookingSheet} onClose={() => setBookingSheet(false)} title={selectedStay?.name || L({ en: 'Choose a room', ar: 'اختر غرفة' })} label={L({ en: 'Room rates', ar: 'أسعار الغرف' })} className="stay-checkout-sheet max-h-[94%]">
        <div className={web && selectedRate ? 'stay-booking-grid' : ''}>
        <div className="stay-choices">
        {selectedStay && <p className="mb-4 text-sm text-fg-muted">{selectedStay.city} · {stayDate(query.start)} – {stayDate(query.end)}</p>}
        {loadingRates && <p className="py-8 text-center text-sm text-fg-muted" role="status">{L({ en: 'Checking available rooms…', ar: 'جارٍ التحقق من الغرف المتاحة…' })}</p>}
        {rateError && <p className="rounded-xl bg-red-400/10 p-3 text-sm text-red-200" role="alert">{rateError}</p>}
        {!loadingRates && !rateError && rates.length === 0 && <p className="py-5 text-sm text-fg-muted">{L({ en: 'No rooms are available for these dates.', ar: 'لا توجد غرف متاحة لهذه التواريخ.' })}</p>}
        {(web && selectedRate ? [selectedRate] : rates).map((rate) => <Card key={rate.id} className={cn('mb-3 p-4', selectedRate?.id === rate.id && 'border-orange-300/60')}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><p className="font-semibold">{rate.roomName}</p><p className="mt-1 text-sm text-fg-muted">{rate.rateName}{rate.boardType ? ` · ${rate.boardType.replace(/_/g, ' ')}` : ''}</p>{rate.description && <p className="mt-2 text-xs text-fg-muted">{rate.description}</p>}
              {rate.benefits.length > 0 && <p className="mt-2 text-xs text-emerald-200">{rate.benefits.join(' · ')}</p>}
              {rate.cancellation.length ? rate.cancellation.map((rule, i) => (
                <p key={i} className="mt-2 text-xs text-fg-muted">
                  {L({ en: 'Refund before', ar: 'الاسترداد قبل' })} <bdi>{refundDeadline(rule.before)}</bdi>
                  {rule.refundAmount && <bdi> · {rule.currency} {rule.refundAmount}</bdi>}
                </p>
              )) : <p className="mt-2 text-xs text-fg-muted">{L({ en: 'Review cancellation terms before confirming.', ar: 'تسري شروط الإلغاء، راجعها قبل التأكيد.' })}</p>}
            </div>
            <strong className="shrink-0 text-lg tabular-nums">{new Intl.NumberFormat(undefined, { style: 'currency', currency: rate.currency }).format(Number(rate.amount))}</strong>
          </div>
          {web && selectedRate ? <button type="button" className="web-back-link" onClick={() => setSelectedRate(null)}>{L({ en: 'Change room', ar: 'تغيير الغرفة' })}</button> : <Button block className="mt-4" variant={selectedRate?.id === rate.id ? 'secondary' : 'primary'} onClick={e => { setSelectedRate(rate); if (web) e.currentTarget.closest('.sheet-body')?.scrollTo(0, 0) }}>{selectedRate?.id === rate.id ? L({ en: 'Selected', ar: 'تم الاختيار' }) : L({ en: 'Choose this room', ar: 'اختر هذه الغرفة' })}</Button>}
        </Card>)}
        </div>
        {selectedRate && selectedStay && <StayGuestForm key={selectedRate.id} stay={selectedStay} rate={selectedRate} query={query}
          initialDraft={resume?.stay.id === selectedStay.id && resume.rate.id === selectedRate.id ? resume.guest : undefined}
          onSignIn={signInToContinue} onClose={() => setBookingSheet(false)} />}
        </div>
      </Sheet>
    </Screen>
  )
}

function StayGuestForm({ stay, rate, query, initialDraft, onSignIn, onClose }: { stay: StayResult; rate: StayRate; query: HotelSearch; initialDraft?: StayGuestDraft; onSignIn: (draft: StayGuestDraft) => void; onClose: () => void }) {
  const { L } = useI18n()
  const [email, setEmail] = useState(initialDraft?.email ?? '')
  const [phone, setPhone] = useState(initialDraft?.phone ?? '')
  const [names, setNames] = useState(() => initialDraft?.names ?? Array.from({ length: query.rooms }, () => ({ givenName: '', familyName: '' })))
  const [consent, setConsent] = useState(initialDraft?.consent ?? false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [clientId, setClientId] = useState(() => initialDraft?.clientId ?? crypto.randomUUID())
  const [accountEmail, setAccountEmail] = useState('')
  const copy = (en: string, ar: string) => L({ en, ar })

  useEffect(() => {
    loadSession().then((session) => {
      const value = session.email || ''
      setAccountEmail(value)
      setEmail((current) => current || value)
    }).catch(() => undefined)
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!accountEmail) {
      onSignIn({ email, phone, names, consent, clientId })
      return
    }
    setError('')
    setLoading(true)
    try {
      const response = await api<{ booking: { id: string; status: string; checkoutUrl: string | null } }>('stays/bookings/start', {
        clientId,
        searchResultId: stay.id,
        rateId: rate.id,
        expectedAmount: rate.amount,
        expectedCurrency: rate.currency,
        destination: query.destination || stay.destination,
        checkIn: query.start,
        checkOut: query.end,
        adults: query.adults,
        rooms: query.rooms,
        phone,
        contactEmail: email,
        guests: names,
        consent,
      })
      if (response.booking.status === 'open' && response.booking.checkoutUrl) {
        await openCheckout(response.booking.checkoutUrl, "stay-booking/" + response.booking.id)
      } else {
        window.location.hash = `stay-booking/${response.booking.id}`
      }
      onClose()
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : copy('Could not start checkout. Try again.', 'تعذر بدء الدفع. حاول مرة أخرى.'))
      if (cause instanceof ApiError && cause.status === 409 && cause.message.toLowerCase().includes('price changed')) {
        setClientId(crypto.randomUUID())
      }
    } finally {
      setLoading(false)
    }
  }

  return <form onSubmit={(event) => void submit(event)} className="stay-guest-fields mt-5 space-y-3 border-t border-white/10 pt-5">
    <h3 className="text-lg font-semibold">{copy('Guest details', 'بيانات الضيوف والدفع')}</h3>
    <p className="text-sm text-fg-muted">{copy('We’ll check the total again before payment.', 'سيتم التحقق من الإجمالي قبل الدفع. وأي مبلغ إلزامي يُدفع في النزل سيظهر بشكل منفصل.')}</p>
    {[...names].map((guest, index) => <fieldset key={index} className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] items-end gap-3 rounded-2xl border border-white/10 p-3 [&>label]:min-w-0">
      <legend className="px-1 text-sm font-semibold">{copy(`Guest ${index + 1}`, `الضيف ${index + 1}`)}</legend>
      <label className="text-xs text-fg-muted">{copy('First name', 'الاسم الأول')}<input className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-fg" required maxLength={50} autoComplete="given-name" value={guest.givenName} onChange={(event) => setNames((current) => current.map((item, i) => i === index ? { ...item, givenName: event.target.value } : item))} /></label>
      <label className="text-xs text-fg-muted">{copy('Family name', 'اسم العائلة')}<input className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-fg" required maxLength={50} autoComplete="family-name" value={guest.familyName} onChange={(event) => setNames((current) => current.map((item, i) => i === index ? { ...item, familyName: event.target.value } : item))} /></label>
    </fieldset>)}
    <div className="stay-contact space-y-3">
    <label className="block text-sm">{copy('Booking email', 'بريد الحجز')}<input className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3 text-fg" type="email" required maxLength={150} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
    <label className="block text-sm">{copy('Phone with country code', 'الهاتف مع رمز الدولة')}<input className="mt-1 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3 text-fg" type="tel" required maxLength={16} pattern="\+[1-9][0-9]{6,14}" placeholder="+256…" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
    </div>
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm"><div className="flex justify-between gap-3"><span>{copy('Accommodation total', 'إجمالي الإقامة')}</span><strong>{new Intl.NumberFormat(undefined, { style: 'currency', currency: rate.currency }).format(Number(rate.amount))}</strong></div>{rate.dueAtAccommodationAmount && Number(rate.dueAtAccommodationAmount) > 0 && <div className="mt-2 flex justify-between gap-3 text-amber-100"><span>{copy('Due at property', 'مستحق في مكان الإقامة')}</span><strong>{new Intl.NumberFormat(undefined, { style: 'currency', currency: rate.dueAtAccommodationCurrency || rate.currency }).format(Number(rate.dueAtAccommodationAmount))}</strong></div>}<p className="mt-2 text-xs text-fg-muted">{copy('No service fee.', 'لم تتم إضافة رسوم خدمة كروس وورلد إلى هذه الإقامة.')}</p></div>
    <label className="flex items-start gap-3 rounded-2xl border border-white/10 p-3 text-sm"><input className="mt-1 size-4 accent-orange-400" type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>{copy('I confirm the guest details and booking dates are correct, and agree to the displayed payment and cancellation terms.', 'أؤكد صحة بيانات الضيوف وتواريخ الحجز وأوافق على شروط الدفع والإلغاء المعروضة.')}</span></label>
    {error && <p className="rounded-xl bg-red-400/10 p-3 text-sm text-red-200" role="alert">{error}</p>}
    {!accountEmail && <p className="text-sm text-amber-100">{copy('Sign in to continue with payment.', 'سجّل الدخول للمتابعة إلى الدفع.')}</p>}
    <Button block type="submit" loading={loading}>{accountEmail ? copy('Continue to payment', 'المتابعة إلى الدفع الآمن') : copy('Sign in to book', 'سجّل الدخول للحجز')}</Button>
  </form>
}
