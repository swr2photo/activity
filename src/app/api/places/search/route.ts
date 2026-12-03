import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface PlaceResult {
  id: string;
  mainText: string;
  secondaryText?: string;
  description: string;
  lat: number;
  lng: number;
  category?: string;
  distanceMeters?: number;
  source: 'campus' | 'google' | 'nominatim' | 'photon';
}

/** สถานที่ยอดนิยมภายใน ม.อ. หาดใหญ่ และคณะวิทยาศาสตร์ (มีพิกัดจริง พร้อมค้นหาได้ทันที 0ms) */
const CAMPUS_PLACES: Array<{
  id: string;
  mainText: string;
  secondaryText: string;
  keywords: string[];
  lat: number;
  lng: number;
  category: string;
}> = [
  {
    id: 'psu-hatyai',
    mainText: 'มหาวิทยาลัยสงขลานครินทร์ วิทยาเขตหาดใหญ่',
    secondaryText: 'อ.หาดใหญ่ จ.สงขลา',
    keywords: ['ม.อ.', 'มอ', 'psu', 'สงขลานครินทร์', 'มหาลัย', 'มหาวิทยาลัย'],
    lat: 7.0078,
    lng: 100.4997,
    category: 'มหาวิทยาลัย',
  },
  {
    id: 'psu-sci',
    mainText: 'คณะวิทยาศาสตร์ มหาวิทยาลัยสงขลานครินทร์',
    secondaryText: 'ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา',
    keywords: ['วิทย์', 'วิทยาศาสตร์', 'sci', 'science', 'ม.อ.', 'psu', 'มหาวิทยาลัย'],
    lat: 7.0082,
    lng: 100.4991,
    category: 'คณะ',
  },
  {
    id: 'psu-bsc',
    mainText: 'อาคารปฏิบัติการพื้นฐานทางวิทยาศาสตร์ (BSc / ตึกฟักทอง)',
    secondaryText: 'คณะวิทยาศาสตร์ ม.อ. หาดใหญ่',
    keywords: ['bsc', 'ฟักทอง', 'ตึกฟักทอง', 'คณะวิทย์', 'วิทยาศาสตร์', 'bsc4', 'bsc 4'],
    lat: 7.0085,
    lng: 100.4987,
    category: 'อาคารเรียน',
  },
  {
    id: 'psu-sc',
    mainText: 'อาคารเรียนและปฏิบัติการวิทยาศาสตร์ (อาคาร Sc)',
    secondaryText: 'คณะวิทยาศาสตร์ ม.อ. หาดใหญ่',
    keywords: ['sc', 'ตึกวิทย์', 'คณะวิทยาศาสตร์', 'ม.อ.'],
    lat: 7.0089,
    lng: 100.4986,
    category: 'อาคารเรียน',
  },
  {
    id: 'psu-lrc',
    mainText: 'อาคารศูนย์ทรัพยากรการเรียนรู้ (LRC) ม.อ.',
    secondaryText: 'มหาวิทยาลัยสงขลานครินทร์ หาดใหญ่',
    keywords: ['lrc', 'ตึก lrc', 'ศูนย์ทรัพยากร', 'ม.อ.', 'มหาวิทยาลัย'],
    lat: 7.0088,
    lng: 100.5015,
    category: 'อาคารเรียน',
  },
  {
    id: 'psu-library',
    mainText: 'สำนักทรัพยากรการเรียนรู้คุณหญิงหลงฯ (หอสมุด ม.อ.)',
    secondaryText: 'มหาวิทยาลัยสงขลานครินทร์ หาดใหญ่',
    keywords: ['หอสมุด', 'ห้องสมุด', 'คุณหญิงหลง', 'library', 'ม.อ.'],
    lat: 7.0089,
    lng: 100.5008,
    category: 'ห้องสมุด',
  },
  {
    id: 'psu-icc',
    mainText: 'ศูนย์ประชุมนานาชาติฉลองสิริราชสมบัติครบ ๖๐ ปี ม.อ.',
    secondaryText: 'อ.หาดใหญ่ จ.สงขลา',
    keywords: ['ศูนย์ประชุม', 'icc', 'หอประชุม', 'คอนเวนชัน', 'ม.อ.', 'มหาวิทยาลัย'],
    lat: 7.0044,
    lng: 100.5023,
    category: 'หอประชุม',
  },
  {
    id: 'psu-student-activity',
    mainText: 'อาคารกิจกรรมนักศึกษา (ตึกกิจกรรม) ม.อ.',
    secondaryText: 'มหาวิทยาลัยสงขลานครินทร์ หาดใหญ่',
    keywords: ['ตึกกิจกรรม', 'อาคารกิจกรรม', 'สโมสร', 'องค์การนักศึกษา', 'ม.อ.'],
    lat: 7.0067,
    lng: 100.4969,
    category: 'อาคารกิจกรรม',
  },
  {
    id: 'psu-sport',
    mainText: 'ศูนย์กีฬาและสุขภาพ มหาวิทยาลัยสงขลานครินทร์',
    secondaryText: 'อ.หาดใหญ่ จ.สงขลา',
    keywords: ['สนามกีฬา', 'ศูนย์กีฬา', 'โรงยิม', 'กีฬา', 'ม.อ.', 'มหาวิทยาลัย'],
    lat: 7.0059,
    lng: 100.4946,
    category: 'สนามกีฬา',
  },
  {
    id: 'psu-father-square',
    mainText: 'ลานพระบิดา มหาวิทยาลัยสงขลานครินทร์',
    secondaryText: 'ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา',
    keywords: ['ลานพระบิดา', 'ลานกิจกรรม', 'อนุสาวรีย์', 'ม.อ.', 'มหาวิทยาลัย'],
    lat: 7.0076,
    lng: 100.4995,
    category: 'ลานกิจกรรม',
  },
];

