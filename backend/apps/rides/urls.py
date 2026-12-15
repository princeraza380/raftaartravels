from django.urls import path
from . import views

urlpatterns = [
    path('', views.list_rides_view, name='ride-list'),
    path('estimate/', views.estimate_fare_view, name='ride-estimate'),
    path('promos/', views.list_promos_view, name='ride-promos'),
    path('promo/validate/', views.validate_promo_view, name='ride-promo-validate'),
    path('request/', views.request_ride_view, name='ride-request'),
    path('track/<str:share_token>/', views.track_shared_ride_view, name='ride-track-share'),
    path('<str:ride_ref>/', views.get_ride_detail_view, name='ride-detail'),
    path('<str:ride_ref>/cancel/', views.cancel_ride_view, name='ride-cancel'),
    path('<str:ride_ref>/sos/', views.trigger_sos_view, name='ride-sos'),
    path('<str:ride_ref>/rate/', views.rate_ride_view, name='ride-rate'),
]
