// OPTIONAL development demo data. Not a migration and never run in production.
//
// Every row created here is marked is_demo_data = 1 so the UI can label it
// "Demo data" and so it can never be mistaken for a real listing or account.
// No bookings, payments, reviews or reports are created: those must come from
// real use of the application.
import bcrypt from 'bcryptjs';

export const DEMO_PASSWORD = 'DemoPass123!';

const DEMO_USERS = [
  { key: 'ownerA', email: 'owner.a@equipshare.test', role: 'owner', fullName: 'Demo Owner A', city: 'Lalitpur' },
  { key: 'ownerB', email: 'owner.b@equipshare.test', role: 'owner', fullName: 'Demo Owner B', city: 'Pokhara' },
  { key: 'renter', email: 'renter@equipshare.test', role: 'renter', fullName: 'Demo Renter', city: 'Kathmandu' },
  { key: 'admin', email: 'admin@equipshare.test', role: 'admin', fullName: 'Demo Administrator', city: 'Kathmandu' },
];

const DEMO_EQUIPMENT = [
  {
    owner: 'ownerA', category: 'power-tools', title: 'Bosch GSB 13 RE impact drill',
    description: 'Corded 600 W impact drill for masonry, wood and metal. Comes with a case, side handle and a basic set of drill bits.',
    brand: 'Bosch', model: 'GSB 13 RE', condition: 'good', dailyRate: '450.00', deposit: '3000.00',
    city: 'Lalitpur', area: 'Jawalakhel', minDays: 1, maxDays: 14,
    specs: [['Power', '600 W'], ['Chuck size', '13 mm'], ['Included', 'Case, side handle, 5 bits']],
  },
  {
    owner: 'ownerA', category: 'power-tools', title: 'Makita 9553 angle grinder (100 mm)',
    description: 'Compact angle grinder for cutting and grinding. Cutting and grinding discs are not included.',
    brand: 'Makita', model: '9553NB', condition: 'good', dailyRate: '400.00', deposit: '2500.00',
    city: 'Lalitpur', area: 'Jawalakhel', minDays: 1, maxDays: 14,
    specs: [['Power', '710 W'], ['Disc diameter', '100 mm']],
  },
  {
    owner: 'ownerA', category: 'construction-equipment', title: 'Electric concrete mixer, 120 litre',
    description: 'Drum mixer suitable for small renovation jobs. Needs a 220 V supply. Transport is arranged by the renter.',
    brand: null, model: null, condition: 'fair', dailyRate: '1800.00', deposit: '15000.00',
    city: 'Bhaktapur', area: 'Suryabinayak', minDays: 2, maxDays: 30,
    specs: [['Drum capacity', '120 L'], ['Motor', '550 W, 220 V']],
  },
  {
    owner: 'ownerA', category: 'construction-equipment', title: 'Aluminium scaffolding tower, 4 m working height',
    description: 'Mobile scaffolding tower with lockable castors, guard rails and two platforms.',
    brand: null, model: null, condition: 'good', dailyRate: '1200.00', deposit: '10000.00',
    city: 'Lalitpur', area: 'Satdobato', minDays: 3, maxDays: 30,
    specs: [['Working height', '4 m'], ['Platform size', '1.8 m x 0.75 m']],
  },
  {
    owner: 'ownerB', category: 'photography-gear', title: 'Canon EOS R6 body',
    description: 'Full-frame mirrorless camera body with two batteries and charger. Lenses are listed separately.',
    brand: 'Canon', model: 'EOS R6', condition: 'excellent', dailyRate: '3500.00', deposit: '50000.00',
    city: 'Kathmandu', area: 'Baneshwor', minDays: 1, maxDays: 10,
    specs: [['Sensor', '20 MP full frame'], ['Mount', 'Canon RF'], ['Included', '2 batteries, charger, strap']],
    blockedInDays: [5, 8, 'Sensor cleaning and servicing'],
  },
  {
    owner: 'ownerB', category: 'photography-gear', title: 'Godox SL60W LED video light with stand',
    description: 'Continuous daylight LED light with Bowens mount, softbox and 2.4 m light stand.',
    brand: 'Godox', model: 'SL60W', condition: 'good', dailyRate: '900.00', deposit: '6000.00',
    city: 'Kathmandu', area: 'Baneshwor', minDays: 1, maxDays: 10,
    specs: [['Output', '60 W, 5600 K'], ['Mount', 'Bowens']],
  },
  {
    owner: 'ownerB', category: 'audio-equipment', title: 'Yamaha Stagepas 400BT portable PA system',
    description: 'Two speakers with an 8-channel powered mixer and Bluetooth input. Suitable for small events of up to about 150 people.',
    brand: 'Yamaha', model: 'Stagepas 400BT', condition: 'good', dailyRate: '2500.00', deposit: '20000.00',
    city: 'Pokhara', area: 'Lakeside', minDays: 1, maxDays: 7,
    specs: [['Output', '400 W'], ['Mixer channels', '8']],
  },
  {
    owner: 'ownerB', category: 'audio-equipment', title: 'Zoom H5 handheld field recorder',
    description: 'Four-track recorder with an XY capsule. A 32 GB SD card and a windscreen are included.',
    brand: 'Zoom', model: 'H5', condition: 'excellent', dailyRate: '700.00', deposit: '8000.00',
    city: 'Pokhara', area: 'Lakeside', minDays: 1, maxDays: 14,
    specs: [['Tracks', '4'], ['Storage', '32 GB SD card included']],
  },
  {
    owner: 'ownerB', category: 'outdoor-equipment', title: 'Naturehike 4-person camping tent',
    description: 'Double-layer three-season tent with footprint. Pitches in about 15 minutes.',
    brand: 'Naturehike', model: null, condition: 'good', dailyRate: '500.00', deposit: '3000.00',
    city: 'Pokhara', area: 'Lakeside', minDays: 2, maxDays: 21,
    specs: [['Capacity', '4 people'], ['Packed weight', '3.2 kg']],
  },
];

