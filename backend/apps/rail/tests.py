from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.rail.models import RailwayStation


class RailStationSearchAndScheduleTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        stations = [
            ('PNME', 'PARASNATH', 'Parasnath', 'Jharkhand', 'ECR', 2),
            ('NDLS', 'New Delhi', 'New Delhi', 'Delhi', 'NR', 1),
            ('BBS', 'Bhubaneswar', 'Bhubaneswar', 'Odisha', 'ECoR', 1),
            ('HWH', 'Howrah Jn', 'Kolkata', 'West Bengal', 'ER', 1),
            ('MMCT', 'Mumbai Central', 'Mumbai', 'Maharashtra', 'WR', 1),
            ('CTC', 'Cuttack', 'Cuttack', 'Odisha', 'ECoR', 2),
        ]
        for code, name, city, state, zone, prio in stations:
            RailwayStation.objects.create(
                code=code, name=name, city=city, state=state, zone=zone, priority=prio
            )

    @patch('apps.rail.views.is_railradar_configured', return_value=False)
    def test_station_search_codes_partial_and_multiword(self, _mock_rr):
        # Exact station codes & case-insensitivity
        for query, expected_code in [
            ('PNME', 'PNME'),
            ('pnme', 'PNME'),
            ('Parasnath', 'PNME'),
            ('para', 'PNME'),
            ('NDLS', 'NDLS'),
            ('BBS', 'BBS'),
            ('HWH', 'HWH'),
            ('MMCT', 'MMCT'),
            ('CTC', 'CTC'),
        ]:
            res = self.client.get('/api/rail/stations/', {'q': query})
            self.assertEqual(res.status_code, 200, msg=f'Failed for {query}')
            codes = [it['code'] for it in res.data['items']]
            self.assertIn(expected_code, codes, msg=f'{expected_code} missing for query={query}')

        # Multi-word search ("kolkata howrah")
        multi_res = self.client.get('/api/rail/stations/', {'q': 'kolkata howrah'})
        self.assertEqual(multi_res.status_code, 200)
        self.assertIn('HWH', [it['code'] for it in multi_res.data['items']])

    @patch('apps.rail.views.is_railradar_configured', return_value=True)
    @patch('apps.rail.views.fetch_train_details')
    def test_train_schedule_normalizes_railradar_route_and_slices_journey(self, mock_details, _mock_rr):
        mock_details.return_value = {
            'success': True,
            'data': {
                'train': {'number': '12301', 'name': 'Howrah Rajdhani', 'type': 'Rajdhani', 'distance': 1450},
                'route': [
                    {'sequence': 1, 'station': {'code': 'HWH', 'name': 'Howrah Jn'}, 'departure': '16:50', 'departureDay': 1, 'distance': 0, 'platform': '9'},
                    {'sequence': 2, 'station': {'code': 'PNME', 'name': 'Parasnath'}, 'arrival': '20:10', 'departure': '20:12', 'haltMinutes': 2, 'arrivalDay': 1, 'departureDay': 1, 'distance': 315, 'platform': '2'},
                    {'sequence': 3, 'station': {'code': 'NDLS', 'name': 'New Delhi'}, 'arrival': '10:00', 'arrivalDay': 2, 'distance': 1450, 'platform': '16'},
                ],
            },
        }
        res = self.client.get('/api/rail/trains/12301/schedule/', {'from': 'PNME', 'to': 'NDLS'})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['source'], 'railradar')
        self.assertEqual(len(res.data['route_stops']), 3)
        self.assertEqual([s['code'] for s in res.data['journey_stops']], ['PNME', 'NDLS'])
        self.assertEqual(res.data['journey_stops'][0]['halt_min'], 2)
