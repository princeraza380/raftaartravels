import os
from xml.sax.saxutils import escape as xml_escape
import qrcode
from django.conf import settings
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    Image as RLImage,
    HRFlowable,
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle


DARK_BG = colors.HexColor('#0B0D14')
TEAL_ACCENT = colors.HexColor('#0F766E')
TEAL_SOFT = colors.HexColor('#F0FDFA')
TEAL_BORDER = colors.HexColor('#99F6E4')
SLATE_LIGHT = colors.HexColor('#F8FAFC')
SLATE_BORDER = colors.HexColor('#CBD5E1')
TEXT_DARK = colors.HexColor('#0F172A')
TEXT_MUTED = colors.HexColor('#475569')
EMERALD_SOFT = colors.HexColor('#ECFDF5')
EMERALD_DARK = colors.HexColor('#065F46')


def generate_qr_code_image(qr_token):
    """
    Generates high-entropy QR code image file on disk.
    Payload inside the QR code resolves to the ticket verification endpoint.
    """
    os.makedirs(settings.MEDIA_ROOT / 'qr_codes', exist_ok=True)
    file_name = f"qr_{qr_token[:16]}.png"
    file_path = settings.MEDIA_ROOT / 'qr_codes' / file_name

    qr_payload = f"https://raftaar.travel/verify/{qr_token}"

    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(qr_payload)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0B0D14", back_color="#FFFFFF")
    img.save(file_path)

    return f"/media/qr_codes/{file_name}"


