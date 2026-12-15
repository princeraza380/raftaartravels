from django.urls import path
from . import driver_views

urlpatterns = [
    path('availability/', driver_views.toggle_driver_availability_view, name='driver-availability'),
    path('offers/', driver_views.list_driver_offers_view, name='driver-offers'),
    path('<str:ride_ref>/accept/', driver_views.accept_ride_view, name='driver-accept-ride'),
    path('<str:ride_ref>/stage/', driver_views.update_stage_view, name='driver-update-stage'),
    path('location/', driver_views.update_driver_location_view, name='driver-update-location'),
]
