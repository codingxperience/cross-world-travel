import { TripDocument } from "@/mobile/TripDocument";
import { openCheckout } from "@/mobile/checkout";
import { useCallback, useEffect, useState } from 'react'
import { ApiError, api } from '@/mobile/api'
import { useI18n } from '@/state/store'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Misc'
import { Screen, ScreenHeader } from '@/ui/Screen'

type Booking = {
  id: string
  status: 'preparing' | 'open' | 'pending' | 'paid' | 'booking' | 'booked' | 'review' | 'expired'
  amount: string
  currency: string
  dueAtAccommodationAmount: string | null
  dueAtAccommodationCurrency: string | null
  checkInInformation: Record<string, string>
  keyCollectionInstructions: string | null
  test: boolean
  message: string
  accommodation: string
  destination: string
  checkIn: string
  checkOut: string
  bookingReference: string | null
  tripId: string | null
  documentAvailable?: boolean
  checkoutUrl: string | null
}

export function StayBookingStatus({
  id,
  transactionId,
  onBack,
  onTrip,
}: {
  id: string
  transactionId: string
  onBack: () => void
  onTrip: (tripId: string) => void
}) {
  const { L, date } = useI18n()
  const stayDate = (iso: string) => date(iso, { day: 'numeric', month: 'short', year: 'numeric' })
  const copy = (en: string, ar: string) => L({ en, ar })
  const [booking, setBooking] = useState<Booking | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await api<{ booking: Booking }>(`stays/bookings/${id}/check`, { transactionId })
      setBooking(result.booking)
      return result.booking
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not check payment yet. Try again.')
      return null
    } finally {
      setLoading(false)
    }
  }, [id, transactionId])

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    const check = async () => {
      const result = await refresh()
      attempt += 1
      if (!active || !result || ['booked', 'review', 'expired'].includes(result.status) || attempt >= 12) return
      timer = setTimeout(check, 4000)
    }
    void check()
    return () => { active = false; if (timer) clearTimeout(timer) }
  }, [refresh])

  useEffect(() => {
    const check = () => void refresh();
    window.addEventListener("checkout-closed", check);
    return () => window.removeEventListener("checkout-closed", check);
  }, [refresh]);

  const amount = booking ? new Intl.NumberFormat(undefined, {
    style: 'currency', currency: booking.currency,
  }).format(Number(booking.amount)) : ''

  return (
    <Screen label={copy('Stay booking status', 'حالة حجز النزل')} header={<ScreenHeader title={copy('Booking status', 'حالة الحجز')} onBack={onBack} />} className="journey-result px-5 pt-5">
      <h1 className="heading text-3xl">{copy('Your stay', 'حجز النزل')}</h1>
      {booking?.test && <div className="my-4 rounded-2xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm" role="status"><strong>{copy('Test booking', 'حجز تجريبي')}</strong><p className="mt-1">{copy('No real payment was collected and no real reservation was made.', 'لم يتم تحصيل دفعة حقيقية ولم يتم إجراء حجز حقيقي للنزل.')}</p></div>}
      <Card className="my-4 space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><strong>{booking ? amount : copy('Checking payment…', 'جارٍ التحقق من الدفع…')}</strong>{booking && <span className="rounded-full bg-white/[0.07] px-3 py-1 text-xs uppercase tracking-wide">{booking.status}</span>}</div>
        <p role="status" aria-live="polite">{booking?.message || copy('We’re checking your payment and reservation. Please keep this page open.', 'نتحقق من الدفع وحجز النزل. يرجى إبقاء هذه الصفحة مفتوحة.')}</p>
        {booking && <div className="space-y-2 border-t border-white/10 pt-3 text-sm"><p><strong>{copy('Property', 'النزل')}:</strong> {booking.accommodation}</p><p><strong>{copy('Destination', 'الوجهة')}:</strong> {booking.destination}</p><p><strong>{copy('Dates', 'التواريخ')}:</strong> {stayDate(booking.checkIn)} – {stayDate(booking.checkOut)}</p>{booking.dueAtAccommodationAmount && Number(booking.dueAtAccommodationAmount) > 0 && <p className="text-amber-100"><strong>{copy('Due at property', 'مستحق في مكان الإقامة')}:</strong> {new Intl.NumberFormat(undefined, { style: 'currency', currency: booking.dueAtAccommodationCurrency || booking.currency }).format(Number(booking.dueAtAccommodationAmount))}</p>}{booking.status === 'booked' && booking.bookingReference && <p><strong>{copy('Booking reference', 'مرجع النزل')}:</strong> <bdi>{booking.bookingReference}</bdi></p>}{booking.status === 'booked' && Object.keys(booking.checkInInformation || {}).length > 0 && <div className="rounded-xl bg-white/[0.04] p-3"><strong>{copy('Check-in information', 'معلومات تسجيل الوصول')}</strong>{booking.checkInInformation.check_in_after_time && <p>{copy('Check-in after', 'تسجيل الوصول بعد')} {booking.checkInInformation.check_in_after_time}</p>}{booking.checkInInformation.check_in_before_time && <p>{copy('Check-in before', 'تسجيل الوصول قبل')} {booking.checkInInformation.check_in_before_time}</p>}{booking.checkInInformation.check_out_before_time && <p>{copy('Check-out before', 'تسجيل المغادرة قبل')} {booking.checkInInformation.check_out_before_time}</p>}</div>}{booking.status === 'booked' && booking.keyCollectionInstructions && <div className="rounded-xl bg-white/[0.04] p-3"><strong>{copy('Key collection', 'استلام المفتاح')}</strong><p className="mt-1">{booking.keyCollectionInstructions}</p></div>}</div>}
        {error && <p className="rounded-xl bg-red-400/10 p-3 text-sm text-red-200" role="alert">{error}</p>}
        {booking?.status === 'review' && <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm">{copy('Do not pay again. The travel desk will reconcile the payment and reservation.', 'لا تدفع مرة أخرى. سيطابق مكتب السفر الدفعة مع حجز النزل.')}</p>}
        {booking?.status === 'open' && booking.checkoutUrl && <Button block onClick={() => void openCheckout(booking.checkoutUrl!, "stay-booking/" + id).catch(() => setError(copy("Could not open checkout. Check your payment status.", "تعذر فتح صفحة الدفع. تحقق من حالة الدفع.")))}>{copy('Continue to payment', 'المتابعة إلى الدفع')}</Button>}
        {booking?.documentAvailable && booking.tripId && <TripDocument tripId={booking.tripId} />}
        {booking?.tripId && <Button block variant="secondary" onClick={() => onTrip(booking.tripId!)}>{copy('Open booking details', 'فتح تفاصيل الحجز')}</Button>}
        <Button block variant="ghost" loading={loading} onClick={() => void refresh()}>{copy('Check status', 'التحقق من الحالة')}</Button>
      </Card>
    </Screen>
  )
}
