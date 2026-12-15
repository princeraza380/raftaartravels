from django.urls import path
from . import views

urlpatterns = [
    path('search/', views.search_trips_view, name='trip-search'),
    path('locations/', views.list_locations_view, name='trip-locations'),
    path('adivaha/status/', views.adivaha_status_view, name='trip-adivaha-status'),
    path('geocode/', views.reverse_geocode_view, name='trip-geocode'),
    path('<int:trip_id>/', views.trip_detail_view, name='trip-detail'),
    path('<int:trip_id>/hold/', views.hold_seats_view, name='trip-hold-seats'),
    path('<int:trip_id>/release/', views.release_seats_view, name='trip-release-seats'),
]