// SAMPLE pickup points for the demo listings, to try the map. Each is the public centre of the
// neighbourhood the listing already names (a chowk or main road), never a home address, and the
// address text says it is sample data. Real listings get a pickup point only from their owner.
const SAMPLE_PICKUP_POINTS = {
  'Bosch GSB 13 RE impact drill': [27.6727, 85.3136, 'Jawalakhel Chowk'],
  'Makita 9553 angle grinder (100 mm)': [27.6738, 85.3127, 'Jawalakhel Chowk'],
  'Electric concrete mixer, 120 litre': [27.6602, 85.4296, 'Suryabinayak Chowk'],
  'Aluminium scaffolding tower, 4 m working height': [27.6588, 85.3247, 'Satdobato Chowk'],
  'Canon EOS R6 body': [27.6915, 85.3420, 'New Baneshwor Chowk'],
  'Godox SL60W LED video light with stand': [27.6898, 85.3361, 'Baneshwor, near the main road'],
  'Yamaha Stagepas 400BT portable PA system': [28.2096, 83.9585, 'Lakeside main road'],
  'Zoom H5 handheld field recorder': [28.2131, 83.9597, 'Lakeside main road'],
  'Naturehike 4-person camping tent': [28.2065, 83.9601, 'Lakeside main road'],
};

// Sets the sample points on demo listings that have none yet (also for demo data seeded before
// pickup points existed). Only rows marked is_demo_data = 1 are touched.
export async function applySamplePickupPoints(db) {
  let updated = 0;
  for (const [title, [latitude, longitude, place]] of Object.entries(SAMPLE_PICKUP_POINTS)) {
    const [result] = await db.query(
      `UPDATE equipment SET pickup_latitude = ?, pickup_longitude = ?, pickup_address = ?
        WHERE is_demo_data = 1 AND title = ? AND pickup_latitude IS NULL`,
      [latitude, longitude, `Sample pickup point (demo data): ${place}`, title],
    );
    updated += result.affectedRows;
  }
  return updated;
}

// Local calendar date N days from today, formatted as YYYY-MM-DD.
function dateFromToday(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function runDevSeed(pool) {
  const [existing] = await pool.query('SELECT COUNT(*) AS total FROM users WHERE is_demo_data = 1');
  if (existing[0].total > 0) {
    const updated = await applySamplePickupPoints(pool);
    if (updated > 0) console.log(`Added sample map pickup points to ${updated} demo listing(s).`);
    console.log('Demo data is already present. To start over: npm run db:reset -- --yes, then npm run db:seed');
    return;
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const userIds = {};
    for (const user of DEMO_USERS) {
      const [result] = await conn.query(
        'INSERT INTO users (email, password_hash, role, is_demo_data) VALUES (?, ?, ?, 1)',
        [user.email, passwordHash, user.role],
      );
      userIds[user.key] = result.insertId;
      await conn.query(
        'INSERT INTO user_profiles (user_id, full_name, city) VALUES (?, ?, ?)',
        [result.insertId, user.fullName, user.city],
      );
    }

    const [categoryRows] = await conn.query('SELECT id, slug FROM categories');
    const categoryIds = Object.fromEntries(categoryRows.map((row) => [row.slug, row.id]));

    for (const item of DEMO_EQUIPMENT) {
      const [result] = await conn.query(
        `INSERT INTO equipment
           (owner_id, category_id, title, description, brand, model, condition_grade,
            rental_rate, deposit_amount, min_rental_days, max_rental_days,
            location_city, location_area, status, is_demo_data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1)`,
        [
          userIds[item.owner], categoryIds[item.category], item.title, item.description,
          item.brand, item.model, item.condition, item.dailyRate, item.deposit,
          item.minDays, item.maxDays, item.city, item.area,
        ],
      );
      const equipmentId = result.insertId;

      for (const [index, [name, value]] of item.specs.entries()) {
        await conn.query(
          'INSERT INTO equipment_specifications (equipment_id, spec_name, spec_value, sort_order) VALUES (?, ?, ?, ?)',
          [equipmentId, name, value, index],
        );
      }

      if (item.blockedInDays) {
        const [from, to, reason] = item.blockedInDays;
        await conn.query(
          'INSERT INTO equipment_blocked_dates (equipment_id, start_date, end_date, reason, created_by) VALUES (?, ?, ?, ?, ?)',
          [equipmentId, dateFromToday(from), dateFromToday(to), reason, userIds[item.owner]],
        );
      }
    }

    await applySamplePickupPoints(conn);
    await conn.commit();
    console.log(`Inserted ${DEMO_USERS.length} demo users and ${DEMO_EQUIPMENT.length} demo listings (with sample map pickup points).`);
    console.log(`Demo accounts (development only) use the password: ${DEMO_PASSWORD}`);
    for (const user of DEMO_USERS) console.log(`  ${user.role.padEnd(6)} ${user.email}`);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
