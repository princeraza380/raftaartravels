import os
import sys
import django
from decimal import Decimal
from datetime import timedelta

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from django.utils import timezone
from apps.accounts.models import User, CustomerProfile, Driver, Vehicle
from apps.operators.models import Operator, Route, Stop, Trip, Seat
from apps.bookings.models import Booking, BookingPassenger
from apps.payments.models import Payment, Refund
from apps.tickets.models import Ticket
from apps.tickets.services import generate_qr_code_image, generate_pdf_ticket
from apps.rides.models import Ride, RideLocation
from apps.notifications.models import NotificationOutbox
from apps.support.models import SupportCase, AuditLog

def seed_database():
    print("🌱 Seeding Raftaar Travel platform data...")

    # 1. Users
    admin_user = User.objects.filter(role='admin').first()
    if admin_user:
        admin_user.username = 'Pansari786'
        admin_user.email = 'royalbike786@gmail.com'
        admin_user.first_name = 'Admin'
        admin_user.last_name = 'Pansari'
        admin_user.is_staff = True
        admin_user.is_superuser = True
        admin_user.phone = admin_user.phone or '+91 98110 00001'
        admin_user.two_factor_question = 'Which bike you most like?'
        admin_user.two_factor_answer = 'bullet'
        admin_user.set_password('Pansari@123')
        admin_user.save()
    else:
        admin_user = User.objects.create_user(
            username='Pansari786',
            email='royalbike786@gmail.com',
            first_name='Admin',
            last_name='Pansari',
            role='admin',
            is_staff=True,
            is_superuser=True,
            phone='+91 98110 00001',
            two_factor_question='Which bike you most like?',
            two_factor_answer='bullet',
        )
        admin_user.set_password('Pansari@123')
        admin_user.save()

    ops_user, _ = User.objects.get_or_create(
        username='ops_agent',
        defaults={
            'email': 'ops@raftaar.travel',
            'first_name': 'Pooja',
            'last_name': 'Verma',
            'role': 'operations_agent',
            'phone': '+91 98110 00002'
        }
    )
    ops_user.set_password('Pass@1234')
    ops_user.save()

    demo_admin, _ = User.objects.get_or_create(
        username='demo_admin',
        defaults={
            'email': 'ops.demo@raftaar.travel',
            'first_name': 'Demo',
            'last_name': 'Operations',
            'role': 'operations_agent',
            'phone': '+91 98110 00099',
            'two_factor_question': 'Which city is Raftaar HQ?',
            'two_factor_answer': 'delhi',
        }
    )
    demo_admin.role = 'operations_agent'
    demo_admin.email = 'ops.demo@raftaar.travel'
    demo_admin.two_factor_question = 'Which city is Raftaar HQ?'
    demo_admin.two_factor_answer = 'delhi'
    demo_admin.set_password('DemoAdmin@2026')
    demo_admin.save()

    cust_user, _ = User.objects.get_or_create(
        username='aman_customer',
        defaults={
            'email': 'customer@raftaar.travel',
            'first_name': 'Aman',
            'last_name': 'Sharma',
            'role': 'customer',
            'phone': '+91 98765 43210'
        }
    )
    cust_user.set_password('Pass@1234')
    cust_user.save()
    CustomerProfile.objects.get_or_create(user=cust_user, defaults={'emergency_contact_name': 'Ramesh Sharma', 'emergency_contact_phone': '+91 98765 00000'})

    driver_user1, _ = User.objects.get_or_create(
        username='rajesh_driver',
        defaults={
            'email': 'driver@raftaar.travel',
            'first_name': 'Rajesh',
            'last_name': 'Kumar',
            'role': 'driver',
            'phone': '+91 98220 12345'
        }
    )
    driver_user1.set_password('Pass@1234')
    driver_user1.save()

    d1, _ = Driver.objects.get_or_create(
        user=driver_user1,
        defaults={
            'license_number': 'DL-14-2019-009823',
            'verification_status': 'verified',
            'is_available': True,
            'service_region': 'Delhi NCR & Gurgaon',
            'rating_summary': Decimal('4.88'),
            'total_trips': 142,
            'current_lat': 28.6250,
            'current_lng': 77.2180
        }
    )
    Vehicle.objects.get_or_create(
        driver=d1,
        defaults={
            'vehicle_type': 'cab_economy',
            'model_name': 'Maruti Suzuki Dzire AC',
            'registration_reference': 'DL-01-CZ-4921',
            'capacity': 4,
            'color': 'Pearl Silver'
        }
    )

    driver_user2, _ = User.objects.get_or_create(
        username='vikram_driver',
        defaults={
            'email': 'driver2@raftaar.travel',
            'first_name': 'Vikram',
            'last_name': 'Singh',
            'role': 'driver',
            'phone': '+91 98330 54321'
        }
    )
    driver_user2.set_password('Pass@1234')
    driver_user2.save()

    d2, _ = Driver.objects.get_or_create(
        user=driver_user2,
        defaults={
            'license_number': 'HR-26-2021-004412',
            'verification_status': 'verified',
            'is_available': True,
            'service_region': 'Gurugram & South Delhi',
            'rating_summary': Decimal('4.92'),
            'total_trips': 89,
            'current_lat': 28.4980,
            'current_lng': 77.0920
        }
    )
    Vehicle.objects.get_or_create(
        driver=d2,
        defaults={
            'vehicle_type': 'bike',
            'model_name': 'TVS Apache RTR 160',
            'registration_reference': 'HR-26-EB-7731',
            'capacity': 1,
            'color': 'Matte Black'
        }
    )

    # 2. Operators
    op1, _ = Operator.objects.get_or_create(
        code='RAFTAAR-EXP',
        defaults={
            'name': 'Raftaar Smart Express',
            'support_phone': '+91 1800 890 2026',
            'support_email': 'express@raftaar.travel',
            'rating': Decimal('4.85')
        }
    )

    op2, _ = Operator.objects.get_or_create(
        code='ROYAL-INT',
        defaults={
            'name': 'Royal InterCity Coaches',
            'support_phone': '+91 1800 550 4433',
            'support_email': 'support@royalintercity.in',
            'rating': Decimal('4.72')
        }
    )

    op3, _ = Operator.objects.get_or_create(
        code='GREEN-EV',
        defaults={
            'name': 'GreenLine Electric Luxury',
            'support_phone': '+91 1800 333 9999',
            'support_email': 'rides@greenlinebus.com',
            'rating': Decimal('4.94')
        }
    )

    # 3. Routes & Stops
    r1, _ = Route.objects.get_or_create(
        origin_city='New Delhi',
        destination_city='Jaipur',
        defaults={'distance_km': Decimal('310.0'), 'estimated_duration_hours': Decimal('5.5')}
    )
    Stop.objects.get_or_create(route=r1, stop_order=1, defaults={'stop_name': 'Kashmere Gate ISBT, Gate 3', 'location_ref': 'New Delhi', 'departure_offset_mins': 0})
    Stop.objects.get_or_create(route=r1, stop_order=2, defaults={'stop_name': 'Dhaula Kuan Metro Station', 'location_ref': 'New Delhi', 'arrival_offset_mins': 40, 'departure_offset_mins': 50})
    Stop.objects.get_or_create(route=r1, stop_order=3, defaults={'stop_name': 'IFFCO Chowk Flyover', 'location_ref': 'Gurugram', 'arrival_offset_mins': 80, 'departure_offset_mins': 90})
    Stop.objects.get_or_create(route=r1, stop_order=4, defaults={'stop_name': 'Behror Midway Food Plaza', 'location_ref': 'NH-48', 'arrival_offset_mins': 180, 'departure_offset_mins': 210})
    Stop.objects.get_or_create(route=r1, stop_order=5, defaults={'stop_name': 'Sindhi Camp Central Bus Stand', 'location_ref': 'Jaipur', 'arrival_offset_mins': 330, 'departure_offset_mins': 330})

    r2, _ = Route.objects.get_or_create(
        origin_city='New Delhi',
        destination_city='Chandigarh',
        defaults={'distance_km': Decimal('250.0'), 'estimated_duration_hours': Decimal('4.5')}
    )
    Stop.objects.get_or_create(route=r2, stop_order=1, defaults={'stop_name': 'Majnu Ka Tilla', 'location_ref': 'New Delhi', 'departure_offset_mins': 0})
    Stop.objects.get_or_create(route=r2, stop_order=2, defaults={'stop_name': 'Murthal Sukhdev Dhaba', 'location_ref': 'Sonipat', 'arrival_offset_mins': 60, 'departure_offset_mins': 80})
    Stop.objects.get_or_create(route=r2, stop_order=3, defaults={'stop_name': 'Sector 43 Inter State Bus Terminal', 'location_ref': 'Chandigarh', 'arrival_offset_mins': 270, 'departure_offset_mins': 270})

    r3, _ = Route.objects.get_or_create(
        origin_city='New Delhi',
        destination_city='Agra',
        defaults={'distance_km': Decimal('220.0'), 'estimated_duration_hours': Decimal('3.5')}
    )
    Stop.objects.get_or_create(route=r3, stop_order=1, defaults={'stop_name': 'Sarai Kale Khan ISBT', 'location_ref': 'New Delhi', 'departure_offset_mins': 0})
    Stop.objects.get_or_create(route=r3, stop_order=2, defaults={'stop_name': 'Jewar Toll Plaza', 'location_ref': 'Yamuna Expressway', 'arrival_offset_mins': 60, 'departure_offset_mins': 70})
    Stop.objects.get_or_create(route=r3, stop_order=3, defaults={'stop_name': 'Agra Cantt Railway Station Road', 'location_ref': 'Agra', 'arrival_offset_mins': 210, 'departure_offset_mins': 210})

    # 4. Trips
    now = timezone.now()
    today_evening = now.replace(hour=21, minute=30, second=0, microsecond=0)
    if today_evening < now:
        today_evening += timedelta(days=1)

    tomorrow_morning = (now + timedelta(days=1)).replace(hour=6, minute=30, second=0, microsecond=0)
    tomorrow_night = (now + timedelta(days=1)).replace(hour=22, minute=0, second=0, microsecond=0)

    trips_spec = [
        {
            'number': 'RT-101',
            'route': r1,
            'operator': op1,
            'bus_type': 'ac_sleeper',
            'bus_reg': 'DL-01-TC-9911',
            'dep': today_evening,
            'arr': today_evening + timedelta(hours=5, minutes=30),
            'boarding': 'Kashmere Gate ISBT, Gate 3 (Metro Exit 1)',
            'dropping': 'Sindhi Camp Central Bus Stand Platform 4',
            'base_fare': Decimal('899.00'),
            'amenities': ['Live GPS Tracking', 'Personal AC Vents', 'Charging USB', 'Blanket & Pillow', 'Mineral Water']
        },
        {
            'number': 'RT-202',
            'route': r1,
            'operator': op3,
            'bus_type': 'electric_ac',
            'bus_reg': 'DL-01-EV-2026',
            'dep': tomorrow_morning,
            'arr': tomorrow_morning + timedelta(hours=5),
            'boarding': 'Dhaula Kuan Metro Station Pick-up Bay',
            'dropping': 'Narayan Singh Circle, Jaipur',
            'base_fare': Decimal('1099.00'),
            'amenities': ['Zero Emission Electric', 'WiFi 5G High Speed', 'Reading Light', 'Emergency Button', 'CCTV']
        },
        {
            'number': 'RT-303',
            'route': r2,
            'operator': op2,
            'bus_type': 'ac_semi_sleeper',
            'bus_reg': 'CH-01-BA-5511',
            'dep': tomorrow_morning + timedelta(hours=1),
            'arr': tomorrow_morning + timedelta(hours=5, minutes=30),
            'boarding': 'Majnu Ka Tilla Indian Oil Petrol Pump',
            'dropping': 'Sector 43 Bus Stand, Chandigarh',
            'base_fare': Decimal('749.00'),
            'amenities': ['Volvo Multi-Axle', 'Movie Screen', 'Comfort Legrest', 'Snacks Pack']
        },
        {
            'number': 'RT-404',
            'route': r3,
            'operator': op1,
            'bus_type': 'ac_semi_sleeper',
            'bus_reg': 'UP-80-RT-3301',
            'dep': tomorrow_night,
            'arr': tomorrow_night + timedelta(hours=3, minutes=30),
            'boarding': 'Sarai Kale Khan Flyover Point',
            'dropping': 'Agra Cantt Terminal',
            'base_fare': Decimal('599.00'),
            'amenities': ['Fastag Expressway Route', 'AC Semi-Sleeper', 'Live GPS Tracking']
        }
    ]

    for t_spec in trips_spec:
        trip, created = Trip.objects.get_or_create(
            trip_number=t_spec['number'],
            defaults={
                'route': t_spec['route'],
                'operator': t_spec['operator'],
                'bus_type': t_spec['bus_type'],
                'bus_registration': t_spec['bus_reg'],
                'departure_datetime': t_spec['dep'],
                'arrival_datetime': t_spec['arr'],
                'boarding_point': t_spec['boarding'],
                'dropping_point': t_spec['dropping'],
                'base_fare': t_spec['base_fare'],
                'amenities': t_spec['amenities'],
                'status': 'scheduled'
            }
        )

        # Generate seats (Lower: L1..L12, Upper: U1..U12)
        if created or trip.seats.count() == 0:
            for num in range(1, 13):
                # Lower deck sleeper
                Seat.objects.create(
                    trip=trip,
                    seat_label=f"L{num}",
                    deck='lower',
                    seat_type='single_sleeper' if num % 3 != 0 else 'double_sleeper',
                    status='available',
                    price=t_spec['base_fare']
                )
                # Upper deck sleeper
                Seat.objects.create(
                    trip=trip,
                    seat_label=f"U{num}",
                    deck='upper',
                    seat_type='single_sleeper' if num % 3 != 0 else 'double_sleeper',
                    status='available',
                    price=t_spec['base_fare'] + Decimal('50.00')
                )

    # 5. Create a Sample Confirmed Booking with Verified Ticket & PDF
    primary_trip = Trip.objects.get(trip_number='RT-101')
    sample_seat1 = primary_trip.seats.get(seat_label='L1')
    sample_seat2 = primary_trip.seats.get(seat_label='L2')
    sample_seat1.status = 'booked'
    sample_seat1.save()
    sample_seat2.status = 'booked'
    sample_seat2.save()

    total_cost = (sample_seat1.price + sample_seat2.price) * Decimal('1.05')

    demo_booking, _ = Booking.objects.get_or_create(
        booking_reference='RT-BK-DEMO2026',
        defaults={
            'customer': cust_user,
            'trip': primary_trip,
            'status': 'confirmed',
            'total_amount': total_cost,
            'currency': 'INR',
            'passenger_summary': 'Aman Sharma, Neha Sharma'
        }
    )

    BookingPassenger.objects.get_or_create(
        booking=demo_booking,
        seat=sample_seat1,
        defaults={'name': 'Aman Sharma', 'age': 28, 'gender': 'male', 'seat_label': 'L1'}
    )
    BookingPassenger.objects.get_or_create(
        booking=demo_booking,
        seat=sample_seat2,
        defaults={'name': 'Neha Sharma', 'age': 26, 'gender': 'female', 'seat_label': 'L2'}
    )

    demo_payment, _ = Payment.objects.get_or_create(
        booking=demo_booking,
        defaults={
            'provider': 'razorpay',
            'provider_order_id': 'order_RT_DEMO_998124',
            'provider_payment_id': 'pay_RT_RZP_771829',
            'provider_signature': 'sig_verified_demo_2026',
            'amount': total_cost,
            'currency': 'INR',
            'status': 'captured'
        }
    )

    demo_ticket, _ = Ticket.objects.get_or_create(
        booking=demo_booking,
        defaults={
            'ticket_number': 'TKT-RT-2026-9901',
            'status': 'valid'
        }
    )
    qr_url = generate_qr_code_image(demo_ticket.qr_token)
    demo_ticket.qr_image_url = qr_url
    demo_ticket.save()
    pdf_url = generate_pdf_ticket(demo_ticket)
    demo_ticket.pdf_file_path = pdf_url
    demo_ticket.save()

    # 6. Sample local on-demand rides
    r_active, _ = Ride.objects.get_or_create(
        ride_reference='RD-DELHI-8891',
        defaults={
            'customer': cust_user,
            'driver': driver_user1,
            'ride_type': 'cab_economy',
            'pickup_address': 'Connaught Place Inner Circle, Block B',
            'pickup_lat': 28.6315,
            'pickup_lng': 77.2167,
            'drop_address': 'DLF Cyber City Building 10, Gurugram',
            'drop_lat': 28.4900,
            'drop_lng': 77.0880,
            'distance_km': Decimal('24.2'),
            'estimated_duration_mins': 42,
            'quoted_fare': Decimal('385.00'),
            'final_fare': Decimal('385.00'),
            'currency': 'INR',
            'status': 'in_progress',
            'payment_status': 'pending'
        }
    )

    RideLocation.objects.create(
        ride=r_active,
        driver=driver_user1,
        latitude=28.5900,
        longitude=77.1600,
        heading=220.0,
        speed_kmh=42.0
    )

    # Completed ride with rating
    r_done, _ = Ride.objects.get_or_create(
        ride_reference='RD-DELHI-1102',
        defaults={
            'customer': cust_user,
            'driver': driver_user2,
            'ride_type': 'bike',
            'pickup_address': 'Saket City Select WALK Mall',
            'pickup_lat': 28.5284,
            'pickup_lng': 77.2195,
            'drop_address': 'Hauz Khas Village Main Gate',
            'drop_lat': 28.5535,
            'drop_lng': 77.1945,
            'distance_km': Decimal('4.8'),
            'estimated_duration_mins': 16,
            'quoted_fare': Decimal('68.00'),
            'final_fare': Decimal('68.00'),
            'currency': 'INR',
            'status': 'completed',
            'payment_status': 'paid',
            'rating': 5,
            'feedback': 'Super fast ride through heavy traffic, polite driver!'
        }
    )

    # 7. Support cases and notifications
    SupportCase.objects.get_or_create(
        case_number='CASE-RT-8812',
        defaults={
            'user': cust_user,
            'booking': demo_booking,
            'subject': 'Boarding point confirmation for Kashmere Gate ISBT',
            'description': 'Customer asked whether Gate 3 has electric shuttle service to the bus bay.',
            'status': 'resolved',
            'priority': 'medium',
            'resolution_notes': 'Informed customer that Raftaar attendant is stationed at Gate 3 with passenger roster.'
        }
    )

    NotificationOutbox.objects.get_or_create(
        event_key='ticket_TKT-RT-2026-9901',
        defaults={
            'recipient': cust_user.email,
            'channel': 'email',
            'template': 'ticket_delivery',
            'title': 'Your Raftaar Ticket is Confirmed: TKT-RT-2026-9901',
            'body': 'Booking RT-BK-DEMO2026 confirmed. Your e-ticket PDF and QR boarding pass are ready.',
            'status': 'sent',
            'delivery_result': 'OK 250 Delivered to gateway'
        }
    )

    NotificationOutbox.objects.get_or_create(
        event_key='sms_TKT-RT-2026-9901',
        defaults={
            'recipient': cust_user.phone,
            'channel': 'sms',
            'template': 'booking_sms',
            'title': 'Raftaar Travel Alert',
            'body': 'Confirmed! Raftaar Trip RT-101. Seats: Aman Sharma, Neha Sharma. Boarding pass: https://raftaar.travel/t/TKT-RT-2026-9901',
            'status': 'sent',
            'delivery_result': 'OK 200 SMS delivered'
        }
    )

    # 8. Audit Log
    AuditLog.objects.get_or_create(
        action='SYSTEM_INITIALIZED',
        resource_type='System',
        resource_id='INIT-2026',
        defaults={
            'actor': admin_user,
            'details': {'status': 'Seed data loaded', 'version': '1.0.0'}
        }
    )

    print("✅ Raftaar Travel database seeded successfully!")

if __name__ == '__main__':
    seed_database()