const USER_AGENT = 'PSU-SCC-Activity/1.0 (https://event.psuscc.club)';

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function searchCampusPresets(q: string): PlaceResult[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  return CAMPUS_PLACES.filter(
    (p) =>
      p.mainText.toLowerCase().includes(needle) ||
      p.secondaryText.toLowerCase().includes(needle) ||
      p.keywords.some((k) => k.toLowerCase().includes(needle) || needle.includes(k.toLowerCase()))
  ).map((p) => ({
    id: `campus:${p.id}`,
    mainText: p.mainText,
    secondaryText: p.secondaryText,
    description: `${p.mainText}, ${p.secondaryText}`,
    lat: p.lat,
    lng: p.lng,
    category: p.category,
    source: 'campus',
  }));
}

async function searchGooglePlacesNew(
  q: string,
  country: string,
  biasLat?: number,
  biasLng?: number
): Promise<PlaceResult[]> {
  const apiKey = (
    process.env.GOOGLE_MAPS_SERVER_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  if (!apiKey) return [];

  try {
    const body: Record<string, unknown> = {
      textQuery: q,
      languageCode: 'th',
      regionCode: country.toUpperCase(),
      maxResultCount: 8,
    };
    if (biasLat !== undefined && biasLng !== undefined) {
      body.locationBias = {
        circle: {
          center: { latitude: biasLat, longitude: biasLng },
          radius: 50_000,
        },
      };
    }

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => null)) as { places?: any[] } | null;
    if (!Array.isArray(json?.places)) return [];

    return json.places
      .filter((p) => p?.location?.latitude != null && p?.location?.longitude != null)
      .map((p) => {
        const mainText = String(p.displayName?.text || '').trim();
        const secondaryText = String(p.formattedAddress || '').trim();
        return {
          id: `google:${p.id || `${p.location.latitude},${p.location.longitude}`}`,
          mainText: mainText || secondaryText,
          secondaryText: mainText && secondaryText !== mainText ? secondaryText : undefined,
          description: secondaryText || mainText,
          lat: Number(p.location.latitude),
          lng: Number(p.location.longitude),
          category: p.primaryTypeDisplayName?.text ? String(p.primaryTypeDisplayName.text) : undefined,
          source: 'google' as const,
        };
      });
  } catch {
    return [];
  }
}

function formatNominatimAddress(addr: Record<string, string> | undefined, skipName?: string): string {
  if (!addr) return '';
  const parts = [
    addr.road,
    addr.suburb || addr.quarter || addr.neighbourhood,
    addr.city_district || addr.county || addr.district,
    addr.city || addr.town || addr.municipality || addr.village,
    addr.state || addr.province,
  ]
    .map((s) => (s || '').trim())
    .filter((s) => Boolean(s) && s !== skipName);

  return Array.from(new Set(parts)).slice(0, 3).join(', ');
}

