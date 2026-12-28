-- ============================================================================
-- Klinik Kecantikan White-Label v1: Idempotent Aceh Demo Seed
-- Region: Banda Aceh / Koridor Aceh (Asia/Jakarta, WIB)
-- Hours: Sen-Sab 09:30-18:00 (istirahat Jumat 12:00-13:30), Min 09:30-17:00
-- Content policy: Muslimah-friendly copy, honest placeholder staff profiles
--                 (no fabricated doctor names or fake testimonials).
-- ============================================================================

-- 1. Operational clinic settings (singleton UUID row)
INSERT INTO public.clinic_settings (
  id,
  timezone,
  weekly_hours,
  slot_interval_minutes,
  default_slot_capacity,
  min_lead_time_minutes,
  max_advance_days,
  promo_banner_enabled,
  promo_banner_text,
  default_receipt_width
)
VALUES (
  '00000000-0000-4000-8000-000000000001'::uuid,
  'Asia/Jakarta',
  '{
    "mon": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "tue": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "wed": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "thu": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "fri": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": "12:00", "break_end": "13:30"},
    "sat": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "sun": {"is_open": true, "open_time": "09:30", "close_time": "17:00", "break_start": null, "break_end": null}
  }'::jsonb,
  30,
  2,
  60,
  30,
  true,
  'Reservasi online tersedia setiap hari tanpa uang muka. Pembayaran dilakukan langsung di klinik melalui Tunai, QRIS, atau Transfer.',
  58
)
ON CONFLICT (id) DO UPDATE SET
  timezone = EXCLUDED.timezone,
  weekly_hours = EXCLUDED.weekly_hours,
  slot_interval_minutes = EXCLUDED.slot_interval_minutes,
  default_slot_capacity = EXCLUDED.default_slot_capacity,
  min_lead_time_minutes = EXCLUDED.min_lead_time_minutes,
  max_advance_days = EXCLUDED.max_advance_days,
  promo_banner_enabled = EXCLUDED.promo_banner_enabled,
  promo_banner_text = EXCLUDED.promo_banner_text,
  default_receipt_width = EXCLUDED.default_receipt_width;

-- 2. Service categories
INSERT INTO public.service_categories (name, sort_order, is_active)
VALUES
  ('Perawatan Wajah', 1, true),
  ('Spa & Relaksasi', 2, true),
  ('Terapi Cahaya', 3, true),
  ('Layanan Dokter', 4, true)
ON CONFLICT (name) DO UPDATE SET
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;

-- 3. Realistic Aceh treatment catalog (durations 30-120 min, all-in Rp 95rb-450rb)
INSERT INTO public.services (
  category_id,
  name,
  slug,
  description,
  duration_minutes,
  price,
  is_starting_price,
  image_url,
  is_featured,
  is_active,
  sort_order
)
VALUES
  (
    (SELECT id FROM public.service_categories WHERE name = 'Spa & Relaksasi'),
    'Facial Relaksasi & Pembersihan',
    'facial-relaksasi-pembersihan',
    'Pembersihan mendalam, ekstraksi lembut, pijat relaksasi ringan, dan masker penenang di ruang perawatan tertutup.',
    60,
    135000,
    false,
    '/images/facial.jpg',
    true,
    true,
    1
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Perawatan Wajah'),
    'Acne Deep Cleansing Facial',
    'acne-deep-cleansing-facial',
    'Perawatan khusus kulit berjerawat dan berminyak dengan ekstraksi higienis serta masker anti-inflamasi.',
    60,
    165000,
    false,
    '/images/facial.jpg',
    true,
    true,
    2
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Perawatan Wajah'),
    'Mesoglow Facial',
    'mesoglow-facial',
    'Infusi serum nutrisi tanpa jarum untuk membantu kulit tampak lebih cerah, lembap, dan segar merata.',
    60,
    250000,
    false,
    '/images/products.jpg',
    true,
    true,
    3
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Perawatan Wajah'),
    'Chemical Peeling',
    'chemical-peeling',
    'Eksfoliasi terkontrol untuk membantu meratakan tekstur kulit, mengurangi komedo, dan memudarkan noda bekas jerawat.',
    45,
    225000,
    true,
    '/images/products.jpg',
    true,
    true,
    4
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Terapi Cahaya'),
    'LED Light Therapy',
    'led-light-therapy',
    'Terapi cahaya hangat tanpa jarum untuk menenangkan kulit sensitif, membantu pemulihan jerawat, dan relaksasi.',
    30,
    95000,
    false,
    '/images/led.jpg',
    false,
    true,
    5
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Layanan Dokter'),
    'Skin Booster Hydrating',
    'skin-booster-hydrating',
    'Tindakan hidrasi kulit mendalam yang didahului konsultasi singkat untuk menyesuaikan dosis dengan kondisi kulit.',
    60,
    450000,
    true,
    '/images/hero.jpg',
    true,
    true,
    6
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Spa & Relaksasi'),
    'Facial & Spa Muslimah Signature',
    'facial-spa-muslimah-signature',
    'Rangkaian lengkap pembersihan wajah, terapi uap lembut, masker kolagen, dan relaksasi bahu di ruang privat khusus wanita.',
    90,
    285000,
    false,
    '/images/interior.jpg',
    true,
    true,
    7
  ),
  (
    (SELECT id FROM public.service_categories WHERE name = 'Layanan Dokter'),
    'Konsultasi & Perawatan Bekas Jerawat',
    'konsultasi-perawatan-bekas-jerawat',
    'Sesi konsultasi mendalam dilanjutkan kombinasi pembersihan, peeling ringan, dan terapi cahaya pemulihan.',
    120,
    390000,
    true,
    '/images/hero.jpg',
    false,
    true,
    8
  )
