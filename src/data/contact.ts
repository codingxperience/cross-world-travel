const phone = '+44 7869 684826'
const dialNumber = phone.replace(/\s/g, '')
const email = 'info@crossworldtravel.com'

export const CONTACT = {
  phone,
  phoneHref: `tel:${dialNumber}`,
  whatsappHref: `https://wa.me/${dialNumber.slice(1)}`,
  email,
  emailHref: `mailto:${email}`,
  website: 'crossworldtravel.com',
  websiteHref: 'https://www.crossworldtravel.com',
} as const