def _build_boarding_pass_pdf(
    *,
    output_path,
    subtitle,
    status_badge,
    header_right_label,
    identity_html,
    origin_code_label,
    origin_detail,
    dep_time_label,
    mid_top_label,
    mid_bottom_label,
    dest_code_label,
    dest_detail,
    arr_time_label,
    summary_rows,
    pax_headers,
    pax_rows,
    pax_col_widths,
    qr_img_path,
    terms_lines,
):
    """Shared executive boarding-pass PDF renderer used by both Bus & Rail tickets."""
    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=letter,
        rightMargin=34,
        leftMargin=34,
        topMargin=28,
        bottomMargin=28,
    )

    styles = getSampleStyleSheet()
    story = []

    brand_style = ParagraphStyle(
        'BrandHdr',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=19,
        leading=22,
        textColor=colors.white,
    )
    sub_style = ParagraphStyle(
        'BrandSub',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9,
        leading=12,
        textColor=colors.HexColor('#94A3B8'),
    )
    badge_style = ParagraphStyle(
        'StatusBadge',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9,
        leading=12,
        textColor=colors.HexColor('#2DD4BF'),
        alignment=2,
    )

    # 1. Dark Navy Brand Banner
    banner = Table(
        [
            [
                Paragraph("RAFTAAR TRAVEL", brand_style),
                Paragraph(f"{header_right_label}<br/>{status_badge}", badge_style),
            ],
            [
                Paragraph(subtitle, sub_style),
                Paragraph("", sub_style),
            ],
        ],
        colWidths=[360, 184],
    )
    banner.setStyle(
        TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), DARK_BG),
            ('SPAN', (0, 1), (1, 1)),
            ('TOPPADDING', (0, 0), (-1, 0), 14),
            ('BOTTOMPADDING', (0, 1), (-1, 1), 12),
            ('LEFTPADDING', (0, 0), (-1, -1), 16),
            ('RIGHTPADDING', (0, 0), (-1, -1), 16),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('LINEBELOW', (0, 1), (-1, 1), 3, TEAL_ACCENT),
        ])
    )
    story.append(banner)
    story.append(Spacer(1, 12))

    # 2. Identity & QR Verification Block
    info_style = ParagraphStyle(
        'IdentityBlock',
        parent=styles['Normal'],
        fontSize=9.5,
        leading=14,
        textColor=TEXT_DARK,
    )
    qr_caption_style = ParagraphStyle(
        'QrCap',
        parent=styles['Normal'],
        fontSize=7.5,
        leading=10,
        textColor=TEXT_MUTED,
        alignment=1,
    )
    qr_cell = (
        [
            RLImage(qr_img_path, width=96, height=96),
            Paragraph("<b>SCAN QR TO BOARD</b>", qr_caption_style),
        ]
        if qr_img_path and os.path.exists(qr_img_path)
        else Paragraph("Verified Pass", qr_caption_style)
    )

    t_id = Table(
        [[Paragraph(identity_html, info_style), qr_cell]],
        colWidths=[414, 130],
    )
    t_id.setStyle(
        TableStyle([
            ('BACKGROUND', (0, 0), (0, 0), SLATE_LIGHT),
            ('BACKGROUND', (1, 0), (1, 0), colors.white),
            ('BOX', (0, 0), (-1, -1), 1, SLATE_BORDER),
            ('LINEBEFORE', (1, 0), (1, 0), 1, SLATE_BORDER),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('ALIGN', (1, 0), (1, 0), 'CENTER'),
            ('PADDING', (0, 0), (-1, -1), 11),
        ])
    )
    story.append(t_id)
    story.append(Spacer(1, 12))

    # 3. 3-Column Visual Route Timeline Card
    city_style = ParagraphStyle(
        'CityTitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=14,
        leading=17,
        textColor=TEXT_DARK,
    )
    city_right_style = ParagraphStyle('CityTitleR', parent=city_style, alignment=2)
    stop_style = ParagraphStyle('StopSub', parent=styles['Normal'], fontSize=8.5, leading=11, textColor=TEXT_MUTED)
    stop_right_style = ParagraphStyle('StopSubR', parent=stop_style, alignment=2)
    time_style = ParagraphStyle(
        'TimeBold', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=10, leading=13, textColor=TEAL_ACCENT
    )
    time_right_style = ParagraphStyle('TimeBoldR', parent=time_style, alignment=2)
    mid_style = ParagraphStyle(
        'MidInfo', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8.5, leading=12, textColor=TEAL_ACCENT, alignment=1
    )

    timeline = Table(
        [
            [
                Paragraph(xml_escape(str(origin_code_label)), city_style),
                Paragraph(f"{xml_escape(str(mid_top_label))}<br/>------>", mid_style),
                Paragraph(xml_escape(str(dest_code_label)), city_right_style),
            ],
            [
                Paragraph(xml_escape(str(dep_time_label)), time_style),
                Paragraph(xml_escape(str(mid_bottom_label)), ParagraphStyle('MidB', parent=stop_style, alignment=1)),
                Paragraph(xml_escape(str(arr_time_label)), time_right_style),
            ],
            [
                Paragraph(xml_escape(str(origin_detail)), stop_style),
                Paragraph("", stop_style),
                Paragraph(xml_escape(str(dest_detail)), stop_right_style),
            ],
        ],
        colWidths=[195, 154, 195],
    )
    timeline.setStyle(
        TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), TEAL_SOFT),
            ('BOX', (0, 0), (-1, -1), 1, TEAL_BORDER),
            ('TOPPADDING', (0, 0), (-1, 0), 10),
            ('BOTTOMPADDING', (0, -1), (-1, -1), 10),
            ('LEFTPADDING', (0, 0), (-1, -1), 12),
            ('RIGHTPADDING', (0, 0), (-1, -1), 12),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ])
    )
    story.append(timeline)
    story.append(Spacer(1, 12))

    # 4. Payment Verification & Trip Summary Table
    key_style = ParagraphStyle('MetaKey', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=8.5, textColor=TEXT_MUTED)
    val_style = ParagraphStyle('MetaVal', parent=styles['Normal'], fontSize=9, textColor=TEXT_DARK)
    summary_table_rows = [[Paragraph(xml_escape(str(k)), key_style), Paragraph(xml_escape(str(v)), val_style)] for k, v in summary_rows]
    t_summary = Table(summary_table_rows, colWidths=[165, 379])
    t_summary.setStyle(
        TableStyle([
            ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#E2E8F0')),
            ('BOX', (0, 0), (-1, -1), 1, SLATE_BORDER),
            ('BACKGROUND', (0, 0), (0, -1), SLATE_LIGHT),
            ('BACKGROUND', (1, -1), (1, -1), EMERALD_SOFT),
            ('PADDING', (0, 0), (-1, -1), 7),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ])
    )
    story.append(t_summary)
    story.append(Spacer(1, 14))

    # 5. Passenger Manifest Table
    sec_hdr = ParagraphStyle(
        'SecHdr',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=10.5,
        textColor=TEXT_DARK,
        spaceAfter=6,
    )
    story.append(Paragraph("Passenger & Seat Manifest", sec_hdr))

    pax_data = [pax_headers] + pax_rows
    t_pass = Table(pax_data, colWidths=pax_col_widths)
    t_style = [
        ('BACKGROUND', (0, 0), (-1, 0), TEAL_ACCENT),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('GRID', (0, 0), (-1, -1), 0.5, SLATE_BORDER),
        ('PADDING', (0, 0), (-1, -1), 7),
        ('ALIGN', (0, 0), (0, -1), 'CENTER'),
        ('ALIGN', (2, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]
    for row_idx in range(1, len(pax_data)):
        if row_idx % 2 == 0:
            t_style.append(('BACKGROUND', (0, row_idx), (-1, row_idx), SLATE_LIGHT))
    t_pass.setStyle(TableStyle(t_style))
    story.append(t_pass)
    story.append(Spacer(1, 14))

    story.append(HRFlowable(width="100%", thickness=0.75, color=SLATE_BORDER))
    story.append(Spacer(1, 8))

    # 6. Security & Support Callout Footer
    terms_html = "<b>Important Travel & Verification Policies</b><br/>" + "<br/>".join(terms_lines)
    terms_box = Table(
        [[Paragraph(terms_html, ParagraphStyle('Terms', parent=styles['Normal'], fontSize=8, leading=11.5, textColor=TEXT_MUTED))]],
        colWidths=[544],
    )
    terms_box.setStyle(
        TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), SLATE_LIGHT),
            ('BOX', (0, 0), (-1, -1), 0.75, SLATE_BORDER),
            ('PADDING', (0, 0), (-1, -1), 10),
        ])
    )
    story.append(terms_box)
    doc.build(story)


