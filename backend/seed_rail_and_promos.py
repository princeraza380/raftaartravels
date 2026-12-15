import os
import django
from decimal import Decimal
from datetime import timedelta

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from django.utils import timezone
from apps.accounts.models import User, WalletTransaction
from apps.rides.models import PromoCode
from apps.rail.models import RailwayStation, Train, TrainClassAvailability, RailBooking, RailPassenger
from apps.rail.station_directory import IRCTC_STATIONS


def seed_all():
    print("Seeding promo codes, all-India IRCTC stations, trains, and wallets...")

    # 1. Promo codes
    promos = [
        {'code': 'RAFTAAR50', 'description': '50% off up to ₹100 on any ride', 'discount_percent': 50, 'max_discount': Decimal('100.00'), 'min_fare': Decimal('60.00'), 'applicable_mode': ''},
        {'code': 'FIRST30', 'description': '30% off up to ₹150 on your trip', 'discount_percent': 30, 'max_discount': Decimal('150.00'), 'min_fare': Decimal('80.00'), 'applicable_mode': ''},
        {'code': 'AIRPORT20', 'description': '20% off up to ₹200 on Airport & Rail transfers', 'discount_percent': 20, 'max_discount': Decimal('200.00'), 'min_fare': Decimal('200.00'), 'applicable_mode': 'airport_transfer'},
        {'code': 'RENTAL15', 'description': '15% off up to ₹250 on Hourly Rentals', 'discount_percent': 15, 'max_discount': Decimal('250.00'), 'min_fare': Decimal('400.00'), 'applicable_mode': 'hourly_rental'},
    ]
    for p in promos:
        PromoCode.objects.update_or_create(code=p['code'], defaults=p)

    # 2. Ensure demo customer wallet starts at ₹0.00 unless manually recharged
    cust = User.objects.filter(username='aman_customer').first() or User.objects.filter(role='customer').first()

    # 3. Complete All-India IRCTC Stations Directory
    station_map = {}
    for code, name, city, state, priority in IRCTC_STATIONS:
        st, _ = RailwayStation.objects.update_or_create(
            code=code,
            defaults={'name': name, 'city': city, 'state': state, 'priority': priority},
        )
        station_map[code] = st

    # 4. Iconic Cross-India Trains with Multi-Stop Corridors & Full Classes
    trains_spec = [
        {
            'number': '22436',
            'name': 'New Delhi - Varanasi Vande Bharat Express',
            'type': 'Vande Bharat',
            'from': 'NDLS', 'to': 'BSB',
            'dep': '06:00', 'arr': '14:00', 'dur': Decimal('8.0'), 'dist': 759,
            'days': ['Tue', 'Wed', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '06:00', 'halt_min': 0, 'platform': 16, 'day': 1, 'distance_km': 0},
                {'code': 'CNB', 'name': 'Kanpur Central', 'arrival': '10:08', 'departure': '10:10', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 440},
                {'code': 'PRYJ', 'name': 'Prayagraj Jn', 'arrival': '12:08', 'departure': '12:10', 'halt_min': 2, 'platform': 4, 'day': 1, 'distance_km': 634},
                {'code': 'BSB', 'name': 'Varanasi Jn', 'arrival': '14:00', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 759},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('3315.00'), Decimal('500.00'), 18),
                ('CC', 'AC Chair Car', 'C', Decimal('1765.00'), Decimal('350.00'), 64),
            ],
        },
        {
            'number': '12015',
            'name': 'New Delhi - Ajmer Shatabdi Express',
            'type': 'Shatabdi',
            'from': 'NDLS', 'to': 'JP',
            'dep': '06:10', 'arr': '10:40', 'dur': Decimal('4.5'), 'dist': 308,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '06:10', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'DEC', 'name': 'Delhi Cantt', 'arrival': '06:36', 'departure': '06:38', 'halt_min': 2, 'platform': 2, 'day': 1, 'distance_km': 15},
                {'code': 'GGN', 'name': 'Gurugram', 'arrival': '06:51', 'departure': '06:53', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 31},
                {'code': 'AWR', 'name': 'Alwar Jn', 'arrival': '08:25', 'departure': '08:28', 'halt_min': 3, 'platform': 1, 'day': 1, 'distance_km': 157},
                {'code': 'JP', 'name': 'Jaipur Jn', 'arrival': '10:40', 'departure': 'Dest', 'halt_min': 0, 'platform': 3, 'day': 1, 'distance_km': 308},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('1540.00'), Decimal('400.00'), 24),
                ('CC', 'AC Chair Car', 'C', Decimal('795.00'), Decimal('250.00'), 78),
            ],
        },
        {
            'number': '12952',
            'name': 'Mumbai Central Tejas Rajdhani Express',
            'type': 'Rajdhani',
            'from': 'NDLS', 'to': 'MMCT',
            'dep': '16:55', 'arr': '08:35', 'dur': Decimal('15.7'), 'dist': 1386,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '16:55', 'halt_min': 0, 'platform': 3, 'day': 1, 'distance_km': 0},
                {'code': 'KOTA', 'name': 'Kota Jn', 'arrival': '21:30', 'departure': '21:40', 'halt_min': 10, 'platform': 2, 'day': 1, 'distance_km': 465},
                {'code': 'RTM', 'name': 'Ratlam Jn', 'arrival': '00:25', 'departure': '00:28', 'halt_min': 3, 'platform': 4, 'day': 2, 'distance_km': 732},
                {'code': 'BRC', 'name': 'Vadodara Jn', 'arrival': '03:40', 'departure': '03:50', 'halt_min': 10, 'platform': 1, 'day': 2, 'distance_km': 994},
                {'code': 'ST', 'name': 'Surat', 'arrival': '05:13', 'departure': '05:18', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 1123},
                {'code': 'BVI', 'name': 'Borivali', 'arrival': '07:48', 'departure': '07:50', 'halt_min': 2, 'platform': 6, 'day': 2, 'distance_km': 1356},
                {'code': 'MMCT', 'name': 'Mumbai Central', 'arrival': '08:35', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 2, 'distance_km': 1386},
            ],
            'classes': [
                ('1A', 'AC First Class', 'H', Decimal('4755.00'), Decimal('0.00'), 8),
                ('2A', 'AC 2 Tier', 'A', Decimal('2890.00'), Decimal('500.00'), 32),
                ('3A', 'AC 3 Tier', 'B', Decimal('2085.00'), Decimal('400.00'), 86),
            ],
        },
        {
            'number': '12005',
            'name': 'New Delhi - Kalka Shatabdi Express',
            'type': 'Shatabdi',
            'from': 'NDLS', 'to': 'CDG',
            'dep': '17:15', 'arr': '20:38', 'dur': Decimal('3.4'), 'dist': 266,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '17:15', 'halt_min': 0, 'platform': 2, 'day': 1, 'distance_km': 0},
                {'code': 'PNP', 'name': 'Panipat Jn', 'arrival': '18:22', 'departure': '18:24', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 89},
                {'code': 'KUN', 'name': 'Karnal', 'arrival': '18:45', 'departure': '18:47', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 123},
                {'code': 'UMB', 'name': 'Ambala Cantt', 'arrival': '19:48', 'departure': '19:53', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 198},
                {'code': 'CDG', 'name': 'Chandigarh Jn', 'arrival': '20:38', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 266},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('1420.00'), Decimal('350.00'), 21),
                ('CC', 'AC Chair Car', 'C', Decimal('710.00'), Decimal('220.00'), 94),
            ],
        },
        {
            'number': '12050',
            'name': 'Gatimaan Express',
            'type': 'Shatabdi',
            'from': 'NZM', 'to': 'VGLJ',
            'dep': '08:10', 'arr': '12:35', 'dur': Decimal('4.4'), 'dist': 403,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NZM', 'name': 'Hazrat Nizamuddin', 'arrival': 'Source', 'departure': '08:10', 'halt_min': 0, 'platform': 5, 'day': 1, 'distance_km': 0},
                {'code': 'AGC', 'name': 'Agra Cantt', 'arrival': '09:50', 'departure': '09:55', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 188},
                {'code': 'GWL', 'name': 'Gwalior Jn', 'arrival': '11:13', 'departure': '11:15', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 306},
                {'code': 'VGLJ', 'name': 'Virangana Lakshmibai Jhansi Jn', 'arrival': '12:35', 'departure': 'Dest', 'halt_min': 0, 'platform': 2, 'day': 1, 'distance_km': 403},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('2025.00'), Decimal('400.00'), 30),
                ('CC', 'AC Chair Car', 'C', Decimal('1055.00'), Decimal('250.00'), 112),
            ],
        },
        {
            'number': '12302',
            'name': 'Howrah Rajdhani Express',
            'type': 'Rajdhani',
            'from': 'NDLS', 'to': 'HWH',
            'dep': '16:50', 'arr': '10:05', 'dur': Decimal('17.2'), 'dist': 1451,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '16:50', 'halt_min': 0, 'platform': 9, 'day': 1, 'distance_km': 0},
                {'code': 'CNB', 'name': 'Kanpur Central', 'arrival': '21:35', 'departure': '21:40', 'halt_min': 5, 'platform': 2, 'day': 1, 'distance_km': 440},
                {'code': 'PRYJ', 'name': 'Prayagraj Jn', 'arrival': '23:42', 'departure': '23:44', 'halt_min': 2, 'platform': 3, 'day': 1, 'distance_km': 634},
                {'code': 'DDU', 'name': 'Pt. DD Upadhyaya Jn', 'arrival': '01:30', 'departure': '01:40', 'halt_min': 10, 'platform': 4, 'day': 2, 'distance_km': 781},
                {'code': 'GAYA', 'name': 'Gaya Jn', 'arrival': '03:55', 'departure': '03:58', 'halt_min': 3, 'platform': 1, 'day': 2, 'distance_km': 985},
                {'code': 'DHN', 'name': 'Dhanbad Jn', 'arrival': '06:15', 'departure': '06:20', 'halt_min': 5, 'platform': 2, 'day': 2, 'distance_km': 1185},
                {'code': 'ASN', 'name': 'Asansol Jn', 'arrival': '07:10', 'departure': '07:12', 'halt_min': 2, 'platform': 5, 'day': 2, 'distance_km': 1244},
                {'code': 'HWH', 'name': 'Howrah Jn', 'arrival': '10:05', 'departure': 'Dest', 'halt_min': 0, 'platform': 9, 'day': 2, 'distance_km': 1451},
            ],
            'classes': [
                ('1A', 'AC First Class', 'H', Decimal('4995.00'), Decimal('0.00'), 6),
                ('2A', 'AC 2 Tier', 'A', Decimal('3015.00'), Decimal('500.00'), 28),
                ('3A', 'AC 3 Tier', 'B', Decimal('2180.00'), Decimal('400.00'), 72),
                ('3E', 'AC 3 Economy', 'M', Decimal('1945.00'), Decimal('350.00'), 44),
            ],
        },
        {
            'number': '12310',
            'name': 'Rajendra Nagar (Patna) Tejas Rajdhani Express',
            'type': 'Rajdhani',
            'from': 'NDLS', 'to': 'PNBE',
            'dep': '17:10', 'arr': '04:40', 'dur': Decimal('11.5'), 'dist': 1001,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '17:10', 'halt_min': 0, 'platform': 12, 'day': 1, 'distance_km': 0},
                {'code': 'CNB', 'name': 'Kanpur Central', 'arrival': '21:50', 'departure': '21:55', 'halt_min': 5, 'platform': 4, 'day': 1, 'distance_km': 440},
                {'code': 'PRYJ', 'name': 'Prayagraj Jn', 'arrival': '23:52', 'departure': '23:54', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 634},
                {'code': 'DDU', 'name': 'Pt. DD Upadhyaya Jn', 'arrival': '01:50', 'departure': '02:00', 'halt_min': 10, 'platform': 2, 'day': 2, 'distance_km': 781},
                {'code': 'PNBE', 'name': 'Patna Jn', 'arrival': '04:40', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 2, 'distance_km': 1001},
            ],
            'classes': [
                ('1A', 'AC First Class', 'H', Decimal('4150.00'), Decimal('0.00'), 5),
                ('2A', 'AC 2 Tier', 'A', Decimal('2480.00'), Decimal('450.00'), 26),
                ('3A', 'AC 3 Tier', 'B', Decimal('1790.00'), Decimal('350.00'), 62),
            ],
        },
        {
            'number': '12566',
            'name': 'Bihar Sampark Kranti Superfast Express',
            'type': 'Superfast',
            'from': 'NDLS', 'to': 'DBG',
            'dep': '13:00', 'arr': '09:30', 'dur': Decimal('20.5'), 'dist': 1173,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '13:00', 'halt_min': 0, 'platform': 14, 'day': 1, 'distance_km': 0},
                {'code': 'CNB', 'name': 'Kanpur Central', 'arrival': '18:10', 'departure': '18:15', 'halt_min': 5, 'platform': 5, 'day': 1, 'distance_km': 440},
                {'code': 'LKO', 'name': 'Lucknow Charbagh', 'arrival': '20:05', 'departure': '20:15', 'halt_min': 10, 'platform': 2, 'day': 1, 'distance_km': 514},
                {'code': 'GKP', 'name': 'Gorakhpur Jn', 'arrival': '01:15', 'departure': '01:25', 'halt_min': 10, 'platform': 1, 'day': 2, 'distance_km': 789},
                {'code': 'CPR', 'name': 'Chhapra Jn', 'arrival': '04:30', 'departure': '04:35', 'halt_min': 5, 'platform': 3, 'day': 2, 'distance_km': 971},
                {'code': 'MFP', 'name': 'Muzaffarpur Jn', 'arrival': '06:50', 'departure': '06:55', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 1084},
                {'code': 'DBG', 'name': 'Darbhanga Jn', 'arrival': '09:30', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 2, 'distance_km': 1173},
            ],
            'classes': [
                ('2A', 'AC 2 Tier', 'A', Decimal('2140.00'), Decimal('400.00'), 14),
                ('3A', 'AC 3 Tier', 'B', Decimal('1495.00'), Decimal('350.00'), 38),
                ('3E', 'AC 3 Economy', 'M', Decimal('1380.00'), Decimal('300.00'), 54),
                ('SL', 'Sleeper (SL)', 'S', Decimal('565.00'), Decimal('150.00'), 128),
                ('2S', 'Second Sitting (2S)', 'D', Decimal('345.00'), Decimal('45.00'), 90),
            ],
        },
        {
            'number': '12424',
            'name': 'Dibrugarh Rajdhani Express',
            'type': 'Rajdhani',
            'from': 'NDLS', 'to': 'GHY',
            'dep': '16:20', 'arr': '15:30', 'dur': Decimal('23.2'), 'dist': 1916,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '16:20', 'halt_min': 0, 'platform': 8, 'day': 1, 'distance_km': 0},
                {'code': 'CNB', 'name': 'Kanpur Central', 'arrival': '21:05', 'departure': '21:10', 'halt_min': 5, 'platform': 6, 'day': 1, 'distance_km': 440},
                {'code': 'PRYJ', 'name': 'Prayagraj Jn', 'arrival': '23:10', 'departure': '23:12', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 634},
                {'code': 'PPTA', 'name': 'Patliputra Jn', 'arrival': '04:05', 'departure': '04:15', 'halt_min': 10, 'platform': 1, 'day': 2, 'distance_km': 1009},
                {'code': 'NJP', 'name': 'New Jalpaiguri Jn', 'arrival': '11:30', 'departure': '11:40', 'halt_min': 10, 'platform': 2, 'day': 2, 'distance_km': 1482},
                {'code': 'GHY', 'name': 'Guwahati', 'arrival': '15:30', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 2, 'distance_km': 1916},
            ],
            'classes': [
                ('1A', 'AC First Class', 'H', Decimal('5890.00'), Decimal('0.00'), 4),
                ('2A', 'AC 2 Tier', 'A', Decimal('3480.00'), Decimal('500.00'), 18),
                ('3A', 'AC 3 Tier', 'B', Decimal('2495.00'), Decimal('400.00'), 56),
            ],
        },
        {
            'number': '12622',
            'name': 'Tamil Nadu Superfast Express',
            'type': 'Superfast',
            'from': 'NDLS', 'to': 'MAS',
            'dep': '21:05', 'arr': '06:35', 'dur': Decimal('33.5'), 'dist': 2182,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '21:05', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'AGC', 'name': 'Agra Cantt', 'arrival': '23:30', 'departure': '23:35', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 195},
                {'code': 'GWL', 'name': 'Gwalior Jn', 'arrival': '01:02', 'departure': '01:05', 'halt_min': 3, 'platform': 2, 'day': 2, 'distance_km': 313},
                {'code': 'VGLJ', 'name': 'Jhansi Jn', 'arrival': '02:20', 'departure': '02:28', 'halt_min': 8, 'platform': 3, 'day': 2, 'distance_km': 410},
                {'code': 'BPL', 'name': 'Bhopal Jn', 'arrival': '06:00', 'departure': '06:10', 'halt_min': 10, 'platform': 2, 'day': 2, 'distance_km': 701},
                {'code': 'NGP', 'name': 'Nagpur Jn', 'arrival': '12:00', 'departure': '12:05', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 1090},
                {'code': 'BZA', 'name': 'Vijayawada Jn', 'arrival': '21:55', 'departure': '22:05', 'halt_min': 10, 'platform': 1, 'day': 2, 'distance_km': 1752},
                {'code': 'MAS', 'name': 'MGR Chennai Central', 'arrival': '06:35', 'departure': 'Dest', 'halt_min': 0, 'platform': 5, 'day': 3, 'distance_km': 2182},
            ],
            'classes': [
                ('1A', 'AC First Class', 'H', Decimal('5280.00'), Decimal('0.00'), 6),
                ('2A', 'AC 2 Tier', 'A', Decimal('3110.00'), Decimal('500.00'), 24),
                ('3A', 'AC 3 Tier', 'B', Decimal('2140.00'), Decimal('400.00'), 68),
                ('SL', 'Sleeper (SL)', 'S', Decimal('845.00'), Decimal('200.00'), 144),
            ],
        },
        {
            'number': '22692',
            'name': 'KSR Bengaluru Rajdhani Express',
            'type': 'Rajdhani',
            'from': 'NZM', 'to': 'SBC',
            'dep': '19:50', 'arr': '05:20', 'dur': Decimal('33.5'), 'dist': 2367,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NZM', 'name': 'Hazrat Nizamuddin', 'arrival': 'Source', 'departure': '19:50', 'halt_min': 0, 'platform': 4, 'day': 1, 'distance_km': 0},
                {'code': 'VGLJ', 'name': 'Jhansi Jn', 'arrival': '00:25', 'departure': '00:30', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 403},
                {'code': 'BPL', 'name': 'Bhopal Jn', 'arrival': '03:55', 'departure': '04:05', 'halt_min': 10, 'platform': 1, 'day': 2, 'distance_km': 694},
                {'code': 'NGP', 'name': 'Nagpur Jn', 'arrival': '09:30', 'departure': '09:35', 'halt_min': 5, 'platform': 2, 'day': 2, 'distance_km': 1083},
                {'code': 'SC', 'name': 'Secunderabad Jn', 'arrival': '17:50', 'departure': '18:05', 'halt_min': 15, 'platform': 1, 'day': 2, 'distance_km': 1660},
                {'code': 'SBC', 'name': 'KSR Bengaluru City', 'arrival': '05:20', 'departure': 'Dest', 'halt_min': 0, 'platform': 4, 'day': 3, 'distance_km': 2367},
            ],
            'classes': [
                ('1A', 'AC First Class', 'H', Decimal('6420.00'), Decimal('0.00'), 4),
                ('2A', 'AC 2 Tier', 'A', Decimal('3840.00'), Decimal('550.00'), 20),
                ('3A', 'AC 3 Tier', 'B', Decimal('2710.00'), Decimal('420.00'), 54),
            ],
        },
        {
            'number': '20901',
            'name': 'Mumbai Central - Gandhinagar Vande Bharat Express',
            'type': 'Vande Bharat',
            'from': 'MMCT', 'to': 'ADI',
            'dep': '06:00', 'arr': '11:25', 'dur': Decimal('5.4'), 'dist': 492,
            'days': ['Mon', 'Tue', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'MMCT', 'name': 'Mumbai Central', 'arrival': 'Source', 'departure': '06:00', 'halt_min': 0, 'platform': 4, 'day': 1, 'distance_km': 0},
                {'code': 'BVI', 'name': 'Borivali', 'arrival': '06:24', 'departure': '06:26', 'halt_min': 2, 'platform': 7, 'day': 1, 'distance_km': 30},
                {'code': 'VAPI', 'name': 'Vapi', 'arrival': '07:45', 'departure': '07:47', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 168},
                {'code': 'ST', 'name': 'Surat', 'arrival': '08:40', 'departure': '08:43', 'halt_min': 3, 'platform': 1, 'day': 1, 'distance_km': 263},
                {'code': 'BRC', 'name': 'Vadodara Jn', 'arrival': '09:50', 'departure': '09:55', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 392},
                {'code': 'ADI', 'name': 'Ahmedabad Jn', 'arrival': '11:25', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 492},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('2505.00'), Decimal('450.00'), 16),
                ('CC', 'AC Chair Car', 'C', Decimal('1260.00'), Decimal('300.00'), 58),
            ],
        },
        {
            'number': '12123',
            'name': 'Deccan Queen Superfast Express',
            'type': 'Superfast',
            'from': 'CSMT', 'to': 'PUNE',
            'dep': '17:10', 'arr': '20:25', 'dur': Decimal('3.3'), 'dist': 192,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'CSMT', 'name': 'Mumbai CSMT', 'arrival': 'Source', 'departure': '17:10', 'halt_min': 0, 'platform': 10, 'day': 1, 'distance_km': 0},
                {'code': 'DR', 'name': 'Dadar Central', 'arrival': '17:21', 'departure': '17:23', 'halt_min': 2, 'platform': 5, 'day': 1, 'distance_km': 9},
                {'code': 'TNA', 'name': 'Thane', 'arrival': '17:42', 'departure': '17:44', 'halt_min': 2, 'platform': 4, 'day': 1, 'distance_km': 33},
                {'code': 'KYN', 'name': 'Kalyan Jn', 'arrival': '18:05', 'departure': '18:07', 'halt_min': 2, 'platform': 4, 'day': 1, 'distance_km': 54},
                {'code': 'PUNE', 'name': 'Pune Jn', 'arrival': '20:25', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 192},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('1085.00'), Decimal('250.00'), 14),
                ('CC', 'AC Chair Car', 'C', Decimal('385.00'), Decimal('120.00'), 72),
                ('2S', 'Second Sitting (2S)', 'D', Decimal('115.00'), Decimal('30.00'), 140),
            ],
        },
        {
            'number': '20607',
            'name': 'MGR Chennai Central - Mysuru Vande Bharat Express',
            'type': 'Vande Bharat',
            'from': 'MAS', 'to': 'MYS',
            'dep': '05:50', 'arr': '12:20', 'dur': Decimal('6.5'), 'dist': 500,
            'days': ['Mon', 'Tue', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'MAS', 'name': 'MGR Chennai Central', 'arrival': 'Source', 'departure': '05:50', 'halt_min': 0, 'platform': 6, 'day': 1, 'distance_km': 0},
                {'code': 'KPD', 'name': 'Katpadi Jn', 'arrival': '07:23', 'departure': '07:25', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 130},
                {'code': 'SBC', 'name': 'KSR Bengaluru City', 'arrival': '10:20', 'departure': '10:25', 'halt_min': 5, 'platform': 7, 'day': 1, 'distance_km': 362},
                {'code': 'MYS', 'name': 'Mysuru Jn', 'arrival': '12:20', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 500},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('2515.00'), Decimal('400.00'), 20),
                ('CC', 'AC Chair Car', 'C', Decimal('1365.00'), Decimal('280.00'), 66),
            ],
        },
        {
            'number': '20701',
            'name': 'Secunderabad - Tirupati Vande Bharat Express',
            'type': 'Vande Bharat',
            'from': 'SC', 'to': 'TPTY',
            'dep': '06:15', 'arr': '14:30', 'dur': Decimal('8.3'), 'dist': 661,
            'days': ['Mon', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'SC', 'name': 'Secunderabad Jn', 'arrival': 'Source', 'departure': '06:15', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'GNT', 'name': 'Guntur Jn', 'arrival': '09:45', 'departure': '09:47', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 298},
                {'code': 'NLR', 'name': 'Nellore', 'arrival': '12:25', 'departure': '12:27', 'halt_min': 2, 'platform': 2, 'day': 1, 'distance_km': 520},
                {'code': 'TPTY', 'name': 'Tirupati', 'arrival': '14:30', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 661},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('3080.00'), Decimal('450.00'), 18),
                ('CC', 'AC Chair Car', 'C', Decimal('1680.00'), Decimal('320.00'), 64),
            ],
        },
        {
            'number': '22895',
            'name': 'Howrah - Puri Vande Bharat Express',
            'type': 'Vande Bharat',
            'from': 'HWH', 'to': 'PURI',
            'dep': '06:10', 'arr': '12:35', 'dur': Decimal('6.4'), 'dist': 500,
            'days': ['Mon', 'Tue', 'Wed', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'HWH', 'name': 'Howrah Jn', 'arrival': 'Source', 'departure': '06:10', 'halt_min': 0, 'platform': 8, 'day': 1, 'distance_km': 0},
                {'code': 'KGP', 'name': 'Kharagpur Jn', 'arrival': '07:40', 'departure': '07:42', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 115},
                {'code': 'BLS', 'name': 'Balasore', 'arrival': '09:03', 'departure': '09:05', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 231},
                {'code': 'CTC', 'name': 'Cuttack Jn', 'arrival': '11:10', 'departure': '11:12', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 409},
                {'code': 'BBS', 'name': 'Bhubaneswar', 'arrival': '11:40', 'departure': '11:44', 'halt_min': 4, 'platform': 1, 'day': 1, 'distance_km': 437},
                {'code': 'PURI', 'name': 'Puri', 'arrival': '12:35', 'departure': 'Dest', 'halt_min': 0, 'platform': 2, 'day': 1, 'distance_km': 500},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('2595.00'), Decimal('400.00'), 22),
                ('CC', 'AC Chair Car', 'C', Decimal('1430.00'), Decimal('300.00'), 70),
            ],
        },
        {
            'number': '22477',
            'name': 'New Delhi - SMVD Katra Vande Bharat Express',
            'type': 'Vande Bharat',
            'from': 'NDLS', 'to': 'SVDK',
            'dep': '06:00', 'arr': '14:00', 'dur': Decimal('8.0'), 'dist': 655,
            'days': ['Mon', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '06:00', 'halt_min': 0, 'platform': 16, 'day': 1, 'distance_km': 0},
                {'code': 'UMB', 'name': 'Ambala Cantt', 'arrival': '08:10', 'departure': '08:12', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 198},
                {'code': 'LDH', 'name': 'Ludhiana Jn', 'arrival': '09:19', 'departure': '09:21', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 312},
                {'code': 'PTKC', 'name': 'Pathankot Cantt', 'arrival': '11:38', 'departure': '11:40', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 477},
                {'code': 'JAT', 'name': 'Jammu Tawi', 'arrival': '12:38', 'departure': '12:40', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 577},
                {'code': 'SVDK', 'name': 'SMVD Katra', 'arrival': '14:00', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 655},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('3055.00'), Decimal('450.00'), 14),
                ('CC', 'AC Chair Car', 'C', Decimal('1665.00'), Decimal('320.00'), 52),
            ],
        },
        {
            'number': '12002',
            'name': 'New Delhi - Rani Kamalapati (Bhopal) Shatabdi Express',
            'type': 'Shatabdi',
            'from': 'NDLS', 'to': 'RKMP',
            'dep': '06:00', 'arr': '14:40', 'dur': Decimal('8.7'), 'dist': 707,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '06:00', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'MTJ', 'name': 'Mathura Jn', 'arrival': '07:21', 'departure': '07:22', 'halt_min': 1, 'platform': 2, 'day': 1, 'distance_km': 141},
                {'code': 'AGC', 'name': 'Agra Cantt', 'arrival': '07:57', 'departure': '08:02', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 195},
                {'code': 'GWL', 'name': 'Gwalior Jn', 'arrival': '09:18', 'departure': '09:20', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 313},
                {'code': 'VGLJ', 'name': 'Jhansi Jn', 'arrival': '10:35', 'departure': '10:43', 'halt_min': 8, 'platform': 2, 'day': 1, 'distance_km': 410},
                {'code': 'BPL', 'name': 'Bhopal Jn', 'arrival': '14:25', 'departure': '14:28', 'halt_min': 3, 'platform': 1, 'day': 1, 'distance_km': 701},
                {'code': 'RKMP', 'name': 'Rani Kamalapati', 'arrival': '14:40', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 707},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('2980.00'), Decimal('450.00'), 19),
                ('CC', 'AC Chair Car', 'C', Decimal('1540.00'), Decimal('300.00'), 72),
            ],
        },
        {
            'number': '82501',
            'name': 'Lucknow - New Delhi IRCTC Tejas Express',
            'type': 'Tejas',
            'from': 'LJN', 'to': 'NDLS',
            'dep': '06:10', 'arr': '12:25', 'dur': Decimal('6.3'), 'dist': 511,
            'days': ['Mon', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'LJN', 'name': 'Lucknow Junction NER', 'arrival': 'Source', 'departure': '06:10', 'halt_min': 0, 'platform': 6, 'day': 1, 'distance_km': 0},
                {'code': 'CNB', 'name': 'Kanpur Central', 'arrival': '07:20', 'departure': '07:25', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 74},
                {'code': 'GZB', 'name': 'Ghaziabad Jn', 'arrival': '11:45', 'departure': '11:47', 'halt_min': 2, 'platform': 2, 'day': 1, 'distance_km': 491},
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': '12:25', 'departure': 'Dest', 'halt_min': 0, 'platform': 9, 'day': 1, 'distance_km': 511},
            ],
            'classes': [
                ('EC', 'Executive Chair Car', 'E', Decimal('2480.00'), Decimal('400.00'), 20),
                ('CC', 'AC Chair Car', 'C', Decimal('1425.00'), Decimal('280.00'), 76),
            ],
        },
        {
            'number': '12860',
            'name': 'Gitanjali Superfast Express',
            'type': 'Superfast',
            'from': 'HWH', 'to': 'CSMT',
            'dep': '14:05', 'arr': '21:20', 'dur': Decimal('31.3'), 'dist': 1968,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'HWH', 'name': 'Howrah Jn', 'arrival': 'Source', 'departure': '14:05', 'halt_min': 0, 'platform': 22, 'day': 1, 'distance_km': 0},
                {'code': 'KGP', 'name': 'Kharagpur Jn', 'arrival': '15:48', 'departure': '15:53', 'halt_min': 5, 'platform': 3, 'day': 1, 'distance_km': 115},
                {'code': 'TATA', 'name': 'Tatanagar Jn', 'arrival': '17:38', 'departure': '17:45', 'halt_min': 7, 'platform': 3, 'day': 1, 'distance_km': 250},
                {'code': 'ROU', 'name': 'Rourkela Jn', 'arrival': '19:20', 'departure': '19:28', 'halt_min': 8, 'platform': 1, 'day': 1, 'distance_km': 413},
                {'code': 'BSP', 'name': 'Bilaspur Jn', 'arrival': '00:15', 'departure': '00:30', 'halt_min': 15, 'platform': 2, 'day': 2, 'distance_km': 718},
                {'code': 'R', 'name': 'Raipur Jn', 'arrival': '02:05', 'departure': '02:10', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 829},
                {'code': 'NGP', 'name': 'Nagpur Jn', 'arrival': '07:20', 'departure': '07:25', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 1131},
                {'code': 'PUNE', 'name': 'Pune Jn', 'arrival': '17:40', 'departure': '17:45', 'halt_min': 5, 'platform': 2, 'day': 2, 'distance_km': 1776},
                {'code': 'CSMT', 'name': 'Mumbai CSMT', 'arrival': '21:20', 'departure': 'Dest', 'halt_min': 0, 'platform': 15, 'day': 2, 'distance_km': 1968},
            ],
            'classes': [
                ('2A', 'AC 2 Tier', 'A', Decimal('2860.00'), Decimal('480.00'), 22),
                ('3A', 'AC 3 Tier', 'B', Decimal('1985.00'), Decimal('380.00'), 58),
                ('SL', 'Sleeper (SL)', 'S', Decimal('765.00'), Decimal('180.00'), 145),
            ],
        },
        {
            'number': '12636',
            'name': 'Vaigai Superfast Express',
            'type': 'Superfast',
            'from': 'MDU', 'to': 'MS',
            'dep': '07:10', 'arr': '14:30', 'dur': Decimal('7.3'), 'dist': 497,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'MDU', 'name': 'Madurai Jn', 'arrival': 'Source', 'departure': '07:10', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'TPJ', 'name': 'Tiruchchirappalli Jn', 'arrival': '09:05', 'departure': '09:10', 'halt_min': 5, 'platform': 1, 'day': 1, 'distance_km': 157},
                {'code': 'TBM', 'name': 'Tambaram', 'arrival': '13:53', 'departure': '13:55', 'halt_min': 2, 'platform': 4, 'day': 1, 'distance_km': 472},
                {'code': 'MS', 'name': 'Chennai Egmore', 'arrival': '14:30', 'departure': 'Dest', 'halt_min': 0, 'platform': 4, 'day': 1, 'distance_km': 497},
            ],
            'classes': [
                ('CC', 'AC Chair Car', 'C', Decimal('695.00'), Decimal('180.00'), 62),
                ('2S', 'Second Sitting (2S)', 'D', Decimal('195.00'), Decimal('40.00'), 180),
            ],
        },
        {
            'number': '12625',
            'name': 'Kerala Superfast Express',
            'type': 'Superfast',
            'from': 'TVC', 'to': 'NDLS',
            'dep': '12:30', 'arr': '13:15', 'dur': Decimal('48.8'), 'dist': 3036,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'TVC', 'name': 'Thiruvananthapuram Central', 'arrival': 'Source', 'departure': '12:30', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'QLN', 'name': 'Kollam Jn', 'arrival': '13:22', 'departure': '13:25', 'halt_min': 3, 'platform': 1, 'day': 1, 'distance_km': 65},
                {'code': 'ERS', 'name': 'Ernakulam Jn', 'arrival': '16:25', 'departure': '16:30', 'halt_min': 5, 'platform': 3, 'day': 1, 'distance_km': 221},
                {'code': 'TCR', 'name': 'Thrissur', 'arrival': '17:47', 'departure': '17:50', 'halt_min': 3, 'platform': 2, 'day': 1, 'distance_km': 295},
                {'code': 'CBE', 'name': 'Coimbatore Jn', 'arrival': '19:45', 'departure': '19:48', 'halt_min': 3, 'platform': 1, 'day': 1, 'distance_km': 457},
                {'code': 'TPTY', 'name': 'Tirupati', 'arrival': '04:05', 'departure': '04:07', 'halt_min': 2, 'platform': 2, 'day': 2, 'distance_km': 934},
                {'code': 'BZA', 'name': 'Vijayawada Jn', 'arrival': '10:30', 'departure': '10:40', 'halt_min': 10, 'platform': 6, 'day': 2, 'distance_km': 1321},
                {'code': 'NGP', 'name': 'Nagpur Jn', 'arrival': '20:10', 'departure': '20:15', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 1945},
                {'code': 'BPL', 'name': 'Bhopal Jn', 'arrival': '02:35', 'departure': '02:45', 'halt_min': 10, 'platform': 2, 'day': 3, 'distance_km': 2334},
                {'code': 'AGC', 'name': 'Agra Cantt', 'arrival': '09:50', 'departure': '09:55', 'halt_min': 5, 'platform': 1, 'day': 3, 'distance_km': 2841},
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': '13:15', 'departure': 'Dest', 'halt_min': 0, 'platform': 3, 'day': 3, 'distance_km': 3036},
            ],
            'classes': [
                ('2A', 'AC 2 Tier', 'A', Decimal('3640.00'), Decimal('550.00'), 14),
                ('3A', 'AC 3 Tier', 'B', Decimal('2495.00'), Decimal('420.00'), 42),
                ('3E', 'AC 3 Economy', 'M', Decimal('2290.00'), Decimal('350.00'), 36),
                ('SL', 'Sleeper (SL)', 'S', Decimal('965.00'), Decimal('200.00'), 112),
            ],
        },
        {
            'number': '12134',
            'name': 'Mangaluru - Mumbai CSMT Superfast Express',
            'type': 'Superfast',
            'from': 'MAJN', 'to': 'CSMT',
            'dep': '16:35', 'arr': '10:25', 'dur': Decimal('17.8'), 'dist': 892,
            'days': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            'stops': [
                {'code': 'MAJN', 'name': 'Mangaluru Jn', 'arrival': 'Source', 'departure': '16:35', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'MAO', 'name': 'Madgaon Jn (Goa)', 'arrival': '21:10', 'departure': '21:20', 'halt_min': 10, 'platform': 1, 'day': 1, 'distance_km': 312},
                {'code': 'THVM', 'name': 'Thivim (Goa)', 'arrival': '22:08', 'departure': '22:10', 'halt_min': 2, 'platform': 1, 'day': 1, 'distance_km': 376},
                {'code': 'PNVL', 'name': 'Panvel Jn', 'arrival': '08:40', 'departure': '08:45', 'halt_min': 5, 'platform': 6, 'day': 2, 'distance_km': 824},
                {'code': 'TNA', 'name': 'Thane', 'arrival': '09:30', 'departure': '09:33', 'halt_min': 3, 'platform': 7, 'day': 2, 'distance_km': 859},
                {'code': 'CSMT', 'name': 'Mumbai CSMT', 'arrival': '10:25', 'departure': 'Dest', 'halt_min': 0, 'platform': 16, 'day': 2, 'distance_km': 892},
            ],
            'classes': [
                ('2A', 'AC 2 Tier', 'A', Decimal('1785.00'), Decimal('400.00'), 18),
                ('3A', 'AC 3 Tier', 'B', Decimal('1265.00'), Decimal('320.00'), 46),
                ('SL', 'Sleeper (SL)', 'S', Decimal('485.00'), Decimal('140.00'), 120),
            ],
        },
        {
            'number': '22905',
            'name': 'Okha - Howrah Shalimar Superfast Express',
            'type': 'Superfast',
            'from': 'RJT', 'to': 'SHM',
            'dep': '10:50', 'arr': '03:50', 'dur': Decimal('41.0'), 'dist': 2345,
            'days': ['Sun'],
            'stops': [
                {'code': 'RJT', 'name': 'Rajkot Jn', 'arrival': 'Source', 'departure': '10:50', 'halt_min': 0, 'platform': 1, 'day': 1, 'distance_km': 0},
                {'code': 'ADI', 'name': 'Ahmedabad Jn', 'arrival': '14:55', 'departure': '15:10', 'halt_min': 15, 'platform': 3, 'day': 1, 'distance_km': 246},
                {'code': 'ST', 'name': 'Surat', 'arrival': '19:10', 'departure': '19:15', 'halt_min': 5, 'platform': 2, 'day': 1, 'distance_km': 475},
                {'code': 'NGP', 'name': 'Nagpur Jn', 'arrival': '06:35', 'departure': '06:40', 'halt_min': 5, 'platform': 1, 'day': 2, 'distance_km': 1212},
                {'code': 'R', 'name': 'Raipur Jn', 'arrival': '11:20', 'departure': '11:25', 'halt_min': 5, 'platform': 2, 'day': 2, 'distance_km': 1514},
                {'code': 'TATA', 'name': 'Tatanagar Jn', 'arrival': '21:15', 'departure': '21:20', 'halt_min': 5, 'platform': 3, 'day': 2, 'distance_km': 2095},
                {'code': 'SHM', 'name': 'Shalimar (Kolkata)', 'arrival': '03:50', 'departure': 'Dest', 'halt_min': 0, 'platform': 2, 'day': 3, 'distance_km': 2345},
            ],
            'classes': [
                ('2A', 'AC 2 Tier', 'A', Decimal('3120.00'), Decimal('500.00'), 14),
                ('3A', 'AC 3 Tier', 'B', Decimal('2140.00'), Decimal('400.00'), 44),
                ('SL', 'Sleeper (SL)', 'S', Decimal('830.00'), Decimal('190.00'), 110),
            ],
        },
        {
            'number': '22404',
            'name': 'New Delhi - Puducherry Superfast Express',
            'type': 'Superfast',
            'from': 'NDLS', 'to': 'MS',
            'dep': '23:15', 'arr': '10:30', 'dur': Decimal('35.3'), 'dist': 2180,
            'days': ['Sun'],
            'stops': [
                {'code': 'NDLS', 'name': 'New Delhi', 'arrival': 'Source', 'departure': '23:15', 'halt_min': 0, 'platform': 4, 'day': 1, 'distance_km': 0},
                {'code': 'VGLJ', 'name': 'Jhansi Jn', 'arrival': '04:40', 'departure': '04:48', 'halt_min': 8, 'platform': 2, 'day': 2, 'distance_km': 410},
                {'code': 'BPL', 'name': 'Bhopal Jn', 'arrival': '08:30', 'departure': '08:40', 'halt_min': 10, 'platform': 1, 'day': 2, 'distance_km': 701},
                {'code': 'BZA', 'name': 'Vijayawada Jn', 'arrival': '02:10', 'departure': '02:20', 'halt_min': 10, 'platform': 2, 'day': 3, 'distance_km': 1752},
                {'code': 'MS', 'name': 'Chennai Egmore', 'arrival': '10:30', 'departure': 'Dest', 'halt_min': 0, 'platform': 1, 'day': 3, 'distance_km': 2180},
            ],
            'classes': [
                ('2A', 'AC 2 Tier', 'A', Decimal('3090.00'), Decimal('500.00'), 10),
                ('3A', 'AC 3 Tier', 'B', Decimal('2120.00'), Decimal('400.00'), 32),
                ('SL', 'Sleeper (SL)', 'S', Decimal('830.00'), Decimal('200.00'), 95),
            ],
        },
    ]

    for ts in trains_spec:
        tr, _ = Train.objects.update_or_create(
            train_number=ts['number'],
            defaults={
                'name': ts['name'],
                'train_type': ts['type'],
                'origin_station': station_map[ts['from']],
                'destination_station': station_map[ts['to']],
                'departure_time': ts['dep'],
                'arrival_time': ts['arr'],
                'duration_hours': ts['dur'],
                'distance_km': ts['dist'],
                'running_days': ts['days'],
                'route_stops': ts['stops'],
                'is_active': True,
            },
        )
        for code, cname, prefix, fare, tatkal, avail in ts['classes']:
            TrainClassAvailability.objects.update_or_create(
                train=tr,
                class_code=code,
                defaults={
                    'class_name': cname,
                    'coach_prefix': prefix,
                    'base_fare': fare,
                    'tatkal_surcharge': tatkal,
                    'available_seats': avail,
                },
            )

    # 5. Seed one sample PNR for instant PNR Lookup testing
    if cust:
        shatabdi = Train.objects.get(train_number='12015')
        pnr_bk, created = RailBooking.objects.get_or_create(
            pnr_number='4829103847',
            defaults={
                'customer': cust,
                'train': shatabdi,
                'travel_date': timezone.localdate() + timedelta(days=2),
                'class_code': 'CC',
                'quota': 'GN',
                'from_station_code': 'NDLS',
                'to_station_code': 'JP',
                'boarding_station_code': 'NDLS',
                'total_amount': Decimal('1625.40'),
                'payment_method': 'upi',
                'status': 'confirmed',
                'chart_prepared': False,
            },
        )
        if created:
            RailPassenger.objects.create(
                booking=pnr_bk,
                name='Aman Sharma',
                age=28,
                gender='male',
                berth_preference='Window Seat',
                meal_preference='Veg Meal',
                coach='C2',
                berth_number=18,
                berth_type='WS',
                booking_status='CNF',
                current_status='CNF',
            )
            RailPassenger.objects.create(
                booking=pnr_bk,
                name='Neha Sharma',
                age=26,
                gender='female',
                berth_preference='No Preference',
                meal_preference='Veg Meal',
                coach='C2',
                berth_number=19,
                berth_type='AISLE',
                booking_status='CNF',
                current_status='CNF',
            )

    print(f"Seeded promos, {RailwayStation.objects.count()} IRCTC stations, {Train.objects.count()} trains, and demo PNR 4829103847.")


if __name__ == '__main__':
    seed_all()
