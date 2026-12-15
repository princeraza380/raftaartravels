from django.urls import path
from . import views

urlpatterns = [
    path('stations/', views.search_stations_view, name='rail-stations'),
    path('stations/<str:station_code>/live-board/', views.live_station_board_view, name='rail-live-station'),
    path('trains/autocomplete/', views.autocomplete_trains_view, name='rail-train-autocomplete'),
    path('trains/search/', views.search_trains_view, name='rail-train-search'),
    path('trains/<str:train_number>/schedule/', views.train_schedule_view, name='rail-train-schedule'),
    path('trains/<str:train_number>/availability/', views.train_availability_view, name='rail-train-availability'),
    path('trains/<str:train_number>/coach-chart/', views.coach_chart_view, name='rail-coach-chart'),
    path('trains/<str:train_number>/live-status/', views.live_train_status_view, name='rail-live-status'),
    path('railradar/status/', views.railradar_status_view, name='railradar-status'),
    path('refund-calculator/', views.refund_calculator_view, name='rail-refund-calculator'),
    path('catering/', views.e_catering_view, name='rail-catering'),
    path('retiring-room/', views.retiring_room_view, name='rail-retiring-room'),
    path('rail-madad/', views.rail_madad_view, name='rail-madad'),
    path('book/', views.book_rail_ticket_view, name='rail-book'),
    path('bookings/', views.list_rail_bookings_view, name='rail-bookings'),
    path('pnr/<str:pnr_number>/', views.pnr_status_view, name='rail-pnr-status'),
    path('pnr/<str:pnr_number>/pdf/', views.download_rail_pdf_view, name='rail-pnr-pdf'),
    path('<str:pnr_number>/boarding-point/', views.change_boarding_point_view, name='rail-boarding-point'),
    path('<str:pnr_number>/vikalp/', views.vikalp_opt_view, name='rail-vikalp'),
    path('<str:pnr_number>/partial-cancel/', views.partial_cancel_rail_booking_view, name='rail-partial-cancel'),
    path('<str:pnr_number>/cancel/', views.cancel_rail_booking_view, name='rail-cancel'),
    path('<str:pnr_number>/tdr/', views.file_tdr_view, name='rail-tdr'),
]