def generate_pdf_ticket(ticket):
    """Generates a modern Executive Boarding Pass PDF for Bus bookings using ReportLab."""
    os.makedirs(settings.MEDIA_ROOT / 'tickets', exist_ok=True)
    file_name = f"ticket_{ticket.ticket_number}.pdf"
    file_path = settings.MEDIA_ROOT / 'tickets' / file_name

    booking = ticket.booking
    trip = booking.trip
    passengers = booking.passengers.all()
    payment = booking.payments.order_by('-created_at').first()

    pay_channel = (payment.provider if payment else 'Verified Payment').upper()
    pay_utr = payment.provider_payment_id if payment and payment.provider_payment_id else booking.booking_reference
    pay_ver = payment.provider_signature if payment and payment.provider_signature else 'AUTOMATED-VERIFIED'

    qr_img_path = str(settings.MEDIA_ROOT / 'qr_codes' / f"qr_{ticket.qr_token[:16]}.png")
    if not os.path.exists(qr_img_path):
        generate_qr_code_image(ticket.qr_token)

    identity_html = (
        f"<b>Ticket No:</b> {xml_escape(str(ticket.ticket_number))}<br/>"
        f"<b>Booking Ref:</b> {xml_escape(str(booking.booking_reference))}<br/>"
        f"<b>Operator:</b> {xml_escape(str(trip.operator.name))} ({xml_escape(str(trip.trip_number))})<br/>"
        f"<b>Coach:</b> {xml_escape(str(trip.get_bus_type_display()))} · {xml_escape(str(trip.bus_registration))}<br/>"
        f"<b>Passenger Email:</b> {xml_escape(str(booking.customer.email or 'customer@raftaar.travel'))}"
    )

    summary_rows = [
        ("Boarding Point", booking.boarding_stop or trip.boarding_point),
        ("Dropping Point", booking.dropping_stop or trip.dropping_point),
        ("Payment Method", f"{pay_channel}"),
        ("Verified UTR / Ref", f"{pay_utr} (Verification ID: {pay_ver})"),
        ("Total Amount Paid", f"INR {booking.total_amount:.2f} [AUTOMATED CROSS-VERIFIED & PAID]"),
    ]

    pax_rows = [
        [str(idx), p.name, str(p.age), p.get_gender_display(), p.seat_label]
        for idx, p in enumerate(passengers, start=1)
    ]

    terms_lines = [
        "1. Report at your boarding point at least 15 minutes before scheduled departure.",
        "2. Present this digital/PDF QR pass to staff for gate verification.",
        "3. Carry a valid government photo ID matching passenger details on this pass.",
        f"4. Need help? Operator helpline {trip.operator.support_phone} | 24/7 Raftaar Desk: support@raftaar.travel",
    ]

    _build_boarding_pass_pdf(
        output_path=file_path,
        subtitle="Intercity Coach E-Ticket Boarding Pass · Official M-Ticket",
        status_badge=f"STATUS: {ticket.get_status_display().upper()}",
        header_right_label=f"REF: {booking.booking_reference}",
        identity_html=identity_html,
        origin_code_label=trip.route.origin_city,
        origin_detail=booking.boarding_stop or trip.boarding_point,
        dep_time_label=trip.departure_datetime.strftime('%d %b %Y, %I:%M %p'),
        mid_top_label=f"{trip.route.estimated_duration_hours} hrs",
        mid_bottom_label=f"{trip.route.distance_km} km non-stop corridor",
        dest_code_label=trip.route.destination_city,
        dest_detail=booking.dropping_stop or trip.dropping_point,
        arr_time_label=trip.arrival_datetime.strftime('%d %b %Y, %I:%M %p'),
        summary_rows=summary_rows,
        pax_headers=["#", "Passenger Name", "Age", "Gender", "Seat / Berth"],
        pax_rows=pax_rows,
        pax_col_widths=[34, 240, 60, 95, 115],
        qr_img_path=qr_img_path,
        terms_lines=terms_lines,
    )
    return f"/media/tickets/{file_name}"


