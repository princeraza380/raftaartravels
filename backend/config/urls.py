from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/auth/', include('apps.accounts.urls')),
    path('api/trips/', include('apps.operators.urls')),
    path('api/bookings/', include('apps.bookings.urls')),
    path('api/payments/', include('apps.payments.urls')),
    path('api/tickets/', include('apps.tickets.urls')),
    path('api/rides/', include('apps.rides.urls')),
    path('api/rail/', include('apps.rail.urls')),
    path('api/driver/', include('apps.rides.driver_urls')),
    path('api/admin/', include('apps.support.admin_urls')),
]

# Serve only QR images under /media/qr_codes/ in DEBUG; ticket PDFs are served via authenticated API endpoints.
if settings.DEBUG:
    urlpatterns += static(f"{settings.MEDIA_URL.rstrip('/')}/qr_codes/", document_root=settings.MEDIA_ROOT / 'qr_codes')
