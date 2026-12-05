// Fictional demo data for the private pilot. Names, households and reviews are illustrative only.
import {randomUUID} from 'node:crypto';
import {j} from './db.mjs';
import * as S from './services.mjs';
import {localToday, addDays, nextWeekday, quote, NEIGHBORHOODS, ZONE, slotStart} from '../domain.mjs';

const id = () => randomUUID();

const CHEFS = [
  {name: 'Maya Okafor', home: 'noe-valley', areas: ['noe-valley', 'glen-park', 'bernal-heights'], tiers: ['meal_prep', 'meal_prep_dinner', 'event'], rate: 5200,
    diets: ['vegetarian', 'gluten-free', 'dairy-free', 'pescatarian'], safe: ['peanuts', 'tree nuts', 'shellfish', 'sesame'],
    bio: 'Ten years on the line at Mission restaurants. Big on vegetables, West African and Californian flavors, and food that reheats well.',
    dishes: [['Jollof rice with roasted vegetables', 'west african', ['vegetarian', 'gluten-free', 'dairy-free'], []], ['Grilled halibut, salsa verde', 'californian', ['pescatarian', 'gluten-free', 'dairy-free'], ['fish']],
      ['Farro bowls with tahini greens', 'californian', ['vegetarian', 'dairy-free'], ['wheat', 'sesame']], ['Black-eyed pea stew', 'west african', ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'], []],
      ['Chicken suya skewers', 'west african', ['gluten-free', 'dairy-free', 'high-protein'], ['peanuts']], ['Roast chicken, herbed potatoes', 'californian', ['gluten-free', 'high-protein'], ['milk']]]},
  {name: 'Daniel Reyes', home: 'bernal-heights', areas: ['bernal-heights', 'noe-valley', 'mission'], tiers: ['prep', 'meal_prep', 'meal_prep_dinner'], rate: 4600,
    diets: ['high-protein', 'gluten-free', 'low-carb', 'dairy-free'], safe: ['peanuts', 'tree nuts', 'sesame'],
    bio: 'Former sous chef. Mexican home cooking, high-protein meal prep for athletes and busy families.',
    dishes: [['Carne asada with charred salsa', 'mexican', ['gluten-free', 'dairy-free', 'high-protein', 'low-carb'], []], ['Chicken tinga lettuce cups', 'mexican', ['gluten-free', 'low-carb', 'high-protein', 'dairy-free'], []],
      ['Pozole verde', 'mexican', ['gluten-free', 'dairy-free'], []], ['Black bean enchiladas', 'mexican', ['vegetarian'], ['milk', 'wheat']], ['Turkey meatballs, zucchini noodles', 'italian', ['gluten-free', 'low-carb', 'high-protein'], ['eggs', 'milk']],
      ['Shrimp tacos', 'mexican', ['pescatarian', 'dairy-free'], ['shellfish', 'wheat']]]},
  {name: 'Priya Natarajan', home: 'glen-park', areas: ['glen-park', 'noe-valley', 'bernal-heights'], tiers: ['prep', 'meal_prep', 'meal_prep_dinner', 'event'], rate: 5000,
    diets: ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'], safe: ['peanuts', 'tree nuts', 'shellfish', 'fish', 'eggs', 'sesame'],
    bio: 'South Indian and Mediterranean vegetarian cooking. Comfortable with strict allergy kitchens.',
    dishes: [['Sambar and lemon rice', 'indian', ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'], []], ['Chana masala', 'indian', ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'], []],
      ['Palak paneer', 'indian', ['vegetarian', 'gluten-free'], ['milk']], ['Mujadara with herb salad', 'middle eastern', ['vegetarian', 'vegan', 'dairy-free'], []],
      ['Dal makhani', 'indian', ['vegetarian', 'gluten-free'], ['milk']], ['Roasted cauliflower, tahini', 'mediterranean', ['vegetarian', 'vegan', 'gluten-free', 'dairy-free'], ['sesame']]]},
  {name: 'Kenji Morita', home: 'noe-valley', areas: ['noe-valley', 'glen-park'], tiers: ['meal_prep', 'event'], rate: 6000,
    diets: ['pescatarian', 'dairy-free', 'gluten-free'], safe: ['peanuts', 'tree nuts', 'milk'],
    bio: 'Japanese home cooking and omakase-style dinners. Former private chef in Pacific Heights.',
    dishes: [['Miso-glazed black cod', 'japanese', ['pescatarian', 'dairy-free'], ['fish', 'soy']], ['Chicken teriyaki bento', 'japanese', ['dairy-free', 'high-protein'], ['soy', 'wheat', 'sesame']],
      ['Salmon onigiri', 'japanese', ['pescatarian', 'dairy-free', 'gluten-free'], ['fish']], ['Vegetable katsu curry', 'japanese', ['vegetarian', 'dairy-free'], ['wheat', 'eggs']],
      ['Soba salad with sesame', 'japanese', ['vegetarian', 'vegan', 'dairy-free'], ['wheat', 'soy', 'sesame']]]},
  {name: 'Sofia Lindqvist', home: 'bernal-heights', areas: ['bernal-heights', 'glen-park'], tiers: ['prep', 'meal_prep'], rate: 3800,
    diets: ['vegetarian', 'gluten-free', 'pescatarian'], safe: ['peanuts', 'shellfish'],
    bio: 'Culinary school graduate building a meal prep book. Mediterranean and Italian.',
    dishes: [['Lemon chicken orzo', 'mediterranean', ['high-protein'], ['wheat']], ['Shakshuka', 'middle eastern', ['vegetarian', 'gluten-free'], ['eggs']],
      ['Pasta e fagioli', 'italian', ['vegetarian'], ['wheat']], ['Greek salad bowls', 'mediterranean', ['vegetarian', 'gluten-free'], ['milk']]]},
  {name: 'Marcus Bell', home: 'glen-park', areas: ['glen-park', 'noe-valley', 'bernal-heights'], tiers: ['meal_prep', 'meal_prep_dinner', 'event'], rate: 5600,
    diets: ['gluten-free', 'dairy-free', 'high-protein', 'low-carb', 'vegetarian'], safe: ['peanuts', 'tree nuts', 'shellfish', 'sesame', 'eggs'],
    bio: 'Restaurant chef after a decade in Hayes Valley kitchens. Holds standby shifts for the pilot.',
    dishes: [['Braised short ribs', 'american', ['gluten-free', 'dairy-free', 'high-protein'], []], ['Seared salmon, farro', 'californian', ['pescatarian', 'dairy-free'], ['fish', 'wheat']],
      ['Roasted vegetable lasagna', 'italian', ['vegetarian'], ['milk', 'wheat', 'eggs']], ['Herb chicken, grain-free stuffing', 'american', ['gluten-free', 'dairy-free', 'high-protein', 'low-carb'], []],
      ['Mushroom risotto', 'italian', ['vegetarian', 'gluten-free'], ['milk']]]},
  {name: 'Hana Kim', home: 'noe-valley', areas: ['noe-valley', 'bernal-heights'], tiers: ['prep', 'meal_prep', 'meal_prep_dinner'], rate: 4800,
    diets: ['dairy-free', 'pescatarian', 'gluten-free'], safe: ['peanuts', 'tree nuts', 'milk', 'shellfish'],
    bio: 'Korean family recipes and banchan for the week. Postpartum meal plans.',
    dishes: [['Bulgogi rice bowls', 'korean', ['dairy-free', 'high-protein'], ['soy', 'sesame']], ['Doenjang jjigae', 'korean', ['dairy-free'], ['soy']],
      ['Seaweed soup (miyeokguk)', 'korean', ['dairy-free', 'gluten-free'], ['soy']], ['Japchae', 'korean', ['dairy-free', 'vegetarian'], ['soy', 'sesame']],
      ['Spicy cod stew', 'korean', ['pescatarian', 'dairy-free'], ['fish', 'soy']]]},
  {name: 'Theo Grant', home: 'mission', areas: ['mission', 'bernal-heights'], tiers: ['meal_prep'], rate: 4200, pending: true,
    diets: ['vegetarian'], safe: [], bio: 'Applying to join. Home cook and caterer.',
    dishes: [['Veggie chili', 'american', ['vegetarian'], []], ['Mac and cheese', 'american', ['vegetarian'], ['milk', 'wheat']], ['Caesar salad', 'american', [], ['eggs', 'fish', 'milk']]]},
];

