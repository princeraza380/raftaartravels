from django.urls import path
from . import views

urlpatterns = [
    path('', views.list_bookings_view, name='booking-list'),
    path('create/', views.create_booking_view, name='booking-create'),
    path('<str:reference>/', views.booking_detail_view, name='booking-detail'),
    path('<str:reference>/cancel/', views.cancel_booking_view, name='booking-cancel'),
    path('<str:reference>/reschedule/', views.reschedule_booking_view, name='booking-reschedule'),
]