async function searchNominatim(
  q: string,
  country: string,
  biasLat?: number,
  biasLng?: number
): Promise<PlaceResult[]> {
  try {
    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      addressdetails: '1',
      namedetails: '1',
      limit: '10',
      'accept-language': 'th,en',
    });
    if (country && /^[a-z]{2}$/.test(country)) {
      params.set('countrycodes', country);
    }
    if (biasLat !== undefined && biasLng !== undefined) {
      // viewbox รอบตำแหน่งผู้ใช้ ~0.45 องศา (~50 กม.) แบบไม่ bounded เพื่อจัดอันดับใกล้ก่อนแต่ยังหาทั่วประเทศได้
      const d = 0.45;
      params.set(
        'viewbox',
        `${(biasLng - d).toFixed(4)},${(biasLat + d).toFixed(4)},${(biasLng + d).toFixed(4)},${(biasLat - d).toFixed(4)}`
      );
    }

    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'th,en;q=0.8',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const list = (await res.json().catch(() => null)) as any[] | null;
    if (!Array.isArray(list)) return [];

    return list
      .filter((r) => r?.lat != null && r?.lon != null)
      .map((r) => {
        const displayName = String(r.display_name || '').trim();
        const thName = r.namedetails?.['name:th'] || r.namedetails?.name || r.name || '';
        const mainText = String(thName).trim() || displayName.split(',')[0]?.trim() || displayName;
        const secondaryText =
          formatNominatimAddress(r.address, mainText) ||
          displayName
            .split(',')
            .slice(1, 4)
            .map((s: string) => s.trim())
            .filter(Boolean)
            .join(', ');
        return {
          id: `nom:${r.place_id || `${r.lat},${r.lon}`}`,
          mainText,
          secondaryText: secondaryText && secondaryText !== mainText ? secondaryText : undefined,
          description: secondaryText ? `${mainText}, ${secondaryText}` : mainText,
          lat: Number(r.lat),
          lng: Number(r.lon),
          category: r.type && r.type !== 'yes' ? String(r.type).replace(/_/g, ' ') : undefined,
          source: 'nominatim' as const,
        };
      });
  } catch {
    return [];
  }
}

async function searchPhoton(
  q: string,
  country: string,
  biasLat?: number,
  biasLng?: number
): Promise<PlaceResult[]> {
  try {
    const params = new URLSearchParams({
      q,
      limit: '10',
    });
    if (biasLat !== undefined && biasLng !== undefined) {
      params.set('lat', String(biasLat));
      params.set('lon', String(biasLng));
    } else if (country === 'th') {
      // โฟกัสประเทศไทย (ม.อ. หาดใหญ่ / ภาคใต้ / ไทย)
      params.set('lat', '7.0078');
      params.set('lon', '100.4997');
    }

    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => null)) as { features?: any[] } | null;
    if (!Array.isArray(json?.features)) return [];

    const countryUpper = country.toUpperCase();
    return json.features
      .filter((f) => {
        const coords = f?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return false;
        const cc = String(f?.properties?.countrycode || '').toUpperCase();
        if (countryUpper && cc && cc !== countryUpper) return false;
        return true;
      })
      .map((f, idx) => {
        const p = f.properties || {};
        const [lng, lat] = f.geometry.coordinates as [number, number];
        const mainText = String(p.name || p.street || p.city || p.state || '').trim();
        const secondaryParts = [p.street, p.district, p.city || p.county, p.state]
          .map((s) => String(s || '').trim())
          .filter((s) => Boolean(s) && s !== mainText);
        const secondaryText = Array.from(new Set(secondaryParts)).slice(0, 3).join(', ');
        return {
          id: `photon:${p.osm_id || idx}:${lat.toFixed(4)},${lng.toFixed(4)}`,
          mainText: mainText || secondaryText,
          secondaryText: secondaryText || undefined,
          description: secondaryText ? `${mainText}, ${secondaryText}` : mainText,
          lat: Number(lat),
          lng: Number(lng),
          category: p.osm_value ? String(p.osm_value).replace(/_/g, ' ') : undefined,
          source: 'photon' as const,
        };
      })
      .filter((r) => Boolean(r.mainText));
  } catch {
    return [];
  }
}

async function reverseGeocode(lat: number, lng: number) {
  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: String(lat),
      lon: String(lng),
      zoom: '18',
      addressdetails: '1',
      namedetails: '1',
      'accept-language': 'th,en',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'th,en;q=0.8',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const r = (await res.json().catch(() => null)) as any;
    if (!r || r.error) return null;
    const displayName = String(r.display_name || '').trim();
    const thName = r.namedetails?.['name:th'] || r.namedetails?.name || r.name || '';
    const mainText = String(thName).trim() || displayName.split(',')[0]?.trim() || displayName;
    const secondaryText = formatNominatimAddress(r.address, mainText);
    return {
      mainText,
      secondaryText: secondaryText || undefined,
      description: secondaryText ? `${mainText}, ${secondaryText}` : mainText,
      lat,
      lng,
    };
  } catch {
    return null;
  }
}

