const DEFAULT_STATE = {
  darkMode: false,
  shiftOnline: true,
  profile: {
    firstName: 'Mike',
    lastName: 'Pratama',
    role: 'Senior HEROES Courier',
    email: 'mike.pratama@example.com',
    phone: '+1 202-555-0142',
    hub: 'Central Hub — West Sector',
    workHours: 158,
    baseOrderOffset: 845,
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=180&q=80',
    referralCode: 'HEROES-MIKE50',
    referralsCompleted: 4,
    bio: 'Top-rated express courier specializing in priority meal & parcel deliveries across Central and Eastern routes.'
  },
  notifications: [
    { id: 'N1', title: 'New Priority Order #12345678', desc: 'Central area delivery completed and verified.', time: '5m ago', read: false, type: 'success' },
    { id: 'N2', title: 'Eastern Surge +18%', desc: 'Bonus tarif aktif untuk pengiriman di Eastern area.', time: '32m ago', read: false, type: 'info' },
    { id: 'N3', title: 'Order #12345676 Failed', desc: 'Penerima tidak berada di titik drop-off.', time: '2h ago', read: false, type: 'danger' }
  ],
  orders: [
    { id: 'ORD-1', orderNumber: '#12345678', customer: 'Sarah Wijaya', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=120&q=80', area: 'Central area', status: 'Completed', dateDisplay: '1/10/2026 at 5:12 PM', dateIso: '2026-10-01T17:12', amount: 32.85, range: '7d', address: 'Jl. Sudirman Kav. 42, Central', items: '2x Express Lunch Box, 1x Cold Brew', note: 'Diterima resepsionis lobi utara.' },
    { id: 'ORD-2', orderNumber: '#12345677', customer: 'Daniel Hartono', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=120&q=80', area: 'Eastern area', status: 'Pending', dateDisplay: '1/10/2026 at 3:24 PM', dateIso: '2026-10-01T15:24', amount: 12.00, range: '7d', address: 'Jl. Pemuda No. 18, Eastern', items: '1x Organic Salad Bowl', note: 'Hubungi satpam gerbang timur.' },
    { id: 'ORD-3', orderNumber: '#12345676', customer: 'Nadia Kusuma', avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&w=120&q=80', area: 'South - Western area', status: 'Failed', dateDisplay: '1/10/2026 at 1:56 PM', dateIso: '2026-10-01T13:56', amount: 21.99, range: '7d', address: 'Jl. Kemang Raya No. 7, SW', items: '3x Artisan Bento Pack', note: 'Telepon tidak diangkat 3x percobaan.' },
    { id: 'ORD-4', orderNumber: '#12345675', customer: 'Budi Santoso', avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=120&q=80', area: 'Central area', status: 'Pending', dateDisplay: '1/10/2026 at 1:17 PM', dateIso: '2026-10-01T13:17', amount: 52.00, range: '7d', address: 'Menara Karya Lt. 12, Central', items: '4x Corporate Catering Set', note: 'Bawa tas thermal ukuran besar.' },
    { id: 'ORD-5', orderNumber: '#12345674', customer: 'Clara Tan', avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=120&q=80', area: 'Eastern area', status: 'Completed', dateDisplay: '1/10/2026 at 12:31 PM', dateIso: '2026-10-01T12:31', amount: 19.99, range: '7d', address: 'Jl. Ahmad Yani No. 88, Eastern', items: '2x Grilled Salmon Bowl', note: 'Pengiriman tepat waktu, rating 5★.' },
    { id: 'ORD-6', orderNumber: '#12345673', customer: 'Reza Mahendra', avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=120&q=80', area: 'Central area', status: 'Completed', dateDisplay: '1/10/2026 at 11:29 AM', dateIso: '2026-10-01T11:29', amount: 15.00, range: '30d', address: 'Plaza Indonesia North, Central', items: '1x Espresso & Croissant Box', note: 'Drop di meja security.' },
    { id: 'ORD-7', orderNumber: '#12345672', customer: 'Ayu Lestari', avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80', area: 'Central area', status: 'Completed', dateDisplay: '1/10/2026 at 11:03 AM', dateIso: '2026-10-01T11:03', amount: 15.00, range: '30d', address: 'Jl. Thamrin No. 21, Central', items: '1x Protein Wrap Combo', note: 'Selesai tanpa kendala.' },
    { id: 'ORD-8', orderNumber: '#12345671', customer: 'Kevin Gunawan', avatar: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=120&q=80', area: 'Eastern area', status: 'Completed', dateDisplay: '30/09/2026 at 6:40 PM', dateIso: '2026-09-30T18:40', amount: 44.50, range: '30d', address: 'East Gate Residence B4', items: '3x Family Dinner Bundle', note: 'Tip tunai +$4.' },
    { id: 'ORD-9', orderNumber: '#12345670', customer: 'Putri Amanda', avatar: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=120&q=80', area: 'Central area', status: 'Completed', dateDisplay: '29/09/2026 at 4:15 PM', dateIso: '2026-09-29T16:15', amount: 28.40, range: '30d', address: 'Pacific Place Office, Central', items: '2x Matcha Dessert & Tea', note: 'Suhu dingin terjaga.' },
    { id: 'ORD-10', orderNumber: '#12345669', customer: 'Fajar Nugroho', avatar: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=120&q=80', area: 'South - Western area', status: 'Completed', dateDisplay: '28/09/2026 at 2:05 PM', dateIso: '2026-09-28T14:05', amount: 36.20, range: '30d', address: 'Pondok Indah Tower 2, SW', items: '2x Sushi Platter Express', note: 'Selesai.' },
    { id: 'ORD-11', orderNumber: '#12345668', customer: 'Dewi Anggraini', avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=120&q=80', area: 'Central area', status: 'Completed', dateDisplay: '25/09/2026 at 1:42 PM', dateIso: '2026-09-25T13:42', amount: 64.00, range: '1y', address: 'SCBD Equity Tower, Central', items: '5x Executive Lunch Set', note: 'VIP Client.' },
    { id: 'ORD-12', orderNumber: '#12345667', customer: 'Rian Saputra', avatar: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=120&q=80', area: 'Eastern area', status: 'Completed', dateDisplay: '20/09/2026 at 10:15 AM', dateIso: '2026-09-20T10:15', amount: 29.75, range: '1y', address: 'Kelapa Gading Blvd, Eastern', items: '2x Fresh Groceries Pack', note: 'Selesai.' }
  ],
  payouts: [
    { id: 'PY-201', method: 'BCA •••• 4821', amount: 420.00, date: '2026-10-01', status: 'Settled', note: 'Weekly courier payout' },
    { id: 'PY-202', method: 'GoPay •••• 7890', amount: 185.50, date: '2026-09-24', status: 'Settled', note: 'Surge bonus transfer' }
  ],
  messages: [
    {
      id: 'MSG-01', sender: 'Sarah Wijaya', role: 'Customer • #12345678',
      avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=120&q=80',
      unread: true, status: 'Online', lastTime: '5:14 PM',
      thread: [
        { from: 'them', text: 'Halo Mike, apakah pesanan #12345678 sudah dekat lobi utama?', time: '5:08 PM' },
        { from: 'me', text: 'Sudah sampai di drop-off lobi utara ya Bu, saya titipkan ke resepsionis.', time: '5:12 PM' },
        { from: 'them', text: 'Terima kasih banyak! Cepat dan rapi sekali pengirimannya.', time: '5:14 PM' }
      ]
    },
    {
      id: 'MSG-02', sender: 'HEROES Dispatch Center', role: 'Operations Lead',
      avatar: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=120&q=80',
      unread: true, status: 'Online', lastTime: '3:30 PM',
      thread: [{ from: 'them', text: 'Insentif ekstra +$15 aktif untuk 5 pengiriman beruntun di Central area malam ini.', time: '3:30 PM' }]
    },
    {
      id: 'MSG-03', sender: 'Daniel Hartono', role: 'Customer • #12345677',
      avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=120&q=80',
      unread: false, status: 'Away', lastTime: '3:20 PM',
      thread: [
        { from: 'them', text: 'Tolong hubungi satpam gerbang timur saat tiba ya.', time: '3:18 PM' },
        { from: 'me', text: 'Siap Pak Daniel, estimasi 8 menit lagi tiba.', time: '3:20 PM' }
      ]
    }
  ],
  zones: [
    { id: 'ZN-1', name: 'Central area', hub: 'Central Hub', target: 450, avgTime: '18 mins', status: 'Active' },
    { id: 'ZN-2', name: 'Eastern area', hub: 'East Express Dock', target: 300, avgTime: '22 mins', status: 'Active' },
    { id: 'ZN-3', name: 'South - Western area', hub: 'SW Satellite Point', target: 160, avgTime: '26 mins', status: 'Surge' }
  ],
  vehicles: [
    { id: 'VH-1', model: 'Honda PCX 160 Electric', plate: 'B 4512 HRO', type: 'Scooter', inspection: '2027-04-15', status: 'Verified' },
    { id: 'VH-2', model: 'HEROES Thermal Cargo Box V3', plate: 'EQ-8821', type: 'Equipment', inspection: '2027-01-10', status: 'Verified' },
    { id: 'VH-3', model: 'Yamaha NMAX Turbo', plate: 'B 9021 XPR', type: 'Backup Scooter', inspection: '2026-12-28', status: 'Pending Renewal' }
  ],
  rateRules: [
    { id: 'RL-1', name: 'Standard Intra-Zone Delivery', category: 'Base Tariff', baseRate: 8.50, surgeMultiplier: '1.0x', status: 'Active' },
    { id: 'RL-2', name: 'Peak Hour Express Boost', category: 'Surge Rule', baseRate: 12.00, surgeMultiplier: '1.35x', status: 'Active' },
    { id: 'RL-3', name: 'Corporate Catering Bulk Drop', category: 'Priority', baseRate: 24.00, surgeMultiplier: '1.5x', status: 'Active' },
    { id: 'RL-4', name: 'Late Night Weather Shield', category: 'Allowance', baseRate: 6.00, surgeMultiplier: '1.2x', status: 'Paused' }
  ],
  tickets: [
    { id: 'TK-101', subject: 'GPS pin offset near Menara Karya', category: 'Routing', priority: 'High', status: 'Open', createdAt: '2026-10-01', notes: 'Drop-off marker mengarah ke pintu belakang.' },
    { id: 'TK-102', subject: 'Request thermal divider replacement', category: 'Equipment', priority: 'Medium', status: 'In Progress', createdAt: '2026-09-29', notes: 'Resleting sekat panas sedikit macet.' },
    { id: 'TK-103', subject: 'Clarification on bonus payout', category: 'Billing', priority: 'Low', status: 'Resolved', createdAt: '2026-09-24', notes: 'Sudah sesuai mutasi rekening.' }
  ],
  settings: { emailAlerts: true, pushDispatch: true, autoAcceptPriority: false, soundEffects: true }
};

const FAQ_ITEMS = [
  { q: 'Bagaimana cara menggunakan Kanban Drag & Drop di halaman Orders?', a: 'Buka menu Orders, klik tombol "Kanban", lalu seret kartu pesanan ke kolom Pending, Completed, atau Failed. Statistik dan saldo Earned funds otomatis ter-update.' },
  { q: 'Bagaimana cara mencoba Simulasi Order Masuk (Live Dispatch)?', a: 'Klik avatar profil di pojok kanan atas lalu pilih "Simulasi Order Masuk", atau tekan Ctrl+K dan jalankan perintah "Simulate Incoming Dispatch".' },
  { q: 'Bagaimana cara kerja penarikan saldo (Withdraw) di menu Statistics?', a: 'Masuk ke Statistics > tab Payouts & Wallet. Saldo tersedia dihitung dari total order Completed dikurangi riwayat pencairan Anda.' },
  { q: 'Apakah seluruh data bisa di-backup ke file JSON?', a: 'Ya, buka menu Settings dan klik "Export Backup JSON" atau unggah file cadangan lewat "Import JSON".' }
];
