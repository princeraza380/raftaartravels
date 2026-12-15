"""
Offline city directory powered by geonamescache (3,779 Indian cities + 34,000+ global cities).
Cached in memory on first access for sub-millisecond prefix & substring autocomplete without external API keys.
"""

from functools import lru_cache

try:
    import geonamescache
except ImportError:
    geonamescache = None


@lru_cache(maxsize=1)
def _load_city_catalog():
    if geonamescache is None:
        return [], {}

    gc = geonamescache.GeonamesCache()
    countries = gc.get_countries()
    raw_cities = gc.get_cities()

    # Keep highest-population entry per (name, countrycode) to avoid noisy duplicates
    deduped = {}
    for city in raw_cities.values():
        name = (city.get('name') or '').strip()
        if not name:
            continue
        cc = city.get('countrycode', '')
        key = (name.lower(), cc)
        pop = int(city.get('population') or 0)
        existing = deduped.get(key)
        if existing is None or pop > existing['population']:
            country_name = countries.get(cc, {}).get('name', cc)
            deduped[key] = {
                'name': name,
                'name_lower': name.lower(),
                'countrycode': cc,
                'country': country_name,
                'population': pop,
                'lat': float(city.get('latitude') or 0.0),
                'lng': float(city.get('longitude') or 0.0),
            }

    # Sort: Indian cities first, then by population descending
    catalog = sorted(
        deduped.values(),
        key=lambda c: (0 if c['countrycode'] == 'IN' else 1, -c['population']),
    )

    by_name_lower = {}
    for c in catalog:
        by_name_lower.setdefault(c['name_lower'], c)

    return catalog, by_name_lower


def search_all_cities(query='', limit=15, india_only=False):
    catalog, _ = _load_city_catalog()
    q = (query or '').strip().lower()

    if india_only:
        pool = [c for c in catalog if c['countrycode'] == 'IN']
    else:
        pool = catalog

    if not q:
        return pool[:limit]

    starts_in = []
    starts_global = []
    contains_in = []
    contains_global = []

    for c in pool:
        nl = c['name_lower']
        is_in = c['countrycode'] == 'IN'
        if nl.startswith(q):
            if is_in:
                starts_in.append(c)
            else:
                starts_global.append(c)
        elif q in nl:
            if is_in:
                contains_in.append(c)
            else:
                contains_global.append(c)

        if len(starts_in) >= limit:
            break

    combined = starts_in + starts_global + contains_in + contains_global
    return combined[:limit]


def get_catalog_stats():
    catalog, _ = _load_city_catalog()
    in_count = sum(1 for c in catalog if c['countrycode'] == 'IN')
    return {'total_cities': len(catalog), 'india_cities': in_count}


def find_city_coords(query_name):
    catalog, by_name_lower = _load_city_catalog()
    q = (query_name or '').strip().lower()
    if not q:
        return None
    if q in by_name_lower:
        return by_name_lower[q]
    for c in catalog:
        if c['name_lower'].startswith(q) or q in c['name_lower']:
            return c
    return None


def find_nearest_city(lat, lng):
    import math
    catalog, _ = _load_city_catalog()
    best = None
    best_dist = float('inf')
    for c in catalog:
        d = math.hypot(c['lat'] - float(lat), c['lng'] - float(lng))
        if d < best_dist:
            best_dist = d
            best = c
    return best
