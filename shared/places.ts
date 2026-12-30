/** A business found on OpenStreetMap. Empty text means the map does not list it, not that it does not exist. */
export interface Place { id: string; name: string; phone: string; email: string; website: string; address: string; map: string }
export interface PlaceSearch { area: string; places: Place[]; more: boolean }

/** Business types with their OpenStreetMap tags. Any other words are looked for in the business name. */
export const BUSINESS_TYPES: Record<string, string[]> = {
  'Accountants': ['office=accountant', 'office=tax_advisor'],
  'Architects': ['office=architect'],
  'Beauty salons': ['shop=beauty', 'shop=hairdresser'],
  'Builders and developers': ['office=construction_company', 'office=property_developer', 'craft=builder'],
  'Cafes': ['amenity=cafe'],
  'Car dealers': ['shop=car'],
  'Car repair': ['shop=car_repair'],
  'Clinics and doctors': ['amenity=clinic', 'amenity=doctors'],
  'Clothing shops': ['shop=clothes', 'shop=boutique'],
  'Coaching and training': ['amenity=training', 'amenity=language_school', 'office=educational_institution', 'amenity=prep_school'],
  'Dentists': ['amenity=dentist', 'healthcare=dentist'],
  'Electronics shops': ['shop=electronics', 'shop=mobile_phone', 'shop=computer'],
  'Estate agents': ['office=estate_agent'],
  'Event venues': ['amenity=events_venue', 'amenity=conference_centre'],
  'Furniture shops': ['shop=furniture', 'shop=interior_decoration'],
  'Gyms': ['leisure=fitness_centre'],
  'Hospitals': ['amenity=hospital'],
  'Hotels': ['tourism=hotel', 'tourism=guest_house', 'tourism=resort'],
  'Insurance agents': ['office=insurance'],
  'IT companies': ['office=it'],
  'Jewellers': ['shop=jewelry'],
  'Lawyers': ['office=lawyer'],
  'Opticians': ['shop=optician'],
  'Restaurants': ['amenity=restaurant'],
  'Roofers': ['craft=roofer'],
  'Schools': ['amenity=school', 'amenity=kindergarten'],
  'Travel agents': ['shop=travel_agency', 'office=travel_agent'],
  'Vets': ['amenity=veterinary'],
};

/** Shown as buttons. Every type here is a key of BUSINESS_TYPES. */
export const POPULAR_TYPES = ['Dentists', 'Clinics and doctors', 'Hotels', 'Restaurants', 'Gyms', 'Beauty salons', 'Estate agents', 'Schools', 'Clothing shops', 'Jewellers'];
export const POPULAR_CITIES = ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Mumbai', 'Pune'];

/** A business that an agent found on a web page. */
export interface WebFind { company: string; source_url: string; city: string; phone: string; email: string; website: string; contact: string; seen: string }
export const webLead = (w: WebFind, today: string) => ({
  name: w.company, company: w.company, city: w.city, source_url: w.source_url, phone: w.phone, email: w.email, website: w.website,
  notes: [`Found on the web on ${today}: ${w.source_url}`, w.contact && `Contact: ${w.contact}`, w.seen && `Seen: ${w.seen}`, !w.website && 'No website was found. Check on Google before saying they have none.'].filter(Boolean).join('\n'),
});

/** The lead that is saved for a business. The notes say where it came from, because the Sales agent reads them. */
export const placeLead = (p: Place, type: string, area: string, today: string, service = '') => ({
  name: p.name.slice(0, 200), company: p.name.slice(0, 200), city: area.slice(0, 100), source_url: p.map, phone: p.phone, email: p.email, website: p.website,
  notes: [`Found on OpenStreetMap on ${today}. Search: ${type} in ${area}.`, p.address && `Address: ${p.address}.`,
    !p.website && 'The map lists no website. Check on Google before saying they have none.', service && `Service to offer: ${service}.`].filter(Boolean).join('\n'),
});