const HOUSEHOLDS = [
  {name: 'The Park-Rivera family', email: 'park.rivera@example.com', person: 'Jordan Park', neighborhood: 'noe-valley', people: 4, diets: [], allergies: ['peanuts', 'tree nuts'],
    cuisines: ['mexican', 'californian', 'west african'], budget: 60000, tier: 'meal_prep', notes: 'Gas range, small fridge. Kids eat at 5:30.', access: 'Lockbox on the side gate.'},
  {name: 'Aisha and Tom', email: 'aisha.tom@example.com', person: 'Aisha Rahman', neighborhood: 'glen-park', people: 2, diets: ['vegetarian'], allergies: ['sesame'],
    cuisines: ['indian', 'mediterranean', 'middle eastern'], budget: 45000, tier: 'meal_prep', notes: 'Induction stove. Please bring containers.', access: 'Ring unit 2.'},
  {name: 'The Chen household', email: 'chen@example.com', person: 'Wei Chen', neighborhood: 'bernal-heights', people: 3, diets: ['gluten-free'], allergies: ['shellfish'],
    cuisines: ['korean', 'japanese', 'californian'], budget: 55000, tier: 'meal_prep_dinner', notes: 'New baby; quiet please after 7pm.', access: 'Doorman building.'},
];

export async function seed(db, now = Date.now()) {
  if (await db.get('SELECT 1 FROM users LIMIT 1')) return false;
  const t = new Date(now).toISOString();
  const today = localToday(now);
  const users = {};
  const addUser = async (name, email, role) => { const u = {id: id(), name, email, role}; await db.run('INSERT INTO users(id,name,email,role,created_at) VALUES(?,?,?,?,?)', u.id, name, email, role, t); return u; };
  users.ops = await addUser('Riley (Ops)', 'ops@example.com', 'ops');

  const chefs = [];
  await db.tx(async () => {
    for (const c of CHEFS) {
      const u = await addUser(c.name, c.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com', 'chef');
      const cid = id();
      await db.run(`INSERT INTO chefs(id,user_id,name,bio,home_neighborhood,neighborhoods,tiers,diets,allergy_safe,hourly_rate,status,background_check,tasting_passed,food_handler,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, cid, u.id, c.name, c.bio, c.home, j(c.areas), j(c.tiers), j(c.diets), j(c.safe), c.rate,
        c.pending ? 'pending' : 'active', c.pending ? 'pending' : 'clear', c.pending ? 0 : 1, c.pending ? 0 : 1, t, t);
      const dishIds = [];
      for (const [name, cuisine, tags, allergens] of c.dishes) { const did = id(); await db.run('INSERT INTO dishes(id,chef_id,name,cuisine,tags,allergens,created_at) VALUES(?,?,?,?,?,?,?)', did, cid, name, cuisine, j(tags), j(allergens), t); dishIds.push(did); }
      chefs.push({...c, id: cid, user: u, dishIds});
      if (c.pending) continue;
      // Work blocks on weekdays for the next five weeks; Marcus and Hana also hold paid standby blocks.
      for (let d = 1; d <= 35; d++) {
        const date = addDays(today, d), wd = new Date(date + 'T12:00:00Z').getUTCDay();
        if (wd === 0) continue;
        const standby = (c.name === 'Marcus Bell' && [2, 4].includes(wd)) || (c.name === 'Hana Kim' && [1, 3].includes(wd));
        await db.run('INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,?)', id(), cid, date, 9 * 60, 19 * 60, standby ? 'standby' : 'work');
      }
    }
  });

  const households = [];
  for (const h of HOUSEHOLDS) {
    const u = await addUser(h.person, h.email, 'household');
    await S.saveHousehold(db, u, {name: h.name, neighborhood: h.neighborhood, address: '(fictional address)', people: h.people, diets: h.diets, allergies: h.allergies,
      cuisines: h.cuisines, budget: h.budget, tier: h.tier, grocery_mode: 'chef_shops', kitchen_notes: h.notes, access_notes: h.access}, now);
    households.push({...h, user: u, row: await db.get('SELECT * FROM households WHERE user_id=?', u.id)});
  }
  const waitlister = await addUser('Sam Ortiz', 'sam@example.com', 'household');
  await S.saveHousehold(db, waitlister, {name: 'Sam’s place', neighborhood: 'pacific-heights', people: 1, tier: 'meal_prep', grocery_mode: 'chef_shops'}, now);

  // History: completed visits that verify dishes, earn ratings and seed the portfolio feed.
  const maya = chefs[0], daniel = chefs[1], priya = chefs[2], hana = chefs[6];
  // Fictional reviews, each different, written the way the target households (busy professionals) might write them.
  const history = [[households[0], maya, [0, 1, 3], 5, -21, 'Five days of lunches sorted and the kitchen was cleaner than when she arrived.'],
    [households[0], maya, [0, 5, 1], 5, -14, 'Hit my protein target all week without thinking about it. Labels on everything.'],
    [households[1], priya, [0, 1, 3], 5, -10, 'Fresh, properly spiced and nothing like delivery. She asked about our allergies before shopping.'],
    [households[2], hana, [0, 2], 4, -7, 'Really good food. Portions ran a little small for two of us.'],
    [households[0], daniel, [0, 2], 4, -28, 'Solid week, a bit salty for my taste.']];
  await db.tx(async () => {
    for (const [h, chef, dishIdx, rating, offset, review] of history) {
      const q = quote({tier: h.tier, groceryMode: 'chef_shops', people: h.people, hourlyRate: chef.rate, reliability: true});
      const vid = id(), date = addDays(today, offset);
      const menu = [];
      for (const i of dishIdx) { const d = await db.get('SELECT * FROM dishes WHERE id=?', chef.dishIds[i]); menu.push({id: d.id, name: d.name, cuisine: d.cuisine, tags: d.tags, allergens: d.allergens}); }
      await db.run(`INSERT INTO visits(id,household_id,chef_id,original_chef_id,tier,grocery_mode,people,date,start_min,minutes,status,hourly_rate,labor,fee,reliability_fee,grocery_deposit,grocery_actual,menu,checklist,rating,review,share_consent,request_key,created_at,updated_at,grocery_cap,completed_at,slot_start)
        VALUES(?,?,?,?,?,?,?,?,?,?,'completed',?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)`, vid, h.row.id, chef.id, chef.id, h.tier, 'chef_shops', h.people, date, 600, q.minutes,
        chef.rate, q.labor, q.fee, q.reliabilityFee, q.groceryDeposit, q.groceryDeposit - 800, j(menu), JSON.stringify({allergens: true, labeled: true, stored: true, kitchen: true}),
        rating, review, 'seed:' + vid, t, t, Math.round(q.groceryDeposit * 1.2), new Date(now + offset * 864e5).toISOString(), slotStart(date, 600));
      await db.run('INSERT INTO receipts(id,visit_id,amount,store,created_at) VALUES(?,?,?,?,?)', id(), vid, q.groceryDeposit - 800, 'Rainbow Grocery', t);
      await db.run("INSERT INTO events(id,visit_id,actor_id,actor_name,kind,message,created_at) VALUES(?,?,?,?,'completed','Visit completed.',?)", id(), vid, chef.user.id, chef.name, t);
      for (const m of menu) {
        await db.run('UPDATE dishes SET times_cooked=times_cooked+1 WHERE id=?', m.id);
        await db.run('INSERT INTO posts(id,chef_id,visit_id,dish_id,caption,verified,created_at) VALUES(?,?,?,?,?,1,?)', id(), chef.id, vid, m.id, `${m.name}, cooked for a ${NEIGHBORHOODS[h.neighborhood].name} household`, new Date(now + offset * 864e5).toISOString());
      }
    }
    await db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), households[0].row.id, 'favorite', 'Jollof rice with roasted vegetables (kids ask for it)', households[0].user.id, households[0].person, t);
    await db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), households[0].row.id, 'avoid', 'Cilantro, very spicy food for the kids', households[0].user.id, households[0].person, t);
    await db.run('INSERT INTO playbook(id,household_id,kind,text,author_id,author_name,created_at) VALUES(?,?,?,?,?,?,?)', id(), households[0].row.id, 'note', 'Pack lunches in the glass containers on the top shelf.', maya.user.id, maya.name, t);
  });

  await S.recomputeStats(db);
  // A live weekly plan for the Park-Rivera family: Maya cooks Tuesdays, Marcus is the named backup.
  const marcus = chefs[5];
  const firstTuesday = nextWeekday(addDays(today, 2), 2);
  await S.startPlan(db, households[0].user, {chef_id: maya.id, backup_chef_id: marcus.id, tier: 'meal_prep', grocery_mode: 'chef_shops', cadence: 'weekly',
    first_date: firstTuesday, start_min: 600, reliability: true, request_key: 'seed-plan-park'}, now);
  await S.startPlan(db, households[1].user, {chef_id: priya.id, tier: 'meal_prep', grocery_mode: 'chef_shops', cadence: 'weekly',
    first_date: nextWeekday(addDays(today, 2), 4), start_min: 780, reliability: true, request_key: 'seed-plan-aisha'}, now);
  // A visit a few hours from now, menu already approved, so the day-of flow (shopping, receipts, checklist, completion) can be demoed.
  const soon = new Date(now + 5 * 3600e3);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit'}).formatToParts(soon).map(p => [p.type, p.value]));
  const soonDate = `${parts.year}-${parts.month}-${parts.day}`, soonMin = Math.max(9, Math.min(Number(parts.hour), 16)) * 60;
  const chen = households[2];
  await db.tx(async () => {
    const q = quote({tier: 'meal_prep_dinner', groceryMode: 'chef_shops', people: chen.people, hourlyRate: hana.rate, reliability: true});
    const vid = id();
    const menu = [];
    for (const i of [1, 2]) { const d = await db.get('SELECT * FROM dishes WHERE id=?', hana.dishIds[i]); menu.push({id: d.id, name: d.name, cuisine: d.cuisine, tags: d.tags, allergens: d.allergens}); }
    await db.run('INSERT INTO availability(id,chef_id,date,start_min,end_min,kind) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING', id(), hana.id, soonDate, 0, 1440, 'work');
    await db.run(`INSERT INTO visits(id,household_id,chef_id,original_chef_id,backup_chef_id,tier,grocery_mode,people,trial,date,start_min,minutes,status,hourly_rate,labor,fee,reliability_fee,grocery_deposit,grocery_cap,menu,checklist,request_key,created_at,updated_at,slot_start)
      VALUES(?,?,?,?,?,?,?,?,1,?,?,?,'menu_approved',?,?,?,?,?,?,?,'{}',?,?,?,?)`, vid, chen.row.id, hana.id, hana.id, maya.id, 'meal_prep_dinner', 'chef_shops', chen.people,
      soonDate, soonMin, q.minutes, hana.rate, q.labor, q.fee, q.reliabilityFee, q.groceryDeposit, Math.round(q.groceryDeposit * 1.2), j(menu), 'seed-soon', t, t, slotStart(soonDate, soonMin));
    await db.run("INSERT INTO events(id,visit_id,actor_id,actor_name,kind,message,created_at) VALUES(?,?,?,?,'menu_approved','Menu approved.',?)", id(), vid, chen.user.id, chen.person, t);
  });
  // Fictional demo households agreed to show their reviews, so the demo shows review quotes.
  await db.run("UPDATE visits SET review_public=1 WHERE review<>''");
  await S.recomputeStats(db);
  return true;
}