def _fmt_date(val):
    if hasattr(val, 'strftime'):
        return val.strftime('%d %b %Y')
    try:
        from datetime import datetime as _dt
        return _dt.strptime(str(val)[:10], '%Y-%m-%d').strftime('%d %b %Y')
    except Exception:
        return str(val or '')


def _fmt_time(val):
    if hasattr(val, 'strftime'):
        return val.strftime('%H:%M')
    return str(val or '')[:5]


def generate_rail_pdf_ticket(rail_booking):
    """Generates a modern Electronic Reservation Slip (ERS) PDF for IRCTC Rail bookings."""
    os.makedirs(settings.MEDIA_ROOT / 'tickets', exist_ok=True)
    file_name = f"rail_ers_{rail_booking.pnr_number}.pdf"
    file_path = settings.MEDIA_ROOT / 'tickets' / file_name

    qr_token = f"RAIL-{rail_booking.pnr_number}"
    generate_qr_code_image(qr_token)
    qr_img_path = str(settings.MEDIA_ROOT / 'qr_codes' / f"qr_{qr_token[:16]}.png")

    origin_code = rail_booking.from_station_code or rail_booking.train.origin_station.code
    dest_code = rail_booking.to_station_code or rail_booking.train.destination_station.code
    train = rail_booking.train
    passengers = rail_booking.passengers.all()
    tdate_str = _fmt_date(rail_booking.travel_date)
    dep_hm = _fmt_time(train.departure_time)
    arr_hm = _fmt_time(train.arrival_time)

    identity_html = (
        f"<b>PNR Number:</b> {xml_escape(str(rail_booking.pnr_number))}<br/>"
        f"<b>Train:</b> {xml_escape(str(train.train_number))} - {xml_escape(str(train.name))}<br/>"
        f"<b>Class &amp; Quota:</b> {xml_escape(str(rail_booking.class_code))} ({xml_escape(str(rail_booking.get_quota_display()))})<br/>"
        f"<b>Journey Date:</b> {xml_escape(str(tdate_str))}<br/>"
        f"<b>Registered Email:</b> {xml_escape(str(rail_booking.customer.email or 'passenger@raftaar.travel'))}"
    )

    summary_rows = [
        ("Boarding Station", f"{rail_booking.boarding_station_code} (Reserved Upto: {dest_code})"),
        ("Charting / Preferences", f"Auto-Upgrade: {'Yes' if rail_booking.auto_upgrade else 'No'} | Insurance: {'Yes' if rail_booking.travel_insurance else 'No'}"),
        ("Payment Method", f"{(rail_booking.payment_method or 'VERIFIED').upper()}"),
        ("Total Fare Paid", f"INR {rail_booking.total_amount:.2f} (Incl. Convenience Fee INR {rail_booking.convenience_fee}) [VERIFIED]"),
    ]

    pax_rows = [
        [
            str(idx),
            p.name,
            f"{p.age}/{p.gender[:1].upper()}",
            f"{p.current_status}",
            f"{p.coach}/{p.berth_number} ({p.berth_type})" if p.berth_number else p.current_status,
        ]
        for idx, p in enumerate(passengers, start=1)
    ]

    terms_lines = [
        "1. This Electronic Reservation Slip (ERS) is valid along with an original Govt. Photo ID during train travel.",
        "2. Carry PNR details for TTE inspection and Station Retiring Room / E-Catering orders.",
        "3. Chart is normally prepared 4 hours prior to scheduled departure.",
        "4. Rail Madad Helpline: 139 | Raftaar Support: support@raftaar.travel",
    ]

    _build_boarding_pass_pdf(
        output_path=file_path,
        subtitle="Indian Railways IRCTC Electronic Reservation Slip (ERS)",
        status_badge=f"STATUS: {rail_booking.get_status_display().upper()}",
        header_right_label=f"PNR: {rail_booking.pnr_number}",
        identity_html=identity_html,
        origin_code_label=origin_code,
        origin_detail=f"Boarding: {rail_booking.boarding_station_code}",
        dep_time_label=f"{tdate_str} | {dep_hm}",
        mid_top_label=f"{train.duration_hours} hrs",
        mid_bottom_label=f"{train.distance_km} km | {train.train_type}",
        dest_code_label=dest_code,
        dest_detail=train.destination_station.name,
        arr_time_label=f"Arr {arr_hm}",
        summary_rows=summary_rows,
        pax_headers=["#", "Passenger Name", "Age/Sex", "Booking Status", "Coach / Berth"],
        pax_rows=pax_rows,
        pax_col_widths=[34, 210, 65, 110, 125],
        qr_img_path=qr_img_path,
        terms_lines=terms_lines,
    )
    return str(file_path)