function mergeAndRank(
  lists: PlaceResult[][],
  query: string,
  biasLat?: number,
  biasLng?: number
): PlaceResult[] {
  const qLower = query.trim().toLowerCase();
  const deduped: PlaceResult[] = [];

  for (const list of lists) {
    for (const item of list) {
      if (!item.mainText || !Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
      const normName = item.mainText.toLowerCase().replace(/\s+/g, '');
      const duplicate = deduped.some((existing) => {
        const exName = existing.mainText.toLowerCase().replace(/\s+/g, '');
        if (exName === normName && haversineMeters(existing.lat, existing.lng, item.lat, item.lng) < 500) {
          return true;
        }
        return false;
      });
      if (duplicate) continue;

      const distanceMeters =
        biasLat !== undefined && biasLng !== undefined
          ? Math.round(haversineMeters(biasLat, biasLng, item.lat, item.lng))
          : undefined;
      deduped.push({ ...item, distanceMeters });
    }
  }

  const score = (p: PlaceResult): number => {
    let s = 0;
    const main = p.mainText.toLowerCase();
    if (p.source === 'campus') s += 40;
    else if (p.source === 'google') s += 25;
    else if (p.source === 'nominatim') s += 15;
    else s += 10;

    if (main === qLower) s += 60;
    else if (main.startsWith(qLower)) s += 35;
    else if (main.includes(qLower)) s += 20;

    if (p.distanceMeters !== undefined) {
      if (p.distanceMeters < 2_000) s += 30;
      else if (p.distanceMeters < 15_000) s += 20;
      else if (p.distanceMeters < 50_000) s += 10;
    }
    return s;
  };

  deduped.sort((a, b) => score(b) - score(a) || (a.distanceMeters ?? 1e12) - (b.distanceMeters ?? 1e12));
  return deduped.slice(0, 12);
}

/**
 * GET /api/places/search?q=มห&lat=7.008&lng=100.499&country=th
 * หรือ Reverse Geocode: GET /api/places/search?lat=7.008&lng=100.499
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') || '').trim();
  const country = (sp.get('country') || 'th').trim().toLowerCase().slice(0, 2);
  const latRaw = sp.get('lat');
  const lngRaw = sp.get('lng');
  const lat = latRaw !== null && latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : undefined;
  const lng = lngRaw !== null && lngRaw !== '' && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : undefined;

  // โหมด Reverse Geocode (แปลงพิกัดเป็นชื่อสถานที่)
  if (!q && lat !== undefined && lng !== undefined) {
    // ถ้าใกล้จุดในวิทยาเขต (<120 ม.) คืนชื่อที่คุ้นเคยทันที
    const nearestCampus = CAMPUS_PLACES.map((p) => ({
      p,
      dist: haversineMeters(lat, lng, p.lat, p.lng),
    })).sort((a, b) => a.dist - b.dist)[0];

    if (nearestCampus && nearestCampus.dist <= 120) {
      return NextResponse.json(
        {
          place: {
            mainText: nearestCampus.p.mainText,
            secondaryText: nearestCampus.p.secondaryText,
            description: `${nearestCampus.p.mainText}, ${nearestCampus.p.secondaryText}`,
            lat,
            lng,
          },
        },
        { headers: { 'Cache-Control': 'public, max-age=300' } }
      );
    }

    const place = await reverseGeocode(lat, lng);
    return NextResponse.json({ place }, { headers: { 'Cache-Control': 'public, max-age=300' } });
  }

  if (q.length < 1) {
    return NextResponse.json({ places: [] as PlaceResult[] });
  }
  if (q.length > 120) {
    return NextResponse.json({ error: 'คำค้นหายาวเกินไป' }, { status: 400 });
  }

  const campusHits = searchCampusPresets(q);

  // ยิง API ค้นหาสถานที่ฝั่งเซิร์ฟเวอร์พร้อมกัน (ไม่ติด ad-blocker และไม่ล่มเมื่อปิด billing)
  const [googleHits, nomHits, photonHits] = await Promise.all([
    searchGooglePlacesNew(q, country, lat, lng),
    searchNominatim(q, country, lat, lng),
    searchPhoton(q, country, lat, lng),
  ]);

  const places = mergeAndRank([campusHits, googleHits, nomHits, photonHits], q, lat, lng);

  return NextResponse.json(
    { places },
    {
      headers: {
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
      },
    }
  );
}