ON CONFLICT (slug) DO UPDATE SET
  category_id = EXCLUDED.category_id,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  duration_minutes = EXCLUDED.duration_minutes,
  price = EXCLUDED.price,
  is_starting_price = EXCLUDED.is_starting_price,
  image_url = EXCLUDED.image_url,
  is_featured = EXCLUDED.is_featured,
  is_active = EXCLUDED.is_active,
  sort_order = EXCLUDED.sort_order;

-- 4. Tracked skincare add-on products (includes 1 low-stock item for dashboard demo)
INSERT INTO public.addon_products (
  name,
  description,
  default_price,
  track_stock,
  stock_qty,
  low_stock_threshold,
  is_active
)
VALUES
  (
    'Sunscreen SPF 50+ PA++++ (30ml)',
    'Tabir surya tekstur ringan tidak lengket, cocok untuk aktivitas harian di iklim tropis Aceh.',
    95000,
    true,
    18,
    5,
    true
  ),
  (
    'Soothing Barrier Facial Wash (100ml)',
    'Sabun pembersih wajah pH seimbang tanpa pewangi keras untuk menjaga skin barrier.',
    75000,
    true,
    14,
    5,
    true
  ),
  (
    'Niacinamide Brightening Serum (20ml)',
    'Serum pencerah ringan untuk membantu meratakan warna kulit pasca perawatan facial.',
    135000,
    true,
    4,
    5,
    true
  ),
  (
    'Acne Spot Calming Gel (15g)',
    'Gel penenang area jerawat aktif untuk pemakaian malam hari di rumah.',
    85000,
    true,
    10,
    5,
    true
  )
ON CONFLICT (name) DO UPDATE SET
  description = EXCLUDED.description,
  default_price = EXCLUDED.default_price,
  track_stock = EXCLUDED.track_stock,
  low_stock_threshold = EXCLUDED.low_stock_threshold,
  is_active = EXCLUDED.is_active;

-- 5. Multi-session treatment package templates
INSERT INTO public.package_templates (
  name,
  description,
  service_id,
  total_sessions,
  price,
  validity_days,
  is_active
)
VALUES
  (
    'Paket 5x Facial Relaksasi & Pembersihan',
    'Paket hemat 5 sesi perawatan facial rutin dengan pencatatan sisa kuota otomatis berdasarkan nomor WhatsApp.',
    (SELECT id FROM public.services WHERE slug = 'facial-relaksasi-pembersihan'),
    5,
    590000,
    180,
    true
  ),
  (
    'Paket 3x Acne Deep Cleansing',
    'Program 3 sesi perawatan berkala untuk membantu mengontrol minyak berlebih dan meredakan jerawat aktif.',
    (SELECT id FROM public.services WHERE slug = 'acne-deep-cleansing-facial'),
    3,
    445000,
    90,
    true
  ),
  (
    'Paket 4x Mesoglow Facial',
    'Rangkaian 4 sesi perawatan mesoglow untuk menjaga kelembapan dan kecerahan kulit secara bertahap.',
    (SELECT id FROM public.services WHERE slug = 'mesoglow-facial'),
    4,
    880000,
    150,
    true
  )
ON CONFLICT (name) DO UPDATE SET
  description = EXCLUDED.description,
  service_id = EXCLUDED.service_id,
  total_sessions = EXCLUDED.total_sessions,
  price = EXCLUDED.price,
  validity_days = EXCLUDED.validity_days,
  is_active = EXCLUDED.is_active;

-- 6. Honest placeholder staff profiles (replace with verified clinic team via /admin/catalog)
INSERT INTO public.staff_profiles (
  id,
  name,
  role_title,
  bio,
  photo_url,
  sort_order,
  is_active
)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'Dokter Estetika Klinik',
    'Dokter Penanggung Jawab (Lengkapi Nama Resmi)',
    'Melayani konsultasi kondisi kulit dan tindakan medis estetika sesuai jadwal praktik. Ganti nama lengkap, jadwal praktik, dan foto resmi melalui Dashboard Admin.',
    NULL,
    1,
    true
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'Tim Terapis Facial Muslimah',
    'Terapis Estetika (Lengkapi Profil Resmi)',
    'Menangani perawatan facial pembersihan, mesoglow, dan terapi cahaya di ruang tertutup yang menjaga kenyamanan dan privasi pasien.',
    NULL,
    2,
    true
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'Tim Terapis Spa & Relaksasi',
    'Terapis Spa (Lengkapi Profil Resmi)',
    'Menangani perawatan spa dan relaksasi khusus wanita dengan standar kebersihan peralatan serta ruang yang tenang.',
    NULL,
    3,
    true
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  role_title = EXCLUDED.role_title,
  bio = EXCLUDED.bio,
  photo_url = EXCLUDED.photo_url,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;
